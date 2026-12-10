const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getPainterSchemeAvailabilityFilter,
} = require("../utils/painterSchemeAvailability");

test("painter scheme availability includes the complete current UTC day", () => {
  const filter = getPainterSchemeAvailabilityFilter(
    new Date("2026-06-15T17:30:00.000Z")
  );

  assert.deepEqual(filter, {
    applicableTo: { $in: ["PAINTERS", "BOTH"] },
    status: { $ne: "DRAFT" },
    startDate: { $lte: new Date("2026-06-15T23:59:59.999Z") },
    endDate: { $gte: new Date("2026-06-15T00:00:00.000Z") },
  });
});
