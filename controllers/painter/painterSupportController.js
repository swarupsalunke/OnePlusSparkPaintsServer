const PainterSupport = require("../../models/painter/PainterSupport");

const getPainterSupportRequests = async (req, res) => {
  try {
    const painterId = req.user?.userId;
    if (!painterId) {
      return res.status(401).json({ success: false, message: "Painter authentication required" });
    }

    const requests = await PainterSupport.find({ painter: painterId })
      .select("subject email message createdAt")
      .sort({ createdAt: -1 })
      .lean();
    return res.status(200).json({ success: true, requests });
  } catch (error) {
    console.error("Get Painter support requests error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch support requests" });
  }
};

const createPainterSupport = async (req, res) => {
  try {
    const { subject, email, message } = req.body;
    const painterId = req.user?.userId;

    if (!painterId) {
      return res.status(401).json({ success: false, message: "Painter authentication required" });
    }
    if (!subject || !email || !message) {
      return res.status(400).json({
        success: false,
        message: "Subject, email and message are required",
      });
    }

    const supportRequest = await PainterSupport.create({
      painter: painterId,
      subject,
      email,
      message,
    });

    return res.status(201).json({
      success: true,
      message: "Support request submitted successfully",
      data: supportRequest,
    });
  } catch (error) {
    console.error("Create Painter Support Error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to submit support request",
      error: error.message,
    });
  }
};

module.exports = {
  getPainterSupportRequests,
  createPainterSupport,
};