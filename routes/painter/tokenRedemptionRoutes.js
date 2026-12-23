const express = require("express");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const { redeemToken } = require("../../controllers/painter/tokenRedemptionController");

const router = express.Router();

router.post("/redeem", authMiddleware, roleMiddleware("PAINTER"), redeemToken);

module.exports = router;
