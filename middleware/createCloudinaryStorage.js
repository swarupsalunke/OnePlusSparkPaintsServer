const path = require("path");
const { CloudinaryStorage } = require("multer-storage-cloudinary");
const cloudinary = require("../config/cloudinary");

const createCloudinaryStorage = (folder) =>
  new CloudinaryStorage({
    cloudinary,
    params: async (_req, file) => {
      const extension = path.extname(file.originalname).toLowerCase();
      const resourceType = file.mimetype.startsWith("image/")
        ? "image"
        : file.mimetype.startsWith("video/") ||
            file.mimetype.startsWith("audio/")
          ? "video"
          : "raw";
      const publicId = `${Date.now()}-${Math.round(
        Math.random() * 1e9
      )}-${path
        .parse(file.originalname)
        .name.replace(/[^\w-]/g, "-")
        .slice(0, 60)}`;

      return {
        folder,
        resource_type: resourceType,
        public_id:
          resourceType === "raw"
            ? `${publicId}${extension}`
            : publicId,
      };
    },
  });

module.exports = createCloudinaryStorage;
