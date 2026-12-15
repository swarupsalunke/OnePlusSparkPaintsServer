const express = require("express");
const authMiddleware = require("../../middleware/authMiddleware");

const {
  createLead,
  reserveLeadId,
  getAllLeads,
  getLeadById,
  updateLead,
  deleteLead,
} = require("../../controllers/superadmin/leadController");

const router = express.Router();

router.post("/reserve-id", authMiddleware, reserveLeadId);


// ==========================================
// POST /api/leads
// ==========================================

router.post("/", createLead);


// ==========================================
// GET /api/leads
// ==========================================

router.get("/", getAllLeads);


// ==========================================
// GET /api/leads/:id
// ==========================================

router.get("/:id", getLeadById);


// ==========================================
// PUT /api/leads/:id
// ==========================================

router.put("/:id", updateLead);


// ==========================================
// DELETE /api/leads/:id
// ==========================================

router.delete("/:id", deleteLead);


module.exports = router;