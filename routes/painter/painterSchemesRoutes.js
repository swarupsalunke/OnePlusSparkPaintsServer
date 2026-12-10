const express = require("express");

const {
  getPainterSchemes,
  getPainterSchemeById,
  downloadPainterSchemePdf,
} = require("../../controllers/painter/painterSchemesController");
const {
  getPainterSchemeClaimProgress,
  getPainterSchemeClaims,
  createPainterSchemeClaim,
} = require("../../controllers/painter/painterSchemeClaimController");

const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

const router = express.Router();


// Get All Painter Schemes
router.get(
  "/",
  authMiddleware,
  roleMiddleware("PAINTER"),
  getPainterSchemes
);

router.get(
  "/claims",
  authMiddleware,
  roleMiddleware("PAINTER"),
  getPainterSchemeClaims
);

router.post(
  "/:id/claims",
  authMiddleware,
  roleMiddleware("PAINTER"),
  createPainterSchemeClaim
);

router.get(
  "/:id/progress",
  authMiddleware,
  roleMiddleware("PAINTER"),
  getPainterSchemeClaimProgress
);

router.get(
  "/:id",
  authMiddleware,
  roleMiddleware("PAINTER"),
  getPainterSchemeById
);

router.get(
  "/:id/download",
  authMiddleware,
  roleMiddleware("PAINTER"),
  downloadPainterSchemePdf
);

module.exports = router;