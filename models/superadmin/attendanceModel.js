
const mongoose = require("mongoose");

const attendanceSchema = new mongoose.Schema(
    {
        employee: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Employee",
            default: null,
            index: true,
        },
        storeId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Store",
            default: null,
            index: true,
        },

        date: {
            type: Date,
            required: true,
        },

        status: {
            type: String,
            enum: ["PRESENT", "ABSENT", "HALF_DAY", "LEAVE", "WEEKLY_OFF"],
            required: true,
        },
        salesExecutive: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
            index: true,
        },

        checkIn: {
            type: String,
            default: "",
        },

        checkOut: {
            type: String,
            default: "",
        },

        remarks: {
            type: String,
            default: "",
            trim: true,
        },
        approvalStatus: {
            type: String,
            enum: ["NOT_REQUIRED", "PENDING", "APPROVED", "REJECTED"],
            default: "NOT_REQUIRED",
        },
        correctionNote: {
            type: String,
            default: "",
            trim: true,
        },
        requestedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        approvedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        approvedAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

// One attendance record per employee per day
attendanceSchema.index(
    { employee: 1, date: 1 },
    { unique: true, partialFilterExpression: { employee: { $type: "objectId" } } }
);
attendanceSchema.index(
    { salesExecutive: 1, date: 1 },
    { unique: true, partialFilterExpression: { salesExecutive: { $type: "objectId" } } }
);

const Attendance = mongoose.model("Attendance", attendanceSchema);

module.exports = Attendance;
