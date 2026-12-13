const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const CompanyBankAccount = require("../models/superadmin/CompanyBankAccount");
const { updateCompanyBankAccount } = require("../controllers/superadmin/companyBankAccountController");
const { decryptAccountNumber, encryptAccountNumber } = require("../utils/secureBankDetails");

const response = () => ({
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const details = {
  accountHolderName: "Company",
  bankName: "Bank",
  branchName: "Branch",
  ifscCode: "ABCD0123456",
  upiId: "company@bank",
  merchantQrPosId: "POS",
  accountType: "CURRENT",
};

test("editing a bank account preserves a blank account number and requires reapproval", async (t) => {
  const previousKey = process.env.BANK_MASTER_ENCRYPTION_KEY;
  process.env.BANK_MASTER_ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64");
  t.after(() => {
    if (previousKey === undefined) delete process.env.BANK_MASTER_ENCRYPTION_KEY;
    else process.env.BANK_MASTER_ENCRYPTION_KEY = previousKey;
  });
  const original = encryptAccountNumber("123456789012");
  const account = {
    ...details,
    _id: "account",
    accountNumberHash: original.hash,
    accountNumberLast4: "9012",
    approved: true,
    approvedBy: "approver",
    approvedAt: new Date(),
    async save() { this.saved = true; },
  };
  t.mock.method(CompanyBankAccount, "findById", () => ({ select: async () => account }));
  t.mock.method(CompanyBankAccount, "findOne", () => ({ select: async () => null }));
  const res = response();
  await updateCompanyBankAccount({
    params: { id: "account" },
    body: { ...details, branchName: "New branch", accountNumber: "" },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(account.branchName, "New branch");
  assert.equal(account.accountNumberHash, original.hash);
  assert.equal(account.accountNumberLast4, "9012");
  assert.equal(account.approved, false);
  assert.equal(account.approvedBy, null);
  assert.equal(account.saved, true);

  account.approved = true;
  await updateCompanyBankAccount({
    params: { id: "account" },
    body: { ...details, branchName: "New branch", accountNumber: "987654321098" },
  }, response());
  assert.equal(account.accountNumberLast4, "1098");
  assert.equal(account.approved, false);
  assert.equal(decryptAccountNumber({
    encrypted: account.accountNumberEncrypted,
    iv: account.encryptionIv,
    authTag: account.encryptionAuthTag,
  }), "987654321098");
});

test("invalid bank edits are rejected before loading an account", async (t) => {
  const find = t.mock.method(CompanyBankAccount, "findById", () => {
    throw new Error("Should not query invalid input");
  });
  const res = response();
  await updateCompanyBankAccount({ params: { id: "account" }, body: { ...details, ifscCode: "invalid" } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(find.mock.callCount(), 0);
});

test("saving unchanged bank details preserves approval", async (t) => {
  const account = { ...details, _id: "account", approved: true };
  const find = t.mock.method(CompanyBankAccount, "findById", () => ({ select: async () => account }));
  const res = response();
  await updateCompanyBankAccount({ params: { id: "account" }, body: { ...details, accountNumber: "" } }, res);
  assert.equal(find.mock.callCount(), 1);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.account.approved, true);
});
