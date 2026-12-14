const test = require("node:test");
const assert = require("node:assert/strict");
const {
  publicStore,
  sanitizeStoreBankDetails,
} = require("../controllers/superadmin/storeController");

const withEncryptionKey = (callback) => {
  const previousKey = process.env.BANK_MASTER_ENCRYPTION_KEY;
  process.env.BANK_MASTER_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  try {
    callback();
  } finally {
    if (previousKey === undefined) delete process.env.BANK_MASTER_ENCRYPTION_KEY;
    else process.env.BANK_MASTER_ENCRYPTION_KEY = previousKey;
  }
};

test("store bank details use the store name and encrypt account numbers", () => {
  withEncryptionKey(() => {
    const [details] = sanitizeStoreBankDetails([{
      accountHolderName: "Store Holder",
      branchName: "Client supplied value",
      accountNumber: "123456789012",
      ifscCode: "abcd0123456",
      accountType: "CURRENT",
    }], "Pune Main Store");

    assert.equal(details.branchName, "Pune Main Store");
    assert.equal(details.accountNumberLast4, "9012");
    assert.notEqual(details.accountNumberEncrypted, "123456789012");
    assert.ok(details.encryptionIv);
    assert.ok(details.encryptionAuthTag);
  });
});

test("editing store bank details preserves an encrypted account number when left blank", () => {
  withEncryptionKey(() => {
    const current = {
      _id: "store-bank-row",
      accountNumberEncrypted: "encrypted",
      encryptionIv: "iv",
      encryptionAuthTag: "tag",
      accountNumberLast4: "9012",
    };
    const [updated] = sanitizeStoreBankDetails([{
      _id: "store-bank-row",
      accountHolderName: "Updated Holder",
      accountNumber: "",
      ifscCode: "ABCD0123456",
      accountType: "SAVINGS",
    }], "Renamed Store", [current]);

    assert.equal(updated.branchName, "Renamed Store");
    assert.equal(updated.accountNumberEncrypted, current.accountNumberEncrypted);
    assert.equal(updated.accountNumberLast4, "9012");
    assert.equal(updated.accountType, "SAVINGS");
  });
});

test("store responses expose masked bank details but never encryption fields", () => {
  const response = publicStore({
    toObject: () => ({
      storeName: "Pune Main Store",
      bankDetails: [{
        accountHolderName: "Store Holder",
        branchName: "Pune Main Store",
        accountNumberEncrypted: "ciphertext",
        encryptionIv: "iv",
        encryptionAuthTag: "tag",
        accountNumberLast4: "9012",
      }],
    }),
  });

  assert.equal(response.bankDetails[0].accountNumberLast4, "9012");
  assert.equal("accountNumberEncrypted" in response.bankDetails[0], false);
  assert.equal("encryptionIv" in response.bankDetails[0], false);
  assert.equal("encryptionAuthTag" in response.bankDetails[0], false);
});
