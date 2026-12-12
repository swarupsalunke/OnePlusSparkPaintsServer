const express = require("express");
const multer = require("multer");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const {
  createStore,
  getStores,
  getStoreById,
  updateStore,
  updateStoreStatus,
  uploadStoreDocument,
  getStoreOptions,
  getStoreIntegrations,
  downloadStoreDocument,
  downloadUploadedStoreDocument,
  syncStoreTally,
} = require("../../controllers/superadmin/storeController");

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const allowed = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.mimetype)) {
      return callback(new Error("Only PDF, JPG, PNG and WEBP documents are allowed"));
    }
    return callback(null, true);
  },
});
const storeRoles = roleMiddleware("SUPER_ADMIN", "DIRECTOR");

router.use(authMiddleware, storeRoles);
router.get("/integration", getStoreIntegrations);
router.get("/options", getStoreOptions);
router.get("/", getStores);
router.post("/", createStore);
router.post("/documents/upload", upload.single("file"), uploadStoreDocument);
router.post("/documents/download", downloadUploadedStoreDocument);
router.get("/:id/documents/:documentId/download", downloadStoreDocument);
router.get("/:id", getStoreById);
router.put("/:id", updateStore);
router.patch("/:id/status", updateStoreStatus);
router.post("/:id/tally-sync", syncStoreTally);

module.exports = router;
