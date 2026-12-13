const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {
  decryptAccountNumber,
  encryptAccountNumber,
} = require("../utils/secureBankDetails");
const {
  buildStockSummaryRequest,
  parseClosingStockValue,
} = require("../services/storeTallySyncService");
const Store = require("../models/superadmin/Store");
const { getStoreIntegrations } = require("../controllers/superadmin/storeController");

const withEncryptionKey = (t) => {
  const previousKey = process.env.BANK_MASTER_ENCRYPTION_KEY;
  process.env.BANK_MASTER_ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64");
  t.after(() => {
    if (previousKey === undefined) {
      delete process.env.BANK_MASTER_ENCRYPTION_KEY;
    } else {
      process.env.BANK_MASTER_ENCRYPTION_KEY = previousKey;
    }
  });
};

test("encrypts bank account numbers and only decrypts with a valid authentication tag", (t) => {
  withEncryptionKey(t);
  const accountNumber = "1234567890123456";
  const encrypted = encryptAccountNumber(accountNumber);

  assert.notEqual(encrypted.encrypted, accountNumber);
  assert.equal(decryptAccountNumber(encrypted), accountNumber);
  assert.throws(() => decryptAccountNumber({ ...encrypted, authTag: Buffer.alloc(16).toString("base64") }));
});

test("builds an escaped Tally request and parses only a stock summary total", () => {
  const request = buildStockSummaryRequest({
    tallyIntegration: {
      companyName: "Example & Sons",
      godownLocation: "Shop <1>",
    },
  }, new Date("2026-12-12T00:00:00.000Z"));

  assert.match(request, /Example &amp; Sons/);
  assert.match(request, /Shop &lt;1&gt;/);
  assert.match(request, /12-Dec-2026/);
  assert.equal(parseClosingStockValue("<ENVELOPE><STATUS>1</STATUS><DSPCLTOTVALUE>-850000.00</DSPCLTOTVALUE></ENVELOPE>"), -850000);
  assert.equal(parseClosingStockValue("<ENVELOPE><STATUS>1</STATUS><DSPCLTOTALVALUE>(1,234.50)</DSPCLTOTALVALUE></ENVELOPE>"), -1234.5);
  assert.throws(() => parseClosingStockValue("<ENVELOPE><STATUS>1</STATUS><OTHER>850000</OTHER></ENVELOPE>"));
});

test("store integrations expose only approved active bank assignments", async (t) => {
  const query = {
    populate() { return this; },
    async sort() {
      return [{
        toObject: () => ({
          bankAccounts: [
            { bankMasterAccount: { approved: true, isActive: true } },
            { bankMasterAccount: { approved: false, isActive: true } },
            { bankMasterAccount: { approved: true, isActive: false } },
            { bankMasterAccount: null },
          ],
        }),
      }];
    },
  };
  t.mock.method(Store, "find", () => query);
  const res = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await getStoreIntegrations({}, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.stores[0].bankAccounts.length, 1);
  assert.equal(res.body.stores[0].bankAccounts[0].bankMasterAccount.approved, true);
});
