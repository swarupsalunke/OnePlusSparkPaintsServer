const multer = require("multer");
const path = require("path");
const createCloudinaryStorage = require("./createCloudinaryStorage");

const imageExtensions = [".jpg", ".jpeg", ".png", ".webp"];
const documentExtensions = [...imageExtensions, ".pdf", ".doc", ".docx"];
const upload = multer({
  storage: createCloudinaryStorage("oneplussparkpaints/uploads"),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const isPhoto = ["profilePhoto", "shopPhotograph"].includes(file.fieldname);
    if ((isPhoto ? imageExtensions : documentExtensions).includes(extension)) return callback(null, true);
    return callback(new Error(isPhoto ? "Photo must be JPG, PNG or WEBP" : "File type not allowed"));
  },
});

module.exports = (fields) => {
  const handleUpload = upload.fields(fields);
  return (req, res, next) => {
    handleUpload(req, res, (error) => {
      if (!error) return next();
      if (error instanceof multer.MulterError || ["File type not allowed", "Photo must be JPG, PNG or WEBP"].includes(error.message)) {
        return res.status(400).json({ success: false, message: error.message });
      }
      console.error("Registration document upload error:", error);
      return res.status(500).json({ success: false, message: "Failed to upload registration documents" });
    });
  };
};
