const express = require("express");

const {
  getPainterNotificationById,
} = require("../../controllers/painter/painterNotificationController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

const router = express.Router();

router.get(
  "/:id",
  authMiddleware,
  roleMiddleware("PAINTER"),
  getPainterNotificationById
);

module.exports = router;