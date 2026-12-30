
const Attendance = require("../../models/superadmin/attendanceModel");
const Employee = require("../../models/superadmin/employeeModel");
const Store = require("../../models/superadmin/Store");
const User = require("../../models/superadmin/User");
const SalesExecutiveAttendance = require("../../models/salesExecutive/SalesExecutiveAttendance");

// Mark or update attendance
const markAttendance = async (req, res) => {
    try {
        const { employee, date, status, checkIn, checkOut, remarks, storeId } = req.body;

        if (!employee || !date || !status) {
            return res.status(400).json({
                success: false,
                message: "Employee, date and status are required",
            });
        }

        const validStatuses = ["PRESENT", "ABSENT", "HALF_DAY", "LEAVE", "WEEKLY_OFF"];

        if (!validStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid attendance status",
            });
        }

        const employeeExists = await Employee.findById(employee);

        if (!employeeExists) {
            return res.status(404).json({
                success: false,
                message: "Employee not found",
            });
        }

        const attendanceDate = new Date(date);

        if (Number.isNaN(attendanceDate.getTime())) {
            return res.status(400).json({
                success: false,
                message: "Invalid attendance date",
            });
        }

        attendanceDate.setUTCHours(0, 0, 0, 0);

        const assignedStores = await Store.find({
            status: "ACTIVE",
            $or: [
                { "managerAssignment.employee": employeeExists._id },
                { "managerAssignment.assistantManagerEmployee": employeeExists._id },
                { "managerAssignment.alternateManagerEmployee": employeeExists._id },
                { "cashierAssignment.primary": employeeExists._id },
                { "cashierAssignment.alternate": employeeExists._id },
                { employeeAssignmentDetails: { $elemMatch: { employee: employeeExists._id, employmentStatus: "ACTIVE" } } },
            ],
        }).select("_id").lean();
        const assignedStoreIds = assignedStores.map((store) => String(store._id));
        let resolvedStoreId = storeId || (assignedStoreIds.length === 1 ? assignedStores[0]._id : null);
        if (resolvedStoreId && !assignedStoreIds.includes(String(resolvedStoreId))) {
            return res.status(400).json({
                success: false,
                message: "Employee is not assigned to the selected store",
            });
        }

        const attendance = await Attendance.findOneAndUpdate(
            {
                employee,
                date: attendanceDate,
            },
            {
                $set: {
                    status,
                    checkIn: checkIn || "",
                    checkOut: checkOut || "",
                    remarks: remarks || "",
                    storeId: resolvedStoreId,
                },
            },
            {
                new: true,
                upsert: true,
                runValidators: true,
            }
        ).populate("employee", "employeeId name department designation");

        return res.status(200).json({
            success: true,
            message: "Attendance saved successfully",
            data: attendance,
        });
    } catch (error) {
        console.error("Mark Attendance Error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to save attendance",
            error: error.message,
        });
    }
};

// Sales executive field attendance (used by the admin Sales Visit Planning module)
const getSalesExecutiveAttendance = async (req, res) => {
    try {
        const role = String(req.user?.role || "").toUpperCase();
        if (!["SUPER_ADMIN", "DIRECTOR"].includes(role)) {
            return res.status(403).json({
                success: false,
                message: "Only administrators can view sales executive attendance",
            });
        }

        const { from, to, salesExecutive, status, search } = req.query;
        const filter = {};

        if (from || to) {
            filter.date = {};
            if (from) {
                if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) {
                    return res.status(400).json({ success: false, message: "Invalid from date" });
                }
                filter.date.$gte = from;
            }
            if (to) {
                if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) {
                    return res.status(400).json({ success: false, message: "Invalid to date" });
                }
                filter.date.$lte = to;
            }
        }

        if (salesExecutive) filter.salesExecutive = salesExecutive;
        if (status && ["CHECKED_IN", "CHECKED_OUT"].includes(status)) {
            filter.status = status;
        }

        let attendance = await SalesExecutiveAttendance.find(filter)
            .populate("salesExecutive", "name userId mobile role status")
            .sort({ date: -1, "checkIn.timestamp": -1 })
            .lean();

        if (search) {
            const needle = String(search).trim().toLowerCase();
            attendance = attendance.filter((record) => {
                const executive = record.salesExecutive || {};
                return [executive.name, executive.userId, executive.mobile]
                    .some((value) => String(value || "").toLowerCase().includes(needle));
            });
        }

        return res.status(200).json({
            success: true,
            count: attendance.length,
            attendance,
        });
    } catch (error) {
        console.error("Get Sales Executive Attendance Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch sales executive attendance",
            error: error.message,
        });
    }
};

// Get attendance records
const getAttendance = async (req, res) => {
    try {
        const { date, employee, storeId, month, year, from, to } = req.query;

        const filter = {};

        if (employee) filter.employee = employee;

        if (date) {
            const attendanceDate = new Date(date);

            if (Number.isNaN(attendanceDate.getTime())) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid attendance date",
                });
            }

            attendanceDate.setUTCHours(0, 0, 0, 0);
            filter.date = attendanceDate;
        } else if (from || to || (month && year)) {
            if (month && year) {
                const start = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
                const end = new Date(Date.UTC(Number(year), Number(month), 1));
                if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
                    return res.status(400).json({ success: false, message: "Invalid month or year" });
                }
                filter.date = { $gte: start, $lt: end };
            } else {
                const range = {};
                if (from) {
                    const start = new Date(from);
                    if (Number.isNaN(start.getTime())) return res.status(400).json({ success: false, message: "Invalid from date" });
                    start.setUTCHours(0, 0, 0, 0);
                    range.$gte = start;
                }
                if (to) {
                    const end = new Date(to);
                    if (Number.isNaN(end.getTime())) return res.status(400).json({ success: false, message: "Invalid to date" });
                    end.setUTCHours(23, 59, 59, 999);
                    range.$lte = end;
                }
                if (Object.keys(range).length) filter.date = range;
            }
        }

        if (storeId) filter.storeId = storeId;

        const role = String(req.user?.role || "").toUpperCase();
        const adminRoles = ["SUPER_ADMIN", "DIRECTOR"];
        if (!adminRoles.includes(role) && req.user?.userId) {
            const currentUser = await User.findById(req.user.userId).select("role employee assignedStores").lean();
            if (!currentUser) {
                return res.status(401).json({ success: false, message: "Authenticated user not found" });
            }
            if (["STORE_MANAGER", "MANAGER"].includes(currentUser.role)) {
                const assignedStores = await Store.find({
                    $or: [
                        { "managerAssignment.user": currentUser._id },
                        { "managerAssignment.assistantManagerUser": currentUser._id },
                        { "managerAssignment.alternateManagerUser": currentUser._id },
                        ...(currentUser.employee ? [
                            { "managerAssignment.employee": currentUser.employee },
                            { "managerAssignment.assistantManagerEmployee": currentUser.employee },
                            { "managerAssignment.alternateManagerEmployee": currentUser.employee },
                        ] : []),
                    ],
                }).select("_id").lean();
                const storeIds = assignedStores.map((store) => store._id);
                if (storeId && !storeIds.some((id) => String(id) === String(storeId))) {
                    return res.status(403).json({ success: false, message: "You can only access attendance for your assigned store" });
                }
                if (storeIds.length) filter.storeId = { $in: storeIds };
                else filter._id = { $in: [] };
            } else if (currentUser.employee) {
                filter.employee = currentUser.employee;
            } else {
                filter.salesExecutive = currentUser._id;
            }
        }

        const attendance = await Attendance.find(filter)
            .populate("employee", "employeeId name department designation")
            .populate("storeId", "storeName storeCode")
            .populate("salesExecutive", "name userId role")
            .sort({ date: -1, createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: attendance.length,
            data: attendance,
        });
    } catch (error) {
        console.error("Get Attendance Error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch attendance",
            error: error.message,
        });
    }
};

const requestAttendanceCorrection = async (req, res) => {
    try {
        const { status, checkIn, checkOut, correctionNote } = req.body;
        if (!["PRESENT", "ABSENT", "HALF_DAY", "LEAVE", "WEEKLY_OFF"].includes(status)) {
            return res.status(400).json({ success: false, message: "Invalid attendance status" });
        }
        const attendance = await Attendance.findById(req.params.id);
        if (!attendance) {
            return res.status(404).json({ success: false, message: "Attendance record not found" });
        }
        attendance.status = status;
        attendance.checkIn = checkIn || attendance.checkIn || "";
        attendance.checkOut = checkOut || attendance.checkOut || "";
        attendance.correctionNote = String(correctionNote || "").trim();
        attendance.requestedBy = req.user?.userId || null;
        attendance.approvalStatus = "PENDING";
        await attendance.save();
        return res.status(200).json({ success: true, message: "Correction request submitted", data: attendance });
    } catch (error) {
        console.error("Attendance correction error:", error);
        return res.status(500).json({ success: false, message: "Failed to submit correction request" });
    }
};

const approveAttendanceCorrection = async (req, res) => {
    try {
        const role = String(req.user?.role || "").toUpperCase();
        if (!["SUPER_ADMIN", "DIRECTOR", "STORE_MANAGER", "MANAGER"].includes(role)) {
            return res.status(403).json({ success: false, message: "Only administrators and store managers can approve attendance corrections" });
        }
        const { approvalStatus } = req.body;
        if (!["APPROVED", "REJECTED"].includes(approvalStatus)) {
            return res.status(400).json({ success: false, message: "Approval status must be APPROVED or REJECTED" });
        }
        const attendance = await Attendance.findById(req.params.id);
        if (!attendance) {
            return res.status(404).json({ success: false, message: "Attendance record not found" });
        }
        attendance.approvalStatus = approvalStatus;
        attendance.approvedBy = req.user?.userId || null;
        attendance.approvedAt = new Date();
        await attendance.save();
        return res.status(200).json({ success: true, message: `Correction ${approvalStatus.toLowerCase()}`, data: attendance });
    } catch (error) {
        console.error("Approve attendance correction error:", error);
        return res.status(500).json({ success: false, message: "Failed to approve correction request" });
    }
};

module.exports = {
    markAttendance,
    getAttendance,
    getSalesExecutiveAttendance,
    requestAttendanceCorrection,
    approveAttendanceCorrection,
};
