const test = require("node:test");
const assert = require("node:assert/strict");
const Visit = require("../models/superadmin/Visit");

test("a cancelled visit passes model validation", async () => {
  const visit = new Visit({
    visitType: "DEALER",
    customerName: "Test customer",
    visitDate: "2026-12-10",
    visitStatus: "CANCELLED",
  });

  await visit.validate();
});
