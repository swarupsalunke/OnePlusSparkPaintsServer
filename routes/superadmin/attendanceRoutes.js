
const express = require("express");

const {
    markAttendance,
    getAttendance,
    getSalesExecutiveAttendance,
    requestAttendanceCorrection,
    approveAttendanceCorrection,
} = require("../../controllers/superadmin/attendanceController");
const authMiddleware = require("../../middleware/authMiddleware");

const router = express.Router();

router.post("/", authMiddleware, markAttendance);
router.get("/", authMiddleware, getAttendance);
router.get("/sales-executives", authMiddleware, getSalesExecutiveAttendance);
router.patch("/:id/correction", authMiddleware, requestAttendanceCorrection);
router.patch("/:id/correction/approve", authMiddleware, approveAttendanceCorrection);

module.exports = router;
