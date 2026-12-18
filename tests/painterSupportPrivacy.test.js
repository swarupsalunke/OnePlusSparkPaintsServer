const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const PainterSupport = require("../models/painter/PainterSupport");
const controller = require("../controllers/painter/painterSupportController");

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

test("Painter support history is queried only for the signed-in Painter", async () => {
  const originalFind = PainterSupport.find;
  const painterId = new mongoose.Types.ObjectId();
  const requests = [{ _id: new mongoose.Types.ObjectId(), painter: painterId }];
  let filter;

  PainterSupport.find = (query) => {
    filter = query;
    return {
      select() { return this; },
      sort() { return this; },
      lean: async () => requests,
    };
  };

  try {
    const res = response();
    await controller.getPainterSupportRequests({ user: { userId: painterId } }, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(filter, { painter: painterId });
    assert.deepEqual(res.body.requests, requests);
  } finally {
    PainterSupport.find = originalFind;
  }
});

test("Painter support requests are linked to the authenticated Painter", async () => {
  const originalCreate = PainterSupport.create;
  const painterId = new mongoose.Types.ObjectId();
  let created;
  PainterSupport.create = async (data) => {
    created = data;
    return data;
  };

  try {
    const res = response();
    await controller.createPainterSupport({
      user: { userId: painterId },
      body: { subject: "Rewards", email: "painter@example.com", message: "Please check my points." },
    }, res);

    assert.equal(res.statusCode, 201);
    assert.equal(String(created.painter), String(painterId));
    assert.equal(created.email, "painter@example.com");
  } finally {
    PainterSupport.create = originalCreate;
  }
});
