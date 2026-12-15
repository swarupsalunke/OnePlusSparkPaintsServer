const Price = require("../../models/superadmin/Price");
const PRICE_LIST_TYPES = new Set([
  "DEALER",
  "PAINTER",
  "SEASONAL",
  "PROMOTIONAL",
]);
const Product = require("../../models/superadmin/Product");
const User = require("../../models/superadmin/User");
const { reserveBusinessId, claimBusinessId, releaseBusinessId } = require("../../utils/businessIds");

const priceIdOptions = { namespace: "price-list", prefix: "PL", model: Price, field: "listCode" };

const reservePriceId = async (req, res) => {
  try {
    const reservation = await reserveBusinessId(priceIdOptions);
    res.set("Cache-Control", "no-store");
    return res.status(201).json({ success: true, listCode: reservation.value, reservationToken: reservation.token });
  } catch (error) {
    console.error("Reserve price list code error:", error);
    return res.status(500).json({ success: false, message: "Failed to reserve price list code" });
  }
};

const roundMoney = (value) =>
  Math.round((Number(value) + Number.EPSILON) * 100) / 100;

const calculatePrice = ({
  listRate,
  taxBasis,
  gstPercent,
  discountPercent,
  discountAmount,
  fixedPrice,
}) => {
  const rate = Number(listRate);
  const gst = Number(gstPercent || 0);
  let discount = discountAmount !== undefined && discountAmount !== null && discountAmount !== ""
    ? Number(discountAmount)
    : rate * (Number(discountPercent || 0) / 100);
  if (fixedPrice !== undefined && fixedPrice !== null && fixedPrice !== "") {
    const fixed = Number(fixedPrice);
    discount = Math.max(0, rate - fixed);
  }
  discount = roundMoney(Math.min(Math.max(discount, 0), rate));
  const discountPercentValue = rate > 0 ? roundMoney((discount / rate) * 100) : 0;
  const netTaxableRate = taxBasis === "GST_INCLUSIVE"
    ? roundMoney((rate - discount) / (1 + gst / 100))
    : roundMoney(rate - discount);
  const gstAmount = taxBasis === "GST_INCLUSIVE"
    ? roundMoney((rate - discount) - netTaxableRate)
    : roundMoney(netTaxableRate * gst / 100);
  const finalPayable = taxBasis === "GST_INCLUSIVE"
    ? roundMoney(rate - discount)
    : roundMoney(netTaxableRate + gstAmount);

  return {
    discountAmount: discount,
    discountPercent: discountPercentValue,
    netTaxableRate,
    gstAmount,
    finalPayable,
  };
};

const deriveEffectiveStatus = (price, now = new Date()) => {
  if (price.withdrawnAt) return "WITHDRAWN";
  if (price.approvalStatus !== "APPROVED") return null;
  const from = price.effectiveFrom || price.effectiveDate;
  const to = price.effectiveTo || null;
  if (to && now > new Date(to)) return "EXPIRED";
  if (from && now < new Date(from)) return "SCHEDULED";
  return "EFFECTIVE";
};

const getCurrentUserId = (req) =>
  req.user?.id || req.user?._id || null;

const normalizePriceListTypes = (value) =>
  Array.isArray(value) ? value : value ? [value] : [];

const hasValidPriceListTypes = (types) =>
  types.length > 0 &&
  types.every(
    (type) => typeof type === "string" && PRICE_LIST_TYPES.has(type)
  );

const getPriceProducts = async (req, res) => {
  try {
    const {
      search,
      category,
      brand,
      priceListType,
      effectiveDate,
    } = req.query;

    const filter = {};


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

    // Category
    if (category) {
      filter.category = category;
    }

    // Brand
    if (brand) {
      filter.brand = brand;
    }

    // Price List
    if (priceListType) {
      filter.priceListType = {
        $in: normalizePriceListTypes(priceListType),
      };
    }

    // Effective Date
    if (effectiveDate) {
      const start = new Date(effectiveDate);
      const end = new Date(effectiveDate);

      end.setDate(end.getDate() + 1);

      filter.effectiveDate = {
        $gte: start,
        $lt: end,
      };
    }

    const prices = await Price.find(filter)
      .sort({
        effectiveDate: -1,
        createdAt: -1,
      })
      .lean();

    const restrictedRoles = new Set([
      "SUPER_ADMIN",
      "DIRECTOR",
      "MANAGER",
      "ACCOUNTANT",
      "ACCOUNT_MANAGER",
    ]);
    const canSeeCost = restrictedRoles.has(req.user?.role);
    const visiblePrices = prices.map((price) => ({
      ...price,
      effectiveStatus: deriveEffectiveStatus(price),
      ...(canSeeCost ? {} : { costRate: undefined, marginAmount: undefined, marginPercent: undefined }),
    }));

    res.status(200).json({
      success: true,
      count: visiblePrices.length,
      products: visiblePrices,
    });
  } catch (error) {
    console.error("Get price products error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch price products",
    });
  }
};

// ======================================================
// CREATE PRICE REVISION
// ======================================================

const createPrice = async (req, res) => {
  let claimedToken;
  try {
    const {
      listName,
      reservationToken,
      company,
      priceType,
      customerScope,
      customerGroup,
      customerIds,
      locationScope,
      locations,
      effectiveFrom,
      effectiveTo,
      revisionReason,
      copyFromId,
      productId,
      tallyStockItemId,
      baseVariant,
      productName,
      sku,
      barcode,
      category,
      brand,
      packingSize,
      priceListType,
      customerId,
      basePrice,
      packMrp,
      listRate,
      taxBasis,
      gstPercent,
      discountPercent,
      discountAmount,
      fixedPrice,
      discountPrice,
      effectiveDate,
      action,
    } = req.body;
    const priceListTypes = normalizePriceListTypes(priceListType);
    const requestedAction = action === "SUBMIT" ? "PENDING" : "DRAFT";

    if (
      !listName ||
      !company ||
      !revisionReason ||
      (!priceType && priceListTypes.length === 0) ||
      (!effectiveFrom && !effectiveDate) ||
      !productName ||
      !sku ||
      !category ||
      !brand ||
      !packingSize ||
      (listRate === undefined && basePrice === undefined)
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide all required price fields",
      });
    }

    if (!hasValidPriceListTypes(priceListTypes)) {
      return res.status(400).json({
        success: false,
        message: "Select at least one valid price list type",
      });
    }

    if (customerScope === "SELECTED_CUSTOMERS" && (!Array.isArray(customerIds) || customerIds.length === 0)) {
      return res.status(400).json({ success: false, message: "Selected customer scope requires at least one customer" });
    }

    const mrp = Number(packMrp ?? basePrice);
    const rate = Number(listRate ?? basePrice);
    const gst = Number(gstPercent || 0);
    if (!Number.isFinite(rate) || rate < 0 || !Number.isFinite(gst) || gst < 0 || gst > 100) {
      return res.status(400).json({ success: false, message: "Invalid list rate or GST rate" });
    }
    const calculation = calculatePrice({
      listRate: rate,
      taxBasis: taxBasis || "GST_EXCLUSIVE",
      gstPercent: gst,
      discountPercent,
      discountAmount,
      fixedPrice,
    });

    if (fixedPrice !== undefined && fixedPrice !== null && fixedPrice !== "") {
      if (Number(fixedPrice) < 0 || Number(fixedPrice) > rate) {
        return res.status(400).json({ success: false, message: "Fixed final rate must be between zero and the list rate" });
      }
    }

    let sourceRevision = null;
    if (copyFromId) {
      sourceRevision = await Price.findById(copyFromId);
      if (!sourceRevision) {
        return res.status(400).json({ success: false, message: "Source price list not found" });
      }
    }

    const token = reservationToken === undefined
      ? (await reserveBusinessId(priceIdOptions)).token
      : reservationToken;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
      return res.status(400).json({ success: false, message: "Invalid price list code reservation" });
    }
    const reservation = await claimBusinessId(priceIdOptions.namespace, token);
    if (!reservation) {
      return res.status(409).json({ success: false, message: "Price list code reservation is unavailable" });
    }
    claimedToken = token;

    const price = await Price.create({
      listName,
      listCode: reservation.value,
      company,
      priceType: priceType || priceListTypes[0],
      customerScope: customerScope || "ALL_ELIGIBLE",
      customerGroup: customerGroup || "",
      customerIds: Array.isArray(customerIds) ? customerIds : [],
      locationScope: locationScope || "ALL_LOCATIONS",
      locations: Array.isArray(locations) ? locations : [],
      effectiveFrom: effectiveFrom ? new Date(effectiveFrom) : new Date(effectiveDate),
      effectiveTo: effectiveTo ? new Date(effectiveTo) : null,
      revisionReason,
      parentListId: sourceRevision?._id || null,
      productId: productId || null,
      tallyStockItemId: tallyStockItemId || "",
      baseVariant: baseVariant || "",
      productName,
      sku,
      barcode: barcode || "",
      category,
      brand,
      packingSize,
      priceListType: priceListTypes,
      packMrp: mrp,
      listRate: rate,
      taxBasis: taxBasis || "GST_EXCLUSIVE",
      discountAmount: calculation.discountAmount,
      netTaxableRate: calculation.netTaxableRate,
      gstAmount: calculation.gstAmount,
      finalPayable: calculation.finalPayable,
      fixedPriceMode: fixedPrice !== undefined && fixedPrice !== null && fixedPrice !== "",
      costRate: req.body.costRate !== undefined ? Number(req.body.costRate) : null,
      customerId: customerId || null,
      basePrice: mrp,
      gstPercent: gst,
      discountPercent: calculation.discountPercent,
      discountPrice: calculation.finalPayable,
      effectiveDate: effectiveFrom ? new Date(effectiveFrom) : new Date(effectiveDate),
      approvalStatus: requestedAction,
      effectiveStatus: null,
      submittedAt: requestedAction === "PENDING" ? new Date() : null,
      createdBy:
        getCurrentUserId(req),
      revisionHistory: [{
        action: requestedAction === "PENDING" ? "SUBMITTED" : "CREATED",
        oldRate: null,
        newRate: calculation.finalPayable,
        changePercent: 0,
        validityFrom: effectiveFrom ? new Date(effectiveFrom) : new Date(effectiveDate),
        validityTo: effectiveTo ? new Date(effectiveTo) : null,
        maker: getCurrentUserId(req),
        reason: revisionReason,
      }],
    });
    claimedToken = undefined;

    res.status(201).json({
      success: true,
      message: "Price list created successfully",
      price,
    });
  } catch (error) {
    if (claimedToken) {
      try {
        await releaseBusinessId(priceIdOptions.namespace, claimedToken);
      } catch (releaseError) {
        console.error("Release price list code reservation error:", releaseError);
      }
    }
    console.error("Create price error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to create price list",
    });
  }
};


const updatePrice = async (req, res) => {
  try {
    const { id } = req.params;

    const {
      listName,
      company,
      priceType,
      customerScope,
      customerGroup,
      customerIds,
      locationScope,
      locations,
      effectiveFrom,
      effectiveTo,
      revisionReason,
      productId,
      tallyStockItemId,
      baseVariant,
      productName,
      sku,
      barcode,
      category,
      brand,
      packingSize,
      priceListType,
      customerId,
      basePrice,
      packMrp,
      listRate,
      taxBasis,
      gstPercent,
      discountPercent,
      discountAmount,
      fixedPrice,
      discountPrice,
      effectiveDate,
      action,
    } = req.body;
    const priceListTypes = normalizePriceListTypes(priceListType);

    const price = await Price.findById(id);

    if (!price) {
      return res.status(404).json({
        success: false,
        message: "Price list not found",
      });
    }

    if (price.approvalStatus === "APPROVED") {
      return res.status(409).json({
        success: false,
        message: "Approved price lists cannot be edited directly. Create a revision instead.",
      });
    }

    if (!hasValidPriceListTypes(priceListTypes)) {
      return res.status(400).json({
        success: false,
        message: "Select at least one valid price list type",
      });
    }

    price.productName = productName;
    price.sku = sku;
    price.barcode = barcode || "";
    price.category = category;
    price.brand = brand;
    price.packingSize = packingSize;
    price.listName = listName || price.listName;
    price.company = company || price.company;
    price.priceType = priceType || priceListTypes[0];
    price.customerScope = customerScope || "ALL_ELIGIBLE";
    price.customerGroup = customerGroup || "";
    price.customerIds = Array.isArray(customerIds) ? customerIds : [];
    price.locationScope = locationScope || "ALL_LOCATIONS";
    price.locations = Array.isArray(locations) ? locations : [];
    price.effectiveFrom = effectiveFrom ? new Date(effectiveFrom) : new Date(effectiveDate);
    price.effectiveTo = effectiveTo ? new Date(effectiveTo) : null;
    price.revisionReason = revisionReason || price.revisionReason;
    price.productId = productId || price.productId;
    price.tallyStockItemId = tallyStockItemId || "";
    price.baseVariant = baseVariant || "";
    price.priceListType = priceListTypes;
    price.customerId = customerId || null;
    const rate = Number(listRate ?? basePrice);
    const gst = Number(gstPercent || 0);
    const calculation = calculatePrice({
      listRate: rate,
      taxBasis: taxBasis || "GST_EXCLUSIVE",
      gstPercent: gst,
      discountPercent,
      discountAmount,
      fixedPrice,
    });
    price.packMrp = Number(packMrp ?? basePrice);
    price.basePrice = Number(packMrp ?? basePrice);
    price.listRate = rate;
    price.taxBasis = taxBasis || "GST_EXCLUSIVE";
    price.gstPercent = gst;
    price.discountPercent = calculation.discountPercent;
    price.discountAmount = calculation.discountAmount;
    price.netTaxableRate = calculation.netTaxableRate;
    price.gstAmount = calculation.gstAmount;
    price.finalPayable = calculation.finalPayable;
    price.fixedPriceMode = fixedPrice !== undefined && fixedPrice !== null && fixedPrice !== "";
    price.discountPrice = calculation.finalPayable;
    price.effectiveDate = effectiveFrom ? new Date(effectiveFrom) : new Date(effectiveDate);

    // Updated price needs approval again
    price.approvalStatus = action === "SUBMIT" ? "PENDING" : "DRAFT";
    price.approvedBy = null;
    price.approvedAt = null;
    price.rejectionReason = "";
    price.submittedAt = action === "SUBMIT" ? new Date() : null;

    await price.save();

    res.status(200).json({
      success: true,
      message: "Price list updated successfully",
      price,
    });
  } catch (error) {
    console.error("Update price error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to update price list",
    });
  }
};

// ======================================================
// GET PRICE BY ID
// ======================================================

const getPriceById = async (req, res) => {
  try {
    const { id } = req.params;

    const price = await Price.findById(id)
      .populate("createdBy", "name email")
      .populate("approvedBy", "name email");

    if (!price) {
      return res.status(404).json({
        success: false,
        message: "Price list not found",
      });
    }

    const restrictedRoles = new Set(["SUPER_ADMIN", "DIRECTOR", "MANAGER", "ACCOUNTANT", "ACCOUNT_MANAGER"]);
    if (!restrictedRoles.has(req.user?.role)) {
      price.costRate = undefined;
      price.marginAmount = undefined;
      price.marginPercent = undefined;
    }

    res.status(200).json({
      success: true,
      price,
    });
  } catch (error) {
    console.error("Get price by ID error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch price list",
    });
  }
};


// ======================================================
// DELETE PRICE
// ======================================================

const deletePrice = async (req, res) => {
  try {
    const { id } = req.params;

    const price = await Price.findById(id);

    if (!price) {
      return res.status(404).json({
        success: false,
        message: "Price list not found",
      });
    }

    if (price.approvalStatus === "APPROVED") {
      return res.status(409).json({
        success: false,
        message: "Approved price lists must be withdrawn rather than deleted.",
      });
    }

    await Price.findByIdAndDelete(id);

    res.status(200).json({
      success: true,
      message: "Price list deleted successfully",
    });
  } catch (error) {
    console.error("Delete price error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to delete price list",
    });
  }
};


// ======================================================
// GET PENDING PRICE REVISIONS
// ======================================================

const getPendingPrices = async (req, res) => {
  try {
    const prices = await Price.find({
      approvalStatus: "PENDING",
    })
      .populate(
        "product",
        "productName sku category brand packingSize mrp"
      )
      .populate(
        "createdBy",
        "name email"
      )
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: prices.length,
      prices,
    });
  } catch (error) {
    console.error(
      "Get pending prices error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to fetch pending prices",
    });
  }
};


// ======================================================
// APPROVE PRICE
// ======================================================

const approvePrice = async (req, res) => {
  try {
    const { id } = req.params;

    const price = await Price.findById(id);

    if (!price) {
      return res.status(404).json({
        success: false,
        message: "Price revision not found",
      });
    }

    if (price.approvalStatus !== "PENDING") {
      return res.status(400).json({
        success: false,
        message:
          "This price revision is already processed",
      });
    }

    const checkerId = getCurrentUserId(req);
    if (price.createdBy && checkerId && String(price.createdBy) === String(checkerId)) {
      return res.status(403).json({
        success: false,
        message: "Maker cannot approve their own price revision.",
      });
    }

    price.approvalStatus = "APPROVED";

    price.approvedBy = checkerId;

    price.approvedAt = new Date();
    price.effectiveStatus = deriveEffectiveStatus(price);
    price.revisionHistory.push({
      action: "APPROVED",
      oldRate: null,
      newRate: price.finalPayable,
      validityFrom: price.effectiveFrom || price.effectiveDate,
      validityTo: price.effectiveTo || null,
      maker: price.createdBy,
      checker: checkerId,
      reason: price.revisionReason,
    });

    await price.save();

    res.status(200).json({
      success: true,
      message:
        "Price revision approved successfully",
      price,
    });
  } catch (error) {
    console.error(
      "Approve price error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to approve price",
    });
  }
};


// ======================================================
// REJECT PRICE
// ======================================================

const rejectPrice = async (req, res) => {
  try {
    const { id } = req.params;

    const { rejectionReason } = req.body;

    const price = await Price.findById(id);

    if (!price) {
      return res.status(404).json({
        success: false,
        message: "Price revision not found",
      });
    }

    if (price.approvalStatus !== "PENDING") {
      return res.status(400).json({
        success: false,
        message:
          "This price revision is already processed",
      });
    }

    price.approvalStatus = "REJECTED";

    price.rejectionReason =
      rejectionReason || "";

    price.approvedBy =
      req.user?.id ||
      req.user?._id ||
      null;

    price.approvedAt = new Date();

    await price.save();

    res.status(200).json({
      success: true,
      message:
        "Price revision rejected successfully",
      price,
    });
  } catch (error) {
    console.error(
      "Reject price error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to reject price",
    });
  }
};


// ======================================================
// PRICE HISTORY
// ======================================================

const getPriceHistory = async (req, res) => {
  try {
    const { priceId } = req.params;

    const price = await Price.findById(priceId)
      .populate("createdBy", "name email")
      .populate("approvedBy", "name email");

    if (!price) {
      return res.status(404).json({
        success: false,
        message: "Price list not found",
      });
    }

    const prices = await Price.find({
      sku: price.sku,
      productName: price.productName,
    })
      .populate("createdBy", "name email")
      .populate("approvedBy", "name email")
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: prices.length,
      prices,
    });
  } catch (error) {
    console.error("Get price history error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch price history",
    });
  }
};


// ======================================================
// PRICE STATISTICS
// ======================================================

const getPriceStats = async (req, res) => {
  try {
    const now = new Date();
    const [totalProducts, pricedSkuRows, effectivePriceListCount, pendingApprovals, scheduledRevisions, expiringOffers, draftCount] =
      await Promise.all([
        Product.countDocuments({ status: "ACTIVE" }),
        Price.distinct("sku", { approvalStatus: "APPROVED", withdrawnAt: null }),
        Price.countDocuments({
          approvalStatus: "APPROVED",
          withdrawnAt: null,
          $and: [
            { $or: [{ effectiveFrom: { $lte: now } }, { effectiveDate: { $lte: now } }] },
            { $or: [{ effectiveTo: null }, { effectiveTo: { $exists: false } }, { effectiveTo: { $gte: now } }] },
          ],
        }),
        Price.countDocuments({ approvalStatus: "PENDING" }),
        Price.countDocuments({
          approvalStatus: "APPROVED",
          withdrawnAt: null,
          $or: [{ effectiveFrom: { $gt: now } }, { effectiveDate: { $gt: now } }],
        }),
        Price.countDocuments({
          approvalStatus: "APPROVED",
          withdrawnAt: null,
          effectiveTo: { $gte: now, $lte: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000) },
        }),
        Price.countDocuments({ approvalStatus: "DRAFT" }),
      ]);
    const missingPrices = Math.max(0, totalProducts - pricedSkuRows.length);

    res.status(200).json({
      success: true,
      stats: {
        totalProducts,
        pricedProducts: pricedSkuRows.length,
        missingPrices,
        effectivePriceLists: effectivePriceListCount,
        pendingApprovals,
        scheduledRevisions,
        expiringOffers,
        draftCount,
      },
    });
  } catch (error) {
    console.error("Get price stats error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch price statistics",
    });
  }
};


// ======================================================
// BULK PRICE UPDATE
// ======================================================

const bulkCreatePrices = async (req, res) => {
  try {
    const { prices } = req.body;

    if (!Array.isArray(prices) || prices.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Prices array is required",
      });
    }

    const formattedPrices = [];
    for (const item of prices) {
      const types = normalizePriceListTypes(item.priceListType);
      const rate = Number(item.listRate ?? item.basePrice);
      const gst = Number(item.gstPercent || 0);
      if (!item.productName || !item.sku || !item.category || !item.brand || !item.packingSize ||
          !Number.isFinite(rate) || rate < 0 || !Number.isFinite(gst) || gst < 0 || gst > 100 ||
          !item.effectiveDate || !hasValidPriceListTypes(types)) {
        return res.status(400).json({ success: false, message: "Bulk import contains invalid price records" });
      }
      const calculation = calculatePrice({
        listRate: rate,
        taxBasis: item.taxBasis || "GST_EXCLUSIVE",
        gstPercent: gst,
        discountPercent: item.discountPercent,
        discountAmount: item.discountAmount,
        fixedPrice: item.fixedPrice,
      });
      formattedPrices.push({
        listName: item.listName || "Bulk Price Draft",
        company: item.company || "",
        priceType: types[0],
        customerScope: item.customerScope || "ALL_ELIGIBLE",
        customerIds: Array.isArray(item.customerIds) ? item.customerIds : [],
        locationScope: item.locationScope || "ALL_LOCATIONS",
        locations: Array.isArray(item.locations) ? item.locations : [],
        effectiveFrom: new Date(item.effectiveDate),
        effectiveTo: item.effectiveTo ? new Date(item.effectiveTo) : null,
        revisionReason: item.revisionReason || "Bulk pricing revision",
        productId: item.productId || null,
        tallyStockItemId: item.tallyStockItemId || "",
        baseVariant: item.baseVariant || "",
        productName: item.productName,
        sku: item.sku,
        barcode: item.barcode || "",
        category: item.category,
        brand: item.brand,
        packingSize: item.packingSize,
        priceListType: types,
        customerId: item.customerId || null,
        packMrp: Number(item.packMrp ?? item.basePrice),
        basePrice: Number(item.packMrp ?? item.basePrice),
        listRate: rate,
        taxBasis: item.taxBasis || "GST_EXCLUSIVE",
        gstPercent: gst,
        discountPercent: calculation.discountPercent,
        discountAmount: calculation.discountAmount,
        netTaxableRate: calculation.netTaxableRate,
        gstAmount: calculation.gstAmount,
        finalPayable: calculation.finalPayable,
        discountPrice: calculation.finalPayable,
        effectiveDate: new Date(item.effectiveDate),
        approvalStatus: "DRAFT",
        createdBy: getCurrentUserId(req),
      });
    }

    for (const price of formattedPrices) {
      const reservation = await reserveBusinessId(priceIdOptions);
      const claimed = await claimBusinessId(priceIdOptions.namespace, reservation.token);
      if (!claimed) throw new Error("Price list code reservation is unavailable");
      price.listCode = claimed.value;
    }

    const createdPrices =
      await Price.insertMany(
        formattedPrices
      );

    res.status(201).json({
      success: true,
      message:
        "Bulk price revisions submitted for approval",
      count: createdPrices.length,
      prices: createdPrices,
    });
  } catch (error) {
    console.error(
      "Bulk price error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to create bulk prices",
    });
  }
};


const submitPrice = async (req, res) => {
  try {
    const price = await Price.findById(req.params.id);
    if (!price) return res.status(404).json({ success: false, message: "Price list not found" });
    if (price.approvalStatus !== "DRAFT") {
      return res.status(400).json({ success: false, message: "Only draft price lists can be submitted" });
    }
    price.approvalStatus = "PENDING";
    price.submittedAt = new Date();
    price.revisionHistory.push({
      action: "SUBMITTED",
      oldRate: null,
      newRate: price.finalPayable,
      validityFrom: price.effectiveFrom || price.effectiveDate,
      validityTo: price.effectiveTo || null,
      maker: getCurrentUserId(req),
      reason: price.revisionReason,
    });
    await price.save();
    res.status(200).json({ success: true, message: "Price list submitted for approval", price });
  } catch (error) {
    console.error("Submit price error:", error);
    res.status(500).json({ success: false, message: "Failed to submit price list" });
  }
};

const withdrawPrice = async (req, res) => {
  try {
    const price = await Price.findById(req.params.id);
    if (!price) return res.status(404).json({ success: false, message: "Price list not found" });
    if (price.approvalStatus !== "APPROVED") {
      return res.status(400).json({ success: false, message: "Only approved price lists can be withdrawn" });
    }
    price.withdrawnAt = new Date();
    price.effectiveStatus = "WITHDRAWN";
    price.revisionHistory.push({
      action: "WITHDRAWN",
      oldRate: price.finalPayable,
      newRate: null,
      validityFrom: price.effectiveFrom || price.effectiveDate,
      validityTo: price.effectiveTo || null,
      maker: getCurrentUserId(req),
      reason: req.body.reason || "Withdrawn by authorised user",
    });
    await price.save();
    res.status(200).json({ success: true, message: "Price list withdrawn", price });
  } catch (error) {
    console.error("Withdraw price error:", error);
    res.status(500).json({ success: false, message: "Failed to withdraw price list" });
  }
};

const getEffectivePrice = async (req, res) => {
  try {
    const { productId, sku, customerId, location, priceType } = req.query;
    if (!productId && !sku) {
      return res.status(400).json({ success: false, message: "Product ID or SKU is required" });
    }
    const filter = {
      approvalStatus: "APPROVED",
      withdrawnAt: null,
      $and: [
        { $or: [{ effectiveFrom: { $lte: new Date() } }, { effectiveDate: { $lte: new Date() } }] },
        { $or: [{ effectiveTo: null }, { effectiveTo: { $exists: false } }, { effectiveTo: { $gte: new Date() } }] },
      ],
    };
    if (productId) filter.productId = productId;
    if (sku) filter.sku = sku;
    if (priceType) filter.priceListType = priceType;

    const candidates = await Price.find(filter).sort({ effectiveFrom: -1, effectiveDate: -1 });
    const eligible = candidates.filter((item) => {
      if (item.customerScope === "SELECTED_CUSTOMERS") {
        return customerId && item.customerIds.some((id) => String(id) === String(customerId));
      }
      if (item.locationScope === "SELECTED_LOCATIONS") {
        return !location || item.locations.includes(location);
      }
      return true;
    });

    const customerSpecific = eligible.filter((item) =>
      item.customerScope === "SELECTED_CUSTOMERS" &&
      customerId &&
      item.customerIds.some((id) => String(id) === String(customerId))
    );
    const selected = customerSpecific[0] || eligible.find((item) => ["DEALER", "PAINTER"].includes(item.priceType)) || eligible[0];
    if (!selected) {
      return res.status(404).json({ success: false, message: "Price Unavailable" });
    }
    res.status(200).json({ success: true, price: selected });
  } catch (error) {
    console.error("Get effective price error:", error);
    res.status(500).json({ success: false, message: "Failed to resolve effective price" });
  }
};


module.exports = {
  reservePriceId,
  getPriceProducts,
  createPrice,
  updatePrice,
  deletePrice,
  getPendingPrices,
  approvePrice,
  rejectPrice,
  getPriceHistory,
  getPriceStats,
  bulkCreatePrices,
  getPriceById,
  submitPrice,
  withdrawPrice,
  getEffectivePrice,
};