const mongoose = require("mongoose");

const directCashRewardSchema = new mongoose.Schema(
  {
    category: { type: String, required: true, trim: true },
    product: { type: String, required: true, trim: true },
    cash20L: { type: Number, required: true, min: 0 },
    cash10L: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
      validate: {
        validator: (value) =>
          value === "-" ||
          (Number.isFinite(Number(value)) && Number(value) >= 0),
        message: "10 Ltr. cash must be a non-negative amount or -",
      },
    },
  },
  { timestamps: true }
);

const voiceMilestoneSchema = new mongoose.Schema(
  {
    feedbackCount: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Feedback count must be a whole number",
      },
    },
    reward: { type: String, required: true, trim: true },
    benefit: { type: String, required: true, trim: true },
  },
  { timestamps: true }
);

const loyaltyTierRewardConfigSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    defaultsSeeded: { type: Boolean, default: false },
    directCashRewardChart: {
      type: [directCashRewardSchema],
      default: [],
    },
    voiceOfPainterMilestones: {
      type: [voiceMilestoneSchema],
      default: [],
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model(
  "LoyaltyTierRewardConfig",
  loyaltyTierRewardConfigSchema
);
