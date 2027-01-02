const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Attendance = require("../models/salesExecutive/SalesExecutiveAttendance");
const CentralAttendance = require("../models/superadmin/attendanceModel");
const Store = require("../models/superadmin/Store");
const attendanceRouter = require("../routes/salesExecutive/salesExecutiveAttendanceRoutes");
const {
  checkIn,
  checkOut,
  getAttendanceHistory,
  getTodayAttendance,
  getTodayDate,
  updateLiveLocation,
} = require("../controllers/salesExecutive/salesExecutiveAttendanceController");

const response = () => ({
  status(code) {
    this.code = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("attendance endpoints require authentication and the sales-executive role", () => {
  const expectedRoutes = [
    ["POST", "/check-in"],
    ["POST", "/check-out"],
    ["PUT", "/live-location"],
    ["GET", "/history"],
    ["GET", "/today"],
  ];

  for (const [method, path] of expectedRoutes) {
    const layer = attendanceRouter.stack.find(
      (entry) => entry.route?.path === path && entry.route.methods[method.toLowerCase()]
    );
    assert.ok(layer, `${method} ${path} should be registered`);

    const [authentication, authorization] = layer.route.stack.map(
      (handler) => handler.handle
    );
    assert.equal(authentication.name, "authMiddleware");
    const unauthenticated = response();
    authentication({ headers: {} }, unauthenticated, () => {
      assert.fail("Unauthenticated attendance requests must not continue");
    });
    assert.equal(unauthenticated.code, 401);

    const forbidden = response();
    authorization({ user: { role: "DEALER" } }, forbidden, () => {
      assert.fail("Other roles must not access sales-executive attendance");
    });
    assert.equal(forbidden.code, 403);
  }
});

test("attendance dates use the configured business timezone", () => {
  assert.equal(getTodayDate(new Date("2025-01-01T20:00:00.000Z")), "2025-01-02");
});

test("check-in stores validated GPS coordinates and the uploaded media URL", async () => {
  const originals = {
    findOne: Attendance.findOne,
    create: Attendance.create,
    findOneAndUpdate: Attendance.findOneAndUpdate,
    storeFind: Store.find,
    centralFindOneAndUpdate: CentralAttendance.findOneAndUpdate,
  };
  const executiveId = new mongoose.Types.ObjectId().toString();
  const res = response();

  try {
    Attendance.findOne = async () => null;
    Attendance.create = async (record) => record;
    Attendance.findOneAndUpdate = async () => {};
    CentralAttendance.findOneAndUpdate = async () => {};
    Store.find = () => ({ select: () => ({ lean: async () => [] }) });

    await checkIn(
      {
        user: { userId: executiveId },
        body: { latitude: "0", longitude: "0", accuracy: "125", remarks: "Morning visit" },
        file: { path: "https://res.cloudinary.com/example/attendance.jpg" },
      },
      res
    );

    assert.equal(res.code, 201);
    assert.equal(res.body.attendance.salesExecutive, executiveId);
    assert.equal(res.body.attendance.checkIn.latitude, 0);
    assert.equal(res.body.attendance.checkIn.longitude, 0);
    assert.equal(res.body.attendance.checkIn.accuracy, 125);
    assert.equal(
      res.body.attendance.checkIn.selfie,
      "https://res.cloudinary.com/example/attendance.jpg"
    );
    assert.equal(res.body.attendance.date, getTodayDate());
  } finally {
    Attendance.findOne = originals.findOne;
    Attendance.create = originals.create;
    Attendance.findOneAndUpdate = originals.findOneAndUpdate;
    CentralAttendance.findOneAndUpdate = originals.centralFindOneAndUpdate;
    Store.find = originals.storeFind;
  }
});

test("check-in rejects invalid coordinates and handles concurrent duplicate submissions", async () => {
  const originals = {
    findOne: Attendance.findOne,
    create: Attendance.create,
  };

  try {
    const invalidResponse = response();
    await checkIn(
      {
        user: { userId: new mongoose.Types.ObjectId().toString() },
        body: { latitude: "91", longitude: "181" },
        file: { path: "selfie.jpg" },
      },
      invalidResponse
    );
    assert.equal(invalidResponse.code, 400);

    Attendance.findOne = async () => null;
    Attendance.create = async () => {
      const error = new Error("Duplicate attendance");
      error.code = 11000;
      throw error;
    };
    const duplicateResponse = response();
    await checkIn(
      {
        user: { userId: new mongoose.Types.ObjectId().toString() },
        body: { latitude: 28.6, longitude: 77.2, accuracy: 10 },
        file: { path: "selfie.jpg" },
      },
      duplicateResponse
    );
    assert.equal(duplicateResponse.code, 409);
  } finally {
    Attendance.findOne = originals.findOne;
    Attendance.create = originals.create;
  }
});

test("check-in rejects a missing selfie even when GPS is valid", async () => {
  const originalCreate = Attendance.create;
  try {
    let created = false;
    Attendance.create = async () => {
      created = true;
      return {};
    };
    const res = response();
    await checkIn({
      user: { userId: new mongoose.Types.ObjectId().toString() },
      body: { latitude: 18.5, longitude: 73.8, accuracy: 10 },
    }, res);

    assert.equal(res.code, 400);
    assert.match(res.body.message, /Selfie is mandatory/);
    assert.equal(created, false);
  } finally {
    Attendance.create = originalCreate;
  }
});

test("check-in accepts a usable initial GPS fix but rejects accuracy worse than its separate limit", async () => {
  const inaccurateResponse = response();
  await checkIn(
    {
      user: { userId: new mongoose.Types.ObjectId().toString() },
      body: { latitude: 18.5, longitude: 73.8, accuracy: 201 },
      file: { path: "selfie.jpg" },
    },
    inaccurateResponse
  );

  assert.equal(inaccurateResponse.code, 400);
  assert.match(inaccurateResponse.body.message, /within 200 metres/);

  for (const invalidAccuracy of ["", "undefined", "NaN", "-1", "Infinity"]) {
    const invalidResponse = response();
    await checkIn(
      {
        user: { userId: new mongoose.Types.ObjectId().toString() },
        body: { latitude: 18.5, longitude: 73.8, accuracy: invalidAccuracy },
        file: { path: "selfie.jpg" },
      },
      invalidResponse
    );
    assert.equal(invalidResponse.code, 400);
  }
});

test("check-out accepts valid zero coordinates and persists the attendance", async () => {
  const originalFindOne = Attendance.findOne;
  const originalFindOneAndUpdate = Attendance.findOneAndUpdate;
  const originalStoreFind = Store.find;
  const originalCentralFindOneAndUpdate = CentralAttendance.findOneAndUpdate;
  const executiveId = new mongoose.Types.ObjectId().toString();
  const attendance = {
    _id: new mongoose.Types.ObjectId(),
    status: "CHECKED_IN",
    save: async () => {},
  };
  let persistedAttendance = attendance;
  const res = response();

  try {
    Attendance.findOneAndUpdate = async (filter, update) => {
      if (filter.status !== "CHECKED_IN") return null;
      Object.assign(persistedAttendance, update.$set);
      return persistedAttendance;
    };
    CentralAttendance.findOneAndUpdate = async () => {};
    Store.find = () => ({ select: () => ({ lean: async () => [] }) });
    Attendance.findOne = async (filter) => {
      assert.equal(filter.salesExecutive, executiveId);
      assert.equal(filter.date, getTodayDate());
      return attendance;
    };

    await checkOut(
      {
        user: { userId: executiveId },
        body: { latitude: 0, longitude: 0, accuracy: 5 },
      },
      res
    );

    assert.equal(res.code, 200);
    assert.equal(attendance.status, "CHECKED_OUT");
    assert.equal(attendance.checkOut.latitude, 0);
    assert.equal(attendance.checkOut.longitude, 0);

    const checkoutWithoutGps = {
      _id: new mongoose.Types.ObjectId(),
      status: "CHECKED_IN",
      checkIn: { timestamp: new Date(Date.now() - 3600000) },
      save: async () => {},
    };
    persistedAttendance = checkoutWithoutGps;
    Attendance.findOne = async () => checkoutWithoutGps;
    const noGpsResponse = response();
    await checkOut(
      { user: { userId: executiveId }, body: {} },
      noGpsResponse
    );
    assert.equal(noGpsResponse.code, 200);
    assert.equal(checkoutWithoutGps.status, "CHECKED_OUT");
    assert.equal(checkoutWithoutGps.checkOut.latitude, null);

    Attendance.findOne = async () => null;
    const missingCheckInResponse = response();
    await checkOut(
      {
        user: { userId: executiveId },
        body: { latitude: 28.6, longitude: 77.2, accuracy: 10 },
      },
      missingCheckInResponse
    );
    assert.equal(missingCheckInResponse.code, 400);
  } finally {
    Attendance.findOne = originalFindOne;
    Attendance.findOneAndUpdate = originalFindOneAndUpdate;
    CentralAttendance.findOneAndUpdate = originalCentralFindOneAndUpdate;
    Store.find = originalStoreFind;
  }
});

test("today attendance is scoped to the authenticated executive and local date", async () => {
  const originalFindOne = Attendance.findOne;
  const executiveId = new mongoose.Types.ObjectId().toString();
  const record = { _id: "today-record" };

  try {
    Attendance.findOne = async (filter) => {
      assert.deepEqual(filter, {
        salesExecutive: executiveId,
        date: getTodayDate(),
      });
      return record;
    };

    const res = response();
    await getTodayAttendance({ user: { userId: executiveId } }, res);
    assert.equal(res.code, 200);
    assert.equal(res.body.attendance, record);
  } finally {
    Attendance.findOne = originalFindOne;
  }
});

test("history filters are validated and remain scoped to the signed-in executive", async () => {
  const originalFind = Attendance.find;
  const executiveId = new mongoose.Types.ObjectId().toString();
  let capturedFilter;

  try {
    Attendance.find = (filter) => {
      capturedFilter = filter;
      return {
        sort: async () => [{ _id: "record-1" }],
      };
    };

    const res = response();
    await getAttendanceHistory(
      {
        user: { userId: executiveId },
        query: {
          startDate: "2025-01-01",
          endDate: "2025-01-31",
          status: "CHECKED_OUT",
        },
      },
      res
    );
    assert.equal(res.code, 200);
    assert.deepEqual(capturedFilter, {
      salesExecutive: executiveId,
      date: { $gte: "2025-01-01", $lte: "2025-01-31" },
      status: "CHECKED_OUT",
    });

    for (const query of [
      { startDate: "2025-02-30" },
      { startDate: "2025-02-02", endDate: "2025-02-01" },
      { status: "PENDING" },
    ]) {
      const invalidResponse = response();
      await getAttendanceHistory(
        { user: { userId: executiveId }, query },
        invalidResponse
      );
      assert.equal(invalidResponse.code, 400);
    }
  } finally {
    Attendance.find = originalFind;
  }
});

test("live-location updates require an active check-in and validate coordinates", async () => {
  const originalFindOne = Attendance.findOne;
  const executiveId = new mongoose.Types.ObjectId().toString();
  const attendance = {
    status: "CHECKED_IN",
    save: async () => {},
  };

  try {
    Attendance.findOne = async () => attendance;
    const res = response();
    await updateLiveLocation(
      {
        user: { userId: executiveId },
        body: { latitude: 0, longitude: 0, accuracy: 10 },
      },
      res
    );
    assert.equal(res.code, 200);
    assert.equal(res.body.liveLocation.latitude, 0);
    assert.equal(res.body.liveLocation.longitude, 0);

    const invalidResponse = response();
    await updateLiveLocation(
      {
        user: { userId: executiveId },
        body: { latitude: "NaN", longitude: 0 },
      },
      invalidResponse
    );
    assert.equal(invalidResponse.code, 400);
  } finally {
    Attendance.findOne = originalFindOne;
  }
});
