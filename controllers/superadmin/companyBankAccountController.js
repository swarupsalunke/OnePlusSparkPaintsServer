const CompanyBankAccount = require("../../models/superadmin/CompanyBankAccount");
const Store = require("../../models/superadmin/Store");
const {
  decryptAccountNumber,
  encryptAccountNumber,
} = require("../../utils/secureBankDetails");

const publicAccount = (account) => ({
  _id: account._id,
  accountHolderName: account.accountHolderName,
  bankName: account.bankName,
  branchName: account.branchName,
  accountNumberLast4: account.accountNumberLast4,
  ifscCode: account.ifscCode,
  upiId: account.upiId,
  merchantQrPosId: account.merchantQrPosId,
  accountType: account.accountType,
  approved: account.approved,
  isActive: account.isActive,
  approvedAt: account.approvedAt,
  createdAt: account.createdAt,
});

exports.getCompanyBankAccounts = async (_req, res) => {
  try {
    const accounts = await CompanyBankAccount.find().sort({ createdAt: -1 });
    return res.status(200).json({ success: true, accounts: accounts.map(publicAccount) });
  } catch (error) {
    console.error("Get company bank accounts error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch bank accounts" });
  }
};

exports.getApprovedCompanyBankAccounts = async (_req, res) => {
  try {
    const accounts = await CompanyBankAccount.find({ approved: true, isActive: true })
      .sort({ accountHolderName: 1 });
    return res.status(200).json({ success: true, accounts: accounts.map(publicAccount) });
  } catch (error) {
    console.error("Get approved bank accounts error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch approved bank accounts" });
  }
};

exports.createCompanyBankAccount = async (req, res) => {
  try {
    const accountNumber = String(req.body.accountNumber || "").replace(/\s/g, "");
    if (
      !req.body.accountHolderName ||
      !req.body.bankName ||
      !req.body.branchName ||
      !/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(String(req.body.ifscCode || "").trim()) ||
      !/^\d{9,18}$/.test(accountNumber)
    ) {
      return res.status(400).json({
        success: false,
        message: "Account holder, bank, branch, IFSC and a valid account number are required",
      });
    }

    const encryptedAccount = encryptAccountNumber(accountNumber);
    const duplicate = await CompanyBankAccount.findOne({
      accountNumberHash: encryptedAccount.hash,
    }).select("+accountNumberHash");
    if (duplicate) {
      return res.status(409).json({ success: false, message: "This company bank account already exists" });
    }

    const account = await CompanyBankAccount.create({
      accountHolderName: req.body.accountHolderName,
      bankName: req.body.bankName,
      branchName: req.body.branchName,
      accountNumberEncrypted: encryptedAccount.encrypted,
      encryptionIv: encryptedAccount.iv,
      encryptionAuthTag: encryptedAccount.authTag,
      accountNumberHash: encryptedAccount.hash,
      accountNumberLast4: accountNumber.slice(-4),
      ifscCode: req.body.ifscCode,
      upiId: req.body.upiId || "",
      merchantQrPosId: req.body.merchantQrPosId || "",
      accountType: req.body.accountType || "CURRENT",
      approved: false,
      createdBy: req.user.userId,
    });
    return res.status(201).json({
      success: true,
      message: "Bank account saved securely and is pending approval",
      account: publicAccount(account),
    });
  } catch (error) {
    console.error("Create company bank account error:", error.message);
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "This company bank account already exists" });
    }
    const status = error.message.includes("BANK_MASTER_ENCRYPTION_KEY") ? 503 : 500;
    return res.status(status).json({
      success: false,
      message: status === 503 ? error.message : "Failed to save bank account",
    });
  }
};

exports.approveCompanyBankAccount = async (req, res) => {
  try {
    const account = await CompanyBankAccount.findByIdAndUpdate(
      req.params.id,
      {
        approved: true,
        approvedBy: req.user.userId,
        approvedAt: new Date(),
      },
      { new: true, runValidators: true }
    );
    if (!account) return res.status(404).json({ success: false, message: "Bank account not found" });
    return res.status(200).json({
      success: true,
      message: "Bank account approved",
      account: publicAccount(account),
    });
  } catch (error) {
    console.error("Approve company bank account error:", error);
    return res.status(500).json({ success: false, message: "Failed to approve bank account" });
  }
};

exports.updateCompanyBankAccountStatus = async (req, res) => {
  try {
    if (typeof req.body.isActive !== "boolean") {
      return res.status(400).json({ success: false, message: "isActive must be true or false" });
    }
    if (!req.body.isActive) {
      const assigned = await Store.exists({ "bankAccounts.bankMasterAccount": req.params.id });
      if (assigned) {
        return res.status(409).json({
          success: false,
          message: "Remove this bank account from assigned stores before deactivating it",
        });
      }
    }
    const account = await CompanyBankAccount.findByIdAndUpdate(
      req.params.id,
      { isActive: req.body.isActive },
      { new: true, runValidators: true }
    );
    if (!account) return res.status(404).json({ success: false, message: "Bank account not found" });
    return res.status(200).json({ success: true, account: publicAccount(account) });
  } catch (error) {
    console.error("Update bank account status error:", error);
    return res.status(500).json({ success: false, message: "Failed to update bank account status" });
  }
};

exports.getFullCompanyBankAccount = async (req, res) => {
  try {
    const account = await CompanyBankAccount.findById(req.params.id)
      .select("+accountNumberEncrypted +encryptionIv +encryptionAuthTag");
    if (!account) return res.status(404).json({ success: false, message: "Bank account not found" });
    const accountNumber = decryptAccountNumber({
      encrypted: account.accountNumberEncrypted,
      iv: account.encryptionIv,
      authTag: account.encryptionAuthTag,
    });
    res.set("Cache-Control", "no-store");
    return res.status(200).json({
      success: true,
      account: { ...publicAccount(account), accountNumber },
    });
  } catch (error) {
    console.error("Read full company bank account error:", error.message);
    const status = error.message.includes("BANK_MASTER_ENCRYPTION_KEY") ? 503 : 500;
    return res.status(status).json({ success: false, message: status === 503 ? error.message : "Failed to read bank account" });
  }
};
