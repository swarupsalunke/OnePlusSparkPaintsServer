const mongoose = require("mongoose");
const DealerComplaint = require("../../models/dealer/DealerComplaint");

const getDealerId = (user) => user?._id || user?.id || user?.userId;

const parseDateFilter = (value, endOfDay = false) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const isoDate = `${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`;
  const date = new Date(isoDate);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return null;
  }

  return date;
};

const createComplaint = async (req, res) => {
  try {
    const dealerId = getDealerId(req.user);

    if (!mongoose.isValidObjectId(dealerId)) {
      return res.status(401).json({
        success: false,
        message: "Dealer authentication required",
      });
    }

    const { complaintType, subject, description } = req.body;

    if (
      !["PRODUCT", "SERVICE", "DELIVERY", "PAYMENT"].includes(complaintType) ||
      typeof subject !== "string" ||
      !subject.trim() ||
      typeof description !== "string" ||
      !description.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid complaint type, subject and description are required",
      });
    }

    const complaintId = `CMP-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const complaint = await DealerComplaint.create({
      complaintId,
      dealer: dealerId,
      complaintType,
      subject,
      description,
      images: req.files?.images?.map((file) => file.path) || [],
      documents: req.files?.documents?.map((file) => file.path) || [],
    });

    res.status(201).json({
      success: true,
      message: "Complaint raised successfully",
      complaint,
    });
  } catch (error) {
    console.error("Create complaint error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to raise complaint",
      error: error.message,
    });
  }
};

const getDealerComplaints = async (req, res) => {
  try {
    const dealerId = getDealerId(req.user);

    if (!mongoose.isValidObjectId(dealerId)) {
      return res.status(401).json({
        success: false,
        message: "Dealer authentication required",
      });
    }

    const { search, fromDate, toDate, complaintType, status } = req.query;

    if (search !== undefined && (typeof search !== "string" || search.length > 100)) {
      return res.status(400).json({
        success: false,
        message: "Search must be 100 characters or fewer",
      });
    }

    const allowedTypes = ["PRODUCT", "SERVICE", "DELIVERY", "PAYMENT"];
    if (complaintType && !allowedTypes.includes(complaintType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid complaint type",
      });
    }

    if (status !== undefined && (typeof status !== "string" || status.length > 30)) {
      return res.status(400).json({
        success: false,
        message: "Invalid complaint status",
      });
    }

    const filter = {
      dealer: dealerId,
    };

    if (search?.trim()) {
      const escapedSearch = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [
        { complaintId: { $regex: escapedSearch, $options: "i" } },
        { subject: { $regex: escapedSearch, $options: "i" } },
        { description: { $regex: escapedSearch, $options: "i" } },
        { complaintType: { $regex: escapedSearch, $options: "i" } },
      ];
    }

    if (complaintType) filter.complaintType = complaintType;
    if (status) filter.status = status;

    if (fromDate || toDate) {
      filter.createdAt = {};

      if (fromDate) {
        const startDate = parseDateFilter(fromDate);
        if (!startDate) {
          return res.status(400).json({
            success: false,
            message: "Invalid From Date",
          });
        }
        filter.createdAt.$gte = startDate;
      }

      if (toDate) {
        const endDate = parseDateFilter(toDate, true);
        if (!endDate) {
          return res.status(400).json({
            success: false,
            message: "Invalid To Date",
          });
        }
        filter.createdAt.$lte = endDate;
      }

      if (
        filter.createdAt.$gte &&
        filter.createdAt.$lte &&
        filter.createdAt.$gte > filter.createdAt.$lte
      ) {
        return res.status(400).json({
          success: false,
          message: "From Date must be on or before To Date",
        });
      }
    }

    const complaints = await DealerComplaint.find(filter)
      .sort({ createdAt: -1 })
      .populate("dealer", "name email mobile");

    res.status(200).json({
      success: true,
      count: complaints.length,
      complaints,
    });
  } catch (error) {
    console.error("Get complaints error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch complaints",
      error: error.message,
    });
  }
};

const getComplaintById = async (req, res) => {
  try {
    const dealerId = getDealerId(req.user);

    if (!mongoose.isValidObjectId(dealerId)) {
      return res.status(401).json({
        success: false,
        message: "Dealer authentication required",
      });
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid complaint ID",
      });
    }

    const complaint = await DealerComplaint.findOne({
      _id: req.params.id,
      dealer: dealerId,
    }).populate("dealer", "name email mobile");

    if (!complaint) {
      return res.status(404).json({
        success: false,
        message: "Complaint not found",
      });
    }

    res.status(200).json({
      success: true,
      complaint,
    });
  } catch (error) {
    console.error("Get complaint details error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch complaint details",
      error: error.message,
    });
  }
};

module.exports = {
  createComplaint,
  getDealerComplaints,
  getComplaintById,
};