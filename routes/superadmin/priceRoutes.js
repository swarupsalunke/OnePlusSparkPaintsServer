const express = require("express");

const router = express.Router();

const {
  getPriceProducts,
  reservePriceId,
  createPrice,
  updatePrice,
  deletePrice,
  getPendingPrices,
  approvePrice,
  rejectPrice,
  getPriceHistory,
  getPriceStats,
  bulkCreatePrices,
  getPriceById,
  submitPrice,
  withdrawPrice,
  getEffectivePrice,
} = require("../../controllers/superadmin/priceController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");


// ======================================================
// PRICE MANAGEMENT
// ======================================================


// GET PRICE PRODUCTS

router.get(
  "/",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT",
    "ACCOUNT_MANAGER",
    "SALES_EXECUTIVE",
    "DEALER",
    "PAINTER"
  ),
  getPriceProducts
);


// PRICE STATISTICS

router.get(
  "/stats",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER"
  ),
  getPriceStats
);

router.get(
  "/effective",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT",
    "ACCOUNT_MANAGER",
    "SALES_EXECUTIVE",
    "DEALER",
    "PAINTER"
  ),
  getEffectivePrice
);


// PENDING PRICE REVISIONS

router.get(
  "/pending",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER"
  ),
  getPendingPrices
);

// GET PRICE BY ID

router.get(
  "/:id",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT",
    "SALES_EXECUTIVE"
  ),
  getPriceById
);
// DELETE PRICE

router.delete(
  "/:id",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER"
  ),
  deletePrice
);


// CREATE PRICE REVISION

router.post(
  "/reserve-id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER"),
  reservePriceId
);

router.post(
  "/",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER"
  ),
  createPrice
);



router.put(
  "/:id",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER"
  ),
  updatePrice
);


// BULK PRICE UPDATE

router.post(
  "/bulk",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER"
  ),
  bulkCreatePrices
);


// PRICE HISTORY

router.get(
  "/history/:priceId",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR",
    "MANAGER",
    "ACCOUNTANT",
    "SALES_EXECUTIVE"
  ),
  getPriceHistory
);


// APPROVE PRICE

router.put(
  "/:id/approve",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR"
  ),
  approvePrice
);


// REJECT PRICE

router.put(
  "/:id/reject",
  authMiddleware,
  roleMiddleware(
    "SUPER_ADMIN",
    "DIRECTOR"
  ),
  rejectPrice
);

router.put(
  "/:id/submit",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER"),
  submitPrice
);

router.put(
  "/:id/withdraw",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN", "DIRECTOR", "MANAGER"),
  withdrawPrice
);


module.exports = router;