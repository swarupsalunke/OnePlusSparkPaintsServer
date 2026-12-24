const LoyaltyTier = require("../models/superadmin/loyaltyTierModel");
const ProductPointRule = require("../models/superadmin/ProductPointRule");

const PAINTER_TIERS = [
  { tierName: "Spark Club", level: 1, minPoints: 1001, maxPoints: 2499, cashReward: 800, giftReward: "Watch" },
  { tierName: "Spark Club", level: 2, minPoints: 2500, maxPoints: 4999, cashReward: 1000, giftReward: "-" },
  { tierName: "Active Painter", level: 3, minPoints: 5000, maxPoints: 7500, cashReward: 1500, giftReward: "Mini TV Speaker" },
  { tierName: "Active Painter", level: 4, minPoints: 7501, maxPoints: 9999, cashReward: 2500, giftReward: "-" },
  { tierName: "Spark Icon", level: 5, minPoints: 10000, maxPoints: 14999, cashReward: 3500, giftReward: "Putty Mixer Machine" },
  { tierName: "Spark Icon", level: 6, minPoints: 15000, maxPoints: 19999, cashReward: 5000, giftReward: "-" },
  { tierName: "Spark Champion", level: 7, minPoints: 20000, maxPoints: 29999, cashReward: 7000, giftReward: "Sanding Machine" },
  { tierName: "Spark Champion", level: 8, minPoints: 30000, maxPoints: 44999, cashReward: 10000, giftReward: "-" },
  { tierName: "One Plus Warrior", level: 9, minPoints: 45000, maxPoints: 59999, cashReward: 15000, giftReward: "Branded 43-inch Smart LED TV" },
  { tierName: "One Plus Warrior", level: 10, minPoints: 60000, maxPoints: 74999, cashReward: 20000, giftReward: "-" },
  { tierName: "One Plus Hero", level: 11, minPoints: 75000, maxPoints: 99999, cashReward: 25000, giftReward: "Branded Fridge / Washing Machine" },
  { tierName: "Spark Legend", level: 12, minPoints: 100000, maxPoints: 149999, cashReward: 30000, giftReward: "Domestic Trip - 1 Person" },
  { tierName: "One Plus Lifetime Legend", level: 13, minPoints: 150000, maxPoints: 200000, cashReward: 50000, giftReward: "International Trip - 1 person" },
];

const LEGACY_PAINTER_TIERS = [
  { tierName: "Spark Club", level: 1, minPoints: 1001, maxPoints: 2499, cashReward: 800, giftReward: "Watch" },
  { tierName: "Active Painter", level: 2, minPoints: 2500, maxPoints: 4999, cashReward: 1000, giftReward: "-" },
  { tierName: "Spark Icon", level: 3, minPoints: 5000, maxPoints: 7500, cashReward: 1500, giftReward: "Mini TV Speaker" },
  { tierName: "Spark Champion", level: 4, minPoints: 7501, maxPoints: 9999, cashReward: 2500, giftReward: "-" },
  { tierName: "One Plus Warrior", level: 5, minPoints: 10000, maxPoints: 14999, cashReward: 3500, giftReward: "Potty Mixer Machine" },
  { tierName: "One Plus Hero", level: 6, minPoints: 15000, maxPoints: 19999, cashReward: 5000, giftReward: "Sanding Machine" },
  { tierName: "Spark Legend", level: 7, minPoints: 20000, maxPoints: 29999, cashReward: 7000, giftReward: "Branded 43-inch Smart LED TV" },
  { tierName: "One Plus Lifetime Legend", level: 8, minPoints: 30000, maxPoints: 44999, cashReward: 10000, giftReward: "Branded Fridge / Washing Machine" },
  { tierName: "One Plus Warrior", level: 9, minPoints: 45000, maxPoints: 59999, cashReward: 15000, giftReward: "-" },
  { tierName: "One Plus Hero", level: 10, minPoints: 60000, maxPoints: 74999, cashReward: 20000, giftReward: "-" },
  { tierName: "Spark Legend", level: 11, minPoints: 75000, maxPoints: 99999, cashReward: 25000, giftReward: "Domestic Trip - 1 Person" },
  { tierName: "Spark Legend", level: 12, minPoints: 100000, maxPoints: 149999, cashReward: 30000, giftReward: "International Trip - 1 Person" },
  { tierName: "One Plus Lifetime Legend", level: 13, minPoints: 150000, maxPoints: 200000, cashReward: 50000, giftReward: "-" },
];

const PRODUCT_POINT_RULES = [
  ["acrylic interior exterior primer", "Acrylic Interior/Exterior Primer", 30, 60],
  ["classic interior exterior emulsion", "Classic Interior/Exterior Emulsion", 60, 120],
  ["shine interior exterior emulsion dry shield pro", "Shine Interior/Exterior Emulsion / Dry Shield Pro", 90, 180],
  ["lavish interior mica dust eraser damp guard", "Lavish Interior / Mica Dust Eraser / Damp Guard", 120, 240],
  ["waterbase lustre antidust fresh exterior damp guard pro", "Waterbase Lustre / Antidust Fresh Exterior / Damp Guard Pro", 150, 300],
  ["luxury emulsion ultimate exterior emulsion damp guard max", "Luxury Emulsion / Ultimate Exterior Emulsion / Damp Guard Max", 180, 360],
];

const seedSparkClubDefaults = async () => {
  for (const [index, tier] of PAINTER_TIERS.entries()) {
    const legacy = LEGACY_PAINTER_TIERS[index];
    await LoyaltyTier.updateOne(
      {
        level: legacy.level,
        tierName: legacy.tierName,
        tierType: "SPARK_CLUB",
        applicableTo: "PAINTER",
        minPoints: legacy.minPoints,
        maxPoints: legacy.maxPoints,
        cashReward: legacy.cashReward,
        giftReward: legacy.giftReward,
      },
      {
        $set: {
          ...tier,
          applicableTo: ["PAINTER"],
          effectiveFrom: new Date("2025-10-01T00:00:00.000Z"),
          effectiveTo: new Date("2027-03-31T23:59:59.999Z"),
        }
      }
    );

    await LoyaltyTier.updateOne(
      {
        tierName: tier.tierName,
        level: tier.level,
        tierType: "SPARK_CLUB",
        applicableTo: "PAINTER",
      },
      {
        $setOnInsert: {
          ...tier,
          tierType: "SPARK_CLUB",
          applicableTo: ["PAINTER"],
          status: "ACTIVE",
          effectiveFrom: new Date("2025-10-01T00:00:00.000Z"),
          effectiveTo: new Date("2027-03-31T23:59:59.999Z"),
          benefits: {},
          qualificationRules: {},
        },
      },
      { upsert: true }
    );
  }

  await LoyaltyTier.updateMany(
    { applicableTo: "PAINTER" },
    { $set: { applicableTo: ["PAINTER"] } }
  );

  for (const [productKey, productName, points10L, points20L] of PRODUCT_POINT_RULES) {
    await ProductPointRule.updateOne(
      { productKey },
      {
        $setOnInsert: {
          productKey,
          productName,
          points10L,
          points20L,
          aliases: [productKey],
        },
      },
      { upsert: true }
    );
  }
};

const DIRECT_CASH_REWARD_CHART = [
  { category: "Economy", product: "Interior Primer", cash20L: 50, cash10L: 25 },
  { category: "Economy", product: "Combo Primer", cash20L: 50, cash10L: 25 },
  { category: "Economy", product: "Exterior Primer", cash20L: 50, cash10L: 25 },
  { category: "Economy", product: "Eco-Fresh Interior Emulsion", cash20L: 50, cash10L: 25 },
  { category: "Economy", product: "Combo Emulsion", cash20L: 50, cash10L: 25 },
  { category: "Acrylic", product: "Acrylic Interior Primer", cash20L: 100, cash10L: 50 },
  { category: "Acrylic", product: "Acrylic Exterior Primer", cash20L: 100, cash10L: 50 },
  { category: "Acrylic", product: "Classic Interior/Exterior Emulsion", cash20L: 100, cash10L: 50 },
  { category: "Acrylic", product: "Shine Interior/Exterior Emulsion", cash20L: 100, cash10L: 50 },
  { category: "Premium", product: "Lavish Interior Emulsion", cash20L: 200, cash10L: 100 },
  { category: "Premium", product: "Waterbase Lustre", cash20L: 200, cash10L: 100 },
  { category: "Premium", product: "Mica Dust Exterior Emulsion", cash20L: 200, cash10L: 100 },
  { category: "Premium", product: "Damp Guard", cash20L: 200, cash10L: 100 },
  { category: "Luxury", product: "Luxury Emulsion", cash20L: 250, cash10L: 100 },
  { category: "Luxury", product: "Ultimate Exterior Emulsion", cash20L: 250, cash10L: 100 },
  { category: "Luxury", product: "Damp Guard Max", cash20L: 250, cash10L: 100 },
  { category: "Application", product: "Economy & Acrylic Buckets", cash20L: 500, cash10L: "-" },
  { category: "Application", product: "Premium & Luxury Buckets", cash20L: 1000, cash10L: "-" },
];

const VOICE_OF_PAINTER_MILESTONES = [
  { feedbackCount: 5, reward: "500 Point", benefit: "500 Painter Spark Club Loyalty Points" },
  { feedbackCount: 25, reward: "Shirt", benefit: "Branded Guard + T-Shirt" },
  { feedbackCount: 50, reward: "Certificate", benefit: "Attractive Gift / Certificate" },
  { feedbackCount: 100, reward: "Trophy", benefit: "Trophy + Invitation to Annual Event" },
  { feedbackCount: 250, reward: "Lucky Gift", benefit: "Lucky Gift + Mumbai Night Stay" },
];

module.exports = {
  seedSparkClubDefaults,
  DIRECT_CASH_REWARD_CHART,
  VOICE_OF_PAINTER_MILESTONES,
  PAINTER_TIERS,
  LEGACY_PAINTER_TIERS,
  PRODUCT_POINT_RULES,
};
