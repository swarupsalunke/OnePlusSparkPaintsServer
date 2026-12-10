const express = require("express");
const router = express.Router();

const {
  createShopEnquiry,
  getShopEnquiries,
  getShopEnquiryById,
} = require("../../controllers/painter/painterShopEnquiryController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

router.post("/shop-enquiries", authMiddleware, roleMiddleware("PAINTER"), createShopEnquiry);

router.get("/shop-enquiries", authMiddleware, roleMiddleware("PAINTER"), getShopEnquiries);

router.get("/shop-enquiries/:id", authMiddleware, roleMiddleware("PAINTER"), getShopEnquiryById);

module.exports = router;