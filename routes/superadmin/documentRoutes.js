const express = require("express");
const router = express.Router();

const upload = require("../../middleware/uploadMiddleware");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const { requireApprovedDealer } = require("../../middleware/dealerKycAccessMiddleware");

const {
  createDocument,
  getDocuments,
  getDealerDocuments,
  getSalesExecutiveDocuments,
  getDocumentById,
  updateDocument,
  publishDocument,
  disableDocument,
  deleteDocument,
  downloadDocument,

} = require("../../controllers/superadmin/documentController");

// =====================================================
// CREATE / UPLOAD DOCUMENT
// =====================================================
router.post(
  "/",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  upload.single("document"),
  createDocument
);

// =====================================================
// GET ALL DOCUMENTS
// =====================================================
router.get("/", authMiddleware, roleMiddleware("SUPER_ADMIN"), getDocuments);


// =====================================================
// GET DOCUMENTS FOR SALES EXECUTIVE
// =====================================================
router.get("/sales-executive", authMiddleware, roleMiddleware("SALES_EXECUTIVE"), getSalesExecutiveDocuments);

router.get("/dealer", authMiddleware, roleMiddleware("DEALER"), requireApprovedDealer, getDealerDocuments);


// =====================================================
// GET SINGLE DOCUMENT
// =====================================================
router.get("/:id", authMiddleware, roleMiddleware("SUPER_ADMIN"), getDocumentById);

// =====================================================
// UPDATE DOCUMENT
// =====================================================
// File optional hai.
// File nahi bheji to existing file rahegi.
router.put(
  "/:id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  upload.single("document"),
  updateDocument
);

// =====================================================
// PUBLISH DOCUMENT
// =====================================================
router.put("/:id/publish", authMiddleware, roleMiddleware("SUPER_ADMIN"), publishDocument);

// =====================================================
// DISABLE DOCUMENT
// =====================================================
router.put("/:id/disable", authMiddleware, roleMiddleware("SUPER_ADMIN"), disableDocument);

// =====================================================
// DELETE DOCUMENT
// =====================================================
router.delete("/:id", authMiddleware, roleMiddleware("SUPER_ADMIN"), deleteDocument);

// =====================================================
// DOWNLOAD DOCUMENT
// =====================================================
router.get("/:id/download", authMiddleware, requireApprovedDealer, downloadDocument);

module.exports = router;