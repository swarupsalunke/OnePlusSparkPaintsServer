const multer = require("multer");
const path = require("path");
const createCloudinaryStorage = require("./createCloudinaryStorage");


// =====================================================
// FILE FILTER
// =====================================================

const fileFilter = (req, file, cb) => {
  const allowedExtensions = [
    ".pdf",
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".doc",
    ".docx",
    ".mp3",
    ".wav",
    ".mp4",
    ".mov",
    ".avi",
  ];

  const extension = path
    .extname(file.originalname)
    .toLowerCase();

  if (allowedExtensions.includes(extension)) {
    cb(null, true);
  } else {
    cb(
      new Error(
        "File type not allowed"
      ),
      false
    );
  }
};


// =====================================================
// MULTER
// =====================================================

const upload = multer({
  storage: createCloudinaryStorage("oneplussparkpaints/uploads"),
  fileFilter,

  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB
  },
});


// =====================================================
// EXPORT
// =====================================================

module.exports = upload;