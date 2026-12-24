const express = require("express");

const router = express.Router();

const {
  createProduct,
  reserveProductId,
  reserveProductBarcode,
  getProducts,
  getProductById,
  getProductStats,
  updateProduct,
  deleteProduct,
} = require("../../controllers/superadmin/productController");
const {
  getProductAttributes,
  createProductAttribute,
} = require("../../controllers/superadmin/productAttributeController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const productUpload = require("../../middleware/productUpload");
const { requireApprovedDealer } = require("../../middleware/dealerKycAccessMiddleware");

router.get(
  "/attributes",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER"),
  getProductAttributes
);

router.post(
  "/attributes",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER"),
  createProductAttribute
);

// ==========================================
// CREATE PRODUCT
// ==========================================

router.post(
  "/reserve-id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER"),
  reserveProductId
);

router.post(
  "/reserve-barcode",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER"),
  reserveProductBarcode
);

router.post(
  "/",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER"
  ),
  productUpload.single("image"),
  createProduct,
);

// ==========================================
// GET ALL PRODUCTS
// ==========================================

router.get(
  "/",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT",
    "SALES_EXECUTIVE",
    "DEALER"
  ),
  requireApprovedDealer,
  getProducts
);

// ==========================================
// PRODUCT STATISTICS
// /stats MUST COME BEFORE /:id
// ==========================================

router.get(
  "/stats",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER"
  ),
  getProductStats
);

// ==========================================
// GET SINGLE PRODUCT
// ==========================================

router.get(
  "/:id",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT",
    "SALES_EXECUTIVE",
    "DEALER"
  ),
  requireApprovedDealer,
  getProductById
);

// ==========================================
// UPDATE PRODUCT
// ==========================================

router.put(
  "/:id",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
  ),
  productUpload.single("image"),
  updateProduct,
);

// ==========================================
// DELETE PRODUCT
// ==========================================

router.delete(
  "/:id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  deleteProduct
);


module.exports = router;