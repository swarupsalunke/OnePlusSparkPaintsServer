const express = require("express");
const router = express.Router();

const {
  getDealerProfile,
  getDealerKycStatus,
  submitDealerKyc,
  createOrUpdateDealerProfile,
  updateBankDetails,
  updateProfilePicture,
  updateNotificationPreferences,
  changeDealerPassword,
} = require("../../controllers/dealer/dealerProfileController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const dealerProfileUpload = require("../../middleware/dealerProfileUpload");
const registrationUpload = require("../../middleware/registrationUpload");

router.get("/", authMiddleware, roleMiddleware("DEALER"), getDealerProfile);
router.get("/kyc-status", authMiddleware, roleMiddleware("DEALER"), getDealerKycStatus);
router.post(
  "/kyc",
  authMiddleware,
  roleMiddleware("DEALER"),
  registrationUpload([
    { name: "aadhaar", maxCount: 1 },
    { name: "panCard", maxCount: 1 },
    { name: "gstCertificate", maxCount: 1 },
    { name: "shopPhotograph", maxCount: 1 },
    { name: "cancelledCheque", maxCount: 1 },
    { name: "bankPassbook", maxCount: 1 },
  ]),
  submitDealerKyc
);

router.put("/", authMiddleware, roleMiddleware("DEALER"), createOrUpdateDealerProfile);

router.put("/bank-details", authMiddleware, roleMiddleware("DEALER"), updateBankDetails);

router.put("/profile-picture", authMiddleware, roleMiddleware("DEALER"), dealerProfileUpload.single("profilePicture"), updateProfilePicture);

router.put("/notification-preferences", authMiddleware, roleMiddleware("DEALER"), updateNotificationPreferences);

router.put("/change-password", authMiddleware, roleMiddleware("DEALER"), changeDealerPassword);

module.exports = router;