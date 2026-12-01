const mongoose = require("mongoose");

const userActivitySchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    role: {
      type: String,
      enum: [
        "SUPER_ADMIN",
        "DIRECTOR",
        "PAINTER",
        "DEALER",
        "SALES_EXECUTIVE",
        "ACCOUNTANT",
        "STORE_CASHIER",
        "STORE_MANAGER",
        "PRODUCTION_MANAGER",
        "SALES_MANAGER",
        "ACCOUNT_MANAGER",
        "MARKETING_MANAGER",
        "HR_ADMIN_EXECUTIVE",
        "MANAGER",
      ],
      required: true,
    },

    activityType: {
      type: String,
      required: true,
      trim: true,
    },

    referenceId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },

    occurredAt: {
      type: Date,
      default: Date.now,
      index: true,
    },

    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

userActivitySchema.index({ user: 1, occurredAt: -1 });

module.exports = mongoose.model("UserActivity", userActivitySchema);