const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const PainterLead = require("../models/painter/PainterLead");
const PainterFollowUpNote = require("../models/painter/PainterFollowUpNote");
const controller = require("../controllers/painter/painterFollowUpController");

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

test("Painter follow-up list only queries leads assigned to the signed-in Painter", async () => {
  const originalLeadFind = PainterLead.find;
  const originalNoteFind = PainterFollowUpNote.find;
  const painterId = new mongoose.Types.ObjectId();
  const leadId = new mongoose.Types.ObjectId();
  let leadFilter;
  let noteFilter;
  const records = [{ _id: new mongoose.Types.ObjectId(), lead: leadId }];

  PainterLead.find = (filter) => {
    leadFilter = filter;
    return {
      select() { return this; },
      lean: async () => [{ _id: leadId }],
    };
  };
  PainterFollowUpNote.find = (filter) => {
    noteFilter = filter;
    return {
      populate() { return this; },
      sort: async () => records,
    };
  };

  try {
    const res = response();
    await controller.getFollowUps({ user: { userId: painterId } }, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(leadFilter, { assignedPainter: painterId });
    assert.deepEqual(noteFilter, { lead: { $in: [leadId] } });
    assert.deepEqual(res.body.followUps, records);
  } finally {
    PainterLead.find = originalLeadFind;
    PainterFollowUpNote.find = originalNoteFind;
  }
});

test("Painter cannot retrieve or write follow-ups for another Painter's lead", async () => {
  const originalLeadFindOne = PainterLead.findOne;
  const originalNoteCreate = PainterFollowUpNote.create;
  const painterId = new mongoose.Types.ObjectId();
  const leadId = new mongoose.Types.ObjectId();
  let leadFilter;
  let created = false;

  PainterLead.findOne = (filter) => {
    leadFilter = filter;
    return {
      select() { return this; },
      lean: async () => null,
      then(resolve, reject) { return Promise.resolve(null).then(resolve, reject); },
    };
  };
  PainterFollowUpNote.create = async () => {
    created = true;
  };

  try {
    const readResponse = response();
    await controller.getFollowUpsByLead({
      user: { userId: painterId },
      params: { leadId: String(leadId) },
    }, readResponse);
    assert.equal(readResponse.statusCode, 404);
    assert.deepEqual(leadFilter, { _id: String(leadId), assignedPainter: painterId });

    const writeResponse = response();
    await controller.createFollowUp({
      user: { userId: painterId },
      body: { lead: String(leadId), note: "Private note", nextFollowUp: "2026-12-20T09:00:00Z" },
    }, writeResponse);
    assert.equal(writeResponse.statusCode, 404);
    assert.equal(created, false);
  } finally {
    PainterLead.findOne = originalLeadFindOne;
    PainterFollowUpNote.create = originalNoteCreate;
  }
});

test("Painter follow-up endpoints require an authenticated Painter identity", async () => {
  const originalLeadFind = PainterLead.find;
  let queried = false;
  PainterLead.find = () => {
    queried = true;
    throw new Error("Should not query leads without an identity");
  };

  try {
    const res = response();
    await controller.getFollowUps({ user: {} }, res);
    assert.equal(res.statusCode, 401);
    assert.equal(queried, false);
  } finally {
    PainterLead.find = originalLeadFind;
  }
});
