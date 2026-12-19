const express = require("express");
const multer = require("multer");
const createCloudinaryStorage = require("../../middleware/createCloudinaryStorage");

const {
  createScheme,
  getDealerSchemes,
  getAllSchemes,
  getSchemeById,
  updateScheme,
  deleteScheme,
} = require("../../controllers/superadmin/schemeController");
const {
  getPainterSchemeClaims,
  reviewPainterSchemeClaim,
} = require("../../controllers/superadmin/painterSchemeClaimController");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const { requireApprovedDealer } = require("../../middleware/dealerKycAccessMiddleware");

const router = express.Router();

router.get("/dealer/active", authMiddleware, roleMiddleware("DEALER"), requireApprovedDealer, getDealerSchemes);
router.use(authMiddleware, roleMiddleware("SUPER_ADMIN"));

const upload = multer({
  storage: createCloudinaryStorage("oneplussparkpaints/schemes"),
});


// Create Scheme
router.post(
  "/",
  upload.fields([
    {
      name: "banner",
      maxCount: 1,
    },
    {
      name: "pdf",
      maxCount: 1,
    },
  ]),
  createScheme
);


// Get All Schemes
router.get("/", getAllSchemes);

router.get("/claims", getPainterSchemeClaims);
router.patch("/claims/:id/review", reviewPainterSchemeClaim);

// Get Single Scheme
router.get("/:id", getSchemeById);


// Update Scheme
router.put(
  "/:id",
  upload.fields([
    {
      name: "banner",
      maxCount: 1,
    },
    {
      name: "pdf",
      maxCount: 1,
    },
  ]),
  updateScheme
);


// Delete Scheme
router.delete("/:id", deleteScheme);

module.exports = router;