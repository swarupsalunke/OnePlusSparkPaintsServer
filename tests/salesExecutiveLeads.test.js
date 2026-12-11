const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const User = require("../models/superadmin/User");
const SalesExecutiveLead = require("../models/salesExecutive/SalesExecutiveLead");
const {
  createLead,
  getAllLeads,
  getLeadById,
  updateLead,
  deleteLead,
} = require("../controllers/salesExecutive/salesExecutiveLeadController");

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

const validLeadBody = {
  customerName: "Customer",
  contactDetails: "123",
  businessType: "Dealer",
  address: "Address",
  productInterest: "Paint",
  estimatedBusiness: 100,
  source: "Referral",
};

test("lead creation always assigns ownership to the authenticated executive", async () => {
  const originalCreate = SalesExecutiveLead.create;
  const originalFindUser = User.findById;
  const executiveId = new mongoose.Types.ObjectId().toString();
  const otherExecutiveId = new mongoose.Types.ObjectId().toString();
  let createdLead;

  try {
    User.findById = async () => null;
    SalesExecutiveLead.create = async (lead) => {
      createdLead = lead;
      return { ...lead, _id: new mongoose.Types.ObjectId() };
    };

    const res = response();
    await createLead({
      user: { userId: executiveId },
      body: { ...validLeadBody, assignedTo: otherExecutiveId },
    }, res);

    assert.equal(res.code, 201);
    assert.equal(createdLead.assignedTo, executiveId);
    assert.equal(res.body.lead.assignedTo, executiveId);
  } finally {
    SalesExecutiveLead.create = originalCreate;
    User.findById = originalFindUser;
  }
});

test("lead creation rejects invalid field values with a client error", async () => {
  const originalCreate = SalesExecutiveLead.create;
  const executiveId = new mongoose.Types.ObjectId().toString();

  try {
    SalesExecutiveLead.create = async () => {
      const error = new Error("Invalid business type");
      error.name = "ValidationError";
      throw error;
    };

    const res = response();
    await createLead({
      user: { userId: executiveId },
      body: { ...validLeadBody, businessType: "Other" },
    }, res);

    assert.equal(res.code, 400);
    assert.equal(res.body.success, false);
  } finally {
    SalesExecutiveLead.create = originalCreate;
  }
});

test("lead list preserves response envelope and returns only the executive's assignment", async () => {
  const originalFind = SalesExecutiveLead.find;
  const executiveId = new mongoose.Types.ObjectId().toString();
  const leads = [{ _id: new mongoose.Types.ObjectId() }];
  let query;

  try {
    SalesExecutiveLead.find = (filter) => {
      query = filter;
      return {
        populate() {
          return this;
        },
        sort: async () => leads,
      };
    };

    const res = response();
    await getAllLeads({ user: { userId: executiveId } }, res);

    assert.deepEqual(query, { assignedTo: executiveId });
    assert.equal(res.code, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.count, 1);
    assert.deepEqual(res.body.leads, leads);
  } finally {
    SalesExecutiveLead.find = originalFind;
  }
});

test("single-lead reads and mutations are constrained to the authenticated owner", async () => {
  const methods = ["findOne", "findOneAndUpdate", "findOneAndDelete"];
  const originals = methods.map((method) => [method, SalesExecutiveLead[method]]);
  const executiveId = new mongoose.Types.ObjectId().toString();
  const leadId = new mongoose.Types.ObjectId().toString();
  const expectedFilter = { _id: leadId, assignedTo: executiveId };
  const seenFilters = [];

  try {
    SalesExecutiveLead.findOne = (filter) => {
      seenFilters.push(filter);
      return { populate: async () => null };
    };
    SalesExecutiveLead.findOneAndUpdate = (filter) => {
      seenFilters.push(filter);
      return { populate: async () => null };
    };
    SalesExecutiveLead.findOneAndDelete = async (filter) => {
      seenFilters.push(filter);
      return null;
    };

    const req = {
      user: { userId: executiveId },
      params: { id: leadId },
      body: { status: "Qualified" },
    };

    const readRes = response();
    await getLeadById(req, readRes);
    const updateRes = response();
    await updateLead(req, updateRes);
    const deleteRes = response();
    await deleteLead(req, deleteRes);

    assert.deepEqual(seenFilters, [expectedFilter, expectedFilter, expectedFilter]);
    assert.deepEqual([readRes.code, updateRes.code, deleteRes.code], [404, 404, 404]);
  } finally {
    originals.forEach(([method, original]) => {
      SalesExecutiveLead[method] = original;
    });
  }
});

test("sales executives cannot reassign leads and malformed lead IDs are rejected", async () => {
  const originalUpdate = SalesExecutiveLead.findOneAndUpdate;
  let updateCalled = false;
  const executiveId = new mongoose.Types.ObjectId().toString();

  try {
    SalesExecutiveLead.findOneAndUpdate = () => {
      updateCalled = true;
      return { populate: async () => null };
    };

    const reassignmentRes = response();
    await updateLead({
      user: { userId: executiveId },
      params: { id: new mongoose.Types.ObjectId().toString() },
      body: { assignedTo: new mongoose.Types.ObjectId().toString() },
    }, reassignmentRes);
    assert.equal(reassignmentRes.code, 400);
    assert.equal(updateCalled, false);

    const invalidIdRes = response();
    await getLeadById({
      user: { userId: executiveId },
      params: { id: "not-an-id" },
    }, invalidIdRes);
    assert.equal(invalidIdRes.code, 400);
  } finally {
    SalesExecutiveLead.findOneAndUpdate = originalUpdate;
  }
});

