const mongoose = require("mongoose");
const User = require("../../models/superadmin/User");
const Visit = require("../../models/superadmin/Visit");
const getVisitAssignees = require("../../utils/salesExecutiveVisitAssignees");

const resolveExecutive = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.userId).select("name role userId");
    if (!user || user.role !== "SALES_EXECUTIVE") {
      return res.status(403).json({ success: false, message: "Sales Executive not found" });
    }

    const { assignees, warning } = await getVisitAssignees(user);
    req.visitAssignees = assignees;
    req.visitAssignmentWarning = warning;
    next();
  } catch (error) {
    console.error("Resolve visit assignee error:", error);
    res.status(500).json({ success: false, message: "Failed to verify visit assignment" });
  }
};

const getMyVisits = async (req, res) => {
  try {
    const visits = await Visit.find({
      assignedTo: { $in: req.visitAssignees },
    }).sort({ visitDate: 1, visitTime: 1 });
    res.status(200).json({
      success: true,
      count: visits.length,
      data: visits,
      warning: req.visitAssignmentWarning,
    });
  } catch (error) {
    console.error("Get assigned visits error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch assigned visits" });
  }
};

const requireAssignedVisit = async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid visit ID" });
  }
  try {
    const visit = await Visit.findOne({
      _id: req.params.id,
      assignedTo: { $in: req.visitAssignees },
    }).select("_id");
    if (!visit) {
      return res.status(404).json({ success: false, message: "Assigned visit not found" });
    }
    next();
  } catch (error) {
    console.error("Verify visit assignment error:", error);
    res.status(500).json({ success: false, message: "Failed to verify visit assignment" });
  }
};

const startVisit = async (req, res) => {
  try {
    const visit = await Visit.findOneAndUpdate(
      { _id: req.params.id, assignedTo: { $in: req.visitAssignees }, visitStatus: "PLANNED" },
      { $set: { visitStatus: "IN_PROGRESS" } },
      { returnDocument: "after", runValidators: true }
    );
    if (!visit) {
      return res.status(409).json({ success: false, message: "Visit is no longer planned or assigned to you. Refresh and try again." });
    }
    res.status(200).json({ success: true, visit });
  } catch (error) {
    console.error("Start visit error:", error);
    res.status(500).json({ success: false, message: "Failed to start visit" });
  }
};

const updateVisitDetails = async (req, res) => {
  try {
    const { visitStatus, followUpDate, latitude, longitude } = req.body;
    const updateData = {};
    if (visitStatus !== undefined) {
      if (!Visit.schema.path("visitStatus").enumValues.includes(visitStatus)) {
        return res.status(400).json({ success: false, message: "Invalid visit status" });
      }
      updateData.visitStatus = visitStatus;
    }
    if (followUpDate !== undefined) {
      if (followUpDate === "") {
        updateData.followUpDate = null;
      } else {
        const date = new Date(followUpDate);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(followUpDate) ||
            Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== followUpDate) {
          return res.status(400).json({ success: false, message: "Invalid follow-up date" });
        }
        updateData.followUpDate = date;
      }
    }
    if (latitude !== undefined || longitude !== undefined) {
      const lat = Number(latitude);
      const lng = Number(longitude);
      if (latitude === undefined || longitude === undefined || latitude === "" || longitude === "" ||
          !Number.isFinite(lat) || lat < -90 || lat > 90 ||
          !Number.isFinite(lng) || lng < -180 || lng > 180) {
        return res.status(400).json({ success: false, message: "Valid latitude and longitude are required" });
      }
      updateData["gpsTracking.enabled"] = true;
      updateData["gpsTracking.lastLatitude"] = lat;
      updateData["gpsTracking.lastLongitude"] = lng;
      updateData["gpsTracking.lastTrackedAt"] = new Date();
    }
    for (const field of ["meetingNotes", "productDiscussion", "orderBooking", "collectionEntry", "complaintRegistration", "remarks"]) {
      if (req.body[field] !== undefined) {
        if (typeof req.body[field] !== "string") {
          return res.status(400).json({ success: false, message: `Invalid ${field}` });
        }
        updateData[field] = req.body[field];
      }
    }
    if (req.file) updateData.visitPhoto = req.file.path;

    const visit = await Visit.findOneAndUpdate(
      { _id: req.params.id, assignedTo: { $in: req.visitAssignees } },
      { $set: updateData },
      { returnDocument: "after", runValidators: true }
    );
    if (!visit) {
      return res.status(404).json({ success: false, message: "Assigned visit not found" });
    }
    res.status(200).json({ success: true, visit });
  } catch (error) {
    console.error("Update visit details error:", error);
    res.status(500).json({ success: false, message: "Failed to save visit details" });
  }
};

module.exports = { resolveExecutive, getMyVisits, requireAssignedVisit, startVisit, updateVisitDetails };
