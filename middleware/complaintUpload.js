const multer = require("multer");
const createCloudinaryStorage = require("./createCloudinaryStorage");

const fileFilter = (req, file, cb) => {
  const allowedTypes = [
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "video/mp4",
    "video/mpeg",
    "video/webm",
    "video/quicktime",
  ];

  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(
      new Error("Only image and video files are allowed"),
      false
    );
  }
};

const complaintUpload = multer({
  storage: createCloudinaryStorage("oneplussparkpaints/painter-complaints"),
  fileFilter,
  limits: {
    files: 5,
    fileSize: 20 * 1024 * 1024,
  },
});

module.exports = complaintUpload;