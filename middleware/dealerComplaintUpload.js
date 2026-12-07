const multer = require("multer");
const path = require("path");
const createCloudinaryStorage = require("./createCloudinaryStorage");

const fileFilter = (req, file, cb) => {
  const imageTypes = [".jpg", ".jpeg", ".png", ".webp"];
  const documentTypes = [".pdf", ".xls", ".xlsx", ".doc", ".docx"];

  const extension = path.extname(file.originalname).toLowerCase();

  if (file.fieldname === "images" && imageTypes.includes(extension)) {
    return cb(null, true);
  }

  if (file.fieldname === "documents" && documentTypes.includes(extension)) {
    return cb(null, true);
  }

  cb(new Error(`Invalid file type for ${file.fieldname}`));
};

const dealerComplaintUpload = multer({
  storage: createCloudinaryStorage("oneplussparkpaints/dealer-complaints"),
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
});

module.exports = dealerComplaintUpload;