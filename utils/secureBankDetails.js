const crypto = require("crypto");

const getEncryptionKey = () => {
  const configuredKey = process.env.BANK_MASTER_ENCRYPTION_KEY;
  if (!configuredKey) {
    throw new Error("BANK_MASTER_ENCRYPTION_KEY must be configured before saving bank accounts");
  }
  const key = Buffer.from(configuredKey, "base64");
  if (key.length !== 32 || key.toString("base64") !== configuredKey) {
    throw new Error("BANK_MASTER_ENCRYPTION_KEY must be a base64-encoded 32-byte key");
  }
  return key;
};

const encryptAccountNumber = (accountNumber) => {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(accountNumber, "utf8"),
    cipher.final(),
  ]);
  return {
    encrypted: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    hash: crypto.createHmac("sha256", key).update(accountNumber).digest("hex"),
  };
};

const decryptAccountNumber = ({ encrypted, iv, authTag }) => {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    Buffer.from(iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(authTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, "base64")),
    decipher.final(),
  ]).toString("utf8");
};

module.exports = { encryptAccountNumber, decryptAccountNumber };
