const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const PainterFeedback = require("../models/painter/PainterFeedback");
const PainterVoiceImage = require("../models/painter/PainterVoiceImage");
const PainterVoiceVideo = require("../models/painter/PainterVoiceVideo");
const adminRoutes = require("../routes/superadmin/feedbackRoutes");
const historyRoutes = require("../routes/painter/painterVoiceHistoryRoutes");
const painterRoutes = require("../routes/painter/painterFeedbackRoutes");
const Feedback = require("../models/superadmin/feedbackModel");
const { updateFeedback } = require("../controllers/superadmin/feedbackController");

test("admin can review painter submissions and update their original status", async () => {
  const secret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "voice-test-secret";
  const id = "507f1f77bcf86cd799439011";
  const painterId = "507f1f77bcf86cd799439012";
  const originals = [PainterFeedback, PainterVoiceImage, PainterVoiceVideo].map((model) => ({
    model, find: model.find, findByIdAndUpdate: model.findByIdAndUpdate,
  }));
  const records = [
    { _id: id, title: "Complaint", feedbackType: "COMPLAINT", status: "OPEN", createdAt: new Date(), attachments: ["https://example.com/a"] },
    { _id: id, title: "Site images", status: "OPEN", createdAt: new Date(), images: ["https://example.com/b", "https://example.com/c"] },
    { _id: id, title: "Site video", status: "OPEN", createdAt: new Date(), video: "https://example.com/d" },
  ];
  originals.forEach(({ model }, index) => {
    model.find = () => ({
      populate() { return this; },
      select() { return this; },
      lean: async () => [{ ...records[index], painter: { name: "Painter", city: "Pune" } }],
    });

    model.findByIdAndUpdate = async (recordId, update) => {
      if (recordId !== id) return null;
      Object.assign(records[index], update);
      return records[index];
    };
  });
  const app = express();
  app.use(express.json());
  app.use("/api/feedback", adminRoutes);
  app.use("/api/painter", historyRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const token = (role) => jwt.sign({ userId: painterId, role }, process.env.JWT_SECRET);
  const request = async (path, role, method = "GET", body) => {
    const response = await fetch(base + path, {
      method,
      headers: { Authorization: `Bearer ${token(role)}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  try {
    assert.equal((await request("/api/feedback/painter-submissions", "PAINTER")).status, 403);
    const list = await request("/api/feedback/painter-submissions", "SUPER_ADMIN");
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.submissions.map((item) => item.source), ["feedback", "images", "video"]);
    assert.equal(list.body.submissions[1].attachments.length, 2);
    assert.equal(list.body.submissions[0].painter, "Painter");
    assert.equal((await request(`/api/feedback/painter-submissions/video/${id}/status`, "SUPER_ADMIN", "PATCH", { status: "INVALID" })).status, 400);
    assert.equal((await request(`/api/feedback/painter-submissions/video/${id}/status`, "PAINTER", "PATCH", { status: "RESOLVED" })).status, 403);
    assert.equal((await request(`/api/feedback/painter-submissions/video/${id}/status`, "SUPER_ADMIN", "PATCH", { status: "RESOLVED" })).status, 200);
    const history = await request("/api/painter/voice-history", "PAINTER");
    assert.equal(history.body.history.find((item) => item.type === "Video").status, "RESOLVED");
    assert.equal((await request(`/api/feedback/painter-submissions/unknown/${id}/status`, "SUPER_ADMIN", "PATCH", { status: "OPEN" })).status, 400);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    originals.forEach(({ model, find, findByIdAndUpdate }) => { model.find = find; model.findByIdAndUpdate = findByIdAndUpdate; });
    if (secret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = secret;
  }
});

test("painter feedback creation and admin status changes use the same complaint record", async () => {
  const secret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "voice-test-secret";
  const id = "507f1f77bcf86cd799439011";
  const painterId = "507f1f77bcf86cd799439012";
  const originalCreate = PainterFeedback.create;
  const originalFind = PainterFeedback.find;
  const originalUpdate = PainterFeedback.findByIdAndUpdate;
  let record;
  PainterFeedback.create = async (data) => { record = { ...data, _id: id }; return record; };
  PainterFeedback.findByIdAndUpdate = async (recordId, update) => {
    if (!record || recordId !== id) return null;
    Object.assign(record, update);
    return record;
  };
  PainterFeedback.find = (filter) => ({
    sort() { return this; },
    select: async () => record && filter.painter === painterId && filter.feedbackType.$in.includes(record.feedbackType) ? [record] : [],
  });

  const app = express();
  app.use(express.json());
  app.use("/api/painter", painterRoutes);
  app.use("/api/feedback", adminRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const token = (role) => jwt.sign({ userId: painterId, role }, process.env.JWT_SECRET);
  try {
    const form = new FormData();
    form.append("title", "Paint issue");
    form.append("feedbackType", "NEGATIVE");
    const create = await fetch(`${base}/api/painter/feedback`, {
      method: "POST", headers: { Authorization: `Bearer ${token("PAINTER")}` }, body: form,
    });
    assert.equal(create.status, 201);
    assert.equal(record.painter, painterId);
    const update = await fetch(`${base}/api/feedback/painter-submissions/feedback/${id}/status`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token("SUPER_ADMIN")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ status: "RESOLVED" }),
    });
    assert.equal(update.status, 200);
    const complaints = await fetch(`${base}/api/painter/voice-of-painter/complaints`, {
      headers: { Authorization: `Bearer ${token("PAINTER")}` },
    });
    assert.equal((await complaints.json()).complaints[0].status, "RESOLVED");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    PainterFeedback.create = originalCreate;
    PainterFeedback.find = originalFind;
    PainterFeedback.findByIdAndUpdate = originalUpdate;
    if (secret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = secret;
  }
});

test("editing admin feedback saves replacement attachments", async () => {
  const original = Feedback.findByIdAndUpdate;
  let updates;
  Feedback.findByIdAndUpdate = async (_id, data) => {
    updates = data;
    return { _id: "feedback" };
  };
  const res = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  try {
    await updateFeedback({
      params: { id: "feedback" },
      body: { title: "Updated" },
      files: { image: [{ path: "https://example.com/new-image" }] },
    }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(updates.image, "https://example.com/new-image");
    assert.equal(updates.title, "Updated");
    assert.equal(updates.video, undefined);
  } finally {
    Feedback.findByIdAndUpdate = original;
  }
});
