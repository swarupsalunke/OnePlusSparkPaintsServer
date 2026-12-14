const mongoose = require("mongoose");
const PurchaseOrder = require("../../models/superadmin/PurchaseOrder");
const PurchaseBill = require("../../models/superadmin/PurchaseBill");
const Supplier = require("../../models/superadmin/SupplierVendor");
const User = require("../../models/superadmin/User");
const Product = require("../../models/superadmin/Product");
const InboundMaterial = require("../../models/superadmin/InboundMaterial");
const InventoryStock = require("../../models/superadmin/InventoryStock");
const StockMovement = require("../../models/superadmin/StockMovement");
const FinanceTransaction = require("../../models/superadmin/financeTransactionModel");
const Store = require("../../models/superadmin/Store");

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });
const isId = (id) => mongoose.isValidObjectId(id);
const positive = (value) => Number.isFinite(Number(value)) && Number(value) > 0;
const numberId = (prefix, id) => `${prefix}-${id.toString().toUpperCase()}`;
const quantityMicros = (value) => {
  const scaled = Number(value) * 1000000;
  const rounded = Math.round(scaled);
  return Number.isSafeInteger(rounded) && rounded > 0 && Math.abs(scaled - rounded) < 0.000001 ? rounded : null;
};

const sendError = (res, error) => {
  console.error("Purchase order error:", error);
  if (error.code === 11000) return res.status(409).json({ message: "Duplicate GRN or supplier bill number" });
  if (error.name === "ValidationError" || error.name === "CastError") return res.status(400).json({ message: error.message });
  if (error.code === 20 && /transaction/i.test(error.message)) {
    return res.status(503).json({ message: "This operation requires a MongoDB replica set or sharded deployment" });
  }
  return res.status(error.status || 500).json({ message: error.status ? error.message : "Purchase operation failed" });
};

const getPurchaseOrders = async (req, res) => {
  try {
    const orders = await PurchaseOrder.find()
      .populate("supplier", "supplierCompanyName")
      .populate("purchaseOwner", "name")
      .populate("storeId", "storeName")
      .populate("items.product", "productName sku")
      .sort({ createdAt: -1 }).lean();
    const ids = orders.map((order) => order._id);
    const [receipts, bills] = await Promise.all([
      InboundMaterial.find({ purchaseOrder: { $in: ids } }).sort({ createdAt: -1 }).lean(),
      PurchaseBill.find({ purchaseOrder: { $in: ids } }).populate("financeTransaction", "status").sort({ createdAt: -1 }).lean(),
    ]);
    return res.json({
      orders: orders.map((order) => ({
        ...order,
        receipts: receipts.filter((receipt) => String(receipt.purchaseOrder) === String(order._id)),
        bills: bills.filter((bill) => String(bill.purchaseOrder) === String(order._id)),
      })),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const validateOrder = async ({ supplier, purchaseOwner, items, storeId }) => {
    if (!isId(supplier) || !isId(purchaseOwner) || !Array.isArray(items) || !items.length) {
      throw badRequest("Supplier, purchase owner and at least one item are required");
    }
    if (items.some((item) => !isId(item.product) || !quantityMicros(item.quantity) ||
      item.unitPrice == null || !Number.isFinite(Number(item.unitPrice)) || item.unitPrice === "" || Number(item.unitPrice) < 0 ||
      !Number.isFinite(Number(item.unitPrice) * Number(item.quantity)) ||
      typeof item.unit !== "string" || !item.unit.trim())) {
      throw badRequest("Each item needs a product, quantity (up to 6 decimals), unit and non-negative price");
    }
    const productIds = items.map((item) => String(item.product));
    if (new Set(productIds).size !== productIds.length) throw badRequest("Each product may only appear once");
    const [supplierDoc, owner, products, store] = await Promise.all([
      Supplier.findById(supplier), User.findById(purchaseOwner),
      Product.find({ _id: { $in: productIds } }).select("_id"),
      storeId ? Store.findOne({ _id: storeId, status: "ACTIVE" }).select("_id") : null,
    ]);
    if (storeId && !store) throw badRequest("Select an active store or leave the purchase order unassigned");
    if (!supplierDoc) throw badRequest("Supplier not found");
    if (!owner || ["DEALER", "PAINTER"].includes(owner.role)) throw badRequest("Purchase owner must be an internal user");
    if (products.length !== items.length) throw badRequest("One or more products were not found");
    return {
      supplier, purchaseOwner, storeId: store?._id || null,
      items: items.map((item) => ({
        product: item.product, quantity: Number(item.quantity), unit: item.unit.trim(), unitPrice: Number(item.unitPrice),
      })),
    };
};

const createPurchaseOrder = async (req, res) => {
  try {
    const data = await validateOrder(req.body);
    const id = new mongoose.Types.ObjectId();
    const order = await PurchaseOrder.create({ _id: id, orderNumber: numberId("PO", id), ...data });
    return res.status(201).json({ order });
  } catch (error) {
    return sendError(res, error);
  }
};

const changePurchaseOrder = async (req, res) => {
  let session;
  try {
    if (!isId(req.params.id)) throw badRequest("Invalid purchase order");
    const cancel = req.method === "PATCH";
    const data = cancel ? null : await validateOrder(req.body);
    session = await mongoose.startSession();
    let order;
    await session.withTransaction(async () => {
      order = await PurchaseOrder.findById(req.params.id).session(session);
      if (!order) throw badRequest("Purchase order not found");
      if (order.status !== "Open") throw badRequest("Cancelled orders cannot be changed");
      if (order.items.some((item) => item.receivedQuantity > 0) ||
        await PurchaseBill.exists({ purchaseOrder: order._id }).session(session) ||
        await InboundMaterial.exists({ purchaseOrder: order._id }).session(session)) {
        throw badRequest("Orders with receipts or bills cannot be edited or cancelled");
      }
      if (cancel) order.status = "Cancelled";
      else order.set(data);
      await order.save({ session });
    });
    return res.json({ order });
  } catch (error) {
    return sendError(res, error);
  } finally {
    if (session) await session.endSession();
  }
};

const createReceipt = async (req, res) => {
  let session;
  try {
    const { itemId, grnNumber, quantity, warehouse } = req.body;
    if (!isId(req.params.id) || !isId(itemId) || typeof grnNumber !== "string" || !grnNumber.trim() ||
      !quantityMicros(quantity) || typeof warehouse !== "string" || !warehouse.trim()) {
      throw badRequest("Item, GRN number, positive quantity and warehouse are required");
    }
    await InboundMaterial.init();
    session = await mongoose.startSession();
    let receipt;
    await session.withTransaction(async () => {
      const order = await PurchaseOrder.findById(req.params.id).session(session);
      if (!order) throw badRequest("Purchase order not found");
      if (order.status !== "Open") throw badRequest("Cancelled orders cannot receive material");
      const item = order.items.id(itemId);
      if (!item) throw badRequest("Purchase order item not found");
      const amount = quantityMicros(quantity) / 1000000;
      const receivedMicros = Math.round(item.receivedQuantity * 1000000);
      if (receivedMicros + quantityMicros(quantity) > quantityMicros(item.quantity)) throw badRequest("Receipt exceeds the remaining quantity");
      const supplier = await Supplier.findById(order.supplier).session(session);
      const product = await Product.findById(item.product).session(session);
      const stocks = await InventoryStock.find({ product: item.product, warehouse: warehouse.trim() }).limit(2).session(session);
      if (!supplier || !product) throw badRequest("Supplier or product no longer exists");
      if (stocks.length !== 1) throw badRequest("Exactly one inventory stock record must exist for this product and warehouse before receiving");
      if (stocks[0].unit !== item.unit) throw badRequest("Receipt unit must match the inventory stock unit");
      const now = new Date();
      item.receivedQuantity = (receivedMicros + quantityMicros(quantity)) / 1000000;
      await order.save({ session });
      receipt = new InboundMaterial({
        grnNumber: grnNumber.trim(), purchaseOrder: order._id, purchaseOrderItem: item._id,
        poDate: order.orderDate, vendor: supplier.supplierCompanyName, material: product.productName,
        category: product.category, quantityOrdered: item.quantity, receivedQuantity: amount,
        receivedDate: now, warehouse: warehouse.trim(), status: "RECEIVED",
        value: amount * item.unitPrice, createdBy: req.user.userId,
      });
      await receipt.save({ session });
      await InventoryStock.updateOne({ _id: stocks[0]._id }, {
        $inc: { quantity: amount },
        $set: { lastMovementDate: now, lastReceivedDate: now },
      }, { session });
      await StockMovement.create([{
        product: item.product, warehouse: warehouse.trim(), movementType: "INWARD",
        quantity: amount, unit: item.unit, reference: receipt.grnNumber, movementDate: now,
        user: req.user.userId, remarks: `Purchase order ${order.orderNumber}`, purchaseReceipt: receipt._id,
      }], { session });
    });
    return res.status(201).json({ receipt });
  } catch (error) {
    return sendError(res, error);
  } finally {
    if (session) await session.endSession();
  }
};

const createBill = async (req, res) => {
  let session;
  try {
    const { billNumber, billDate, amount, account } = req.body;
    if (!isId(req.params.id) || typeof billNumber !== "string" || !billNumber.trim() ||
      !billDate || Number.isNaN(new Date(billDate).getTime()) || !positive(amount) ||
      typeof account !== "string" || !account.trim()) {
      throw badRequest("Bill number, date, positive amount and account are required");
    }
    await PurchaseBill.init();
    session = await mongoose.startSession();
    let bill;
    await session.withTransaction(async () => {
      const order = await PurchaseOrder.findById(req.params.id).session(session);
      if (!order) throw badRequest("Purchase order not found");
      if (order.status !== "Open") throw badRequest("Cancelled orders cannot be billed");
      const supplier = await Supplier.findById(order.supplier).session(session);
      if (!supplier) throw badRequest("Supplier no longer exists");
      const billId = new mongoose.Types.ObjectId();
      const transactionId = new mongoose.Types.ObjectId();
      bill = new PurchaseBill({
        _id: billId, purchaseOrder: order._id, supplier: order.supplier,
        billNumber: billNumber.trim(), billDate, amount: Number(amount), financeTransaction: transactionId,
      });
      await bill.save({ session });
      await FinanceTransaction.create([{
        _id: transactionId, transactionId: numberId("PB", transactionId),
        storeId: order.storeId || null,
        purchaseBill: billId, type: "PENDING_PAYMENT", date: billDate,
        description: `Purchase bill ${billNumber.trim()} for ${order.orderNumber}`,
        category: "Purchase", account: account.trim(), amount: Number(amount), paymentMode: "NA",
        status: "PENDING", invoice: billNumber.trim(), vendor: supplier.supplierCompanyName,
        assignedTo: order.purchaseOwner,
      }], { session });
      await PurchaseOrder.updateOne({ _id: order._id }, { $inc: { __v: 1 } }, { session });
    });
    return res.status(201).json({ bill });
  } catch (error) {
    return sendError(res, error);
  } finally {
    if (session) await session.endSession();
  }
};

const updateBillStatus = async (req, res) => {
  try {
    if (!isId(req.params.id) || !isId(req.params.billId) || !["PENDING", "PAID"].includes(req.body.status)) {
      throw badRequest("Valid bill and payment status are required");
    }
    const bill = await PurchaseBill.findOne({ _id: req.params.billId, purchaseOrder: req.params.id });
    if (!bill) return res.status(404).json({ message: "Purchase bill not found" });
    const transaction = await FinanceTransaction.findOneAndUpdate(
      { _id: bill.financeTransaction, purchaseBill: bill._id, type: "PENDING_PAYMENT" },
      { status: req.body.status },
      { returnDocument: "after", runValidators: true }
    );
    if (!transaction) return res.status(409).json({ message: "Linked finance transaction is missing" });
    return res.json({ transaction });
  } catch (error) {
    return sendError(res, error);
  }
};

module.exports = { getPurchaseOrders, createPurchaseOrder, changePurchaseOrder, createReceipt, createBill, updateBillStatus, quantityMicros };
