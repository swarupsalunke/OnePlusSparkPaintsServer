const multer = require("multer");
const path = require("path");
const createCloudinaryStorage = require("./createCloudinaryStorage");

const fileFilter = (req, file, cb) => {
  const allowedTypes = [".jpg", ".jpeg", ".png", ".webp"];

  const extension = path.extname(file.originalname).toLowerCase();

  if (!allowedTypes.includes(extension)) {
    return cb(
      new Error("Only JPG, JPEG, PNG and WEBP images are allowed")
    );
  }

  cb(null, true);
};

const dealerProfileUpload = multer({
  storage: createCloudinaryStorage("oneplussparkpaints/dealer-profiles"),
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
});

module.exports = dealerProfileUpload;