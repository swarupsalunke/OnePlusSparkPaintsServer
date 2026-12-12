const mongoose = require("mongoose");

const companyBankAccountSchema = new mongoose.Schema(
  {
    accountHolderName: { type: String, required: true, trim: true },
    bankName: { type: String, required: true, trim: true },
    branchName: { type: String, required: true, trim: true },
    accountNumberEncrypted: { type: String, required: true, select: false },
    encryptionIv: { type: String, required: true, select: false },
    encryptionAuthTag: { type: String, required: true, select: false },
    accountNumberHash: { type: String, required: true, unique: true, select: false },
    accountNumberLast4: { type: String, required: true, match: /^\d{4}$/ },
    ifscCode: { type: String, required: true, trim: true, uppercase: true },
    upiId: { type: String, trim: true, default: "" },
    merchantQrPosId: { type: String, trim: true, default: "" },
    accountType: {
      type: String,
      enum: ["CURRENT", "SAVINGS", "CASH_CREDIT", "OTHER"],
      default: "CURRENT",
    },
    approved: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("CompanyBankAccount", companyBankAccountSchema);
