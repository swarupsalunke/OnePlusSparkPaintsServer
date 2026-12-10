const express = require("express");
const router = express.Router();

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

const {
  getPainterSchemePerformance,
} = require("../../controllers/painter/painterSchemePerformanceController");

// GET /api/painter/scheme-performance
router.get(
  "/",
  authMiddleware,
  roleMiddleware("PAINTER"),
  getPainterSchemePerformance
);

module.exports = router;