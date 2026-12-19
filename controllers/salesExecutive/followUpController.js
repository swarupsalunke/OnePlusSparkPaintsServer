const mongoose = require("mongoose");
const FollowUp = require("../../models/salesExecutive/followUpModel");
const recordUserActivity = require("../../utils/recordUserActivity");

const fields = [
  "customerType", "customerName", "phone", "reason", "followUpDate",
  "followUpTime", "notes", "status", "nextFollowUpDate",
];

const executiveId = (req, res) => {
  const id = req.user?.userId || req.user?._id || req.user?.id;
  if (!mongoose.isValidObjectId(id)) {
    res.status(401).json({ success: false, message: "Valid Sales Executive authentication is required" });
    return null;
  }
  return id;
};

const isDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const validateData = (body, existing = {}) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Invalid follow-up data" };
  }
  const data = {};
  for (const field of fields) {
    const value = body[field] === undefined ? existing[field] : body[field];
    if (value != null && typeof value !== "string") {
      return { error: `Invalid ${field}` };
    }
    data[field] = (value ?? "").trim();
  }
  if (!data.status) data.status = "Pending";
  if (!data.customerName) return { error: "Customer name is required" };
  for (const field of ["customerType", "reason", "status"]) {
    if (!FollowUp.schema.path(field).enumValues.includes(data[field])) {
      return { error: `Invalid ${field}` };
    }
  }
  if (!isDate(data.followUpDate)) return { error: "Enter a valid follow-up date" };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(data.followUpTime)) {
    return { error: "Enter a valid follow-up time" };
  }
  if (data.nextFollowUpDate && !isDate(data.nextFollowUpDate)) {
    return { error: "Enter a valid next follow-up date" };
  }
  if (data.status === "Rescheduled" && !data.nextFollowUpDate) {
    return { error: "Next follow-up date is required when rescheduling" };
  }
  if (data.nextFollowUpDate && data.nextFollowUpDate < data.followUpDate) {
    return { error: "Next follow-up date cannot be earlier than the current follow-up date" };
  }
  return { data };
};

const findOwned = async (req, res, id) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    res.status(400).json({ success: false, message: "Invalid follow-up ID" });
    return null;
  }
  const followUp = await FollowUp.findOne({ _id: req.params.id, salesExecutiveId: id });
  if (!followUp) res.status(404).json({ success: false, message: "Follow-up not found" });
  return followUp;
};

const handleError = (res, error, action) => {
  console.error(`${action} follow-up error:`, error);
  if (error.name === "VersionError") {
    return res.status(409).json({ success: false, message: "Follow-up changed. Refresh and try again." });
  }
  if (error.name === "ValidationError" || error.name === "CastError") {
    return res.status(400).json({ success: false, message: error.message });
  }
  return res.status(500).json({ success: false, message: `Failed to ${action.toLowerCase()} follow-up` });
};

exports.createFollowUp = async (req, res) => {
  const id = executiveId(req, res);
  if (!id) return;
  const result = validateData(req.body);
  if (result.error) return res.status(400).json({ success: false, message: result.error });
  if (result.data.customerType === "Painter") {
    return res.status(400).json({
      success: false,
      message: "Painter follow-ups must be recorded from the linked Painter profile in Painter CRM",
    });
  }
  try {
    const followUp = await FollowUp.create({ ...result.data, salesExecutiveId: id });
    await recordUserActivity({
      userId: id, role: "SALES_EXECUTIVE", activityType: "SALES_FOLLOWUP_CREATE",
      referenceId: followUp._id,
      metadata: { customerName: followUp.customerName, customerType: followUp.customerType, reason: followUp.reason, status: followUp.status },
    });
    return res.status(201).json({ success: true, message: "Follow-up created successfully", followUp });
  } catch (error) {
    return handleError(res, error, "Create");
  }
};

exports.getFollowUps = async (req, res) => {
  const id = executiveId(req, res);
  if (!id) return;
  try {
    const followUps = await FollowUp.find({ salesExecutiveId: id }).sort({
      followUpDate: 1, followUpTime: 1, createdAt: -1,
    });
    return res.status(200).json({ success: true, count: followUps.length, followUps });
  } catch (error) {
    return handleError(res, error, "Fetch");
  }
};

exports.getFollowUpById = async (req, res) => {
  const id = executiveId(req, res);
  if (!id) return;
  try {
    const followUp = await findOwned(req, res, id);
    if (!followUp) return;
    return res.status(200).json({ success: true, followUp });
  } catch (error) {
    return handleError(res, error, "Fetch");
  }
};

const update = async (req, res, statusOnly) => {
  const id = executiveId(req, res);
  if (!id) return;
  if (statusOnly && (!req.body || !["Pending", "Completed", "Rescheduled"].includes(req.body.status))) {
    return res.status(400).json({ success: false, message: "Invalid follow-up status" });
  }
  try {
    const followUp = await findOwned(req, res, id);
    if (!followUp) return;
    if (followUp.customerType === "Painter") {
      return res.status(400).json({
        success: false,
        message: "Legacy Painter follow-ups are read-only; record new activity in Painter CRM",
      });
    }
    const body = statusOnly
      ? { status: req.body.status, ...(req.body.nextFollowUpDate !== undefined ? { nextFollowUpDate: req.body.nextFollowUpDate } : {}) }
      : req.body;
    const result = validateData(body, followUp);
    if (result.error) return res.status(400).json({ success: false, message: result.error });
    Object.assign(followUp, result.data);
    await followUp.save();
    await recordUserActivity({
      userId: id, role: "SALES_EXECUTIVE",
      activityType: statusOnly ? "SALES_FOLLOWUP_STATUS_UPDATE" : "SALES_FOLLOWUP_UPDATE",
      referenceId: followUp._id,
      metadata: { customerName: followUp.customerName, status: followUp.status, nextFollowUpDate: followUp.nextFollowUpDate },
    });
    return res.status(200).json({ success: true, message: "Follow-up updated successfully", followUp });
  } catch (error) {
    return handleError(res, error, "Update");
  }
};

exports.updateFollowUp = (req, res) => update(req, res, false);
exports.updateFollowUpStatus = (req, res) => update(req, res, true);

exports.deleteFollowUp = async (req, res) => {
  const id = executiveId(req, res);
  if (!id) return;
  try {
    const followUp = await findOwned(req, res, id);
    if (!followUp) return;
    if (followUp.customerType === "Painter") {
      return res.status(400).json({
        success: false,
        message: "Legacy Painter follow-ups are read-only; record new activity in Painter CRM",
      });
    }
    await followUp.deleteOne();
    return res.status(200).json({ success: true, message: "Follow-up deleted successfully" });
  } catch (error) {
    return handleError(res, error, "Delete");
  }
};
