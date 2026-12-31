const SalesExecutiveAttendance = require("../../models/salesExecutive/SalesExecutiveAttendance");
const User = require("../../models/superadmin/User");
const mongoose = require("mongoose");
const { isSalesExecutiveConnected } = require("../../services/liveTrackingConnections");
const { getTodayDate } = require("../salesExecutive/salesExecutiveAttendanceController");

const isValidDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
};

const getLiveLocations = async (req, res) => {
  try {
    const today = getTodayDate();
    const [executives, attendanceRecords] = await Promise.all([
      User.find({ role: "SALES_EXECUTIVE", status: "ACTIVE" })
        .select("name userId mobile status")
        .sort({ name: 1 })
        .lean(),
      SalesExecutiveAttendance.find({ date: today })
        .populate("salesExecutive", "name userId mobile status")
        .lean(),
    ]);

    const attendanceByExecutive = new Map(
      attendanceRecords.map((record) => [
        String(record.salesExecutive?._id || record.salesExecutive),
        record,
      ])
    );

    return res.status(200).json({
      success: true,
      date: today,
      executives: executives.map((executive) => {
        const attendance = attendanceByExecutive.get(String(executive._id)) || null;
        return {
          executive,
          attendance,
          connected: isSalesExecutiveConnected(executive._id),
          trackingStatus: attendance?.status === "CHECKED_IN"
            ? "CHECKED_IN"
            : attendance?.status === "CHECKED_OUT"
              ? "CHECKED_OUT"
              : isSalesExecutiveConnected(executive._id) ? "ONLINE" : "OFFLINE",
        };
      }),
    });
  } catch (error) {
    console.error("Get live sales executive locations error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to fetch live sales executive locations",
    });
  }
};

const getDailyTrackingReport = async (req, res) => {
  try {
    const date = req.query.date || getTodayDate();
    if (!isValidDate(date)) {
      return res.status(400).json({
        success: false,
        message: "Invalid date; use YYYY-MM-DD",
      });
    }

    const filter = { date };
    if (req.query.salesExecutive) {
      if (!mongoose.isValidObjectId(req.query.salesExecutive)) {
        return res.status(400).json({
          success: false,
          message: "Invalid sales executive ID",
        });
      }
      filter.salesExecutive = req.query.salesExecutive;
    }

    const attendance = await SalesExecutiveAttendance.find(filter)
      .populate("salesExecutive", "name userId mobile status")
      .sort({ "checkIn.timestamp": -1 })
      .lean();

    return res.status(200).json({
      success: true,
      date,
      count: attendance.length,
      attendance,
    });
  } catch (error) {
    console.error("Get daily sales executive tracking report error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to fetch daily tracking report",
    });
  }
};

module.exports = {
  getDailyTrackingReport,
  getLiveLocations,
};
