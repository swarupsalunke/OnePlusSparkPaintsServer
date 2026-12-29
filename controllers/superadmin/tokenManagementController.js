const crypto = require("crypto");
const mongoose = require("mongoose");
const GeneratedToken = require("../../models/superadmin/GeneratedToken");
const Product = require("../../models/superadmin/Product");
const TokenPointConfiguration = require("../../models/superadmin/TokenPointConfiguration");
const TokenRedemption = require("../../models/superadmin/TokenRedemption");
const User = require("../../models/superadmin/User");
const {
  findTokenPointConfiguration,
  normalizeProductKey,
  normalizePackingSize,
} = require("../../utils/tokenPointConfigurations");

const TOKEN_ID_CHARACTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const TOKEN_ID_PATTERN = /^SPK[A-Z0-9]{9}$/;
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isTwoDecimalAmount = (value) =>
  Math.abs(value * 100 - Math.round(value * 100)) < 1e-8;
const generateTokenId = () => `SPK${Array.from(
  { length: 9 },
  () => TOKEN_ID_CHARACTERS[crypto.randomInt(TOKEN_ID_CHARACTERS.length)]
).join("")}`;

const parseExpiry = (value) => {
  if (typeof value !== "string" || !value.trim()) return null;
  const rawValue = value.trim();
  let expiry;
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawValue)) {
    const [year, month, day] = rawValue.split("-").map(Number);
    expiry = new Date(Date.UTC(year, month - 1, day));
    if (
      expiry.getUTCFullYear() !== year ||
      expiry.getUTCMonth() !== month - 1 ||
      expiry.getUTCDate() !== day
    ) {
      return null;
    }
    expiry.setUTCHours(23, 59, 59, 999);
  } else {
    expiry = new Date(rawValue);
  }
  if (Number.isNaN(expiry.getTime())) return null;
  return expiry;
};

const getCatalog = async (req, res) => {
  try {
    const [products, configurations] = await Promise.all([
      Product.find({ status: "ACTIVE", saleEnabled: true })
        .select("productName packingSize")
        .sort({ productName: 1, packingSize: 1 })
        .lean(),
      TokenPointConfiguration.find({ isActive: true }).lean(),
    ]);

    const grouped = new Map();
    products.forEach((product) => {
      const packingSize = String(product.packingSize || "").trim();
      if (!packingSize) return;
      const configuration = findTokenPointConfiguration(
        product.productName,
        packingSize,
        configurations
      );
      const productKey = normalizeProductKey(product.productName);
      const group = grouped.get(productKey) || {
        productKey,
        productName: product.productName,
        buckets: {},
      };
      if (!group.buckets[packingSize]) {
        group.buckets[packingSize] = {
          productId: String(product._id),
          productName: product.productName,
          packingSize,
          configuration: configuration ? {
            _id: String(configuration._id),
            painterPoints: configuration.painterPoints,
            dealerPoints: configuration.dealerPoints,
            totalPoints: configuration.totalPoints,
            painterCashback: configuration.painterCashback,
            dealerCashback: configuration.dealerCashback,
            totalCashback: configuration.totalCashback,
          } : null,
        };
      }
      grouped.set(productKey, group);
    });

    return res.status(200).json({ success: true, products: [...grouped.values()] });
  } catch (error) {
    console.error("Fetch token catalog error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch token catalog" });
  }
};

const getConfigurations = async (req, res) => {
  try {
    const configurations = await TokenPointConfiguration.find()
      .sort({ productName: 1, bucketSize: 1 })
      .lean();
    return res.status(200).json({ success: true, configurations });
  } catch (error) {
    console.error("Fetch token point configurations error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch point configurations" });
  }
};

const saveConfiguration = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      productName,
      bucketSize,
      painterPoints,
      dealerPoints,
      painterCashback,
      dealerCashback,
      aliases,
    } = req.body || {};
    const productKey = normalizeProductKey(productName);
    const packingSize = typeof bucketSize === "string" ? bucketSize.trim() : "";
    const values = [painterPoints, dealerPoints, painterCashback, dealerCashback].map(Number);
    const [painterPointsValue, dealerPointsValue, painterCashbackValue, dealerCashbackValue] = values;

    if (
      !productKey ||
      !packingSize ||
      packingSize.length > 80 ||
      values.some((value) => !Number.isFinite(value) || value < 0) ||
      !Number.isInteger(painterPointsValue) ||
      !Number.isInteger(dealerPointsValue) ||
      !values.slice(2).every(isTwoDecimalAmount) ||
      (aliases !== undefined && (!Array.isArray(aliases) || aliases.some((item) => typeof item !== "string")))
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter a product, packing size, whole-number points, and valid non-negative cashback amounts",
      });
    }

    if (id && !mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid configuration ID" });
    }

    const activeProduct = await Product.findOne({
      productName: String(productName).trim(),
      packingSize,
      status: "ACTIVE",
      saleEnabled: true,
    }).select("_id");
    if (!activeProduct) {
      const existing = id
        ? await TokenPointConfiguration.findById(id).lean()
        : null;
      const unchangedExistingMapping = existing &&
        existing.productKey === productKey &&
        normalizePackingSize(existing.bucketSize) === normalizePackingSize(packingSize);
      if (!unchangedExistingMapping) {
        return res.status(404).json({
          success: false,
          message: "Select a product and packing size from active Product Management records",
        });
      }
    }

    const existingConfigurations = await TokenPointConfiguration.find().lean();
    const duplicate = existingConfigurations.find((configuration) =>
      String(configuration._id) !== String(id || "") &&
      findTokenPointConfiguration(productName, packingSize, [configuration])
    );
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "A configuration already exists for this product and packing size",
      });
    }

    const configurationData = {
      productKey,
      productName: String(productName).trim(),
      bucketSize: packingSize,
      painterPoints: painterPointsValue,
      dealerPoints: dealerPointsValue,
      totalPoints: painterPointsValue + dealerPointsValue,
      painterCashback: painterCashbackValue,
      dealerCashback: dealerCashbackValue,
      totalCashback: Math.round((painterCashbackValue + dealerCashbackValue) * 100) / 100,
    };
    if (aliases !== undefined) {
      configurationData.aliases = [...new Set(aliases.map(normalizeProductKey).filter(Boolean))];
    }

    const filter = id ? { _id: id } : { productKey, bucketSize: packingSize };
    const configuration = await TokenPointConfiguration.findOneAndUpdate(
      filter,
      { $set: configurationData, ...(id ? {} : { $setOnInsert: { isActive: true } }) },
      { upsert: !id, new: true, runValidators: true, setDefaultsOnInsert: true }
    );
    if (!configuration) {
      return res.status(404).json({ success: false, message: "Configuration not found" });
    }

    return res.status(200).json({
      success: true,
      message: "Product point configuration saved",
      configuration,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A configuration already exists for this product and packing size",
      });
    }
    console.error("Save token point configuration error:", error);
    return res.status(500).json({ success: false, message: "Failed to save point configuration" });
  }
};

const setConfigurationStatus = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id) || typeof req.body?.isActive !== "boolean") {
      return res.status(400).json({ success: false, message: "A valid configuration and status are required" });
    }
    const configuration = await TokenPointConfiguration.findByIdAndUpdate(
      id,
      { $set: { isActive: req.body.isActive } },
      { new: true }
    );
    if (!configuration) {
      return res.status(404).json({ success: false, message: "Configuration not found" });
    }
    return res.status(200).json({ success: true, configuration });
  } catch (error) {
    console.error("Update token configuration status error:", error);
    return res.status(500).json({ success: false, message: "Failed to update configuration status" });
  }
};

const buildTokenDocuments = async ({
  productId,
  bucketSize: legacyBucketSize,
  packingSize: suppliedPackingSize,
  expiryDate,
  count,
  tokenId: suppliedTokenId,
  tokenCash: suppliedTokenCash,
  painterPoints: suppliedPainterPoints,
  dealerPoints: suppliedDealerPoints,
  painterCashback: suppliedPainterCashback,
  dealerCashback: suppliedDealerCashback,
}) => {
  const packingSize = String(suppliedPackingSize ?? legacyBucketSize ?? "").trim();
  if (!mongoose.isValidObjectId(productId) || !packingSize || packingSize.length > 80) {
    const error = new Error("Select a valid product and packing size");
    error.status = 400;
    throw error;
  }
  if (!Number.isInteger(count) || count < 1 || count > 5000) {
    const error = new Error("Token count must be between 1 and 5,000");
    error.status = 400;
    throw error;
  }
  const expiresAt = parseExpiry(expiryDate);
  if (!expiresAt || expiresAt <= new Date()) {
    const error = new Error("Choose a valid expiry date in the future");
    error.status = 400;
    throw error;
  }

  const [product, configurations] = await Promise.all([
    Product.findOne({
      _id: productId,
      status: "ACTIVE",
      saleEnabled: true,
    }).select("productName packingSize"),
    TokenPointConfiguration.find({ isActive: true }).lean(),
  ]);
  if (!product) {
    const error = new Error("Active product not found");
    error.status = 404;
    throw error;
  }
  if (normalizePackingSize(product.packingSize) !== normalizePackingSize(packingSize)) {
    const error = new Error("The selected product does not match the selected packing size");
    error.status = 400;
    throw error;
  }

  const configuration = findTokenPointConfiguration(
    product.productName,
    product.packingSize,
    configurations
  );
  if (!configuration) {
    const error = new Error("No active point configuration exists for this product and packing size");
    error.status = 409;
    throw error;
  }

  const suppliedRewards = [
    suppliedPainterPoints,
    suppliedDealerPoints,
    suppliedPainterCashback,
    suppliedDealerCashback,
  ];
  const hasRewardOverrides = suppliedRewards.some((value) => value !== undefined);
  if (hasRewardOverrides && suppliedRewards.some((value) => value === undefined)) {
    const error = new Error("Provide Painter points, Dealer points, Painter cashback, and Dealer cashback together");
    error.status = 400;
    throw error;
  }

  const rewardValues = hasRewardOverrides
    ? suppliedRewards.map(Number)
    : [
      Number(configuration.painterPoints || 0),
      Number(configuration.dealerPoints || 0),
      Number(configuration.painterCashback || 0),
      Number(configuration.dealerCashback || 0),
    ];
  const [painterPoints, dealerPoints, painterCashbackValue, dealerCashbackValue] = rewardValues;
  if (
    rewardValues.some((value) => !Number.isFinite(value) || value < 0) ||
    !Number.isInteger(painterPoints) ||
    !Number.isInteger(dealerPoints) ||
    ![painterCashbackValue, dealerCashbackValue].every(isTwoDecimalAmount)
  ) {
    const error = new Error("Reward points must be whole non-negative numbers and cashback must be non-negative with up to two decimal places");
    error.status = 400;
    throw error;
  }

  let tokenCash;
  let painterCashbackCents;
  let dealerCashbackCents;
  if (hasRewardOverrides) {
    painterCashbackCents = Math.round(painterCashbackValue * 100);
    dealerCashbackCents = Math.round(dealerCashbackValue * 100);
    tokenCash = (painterCashbackCents + dealerCashbackCents) / 100;
  } else {
    const tokenCashValue = suppliedTokenCash === undefined
      ? Number(configuration.totalCashback || 0)
      : Number(suppliedTokenCash);
    if (
      !Number.isFinite(tokenCashValue) ||
      tokenCashValue < 0 ||
      !isTwoDecimalAmount(tokenCashValue)
    ) {
      const error = new Error("Token Cash must be a non-negative amount with up to two decimal places");
      error.status = 400;
      throw error;
    }

    const tokenCashCents = Math.round(tokenCashValue * 100);
    const painterRatioCents = Math.round(Number(configuration.painterCashback || 0) * 100);
    const dealerRatioCents = Math.round(Number(configuration.dealerCashback || 0) * 100);
    const totalRatioCents = painterRatioCents + dealerRatioCents;
    if (tokenCashCents > 0 && totalRatioCents === 0) {
      const error = new Error("Set a non-zero Painter or Dealer cashback configuration before assigning Token Cash");
      error.status = 409;
      throw error;
    }
    painterCashbackCents = totalRatioCents
      ? Math.round((tokenCashCents * painterRatioCents) / totalRatioCents)
      : 0;
    dealerCashbackCents = tokenCashCents - painterCashbackCents;
    tokenCash = tokenCashCents / 100;
  }

  if (suppliedTokenId !== undefined && count !== 1) {
    const error = new Error("A manual Token ID can only be used when generating one token");
    error.status = 400;
    throw error;
  }
  const manualTokenId = suppliedTokenId === undefined
    ? ""
    : String(suppliedTokenId).trim().toUpperCase();
  if (suppliedTokenId !== undefined && !TOKEN_ID_PATTERN.test(manualTokenId)) {
    const error = new Error("Token ID must be 12 characters: SPK followed by 9 letters or numbers");
    error.status = 400;
    throw error;
  }

  const now = new Date();
  const generatedTokenIds = new Set(manualTokenId ? [manualTokenId] : []);
  const createUniqueTokenId = () => {
    let tokenId;
    do {
      tokenId = generateTokenId();
    } while (generatedTokenIds.has(tokenId));
    generatedTokenIds.add(tokenId);
    return tokenId;
  };

  return Array.from({ length: count }, (_, index) => {
    const tokenId = index === 0 && manualTokenId
      ? manualTokenId
      : createUniqueTokenId();
    return {
      tokenId,
      qrPayload: tokenId,
      product: product._id,
      productName: product.productName,
      bucketSize: product.packingSize,
      painterPoints,
      dealerPoints,
      totalPoints: painterPoints + dealerPoints,
      tokenCash,
      painterCashback: painterCashbackCents / 100,
      dealerCashback: dealerCashbackCents / 100,
      totalCashback: tokenCash,
      expiresAt,
      status: "Not Used",
      createdAt: now,
      updatedAt: now,
    };
  });
};

const generateTokens = async (req, res) => {
  try {
    const count = req.body?.count === undefined ? 1 : Number(req.body.count);
    const documents = await buildTokenDocuments({ ...req.body, count });
    const tokens = await GeneratedToken.insertMany(documents, { ordered: true });
    return res.status(201).json({
      success: true,
      message: `${tokens.length} token${tokens.length === 1 ? "" : "s"} generated`,
      count: tokens.length,
      tokens,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: req.body?.tokenId
          ? "That Token ID already exists"
          : "A token ID collision occurred; please retry generation",
      });
    }
    console.error("Generate tokens error:", error);
    return res.status(500).json({ success: false, message: "Failed to generate tokens" });
  }
};

const getTokenSummary = async (req, res) => {
  try {
    const now = new Date();
    await GeneratedToken.updateMany(
      { status: "Not Used", expiresAt: { $lte: now } },
      { $set: { status: "Expired" } }
    );
    const [counts, distributed] = await Promise.all([
      GeneratedToken.aggregate([
        {
          $group: {
            _id: null,
            totalGenerated: { $sum: 1 },
            usedTokens: { $sum: { $cond: [{ $eq: ["$status", "Used"] }, 1, 0] } },
            unusedTokens: { $sum: { $cond: [{ $eq: ["$status", "Not Used"] }, 1, 0] } },
            expiredTokens: { $sum: { $cond: [{ $eq: ["$status", "Expired"] }, 1, 0] } },
          },
        },
      ]),
      TokenRedemption.aggregate([
        {
          $group: {
            _id: null,
            painterPointsDistributed: { $sum: "$painterPoints" },
            dealerPointsDistributed: { $sum: "$dealerPoints" },
            painterCashbackDistributed: { $sum: "$painterCashback" },
            dealerCashbackDistributed: { $sum: "$dealerCashback" },
          },
        },
      ]),
    ]);
    return res.status(200).json({
      success: true,
      summary: {
        totalGenerated: counts[0]?.totalGenerated || 0,
        usedTokens: counts[0]?.usedTokens || 0,
        unusedTokens: counts[0]?.unusedTokens || 0,
        expiredTokens: counts[0]?.expiredTokens || 0,
        painterPointsDistributed: distributed[0]?.painterPointsDistributed || 0,
        dealerPointsDistributed: distributed[0]?.dealerPointsDistributed || 0,
        painterCashbackDistributed: distributed[0]?.painterCashbackDistributed || 0,
        dealerCashbackDistributed: distributed[0]?.dealerCashbackDistributed || 0,
      },
    });
  } catch (error) {
    console.error("Fetch token summary error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch token summary" });
  }
};

const getTokens = async (req, res) => {
  try {
    const {
      search = "",
      product = "",
      bucketSize = "",
      status = "",
      from = "",
      to = "",
      page = "1",
      limit = "20",
    } = req.query;
    if (product && !mongoose.isValidObjectId(product)) {
      return res.status(400).json({ success: false, message: "Invalid product filter" });
    }
    if (status && !["Not Used", "Used", "Expired", "Blocked"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid token status filter" });
    }
    if (
      (from && Number.isNaN(new Date(from).getTime())) ||
      (to && Number.isNaN(new Date(to).getTime()))
    ) {
      return res.status(400).json({ success: false, message: "Invalid date range filter" });
    }
    await GeneratedToken.updateMany(
      { status: "Not Used", expiresAt: { $lte: new Date() } },
      { $set: { status: "Expired" } }
    );

    const filter = {};
    const query = String(search).trim();
    if (query) {
      const expression = new RegExp(escapeRegex(query), "i");
      filter.$or = [
        { tokenId: expression },
        { productName: expression },
        { bucketSize: expression },
      ];
    }
    if (product) filter.product = product;
    if (bucketSize) filter.bucketSize = String(bucketSize).slice(0, 80);
    if (status) filter.status = status;
    if (from || to) {
      filter.createdAt = {};
      if (from && !Number.isNaN(new Date(from).getTime())) filter.createdAt.$gte = new Date(from);
      if (to && !Number.isNaN(new Date(to).getTime())) {
        const end = new Date(to);
        end.setUTCHours(23, 59, 59, 999);
        filter.createdAt.$lte = end;
      }
    }
    const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
    const pageLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
    const [tokens, total] = await Promise.all([
      GeneratedToken.find(filter)
        .populate("product", "productName sku")
        .sort({ createdAt: -1 })
        .skip((pageNumber - 1) * pageLimit)
        .limit(pageLimit)
        .lean(),
      GeneratedToken.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      tokens,
      pagination: { page: pageNumber, limit: pageLimit, total, pages: Math.ceil(total / pageLimit) },
    });
  } catch (error) {
    console.error("Fetch generated tokens error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch tokens" });
  }
};

const updateToken = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid token ID" });
    }
    let update;
    let filter;
    if (req.body?.action === "block") {
      filter = { _id: id, status: { $in: ["Not Used", "Expired"] } };
      update = { $set: { status: "Blocked" } };
    } else {
      const expiresAt = parseExpiry(req.body?.expiresAt);
      if (!expiresAt || expiresAt <= new Date()) {
        return res.status(400).json({ success: false, message: "Only unused tokens can be updated with a future expiry date" });
      }
      filter = { _id: id, status: "Not Used" };
      update = { $set: { expiresAt } };
    }
    const token = await GeneratedToken.findOneAndUpdate(
      filter,
      update,
      { new: true, runValidators: true }
    );
    if (!token) {
      const currentToken = await GeneratedToken.findById(id).select("status");
      if (!currentToken) {
        return res.status(404).json({ success: false, message: "Token not found" });
      }
      if (currentToken.status === "Used") {
        return res.status(409).json({ success: false, message: "Used tokens cannot be changed" });
      }
      return res.status(409).json({ success: false, message: "This token can no longer be changed" });
    }
    return res.status(200).json({ success: true, message: "Token updated", token });
  } catch (error) {
    console.error("Update token error:", error);
    return res.status(500).json({ success: false, message: "Failed to update token" });
  }
};

const deleteToken = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid token ID" });
    }
    const id = req.params.id;
    if (await TokenRedemption.exists({ token: id })) {
      return res.status(409).json({
        success: false,
        message: "A token with a completed transaction cannot be deleted; block it instead",
      });
    }
    const token = await GeneratedToken.findOneAndDelete({
      _id: id,
      status: { $in: ["Not Used", "Expired", "Blocked"] },
    });
    if (!token) {
      const currentToken = await GeneratedToken.findById(id).select("status");
      if (!currentToken) return res.status(404).json({ success: false, message: "Token not found" });
      if (currentToken.status === "Used" || await TokenRedemption.exists({ token: id })) {
        return res.status(409).json({
          success: false,
          message: "A token with a completed transaction cannot be deleted; block it instead",
        });
      }
      return res.status(409).json({ success: false, message: "This token can no longer be deleted" });
    }
    return res.status(200).json({ success: true, message: "Token deleted" });
  } catch (error) {
    console.error("Delete token error:", error);
    return res.status(500).json({ success: false, message: "Failed to delete token" });
  }
};

const getTokenTransactions = async (req, res) => {
  try {
    const {
      search = "",
      product = "",
      bucketSize = "",
      from = "",
      to = "",
      page = "1",
      limit = "20",
    } = req.query;
    if (product && !mongoose.isValidObjectId(product)) {
      return res.status(400).json({ success: false, message: "Invalid product filter" });
    }
    if (
      (from && Number.isNaN(new Date(from).getTime())) ||
      (to && Number.isNaN(new Date(to).getTime()))
    ) {
      return res.status(400).json({ success: false, message: "Invalid date range filter" });
    }
    const filter = {};
    const query = String(search).trim();
    if (query) {
      const expression = new RegExp(escapeRegex(query), "i");
      filter.$or = [
        { tokenId: expression },
        { productName: expression },
        { painterName: expression },
        { painterMobile: expression },
        { dealerName: expression },
        { dealerMobile: expression },
      ];
      if (mongoose.isValidObjectId(query)) {
        const userId = new mongoose.Types.ObjectId(query);
        filter.$or.push({ painter: userId }, { dealer: userId });
      }
      if (/^USR\d*$/i.test(query)) {
        const users = await User.find({
          userId: new RegExp(escapeRegex(query), "i"),
          role: { $in: ["PAINTER", "DEALER"] },
        }).select("_id").lean();
        const userIds = users.map((user) => user._id);
        if (userIds.length) {
          filter.$or.push({ painter: { $in: userIds } }, { dealer: { $in: userIds } });
        }
      }
    }
    if (product) filter.product = product;
    if (bucketSize) filter.bucketSize = String(bucketSize).slice(0, 80);
    if (from || to) {
      filter.scannedAt = {};
      if (from && !Number.isNaN(new Date(from).getTime())) filter.scannedAt.$gte = new Date(from);
      if (to && !Number.isNaN(new Date(to).getTime())) {
        const end = new Date(to);
        end.setUTCHours(23, 59, 59, 999);
        filter.scannedAt.$lte = end;
      }
    }
    const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
    const pageLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
    const [transactions, total] = await Promise.all([
      TokenRedemption.find(filter)
        .populate("painter", "name mobile")
        .populate("dealer", "name mobile")
        .sort({ scannedAt: -1 })
        .skip((pageNumber - 1) * pageLimit)
        .limit(pageLimit)
        .lean(),
      TokenRedemption.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      transactions,
      pagination: { page: pageNumber, limit: pageLimit, total, pages: Math.ceil(total / pageLimit) },
    });
  } catch (error) {
    console.error("Fetch token transaction history error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch token transaction history" });
  }
};

module.exports = {
  getCatalog,
  getConfigurations,
  saveConfiguration,
  setConfigurationStatus,
  generateTokens,
  getTokenSummary,
  getTokens,
  updateToken,
  deleteToken,
  getTokenTransactions,
};
