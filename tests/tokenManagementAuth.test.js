const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const tokenManagementRoutes = require("../routes/superadmin/tokenManagementRoutes");
const tokenRedemptionRoutes = require("../routes/painter/tokenRedemptionRoutes");

test("token administration and redemption routes enforce authentication and roles", async () => {
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "token-module-route-test-secret";
  const app = express();
  app.use(express.json());
  app.use("/api/token-management", tokenManagementRoutes);
  app.use("/api/painter/tokens", tokenRedemptionRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });

  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(`${base}/api/token-management/catalog`)).status, 401);
    assert.equal((await fetch(`${base}/api/painter/tokens/redeem`, { method: "POST" })).status, 401);

    const painter = jwt.sign({ userId: "507f1f77bcf86cd799439011", role: "PAINTER" }, process.env.JWT_SECRET);
    const painterResponse = await fetch(`${base}/api/token-management/configurations`, {
      headers: { Authorization: `Bearer ${painter}` },
    });
    assert.equal(painterResponse.status, 403);

    const admin = jwt.sign({ userId: "507f1f77bcf86cd799439012", role: "SUPER_ADMIN" }, process.env.JWT_SECRET);
    const adminResponse = await fetch(`${base}/api/token-management/configurations`, {
      method: "POST",
      headers: { Authorization: `Bearer ${admin}`, "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(adminResponse.status, 400);

    const adminScanResponse = await fetch(`${base}/api/painter/tokens/redeem`, {
      method: "POST",
      headers: { Authorization: `Bearer ${admin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ tokenId: "OS-TK-NOT-A-PAINTER" }),
    });
    assert.equal(adminScanResponse.status, 403);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});
