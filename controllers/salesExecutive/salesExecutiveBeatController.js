const mongoose = require("mongoose");
const User = require("../../models/superadmin/User");
const Visit = require("../../models/superadmin/Visit");
const Route = require("../../models/superadmin/Route");
const getVisitAssignees = require("../../utils/salesExecutiveVisitAssignees");

const parseVisitGps = (body) => {
  if ([body.latitude, body.longitude, body.accuracy].some(
    (value) => value == null || (typeof value === "string" && !value.trim())
  )) return null;
  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  const accuracy = Number(body.accuracy);
  if (
    body.latitude == null || body.longitude == null || body.accuracy == null ||
    !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
    !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
    !Number.isFinite(accuracy) || accuracy < 0 ||
    accuracy > Number(process.env.VISIT_GPS_MAX_ACCURACY_METERS || 200)
  ) return null;
  return { latitude, longitude, accuracy };
};

const parseMeeting = (body, partial = false) => {
  const meeting = {};
  const textFields = [
    "customerName", "customerMobile", "meetingNotes", "productDiscussion",
    "customerRequirements", "meetingOutcome", "remarks",
  ];
  for (const field of textFields) {
    if (body[field] === undefined) continue;
    if (typeof body[field] !== "string") return { error: `Invalid ${field}` };
    meeting[field] = body[field].trim();
  }
  if (body.meetingAt !== undefined) {
    const meetingAt = new Date(body.meetingAt);
    if (!body.meetingAt || Number.isNaN(meetingAt.getTime())) return { error: "Invalid meeting date/time" };
    meeting.meetingAt = meetingAt;
  }
  if (body.followUpDate !== undefined) {
    if (body.followUpDate === "") meeting.followUpDate = null;
    else {
      const followUpDate = new Date(body.followUpDate);
      if (Number.isNaN(followUpDate.getTime())) return { error: "Invalid follow-up date" };
      meeting.followUpDate = followUpDate;
    }
  }
  if (body.followUpRequired !== undefined) {
    if (typeof body.followUpRequired !== "boolean" &&
        !["true", "false"].includes(body.followUpRequired)) {
      return { error: "Invalid follow-up flag" };
    }
    meeting.followUpRequired = body.followUpRequired === true || body.followUpRequired === "true";
  }
  if (!partial && (!meeting.customerName || !meeting.meetingAt)) {
    return { error: "Customer name and meeting date/time are required" };
  }
  return { meeting };
};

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
    const [visits, routes] = await Promise.all([
      Visit.find({ assignedTo: { $in: req.visitAssignees } }).sort({ visitDate: 1, visitTime: 1 }),
      Route.find({ assignedTo: { $in: req.visitAssignees }, status: "ACTIVE" }).sort({ routeName: 1 }),
    ]);
    res.status(200).json({
      success: true,
      count: visits.length,
      data: visits,
      routes,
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
    const location = parseVisitGps(req.body);
    if (!location) {
      return res.status(400).json({
        success: false,
        message: `Valid visit GPS coordinates and accuracy (within ${Number(process.env.VISIT_GPS_MAX_ACCURACY_METERS || 200)} m) are required`,
      });
    }
    const startedAt = new Date();
    const visit = await Visit.findOneAndUpdate(
      {
        _id: req.params.id,
        assignedTo: { $in: req.visitAssignees },
        visitStatus: { $in: ["PLANNED", "RESCHEDULED"] },
      },
      {
        $set: {
          visitStatus: "IN_PROGRESS",
          actualCheckIn: { timestamp: startedAt, ...location },
          "gpsTracking.enabled": true,
          "gpsTracking.lastLatitude": location.latitude,
          "gpsTracking.lastLongitude": location.longitude,
          "gpsTracking.lastTrackedAt": startedAt,
        },
      },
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

const checkOutVisit = async (req, res) => {
  try {
    const location = parseVisitGps(req.body);
    if (!location) {
      return res.status(400).json({
        success: false,
        message: `Valid visit GPS coordinates and accuracy (within ${Number(process.env.VISIT_GPS_MAX_ACCURACY_METERS || 200)} m) are required`,
      });
    }

    const checkedOutAt = new Date();
    const visit = await Visit.findOne({
      _id: req.params.id,
      assignedTo: { $in: req.visitAssignees },
      visitStatus: "IN_PROGRESS",
    });
    if (!visit) {
      return res.status(409).json({
        success: false,
        message: "Visit must be checked in before it can be checked out.",
      });
    }
    const checkedInAt = new Date(visit.actualCheckIn?.timestamp);
    if (Number.isNaN(checkedInAt.getTime()) || checkedOutAt < checkedInAt) {
      return res.status(409).json({ success: false, message: "Visit check-in timestamp is invalid." });
    }

    const updatedVisit = await Visit.findOneAndUpdate(
      {
        _id: req.params.id,
        assignedTo: { $in: req.visitAssignees },
        visitStatus: "IN_PROGRESS",
        "actualCheckIn.timestamp": visit.actualCheckIn.timestamp,
      },
      {
        $set: {
          visitStatus: "COMPLETED",
          actualCheckOut: { timestamp: checkedOutAt, ...location },
          visitDurationSeconds: Math.floor((checkedOutAt.getTime() - checkedInAt.getTime()) / 1000),
          "gpsTracking.enabled": false,
          "gpsTracking.lastLatitude": location.latitude,
          "gpsTracking.lastLongitude": location.longitude,
          "gpsTracking.lastTrackedAt": checkedOutAt,
        },
      },
      { returnDocument: "after", runValidators: true }
    );
    if (!updatedVisit) {
      return res.status(409).json({ success: false, message: "Visit was already checked out. Refresh and try again." });
    }
    res.status(200).json({ success: true, visit: updatedVisit });
  } catch (error) {
    console.error("Visit check-out error:", error);
    res.status(500).json({ success: false, message: "Failed to check out of visit" });
  }
};

const updateVisitDetails = async (req, res) => {
  try {
    if (req.body.visitStatus !== undefined) {
      return res.status(400).json({
        success: false,
        message: "Visit status is controlled by check-in and check-out actions.",
      });
    }
    const { followUpDate, latitude, longitude } = req.body;
    const updateData = {};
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
      {
        _id: req.params.id,
        assignedTo: { $in: req.visitAssignees },
        visitStatus: { $in: ["IN_PROGRESS", "COMPLETED"] },
      },
      { $set: updateData },
      { returnDocument: "after", runValidators: true }
    );
    if (!visit) {
      return res.status(404).json({ success: false, message: "Assigned active or completed visit not found" });
    }
    res.status(200).json({ success: true, visit });
  } catch (error) {
    console.error("Update visit details error:", error);
    res.status(500).json({ success: false, message: "Failed to save visit details" });
  }
};

const addMeeting = async (req, res) => {
  const parsed = parseMeeting(req.body);
  if (parsed.error) return res.status(400).json({ success: false, message: parsed.error });
  try {
    const meeting = { ...parsed.meeting };
    const visit = await Visit.findOneAndUpdate(
      {
        _id: req.params.id,
        assignedTo: { $in: req.visitAssignees },
        visitStatus: "IN_PROGRESS",
      },
      { $push: { meetings: meeting } },
      { returnDocument: "after", runValidators: true }
    );
    if (!visit) return res.status(409).json({ success: false, message: "Check in to the assigned visit before adding a meeting." });
    res.status(201).json({ success: true, visit, meeting: visit.meetings[visit.meetings.length - 1] });
  } catch (error) {
    console.error("Add visit meeting error:", error);
    res.status(500).json({ success: false, message: "Failed to add customer meeting" });
  }
};

const getVisitMeetings = async (req, res) => {
  try {
    const visit = await Visit.findOne({
      _id: req.params.id,
      assignedTo: { $in: req.visitAssignees },
    }).select("meetings");
    if (!visit) return res.status(404).json({ success: false, message: "Assigned visit not found" });
    res.status(200).json({ success: true, count: visit.meetings.length, meetings: visit.meetings });
  } catch (error) {
    console.error("Get visit meetings error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch customer meetings" });
  }
};

const updateMeeting = async (req, res) => {
  const parsed = parseMeeting(req.body, true);
  if (parsed.error) return res.status(400).json({ success: false, message: parsed.error });
  if (!Object.keys(parsed.meeting).length) {
    return res.status(400).json({ success: false, message: "At least one meeting field is required" });
  }
  try {
    const update = {};
    Object.entries(parsed.meeting).forEach(([field, value]) => {
      update[`meetings.$.${field}`] = value;
    });
    const visit = await Visit.findOneAndUpdate(
      {
        _id: req.params.id,
        assignedTo: { $in: req.visitAssignees },
        "meetings._id": req.params.meetingId,
        visitStatus: { $in: ["IN_PROGRESS", "COMPLETED"] },
      },
      { $set: update },
      { returnDocument: "after", runValidators: true }
    );
    if (!visit) return res.status(404).json({ success: false, message: "Active assigned visit or meeting not found" });
    res.status(200).json({ success: true, visit });
  } catch (error) {
    console.error("Update visit meeting error:", error);
    res.status(500).json({ success: false, message: "Failed to update customer meeting" });
  }
};

module.exports = {
  resolveExecutive,
  getMyVisits,
  requireAssignedVisit,
  startVisit,
  checkOutVisit,
  updateVisitDetails,
  getVisitMeetings,
  addMeeting,
  updateMeeting,
};
