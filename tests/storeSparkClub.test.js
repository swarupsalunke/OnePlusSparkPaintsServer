const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Store = require("../models/superadmin/Store");
const PainterProfile = require("../models/painter/PainterProfile");
const StoreSparkClubTask = require("../models/painter/StoreSparkClubTask");
const StoreSparkClubDailyReport = require("../models/painter/StoreSparkClubDailyReport");
const controller = require("../controllers/superadmin/painterCRMController");

const response = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("Store task queries and completion are limited to assigned Stores", async () => {
  const originalStoreFind = Store.find;
  const originalPainterProfileFind = PainterProfile.find;
  const originalTaskFind = StoreSparkClubTask.find;
  const originalTaskFindOne = StoreSparkClubTask.findOne;
  const storeId = new mongoose.Types.ObjectId();
  const managerId = new mongoose.Types.ObjectId();
  const taskId = new mongoose.Types.ObjectId();
  let listFilter;
  let completionFilter;
  const taskRecord = {
    _id: taskId,
    storeId,
    status: "PENDING",
    statusHistory: [],
    async save() {},
    async populate() { return this; },
  };

  Store.find = () => ({
    select() { return this; },
    lean: async () => [{ _id: storeId }],
  });
  PainterProfile.find = () => ({
    select() { return this; },
    lean: async () => [],
  });
  StoreSparkClubTask.find = (filter) => {
    listFilter = filter;
    return {
      populate() { return this; },
      sort() { return this; },
      lean: async () => [],
    };
  };
  StoreSparkClubTask.findOne = async (filter) => {
    completionFilter = filter;
    return taskRecord;
  };

  try {
    const req = {
      storeUser: { _id: managerId, role: "STORE_MANAGER", assignedStoreIds: [String(storeId)] },
      user: { userId: managerId, role: "STORE_MANAGER" },
      query: {},
    };
    const listResponse = response();
    await controller.getStoreSparkClubTasks(req, listResponse);
    assert.equal(listResponse.statusCode, 200);
    assert.deepEqual(listFilter.storeId.$in, [String(storeId)]);

    req.params = { taskId };
    req.body = { status: "COMPLETED" };
    const completionResponse = response();
    await controller.updateStoreSparkClubTaskStatus(req, completionResponse);
    assert.equal(completionResponse.statusCode, 200);
    assert.deepEqual(completionFilter.storeId.$in, [String(storeId)]);
    assert.equal(taskRecord.status, "COMPLETED");
    assert.equal(taskRecord.statusHistory.length, 1);
    assert.equal(String(taskRecord.statusHistory[0].changedBy), String(managerId));
  } finally {
    Store.find = originalStoreFind;
    PainterProfile.find = originalPainterProfileFind;
    StoreSparkClubTask.find = originalTaskFind;
    StoreSparkClubTask.findOne = originalTaskFindOne;
  }
});

test("Company Admin can assign a task and Store activity reports retain submitted metrics", async () => {
  const originalStoreFindOne = Store.findOne;
  const originalTaskCreate = StoreSparkClubTask.create;
  const originalReportCreate = StoreSparkClubDailyReport.create;
  const storeId = new mongoose.Types.ObjectId();
  const adminId = new mongoose.Types.ObjectId();
  let createdTask;
  let createdReport;

  Store.findOne = () => ({
    select() { return this; },
    lean: async () => ({ _id: storeId }),
  });
  StoreSparkClubTask.create = async (data) => {
    createdTask = data;
    return {
      _id: new mongoose.Types.ObjectId(),
      ...data,
      async populate() { return this; },
    };
  };
  StoreSparkClubDailyReport.create = async (data) => {
    createdReport = data;
    return {
      _id: new mongoose.Types.ObjectId(),
      ...data,
      async populate() { return this; },
    };
  };

  try {
    const adminRequest = {
      storeUser: { _id: adminId, role: "SUPER_ADMIN" },
      user: { userId: adminId, role: "SUPER_ADMIN" },
      body: { storeId: String(storeId), title: "Contact inactive Painters", dueDate: "2026-12-20" },
    };
    const taskResponse = response();
    await controller.createStoreSparkClubTask(adminRequest, taskResponse);
    assert.equal(taskResponse.statusCode, 201);
    assert.equal(String(createdTask.storeId), String(storeId));
    assert.equal(String(createdTask.assignedBy), String(adminId));

    const reportResponse = response();
    await controller.createStoreSparkClubDailyReport({
      ...adminRequest,
      body: {
        storeId: String(storeId),
        reportDate: "2026-12-18",
        registrationsContacted: "2",
        pendingKycContacted: "3",
        inactivePaintersContacted: "4",
        followUpsCompleted: "5",
        feedbackCollected: "1",
        tokenIssuesReported: "0",
        notes: "Follow-ups completed",
        nextDayPlan: "Call remaining pending KYC Painters",
      },
    }, reportResponse);
    assert.equal(reportResponse.statusCode, 201);
    assert.equal(createdReport.registrationsContacted, 2);
    assert.equal(createdReport.pendingKycContacted, 3);
    assert.equal(createdReport.followUpsCompleted, 5);
    assert.equal(String(createdReport.submittedBy), String(adminId));
  } finally {
    Store.findOne = originalStoreFindOne;
    StoreSparkClubTask.create = originalTaskCreate;
    StoreSparkClubDailyReport.create = originalReportCreate;
  }
});
