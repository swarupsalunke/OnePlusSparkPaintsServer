const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const express = require("express");
const jwt = require("jsonwebtoken");
const FollowUp = require("../models/salesExecutive/followUpModel");
const User = require("../models/superadmin/User");
const controller = require("../controllers/salesExecutive/followUpController");
const routes = require("../routes/salesExecutive/FollowUpRoutes");

const id = () => new mongoose.Types.ObjectId().toString();
const response = () => ({
  status(code) { this.code = code; return this; },
  json(body) { this.body = body; return this; },
});
const valid = {
  customerType: "Dealer", customerName: "Customer", reason: "Order",
  followUpDate: "2026-03-01", followUpTime: "14:30", status: "Pending",
};

test("follow-up routes require authentication and sales executive role", async () => {
  const previous = process.env.JWT_SECRET;
  const originalFind = FollowUp.find;
  let server;
  try {
    process.env.JWT_SECRET = "test-follow-up-secret";
    const app = express();
    app.use(express.json());
    app.use("/follow-ups", routes);
    server = await new Promise((resolve) => {
      const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
    });
    const base = `http://127.0.0.1:${server.address().port}/follow-ups`;
    const token = jwt.sign({ userId: id(), role: "DEALER" }, process.env.JWT_SECRET);
    for (const [method, suffix] of [["GET", ""], ["POST", ""], ["GET", `/${id()}`], ["PUT", `/${id()}`], ["PUT", `/${id()}/status`], ["DELETE", `/${id()}`]]) {
      assert.equal((await fetch(base + suffix, { method })).status, 401);
      assert.equal((await fetch(base + suffix, { method, headers: { Authorization: `Bearer ${token}` } })).status, 403);
    }
    const executive = id();
    FollowUp.find = (filter) => {
      assert.equal(filter.salesExecutiveId, executive);
      return { sort: async () => [] };
    };
    const executiveToken = jwt.sign({ userId: executive, role: "SALES_EXECUTIVE" }, process.env.JWT_SECRET);
    const allowed = await fetch(base, { headers: { Authorization: `Bearer ${executiveToken}` } });
    assert.equal(allowed.status, 200);
    assert.deepEqual((await allowed.json()).followUps, []);
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    FollowUp.find = originalFind;
    if (previous === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous;
  }
});

test("creation assigns the authenticated owner and validates schedules and input", async () => {
  const originalCreate = FollowUp.create, originalUser = User.findById;
  const executive = id();
  let created = 0;
  try {
    User.findById = async () => null;
    FollowUp.create = async (data) => { created += 1; return { ...data, _id: id() }; };
    const res = response();
    await controller.createFollowUp({ user: { userId: executive }, body: { ...valid, customerName: "  Customer  ", salesExecutiveId: id() } }, res);
    assert.equal(res.code, 201);
    assert.equal(res.body.followUp.salesExecutiveId, executive);
    assert.equal(res.body.followUp.customerName, "Customer");
    for (const changes of [
      { customerName: "  " }, { customerType: "Invalid" }, { reason: "Invalid" },
      { customerType: "Painter" },
      { followUpDate: "2026-02-29" }, { followUpTime: "24:00" }, { notes: {} },
      { status: "Rescheduled" }, { status: "Rescheduled", nextFollowUpDate: "2026-02-28" },
      { status: "Rescheduled", nextFollowUpDate: "2026-02-30" },
    ]) {
      const invalid = response();
      await controller.createFollowUp({ user: { userId: executive }, body: { ...valid, ...changes } }, invalid);
      assert.equal(invalid.code, 400, JSON.stringify(changes));
    }
    assert.equal(created, 1);
    await assert.rejects(new FollowUp(valid).validate(), (error) => Boolean(error.errors.salesExecutiveId));
  } finally {
    FollowUp.create = originalCreate;
    User.findById = originalUser;
  }
});

test("list, detail, updates and deletion are scoped to the authenticated executive", async () => {
  const originalFind = FollowUp.find, originalFindOne = FollowUp.findOne, originalUser = User.findById;
  const executive = id(), other = id(), followUpId = id();
  let saved = 0, deleted = 0;
  const record = {
    ...valid, _id: followUpId, salesExecutiveId: executive, nextFollowUpDate: "",
    async save() { saved += 1; },
    async deleteOne() { deleted += 1; },
  };
  try {
    User.findById = async () => null;
    FollowUp.find = (filter) => {
      assert.equal(filter.salesExecutiveId, executive);
      return { sort: async () => [record] };
    };
    FollowUp.findOne = async (filter) => {
      assert.equal(filter._id, followUpId);
      return filter.salesExecutiveId === executive ? record : null;
    };
    const list = response();
    await controller.getFollowUps({ user: { userId: executive } }, list);
    assert.equal(list.body.count, 1);
    for (const fn of [controller.getFollowUpById, controller.updateFollowUp, controller.updateFollowUpStatus, controller.deleteFollowUp]) {
      const res = response();
      await fn({ user: { userId: other }, params: { id: followUpId }, body: { status: "Completed" } }, res);
      assert.equal(res.code, 404);
    }
    const detail = response();
    await controller.getFollowUpById({ user: { userId: executive }, params: { id: followUpId } }, detail);
    assert.equal(detail.body.followUp._id, followUpId);
    const invalid = response();
    await controller.updateFollowUpStatus({ user: { userId: executive }, params: { id: followUpId }, body: { status: "Rescheduled" } }, invalid);
    assert.equal(invalid.code, 400);
    const reschedule = response();
    await controller.updateFollowUpStatus({ user: { userId: executive }, params: { id: followUpId }, body: { status: "Rescheduled", nextFollowUpDate: "2026-03-05" } }, reschedule);
    assert.equal(reschedule.code, 200);
    assert.equal(record.followUpDate, "2026-03-01");
    assert.equal(record.nextFollowUpDate, "2026-03-05");
    const edit = response();
    await controller.updateFollowUp({ user: { userId: executive }, params: { id: followUpId }, body: { notes: "Updated" } }, edit);
    assert.equal(edit.code, 200);
    assert.equal(record.notes, "Updated");
    const complete = response();
    await controller.updateFollowUpStatus({ user: { userId: executive }, params: { id: followUpId }, body: { status: "Completed" } }, complete);
    assert.equal(complete.code, 200);
    assert.equal(record.nextFollowUpDate, "2026-03-05");
    assert.equal(saved, 3);
    const remove = response();
    await controller.deleteFollowUp({ user: { userId: executive }, params: { id: followUpId } }, remove);
    assert.equal(remove.code, 200);
    assert.equal(deleted, 1);
    const badId = response();
    await controller.getFollowUpById({ user: { userId: executive }, params: { id: "invalid" } }, badId);
    assert.equal(badId.code, 400);
  } finally {
    FollowUp.find = originalFind; FollowUp.findOne = originalFindOne; User.findById = originalUser;
  }
});

test("legacy Painter follow-ups remain readable but cannot be edited or deleted", async () => {
  const originalFindOne = FollowUp.findOne;
  const executive = id();
  const record = {
    ...valid,
    _id: id(),
    customerType: "Painter",
    salesExecutiveId: executive,
    save: async () => assert.fail("Legacy Painter follow-up should not be edited"),
    deleteOne: async () => assert.fail("Legacy Painter follow-up should not be deleted"),
  };
  try {
    FollowUp.findOne = async () => record;
    const detail = response();
    await controller.getFollowUpById({ user: { userId: executive }, params: { id: record._id } }, detail);
    assert.equal(detail.code, 200);
    assert.equal(detail.body.followUp.customerType, "Painter");

    for (const fn of [controller.updateFollowUpStatus, controller.deleteFollowUp]) {
      const res = response();
      await fn({
        user: { userId: executive },
        params: { id: record._id },
        body: { status: "Completed" },
      }, res);
      assert.equal(res.code, 400);
    }
  } finally {
    FollowUp.findOne = originalFindOne;
  }
});

test("concurrent update conflicts are reported rather than silently overwritten", async () => {
  const original = FollowUp.findOne;
  try {
    FollowUp.findOne = async () => ({
      ...valid,
      async save() { const error = new Error("conflict"); error.name = "VersionError"; throw error; },
    });
    const res = response();
    await controller.updateFollowUp({ user: { userId: id() }, params: { id: id() }, body: { notes: "test" } }, res);
    assert.equal(res.code, 409);
  } finally {
    FollowUp.findOne = original;
  }
});
