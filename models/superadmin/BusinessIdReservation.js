const mongoose = require("mongoose");

const businessIdReservationSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    namespace: { type: String, required: true },
    value: { type: String, required: true },
    claimed: { type: Boolean, default: false },
  },
  { timestamps: true }
);

businessIdReservationSchema.index({ namespace: 1, value: 1 }, { unique: true });

module.exports = mongoose.model("BusinessIdReservation", businessIdReservationSchema);
