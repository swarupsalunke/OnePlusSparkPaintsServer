const express = require("express");
const multer = require("multer");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const {
  loadStoreAccessUser,
  requireStorePermission,
  requireStoreRead,
} = require("../../middleware/storeAccessMiddleware");
const {
  createStore,
  getStores,
  getStoreById,
  updateStore,
  updateStoreStatus,
  uploadStoreDocument,
  getStoreOptions,
  getStoreDrafts,
  saveStoreDraft,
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
const storeReaders = roleMiddleware("SUPER_ADMIN", "DIRECTOR", "STORE_OWNER", "STORE_MANAGER", "MANAGER");
const storeAdmins = roleMiddleware("SUPER_ADMIN", "DIRECTOR");

router.use(authMiddleware, loadStoreAccessUser);
router.get("/integration", storeAdmins, getStoreIntegrations);
router.get("/options", storeReaders, requireStorePermission(["store:create", "store:update"]), getStoreOptions);
router.get("/drafts", storeReaders, requireStorePermission(["store:create", "store:update"]), getStoreDrafts);
router.post("/drafts", storeReaders, requireStorePermission("store:create"), saveStoreDraft);
router.get("/", storeReaders, getStores);
router.post("/", storeReaders, requireStorePermission("store:create"), createStore);
router.post("/documents/upload", storeReaders, requireStorePermission("store:create"), upload.single("file"), uploadStoreDocument);
router.post("/documents/download", storeReaders, requireStorePermission("store:create"), downloadUploadedStoreDocument);
router.get("/:id/documents/:documentId/download", storeReaders, requireStoreRead, downloadStoreDocument);
router.get("/:id", storeReaders, requireStoreRead, getStoreById);
router.put("/:id", storeReaders, requireStoreRead, requireStorePermission("store:update"), updateStore);
router.patch("/:id/status", storeAdmins, updateStoreStatus);
router.post("/:id/tally-sync", storeAdmins, syncStoreTally);

module.exports = router;
