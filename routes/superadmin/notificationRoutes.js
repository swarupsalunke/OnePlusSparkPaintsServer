const express = require("express");

const router = express.Router();
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

const {
  createNotification,
  getRecipientNotifications,
  markRecipientNotificationRead,
  getNotifications,
  getNotificationById,
  updateNotification,
  deleteNotification,
} = require("../../controllers/superadmin/notificationController");

router.post(
  "/",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  createNotification
);

router.get("/inbox", authMiddleware, getRecipientNotifications);
router.post("/:id/read", authMiddleware, markRecipientNotificationRead);

router.get(
  "/",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  getNotifications
);

router.get(
  "/:id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  getNotificationById
);

router.put(
  "/:id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  updateNotification
);

router.delete(
  "/:id",
  authMiddleware,
  roleMiddleware("SUPER_ADMIN"),
  deleteNotification
);

module.exports = router;