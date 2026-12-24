const express = require("express");

const {
  createLoyaltyTier,
  getAllLoyaltyTiers,
  getLoyaltyTierById,
  updateLoyaltyTier,
  updateLoyaltyTierStatus,
  deleteLoyaltyTier,
  getLoyaltyTierStats,
  createLoyaltyTierType,
  getAllLoyaltyTierTypes,
} = require("../../controllers/superadmin/loyaltyTierController");
const {
  getProductPointRules,
  saveProductPointRule,
} = require("../../controllers/superadmin/productPointController");
const {
  getLoyaltyTierRewards,
  createLoyaltyTierReward,
  updateLoyaltyTierReward,
  deleteLoyaltyTierReward,
} = require("../../controllers/superadmin/loyaltyTierRewardController");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const giftImageUpload = require("../../middleware/loyaltyTierGiftUpload");

const router = express.Router();
router.use(authMiddleware, roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER"));

// =====================================================
// DASHBOARD STATISTICS
// =====================================================

router.get("/stats", getLoyaltyTierStats);

// =====================================================
// TIER TYPE ROUTES
// =====================================================

router.post("/types", createLoyaltyTierType);
router.get("/types", getAllLoyaltyTierTypes);

router.get(
  "/product-points",
  getProductPointRules
);
router.put(
  "/product-points/:productKey",
  saveProductPointRule
);

router.get("/rewards", getLoyaltyTierRewards);
router.post("/rewards/:section", createLoyaltyTierReward);
router.put("/rewards/:section/:id", updateLoyaltyTierReward);
router.delete("/rewards/:section/:id", deleteLoyaltyTierReward);

// =====================================================
// LOYALTY TIER ROUTES
// =====================================================

router.post("/", giftImageUpload.single("giftImage"), createLoyaltyTier);
router.get("/", getAllLoyaltyTiers);
router.get("/:id", getLoyaltyTierById);
router.put("/:id", giftImageUpload.single("giftImage"), updateLoyaltyTier);
router.patch("/:id/status", updateLoyaltyTierStatus);
router.delete("/:id", deleteLoyaltyTier);

module.exports = router;