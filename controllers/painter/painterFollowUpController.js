const mongoose = require("mongoose");
const PainterFollowUpNote = require("../../models/painter/PainterFollowUpNote");
const PainterLead = require("../../models/painter/PainterLead");

// Create Follow-up
const createFollowUp = async (req, res) => {
  try {
    const { lead, note, nextFollowUp } = req.body;
    const painterId = req.user?.userId;

    if (!painterId) {
      return res.status(401).json({ success: false, message: "Painter authentication required" });
    }
    if (!mongoose.isValidObjectId(lead)) {
      return res.status(400).json({ success: false, message: "Select a valid Painter lead" });
    }
    if (!String(note || "").trim() || !nextFollowUp || Number.isNaN(Date.parse(nextFollowUp))) {
      return res.status(400).json({ success: false, message: "Follow-up note and a valid next follow-up date are required" });
    }

    const existingLead = await PainterLead.findOne({
      _id: lead,
      assignedPainter: painterId,
    });

    if (!existingLead) {
      return res.status(404).json({
        success: false,
        message: "Lead not found",
      });
    }

    const followUp = await PainterFollowUpNote.create({
      lead,
      note: String(note).trim(),
      nextFollowUp: new Date(nextFollowUp),
    });

    existingLead.lastActivity = new Date();
    await existingLead.save();

    const populatedFollowUp =
      await PainterFollowUpNote.findById(followUp._id)
        .populate("lead", "leadId customerName area status");

    return res.status(201).json({
      success: true,
      message: "Follow-up saved successfully",
      followUp: populatedFollowUp,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to save follow-up",
      error: error.message,
    });
  }
};

// Get All Follow-ups
const getFollowUps = async (req, res) => {
  try {
    const painterId = req.user?.userId;
    if (!painterId) {
      return res.status(401).json({ success: false, message: "Painter authentication required" });
    }
    const leads = await PainterLead.find({ assignedPainter: painterId })
      .select("_id")
      .lean();
    const followUps = leads.length
      ? await PainterFollowUpNote.find({ lead: { $in: leads.map((lead) => lead._id) } })
          .populate("lead", "leadId customerName area status")
          .sort({ createdAt: -1 })
      : [];

    return res.status(200).json({
      success: true,
      followUps,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch follow-ups",
      error: error.message,
    });
  }
};

// Get Follow-ups By Lead
const getFollowUpsByLead = async (req, res) => {
  try {
    const painterId = req.user?.userId;
    if (!painterId) {
      return res.status(401).json({ success: false, message: "Painter authentication required" });
    }
    if (!mongoose.isValidObjectId(req.params.leadId)) {
      return res.status(400).json({ success: false, message: "Invalid Painter lead ID" });
    }
    const lead = await PainterLead.findOne({
      _id: req.params.leadId,
      assignedPainter: painterId,
    }).select("_id").lean();
    if (!lead) {
      return res.status(404).json({ success: false, message: "Lead not found" });
    }
    const followUps = await PainterFollowUpNote.find({
      lead: req.params.leadId,
    })
      .populate("lead", "leadId customerName area status")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      followUps,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch lead follow-ups",
      error: error.message,
    });
  }
};

module.exports = {
  createFollowUp,
  getFollowUps,
  getFollowUpsByLead,
};