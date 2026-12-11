const multer = require("multer");
const path = require("path");
const createCloudinaryStorage = require("./createCloudinaryStorage");

const imageTypes = [".jpg", ".jpeg", ".png", ".webp"];
const documentTypes = [...imageTypes, ".pdf", ".doc", ".docx", ".mp3", ".wav", ".mp4", ".mov", ".avi"];
const upload = multer({
  storage: createCloudinaryStorage("oneplussparkpaints/uploads"),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const allowed = file.fieldname === "images" ? imageTypes : documentTypes;
    if (allowed.includes(path.extname(file.originalname).toLowerCase())) return callback(null, true);
    return callback(new Error("File type not allowed"));
  },
});

module.exports.fields = (fields) => {
  const handler = upload.fields(fields);
  return (req, res, next) => handler(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError || error.message === "File type not allowed") {
      return res.status(400).json({ success: false, message: error.message });
    }
    console.error("Complaint upload error:", error);
    return res.status(500).json({ success: false, message: "Failed to upload complaint attachments" });
  });
};
