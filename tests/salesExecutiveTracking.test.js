const test = require("node:test");
const assert = require("node:assert/strict");
const trackingRoutes = require("../routes/superadmin/salesExecutiveTrackingRoutes");
const {
  closeActiveStop,
  distanceMeters,
  recordLocation,
} = require("../services/salesExecutiveTrackingService");

test("tracking distance calculation handles the equator and zero coordinates", () => {
  const distance = distanceMeters(
    { latitude: 0, longitude: 0 },
    { latitude: 0, longitude: 0.001 }
  );
  assert.ok(distance > 110 && distance < 112);
  assert.equal(distanceMeters(null, { latitude: 0, longitude: 0 }), 0);
});

test("tracking rejects inaccurate GPS, impossible speed and timestamp jumps", () => {
  const attendance = {
    _id: "attendance-1",
    checkIn: {
      latitude: 18.5,
      longitude: 73.8,
      accuracy: 5,
      timestamp: new Date(),
    },
    locationHistory: [],
    stopHistory: [],
  };
  const now = Date.now();

  assert.equal(recordLocation(attendance, {
    latitude: 18.5,
    longitude: 73.8,
    accuracy: 60,
    timestamp: now,
  }).accepted, false);
  assert.equal(recordLocation(attendance, {
    latitude: 18.5,
    longitude: 73.8,
    accuracy: 5,
    speed: 60,
    timestamp: now,
  }).accepted, false);
  assert.equal(recordLocation(attendance, {
    latitude: 19.5,
    longitude: 73.8,
    accuracy: 5,
    timestamp: now,
  }).accepted, false);
});

test("tracking calculates route distance and closes a qualifying stop", () => {
  const startedAt = Date.now() - 8 * 60 * 1000;
  const attendance = {
    _id: "attendance-2",
    checkIn: {
      latitude: 0,
      longitude: 0,
      accuracy: 0,
      timestamp: new Date(startedAt),
    },
    locationHistory: [],
    stopHistory: [],
    traveledDistanceKm: 0,
    movementTimeSeconds: 0,
    stoppedTimeSeconds: 0,
  };

  for (let timestamp = startedAt + 30000; timestamp <= startedAt + 6 * 60000; timestamp += 30000) {
    const result = recordLocation(attendance, {
      latitude: 0,
      longitude: 0,
      accuracy: 0,
      speed: 0,
      timestamp,
    });
    assert.equal(result.accepted, true);
  }

  const moveResult = recordLocation(attendance, {
    latitude: 0,
    longitude: 0.001,
    accuracy: 0,
    speed: 2,
    timestamp: startedAt + 7 * 60000,
  });

  assert.equal(moveResult.accepted, true);
  assert.equal(attendance.stopHistory.length, 1);
  assert.ok(attendance.stoppedTimeSeconds >= 5 * 60);
  assert.ok(attendance.traveledDistanceKm > 0.1);
  assert.equal(attendance.movementTimeSeconds, 60);

  closeActiveStop(attendance, new Date());
  assert.equal(attendance.activeStop.startTime, null);
});

test("tracking records GPS gaps separately and does not bridge route distance", () => {
  const startedAt = Date.now() - 8 * 60 * 1000;
  const attendance = {
    _id: "attendance-gap",
    checkIn: {
      latitude: 18.5,
      longitude: 73.8,
      accuracy: 5,
      timestamp: new Date(startedAt),
    },
    locationHistory: [],
    signalGaps: [],
    stopHistory: [],
    traveledDistanceKm: 0,
  };

  recordLocation(attendance, {
    latitude: 18.5,
    longitude: 73.8,
    accuracy: 5,
    timestamp: startedAt + 30000,
  });
  const result = recordLocation(attendance, {
    latitude: 18.51,
    longitude: 73.8,
    accuracy: 5,
    timestamp: startedAt + 5 * 60000,
  });

  assert.equal(result.accepted, true);
  assert.equal(attendance.signalGaps.length, 1);
  assert.equal(attendance.currentRouteSegment, 1);
  assert.equal(attendance.locationHistory[1].routeSegment, 1);
  assert.equal(attendance.traveledDistanceKm, 0);
});

test("admin tracking endpoints require authentication and admin roles", () => {
  for (const path of ["/live", "/report"]) {
    const route = trackingRoutes.stack.find((layer) => layer.route?.path === path);
    assert.ok(route, `GET ${path} should be registered`);
    const handlers = route.route.stack.map((layer) => layer.handle);
    assert.equal(handlers.length, 1);
    assert.equal(handlers[0].name, path === "/live" ? "getLiveLocations" : "getDailyTrackingReport");
  }

  assert.equal(trackingRoutes.stack.length, 4);
  assert.equal(trackingRoutes.stack[0].handle.name, "authMiddleware");
  const roleGuard = trackingRoutes.stack[1].handle;
  const forbidden = {
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  };
  roleGuard({ user: { role: "SALES_EXECUTIVE" } }, forbidden, () => {
    assert.fail("Sales executives must not read all employees' tracking data");
  });
  assert.equal(forbidden.code, 403);
});
