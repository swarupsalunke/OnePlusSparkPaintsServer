const express = require("express");

const {
  getSalesVisitDashboard,

  getVisits,
  getVisitById,
  createVisit,
  updateVisit,
  deleteVisit,

  updateVisitStatus,
  updateGPSLocation,
  updateVisitDetails,

  createBeat,
  getBeats,
  updateBeat,
  deleteBeat,

  createTerritory,
  getTerritories,
  updateTerritory,
  deleteTerritory,

  createRoute,
  getRoutes,
  updateRoute,
  deleteRoute,

  getVisitHistory,
  getVisitReport,
  deleteMeeting,
} = require("../../controllers/superadmin/salesVisitController");
const salesVisitUpload = require("../../middleware/salesVisitUpload");
const authMiddleware = require("../../middleware/authMiddleware");
const roleMiddleware = require("../../middleware/roleMiddleware");

const router = express.Router();
router.use(authMiddleware, roleMiddleware("SUPER_ADMIN", "DIRECTOR"));


// =====================================================
// DASHBOARD
// =====================================================

router.get(
  "/dashboard",
  getSalesVisitDashboard
);


// =====================================================
// VISIT HISTORY
// =====================================================

router.get(
  "/history",
  getVisitHistory
);
router.get("/report", getVisitReport);
router.delete("/:id/meetings/:meetingId", deleteMeeting);


// =====================================================
// BEAT ROUTES
// =====================================================

router.post(
  "/beats",
  createBeat
);

router.get(
  "/beats",
  getBeats
);

router.put(
  "/beats/:id",
  updateBeat
);

router.delete(
  "/beats/:id",
  deleteBeat
);


// =====================================================
// TERRITORY ROUTES
// =====================================================

router.post(
  "/territories",
  createTerritory
);

router.get(
  "/territories",
  getTerritories
);

router.put(
  "/territories/:id",
  updateTerritory
);

router.delete(
  "/territories/:id",
  deleteTerritory
);


// =====================================================
// ROUTE PLANNING ROUTES
// =====================================================

router.post(
  "/routes",
  createRoute
);

router.get(
  "/routes",
  getRoutes
);

router.put(
  "/routes/:id",
  updateRoute
);

router.delete(
  "/routes/:id",
  deleteRoute
);


// =====================================================
// VISIT MAIN ROUTES
// =====================================================

router.get(
  "/",
  getVisits
);

router.post(
  "/",
  createVisit
);


// =====================================================
// VISIT ID ROUTES
// ALWAYS KEEP THESE LAST
// =====================================================

router.get(
  "/:id",
  getVisitById
);

router.put(
  "/:id",
  updateVisit
);

router.delete(
  "/:id",
  deleteVisit
);

router.patch(
  "/:id/status",
  updateVisitStatus
);

router.patch(
  "/:id/gps",
  updateGPSLocation
);

router.patch(
  "/:id/details",
  salesVisitUpload.single("visitPhoto"),
  updateVisitDetails
);

module.exports = router;