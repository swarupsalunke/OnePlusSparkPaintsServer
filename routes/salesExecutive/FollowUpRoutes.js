
const express = require("express");
const router = express.Router();

const {
  createFollowUp,
  getFollowUps,
  getFollowUpById,
  updateFollowUp,
  updateFollowUpStatus,
  deleteFollowUp,
} = require("../../controllers/salesExecutive/followUpController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
router.use(authMiddleware, roleMiddleware("SALES_EXECUTIVE"));

router.post("/", createFollowUp);
router.get("/", getFollowUps);
router.get("/:id", getFollowUpById);
router.put("/:id/status", updateFollowUpStatus);
router.put("/:id", updateFollowUp);
router.delete("/:id", deleteFollowUp);

module.exports = router;
