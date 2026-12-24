const LoyaltyTierRewardConfig = require("../../models/superadmin/LoyaltyTierRewardConfig");
const {
  DIRECT_CASH_REWARD_CHART,
  VOICE_OF_PAINTER_MILESTONES,
} = require("../../utils/sparkClubDefaults");

const CONFIG_KEY = "spark-club-reward-sections";
const SECTION_FIELDS = {
  "direct-cash": "directCashRewardChart",
  "voice-of-painter": "voiceOfPainterMilestones",
};

const getRewardConfiguration = async () => {
  let config = await LoyaltyTierRewardConfig.findOne({ key: CONFIG_KEY });

  if (!config) {
    try {
      config = await LoyaltyTierRewardConfig.create({
        key: CONFIG_KEY,
        defaultsSeeded: true,
        directCashRewardChart: DIRECT_CASH_REWARD_CHART,
        voiceOfPainterMilestones: VOICE_OF_PAINTER_MILESTONES,
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      config = await LoyaltyTierRewardConfig.findOne({ key: CONFIG_KEY });
      if (!config) throw error;
    }
  }

  if (!config.defaultsSeeded) {
    if (config.directCashRewardChart.length === 0) {
      config.directCashRewardChart = DIRECT_CASH_REWARD_CHART;
    }
    if (config.voiceOfPainterMilestones.length === 0) {
      config.voiceOfPainterMilestones = VOICE_OF_PAINTER_MILESTONES;
    }
    config.defaultsSeeded = true;
    await config.save();
  }

  return config;
};

const normalizeReward = (section, body) => {
  if (section === "direct-cash") {
    const category = String(body.category || "").trim();
    const product = String(body.product || "").trim();
    const cash20LInput = String(body.cash20L ?? "").trim();
    const cash20L = Number(cash20LInput);
    const cash10LInput = String(body.cash10L ?? "").trim();
    const cash10L = cash10LInput === "-" ? "-" : Number(cash10LInput);

    if (
      !category ||
      !product ||
      cash20LInput === "" ||
      cash10LInput === "" ||
      !Number.isFinite(cash20L) ||
      cash20L < 0 ||
      (cash10L !== "-" && (!Number.isFinite(cash10L) || cash10L < 0))
    ) {
      const error = new Error(
        "Category, product, and valid non-negative cash amounts are required"
      );
      error.statusCode = 400;
      throw error;
    }

    return { category, product, cash20L, cash10L };
  }

  const feedbackCount = Number(body.feedbackCount);
  const reward = String(body.reward || "").trim();
  const benefit = String(body.benefit || "").trim();
  if (
    !Number.isInteger(feedbackCount) ||
    feedbackCount < 1 ||
    !reward ||
    !benefit
  ) {
    const error = new Error(
      "A positive whole feedback count, reward, and benefit are required"
    );
    error.statusCode = 400;
    throw error;
  }
  return { feedbackCount, reward, benefit };
};

const validateUniqueReward = (config, section, reward, excludedId = null) => {
  const entries = config[SECTION_FIELDS[section]];
  const duplicate = entries.find((entry) => {
    if (excludedId && String(entry._id) === String(excludedId)) return false;
    if (section === "direct-cash") {
      return (
        entry.category.toLowerCase() === reward.category.toLowerCase() &&
        entry.product.toLowerCase() === reward.product.toLowerCase()
      );
    }
    return Number(entry.feedbackCount) === reward.feedbackCount;
  });
  if (duplicate) {
    const error = new Error(
      section === "direct-cash"
        ? "A cash reward already exists for this category and product"
        : "A Voice of Painter milestone already exists for this feedback count"
    );
    error.statusCode = 409;
    throw error;
  }
};

const getLoyaltyTierRewards = async (_req, res) => {
  try {
    const config = await getRewardConfiguration();
    return res.status(200).json({
      success: true,
      directCashRewardChart: config.directCashRewardChart,
      voiceOfPainterMilestones: config.voiceOfPainterMilestones,
    });
  } catch (error) {
    console.error("Fetch loyalty tier reward sections error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch loyalty tier reward sections",
    });
  }
};

const createLoyaltyTierReward = async (req, res) => {
  try {
    const { section } = req.params;
    if (!SECTION_FIELDS[section]) {
      return res.status(404).json({ success: false, message: "Reward section not found" });
    }

    const config = await getRewardConfiguration();
    const reward = normalizeReward(section, req.body || {});
    validateUniqueReward(config, section, reward);
    const entries = config[SECTION_FIELDS[section]];
    entries.push(reward);
    await config.save();

    return res.status(201).json({
      success: true,
      message: "Reward created successfully",
      reward: entries[entries.length - 1],
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    console.error("Create loyalty tier reward error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to create reward",
    });
  }
};

const updateLoyaltyTierReward = async (req, res) => {
  try {
    const { section, id } = req.params;
    if (!SECTION_FIELDS[section]) {
      return res.status(404).json({ success: false, message: "Reward section not found" });
    }

    const config = await getRewardConfiguration();
    const entries = config[SECTION_FIELDS[section]];
    const existingReward = entries.id(id);
    if (!existingReward) {
      return res.status(404).json({ success: false, message: "Reward not found" });
    }

    const reward = normalizeReward(section, req.body || {});
    validateUniqueReward(config, section, reward, id);
    Object.assign(existingReward, reward);
    await config.save();

    return res.status(200).json({
      success: true,
      message: "Reward updated successfully",
      reward: existingReward,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    console.error("Update loyalty tier reward error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update reward",
    });
  }
};

const deleteLoyaltyTierReward = async (req, res) => {
  try {
    const { section, id } = req.params;
    if (!SECTION_FIELDS[section]) {
      return res.status(404).json({ success: false, message: "Reward section not found" });
    }

    const config = await getRewardConfiguration();
    const reward = config[SECTION_FIELDS[section]].id(id);
    if (!reward) {
      return res.status(404).json({ success: false, message: "Reward not found" });
    }

    reward.deleteOne();
    await config.save();
    return res.status(200).json({
      success: true,
      message: "Reward deleted successfully",
    });
  } catch (error) {
    console.error("Delete loyalty tier reward error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete reward",
    });
  }
};

module.exports = {
  getLoyaltyTierRewards,
  createLoyaltyTierReward,
  updateLoyaltyTierReward,
  deleteLoyaltyTierReward,
};
