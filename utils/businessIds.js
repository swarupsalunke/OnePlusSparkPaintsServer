const crypto = require("crypto");
const BusinessIdCounter = require("../models/superadmin/BusinessIdCounter");
const BusinessIdReservation = require("../models/superadmin/BusinessIdReservation");

const reserveBusinessId = async ({ namespace, prefix, model, field }) => {
  const existing = await model.find({ [field]: new RegExp(`^${prefix}\\d+$`) })
    .select(field)
    .lean();
  const maximum = existing.reduce((max, record) => {
    const number = Number(record[field].slice(prefix.length));
    if (!Number.isSafeInteger(number) || number >= Number.MAX_SAFE_INTEGER) {
      throw new Error(`Cannot generate ${namespace} ID: sequence exhausted`);
    }
    return Math.max(max, number);
  }, 0);

  try {
    await BusinessIdCounter.updateOne(
      { _id: namespace },
      { $max: { sequence: maximum } },
      { upsert: true }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    await BusinessIdCounter.updateOne({ _id: namespace }, { $max: { sequence: maximum } });
  }
  const counter = await BusinessIdCounter.findOneAndUpdate(
    { _id: namespace, sequence: { $lt: Number.MAX_SAFE_INTEGER } },
    { $inc: { sequence: 1 } },
    { returnDocument: "after" }
  );
  if (!counter) throw new Error(`Cannot generate ${namespace} ID: sequence exhausted`);

  const value = `${prefix}${String(counter.sequence).padStart(3, "0")}`;
  const token = crypto.randomBytes(32).toString("hex");
  await BusinessIdReservation.create({ _id: token, namespace, value });
  return { token, value };
};

const claimBusinessId = (namespace, token) =>
  BusinessIdReservation.findOneAndUpdate(
    { _id: token, namespace, claimed: false },
    { $set: { claimed: true } },
    { returnDocument: "after" }
  );

const releaseBusinessId = (namespace, token) =>
  BusinessIdReservation.updateOne({ _id: token, namespace }, { $set: { claimed: false } });

module.exports = { reserveBusinessId, claimBusinessId, releaseBusinessId };
