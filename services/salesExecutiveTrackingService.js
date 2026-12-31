const EARTH_RADIUS_METERS = 6371000;

const getTrackingConfig = () => ({
  maxAccuracyMeters: Number(process.env.LOCATION_MAX_ACCURACY_METERS || 50),
  checkInMaxAccuracyMeters: Number(process.env.LOCATION_CHECK_IN_MAX_ACCURACY_METERS || 200),
  maxSpeedMetersPerSecond: Number(process.env.LOCATION_MAX_SPEED_METERS_PER_SECOND || 55),
  maxSignalGapSeconds: Number(process.env.LOCATION_SIGNAL_GAP_SECONDS || 120),
  stopRadiusMeters: Number(process.env.LOCATION_STOP_RADIUS_METERS || 50),
  stopMinimumSeconds: Number(process.env.LOCATION_STOP_MINUTES || 5) * 60,
});

const distanceMeters = (from, to) => {
  if (
    from?.latitude == null ||
    from?.longitude == null ||
    to?.latitude == null ||
    to?.longitude == null
  ) return 0;

  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeDistance = toRadians(to.latitude - from.latitude);
  const longitudeDistance = toRadians(to.longitude - from.longitude);
  const fromLatitude = toRadians(from.latitude);
  const toLatitude = toRadians(to.latitude);
  const value =
    Math.sin(latitudeDistance / 2) ** 2 +
    Math.cos(fromLatitude) *
      Math.cos(toLatitude) *
      Math.sin(longitudeDistance / 2) ** 2;
  return EARTH_RADIUS_METERS * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
};

const pointCoordinates = (point) => ({
  latitude: point?.latitude,
  longitude: point?.longitude,
});

const recordLocation = (attendance, location) => {
  const config = getTrackingConfig();
  const accuracy = location.accuracy == null ? null : Number(location.accuracy);
  const speed = location.speed == null ? null : Number(location.speed);
  const timestamp = new Date(location.timestamp || Date.now());

  if (Number.isNaN(timestamp.getTime())) {
    return { accepted: false, message: "Invalid GPS timestamp" };
  }
  if (Math.abs(Date.now() - timestamp.getTime()) > 10 * 60 * 1000) {
    return { accepted: false, message: "GPS timestamp is too old or too far in the future" };
  }
  if (accuracy != null && (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > config.maxAccuracyMeters)) {
    return { accepted: false, message: `GPS accuracy must be ${config.maxAccuracyMeters} metres or better` };
  }
  if (speed != null && (!Number.isFinite(speed) || speed < 0 || speed > config.maxSpeedMetersPerSecond)) {
    return { accepted: false, message: "GPS speed is outside the accepted range" };
  }

  if (!Array.isArray(attendance.locationHistory)) attendance.locationHistory = [];
  if (!Array.isArray(attendance.stopHistory)) attendance.stopHistory = [];
  if (!Array.isArray(attendance.signalGaps)) attendance.signalGaps = [];
  const history = attendance.locationHistory;
  const previous = history.length
    ? history[history.length - 1]
    : attendance.checkIn;
  const previousTime = new Date(previous?.updatedAt || previous?.timestamp || timestamp);
  const elapsedSeconds = Math.max(0, (timestamp.getTime() - previousTime.getTime()) / 1000);
  const rawDistanceMeters = distanceMeters(pointCoordinates(previous), location);
  if (timestamp.getTime() < previousTime.getTime()) {
    return { accepted: false, message: "GPS timestamp is older than the previous location" };
  }
  const isSignalGap = elapsedSeconds > config.maxSignalGapSeconds;

  if (
    !isSignalGap &&
    elapsedSeconds > 0 &&
    rawDistanceMeters / elapsedSeconds > config.maxSpeedMetersPerSecond
  ) {
    return { accepted: false, message: "GPS movement jump was ignored as unrealistic" };
  }
  if (elapsedSeconds === 0 && rawDistanceMeters > 30) {
    return { accepted: false, message: "GPS movement jump was ignored as unrealistic" };
  }

  const point = {
    attendanceId: attendance._id,
    salesExecutive: attendance.salesExecutive,
    ...location,
    accuracy,
    speed,
    routeSegment: Number(attendance.currentRouteSegment || 0),
    updatedAt: timestamp,
  };

  attendance.liveLocation = {
    latitude: location.latitude,
    longitude: location.longitude,
    accuracy,
    speed,
    updatedAt: timestamp,
  };

  const isDuplicate =
    !isSignalGap &&
    rawDistanceMeters < 3 &&
    elapsedSeconds < 5;

  if (!isDuplicate) {
    if (isSignalGap) {
      attendance.signalGaps.push({
        startedAt: previousTime,
        endedAt: timestamp,
        durationSeconds: elapsedSeconds,
      });
      closeActiveStop(attendance, previousTime);
      attendance.currentRouteSegment = Number(attendance.currentRouteSegment || 0) + 1;
      point.routeSegment = attendance.currentRouteSegment;
    } else {
      const correctedDistanceMeters = Math.max(
        0,
        rawDistanceMeters -
          (Number(previous?.accuracy) || 0) -
          (accuracy || 0)
      );

      if (correctedDistanceMeters >= 5) {
        attendance.traveledDistanceKm =
          Number(attendance.traveledDistanceKm || 0) + correctedDistanceMeters / 1000;
      }
      if (elapsedSeconds > 0 && correctedDistanceMeters >= 10) {
        attendance.movementTimeSeconds =
          Number(attendance.movementTimeSeconds || 0) + elapsedSeconds;
      }

      const activeStop = attendance.activeStop;
      if (activeStop?.startTime) {
        const fromStopCenter = distanceMeters(
          pointCoordinates(activeStop),
          location
        );
        if (fromStopCenter > config.stopRadiusMeters) {
          const lastPointTime = previousTime;
          const stopDurationSeconds = Math.max(
            0,
            (lastPointTime.getTime() - new Date(activeStop.startTime).getTime()) / 1000
          );
          if (stopDurationSeconds >= config.stopMinimumSeconds) {
            attendance.stopHistory.push({
              latitude: activeStop.latitude,
              longitude: activeStop.longitude,
              startTime: activeStop.startTime,
              endTime: lastPointTime,
              durationSeconds: stopDurationSeconds,
            });
            attendance.stoppedTimeSeconds =
              Number(attendance.stoppedTimeSeconds || 0) + stopDurationSeconds;
          }
          attendance.activeStop = { latitude: null, longitude: null, startTime: null };
        }
      } else if (
        previous &&
        rawDistanceMeters <= config.stopRadiusMeters &&
        (speed == null || speed < 0.8)
      ) {
        attendance.activeStop = {
          latitude: previous.latitude,
          longitude: previous.longitude,
          startTime: previous.updatedAt || previous.timestamp || timestamp,
        };
      }
    }

    attendance.locationHistory.push(point);
  }

  return {
    accepted: true,
    duplicate: isDuplicate,
    point: isDuplicate ? previous : point,
    traveledDistanceKm: Number(attendance.traveledDistanceKm || 0),
    movementTimeSeconds: Number(attendance.movementTimeSeconds || 0),
    stoppedTimeSeconds: Number(attendance.stoppedTimeSeconds || 0),
  };
};

const closeActiveStop = (attendance, endTime) => {
  const activeStop = attendance.activeStop;
  if (!activeStop?.startTime) return;

  const durationSeconds = Math.max(
    0,
    (new Date(endTime).getTime() - new Date(activeStop.startTime).getTime()) / 1000
  );
  const config = getTrackingConfig();

  if (durationSeconds >= config.stopMinimumSeconds) {
    attendance.stopHistory.push({
      latitude: activeStop.latitude,
      longitude: activeStop.longitude,
      startTime: activeStop.startTime,
      endTime,
      durationSeconds,
    });
    attendance.stoppedTimeSeconds =
      Number(attendance.stoppedTimeSeconds || 0) + durationSeconds;
  }
  attendance.activeStop = { latitude: null, longitude: null, startTime: null };
};

module.exports = {
  closeActiveStop,
  distanceMeters,
  getTrackingConfig,
  recordLocation,
};
