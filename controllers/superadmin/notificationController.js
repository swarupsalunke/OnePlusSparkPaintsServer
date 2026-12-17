const Notification = require("../../models/superadmin/notificationModel");
const mongoose = require("mongoose");
const User = require("../../models/superadmin/User");

const audienceRoles = {
  SUPER_ADMIN: ["SUPER_ADMIN"],
  DEALERS: ["DEALER"],
  PAINTERS: ["PAINTER"],
  SALES_EXECUTIVES: ["SALES_EXECUTIVE"],
  STORE_MANAGERS: ["STORE_MANAGER", "MANAGER"],
  STORE_STAFF: ["STORE_MANAGER", "MANAGER", "STORE_CASHIER"],
};

const getUserFilter = (userType) => {
  if (userType === "ALL_USERS") return {};
  const roles = audienceRoles[userType];
  return roles ? { role: { $in: roles } } : { _id: null };
};

const audienceByRole = {
  SUPER_ADMIN: ["SUPER_ADMIN"],
  DEALER: ["DEALERS"],
  PAINTER: ["PAINTERS"],
  SALES_EXECUTIVE: ["SALES_EXECUTIVES"],
  STORE_MANAGER: ["STORE_MANAGERS", "STORE_STAFF"],
  MANAGER: ["STORE_MANAGERS", "STORE_STAFF"],
  STORE_CASHIER: ["STORE_STAFF"],
};

exports.getRecipientNotifications = async (req, res) => {
  try {
    const userId = req.user.userId;
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authenticated user ID is required",
      });
    }

    const userAudiences = audienceByRole[req.user.role] || [];
    const notifications = await Notification.find({
      status: "SENT",
      userType: { $in: ["ALL_USERS", ...userAudiences] },
    }).sort({ sentOn: -1, createdAt: -1 });
    const recipientNotifications = notifications.map((notification) => ({
      ...notification.toObject(),
      isRead: (notification.readBy || []).some(
        (readerId) => readerId.toString() === userId
      ),
    }));

    res.status(200).json({
      success: true,
      count: recipientNotifications.length,
      notifications: recipientNotifications,
    });
  } catch (error) {
    console.error("Get recipient notifications error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch recipient notifications",
      error: error.message,
    });
  }
};

exports.markRecipientNotificationRead = async (req, res) => {
  try {
    const userId = req.user.userId;
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authenticated user ID is required",
      });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid notification ID",
      });
    }

    const userAudiences = audienceByRole[req.user.role] || [];
    const notification = await Notification.findOne({
      _id: req.params.id,
      status: "SENT",
      userType: { $in: ["ALL_USERS", ...userAudiences] },
    });

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found",
      });
    }

    await Notification.updateOne(
      { _id: notification._id },
      { $addToSet: { readBy: userId } }
    );

    return res.status(200).json({
      success: true,
      message: "Notification marked as read",
    });
  } catch (error) {
    console.error("Mark recipient notification read error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to mark notification as read",
      error: error.message,
    });
  }
};

// =====================================================
// CREATE NOTIFICATION
// =====================================================
exports.createNotification = async (req, res) => {
  try {
    const {
      title,
      userType,
      message,
      openRate,
      clickRate,
      link,
      attachment,
      attachmentType,
      whatsapp,
      socialMedia,
      pushNotification,
    } = req.body;

    const recipientCount = await User.countDocuments({
      ...getUserFilter(userType),
      status: "ACTIVE",
    });

    const notification = await Notification.create({
      title,
      userType,
      message,
      status: "SENT",
      sentTo: recipientCount,
      openRate: openRate || "-",
      clickRate: clickRate || "-",
      link: link || "",
      attachment: attachment || "",
      attachmentType: attachmentType || "",
      whatsapp: whatsapp || false,
      socialMedia: socialMedia || false,
      pushNotification:
        pushNotification !== undefined
          ? pushNotification
          : true,
      sentOn: new Date(),
    });

    res.status(201).json({
      success: true,
      message: "Notification sent successfully",
      notification,
    });
  } catch (error) {
    console.error("Create notification error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to create notification",
      error: error.message,
    });
  }
};


// =====================================================
// GET ALL NOTIFICATIONS
// =====================================================
exports.getNotifications = async (req, res) => {
  try {
    const notifications = await Notification.find().sort({
      createdAt: -1,
    });

    res.status(200).json({
      success: true,
      count: notifications.length,
      notifications,
    });
  } catch (error) {
    console.error("Get notifications error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch notifications",
      error: error.message,
    });
  }
};


// =====================================================
// GET SINGLE NOTIFICATION
// =====================================================
exports.getNotificationById = async (req, res) => {
  try {
    const notification = await Notification.findById(
      req.params.id
    );

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found",
      });
    }

    res.status(200).json({
      success: true,
      notification,
    });
  } catch (error) {
    console.error("Get notification error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch notification",
      error: error.message,
    });
  }
};


// =====================================================
// UPDATE NOTIFICATION
// =====================================================
exports.updateNotification = async (req, res) => {
  try {
    const {
      title,
      userType,
      message,
      sentTo,
      openRate,
      clickRate,
      link,
      attachment,
      attachmentType,
      whatsapp,
      socialMedia,
      pushNotification,
    } = req.body;

    const notification =
      await Notification.findByIdAndUpdate(
        req.params.id,
        {
          title,
          userType,
          message,
          status: "SENT",
          sentOn: new Date(),
          sentTo:
            sentTo !== undefined ? Number(sentTo) : 0,
          openRate:
            openRate !== undefined ? openRate : "-",
          clickRate:
            clickRate !== undefined ? clickRate : "-",
          link: link || "",
          attachment: attachment || "",
          attachmentType: attachmentType || "",
          whatsapp:
            whatsapp !== undefined ? whatsapp : false,
          socialMedia:
            socialMedia !== undefined
              ? socialMedia
              : false,
          pushNotification:
            pushNotification !== undefined
              ? pushNotification
              : true,
        },
        {
          returnDocument: "after",
          runValidators: true,
        }
      );

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Notification updated successfully",
      notification,
    });
  } catch (error) {
    console.error("Update notification error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to update notification",
      error: error.message,
    });
  }
};


// =====================================================
// DELETE NOTIFICATION
// =====================================================
exports.deleteNotification = async (req, res) => {
  try {
    const notification =
      await Notification.findByIdAndDelete(
        req.params.id
      );

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Notification deleted successfully",
    });
  } catch (error) {
    console.error("Delete notification error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to delete notification",
      error: error.message,
    });
  }
};