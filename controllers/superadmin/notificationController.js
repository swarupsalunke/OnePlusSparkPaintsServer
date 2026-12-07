const Notification = require("../../models/superadmin/notificationModel");
const User = require("../../models/superadmin/User");
const {
  sendNotificationEmail,
} = require("../../services/passwordResetEmailService");

const audienceRoles = {
  SUPER_ADMIN: ["SUPER_ADMIN"],
  DEALERS: ["DEALER"],
  PAINTERS: ["PAINTER"],
  SALES_EXECUTIVES: ["SALES_EXECUTIVE"],
  STORE_STAFF: ["STORE_MANAGER", "STORE_CASHIER"],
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
  STORE_MANAGER: ["STORE_STAFF"],
  STORE_CASHIER: ["STORE_STAFF"],
};

exports.getRecipientNotifications = async (req, res) => {
  try {
    const userAudiences = audienceByRole[req.user.role] || [];
    const notifications = await Notification.find({
      status: "SENT",
      userType: { $in: ["ALL_USERS", ...userAudiences] },
    }).sort({ sentOn: -1, createdAt: -1 });

    res.status(200).json({
      success: true,
      count: notifications.length,
      notifications,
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

// =====================================================
// CREATE NOTIFICATION
// =====================================================
exports.createNotification = async (req, res) => {
  try {
    const {
      title,
      channel,
      userType,
      message,
      territory,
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

    const deliveryStatus = channel === "PUSH" ? "SENT" : "PENDING";

    const notification = await Notification.create({
      title,
      channel,
      userType,
      message,
      territory: territory || "",
      status: deliveryStatus,
      sentTo: Number(sentTo) || 0,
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
      sentOn: deliveryStatus === "SENT" ? new Date() : null,
    });

    if (channel === "EMAIL") {
      try {
        const recipients = await User.find(getUserFilter(userType))
          .select("email")
          .lean();
        const recipientEmails = [
          ...new Set(
            recipients
              .map((recipient) => recipient.email?.trim().toLowerCase())
              .filter(Boolean)
          ),
        ];

        await sendNotificationEmail(recipientEmails, title, message);
        notification.status = "SENT";
        notification.sentTo = recipientEmails.length;
        notification.sentOn = new Date();
        await notification.save();
      } catch (deliveryError) {
        notification.status = "FAILED";
        notification.sentOn = null;
        await notification.save();
        return res.status(502).json({
          success: false,
          message: "Notification was created but email delivery failed",
          notification,
          error: deliveryError.message,
        });
      }
    }

    res.status(201).json({
      success: true,
      message:
        channel === "SMS"
          ? "Notification created; SMS delivery is pending because no SMS provider is configured"
          : "Notification created successfully",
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
      channel,
      userType,
      message,
      territory,
      status,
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
          channel,
          userType,
          message,
          territory:
            territory !== undefined ? territory : "",
          status:
            status !== undefined ? status : "PENDING",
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