
const express = require("express");
const router = express.Router();

const {
    getOutstandingInvoices,
    createCollection,
    getCollections,
} = require("../../controllers/salesExecutive/collectionController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const multer = require("multer");
const path = require("path");
const createCloudinaryStorage = require("../../middleware/createCloudinaryStorage");

const imageTypes = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
};
const upload = multer({
    storage: createCloudinaryStorage("oneplussparkpaints/uploads"),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, callback) => {
        const ext = path.extname(file.originalname).toLowerCase();
        const isImage = imageTypes[ext] === file.mimetype;
        const isPdf = file.fieldname === "receipt" && ext === ".pdf" && file.mimetype === "application/pdf";
        if (isImage || isPdf) return callback(null, true);
        return callback(new Error("Receipt must be a PDF or image; payment evidence must be JPG, PNG or WEBP."));
    },
});
const uploadCollectionFiles = upload.fields([
    { name: "receipt", maxCount: 1 },
    { name: "chequeImage", maxCount: 1 },
    { name: "paymentScreenshot", maxCount: 1 },
]);

// Authentication and Sales Executive role protection
router.use(authMiddleware, roleMiddleware("SALES_EXECUTIVE"));

// GET outstanding invoices
router.get("/outstanding-invoices", getOutstandingInvoices);

// CREATE payment entry with file uploads
router.post(
    "/",
    (req, res, next) => uploadCollectionFiles(req, res, (error) => {
        if (!error) return next();
        if (error instanceof multer.MulterError || error.message.startsWith("Receipt must be")) {
            return res.status(400).json({ success: false, message: error.message });
        }
        console.error("Collection upload error:", error);
        return res.status(500).json({ success: false, message: "Failed to upload payment documents" });
    }),
    createCollection
);

// GET collection history
router.get("/", getCollections);

module.exports = router;
