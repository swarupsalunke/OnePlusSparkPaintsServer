const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/superadmin/User");
const Visit = require("../models/superadmin/Visit");
const Route = require("../models/superadmin/Route");
const routes = require("../routes/salesExecutive/salesExecutiveBeatRoutes");

test("beat plan lists and updates only assigned visits and validates visit details", async () => {
  const methods = [
    [User, "findById"],
    [User, "countDocuments"],
    [Visit, "find"],
    [Visit, "findOne"],
    [Visit, "findOneAndUpdate"],
    [Route, "find"],
  ].map(([model, method]) => [model, method, model[method]]);
  const previousSecret = process.env.JWT_SECRET;
  const executiveId = new mongoose.Types.ObjectId().toString();
  const visitId = new mongoose.Types.ObjectId().toString();
  const otherId = new mongoose.Types.ObjectId().toString();
  let duplicateName = false;
  let lastFilter;
  let lastUpdate;
  let visit = { _id: visitId, assignedTo: "Executive", visitStatus: "PLANNED" };
  let server;

  try {
    process.env.JWT_SECRET = "beat-plan-test-secret";
    User.findById = () => ({
      select: async () => ({ _id: executiveId, userId: "USR123", name: "Executive", role: "SALES_EXECUTIVE" }),
    });
    User.countDocuments = async () => duplicateName ? 2 : 1;
    Visit.find = (filter) => {
      lastFilter = filter;
      return { sort: async () => filter.assignedTo.$in.includes(visit.assignedTo) ? [visit] : [] };
    };
    Route.find = () => ({ sort: async () => [] });
    Visit.findOne = (filter) => ({
      select: async () =>
        filter._id === visitId && filter.assignedTo.$in.includes(visit.assignedTo) ? visit : null,
    });
    Visit.findOneAndUpdate = async (filter, update) => {
      lastFilter = filter;
      lastUpdate = update.$set;
      const allowedStatuses = Array.isArray(filter.visitStatus?.$in)
        ? filter.visitStatus.$in
        : filter.visitStatus ? [filter.visitStatus] : null;
      if (filter._id !== visitId || !filter.assignedTo.$in.includes(visit.assignedTo) ||
          (allowedStatuses && !allowedStatuses.includes(visit.visitStatus))) return null;
      visit = { ...visit, ...update.$set };
      return visit;
    };

    const app = express();
    app.use(express.json());
    app.use("/beat", routes);
    server = await new Promise((resolve) => {
      const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
    });
    const base = `http://127.0.0.1:${server.address().port}/beat`;
    const token = jwt.sign({ userId: executiveId, role: "SALES_EXECUTIVE" }, process.env.JWT_SECRET);
    const headers = { Authorization: `Bearer ${token}` };

    assert.equal((await fetch(`${base}/my-visits`)).status, 401);
    const dealerToken = jwt.sign({ userId: executiveId, role: "DEALER" }, process.env.JWT_SECRET);
    assert.equal((await fetch(`${base}/my-visits`, { headers: { Authorization: `Bearer ${dealerToken}` } })).status, 403);
    let result = await fetch(`${base}/my-visits`, { headers });
    assert.equal(result.status, 200);
    assert.equal((await result.json()).count, 1);
    assert.deepEqual(lastFilter.assignedTo.$in, [executiveId, "USR123", "Executive"]);

    duplicateName = true;
    result = await fetch(`${base}/my-visits`, { headers });
    const ambiguous = await result.json();
    assert.equal(ambiguous.count, 0);
    assert.match(ambiguous.warning, /same name/);
    assert.deepEqual(lastFilter.assignedTo.$in, [executiveId, "USR123"]);
    assert.equal((await fetch(`${base}/${visitId}/start`, { method: "PATCH", headers })).status, 404);
    duplicateName = false;

    assert.equal((await fetch(`${base}/${otherId}/start`, { method: "PATCH", headers })).status, 404);
    result = await fetch(`${base}/${visitId}/check-in`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ latitude: 19.1, longitude: 72.9, accuracy: 18 }),
    });
    assert.equal(result.status, 200);
    assert.equal((await result.json()).visit.visitStatus, "IN_PROGRESS");
    assert.equal((await fetch(`${base}/${visitId}/check-in`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ latitude: 19.1, longitude: 72.9, accuracy: 18 }),
    })).status, 409);

    const invalid = new FormData();
    invalid.append("latitude", "91");
    invalid.append("longitude", "10");
    result = await fetch(`${base}/${visitId}/details`, { method: "PATCH", headers, body: invalid });
    assert.equal(result.status, 400);

    const invalidDate = new FormData();
    invalidDate.append("followUpDate", "2026-02-30");
    result = await fetch(`${base}/${visitId}/details`, { method: "PATCH", headers, body: invalidDate });
    assert.equal(result.status, 400);

    const invalidStatus = new FormData();
    invalidStatus.append("visitStatus", "COMPLETED");
    result = await fetch(`${base}/${visitId}/details`, { method: "PATCH", headers, body: invalidStatus });
    assert.equal(result.status, 400);

    const data = new FormData();
    data.append("meetingNotes", "Met customer");
    data.append("followUpDate", "");
    data.append("latitude", "19.1");
    data.append("longitude", "72.9");
    data.append("assignedTo", "someone else");
    result = await fetch(`${base}/${visitId}/details`, { method: "PATCH", headers, body: data });
    assert.equal(result.status, 200);
    assert.equal(lastUpdate.visitStatus, undefined);
    assert.equal(lastUpdate.followUpDate, null);
    assert.equal(lastUpdate["gpsTracking.lastLatitude"], 19.1);
    assert.equal(lastUpdate["gpsTracking.lastLongitude"], 72.9);
    assert.equal(lastUpdate["location.latitude"], undefined);
    assert.equal(lastUpdate.assignedTo, undefined);
    assert.deepEqual(lastFilter.assignedTo.$in, [executiveId, "USR123", "Executive"]);

    const badPhoto = new FormData();
    badPhoto.append("visitPhoto", new Blob(["invalid"], { type: "image/bmp" }), "photo.bmp");
    result = await fetch(`${base}/${visitId}/details`, { method: "PATCH", headers, body: badPhoto });
    assert.equal(result.status, 400);
    assert.match((await result.json()).message, /Only JPG/);
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    methods.forEach(([model, method, original]) => { model[method] = original; });
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
