const multer = require("multer");
const path = require("path");
const createCloudinaryStorage = require("./createCloudinaryStorage");

const fileFilter = (req, file, cb) => {
    const allowedTypes = [
        "video/mp4",
        "video/quicktime",
    ];

    const extension = path
        .extname(file.originalname)
        .toLowerCase();

    const allowedExtensions = [
        ".mp4",
        ".mov",
    ];

    if (
        allowedTypes.includes(file.mimetype) ||
        allowedExtensions.includes(extension)
    ) {
        cb(null, true);
    } else {
        cb(
            new Error(
                "Only MP4 and MOV video files are allowed."
            ),
            false
        );
    }
};

const upload = multer({
    storage: createCloudinaryStorage("oneplussparkpaints/painter-voice"),
    fileFilter,
    limits: {
        fileSize: 50 * 1024 * 1024,
    },
});

module.exports = upload;