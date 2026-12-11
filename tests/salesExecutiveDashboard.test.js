const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const User = require("../models/superadmin/User");
const Visit = require("../models/superadmin/Visit");
const Notification = require("../models/superadmin/notificationModel");
const SalesOrder = require("../models/salesExecutive/SalesOrder");
const SalesExecutiveLead = require("../models/salesExecutive/SalesExecutiveLead");
const Complaint = require("../models/salesExecutive/Complaint");
const FollowUp = require("../models/salesExecutive/followUpModel");
const Target = require("../models/salesExecutive/Target");
const Collection = require("../models/salesExecutive/Collection");
const DealerRegistration = require("../models/salesExecutive/DealerRegistration");
const PainterRegistration = require("../models/salesExecutive/PainterRegistration");
const { getDashboard } = require("../controllers/salesExecutive/dashboardController");
const { createLead } = require("../controllers/salesExecutive/salesExecutiveLeadController");

const response = () => ({
  status(code) { this.code = code; return this; },
  json(body) { this.body = body; return this; },
});

test("dashboard scopes sales and outstanding payments and counts recipient notifications", async () => {
  const executiveId = new mongoose.Types.ObjectId().toString();
  const orderId = new mongoose.Types.ObjectId();
  const paidOrderId = new mongoose.Types.ObjectId();
  const stubs = [
    [User, "findById"],
    [User, "countDocuments"],
    [Visit, "countDocuments"],
    [Notification, "countDocuments"],
    [SalesOrder, "aggregate"],
    [SalesOrder, "countDocuments"],
    [SalesOrder, "find"],
    [SalesExecutiveLead, "countDocuments"],
    [Complaint, "countDocuments"],
    [FollowUp, "countDocuments"],
    [Target, "findOne"],
    [Collection, "aggregate"],
    [DealerRegistration, "countDocuments"],
    [PainterRegistration, "countDocuments"],
  ].map(([model, method]) => [model, method, model[method]]);

  try {
    User.findById = (id) => {
      assert.equal(id, executiveId);
      return { select: () => ({ lean: async () => ({ _id: executiveId, name: "Executive", role: "SALES_EXECUTIVE" }) }) };
    };
    User.countDocuments = async () => 1;
    Target.findOne = (filter) => {
      assert.equal(filter.salesExecutive, executiveId);
      return { lean: async () => ({ targetAmount: 1000 }) };
    };
    Visit.countDocuments = async (filter) => {
      assert.deepEqual(filter.assignedTo.$in, [executiveId, "Executive"]);
      return 3;
    };
    SalesExecutiveLead.countDocuments = async (filter) => {
      assert.equal(filter.assignedTo, executiveId);
      return 4;
    };
    DealerRegistration.countDocuments = async () => 5;
    PainterRegistration.countDocuments = async () => 6;
    let salesQuery = 0;
    SalesOrder.aggregate = async (pipeline) => {
      const match = pipeline[0].$match;
      assert.ok(match.salesExecutive instanceof mongoose.Types.ObjectId);
      assert.equal(match.salesExecutive.toString(), executiveId);
      assert.equal(match.status, "Delivered");
      salesQuery += 1;
      return [{ totalSales: salesQuery === 1 ? 500 : 100 }];
    };
    SalesOrder.countDocuments = async () => 2;
    SalesOrder.find = (filter) => {
      assert.equal(filter.salesExecutive, executiveId);
      return {
        select: () => ({
          lean: async () => [
            { _id: orderId, totalAmount: 500 },
            { _id: paidOrderId, totalAmount: 100 },
          ],
        }),
      };
    };
    Collection.aggregate = async (pipeline) => {
      assert.deepEqual(pipeline[0].$match, {
        salesOrder: { $in: [orderId, paidOrderId] },
        status: "Verified",
      });
      return [
        { _id: orderId, collectedAmount: 200 },
        { _id: paidOrderId, collectedAmount: 150 },
      ];
    };
    Complaint.countDocuments = async () => 7;
    FollowUp.countDocuments = async (filter) => {
      assert.deepEqual(filter, {
        salesExecutiveId: executiveId,
        status: { $in: ["Pending", "Rescheduled"] },
      });
      return 8;
    };
    Notification.countDocuments = async (filter) => {
      assert.deepEqual(filter, {
        status: "SENT",
        userType: { $in: ["ALL_USERS", "SALES_EXECUTIVES"] },
      });
      return 9;
    };

    const res = response();
    await getDashboard({ user: { userId: executiveId } }, res);
    assert.equal(res.code, 200);
    assert.deepEqual(res.body.dashboard, {
      todaySales: 100,
      todayVisits: 3,
      visitWarning: "",
      monthlySales: 500,
      monthlyTarget: 1000,
      achievement: 50,
      pendingCollections: 300,
      pendingOrders: 2,
      todayLeads: 4,
      dealerRegistrations: 5,
      painterRegistrations: 6,
      complaintsPending: 7,
      notifications: 9,
      pendingFollowUps: 8,
    });
  } finally {
    stubs.forEach(([model, method, original]) => { model[method] = original; });
  }
});

test("dashboard rejects invalid executive authentication", async () => {
  const res = response();
  await getDashboard({ user: { userId: "invalid" } }, res);
  assert.equal(res.code, 401);
  assert.equal(res.body.success, false);
});

test("new leads are assigned to their executive so they appear in dashboard counts", async () => {
  const originalCreate = SalesExecutiveLead.create;
  const originalFindUser = User.findById;
  const executiveId = new mongoose.Types.ObjectId().toString();
  try {
    User.findById = async () => null;
    SalesExecutiveLead.create = async (lead) => ({ ...lead, _id: new mongoose.Types.ObjectId() });
    const body = {
      customerName: "Customer",
      contactDetails: "123",
      businessType: "Dealer",
      address: "Address",
      productInterest: "Paint",
      estimatedBusiness: 100,
      source: "Visit",
    };
    const res = response();
    await createLead({ user: { userId: executiveId }, body }, res);
    assert.equal(res.code, 201);
    assert.equal(res.body.lead.assignedTo, executiveId);

    const otherExecutive = new mongoose.Types.ObjectId().toString();
    const assignedRes = response();
    await createLead({ user: { userId: executiveId }, body: { ...body, assignedTo: otherExecutive } }, assignedRes);
    assert.equal(assignedRes.code, 201);
    assert.equal(assignedRes.body.lead.assignedTo, executiveId);
  } finally {
    SalesExecutiveLead.create = originalCreate;
    User.findById = originalFindUser;
  }
});
