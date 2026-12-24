const crypto = require("crypto");
const Product = require("../../models/superadmin/Product");
const InventoryStock = require("../../models/superadmin/InventoryStock");
const StockMovement = require("../../models/superadmin/StockMovement");
const Order = require("../../models/superadmin/Order");
const DealerOrder = require("../../models/dealer/DealerOrder");
const SalesOrder = require("../../models/salesExecutive/SalesOrder");
const ManufacturingBatch = require("../../models/superadmin/ManufacturingBatch");
const BusinessIdCounter = require("../../models/superadmin/BusinessIdCounter");
const BusinessIdReservation = require("../../models/superadmin/BusinessIdReservation");
const { reserveBusinessId, claimBusinessId, releaseBusinessId } = require("../../utils/businessIds");

const productIdOptions = { namespace: "product", prefix: "PRD", model: Product, field: "sku" };
const productBarcodeCounterId = "product-barcode";
const productBarcodeNamespace = "product-barcode";
const productBarcodeCapacity = 260 ** 3;

const formatProductBarcode = (sequence) => {
  let value = sequence - 1;
  const groups = [];

  for (let index = 0; index < 3; index += 1) {
    const pair = value % 260;
    groups.unshift(
      `${String.fromCharCode(65 + Math.floor(pair / 10))}${pair % 10}`
    );
    value = Math.floor(value / 260);
  }

  return groups.join("-");
};

const generateProductBarcode = async () => {
  while (true) {
    let counter;
    try {
      counter = await BusinessIdCounter.findOneAndUpdate(
        { _id: productBarcodeCounterId },
        { $inc: { sequence: 1 } },
        { upsert: true, returnDocument: "after" }
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
      counter = await BusinessIdCounter.findOneAndUpdate(
        { _id: productBarcodeCounterId },
        { $inc: { sequence: 1 } },
        { returnDocument: "after" }
      );
    }

    if (
      !counter ||
      !Number.isSafeInteger(counter.sequence) ||
      counter.sequence > productBarcodeCapacity
    ) {
      throw new Error("Cannot generate product barcode: code sequence exhausted");
    }

    const barcode = formatProductBarcode(counter.sequence);
    const [existingProduct, existingReservation] = await Promise.all([
      Product.exists({ barcode }),
      BusinessIdReservation.exists({
        namespace: productBarcodeNamespace,
        value: barcode,
      }),
    ]);
    if (!existingProduct && !existingReservation) return barcode;
  }
};

const normalizeLitrePackingSize = (value) => {
  const match = String(value ?? "").trim().match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) return null;

  const whole = match[1].replace(/^0+(?=\d)/, "");
  const fraction = (match[2] || "").replace(/0+$/, "");
  const number = fraction ? `${whole}.${fraction}` : whole;
  if (!Number.isFinite(Number(number)) || Number(number) <= 0) return null;

  return `${number} LTR`;
};

const reserveProductId = async (req, res) => {
  try {
    const reservation = await reserveBusinessId(productIdOptions);
    res.set("Cache-Control", "no-store");
    return res.status(201).json({ success: true, sku: reservation.value, reservationToken: reservation.token });
  } catch (error) {
    console.error("Reserve product ID error:", error);
    return res.status(500).json({ success: false, message: "Failed to reserve product SKU" });
  }
};

const reserveProductBarcode = async (req, res) => {
  try {
    const barcode = await generateProductBarcode();
    const reservationToken = crypto.randomBytes(32).toString("hex");
    await BusinessIdReservation.create({
      _id: reservationToken,
      namespace: productBarcodeNamespace,
      value: barcode,
    });

    res.set("Cache-Control", "no-store");
    return res.status(201).json({
      success: true,
      barcode,
      reservationToken,
    });
  } catch (error) {
    console.error("Reserve product barcode error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to reserve product barcode",
    });
  }
};

const createProduct = async (req, res) => {
  let claimedToken;
  let claimedBarcodeToken;
  try {
    const {
      productName,
      reservationToken,
      barcode,
      barcodeReservationToken,
      category,
      subCategory,
      group,
      company,
      brand,
      packingSize,
      variantFamily,
      baseType,
      mrp,
      discountPrice,
      stockQuantity,
      status,
      description,
      saleEnabled,
    } = req.body;
    const companyName = String(company || brand || "").trim();

    // Check required fields
    if (
      !productName ||
      !category ||
      !group ||
      !packingSize ||
      mrp === undefined
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Please provide all required product fields",
      });
    }

    const normalizedPackingSize = normalizeLitrePackingSize(packingSize);
    if (!normalizedPackingSize) {
      return res.status(400).json({
        success: false,
        message: "Packing size must be a positive number only; LTR is added automatically",
      });
    }

    if (
      saleEnabled !== undefined &&
      ![true, false, "true", "false"].includes(saleEnabled)
    ) {
      return res.status(400).json({
        success: false,
        message: "Sale status must be enabled or disabled",
      });
    }

    if (baseType !== undefined && !Product.schema.path("baseType").enumValues.includes(baseType)) {
      return res.status(400).json({ success: false, message: "Invalid product base" });
    }

    const token = reservationToken === undefined
      ? (await reserveBusinessId(productIdOptions)).token
      : reservationToken;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
      return res.status(400).json({ success: false, message: "Invalid product SKU reservation" });
    }
    const reservation = await claimBusinessId(productIdOptions.namespace, token);
    if (!reservation) {
      return res.status(409).json({ success: false, message: "Product SKU reservation is unavailable" });
    }
    claimedToken = token;

    const submittedBarcode = String(barcode ?? "").trim();
    let productBarcode = submittedBarcode;
    if (barcodeReservationToken !== undefined) {
      if (
        typeof barcodeReservationToken !== "string" ||
        !/^[a-f0-9]{64}$/.test(barcodeReservationToken)
      ) {
        const error = new Error("Invalid product barcode reservation");
        error.status = 400;
        throw error;
      }

      const barcodeReservation = await claimBusinessId(
        productBarcodeNamespace,
        barcodeReservationToken
      );
      if (!barcodeReservation) {
        const error = new Error("Product barcode reservation is unavailable");
        error.status = 409;
        throw error;
      }
      claimedBarcodeToken = barcodeReservationToken;

      if (submittedBarcode && submittedBarcode !== barcodeReservation.value) {
        const error = new Error("Product barcode does not match its reservation");
        error.status = 400;
        throw error;
      }
      productBarcode = barcodeReservation.value;
    } else if (!productBarcode) {
      productBarcode = await generateProductBarcode();
    }

    // Product image
    const image = req.file?.path || "";

    // Create product
    const product = await Product.create({
      productName,
      sku: reservation.value,
      barcode: productBarcode,
      category,
      subCategory,
      group,
      company: companyName,
      brand: companyName,
      packingSize: normalizedPackingSize,
      variantFamily,
      baseType,
      mrp,
      discountPrice:
        discountPrice === undefined || discountPrice === ""
          ? 0
          : discountPrice,
      stockQuantity:
        stockQuantity === undefined || stockQuantity === ""
          ? 0
          : stockQuantity,
      status,
      description,
      saleEnabled: saleEnabled === undefined
        ? true
        : saleEnabled === true || saleEnabled === "true",
      image,
    });
    claimedToken = undefined;
    claimedBarcodeToken = undefined;

    res.status(201).json({
      success: true,
      message: "Product created successfully",
      product,
    });
  } catch (error) {
    if (claimedToken) {
      try {
        await releaseBusinessId(productIdOptions.namespace, claimedToken);
      } catch (releaseError) {
        console.error("Release product ID reservation error:", releaseError);
      }
    }
    if (claimedBarcodeToken) {
      try {
        await releaseBusinessId(productBarcodeNamespace, claimedBarcodeToken);
      } catch (releaseError) {
        console.error("Release product barcode reservation error:", releaseError);
      }
    }
    console.error(
      "Create product error:",
      error
    );

    res.status(error.status || 500).json({
      success: false,
      message: "Failed to create product",
      error: error.message,
    });
  }
};

// ==========================================
// GET ALL PRODUCTS
// ==========================================

const getProducts = async (req, res) => {
  try {
    const {
      search,
      category,
      subCategory,
      group,
      brand,
      status,
    } = req.query;

    const filter = {};

    const salesRole = ["DEALER", "SALES_EXECUTIVE"].includes(req.user?.role);
    if (salesRole) {
      filter.status = "ACTIVE";
      filter.saleEnabled = { $ne: false };
    }

    // Search
    if (search) {
      filter.$or = [
        {
          productName: {
            $regex: search,
            $options: "i",
          },
        },
        {
          sku: {
            $regex: search,
            $options: "i",
          },
        },
        {
          barcode: {
            $regex: search,
            $options: "i",
          },
        },
      ];
    }

    // Filters
    if (category) {
      filter.category = category;
    }

    if (subCategory) {
      filter.subCategory = subCategory;
    }

    if (group) {
      filter.group = group;
    }

    if (brand) {
      filter.brand = brand;
    }

    if (status && !salesRole) {
      filter.status = status;
    }

    const products =
      await Product.find(filter).sort({
        createdAt: -1,
      });

    res.status(200).json({
      success: true,
      count: products.length,
      products,
    });
  } catch (error) {
    console.error(
      "Get products error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to fetch products",
      error: error.message,
    });
  }
};

// ==========================================
// GET SINGLE PRODUCT
// ==========================================

const getProductById = async (
  req,
  res
) => {
  try {
    const { id } = req.params;

    const product =
      await Product.findById(id);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    res.status(200).json({
      success: true,
      product,
    });
  } catch (error) {
    console.error(
      "Get product error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to fetch product",
      error: error.message,
    });
  }
};

// ==========================================
// UPDATE PRODUCT
// ==========================================

const updateProduct = async (
  req,
  res
) => {
  try {
    const { id } = req.params;

    const updateData = {
      ...req.body,
    };
    delete updateData.sku;

    if (updateData.packingSize !== undefined) {
      const normalizedPackingSize = normalizeLitrePackingSize(updateData.packingSize);
      if (!normalizedPackingSize) {
        return res.status(400).json({
          success: false,
          message: "Packing size must be a positive number only; LTR is added automatically",
        });
      }
      updateData.packingSize = normalizedPackingSize;
    }

    if (updateData.baseType !== undefined &&
      !Product.schema.path("baseType").enumValues.includes(updateData.baseType)) {
      return res.status(400).json({ success: false, message: "Invalid product base" });
    }

    if (
      updateData.saleEnabled !== undefined &&
      ![true, false, "true", "false"].includes(updateData.saleEnabled)
    ) {
      return res.status(400).json({
        success: false,
        message: "Sale status must be enabled or disabled",
      });
    }

    if (updateData.company !== undefined || updateData.brand !== undefined) {
      const companyName = String(
        updateData.company || updateData.brand || ""
      ).trim();
      updateData.company = companyName;
      updateData.brand = companyName;
    }

    if (updateData.saleEnabled !== undefined) {
      updateData.saleEnabled = updateData.saleEnabled === true ||
        updateData.saleEnabled === "true";
    }

    // Update image only when a new image is selected
    if (req.file) {
      updateData.image = req.file.path;
    }

    const product =
      await Product.findByIdAndUpdate(
        id,
        updateData,
        {
          returnDocument: "after",
          runValidators: true,
        }
      );

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    res.status(200).json({
      success: true,
      message:
        "Product updated successfully",
      product,
    });
  } catch (error) {
    console.error(
      "Update product error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to update product",
      error: error.message,
    });
  }
};

// ==========================================
// GET PRODUCT STATS
// ==========================================

const getProductStats = async (req, res) => {
  try {
    const periodDays = Number(req.query.period || 30);
    const basis = req.query.basis || "all";
    const allowedPeriods = [30, 60, 90, 120, 180];
    const allowedBases = ["all", "sales", "consumption"];

    if (!allowedPeriods.includes(periodDays) || !allowedBases.includes(basis)) {
      return res.status(400).json({
        success: false,
        message: "Invalid movement period or basis",
      });
    }

    const startDate = new Date(Date.now() - periodDays * 24 * 60 * 60 * 1000);
    const productQuery = Product.find({}, "_id productName sku category group")
      .sort({ createdAt: -1 })
      .lean();
    const inventoryQuery = InventoryStock.aggregate([
      {
        $group: {
          _id: "$product",
          quantity: { $sum: "$quantity" },
          reorderLevel: {
            $sum: {
              $cond: [
                { $gt: [{ $ifNull: ["$reorderLevel", 0] }, 0] },
                "$reorderLevel",
                0,
              ],
            },
          },
          stockRecords: { $sum: 1 },
        },
      },
    ]);

    const movementTypes = basis === "consumption"
      ? ["OUTWARD"]
      : basis === "sales"
        ? []
        : ["INWARD", "OUTWARD", "TRANSFER", "ADJUSTMENT"];
    const movementMatch = {
      movementDate: { $gte: startDate },
      movementType: { $in: movementTypes },
    };
    const stockMovementProductsQuery = StockMovement.distinct(
      "product",
      movementMatch
    );
    const stockMovementLedgerQuery = StockMovement.find(movementMatch)
      .select("product warehouse movementType quantity unit reference movementDate")
      .populate("product", "productName sku")
      .sort({ movementDate: -1 })
      .limit(500)
      .lean();

    const salesOrderQuery = basis === "consumption"
      ? Promise.resolve([])
      : Order.find({
        status: "Delivered",
        orderDate: { $gte: startDate },
      })
        .select("orderNumber orderDate items")
        .populate("items.product", "productName sku")
        .sort({ orderDate: -1 })
        .limit(500)
        .lean();
    const deliveredHistoryFilter = {
      status: "Delivered",
      trackingHistory: {
        $elemMatch: {
          status: "Delivered",
          date: { $gte: startDate },
        },
      },
    };
    const salesProductIdsQuery = basis === "consumption"
      ? Promise.resolve([])
      : Promise.all([
        Order.distinct("items.product", {
          status: "Delivered",
          orderDate: { $gte: startDate },
        }),
        DealerOrder.distinct("items.product", deliveredHistoryFilter),
        SalesOrder.distinct("items.product", deliveredHistoryFilter),
      ]).then((groups) => groups.flat());
    const [products, inventory, stockMovementProducts, stockMovementLedger,
      salesOrders, dealerOrders, executiveOrders, productionBatches,
      salesProductIds] = await Promise.all([
      productQuery,
      inventoryQuery,
      stockMovementProductsQuery,
      stockMovementLedgerQuery,
      salesOrderQuery,
      basis === "consumption"
        ? Promise.resolve([])
        : DealerOrder.find(deliveredHistoryFilter)
          .select("orderId trackingHistory items")
          .populate("items.product", "productName sku")
          .sort({ updatedAt: -1 })
          .limit(500)
          .lean(),
      basis === "consumption"
        ? Promise.resolve([])
        : SalesOrder.find(deliveredHistoryFilter)
          .select("orderId trackingHistory items")
          .populate("items.product", "productName sku")
          .sort({ updatedAt: -1 })
          .limit(500)
          .lean(),
      basis === "sales"
        ? Promise.resolve([])
        : ManufacturingBatch.find({
          status: "COMPLETED",
          batchDate: { $gte: startDate },
          packingDetails: { $elemMatch: { producedQuantity: { $gt: 0 } } },
        })
          .select("batchNumber batchDate product plantUnit packingDetails")
          .populate("product", "productName sku")
          .sort({ batchDate: -1 })
          .limit(500)
          .lean(),
      salesProductIdsQuery,
    ]);

    const inventoryByProduct = new Map(
      inventory.map((stock) => [String(stock._id), stock])
    );
    const movementProductIds = new Set(
      stockMovementProducts.map((productId) => String(productId))
    );
    if (basis !== "consumption") {
      salesProductIds.forEach((productId) =>
        movementProductIds.add(String(productId))
      );
    }
    const ledger = stockMovementLedger.map((movement) => ({
      product: movement.product?._id ? String(movement.product._id) : "",
      productName: movement.product?.productName || "Product unavailable",
      sku: movement.product?.sku || "",
      type: movement.movementType,
      quantity: movement.quantity,
      unit: movement.unit,
      warehouse: movement.warehouse,
      reference: movement.reference || "",
      date: movement.movementDate,
    }));

    const addSalesOrder = (order, date, orderNumber) => {
      for (const item of order.items || []) {
        const product = item.product;
        const productId = product?._id ? String(product._id) : "";
        if (!productId) continue;
        movementProductIds.add(productId);
        if (basis !== "consumption") {
          ledger.push({
            product: productId,
            productName: product.productName || "Product unavailable",
            sku: product.sku || "",
            type: "SALES",
            quantity: item.quantity,
            unit: item.unit || "",
            warehouse: "",
            reference: orderNumber,
            date,
          });
        }
      }
    };

    if (basis !== "consumption") {
      salesOrders.forEach((order) =>
        addSalesOrder(order, order.orderDate, order.orderNumber)
      );
      for (const order of [...dealerOrders, ...executiveOrders]) {
        const deliveredEvent = (order.trackingHistory || [])
          .filter((entry) => entry.status === "Delivered" &&
            new Date(entry.date) >= startDate)
          .sort((left, right) => new Date(right.date) - new Date(left.date))[0];
        if (deliveredEvent) {
          addSalesOrder(order, deliveredEvent.date, order.orderId);
        }
      }
    }

    if (basis === "all") {
      for (const batch of productionBatches) {
        const product = batch.product;
        const productId = product?._id ? String(product._id) : "";
        if (!productId) continue;
        const producedQuantity = (batch.packingDetails || []).reduce(
          (total, detail) => total + Number(detail.producedQuantity || 0),
          0
        );
        if (producedQuantity <= 0) continue;
        movementProductIds.add(productId);
        ledger.push({
          product: productId,
          productName: product.productName || "Product unavailable",
          sku: product.sku || "",
          type: "PRODUCTION",
          quantity: producedQuantity,
          unit: "",
          warehouse: batch.plantUnit || "",
          reference: batch.batchNumber,
          date: batch.batchDate,
        });
      }
    }

    const productsWithMovement = basis === "all"
      ? movementProductIds
      : basis === "consumption"
        ? new Set(stockMovementProducts.map((productId) => String(productId)))
        : movementProductIds;
    const metricsByProduct = products.map((product) => {
      const productId = String(product._id);
      const stock = inventoryByProduct.get(productId);
      return {
        productId,
        stockQuantity: stock ? stock.quantity : null,
        reorderLevel: stock && stock.reorderLevel > 0 ? stock.reorderLevel : null,
        hasStockRecords: Boolean(stock),
        isMoving: productsWithMovement.has(productId),
      };
    });
    const totalProducts = products.length;
    const knownInventory = metricsByProduct.filter((product) => product.hasStockRecords);
    const configuredReorder = metricsByProduct.filter(
      (product) => product.reorderLevel !== null
    );
    const movingItems = metricsByProduct.filter((product) => product.isMoving).length;
    const activeProducts = await Product.countDocuments({ status: "ACTIVE" });
    const inactiveProducts = await Product.countDocuments({ status: "INACTIVE" });

    ledger.sort((left, right) => new Date(right.date) - new Date(left.date));
    const itemLedger = ledger.slice(0, 500);

    res.status(200).json({
      success: true,
      stats: {
        totalProducts,
        movingItems,
        nonMovingItems: totalProducts - movingItems,
        reorderRequired: configuredReorder.length
          ? configuredReorder.filter(
            (product) => product.stockQuantity <= product.reorderLevel
          ).length
          : null,
        zeroStock: knownInventory.length
          ? knownInventory.filter((product) => product.stockQuantity === 0).length
          : null,
        negativeStock: knownInventory.length
          ? knownInventory.filter((product) => product.stockQuantity < 0).length
          : null,
        activeProducts,
        inactiveProducts,
        inventoryAvailable: knownInventory.length > 0,
        reorderAvailable: configuredReorder.length > 0,
      },
      products: metricsByProduct,
      itemLedger,
      itemLedgerTruncated: ledger.length >= 500,
    });
  } catch (error) {
    console.error(
      "Get product stats error:",
      error
    );

    res.status(500).json({
      success: false,
      message:
        "Failed to fetch product statistics",
      error: error.message,
    });
  }
};

// ==========================================
// DELETE PRODUCT
// ==========================================

const deleteProduct = async (
  req,
  res
) => {
  try {
    const { id } = req.params;

    const product =
      await Product.findByIdAndDelete(id);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    res.status(200).json({
      success: true,
      message:
        "Product deleted successfully",
    });
  } catch (error) {
    console.error(
      "Delete product error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to delete product",
      error: error.message,
    });
  }
};

// ==========================================
// EXPORT
// ==========================================

module.exports = {
  reserveProductId,
  reserveProductBarcode,
  createProduct,
  getProducts,
  getProductById,
  updateProduct,
  getProductStats,
  deleteProduct,
};