const express = require("express");

const {
  createFollowUp,
  getFollowUps,
  getFollowUpsByLead,
} = require("../../controllers/painter/painterFollowUpController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");
const router = express.Router();

router.use(authMiddleware, roleMiddleware("PAINTER"));
router.post("/", createFollowUp);
router.get("/", getFollowUps);
router.get("/lead/:leadId", getFollowUpsByLead);

module.exports = router;    