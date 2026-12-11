const test = require("node:test");
const assert = require("node:assert/strict");

test("visit GPS reports use captured coordinates, including zero", async () => {
  const { getVisitRows } = await import("../../frontend/src/utils/salesExecutiveReporting.js");
  const visits = [
    { location: { latitude: 10, longitude: 20 }, gpsTracking: {} },
    { gpsTracking: { lastLatitude: 0, lastLongitude: 0 } },
    { gpsTracking: { lastLatitude: 1, lastLongitude: null } },
  ];
  assert.deepEqual(getVisitRows(visits, "GPS Report"), [visits[1]]);
});

test("sales reports group only delivered orders in the selected period", async () => {
  const { buildSalesBreakdown, summarizeProductSales } = await import("../../frontend/src/utils/salesExecutiveReporting.js");
  const item = { product: "p1", productName: "Paint", quantity: 2, lineTotal: 180 };
  const orders = [
    { status: "Delivered", createdAt: "2026-03-05T12:00:00Z", dealer: { _id: "d1", name: "Dealer A" }, totalAmount: 180, items: [item] },
    { status: "Delivered", createdAt: "2026-03-06T12:00:00Z", dealer: { _id: "d1", name: "Dealer A" }, totalAmount: 180, items: [item] },
    { status: "Submitted", createdAt: "2026-03-07T12:00:00Z", dealer: { _id: "d1", name: "Dealer A" }, totalAmount: 180, items: [item] },
    { status: "Delivered", createdAt: "2026-02-01T12:00:00Z", dealer: { _id: "d2", name: "Dealer B" }, totalAmount: 180, items: [item] },
  ];
  const start = new Date("2026-03-01T00:00:00Z"), end = new Date("2026-04-01T00:00:00Z");
  assert.deepEqual(buildSalesBreakdown(orders, "Product-wise", start, end, ""), [{ Name: "Paint", "Sales Value": 360, Quantity: 4 }]);
  assert.deepEqual(buildSalesBreakdown(orders, "Dealer-wise", start, end, "dealer a"), [{ Name: "Dealer A", "Sales Value": 360, Orders: 2 }]);
  assert.deepEqual(buildSalesBreakdown(orders, "Executive-wise", start, end, ""), [{ Name: "Your delivered orders", "Sales Value": 360, Orders: 2 }]);
  assert.deepEqual(summarizeProductSales(orders.slice(0, 2)), [{ name: "Paint", quantity: 4, amount: 360 }]);
  assert.equal(summarizeProductSales([{ items: [{ productName: "Paint", quantity: 1 }] }]), null);
});
