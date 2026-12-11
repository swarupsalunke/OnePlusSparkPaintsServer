const mongoose = require("mongoose");
const recordUserActivity = require("../../utils/recordUserActivity");
const SalesExecutiveLead = require("../../models/salesExecutive/SalesExecutiveLead");

const getExecutiveId = (req, res) => {
  const executiveId = req.user?.userId;
  if (!mongoose.isValidObjectId(executiveId)) {
    res.status(401).json({
      success: false,
      message: "Sales Executive authentication required",
    });
    return null;
  }
  return executiveId;
};

const isValidLeadId = (id) => mongoose.isValidObjectId(id);
const getErrorStatus = (error) =>
  ["ValidationError", "CastError"].includes(error.name) ? 400 : 500;

const createLead = async (req, res) => {
  const executiveId = getExecutiveId(req, res);
  if (!executiveId) return;

  try {
    const {
      customerName,
      contactDetails,
      businessType,
      address,
      city,
      state,
      pinCode,
      productInterest,
      estimatedBusiness,
      source,
      remarks,
      status,
    } = req.body || {};

    if (
      !customerName ||
      !contactDetails ||
      !businessType ||
      !address ||
      !productInterest ||
      estimatedBusiness === undefined ||
      estimatedBusiness === null ||
      estimatedBusiness === "" ||
      !Number.isFinite(Number(estimatedBusiness)) ||
      Number(estimatedBusiness) < 0 ||
      !source
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide all required lead information",
      });
    }

    const lead = await SalesExecutiveLead.create({
      customerName,
      contactDetails,
      businessType,
      address,
      city,
      state,
      pinCode,
      productInterest,
      estimatedBusiness,
      source,
      remarks,
      status,
      assignedTo: executiveId,
    });

    await recordUserActivity({
      userId: executiveId,
      role: "SALES_EXECUTIVE",
      activityType: "SALES_LEAD_CREATE",
      referenceId: lead._id,
      metadata: {
        customerName: lead.customerName,
        businessType: lead.businessType,
        estimatedBusiness: lead.estimatedBusiness,
      },
    });

    return res.status(201).json({
      success: true,
      message: "Sales Executive lead created successfully",
      lead,
    });
  } catch (error) {
    return res.status(getErrorStatus(error)).json({
      success: false,
      message: error.message,
    });
  }
};

const getAllLeads = async (req, res) => {
  const executiveId = getExecutiveId(req, res);
  if (!executiveId) return;

  try {
    const leads = await SalesExecutiveLead.find({ assignedTo: executiveId })
      .populate("assignedTo", "name email role")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: leads.length,
      leads,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

const getLeadById = async (req, res) => {
  const executiveId = getExecutiveId(req, res);
  if (!executiveId) return;
  if (!isValidLeadId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid lead ID" });
  }

  try {
    const lead = await SalesExecutiveLead.findOne({
      _id: req.params.id,
      assignedTo: executiveId,
    }).populate("assignedTo", "name email role");

    if (!lead) {
      return res.status(404).json({
        success: false,
        message: "Lead not found",
      });
    }

    return res.status(200).json({
      success: true,
      lead,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

const updateLead = async (req, res) => {
  const executiveId = getExecutiveId(req, res);
  if (!executiveId) return;
  if (!isValidLeadId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid lead ID" });
  }
  const body = req.body || {};
  if (Object.prototype.hasOwnProperty.call(body, "assignedTo")) {
    return res.status(400).json({
      success: false,
      message: "Lead assignment cannot be changed by sales executives",
    });
  }

  try {
    const allowedFields = [
      "customerName",
      "contactDetails",
      "businessType",
      "address",
      "city",
      "state",
      "pinCode",
      "productInterest",
      "estimatedBusiness",
      "source",
      "remarks",
      "status",
    ];
    const updates = {};

    allowedFields.forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(body, field)) {
        updates[field] = body[field];
      }
    });

    const lead = await SalesExecutiveLead.findOneAndUpdate(
      { _id: req.params.id, assignedTo: executiveId },
      { $set: updates },
      { new: true, runValidators: true }
    ).populate("assignedTo", "name email role");

    if (!lead) {
      return res.status(404).json({
        success: false,
        message: "Lead not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Lead updated successfully",
      lead,
    });
  } catch (error) {
    return res.status(getErrorStatus(error)).json({
      success: false,
      message: error.message,
    });
  }
};

const deleteLead = async (req, res) => {
  const executiveId = getExecutiveId(req, res);
  if (!executiveId) return;
  if (!isValidLeadId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid lead ID" });
  }

  try {
    const lead = await SalesExecutiveLead.findOneAndDelete({
      _id: req.params.id,
      assignedTo: executiveId,
    });

    if (!lead) {
      return res.status(404).json({
        success: false,
        message: "Lead not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Lead deleted successfully",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

module.exports = {
  createLead,
  getAllLeads,
  getLeadById,
  updateLead,
  deleteLead,
};
