const normalizeProductKey = (name = "") =>
  String(name)
    .replace(/\s+(?:10|20)\s*(?:L|LTR|LITRE|LITER)(?:\s*(?:BUCKET|DRUM|CAN))?$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");

const normalizePackingSize = (packingSize = "") => {
  const normalized = String(packingSize)
    .trim()
    .toLowerCase()
    .replace(/(\d+(?:\.\d+)?)\s*(?:l|ltr|litre|liter)\b/gi, "$1 ltr")
    .replace(/\b(bucket|drum|can)\b/gi, "")
    .replace(/[^\w.]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  return /^\d+(?:\.\d+)?$/.test(normalized)
    ? `${normalized} ltr`
    : normalized;
};

const DEFAULT_TOKEN_POINT_CONFIGURATIONS = [
  {
    productName: "Acrylic Interior/Exterior Primer",
    aliases: ["acrylic interior exterior primer"],
    points20: [60, 20],
    points10: [30, 10],
  },
  {
    productName: "Classic Interior/Exterior Emulsion",
    aliases: ["classic interior exterior emulsion"],
    points20: [120, 40],
    points10: [60, 20],
  },
  {
    productName: "Shine Interior/Exterior Emulsion",
    aliases: ["shine interior exterior emulsion", "dry shield pro"],
    points20: [180, 60],
    points10: [90, 30],
  },
  {
    productName: "Lavish Interior / Mica Dust Exterior",
    aliases: ["lavish interior", "mica dust exterior", "mica dust eraser"],
    points20: [240, 80],
    points10: [120, 40],
  },
  {
    productName: "Waterbase Lustre / Antidust Fresh Exterior",
    aliases: ["waterbase lustre", "antidust fresh exterior", "damp guard pro"],
    points20: [300, 100],
    points10: [150, 50],
  },
  {
    productName: "Luxury Emulsion / Ultimate Exterior Emulsion",
    aliases: ["luxury emulsion", "luxury interior", "ultimate exterior emulsion"],
    points20: [360, 120],
    points10: [180, 60],
  },
];

const makeSeedConfiguration = (product, bucketSize, points) => ({
  productKey: normalizeProductKey(product.productName),
  productName: product.productName,
  aliases: product.aliases.map(normalizeProductKey),
  bucketSize,
  painterPoints: points[0],
  dealerPoints: points[1],
  totalPoints: points[0] + points[1],
  painterCashback: 0,
  dealerCashback: 0,
  totalCashback: 0,
  isActive: true,
});

const seedTokenPointConfigurations = async (Configuration) => {
  const operations = DEFAULT_TOKEN_POINT_CONFIGURATIONS.flatMap((product) => [
    makeSeedConfiguration(product, "20 LTR", product.points20),
    makeSeedConfiguration(product, "10 LTR", product.points10),
  ]).map((configuration) => ({
    updateOne: {
      filter: {
        productKey: configuration.productKey,
        bucketSize: configuration.bucketSize,
      },
      update: { $setOnInsert: configuration },
      upsert: true,
    },
  }));

  await Configuration.bulkWrite(operations, { ordered: true });
};

const findTokenPointConfiguration = (productName, bucketSize, configurations = []) => {
  const productKey = normalizeProductKey(productName);
  const packingSizeKey = normalizePackingSize(bucketSize);
  const matches = configurations
    .filter((configuration) =>
      normalizePackingSize(configuration.bucketSize) === packingSizeKey
    )
    .map((configuration) => {
      const aliases = (configuration.aliases || []).map(normalizeProductKey);
      const keys = [normalizeProductKey(configuration.productKey), ...aliases];
      const matchingKey = keys
        .filter((key) => key && productKey.includes(key))
        .sort((left, right) => right.length - left.length)[0];
      return matchingKey ? { configuration, matchingKey } : null;
    })
    .filter(Boolean)
    .sort((left, right) => right.matchingKey.length - left.matchingKey.length);

  return matches[0]?.configuration || null;
};

module.exports = {
  DEFAULT_TOKEN_POINT_CONFIGURATIONS,
  findTokenPointConfiguration,
  normalizeProductKey,
  normalizePackingSize,
  seedTokenPointConfigurations,
};
