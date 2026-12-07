const multer = require("multer");
const createCloudinaryStorage = require("./createCloudinaryStorage");

const fileFilter = (req, file, cb) => {
    const allowedMimeTypes = [
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp",
        "video/mp4",
        "video/quicktime",
    ];

    if (allowedMimeTypes.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(
            new Error(
                "Only JPG, JPEG, PNG, WEBP, MP4 and MOV files are allowed."
            ),
            false
        );
    }
};

const upload = multer({
    storage: createCloudinaryStorage("oneplussparkpaints/painter-feedback"),
    fileFilter,
    limits: {
        fileSize: 50 * 1024 * 1024,
    },
});

module.exports = upload;