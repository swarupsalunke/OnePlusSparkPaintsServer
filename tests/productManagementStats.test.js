const test = require("node:test");
const assert = require("node:assert/strict");
const Product = require("../models/superadmin/Product");
const InventoryStock = require("../models/superadmin/InventoryStock");
const StockMovement = require("../models/superadmin/StockMovement");
const Order = require("../models/superadmin/Order");
const DealerOrder = require("../models/dealer/DealerOrder");
const SalesOrder = require("../models/salesExecutive/SalesOrder");
const ManufacturingBatch = require("../models/superadmin/ManufacturingBatch");
const { getProductStats } = require("../controllers/superadmin/productController");

const productIds = {
  stockMovement: "product-stock-movement",
  deliveredSale: "product-delivered-sale",
  production: "product-production",
};

const query = (value) => ({
  select() { return this; },
  populate() { return this; },
  sort() { return this; },
  limit() { return this; },
  lean() { return Promise.resolve(value); },
});

test("product dashboard metrics use the selected basis and warehouse inventory totals", async () => {
  const methods = [
    [Product, "find"],
    [Product, "countDocuments"],
    [InventoryStock, "aggregate"],
    [StockMovement, "distinct"],
    [StockMovement, "find"],
    [Order, "distinct"],
    [Order, "find"],
    [DealerOrder, "distinct"],
    [DealerOrder, "find"],
    [SalesOrder, "distinct"],
    [SalesOrder, "find"],
    [ManufacturingBatch, "find"],
  ];
  const originals = methods.map(([model, method]) => [model, method, model[method]]);

  try {
    Product.find = () => query([
      { _id: productIds.stockMovement, status: "ACTIVE" },
      { _id: productIds.deliveredSale, status: "ACTIVE" },
      { _id: productIds.production, status: "INACTIVE" },
    ]);
    Product.countDocuments = ({ status }) =>
      Promise.resolve(status === "ACTIVE" ? 2 : 1);
    InventoryStock.aggregate = () => Promise.resolve([
      { _id: productIds.stockMovement, quantity: 7, reorderLevel: 10 },
      { _id: productIds.deliveredSale, quantity: 0, reorderLevel: 0 },
      { _id: productIds.production, quantity: -2, reorderLevel: 1 },
    ]);
    StockMovement.distinct = (_field, filter) =>
      Promise.resolve(filter.movementType.$in.length ? [productIds.stockMovement] : []);
    StockMovement.find = () => query([]);
    Order.distinct = () => Promise.resolve([productIds.deliveredSale]);
    Order.find = () => query([]);
    DealerOrder.distinct = () => Promise.resolve([]);
    DealerOrder.find = () => query([]);
    SalesOrder.distinct = () => Promise.resolve([]);
    SalesOrder.find = () => query([]);
    ManufacturingBatch.find = () => query([{
      batchNumber: "B-1",
      batchDate: new Date(),
      product: { _id: productIds.production, productName: "Produced item", sku: "P-3" },
      packingDetails: [{ producedQuantity: 5 }],
    }]);

    const invoke = async (queryParams) => {
      let response;
      const res = {
        status(statusCode) {
          response = { statusCode };
          return this;
        },
        json(body) {
          response.body = body;
          return this;
        },
      };
      await getProductStats({ query: queryParams }, res);
      return response;
    };

    const allMovements = await invoke({ period: "30", basis: "all" });
    assert.equal(allMovements.statusCode, 200);
    assert.deepEqual(allMovements.body.stats, {
      totalProducts: 3,
      movingItems: 3,
      nonMovingItems: 0,
      reorderRequired: 2,
      zeroStock: 1,
      negativeStock: 1,
      activeProducts: 2,
      inactiveProducts: 1,
      inventoryAvailable: true,
      reorderAvailable: true,
    });

    const salesOnly = await invoke({ period: "90", basis: "sales" });
    assert.equal(salesOnly.body.stats.movingItems, 1);
    assert.equal(salesOnly.body.stats.nonMovingItems, 2);

    InventoryStock.aggregate = () => Promise.resolve([]);
    const unavailableInventory = await invoke({ period: "30", basis: "all" });
    assert.equal(unavailableInventory.body.stats.zeroStock, null);
    assert.equal(unavailableInventory.body.stats.negativeStock, null);
    assert.equal(unavailableInventory.body.stats.reorderRequired, null);
    assert.equal(unavailableInventory.body.stats.inventoryAvailable, false);

    const invalidPeriod = await invoke({ period: "45", basis: "all" });
    assert.equal(invalidPeriod.statusCode, 400);
  } finally {
    originals.forEach(([model, method, original]) => {
      model[method] = original;
    });
  }
});
