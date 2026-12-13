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

const validateAccountDetails = (body, requireAccountNumber) => {
  const accountNumber = String(body.accountNumber || "").replace(/\s/g, "");
  const details = {
    accountHolderName: String(body.accountHolderName || "").trim(),
    bankName: String(body.bankName || "").trim(),
    branchName: String(body.branchName || "").trim(),
    ifscCode: String(body.ifscCode || "").trim().toUpperCase(),
    upiId: String(body.upiId || "").trim(),
    merchantQrPosId: String(body.merchantQrPosId || "").trim(),
    accountType: body.accountType || "CURRENT",
  };
  if (!details.accountHolderName || !details.bankName || !details.branchName ||
      !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(details.ifscCode) ||
      ((requireAccountNumber || accountNumber) && !/^\d{9,18}$/.test(accountNumber)) ||
      !["CURRENT", "SAVINGS", "CASH_CREDIT", "OTHER"].includes(details.accountType)) {
    throw new Error("Enter a valid account holder, bank, branch, IFSC, account type and 9–18 digit account number");
  }
  return { details, accountNumber };
};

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
    let validated;
    try {
      validated = validateAccountDetails(req.body, true);
    } catch (error) {
      return res.status(400).json({ success: false, message: error.message });
    }
    const { details, accountNumber } = validated;

    const encryptedAccount = encryptAccountNumber(accountNumber);
    const duplicate = await CompanyBankAccount.findOne({
      accountNumberHash: encryptedAccount.hash,
    }).select("+accountNumberHash");
    if (duplicate) {
      return res.status(409).json({ success: false, message: "This company bank account already exists" });
    }

    const account = await CompanyBankAccount.create({
      ...details,
      accountNumberEncrypted: encryptedAccount.encrypted,
      encryptionIv: encryptedAccount.iv,
      encryptionAuthTag: encryptedAccount.authTag,
      accountNumberHash: encryptedAccount.hash,
      accountNumberLast4: accountNumber.slice(-4),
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

exports.updateCompanyBankAccount = async (req, res) => {
  try {
    let validated;
    try {
      validated = validateAccountDetails(req.body, false);
    } catch (error) {
      return res.status(400).json({ success: false, message: error.message });
    }
    const { details, accountNumber } = validated;
    const account = await CompanyBankAccount.findById(req.params.id).select("+accountNumberHash");
    if (!account) return res.status(404).json({ success: false, message: "Bank account not found" });
    let encryptedAccount;
    if (accountNumber) {
      encryptedAccount = encryptAccountNumber(accountNumber);
      if (encryptedAccount.hash !== account.accountNumberHash) {
        const duplicate = await CompanyBankAccount.findOne({
          accountNumberHash: encryptedAccount.hash,
          _id: { $ne: account._id },
        }).select("+accountNumberHash");
        if (duplicate) return res.status(409).json({ success: false, message: "This company bank account already exists" });
      } else {
        encryptedAccount = null;
      }
    }
    const changed = Boolean(encryptedAccount) ||
      Object.entries(details).some(([field, value]) => account[field] !== value);
    if (changed) {
      Object.assign(account, details);
      if (encryptedAccount) {
        account.accountNumberEncrypted = encryptedAccount.encrypted;
        account.encryptionIv = encryptedAccount.iv;
        account.encryptionAuthTag = encryptedAccount.authTag;
        account.accountNumberHash = encryptedAccount.hash;
        account.accountNumberLast4 = accountNumber.slice(-4);
      }
      account.approved = false;
      account.approvedBy = null;
      account.approvedAt = null;
      await account.save();
    }
    return res.status(200).json({
      success: true,
      message: changed ? "Bank account updated and requires approval" : "Bank account unchanged",
      account: publicAccount(account),
    });
  } catch (error) {
    console.error("Update company bank account error:", error.message);
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "This company bank account already exists" });
    }
    const status = error.message.includes("BANK_MASTER_ENCRYPTION_KEY") ? 503 : 500;
    return res.status(status).json({
      success: false,
      message: status === 503 ? error.message : "Failed to update bank account",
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
