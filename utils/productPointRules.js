const normalizeProductKey = (name = "") =>
  String(name)
    .replace(/\s+(?:10|20)\s*(?:L|LTR|LITRE|LITER)(?:\s*(?:BUCKET|DRUM|CAN))?$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");

const getLitreBucket = (packingSize = "") => {
  const match = String(packingSize).match(
    /^(?:\s*)(10|20)(?:\s*(?:L|LTR|LITRE|LITER)\b)?(?:\s*(?:BUCKET|DRUM|CAN))?\s*$/i
  );
  return match ? `${match[1]}L` : null;
};

const DEFAULT_PRODUCT_POINT_RULES = [
  {
    productKey: "acrylic interior exterior primer",
    productName: "Acrylic Interior/Exterior Primer",
    aliases: ["acrylic interior exterior primer"],
    points10L: 30,
    points20L: 60,
  },
  {
    productKey: "classic interior exterior emulsion",
    productName: "Classic Interior/Exterior Emulsion",
    aliases: ["classic interior exterior emulsion"],
    points10L: 60,
    points20L: 120,
  },
  {
    productKey: "shine interior exterior emulsion dry shield pro",
    productName: "Shine Interior/Exterior Emulsion / Dry Shield Pro",
    aliases: ["shine interior exterior emulsion", "dry shield pro"],
    points10L: 90,
    points20L: 180,
  },
  {
    productKey: "lavish interior mica dust eraser damp guard",
    productName: "Lavish Interior / Mica Dust Eraser / Damp Guard",
    aliases: ["lavish interior", "mica dust eraser", "damp guard"],
    points10L: 120,
    points20L: 240,
  },
  {
    productKey: "waterbase lustre antidust fresh exterior damp guard pro",
    productName: "Waterbase Lustre / Antidust Fresh Exterior / Damp Guard Pro",
    aliases: ["waterbase lustre", "antidust fresh exterior", "damp guard pro"],
    points10L: 150,
    points20L: 300,
  },
  {
    productKey: "luxury emulsion ultimate exterior emulsion damp guard max",
    productName: "Luxury Emulsion / Ultimate Exterior Emulsion / Damp Guard Max",
    aliases: ["luxury emulsion", "ultimate exterior emulsion", "damp guard max"],
    points10L: 180,
    points20L: 360,
  },
];

const mergeProductPointRules = (savedRules = []) => {
  const savedByKey = new Map(
    savedRules.map((rule) => [rule.productKey, rule])
  );
  const mergedDefaults = DEFAULT_PRODUCT_POINT_RULES.map((rule) => {
    const saved = savedByKey.get(rule.productKey);
    return {
      ...rule,
      ...(saved
        ? {
            aliases: saved.aliases?.length ? saved.aliases : rule.aliases,
            points10L: saved.points10L,
            points20L: saved.points20L,
            configured: true,
          }
        : { configured: true, isDefault: true }),
    };
  });
  const defaultKeys = new Set(DEFAULT_PRODUCT_POINT_RULES.map((rule) => rule.productKey));
  const customRules = savedRules
    .filter((rule) => !defaultKeys.has(rule.productKey))
    .map((rule) => ({ ...rule.toObject?.(), ...rule, configured: true }));

  return [...mergedDefaults, ...customRules];
};

const findProductPointRule = (productName, rules = []) => {
  const productKey = normalizeProductKey(productName);
  const exactRule = rules.find(
    (rule) => rule.productKey === productKey && rule.configured !== false
  );

  if (exactRule) return exactRule;

  const matches = rules
    .filter((rule) => rule.configured !== false)
    .flatMap((rule) =>
      (rule.aliases || []).map((alias) => ({
        rule,
        alias: normalizeProductKey(alias),
      }))
    )
    .filter(({ alias }) => alias && productKey.includes(alias))
    .sort((left, right) => right.alias.length - left.alias.length);

  return matches[0]?.rule || null;
};

const resolveProductPoints = (product, rules = []) => {
  const bucket = getLitreBucket(product?.packingSize);
  if (!bucket) return null;

  const rule = findProductPointRule(product?.productName, rules);
  if (!rule) return null;

  const points = bucket === "10L" ? rule.points10L : rule.points20L;
  return Number.isFinite(Number(points)) ? Number(points) : null;
};

module.exports = {
  DEFAULT_PRODUCT_POINT_RULES,
  findProductPointRule,
  getLitreBucket,
  mergeProductPointRules,
  normalizeProductKey,
  resolveProductPoints,
};
