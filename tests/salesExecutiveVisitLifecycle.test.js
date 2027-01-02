const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Visit = require("../models/superadmin/Visit");
const Route = require("../models/superadmin/Route");
const User = require("../models/superadmin/User");
const controller = require("../controllers/salesExecutive/salesExecutiveBeatController");
const adminVisitController = require("../controllers/superadmin/salesVisitController");
const salesVisitRouter = require("../routes/superadmin/salesVisitRoutes");

const response = () => ({
  status(code) { this.code = code; return this; },
  json(body) { this.body = body; return this; },
});

test("visit schema supports backward-compatible actual check-in/out and multiple meetings", async () => {
  const visit = new Visit({
    visitType: "DEALER",
    customerName: "Dealer A",
    visitDate: "2027-01-02",
    actualCheckIn: {
      timestamp: new Date(),
      latitude: 0,
      longitude: 0,
      accuracy: 25,
    },
    meetings: [
      { customerName: "Buyer 1", meetingAt: new Date(), productDiscussion: "Interior paint" },
      { customerName: "Buyer 2", meetingAt: new Date(), followUpRequired: true },
    ],
  });

  await visit.validate();
  assert.equal(visit.meetings.length, 2);
  assert.equal(visit.meetings[0].customerName, "Buyer 1");
  assert.equal(visit.actualCheckIn.latitude, 0);
  assert.ok(Visit.schema.indexes().some(([index]) => index.assignedTo === 1 && index.visitDate === 1));
});

test("assigned visit check-in requires valid GPS and saves server time plus accuracy", async () => {
  const originalFindOneAndUpdate = Visit.findOneAndUpdate;
  let captured;
  const visit = { _id: "visit-1", visitStatus: "IN_PROGRESS", actualCheckIn: {} };

  try {
    Visit.findOneAndUpdate = async (...args) => {
      captured = args;
      return visit;
    };
    const invalid = response();
    await controller.startVisit({
      params: { id: "visit-1" },
      visitAssignees: ["executive-1"],
      body: { latitude: 91, longitude: 10, accuracy: 5 },
    }, invalid);
    assert.equal(invalid.code, 400);

    const res = response();
    await controller.startVisit({
      params: { id: "visit-1" },
      visitAssignees: ["executive-1"],
      body: { latitude: 0, longitude: 0, accuracy: 42 },
    }, res);

    assert.equal(res.code, 200);
    assert.deepEqual(captured[0].assignedTo.$in, ["executive-1"]);
    assert.deepEqual(captured[0].visitStatus.$in, ["PLANNED", "RESCHEDULED"]);
    assert.equal(captured[1].$set.visitStatus, "IN_PROGRESS");
    assert.equal(captured[1].$set.actualCheckIn.latitude, 0);
    assert.equal(captured[1].$set.actualCheckIn.accuracy, 42);
    assert.ok(captured[1].$set.actualCheckIn.timestamp instanceof Date);
  } finally {
    Visit.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("assigned visit check-out records final GPS, duration and atomic completed status", async () => {
  const originals = { findOne: Visit.findOne, findOneAndUpdate: Visit.findOneAndUpdate };
  const startedAt = new Date(Date.now() - 3 * 60 * 1000);
  let update;

  try {
    Visit.findOne = async () => ({ actualCheckIn: { timestamp: startedAt } });
    Visit.findOneAndUpdate = async (filter, patch) => {
      update = { filter, patch };
      return { visitStatus: patch.$set.visitStatus, ...patch.$set };
    };
    const res = response();
    await controller.checkOutVisit({
      params: { id: new mongoose.Types.ObjectId().toString() },
      visitAssignees: ["executive-1"],
      body: { latitude: 18.5, longitude: 73.8, accuracy: 30 },
    }, res);

    assert.equal(res.code, 200);
    assert.equal(update.filter.visitStatus, "IN_PROGRESS");
    assert.deepEqual(update.filter.assignedTo.$in, ["executive-1"]);
    assert.equal(update.patch.$set.visitStatus, "COMPLETED");
    assert.ok(update.patch.$set.visitDurationSeconds >= 180);
    assert.equal(update.patch.$set.actualCheckOut.accuracy, 30);
    assert.equal(update.patch.$set["gpsTracking.enabled"], false);
  } finally {
    Visit.findOne = originals.findOne;
    Visit.findOneAndUpdate = originals.findOneAndUpdate;
  }
});

test("assigned visit meetings append and update separately without accepting unassigned IDs", async () => {
  const originalFindOneAndUpdate = Visit.findOneAndUpdate;
  const requests = [];
  const meetingRows = [];
  try {
    Visit.findOneAndUpdate = async (filter, update) => {
      requests.push({ filter, update });
      if (update.$push) {
        meetingRows.push({ _id: new mongoose.Types.ObjectId(), ...update.$push.meetings });
      }
      return { meetings: [...meetingRows] };
    };

    for (const customerName of ["Customer A", "Customer B"]) {
      const res = response();
      await controller.addMeeting({
        params: { id: "assigned-visit" },
        visitAssignees: ["executive-1"],
        body: { customerName, meetingAt: new Date().toISOString(), followUpRequired: false },
      }, res);
      assert.equal(res.code, 201);
    }

    assert.equal(meetingRows.length, 2);
    assert.deepEqual(requests[0].filter.assignedTo.$in, ["executive-1"]);
    assert.equal(requests[0].filter.visitStatus, "IN_PROGRESS");

    const meetingId = String(meetingRows[0]._id);
    const updateResponse = response();
    await controller.updateMeeting({
      params: { id: "assigned-visit", meetingId },
      visitAssignees: ["executive-1"],
      body: { meetingOutcome: "Order discussion" },
    }, updateResponse);
    assert.equal(updateResponse.code, 200);
    assert.equal(requests[2].update.$set["meetings.$.meetingOutcome"], "Order discussion");
    assert.equal(requests[2].filter["meetings._id"], meetingId);

    const invalid = response();
    await controller.addMeeting({
      params: { id: "assigned-visit" },
      visitAssignees: ["executive-1"],
      body: { customerName: "", meetingAt: "bad-date" },
    }, invalid);
    assert.equal(invalid.code, 400);
  } finally {
    Visit.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test("admin route assignment validates the executive and accepts only route fields", async () => {
  const originalUserFindOne = User.findOne;
  const originalRouteCreate = Route.create;
  let created;
  try {
    User.findOne = () => ({
      select: async () => ({ userId: "exec-1", name: "Sales Executive" }),
    });
    Route.create = async (fields) => {
      created = fields;
      return fields;
    };
    const res = response();
    await adminVisitController.createRoute({
      body: {
        routeName: "North Route",
        territory: "North",
        assignedTo: "exec-1",
        status: "ACTIVE",
        unauthorizedField: "must not be persisted",
      },
    }, res);

    assert.equal(res.code, 201);
    assert.equal(created.assignedTo, "exec-1");
    assert.equal(Object.prototype.hasOwnProperty.call(created, "unauthorizedField"), false);

    User.findOne = () => ({
      select: async () => null,
    });
    const invalidAssignment = response();
    await adminVisitController.createRoute({
      body: { routeName: "Other", territory: "South", assignedTo: "not-an-executive" },
    }, invalidAssignment);
    assert.equal(invalidAssignment.code, 400);
  } finally {
    User.findOne = originalUserFindOne;
    Route.create = originalRouteCreate;
  }
});

test("admin sales visit endpoints require an authenticated administrator role", async () => {
  const previousSecret = process.env.JWT_SECRET;
  let server;
  try {
    process.env.JWT_SECRET = "sales-visit-auth-test-secret";
    const express = require("express");
    const jwt = require("jsonwebtoken");
    const app = express();
    app.use("/sales-visits", salesVisitRouter);
    server = await new Promise((resolve) => {
      const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
    });
    const url = `http://127.0.0.1:${server.address().port}/sales-visits/dashboard`;
    assert.equal((await fetch(url)).status, 401);
    const salesExecutiveToken = jwt.sign(
      { userId: "executive-1", role: "SALES_EXECUTIVE" },
      process.env.JWT_SECRET
    );
    assert.equal((await fetch(url, {
      headers: { Authorization: `Bearer ${salesExecutiveToken}` },
    })).status, 403);
  } finally {
    if (server) await new Promise((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve())
    );
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
