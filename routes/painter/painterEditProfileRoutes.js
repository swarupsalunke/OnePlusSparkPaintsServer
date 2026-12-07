const express = require("express");
const multer = require("multer");

const router = express.Router();

const {
  editPainterProfile,
} = require("../../controllers/painter/painterEditProfileController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const createCloudinaryStorage = require("../../middleware/createCloudinaryStorage");

// Multer upload
const upload = multer({
  storage: createCloudinaryStorage("oneplussparkpaints/painter-profiles"),

  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are allowed"), false);
    }
  },

  limits: {
    fileSize: 5 * 1024 * 1024,
  },
});

router.put(
  "/",
  authMiddleware,
  roleMiddleware("PAINTER"),
  upload.single("profileImage"),
  editPainterProfile
);

module.exports = router;