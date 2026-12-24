const test = require("node:test");
const assert = require("node:assert/strict");
const LoyaltyTierRewardConfig = require("../models/superadmin/LoyaltyTierRewardConfig");
const {
  getLoyaltyTierRewards,
  createLoyaltyTierReward,
  updateLoyaltyTierReward,
  deleteLoyaltyTierReward,
} = require("../controllers/superadmin/loyaltyTierRewardController");
const {
  DIRECT_CASH_REWARD_CHART,
  VOICE_OF_PAINTER_MILESTONES,
} = require("../utils/sparkClubDefaults");

const response = () => ({
  statusCode: 200,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("direct cash and Voice of Painter reward entries support create, update, and delete", async (t) => {
  const config = new LoyaltyTierRewardConfig({
    key: "spark-club-reward-sections",
    defaultsSeeded: true,
    directCashRewardChart: [],
    voiceOfPainterMilestones: [],
  });
  config.save = async () => config;
  t.mock.method(LoyaltyTierRewardConfig, "findOne", async () => config);

  const directCashResponse = response();
  await createLoyaltyTierReward({
    params: { section: "direct-cash" },
    body: {
      category: "Premium",
      product: "Test Paint",
      cash20L: 150,
      cash10L: "-",
    },
  }, directCashResponse);
  assert.equal(directCashResponse.statusCode, 201);
  assert.equal(directCashResponse.body.reward.cash20L, 150);
  assert.equal(directCashResponse.body.reward.cash10L, "-");

  const directCashId = String(directCashResponse.body.reward._id);
  const updateResponse = response();
  await updateLoyaltyTierReward({
    params: { section: "direct-cash", id: directCashId },
    body: {
      category: "Luxury",
      product: "Test Paint Plus",
      cash20L: 200,
      cash10L: 100,
    },
  }, updateResponse);
  assert.equal(updateResponse.statusCode, 200);
  assert.equal(updateResponse.body.reward.category, "Luxury");
  assert.equal(updateResponse.body.reward.cash10L, 100);

  const voiceResponse = response();
  await createLoyaltyTierReward({
    params: { section: "voice-of-painter" },
    body: {
      feedbackCount: 10,
      reward: "Gift",
      benefit: "Painter reward",
    },
  }, voiceResponse);
  assert.equal(voiceResponse.statusCode, 201);
  assert.equal(voiceResponse.body.reward.feedbackCount, 10);

  const duplicateVoiceResponse = response();
  await createLoyaltyTierReward({
    params: { section: "voice-of-painter" },
    body: {
      feedbackCount: 10,
      reward: "Another Gift",
      benefit: "Another benefit",
    },
  }, duplicateVoiceResponse);
  assert.equal(duplicateVoiceResponse.statusCode, 409);

  const deleteResponse = response();
  await deleteLoyaltyTierReward({
    params: { section: "direct-cash", id: directCashId },
  }, deleteResponse);
  assert.equal(deleteResponse.statusCode, 200);
  assert.equal(config.directCashRewardChart.length, 0);
});

test("legacy empty reward config is restored with the original chart entries once", async (t) => {
  const config = new LoyaltyTierRewardConfig({
    key: "spark-club-reward-sections",
    directCashRewardChart: [],
    voiceOfPainterMilestones: [],
  });
  config.save = async () => config;
  t.mock.method(LoyaltyTierRewardConfig, "findOne", async () => config);

  const res = response();
  await getLoyaltyTierRewards({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.directCashRewardChart.length, DIRECT_CASH_REWARD_CHART.length);
  assert.equal(res.body.voiceOfPainterMilestones.length, VOICE_OF_PAINTER_MILESTONES.length);
  assert.equal(config.defaultsSeeded, true);
});
