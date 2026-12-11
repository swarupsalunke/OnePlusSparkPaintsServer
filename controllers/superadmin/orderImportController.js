const mongoose = require("mongoose");
const { createHash } = require("crypto");
const Order = require("../../models/superadmin/Order");
const OrderImport = require("../../models/superadmin/OrderImport");
const User = require("../../models/superadmin/User");
const Product = require("../../models/superadmin/Product");
const { calculateOrderItems } = require("../../utils/orderPricing");

const groupRows = (rows) => {
  if (!Array.isArray(rows) || !rows.length || rows.length > 1000) throw new Error("Provide between 1 and 1000 rows");
  const groups = new Map();
  for (const [index, row] of rows.entries()) {
    const key = String(row.orderKey || "").trim();
    const dealer = String(row.dealerId || "").trim();
    const salesExecutive = String(row.salesExecutiveId || "").trim();
    const product = String(row.productId || "").trim();
    const orderType = String(row.orderType || "").trim();
    const quantity = Number(row.quantity);
    const rawPrice = row.unitPrice;
    const priceMissing = rawPrice == null || (typeof rawPrice === "string" && rawPrice.trim() === "");
    const price = priceMissing ? null : Number(rawPrice);
    if (!key || !mongoose.isValidObjectId(dealer) || !mongoose.isValidObjectId(salesExecutive) ||
      !mongoose.isValidObjectId(product) || !["Dealer Order", "Project Order", "Retail Order"].includes(orderType) ||
      !Number.isInteger(quantity) || quantity < 1 ||
      (!priceMissing && ((typeof rawPrice !== "number" && typeof rawPrice !== "string") ||
        !Number.isFinite(price) || price < 0 || !Number.isFinite(quantity * price)))) {
      throw new Error(`Invalid values in row ${index + 2}`);
    }
    let order = groups.get(key);
    if (!order) {
      order = { importKey: key, dealer, salesExecutive, orderType, items: [] };
      groups.set(key, order);
    }
    if (order.dealer !== dealer || order.salesExecutive !== salesExecutive || order.orderType !== orderType) {
      throw new Error(`Order ${key} has inconsistent dealer, executive or type`);
    }
    if (order.items.some((item) => item.product === product)) throw new Error(`Order ${key} has a duplicate product`);
    order.items.push({ product, quantity, price });
  }
  return [...groups.values()].map((order) => ({ ...order, ...calculateOrderItems(order.items) }));
};

const importOrders = async (req, res) => {
  let orders;
  try {
    orders = groupRows(req.body.rows);
  } catch (error) {
    return res.status(400).json({ message: error.message });
  }
  try {
    const dealerIds = [...new Set(orders.map((order) => order.dealer))];
    const executiveIds = [...new Set(orders.map((order) => order.salesExecutive))];
    const productIds = [...new Set(orders.flatMap((order) => order.items.map((item) => item.product)))];
    const [dealers, executives, products] = await Promise.all([
      User.countDocuments({ _id: { $in: dealerIds }, role: "DEALER" }),
      User.countDocuments({ _id: { $in: executiveIds }, role: "SALES_EXECUTIVE" }),
      Product.countDocuments({ _id: { $in: productIds } }),
    ]);
    if (dealers !== dealerIds.length || executives !== executiveIds.length || products !== productIds.length) {
      return res.status(400).json({ message: "One or more dealer, sales executive or product IDs are invalid" });
    }
    const fingerprint = createHash("sha256").update(JSON.stringify(orders)).digest("hex");
    await OrderImport.init();
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await OrderImport.create([{ fingerprint, count: orders.length, createdBy: req.user.userId }], { session });
        await Order.insertMany(orders.map((order) => {
          const id = new mongoose.Types.ObjectId();
          const { importKey, ...data } = order;
          return { ...data, approval: { state: "Not Requested" }, _id: id, orderNumber: `BULK-${id.toString().toUpperCase()}` };
        }), { session });
      });
    } finally {
      await session.endSession();
    }
    return res.status(201).json({ count: orders.length });
  } catch (error) {
    console.error("Import sales orders error:", error);
    if (error.code === 11000) return res.status(409).json({ message: "This import has already been processed" });
    return res.status(500).json({ message: "Import failed or could not be confirmed; refresh orders before retrying" });
  }
};

module.exports = { importOrders, groupRows };
