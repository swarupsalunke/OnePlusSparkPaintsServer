const express = require("express");
const router = express.Router();
const {
  createPainterSupport,
  getPainterSupportRequests,
} = require("../../controllers/painter/painterSupportController");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

router.use(authMiddleware, roleMiddleware("PAINTER"));
router.post("/email", createPainterSupport);
router.get("/email", getPainterSupportRequests);

module.exports = router;