const express = require("express");

const router = express.Router();

const {
  getMyProfile,
  submitMyKyc,
  createPainterProfile,
} = require("../../controllers/painter/painterProfileController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const registrationUpload = require("../../middleware/registrationUpload");

router.get(
  "/",
  authMiddleware,
  roleMiddleware("PAINTER"),
  getMyProfile
);

router.post(
  "/kyc",
  authMiddleware,
  roleMiddleware("PAINTER"),
  registrationUpload([
    { name: "aadhaar", maxCount: 1 },
    { name: "profilePhoto", maxCount: 1 },
    { name: "panCard", maxCount: 1 },
    { name: "bankPassbook", maxCount: 1 },
    { name: "cancelledCheque", maxCount: 1 },
  ]),
  submitMyKyc
);

router.post(
  "/",
  authMiddleware,
  roleMiddleware("PAINTER"),
  createPainterProfile
);

module.exports = router;