const express = require("express");
const multer = require("multer");
const createCloudinaryStorage = require("../../middleware/createCloudinaryStorage");

const {
  createScheme,
  getAllSchemes,
  getSchemeById,
  updateScheme,
  deleteScheme,
} = require("../../controllers/superadmin/schemeController");

const router = express.Router();


const upload = multer({
  storage: createCloudinaryStorage("oneplussparkpaints/schemes"),
});


// Create Scheme
router.post(
  "/",
  upload.fields([
    {
      name: "banner",
      maxCount: 1,
    },
    {
      name: "pdf",
      maxCount: 1,
    },
  ]),
  createScheme
);


// Get All Schemes
router.get("/", getAllSchemes);


// Get Single Scheme
router.get("/:id", getSchemeById);


// Update Scheme
router.put(
  "/:id",
  upload.fields([
    {
      name: "banner",
      maxCount: 1,
    },
    {
      name: "pdf",
      maxCount: 1,
    },
  ]),
  updateScheme
);


// Delete Scheme
router.delete("/:id", deleteScheme);


module.exports = router;