const multer = require("multer");
const createCloudinaryStorage = require("./createCloudinaryStorage");

const upload = multer({
  storage: createCloudinaryStorage("oneplussparkpaints/loyalty-tier-gifts"),
  fileFilter: (_req, file, callback) => {
    if (["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
      callback(null, true);
      return;
    }

    callback(new Error("Only JPG, PNG and WEBP gift images are allowed"));
  },
  limits: { fileSize: 5 * 1024 * 1024 },
});

module.exports = upload;
