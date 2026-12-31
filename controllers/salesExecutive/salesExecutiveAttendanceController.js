const SalesExecutiveAttendance = require("../../models/salesExecutive/SalesExecutiveAttendance");
const Attendance = require("../../models/superadmin/attendanceModel");
const Store = require("../../models/superadmin/Store");
const {
  closeActiveStop,
  getTrackingConfig,
  recordLocation,
} = require("../../services/salesExecutiveTrackingService");

const ATTENDANCE_TIME_ZONE = "Asia/Kolkata";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const VALID_STATUSES = ["CHECKED_IN", "CHECKED_OUT"];

const syncCentralAttendance = async ({ salesExecutiveId, today, status, checkIn, checkOut, remarks }) => {
  try {
    const stores = await Store.find({
      $or: [
        { "cashierAssignment.primaryUser": salesExecutiveId },
        { "cashierAssignment.alternateUser": salesExecutiveId },
        { "managerAssignment.user": salesExecutiveId },
        { "managerAssignment.assistantManagerUser": salesExecutiveId },
        { "managerAssignment.alternateManagerUser": salesExecutiveId },
      ],
      status: "ACTIVE",
    }).select("_id").lean();
    const storeId = stores.length === 1 ? stores[0]._id : null;
    const attendanceDate = new Date(`${today}T00:00:00.000Z`);
    await Attendance.findOneAndUpdate(
      { salesExecutive: salesExecutiveId, date: attendanceDate },
      {
        $set: {
          salesExecutive: salesExecutiveId,
          storeId,
          date: attendanceDate,
          status: status === "CHECKED_OUT" ? "PRESENT" : "PRESENT",
          checkIn: checkIn ? new Date(checkIn).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false }) : "",
          checkOut: checkOut ? new Date(checkOut).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false }) : "",
          remarks: remarks || "",
        },
      },
      { upsert: true, new: true, runValidators: true }
    );
  } catch (error) {
    console.error("Central attendance sync error:", error);
  }
};

const getTodayDate = (date = new Date()) => {
  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: ATTENDANCE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const parts = Object.fromEntries(dateParts.map(({ type, value }) => [type, value]));

  return `${parts.year}-${parts.month}-${parts.day}`;
};

const parseCoordinates = ({ latitude, longitude }) => {
  if (
    !["number", "string"].includes(typeof latitude) ||
    !["number", "string"].includes(typeof longitude) ||
    (typeof latitude === "string" && !latitude.trim()) ||
    (typeof longitude === "string" && !longitude.trim())
  ) {
    return null;
  }

  const parsedLatitude = Number(latitude);
  const parsedLongitude = Number(longitude);

  if (
    !Number.isFinite(parsedLatitude) ||
    !Number.isFinite(parsedLongitude) ||
    parsedLatitude < -90 ||
    parsedLatitude > 90 ||
    parsedLongitude < -180 ||
    parsedLongitude > 180
  ) {
    return null;
  }

  return { latitude: parsedLatitude, longitude: parsedLongitude };
};

const isValidDate = (value) => {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

const checkIn = async (req, res) => {
  try {
    const salesExecutiveId = req.user.userId;
    const { latitude, longitude, accuracy, speed, remarks } = req.body;
    const coordinates = parseCoordinates({ latitude, longitude });

    if (!coordinates) {
      return res.status(400).json({
        success: false,
        message: "A valid GPS location is mandatory for check-in",
      });
    }
    const trackingConfig = getTrackingConfig();
    if (accuracy != null && (!Number.isFinite(Number(accuracy)) || Number(accuracy) < 0 || Number(accuracy) > trackingConfig.checkInMaxAccuracyMeters)) {
      return res.status(400).json({
        success: false,
        message: `Check-in GPS accuracy must be ${trackingConfig.checkInMaxAccuracyMeters} metres or better. Enable precise location and try again.`,
      });
    }
    if (speed != null && (!Number.isFinite(Number(speed)) || Number(speed) < 0 || Number(speed) > trackingConfig.maxSpeedMetersPerSecond)) {
      return res.status(400).json({
        success: false,
        message: "GPS speed is outside the accepted range",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Selfie is mandatory for check-in",
      });
    }

    const today = getTodayDate();

    const existingAttendance = await SalesExecutiveAttendance.findOne({
      salesExecutive: salesExecutiveId,
      date: today,
    });

    if (existingAttendance) {
      return res.status(400).json({
        success: false,
        message: "Check-in already completed for today",
      });
    }

    const selfiePath = req.file.path;
    if (!selfiePath) {
      return res.status(400).json({
        success: false,
        message: "Selfie upload failed; please try again",
      });
    }

    let attendance;
    try {
      attendance = await SalesExecutiveAttendance.create({
        salesExecutive: salesExecutiveId,
        date: today,
        checkIn: {
          timestamp: new Date(),
          ...coordinates,
          accuracy: accuracy == null ? null : Number(accuracy),
          speed: speed == null || !Number.isFinite(Number(speed)) ? null : Number(speed),
          selfie: selfiePath,
          remarks: typeof remarks === "string" ? remarks.trim() : "",
        },
        status: "CHECKED_IN",
      });
      await syncCentralAttendance({
        salesExecutiveId,
        today,
        status: "CHECKED_IN",
        checkIn: attendance.checkIn.timestamp,
        remarks: attendance.checkIn.remarks,
      });
      const io = req.app?.get("io");
      io?.to("live-location-admins").emit("tracking:attendance", {
        salesExecutiveId,
        attendanceId: attendance._id,
        status: attendance.status,
        attendance,
      });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({
          success: false,
          message: "Check-in already completed for today",
        });
      }

      throw error;
    }

    return res.status(201).json({
      success: true,
      message: "Check-in successful",
      attendance,
    });
  } catch (error) {
    console.error("Sales Executive Check-In Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to check-in",
      error: error.message,
    });
  }
};

const checkOut = async (req, res) => {
  try {
    const salesExecutiveId = req.user.userId;
    const { latitude, longitude, accuracy, speed } = req.body;
    const hasCoordinates = latitude != null || longitude != null;
    const coordinates = hasCoordinates
      ? parseCoordinates({ latitude, longitude })
      : null;

    if (hasCoordinates && !coordinates) {
      return res.status(400).json({
        success: false,
        message: "Invalid check-out GPS coordinates",
      });
    }

    const today = getTodayDate();

    const attendance = await SalesExecutiveAttendance.findOne({
      salesExecutive: salesExecutiveId,
      date: today,
    });

    if (!attendance) {
      return res.status(400).json({
        success: false,
        message: "Check-in is required before check-out",
      });
    }

    if (attendance.status === "CHECKED_OUT") {
      return res.status(400).json({
        success: false,
        message: "Check-out already completed for today",
      });
    }

    const checkOutTimestamp = new Date();
    const gpsAccuracy = accuracy == null ? null : Number(accuracy);
    const validAccuracy =
      gpsAccuracy == null ||
      (Number.isFinite(gpsAccuracy) && gpsAccuracy <= getTrackingConfig().maxAccuracyMeters);
    const gpsSpeed = speed == null ? null : Number(speed);
    const validSpeed =
      gpsSpeed == null ||
      (Number.isFinite(gpsSpeed) && gpsSpeed >= 0 && gpsSpeed <= getTrackingConfig().maxSpeedMetersPerSecond);
    let finalLocationAccepted = false;
    if (coordinates && validAccuracy && validSpeed) {
      const result = recordLocation(attendance, {
        ...coordinates,
        accuracy: gpsAccuracy,
        speed: gpsSpeed,
        timestamp: req.body.timestamp || checkOutTimestamp,
      });
      finalLocationAccepted = result.accepted;
      if (!result.accepted) console.warn("Check-out GPS point was ignored:", result.message);
    }
    attendance.checkOut = {
      timestamp: checkOutTimestamp,
      ...(finalLocationAccepted ? coordinates : { latitude: null, longitude: null }),
      accuracy: finalLocationAccepted ? gpsAccuracy : null,
      speed: finalLocationAccepted ? gpsSpeed : null,
    };
    closeActiveStop(attendance, checkOutTimestamp);
    attendance.workingTimeSeconds = Math.max(
      0,
      Math.floor(
        (checkOutTimestamp.getTime() -
          new Date(attendance.checkIn?.timestamp || checkOutTimestamp).getTime()) / 1000
      )
    );

    attendance.status = "CHECKED_OUT";

    await attendance.save();
    await syncCentralAttendance({
      salesExecutiveId,
      today,
      status: "CHECKED_OUT",
      checkIn: attendance.checkIn?.timestamp,
      checkOut: attendance.checkOut?.timestamp,
      remarks: attendance.checkIn?.remarks,
    });
    const io = req.app?.get("io");
    io?.to("live-location-admins").emit("tracking:attendance", {
      salesExecutiveId,
      attendanceId: attendance._id,
      status: attendance.status,
      attendance,
    });

    return res.status(200).json({
      success: true,
      message: "Check-out successful",
      attendance,
    });
  } catch (error) {
    console.error("Sales Executive Check-Out Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to check-out",
      error: error.message,
    });
  }
};

const updateLiveLocation = async (req, res) => {
  try {
    const salesExecutiveId = req.user.userId;
    const { latitude, longitude, accuracy, speed, timestamp } = req.body;
    const coordinates = parseCoordinates({ latitude, longitude });

    if (!coordinates) {
      return res.status(400).json({
        success: false,
        message: "A valid GPS location is required",
      });
    }

    const today = getTodayDate();

    const attendance = await SalesExecutiveAttendance.findOne({
      salesExecutive: salesExecutiveId,
      date: today,
      status: "CHECKED_IN",
    });

    if (!attendance) {
      return res.status(400).json({
        success: false,
        message: "Active check-in not found",
      });
    }

    const result = recordLocation(attendance, {
      ...coordinates,
      accuracy,
      speed,
      timestamp,
    });
    if (!result.accepted) {
      return res.status(422).json({
        success: false,
        message: result.message,
      });
    }

    await attendance.save();
    const io = req.app?.get("io");
    io?.to("live-location-admins").emit("tracking:location", {
      salesExecutiveId,
      attendanceId: attendance._id,
      status: attendance.status,
      liveLocation: attendance.liveLocation,
      traveledDistanceKm: attendance.traveledDistanceKm,
      movementTimeSeconds: attendance.movementTimeSeconds,
      stoppedTimeSeconds: attendance.stoppedTimeSeconds,
      stopHistory: attendance.stopHistory,
      activeStop: attendance.activeStop,
      signalGaps: attendance.signalGaps,
      currentRouteSegment: attendance.currentRouteSegment,
      locationHistory: result.duplicate ? undefined : [result.point],
    });

    return res.status(200).json({
      success: true,
      message: "Live location updated",
      liveLocation: attendance.liveLocation,
      traveledDistanceKm: attendance.traveledDistanceKm,
      movementTimeSeconds: attendance.movementTimeSeconds,
      stoppedTimeSeconds: attendance.stoppedTimeSeconds,
    });
  } catch (error) {
    console.error("Live Location Update Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update live location",
      error: error.message,
    });
  }
};

const getAttendanceHistory = async (req, res) => {
  try {
    const salesExecutiveId = req.user.userId;
    const { startDate, endDate, status } = req.query;
    const filter = { salesExecutive: salesExecutiveId };

    if (startDate && !isValidDate(startDate)) {
      return res.status(400).json({
        success: false,
        message: "Invalid start date; use YYYY-MM-DD",
      });
    }

    if (endDate && !isValidDate(endDate)) {
      return res.status(400).json({
        success: false,
        message: "Invalid end date; use YYYY-MM-DD",
      });
    }

    if (startDate && endDate && startDate > endDate) {
      return res.status(400).json({
        success: false,
        message: "Start date must be on or before end date",
      });
    }

    if (status && !VALID_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid attendance status",
      });
    }

    if (startDate || endDate) {
      filter.date = {};
      if (startDate) filter.date.$gte = startDate;
      if (endDate) filter.date.$lte = endDate;
    }
    if (status) filter.status = status;

    const attendance = await SalesExecutiveAttendance.find(filter).sort({
      date: -1,
      "checkIn.timestamp": -1,
    });

    return res.status(200).json({
      success: true,
      count: attendance.length,
      attendance,
    });
  } catch (error) {
    console.error("Attendance History Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch attendance history",
      error: error.message,
    });
  }
};

const getTodayAttendance = async (req, res) => {
  try {
    const salesExecutiveId = req.user.userId;
    const today = getTodayDate();

    const attendance = await SalesExecutiveAttendance.findOne({
      salesExecutive: salesExecutiveId,
      date: today,
    });

    return res.status(200).json({
      success: true,
      attendance,
    });
  } catch (error) {
    console.error("Today Attendance Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch today's attendance",
      error: error.message,
    });
  }
};

module.exports = {
  checkIn,
  checkOut,
  updateLiveLocation,
  getAttendanceHistory,
  getTodayAttendance,
  getTodayDate,
};