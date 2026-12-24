const Feedback = require("../../models/superadmin/feedbackModel");
const PainterFeedback = require("../../models/painter/PainterFeedback");
const PainterVoiceImage = require("../../models/painter/PainterVoiceImage");
const PainterVoiceVideo = require("../../models/painter/PainterVoiceVideo");
require("../../models/superadmin/User");

const painterSubmissionModels = {
  feedback: PainterFeedback,
  images: PainterVoiceImage,
  video: PainterVoiceVideo,
};

exports.getPainterSubmissions = async (req, res) => {
  try {
    const groups = await Promise.all(
      Object.entries(painterSubmissionModels).map(async ([source, model]) => {
        const records = await model.find()
          .populate("painter", "name city branch")
          .lean();
        return records.map((record) => ({
          _id: record._id,
          source,
          title: record.title,
          feedbackType: source === "feedback"
            ? (record.feedbackType === "COMPLAINT"
                ? "NEGATIVE"
                : ["SUGGESTION", "PRODUCT_FEEDBACK", "SERVICE_FEEDBACK"].includes(record.feedbackType)
                  ? "POSITIVE"
                  : record.feedbackType)
            : source.toUpperCase(),
          description: record.description || "",
          painter: record.painter?.name || "Unknown painter",
          location: record.painter?.branch || record.painter?.city || "",
          status: record.status,
          createdAt: record.createdAt,
          attachments: source === "feedback" ? record.attachments : source === "images" ? record.images : [record.video],
        }));
      })
    );
    res.json({ success: true, submissions: groups.flat().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)) });
  } catch (error) {
    console.error("Get painter submissions error:", error);
    res.status(500).json({ success: false, message: "Failed to load painter submissions" });
  }
};

exports.updatePainterSubmissionStatus = async (req, res) => {
  try {
    const model = Object.hasOwn(painterSubmissionModels, req.params.source)
      ? painterSubmissionModels[req.params.source] : null;
    if (!model || !require("mongoose").isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid submission" });
    }
    if (!["OPEN", "ASSIGNED", "UNDER_REVIEW", "RESOLVED", "CLOSED"].includes(req.body.status)) {
      return res.status(400).json({ success: false, message: "Invalid status" });
    }
    const submission = await model.findByIdAndUpdate(
      req.params.id, { status: req.body.status }, { returnDocument: "after", runValidators: true }
    );
    if (!submission) return res.status(404).json({ success: false, message: "Submission not found" });
    res.json({ success: true, submission });
  } catch (error) {
    console.error("Update painter submission status error:", error);
    res.status(500).json({ success: false, message: "Failed to update submission status" });
  }
};

// Create Feedback
exports.createFeedback = async (req, res) => {
  try {
    let { title, feedbackType, description, painter, location, priority } =
      req.body;

    if (["COMPLAINT"].includes(feedbackType)) feedbackType = "NEGATIVE";
    if (["SUGGESTION", "PRODUCT_FEEDBACK", "SERVICE_FEEDBACK"].includes(feedbackType)) feedbackType = "POSITIVE";

    if (!["POSITIVE", "NEGATIVE"].includes(feedbackType)) {
      return res.status(400).json({
        success: false,
        message: "Feedback type must be Positive or Negative",
      });
    }

    const feedback = await Feedback.create({
      title,
      feedbackType,
      description,
      painter,
      location,
      priority,
      image: req.files?.image?.[0]?.path || "",
      audio: req.files?.audio?.[0]?.path || "",
      video: req.files?.video?.[0]?.path || "",
    });

    res.status(201).json({
      success: true,
      message: "Feedback created successfully",
      feedback,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// Get All Feedback
exports.getAllFeedback = async (req, res) => {
  try {
    const {
      feedbackType,
      status,
      painter,
      location,
      search,
      startDate,
      endDate,
    } = req.query;

    const filter = {};

    if (feedbackType) {
      filter.feedbackType = feedbackType;
    }

    if (status) {
      filter.status = status;
    }

    if (painter) {
      filter.painter = { $regex: painter, $options: "i" };
    }

    if (location) {
      filter.location = { $regex: location, $options: "i" };
    }

    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: "i" } },
        { description: { $regex: search, $options: "i" } },
        { painter: { $regex: search, $options: "i" } },
      ];
    }

    if (startDate || endDate) {
      filter.createdAt = {};

      if (startDate) {
        filter.createdAt.$gte = new Date(startDate);
      }

      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        filter.createdAt.$lte = end;
      }
    }

    const feedbacks = await Feedback.find(filter).sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: feedbacks.length,
      feedbacks,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// Get Single Feedback
exports.getFeedbackById = async (req, res) => {
  try {
    const feedback = await Feedback.findById(req.params.id);

    if (!feedback) {
      return res.status(404).json({
        success: false,
        message: "Feedback not found",
      });
    }

    res.status(200).json({
      success: true,
      feedback,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// Update Feedback
exports.updateFeedback = async (req, res) => {
  try {
    const updates = { ...req.body };
    if (updates.feedbackType === "COMPLAINT") updates.feedbackType = "NEGATIVE";
    if (["SUGGESTION", "PRODUCT_FEEDBACK", "SERVICE_FEEDBACK"].includes(updates.feedbackType)) {
      updates.feedbackType = "POSITIVE";
    }
    for (const field of ["image", "audio", "video"]) {
      if (req.files?.[field]?.[0]) updates[field] = req.files[field][0].path;
    }
    const feedback = await Feedback.findByIdAndUpdate(
      req.params.id,
      updates,
      {
        returnDocument: "after",
        runValidators: true,
      }
    );

    if (!feedback) {
      return res.status(404).json({
        success: false,
        message: "Feedback not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Feedback updated successfully",
      feedback,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// Update Feedback Status
exports.updateFeedbackStatus = async (req, res) => {
  try {
    const { status } = req.body;

    const feedback = await Feedback.findByIdAndUpdate(
      req.params.id,
      { status },
      {
        returnDocument: "after",
        runValidators: true,
      }
    );

    if (!feedback) {
      return res.status(404).json({
        success: false,
        message: "Feedback not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Feedback status updated successfully",
      feedback,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// Delete Feedback
exports.deleteFeedback = async (req, res) => {
  try {
    const feedback = await Feedback.findByIdAndDelete(req.params.id);

    if (!feedback) {
      return res.status(404).json({
        success: false,
        message: "Feedback not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Feedback deleted successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// Dashboard Statistics
exports.getFeedbackStats = async (req, res) => {
  try {
    const total = await Feedback.countDocuments();

    const open = await Feedback.countDocuments({ status: "OPEN" });
    const assigned = await Feedback.countDocuments({ status: "ASSIGNED" });
    const underReview = await Feedback.countDocuments({
      status: "UNDER_REVIEW",
    });
    const resolved = await Feedback.countDocuments({ status: "RESOLVED" });
    const closed = await Feedback.countDocuments({ status: "CLOSED" });

    const positive = await Feedback.countDocuments({
      feedbackType: { $in: ["POSITIVE", "SUGGESTION", "PRODUCT_FEEDBACK", "SERVICE_FEEDBACK"] },
    });

    const negative = await Feedback.countDocuments({
      feedbackType: { $in: ["NEGATIVE", "COMPLAINT"] },
    });

    res.status(200).json({
      success: true,
      stats: {
        total,
        open,
        assigned,
        underReview,
        resolved,
        closed,
        positive,
        negative,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};