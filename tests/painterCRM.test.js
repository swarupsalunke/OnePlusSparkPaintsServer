const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/superadmin/User");
const PainterProfile = require("../models/painter/PainterProfile");
const PainterCRMFollowUp = require("../models/painter/PainterCRMFollowUp");
const painterCRMRoutes = require("../routes/superadmin/painterCRMRoutes");

test("Painter CRM follow-ups retain each entry in the history timeline", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const originalFindById = User.findById;
  const originalFindOne = User.findOne;
  const originalProfileFindOne = PainterProfile.findOne;
  const originalFollowUpCreate = PainterCRMFollowUp.create;
  const originalFollowUpFind = PainterCRMFollowUp.find;
  const originalFollowUpFindOne = PainterCRMFollowUp.findOne;
  const actorId = new mongoose.Types.ObjectId();
  const painterId = new mongoose.Types.ObjectId();
  const saved = [];
  process.env.JWT_SECRET = "painter-crm-test-secret";

  User.findById = () => ({
    select: async () => ({
      _id: actorId,
      role: "SUPER_ADMIN",
      status: "ACTIVE",
      name: "Company Admin",
      toObject() {
        return { _id: actorId, role: "SUPER_ADMIN", status: "ACTIVE", name: "Company Admin" };
      },
    }),
  });
  User.findOne = () => ({
    select: async () => ({
      _id: painterId,
      name: "Test Painter",
      userId: "SPC-001",
      mobile: "9876543210",
    }),
  });
  PainterProfile.findOne = () => ({ lean: async () => null });
  PainterCRMFollowUp.create = async (data) => {
    const record = {
      ...data,
      _id: new mongoose.Types.ObjectId(),
      actor: { _id: actorId, name: "Company Admin", role: "SUPER_ADMIN" },
      async populate() { return this; },
    };
    saved.push(record);
    return record;
  };
  PainterCRMFollowUp.find = () => ({
    populate() { return this; },
    sort() { return this; },
    lean: async () => saved,
  });

  const app = express();
  app.use(express.json());
  app.use("/api/painter-crm", painterCRMRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const token = jwt.sign(
    { userId: String(actorId), role: "SUPER_ADMIN" },
    process.env.JWT_SECRET
  );
  const postFollowUp = async (note, response) => fetch(`${baseUrl}/api/painter-crm/${painterId}/follow-ups`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        purpose: "Regular follow-up",
        contactMethod: "PHONE",
        contactStatus: "CONTACTED",
        response,
        note,
        nextAction: "Check Painter progress",
        status: "PENDING",
        nextFollowUpDate: "2026-12-19",
      }),
    });

  try {
    assert.equal((await postFollowUp("Discussed loyalty points", "Painter asked for points details")).status, 201);
    assert.equal((await postFollowUp("Scheduled rewards walkthrough", "Painter agreed to a walkthrough")).status, 201);
    const firstFollowUp = saved[0];
    firstFollowUp.statusHistory = [];
    firstFollowUp.save = async () => firstFollowUp;
    PainterCRMFollowUp.findOne = async () => firstFollowUp;
    const statusResponse = await fetch(
      `${baseUrl}/api/painter-crm/${painterId}/follow-ups/${firstFollowUp._id}/status`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status: "PENDING" }),
      }
    );
    assert.equal(statusResponse.status, 200);
    assert.equal(firstFollowUp.status, "PENDING");
    assert.equal(firstFollowUp.statusHistory.length, 1);
    assert.equal(String(firstFollowUp.statusHistory[0].changedBy), String(actorId));
    const historyResponse = await fetch(
      `${baseUrl}/api/painter-crm/${painterId}/follow-ups`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const history = await historyResponse.json();
    assert.equal(historyResponse.status, 200);
    assert.equal(history.followUps.length, 2);
    assert.deepEqual(history.followUps.map((item) => item.note), [
      "Discussed loyalty points",
      "Scheduled rewards walkthrough",
    ]);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    User.findById = originalFindById;
    User.findOne = originalFindOne;
    PainterProfile.findOne = originalProfileFindOne;
    PainterCRMFollowUp.create = originalFollowUpCreate;
    PainterCRMFollowUp.find = originalFollowUpFind;
    PainterCRMFollowUp.findOne = originalFollowUpFindOne;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
