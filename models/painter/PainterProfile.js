const mongoose = require("mongoose");

const registrationSourceSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: [
        "UNKNOWN",
        "COMPANY_ADMIN",
        "STORE",
        "DEALER",
        "FRANCHISE",
        "SALES_EXECUTIVE",
        "CAPTAIN",
      ],
      default: "UNKNOWN",
    },
    referenceId: { type: String, trim: true, default: "" },
    captainId: { type: String, trim: true, default: "" },
    channelCode: { type: String, trim: true, default: "" },
    name: { type: String, trim: true, default: "" },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    assignedAt: { type: Date, default: null },
  },
  { _id: false }
);

const painterProfileSchema = new mongoose.Schema(
  {
    painterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    mobile: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      trim: true,
      lowercase: true,
    },

    profileImage: {
      type: String,
      default: "",
    },

    city: {
      type: String,
      trim: true,
      default: "",
    },

    serviceableArea: {
      type: String,
      trim: true,
      default: "",
    },

    kycStatus: {
      type: String,
      enum: ["Pending", "Verified", "Rejected"],
      default: "Pending",
    },

    registrationSource: {
      type: registrationSourceSchema,
      default: () => ({}),
    },

    joinedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model(
  "PainterProfile",
  painterProfileSchema
);