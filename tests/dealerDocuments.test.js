const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/superadmin/User");
const Document = require("../models/superadmin/documentModel");
const routes = require("../routes/superadmin/documentRoutes");

test("dealer documents list requires a dealer and only queries published dealer documents", async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalFind = Document.find;
  const originalUserFindById = User.findById;
  process.env.JWT_SECRET = "dealer-documents-test-secret";
  const app = express();
  app.use("/api/documents", routes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });

  try {
    Document.find = (filter) => {
      assert.deepEqual(filter, { status: "PUBLISHED", accessTo: "DEALERS" });
      return {
        select(fields) {
          assert.equal(fields, "-fileUrl");
          return {
            sort: async () => [{ documentName: "Dealer brochure" }],
          };
        },
      };
    };

    const base = `http://127.0.0.1:${server.address().port}/api/documents/dealer`;
    const dealerId = new mongoose.Types.ObjectId().toString();
    User.findById = (id) => {
      assert.equal(String(id), dealerId);
      return {
        select() {
          return {
            lean: async () => ({ role: "DEALER", status: "ACTIVE", kycStatus: "APPROVED" }),
          };
        },
      };
    };
    const dealer = jwt.sign({ role: "DEALER", userId: dealerId }, process.env.JWT_SECRET);
    const painter = jwt.sign({ role: "PAINTER" }, process.env.JWT_SECRET);
    assert.equal((await fetch(base)).status, 401);
    assert.equal((await fetch(base, { headers: { Authorization: `Bearer ${painter}` } })).status, 403);
    const response = await fetch(base, { headers: { Authorization: `Bearer ${dealer}` } });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).documents, [{ documentName: "Dealer brochure" }]);

    const root = `http://127.0.0.1:${server.address().port}/api/documents`;
    for (const [method, path] of [
      ["GET", ""], ["POST", ""], ["GET", "/doc"], ["PUT", "/doc"],
      ["PUT", "/doc/publish"], ["PUT", "/doc/disable"], ["DELETE", "/doc"],
      ["GET", "/sales-executive"],
    ]) {
      assert.equal((await fetch(`${root}${path}`, { method })).status, 401);
      assert.equal((await fetch(`${root}${path}`, {
        method,
        headers: { Authorization: `Bearer ${dealer}` },
      })).status, 403);
    }

    Document.find = (filter) => {
      if (filter) {
        assert.deepEqual(filter, { status: "PUBLISHED", accessTo: "SALES_TEAM" });
      }
      return { sort: async () => [] };
    };
    const admin = jwt.sign({ role: "SUPER_ADMIN" }, process.env.JWT_SECRET);
    const sales = jwt.sign({ role: "SALES_EXECUTIVE" }, process.env.JWT_SECRET);
    assert.equal((await fetch(root, { headers: { Authorization: `Bearer ${admin}` } })).status, 200);
    assert.equal((await fetch(`${root}/sales-executive`, {
      headers: { Authorization: `Bearer ${sales}` },
    })).status, 200);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    Document.find = originalFind;
    User.findById = originalUserFindById;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});
