const multer = require("multer");
const path = require("path");
const createCloudinaryStorage = require("./createCloudinaryStorage");

const imageExtensions = [".jpg", ".jpeg", ".png", ".webp"];
const documentExtensions = [...imageExtensions, ".pdf", ".doc", ".docx"];
const aadhaarExtensions = [...imageExtensions, ".pdf"];
const upload = multer({
  storage: createCloudinaryStorage("oneplussparkpaints/uploads"),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const isPhoto = ["profilePhoto", "shopPhotograph"].includes(file.fieldname);
    const allowedExtensions = file.fieldname === "aadhaar"
      ? aadhaarExtensions
      : isPhoto
        ? imageExtensions
        : documentExtensions;
    if (allowedExtensions.includes(extension)) return callback(null, true);
    const message = file.fieldname === "aadhaar"
      ? "Aadhaar document must be an image or PDF"
      : isPhoto
        ? "Photo must be JPG, PNG or WEBP"
        : "File type not allowed";
    return callback(new Error(message));
  },
});

module.exports = (fields) => {
  const handleUpload = upload.fields(fields);
  return (req, res, next) => {
    handleUpload(req, res, (error) => {
      if (!error) return next();
      if (error instanceof multer.MulterError || ["File type not allowed", "Photo must be JPG, PNG or WEBP", "Aadhaar document must be an image or PDF"].includes(error.message)) {
        return res.status(400).json({ success: false, message: error.message });
      }
      console.error("Registration document upload error:", error);
      return res.status(500).json({ success: false, message: "Failed to upload registration documents" });
    });
  };
};
