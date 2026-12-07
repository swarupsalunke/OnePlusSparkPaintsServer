const Product = require("../../models/superadmin/Product");
const ProductPointRule = require("../../models/superadmin/ProductPointRule");
const {
  findProductPointRule,
  getLitreBucket,
  mergeProductPointRules,
  normalizeProductKey,
} = require("../../utils/productPointRules");

exports.getProductPointRules = async (req, res) => {
  try {
    const [products, savedRules] = await Promise.all([
      Product.find({ status: "ACTIVE" })
        .select("productName sku packingSize")
        .sort({ productName: 1 }),
      ProductPointRule.find().lean(),
    ]);

    const rules = mergeProductPointRules(savedRules);
    const catalogGroups = new Map();
    const unsupportedProducts = [];

    products.forEach((product) => {
      if (!getLitreBucket(product.packingSize)) {
        unsupportedProducts.push({
          productName: product.productName,
          packingSize: product.packingSize,
        });
        return;
      }

      const rule = findProductPointRule(product.productName, rules);
      if (rule) {
        rule.products = [...(rule.products || []), product];
        return;
      }

      const productKey = normalizeProductKey(product.productName);
      if (!productKey) return;

      const group = catalogGroups.get(productKey) || {
        productKey,
        productName: product.productName.replace(
          /\s+(?:10|20)\s*(?:L|LTR|LITRE|LITER)(?:\s*(?:BUCKET|DRUM|CAN))?$/i,
          ""
        ),
        aliases: [productKey],
        points10L: "",
        points20L: "",
        configured: false,
        products: [],
      };
      group.products.push(product);
      catalogGroups.set(productKey, group);
    });

    return res.status(200).json({
      success: true,
      rules: [...rules, ...catalogGroups.values()],
      unsupportedProducts,
    });
  } catch (error) {
    console.error("Fetch product point rules error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch product point rules",
    });
  }
};

exports.saveProductPointRule = async (req, res) => {
  try {
    const { productKey } = req.params;
    const { productName, aliases, points10L, points20L } = req.body || {};
    const normalizedName = normalizeProductKey(productName);
    const tenLPoints = Number(points10L);
    const twentyLPoints = Number(points20L);

    if (
      !productName?.trim() ||
      !normalizedName ||
      normalizedName !== productKey ||
      !Array.isArray(aliases) ||
      !aliases.length ||
      aliases.some((alias) => !normalizeProductKey(alias)) ||
      !Number.isInteger(tenLPoints) ||
      tenLPoints < 0 ||
      !Number.isInteger(twentyLPoints) ||
      twentyLPoints < 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter a product name and valid non-negative whole-number points for both sizes",
      });
    }

    const pointRule = await ProductPointRule.findOneAndUpdate(
      { productKey },
      {
        productKey,
        productName: productName.trim(),
        aliases: [...new Set(aliases.map(normalizeProductKey))],
        points10L: tenLPoints,
        points20L: twentyLPoints,
      },
      {
        upsert: true,
        returnDocument: "after",
        runValidators: true,
      }
    );

    return res.status(200).json({
      success: true,
      message: "Product point rule saved successfully",
      rule: {
        ...pointRule.toObject(),
        configured: true,
      },
    });
  } catch (error) {
    console.error("Save product point rule error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to save product point rule",
    });
  }
};
