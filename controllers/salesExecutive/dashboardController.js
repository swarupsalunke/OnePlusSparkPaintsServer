const mongoose = require("mongoose");
const SalesOrder = require("../../models/salesExecutive/SalesOrder");
const SalesExecutiveLead = require("../../models/salesExecutive/SalesExecutiveLead");
const Complaint = require("../../models/salesExecutive/Complaint");
const FollowUp = require("../../models/salesExecutive/followUpModel");
const Target = require("../../models/salesExecutive/Target");
const Collection = require("../../models/salesExecutive/Collection");
const DealerRegistration = require("../../models/salesExecutive/DealerRegistration");
const PainterRegistration = require("../../models/salesExecutive/PainterRegistration");
const Visit = require("../../models/superadmin/Visit");
const User = require("../../models/superadmin/User");
const Notification = require("../../models/superadmin/notificationModel");
const getVisitAssignees = require("../../utils/salesExecutiveVisitAssignees");

const getDashboard = async (req, res) => {
    try {
        const executiveId =
            req.user?.userId || req.user?._id || req.user?.id;

        if (!mongoose.isValidObjectId(executiveId)) {
            return res.status(401).json({
                success: false,
                message: "Sales Executive authentication required",
            });
        }

        const executive = await User.findById(executiveId)
            .select("name role userId")
            .lean();
        if (!executive || executive.role !== "SALES_EXECUTIVE") {
            return res.status(403).json({
                success: false,
                message: "Sales Executive not found",
            });
        }
        const executiveObjectId = new mongoose.Types.ObjectId(String(executiveId));
        const { assignees: visitAssignees, warning: visitWarning } = await getVisitAssignees(executive);

        const now = new Date();
        const todayStart = new Date(now);
        todayStart.setHours(0, 0, 0, 0);

        const tomorrowStart = new Date(todayStart);
        tomorrowStart.setDate(tomorrowStart.getDate() + 1);

        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);
        const monthRange = { $gte: monthStart, $lt: nextMonthStart };
        const todayRange = { $gte: todayStart, $lt: tomorrowStart };

        const [
            monthlyTarget,
            todayVisits,
            todayLeads,
            dealerRegistrations,
            painterRegistrations,
            monthlySalesResults,
            todaySalesResults,
            pendingOrders,
            outstandingOrders,
            pendingComplaints,
            pendingFollowUps,
            notifications,
        ] = await Promise.all([
            Target.findOne({
                salesExecutive: executiveId,
                periodType: "MONTHLY",
                year: now.getFullYear(),
                month: now.getMonth() + 1,
                quarter: null,
            }).lean(),
            Visit.countDocuments({
                assignedTo: { $in: visitAssignees },
                visitDate: todayRange,
            }),
            SalesExecutiveLead.countDocuments({
                assignedTo: executiveId,
                createdAt: todayRange,
            }),
            DealerRegistration.countDocuments({
                salesExecutive: executiveId,
                createdAt: monthRange,
            }),
            PainterRegistration.countDocuments({
                salesExecutive: executiveId,
                createdAt: monthRange,
            }),
            SalesOrder.aggregate([
                {
                    $match: {
                        salesExecutive: executiveObjectId,
                        status: "Delivered",
                        createdAt: monthRange,
                    },
                },
                {
                    $group: {
                        _id: null,
                        totalSales: { $sum: "$totalAmount" },
                    },
                },
            ]),
            SalesOrder.aggregate([
                {
                    $match: {
                        salesExecutive: executiveObjectId,
                        status: "Delivered",
                        createdAt: todayRange,
                    },
                },
                {
                    $group: {
                        _id: null,
                        totalSales: { $sum: "$totalAmount" },
                    },
                },
            ]),
            SalesOrder.countDocuments({
                salesExecutive: executiveId,
                status: { $in: ["Draft", "Submitted"] },
            }),
            SalesOrder.find({
                salesExecutive: executiveId,
                status: { $nin: ["Draft", "Cancelled"] },
            }).select("totalAmount").lean(),
            Complaint.countDocuments({
                createdBy: executiveId,
                status: { $in: ["NEW", "ASSIGNED", "UNDER_REVIEW"] },
            }),
            FollowUp.countDocuments({
                salesExecutiveId: executiveId,
                status: { $in: ["Pending", "Rescheduled"] },
            }),
            Notification.countDocuments({
                status: "SENT",
                userType: { $in: ["ALL_USERS", "SALES_EXECUTIVES"] },
            }),
        ]);

        const monthlySales = monthlySalesResults[0]?.totalSales || 0;
        const todaySales = todaySalesResults[0]?.totalSales || 0;
        const monthlyTargetAmount = monthlyTarget?.targetAmount ?? null;
        const achievement = monthlyTargetAmount > 0
            ? Number(((monthlySales / monthlyTargetAmount) * 100).toFixed(2))
            : null;

        const verifiedCollections = await Collection.aggregate([
            {
                $match: {
                    salesOrder: { $in: outstandingOrders.map((order) => order._id) },
                    status: "Verified",
                },
            },
            {
                $group: {
                    _id: "$salesOrder",
                    collectedAmount: { $sum: "$paymentAmount" },
                },
            },
        ]);
        const collectedByOrder = new Map(
            verifiedCollections.map(({ _id, collectedAmount }) => [
                String(_id),
                Number(collectedAmount || 0),
            ])
        );
        const pendingCollections = outstandingOrders.reduce((total, order) => {
            const outstanding = Math.max(
                0,
                Number(order.totalAmount || 0) -
                    (collectedByOrder.get(String(order._id)) || 0)
            );
            return total + outstanding;
        }, 0);

        return res.status(200).json({
            success: true,
            dashboard: {
                todaySales,
                todayVisits,
                visitWarning,
                monthlySales,
                monthlyTarget: monthlyTargetAmount,
                achievement,
                pendingCollections,
                pendingOrders,
                todayLeads,
                dealerRegistrations,
                painterRegistrations,
                complaintsPending: pendingComplaints,
                notifications,
                pendingFollowUps,
            },
        });
    } catch (error) {
        console.error("Sales Executive Dashboard Error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch dashboard data",
            error: error.message,
        });
    }
};

exports.getDashboard = getDashboard;
