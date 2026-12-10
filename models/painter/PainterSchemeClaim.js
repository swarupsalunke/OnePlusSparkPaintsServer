const mongoose = require("mongoose");

const claimHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      required: true,
    },
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    note: {
      type: String,
      default: "",
      trim: true,
      maxlength: 1000,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const painterSchemeClaimSchema = new mongoose.Schema(
  {
    scheme: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Scheme",
      required: true,
    },
    painter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    claimSequence: {
      type: Number,
      required: true,
      min: 1,
    },
    scanTarget: {
      type: Number,
      required: true,
      min: 1,
    },
    eligibilityRequirement: {
      type: String,
      enum: ["ACTIVE_PAINTER", "KYC_APPROVED"],
      required: true,
    },
    validScanCodes: {
      type: [String],
      required: true,
      validate: {
        validator(codes) {
          return codes.length === this.scanTarget;
        },
        message: "Claim must retain exactly the target number of valid scans",
      },
    },
    rewardType: {
      type: String,
      enum: ["POINTS", "CASH", "DISCOUNT"],
      required: true,
    },
    rewardAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    rewardTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RewardTransaction",
      default: null,
    },
    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      default: "PENDING",
    },
    history: {
      type: [claimHistorySchema],
      default: [],
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

painterSchemeClaimSchema.index(
  { scheme: 1, painter: 1, claimSequence: 1 },
  { unique: true }
);

module.exports = mongoose.model(
  "PainterSchemeClaim",
  painterSchemeClaimSchema
);
