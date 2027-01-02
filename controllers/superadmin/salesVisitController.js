const mongoose = require("mongoose");
const Beat = require("../../models/superadmin/Beat");
const Territory = require("../../models/superadmin/Territory");
const Route = require("../../models/superadmin/Route");
const Visit = require("../../models/superadmin/Visit");
const User = require("../../models/superadmin/User");

const VISIT_STATUSES = ["PLANNED", "IN_PROGRESS", "COMPLETED", "MISSED", "CANCELLED", "RESCHEDULED"];
const VISIT_TYPES = ["DEALER", "PAINTER", "RETAILER"];
const RESOURCE_STATUSES = ["ACTIVE", "INACTIVE"];

const prepareResourceFields = async (body, allowedFields, requiredFields = []) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "A valid resource payload is required" };
  }
  const fields = {};
  for (const key of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(body, key)) fields[key] = body[key];
  }
  if (!Object.keys(fields).length) return { error: "At least one valid field is required" };
  for (const key of allowedFields) {
    if (requiredFields.includes(key) && (typeof fields[key] !== "string" || !fields[key].trim())) {
      return { error: `${key} is required` };
    }
    if (fields[key] !== undefined && key !== "customers" &&
        typeof fields[key] !== "string") {
      return { error: `${key} must be a string` };
    }
  }
  if (fields.status && !RESOURCE_STATUSES.includes(fields.status)) {
    return { error: "Invalid resource status" };
  }
  if (fields.customers !== undefined &&
      (!Array.isArray(fields.customers) || fields.customers.some((customer) => typeof customer !== "string"))) {
    return { error: "Customers must be a list of names" };
  }
  if (fields.assignedTo !== undefined) {
    const assignedTo = fields.assignedTo.trim();
    if (assignedTo) {
      const assignment = await resolveSalesExecutiveAssignment(assignedTo);
      if (assignment.error) return assignment;
      fields.assignedTo = assignment.assignedTo;
    } else {
      fields.assignedTo = "";
    }
  }
  return { fields };
};

const getVisitFilter = (query) => {
  const filter = {};
  if (query.visitType) {
    if (!VISIT_TYPES.includes(query.visitType)) throw Object.assign(new Error("Invalid visit type."), { statusCode: 400 });
    filter.visitType = query.visitType;
  }
  if (query.visitStatus) {
    if (!VISIT_STATUSES.includes(query.visitStatus)) throw Object.assign(new Error("Invalid visit status."), { statusCode: 400 });
    filter.visitStatus = query.visitStatus;
  }
  if (query.assignedTo) filter.assignedTo = query.assignedTo;
  if (query.territory) filter.territory = query.territory;
  if (query.beat) filter.beat = query.beat;
  if (query.route) filter.route = query.route;

  if (query.from || query.to) {
    const validDate = (value) => typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime()) &&
      new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
    if ((query.from && !validDate(query.from)) || (query.to && !validDate(query.to))) {
      const error = new Error("Dates must use YYYY-MM-DD.");
      error.statusCode = 400;
      throw error;
    }
    filter.visitDate = {};
    if (query.from) filter.visitDate.$gte = new Date(`${query.from}T00:00:00.000Z`);
    if (query.to) filter.visitDate.$lte = new Date(`${query.to}T23:59:59.999Z`);
  }
  if (query.search) {
    const search = String(query.search).trim();
    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [
        { customerName: { $regex: escapedSearch, $options: "i" } },
        { customerMobile: { $regex: escapedSearch, $options: "i" } },
        { customerId: { $regex: escapedSearch, $options: "i" } },
        { assignedTo: { $regex: escapedSearch, $options: "i" } },
      ];
    }
  }
  return filter;
};

const resolveSalesExecutiveAssignment = async (value) => {
  const assignedTo = typeof value === "string" ? value.trim() : "";
  if (!assignedTo) return { error: "A Sales Executive assignment is required" };
  const criteria = [{ userId: assignedTo }, { name: assignedTo }];
  if (mongoose.isValidObjectId(assignedTo)) criteria.push({ _id: assignedTo });
  const user = await User.findOne({
    role: "SALES_EXECUTIVE",
    $or: criteria,
  }).select("userId name");
  if (!user) return { error: "Selected Sales Executive was not found" };
  return { assignedTo: user.userId || user.name };
};

const validateVisitFields = (fields, { creating = false } = {}) => {
  if (fields.visitType !== undefined && !VISIT_TYPES.includes(fields.visitType)) return "Invalid visit type";
  if (fields.customerName !== undefined &&
      (typeof fields.customerName !== "string" || !fields.customerName.trim())) return "Customer name is required";
  if (creating && (typeof fields.customerName !== "string" || !fields.customerName.trim())) return "Customer name is required";
  if (fields.visitDate !== undefined || creating) {
    const date = new Date(fields.visitDate);
    if (!fields.visitDate || Number.isNaN(date.getTime())) return "Valid planned visit date is required";
  }
  if (fields.location !== undefined) {
    const { latitude, longitude } = fields.location || {};
    const hasLatitude = latitude != null && latitude !== "";
    const hasLongitude = longitude != null && longitude !== "";
    if (hasLatitude !== hasLongitude) return "Both customer coordinates are required";
    if (hasLatitude) {
      const lat = Number(latitude);
      const lng = Number(longitude);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
          !Number.isFinite(lng) || lng < -180 || lng > 180) return "Invalid customer coordinates";
    }
  }
  return "";
};

// =====================================================
// DASHBOARD / STATS
// =====================================================
exports.getSalesVisitDashboard = async (req, res) => {
  try {
    const today = new Date();

    const startOfDay = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate()
    );

    const endOfDay = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + 1
    );

    const [
      totalVisits,
      plannedVisits,
      inProgressVisits,
      completedVisits,
      cancelledVisits,
      missedVisits,
      totalMeetings,
      dealerVisits,
      painterVisits,
      retailerVisits,
      todayVisits,
      activeBeats,
      activeTerritories,
      activeRoutes,
    ] = await Promise.all([
      Visit.countDocuments(),

      Visit.countDocuments({
        visitStatus: "PLANNED",
      }),

      Visit.countDocuments({
        visitStatus: "IN_PROGRESS",
      }),

      Visit.countDocuments({
        visitStatus: "COMPLETED",
      }),

      Visit.countDocuments({
        visitStatus: "CANCELLED",
      }),

      Visit.countDocuments({ visitStatus: "MISSED" }),

      Visit.aggregate([
        { $group: { _id: null, count: { $sum: { $size: { $ifNull: ["$meetings", []] } } } } },
      ]),

      Visit.countDocuments({ visitType: "DEALER" }),
      Visit.countDocuments({ visitType: "PAINTER" }),
      Visit.countDocuments({ visitType: "RETAILER" }),

      Visit.countDocuments({
        visitDate: {
          $gte: startOfDay,
          $lt: endOfDay,
        },
      }),

      Beat.countDocuments({
        status: "ACTIVE",
      }),

      Territory.countDocuments({
        status: "ACTIVE",
      }),

      Route.countDocuments({
        status: "ACTIVE",
      }),
    ]);

    res.status(200).json({
      success: true,
      dashboard: {
        totalVisits,
        plannedVisits,
        inProgressVisits,
        completedVisits,
        cancelledVisits,
        missedVisits,
        totalMeetings: totalMeetings[0]?.count || 0,
        dealerVisits,
        painterVisits,
        retailerVisits,
        todayVisits,
        activeBeats,
        activeTerritories,
        activeRoutes,
      },
    });
  } catch (error) {
    console.error(
      "Get sales visit dashboard error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to fetch sales visit dashboard",
      error: error.message,
    });
  }
};


// =====================================================
// GET ALL VISITS
// =====================================================
exports.getVisits = async (req, res) => {
  try {
    const filter = getVisitFilter(req.query);
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const [visits, total] = await Promise.all([
      Visit.find(filter).sort({ visitDate: 1, visitTime: 1 }).skip((page - 1) * limit).limit(limit),
      Visit.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      count: total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      visits,
    });
  } catch (error) {
    console.error(
      "Get visits error:",
      error
    );

    res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode === 400 ? error.message : "Failed to fetch visits",
    });
  }
};


// =====================================================
// GET SINGLE VISIT
// =====================================================
exports.getVisitById = async (req, res) => {
  try {
    const visit = await Visit.findById(
      req.params.id
    );

    if (!visit) {
      return res.status(404).json({
        success: false,
        message: "Visit not found",
      });
    }

    res.status(200).json({
      success: true,
      visit,
    });
  } catch (error) {
    console.error(
      "Get visit by ID error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to fetch visit",
      error: error.message,
    });
  }
};


// =====================================================
// CREATE VISIT
// =====================================================

exports.createVisit = async (req, res) => {
  try {
    const {
      visitType,
      customerName,
      customerId,
      customerMobile,
      territory,
      beat,
      route,
      visitDate,
      visitTime,
      assignedTo,
      location,
      visitPhoto,
      meetingNotes,
      followUpDate,
      productDiscussion,
      orderBooking,
      collectionEntry,
      complaintRegistration,
      remarks,
    } = req.body;

    const validationError = validateVisitFields(req.body, { creating: true });
    if (validationError) return res.status(400).json({ success: false, message: validationError });
    const assignment = await resolveSalesExecutiveAssignment(assignedTo);
    if (assignment.error) return res.status(400).json({ success: false, message: assignment.error });

    const visit = await Visit.create({
      visitType,
      customerName,
      customerId,
      customerMobile,
      territory,
      beat,
      route,
      visitDate,
      visitTime,
      assignedTo: assignment.assignedTo,
      location,
      visitStatus: "PLANNED",
      visitPhoto,
      meetingNotes,
      followUpDate,
      productDiscussion,
      orderBooking,
      collectionEntry,
      complaintRegistration,
      remarks,
    });

    res.status(201).json({
      success: true,
      message: "Visit created successfully",
      visit,
    });
  } catch (error) {
    console.error("Create visit error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to create visit",
      error: error.message,
    });
  }
};


// =====================================================
// UPDATE VISIT
// =====================================================
exports.updateVisit = async (req, res) => {
  try {
    const allowedFields = [
      "visitType", "customerName", "customerId", "customerMobile",
      "territory", "beat", "route", "visitDate", "visitTime",
      "assignedTo", "location", "visitPhoto", "meetingNotes", "followUpDate",
      "productDiscussion", "orderBooking", "collectionEntry",
      "complaintRegistration", "remarks",
    ];
    const update = Object.fromEntries(
      Object.entries(req.body).filter(([field]) => allowedFields.includes(field))
    );
    if (!Object.keys(update).length) {
      return res.status(400).json({ success: false, message: "No editable visit fields were provided" });
    }
    const validationError = validateVisitFields(update);
    if (validationError) return res.status(400).json({ success: false, message: validationError });
    if (update.assignedTo !== undefined) {
      const assignment = await resolveSalesExecutiveAssignment(update.assignedTo);
      if (assignment.error) return res.status(400).json({ success: false, message: assignment.error });
      update.assignedTo = assignment.assignedTo;
    }
    const visit = await Visit.findOneAndUpdate(
      { _id: req.params.id, visitStatus: { $in: ["PLANNED", "RESCHEDULED"] } },
      { $set: update },
      {
        returnDocument: "after",
        runValidators: true,
      }
    );

    if (!visit) {
      return res.status(404).json({
        success: false,
        message: "Visit not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Visit updated successfully",
      visit,
    });
  } catch (error) {
    console.error(
      "Update visit error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to update visit",
      error: error.message,
    });
  }
};


// =====================================================
// DELETE VISIT
// =====================================================
exports.deleteVisit = async (req, res) => {
  try {
    const visit = await Visit.findOneAndDelete({
      _id: req.params.id,
      visitStatus: { $in: ["PLANNED", "RESCHEDULED"] },
      $or: [{ meetings: { $exists: false } }, { meetings: { $size: 0 } }],
    });

    if (!visit) {
      return res.status(404).json({
        success: false,
        message: "Only an unstarted planned visit without meetings can be deleted",
      });
    }

    res.status(200).json({
      success: true,
      message: "Visit deleted successfully",
    });
  } catch (error) {
    console.error(
      "Delete visit error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to delete visit",
      error: error.message,
    });
  }
};


// =====================================================
// UPDATE VISIT STATUS
// =====================================================
exports.updateVisitStatus = async (req, res) => {
  try {
    const { visitStatus } = req.body;
    if (!VISIT_STATUSES.includes(visitStatus)) {
      return res.status(400).json({ success: false, message: "Invalid visit status" });
    }
    if (["IN_PROGRESS", "COMPLETED"].includes(visitStatus)) {
      return res.status(400).json({
        success: false,
        message: "Visit check-in and check-out must be recorded using the assigned executive visit actions.",
      });
    }

    const visit = await Visit.findOneAndUpdate(
      { _id: req.params.id, visitStatus: { $in: ["PLANNED", "RESCHEDULED"] } },
      { $set: { visitStatus } },
      {
        returnDocument: "after",
        runValidators: true,
      }
    );

    if (!visit) {
      return res.status(404).json({
        success: false,
        message: "Visit not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Visit status updated successfully",
      visit,
    });
  } catch (error) {
    console.error(
      "Update visit status error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to update visit status",
      error: error.message,
    });
  }
};


// =====================================================
// UPDATE GPS LOCATION
// =====================================================
exports.updateGPSLocation = async (req, res) => {
  try {
    const {
      latitude,
      longitude,
    } = req.body;

    const visit = await Visit.findByIdAndUpdate(
      req.params.id,
      {
        "location.latitude": latitude,
        "location.longitude": longitude,

        "gpsTracking.enabled": true,
        "gpsTracking.lastLatitude": latitude,
        "gpsTracking.lastLongitude": longitude,
        "gpsTracking.lastTrackedAt": new Date(),
      },
      {
        returnDocument: "after",
        runValidators: true,
      }
    );

    if (!visit) {
      return res.status(404).json({
        success: false,
        message: "Visit not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "GPS location updated successfully",
      visit,
    });
  } catch (error) {
    console.error(
      "Update GPS location error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to update GPS location",
      error: error.message,
    });
  }
};


// =====================================================
// CREATE BEAT
// =====================================================
exports.createBeat = async (req, res) => {
  try {
    const prepared = await prepareResourceFields(req.body, [
      "beatName", "territory", "assignedTo", "customers", "status",
    ], ["beatName", "territory"]);
    if (prepared.error) return res.status(400).json({ success: false, message: prepared.error });
    const beat = await Beat.create(prepared.fields);

    res.status(201).json({
      success: true,
      message: "Beat created successfully",
      beat,
    });
  } catch (error) {
    console.error(
      "Create beat error:",
      error
    );

    res.status(error.name === "ValidationError" ? 400 : 500).json({
      success: false,
      message: "Failed to create beat",
      error: error.message,
    });
  }
};


// =====================================================
// GET BEATS
// =====================================================
exports.getBeats = async (req, res) => {
  try {
    const beats = await Beat.find()
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: beats.length,
      beats,
    });
  } catch (error) {
    console.error(
      "Get beats error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to fetch beats",
      error: error.message,
    });
  }
};


// =====================================================
// UPDATE BEAT
// =====================================================
exports.updateBeat = async (req, res) => {
  try {
    const prepared = await prepareResourceFields(req.body, [
      "beatName", "territory", "assignedTo", "customers", "status",
    ]);
    if (prepared.error) return res.status(400).json({ success: false, message: prepared.error });
    const beat = await Beat.findByIdAndUpdate(
      req.params.id,
      { $set: prepared.fields },
      {
        returnDocument: "after",
        runValidators: true,
      }
    );

    if (!beat) {
      return res.status(404).json({
        success: false,
        message: "Beat not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Beat updated successfully",
      beat,
    });
  } catch (error) {
    console.error(
      "Update beat error:",
      error
    );

    res.status(error.name === "ValidationError" ? 400 : 500).json({
      success: false,
      message: "Failed to update beat",
      error: error.message,
    });
  }
};


// =====================================================
// CREATE TERRITORY
// =====================================================
exports.createTerritory = async (req, res) => {
  try {
    const prepared = await prepareResourceFields(req.body, [
      "territoryName", "area", "assignedTo", "status",
    ], ["territoryName"]);
    if (prepared.error) return res.status(400).json({ success: false, message: prepared.error });
    const territory = await Territory.create(prepared.fields);

    res.status(201).json({
      success: true,
      message: "Territory created successfully",
      territory,
    });
  } catch (error) {
    console.error(
      "Create territory error:",
      error
    );

    res.status(error.name === "ValidationError" ? 400 : 500).json({
      success: false,
      message: "Failed to create territory",
      error: error.message,
    });
  }
};


// =====================================================
// GET TERRITORIES
// =====================================================
exports.getTerritories = async (req, res) => {
  try {
    const territories =
      await Territory.find()
        .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: territories.length,
      territories,
    });
  } catch (error) {
    console.error(
      "Get territories error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to fetch territories",
      error: error.message,
    });
  }
};


// =====================================================
// UPDATE TERRITORY
// =====================================================
exports.updateTerritory = async (req, res) => {
  try {
    const prepared = await prepareResourceFields(req.body, [
      "territoryName", "area", "assignedTo", "status",
    ]);
    if (prepared.error) return res.status(400).json({ success: false, message: prepared.error });
    const territory =
      await Territory.findByIdAndUpdate(
        req.params.id,
        { $set: prepared.fields },
        {
          returnDocument: "after",
          runValidators: true,
        }
      );

    if (!territory) {
      return res.status(404).json({
        success: false,
        message: "Territory not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Territory updated successfully",
      territory,
    });
  } catch (error) {
    console.error(
      "Update territory error:",
      error
    );

    res.status(error.name === "ValidationError" ? 400 : 500).json({
      success: false,
      message: "Failed to update territory",
      error: error.message,
    });
  }
};


// =====================================================
// CREATE ROUTE
// =====================================================
exports.createRoute = async (req, res) => {
  try {
    const prepared = await prepareResourceFields(req.body, [
      "routeName", "territory", "beat", "assignedTo", "routeDetails", "status",
    ], ["routeName", "territory"]);
    if (prepared.error) return res.status(400).json({ success: false, message: prepared.error });
    const route = await Route.create(prepared.fields);

    res.status(201).json({
      success: true,
      message: "Route created successfully",
      route,
    });
  } catch (error) {
    console.error(
      "Create route error:",
      error
    );

    res.status(error.name === "ValidationError" ? 400 : 500).json({
      success: false,
      message: "Failed to create route",
      error: error.message,
    });
  }
};


// =====================================================
// GET ROUTES
// =====================================================
exports.getRoutes = async (req, res) => {
  try {
    const routes =
      await Route.find()
        .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: routes.length,
      routes,
    });
  } catch (error) {
    console.error(
      "Get routes error:",
      error
    );

    res.status(500).json({
      success: false,
      message: "Failed to fetch routes",
      error: error.message,
    });
  }
};


// =====================================================
// UPDATE ROUTE
// =====================================================
exports.updateRoute = async (req, res) => {
  try {
    const prepared = await prepareResourceFields(req.body, [
      "routeName", "territory", "beat", "assignedTo", "routeDetails", "status",
    ]);
    if (prepared.error) return res.status(400).json({ success: false, message: prepared.error });
    const route =
      await Route.findByIdAndUpdate(
        req.params.id,
        { $set: prepared.fields },
        {
          returnDocument: "after",
          runValidators: true,
        }
      );

    if (!route) {
      return res.status(404).json({
        success: false,
        message: "Route not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Route updated successfully",
      route,
    });
  } catch (error) {
    console.error(
      "Update route error:",
      error
    );

    res.status(error.name === "ValidationError" ? 400 : 500).json({
      success: false,
      message: "Failed to update route",
      error: error.message,
    });
  }
};


// =====================================================
// GET VISIT HISTORY
// =====================================================
exports.getVisitHistory = async (req, res) => {
  try {
    const filter = getVisitFilter({ ...req.query, visitStatus: req.query.visitStatus || "COMPLETED" });
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const [visits, total] = await Promise.all([
      Visit.find(filter).sort({ visitDate: -1 }).skip((page - 1) * limit).limit(limit),
      Visit.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      count: total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      visits,
    });
  } catch (error) {
    console.error(
      "Get visit history error:",
      error
    );

    res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode === 400 ? error.message : "Failed to fetch visit history",
    });
  }
};

exports.getVisitReport = async (req, res) => {
  try {
    const match = getVisitFilter(req.query);
    const [summary, byDate, byExecutive] = await Promise.all([
      Visit.aggregate([
        { $match: match },
        {
          $group: {
            _id: null,
            totalPlanned: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ["$visitStatus", "COMPLETED"] }, 1, 0] } },
            pending: { $sum: { $cond: [{ $in: ["$visitStatus", ["PLANNED", "IN_PROGRESS", "RESCHEDULED"]] }, 1, 0] } },
            missed: { $sum: { $cond: [{ $eq: ["$visitStatus", "MISSED"] }, 1, 0] } },
            dealer: { $sum: { $cond: [{ $eq: ["$visitType", "DEALER"] }, 1, 0] } },
            painter: { $sum: { $cond: [{ $eq: ["$visitType", "PAINTER"] }, 1, 0] } },
            retailer: { $sum: { $cond: [{ $eq: ["$visitType", "RETAILER"] }, 1, 0] } },
            meetings: { $sum: { $size: { $ifNull: ["$meetings", []] } } },
          },
        },
      ]),
      Visit.aggregate([
        { $match: match },
        {
          $group: {
            _id: { date: "$visitDate", executive: "$assignedTo" },
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ["$visitStatus", "COMPLETED"] }, 1, 0] } },
            pending: { $sum: { $cond: [{ $in: ["$visitStatus", ["PLANNED", "IN_PROGRESS", "RESCHEDULED"]] }, 1, 0] } },
            missed: { $sum: { $cond: [{ $eq: ["$visitStatus", "MISSED"] }, 1, 0] } },
            meetings: { $sum: { $size: { $ifNull: ["$meetings", []] } } },
          },
        },
        { $sort: { "_id.date": 1, "_id.executive": 1 } },
      ]),
      Visit.aggregate([
        { $match: match },
        {
          $group: {
            _id: "$assignedTo",
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ["$visitStatus", "COMPLETED"] }, 1, 0] } },
            pending: { $sum: { $cond: [{ $in: ["$visitStatus", ["PLANNED", "IN_PROGRESS", "RESCHEDULED"]] }, 1, 0] } },
            missed: { $sum: { $cond: [{ $eq: ["$visitStatus", "MISSED"] }, 1, 0] } },
            meetings: { $sum: { $size: { $ifNull: ["$meetings", []] } } },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    const result = summary[0] || {
      totalPlanned: 0, completed: 0, pending: 0, missed: 0,
      dealer: 0, painter: 0, retailer: 0, meetings: 0,
    };
    result.totalAssignedVisits = result.totalPlanned;
    result.completionPercentage = result.totalPlanned
      ? Number(((result.completed / result.totalPlanned) * 100).toFixed(2))
      : 0;
    res.status(200).json({ success: true, summary: result, byDate, byExecutive });
  } catch (error) {
    console.error("Get visit report error:", error);
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode === 400 ? error.message : "Failed to fetch visit report",
    });
  }
};

exports.deleteMeeting = async (req, res) => {
  try {
    const visit = await Visit.findOneAndUpdate(
      { _id: req.params.id, "meetings._id": req.params.meetingId },
      { $pull: { meetings: { _id: req.params.meetingId } } },
      { returnDocument: "after" }
    );
    if (!visit) return res.status(404).json({ success: false, message: "Visit or meeting not found" });
    res.status(200).json({ success: true, visit });
  } catch (error) {
    console.error("Delete meeting error:", error);
    res.status(500).json({ success: false, message: "Failed to delete meeting" });
  }
};

// =====================================================
// DELETE BEAT
// =====================================================
exports.deleteBeat = async (req, res) => {
  try {
    const beat = await Beat.findByIdAndDelete(req.params.id);

    if (!beat) {
      return res.status(404).json({
        success: false,
        message: "Beat not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Beat deleted successfully",
    });
  } catch (error) {
    console.error("Delete beat error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to delete beat",
      error: error.message,
    });
  }
};


// =====================================================
// DELETE TERRITORY
// =====================================================
exports.deleteTerritory = async (req, res) => {
  try {
    const territory = await Territory.findByIdAndDelete(
      req.params.id
    );

    if (!territory) {
      return res.status(404).json({
        success: false,
        message: "Territory not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Territory deleted successfully",
    });
  } catch (error) {
    console.error("Delete territory error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to delete territory",
      error: error.message,
    });
  }
};


// =====================================================
// DELETE ROUTE
// =====================================================
exports.deleteRoute = async (req, res) => {
  try {
    const route = await Route.findByIdAndDelete(
      req.params.id
    );

    if (!route) {
      return res.status(404).json({
        success: false,
        message: "Route not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Route deleted successfully",
    });
  } catch (error) {
    console.error("Delete route error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to delete route",
      error: error.message,
    });
  }
};

// =====================================================
// UPDATE DURING VISIT DETAILS
// =====================================================

exports.updateVisitDetails = async (req, res) => {
  try {
    const {
      latitude,
      longitude,
      meetingNotes,
      followUpDate,
      productDiscussion,
      orderBooking,
      collectionEntry,
      complaintRegistration,
      remarks,
    } = req.body;

    const updateData = {};

    if (latitude !== undefined && latitude !== "") {
      updateData["location.latitude"] = Number(latitude);
      updateData["gpsTracking.lastLatitude"] = Number(latitude);
    }

    if (longitude !== undefined && longitude !== "") {
      updateData["location.longitude"] = Number(longitude);
      updateData["gpsTracking.lastLongitude"] = Number(longitude);
    }

    if (latitude !== undefined || longitude !== undefined) {
      updateData["gpsTracking.enabled"] = true;
      updateData["gpsTracking.lastTrackedAt"] = new Date();
    }

    if (meetingNotes !== undefined) {
      updateData.meetingNotes = meetingNotes;
    }

    if (followUpDate !== undefined && followUpDate !== "") {
      updateData.followUpDate = followUpDate;
    }

    if (productDiscussion !== undefined) {
      updateData.productDiscussion = productDiscussion;
    }

    if (orderBooking !== undefined) {
      updateData.orderBooking = orderBooking;
    }

    if (collectionEntry !== undefined) {
      updateData.collectionEntry = collectionEntry;
    }

    if (complaintRegistration !== undefined) {
      updateData.complaintRegistration = complaintRegistration;
    }

    if (remarks !== undefined) {
      updateData.remarks = remarks;
    }

    if (req.file) {
      updateData.visitPhoto = req.file.path;
    }

    const visit = await Visit.findByIdAndUpdate(
      req.params.id,
      { $set: updateData },
      {
        returnDocument: "after",
        runValidators: true,
      }
    );

    if (!visit) {
      return res.status(404).json({
        success: false,
        message: "Visit not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Visit details updated successfully",
      visit,
    });
  } catch (error) {
    console.error("Update visit details error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to update visit details",
      error: error.message,
    });
  }
};