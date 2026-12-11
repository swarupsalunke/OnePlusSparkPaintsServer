const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const express = require("express");
const jwt = require("jsonwebtoken");
const User = require("../models/superadmin/User");
const Product = require("../models/superadmin/Product");
const PainterProfile = require("../models/painter/PainterProfile");
const Complaint = require("../models/salesExecutive/Complaint");
const Target = require("../models/salesExecutive/Target");
const SalesOrder = require("../models/salesExecutive/SalesOrder");
const Collection = require("../models/salesExecutive/Collection");
const DealerRegistration = require("../models/salesExecutive/DealerRegistration");
const PainterRegistration = require("../models/salesExecutive/PainterRegistration");
const complaintRoutes = require("../routes/salesExecutive/complaintRoutes");
const { createComplaint, getMyComplaints } = require("../controllers/salesExecutive/complaintController");
const { getMyTargetDashboard } = require("../controllers/salesExecutive/targetController");

const id = () => new mongoose.Types.ObjectId();
const response = () => ({
  status(code) { this.code = code; return this; },
  json(body) { this.body = body; return this; },
});

test("complaints are scoped to their executive and reject nonexistent or wrong-type entities", async () => {
  const originals = { find: Complaint.find, create: Complaint.create, user: User.findById, userExists: User.exists, painter: PainterProfile.exists, product: Product.exists };
  const executive = id(), entityId = id();
  try {
    Complaint.find = (filter) => {
      assert.equal(String(filter.createdBy), String(executive));
      const query = { populate() { return this; }, sort: async () => [] };
      return query;
    };
    const history = response();
    await getMyComplaints({ user: { userId: executive } }, history);
    assert.equal(history.code, 200);
    User.findById = async () => ({ _id: executive, role: "SALES_EXECUTIVE" });
    User.exists = async (filter) => { assert.equal(filter.role, "DEALER"); return null; };
    PainterProfile.exists = async () => null;
    Product.exists = async () => null;
    let created = 0;
    Complaint.create = async (data) => { created += 1; return data; };
    for (const [type, field] of [["DEALER", "dealer"], ["PAINTER", "painter"], ["PRODUCT", "product"]]) {
      const res = response();
      await createComplaint({ user: { userId: executive }, body: { complaintType: type, priority: "HIGH", description: "Issue", [field]: entityId } }, res);
      assert.equal(res.code, 404);
    }
    User.exists = async () => ({ _id: entityId });
    const accepted = response();
    await createComplaint({ user: { userId: executive }, body: { complaintType: "DEALER", dealer: entityId, priority: "HIGH", description: "  Issue  " } }, accepted);
    assert.equal(accepted.code, 201);
    assert.equal(accepted.body.complaint.description, "Issue");
    const invalid = response();
    await createComplaint({ user: { userId: executive }, body: { complaintType: "SERVICE", priority: "HIGH", description: "x".repeat(3001) } }, invalid);
    assert.equal(invalid.code, 400);
    assert.equal(created, 1);
  } finally {
    Complaint.find = originals.find; Complaint.create = originals.create; User.findById = originals.user;
    User.exists = originals.userExists; PainterProfile.exists = originals.painter; Product.exists = originals.product;
  }
});

test("complaint uploads return JSON errors for invalid image types", async () => {
  const previous = process.env.JWT_SECRET;
  let server;
  try {
    process.env.JWT_SECRET = "test-complaint-secret";
    const app = express();
    app.use("/complaints", complaintRoutes);
    server = await new Promise((resolve) => {
      const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
    });
    const token = jwt.sign({ userId: String(id()), role: "SALES_EXECUTIVE" }, process.env.JWT_SECRET);
    const body = new FormData();
    body.append("images", new Blob(["not an image"]), "document.pdf");
    const res = await fetch(`http://127.0.0.1:${server.address().port}/complaints`, {
      method: "POST", headers: { Authorization: `Bearer ${token}` }, body,
    });
    assert.equal(res.status, 400);
    assert.match((await res.json()).message, /File type not allowed/);
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (previous === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous;
  }
});

test("target dashboard reports executive-scoped current-period indicators and identity", async () => {
  const originals = { target: Target.findOne, orders: SalesOrder.aggregate, collections: Collection.aggregate, dealers: DealerRegistration.countDocuments, painters: PainterRegistration.countDocuments };
  const executive = id();
  try {
    Target.findOne = async () => ({ targetAmount: 1000, incentiveTargetPercent: 80 });
    SalesOrder.aggregate = async (pipeline) => {
      const match = pipeline[0].$match;
      assert.equal(String(match.salesExecutive), String(executive));
      assert.equal(match.status, "Delivered");
      return [{ salesValue: 800, orderCount: 2, productVolume: 4 }];
    };
    Collection.aggregate = async (pipeline) => {
      const match = pipeline[0].$match;
      assert.equal(String(match.salesExecutive), String(executive));
      assert.equal(match.status, "Verified");
      assert.ok(match.paymentDate.$gte < match.paymentDate.$lt);
      return [{ total: 250 }];
    };
    DealerRegistration.countDocuments = async (filter) => {
      assert.equal(String(filter.salesExecutive), String(executive));
      return 2;
    };
    PainterRegistration.countDocuments = async (filter) => {
      assert.equal(String(filter.salesExecutive), String(executive));
      return 3;
    };
    const res = response();
    await getMyTargetDashboard({ user: { userId: executive } }, res);
    assert.equal(res.code, 200);
    assert.equal(res.body.salesExecutive._id, String(executive));
    assert.deepEqual(res.body.performanceIndicators, { salesValue: 800, deliveredOrders: 2, productVolume: 4, collections: 250, newDealers: 2, newPainters: 3 });
    assert.equal(res.body.dashboard[0].incentiveEligible, true);
  } finally {
    Target.findOne = originals.target; SalesOrder.aggregate = originals.orders; Collection.aggregate = originals.collections;
    DealerRegistration.countDocuments = originals.dealers; PainterRegistration.countDocuments = originals.painters;
  }
});
