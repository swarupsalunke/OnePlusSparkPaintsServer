
const express = require("express");
const router = express.Router();

const {
  createDealerRegistration,
  getDealerRegistrations,
} = require("../../controllers/salesExecutive/dealerRegistrationController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const registrationUpload = require("../../middleware/registrationUpload");

router.use(authMiddleware, roleMiddleware("SALES_EXECUTIVE"));

router.get("/", getDealerRegistrations);

const uploadDocuments = registrationUpload([
    { name: "gstCertificate", maxCount: 1 },
    { name: "panCard", maxCount: 1 },
    { name: "aadhaar", maxCount: 1 },
    { name: "shopPhotograph", maxCount: 1 },
    { name: "businessLicence", maxCount: 1 },
    { name: "cancelledCheque", maxCount: 1 },
    { name: "bankPassbook", maxCount: 1 },
  ]);

router.post("/", uploadDocuments, createDealerRegistration);
router.patch("/:id", uploadDocuments, createDealerRegistration);

module.exports = router;
