const test = require("node:test");
const assert = require("node:assert/strict");
const LoyaltyTier = require("../models/superadmin/loyaltyTierModel");
const express = require("express");
const jwt = require("jsonwebtoken");
const loyaltyTierRoutes = require("../routes/superadmin/loyaltyTierRoutes");

const response = () => ({
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("loyalty configuration is restricted to authorised management roles", async () => {
  const originalSecret = process.env.JWT_SECRET;
  const findTiers = LoyaltyTier.find;
  process.env.JWT_SECRET = "dealer-loyalty-test-secret";
  const app = express();
  app.use(express.json());
  app.use("/api/loyalty-tiers", loyaltyTierRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  try {
    LoyaltyTier.find = () => ({ sort: async () => [] });
    const url = `http://127.0.0.1:${server.address().port}/api/loyalty-tiers`;
    const dealer = jwt.sign({ userId: "dealer", role: "DEALER" }, process.env.JWT_SECRET);
    const admin = jwt.sign({ userId: "admin", role: "SUPER_ADMIN" }, process.env.JWT_SECRET);
    for (const [method, path] of [
      ["GET", ""], ["GET", "/types"], ["GET", "/stats"],
      ["POST", ""], ["POST", "/types"], ["PUT", "/tier-id"],
      ["PATCH", "/tier-id/status"], ["DELETE", "/tier-id"],
    ]) {
      assert.equal((await fetch(`${url}${path}`, { method })).status, 401);
      assert.equal((await fetch(`${url}${path}`, {
        method, headers: { Authorization: `Bearer ${dealer}` },
      })).status, 403);
    }
    const result = await fetch(url, { headers: { Authorization: `Bearer ${admin}` } });
    assert.equal(result.status, 200);
    assert.deepEqual((await result.json()).tiers, []);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    LoyaltyTier.find = findTiers;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});
