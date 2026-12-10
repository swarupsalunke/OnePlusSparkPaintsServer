const Scheme = require("../../models/superadmin/schemeModel");
const User = require("../../models/superadmin/User");
const PainterProfile = require("../../models/painter/PainterProfile");
const { getPainterSchemeAvailabilityFilter } = require("../../utils/painterSchemeAvailability");
const { getPainterSchemeProgress } = require("./painterSchemeClaimController");

// GET /api/painter/scheme-performance
const getPainterSchemePerformance = async (req, res) => {
  try {
    const painterId = req.user?.userId || req.user?._id || req.user?.id;

    if (!painterId) {
      return res.status(401).json({
        success: false,
        message: "Painter authentication required",
      });
    }

    const user = await User.findById(painterId).select(
      "role status isManuallyInactive"
    ).lean();
    const profile = await PainterProfile.findOne({ painterId })
      .select("_id")
      .lean();
    if (
      !user ||
      user.role !== "PAINTER" ||
      user.status !== "ACTIVE" ||
      user.isManuallyInactive ||
      !profile
    ) {
      return res.status(403).json({
        success: false,
        message: "An active registered painter account is required",
      });
    }

    const schemes = await Scheme.find(
      getPainterSchemeAvailabilityFilter()
    )
      .sort({ createdAt: -1 })
      .lean();

    const performance = await Promise.all(
      schemes.map(async (scheme) => {
        const progress = await getPainterSchemeProgress(
          painterId,
          scheme,
          null
        );
        const approvedClaims = progress.claims.filter(
          (claim) => claim.status === "APPROVED"
        );
        const pendingClaims = progress.claims.filter(
          (claim) => claim.status === "PENDING"
        );
        const target = Number(scheme.scanTarget || 0);
        const achieved =
          approvedClaims.length > 0
            ? target
            : Number(progress.progress || 0);

        return {
          _id: scheme._id,
          schemeId: scheme.schemeId,
          schemeName: scheme.schemeName,
          status: pendingClaims.length ? "PENDING" : scheme.status,
          target,
          achieved,
          approvedClaims: approvedClaims.length,
          pendingClaims: pendingClaims.length,
          achievementPercentage: target
            ? Math.min(Math.round((achieved / target) * 100), 100)
            : 0,
        };
      })
    );

    const totalSchemes = performance.length;

    const achieved = performance.filter((item) => item.approvedClaims > 0).length;
    const inProgress = performance.filter(
      (item) =>
        item.approvedClaims === 0 &&
        (item.pendingClaims > 0 || item.achieved > 0)
    ).length;
    const remaining = Math.max(totalSchemes - achieved - inProgress, 0);

    return res.status(200).json({
      success: true,

      summary: {
        totalSchemes,
        achieved,
        inProgress,
        remaining,
      },

      performance,
    });
  } catch (error) {
    console.error(
      "Get Painter Scheme Performance Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch scheme performance",
      error: error.message,
    });
  }
};

module.exports = {
  getPainterSchemePerformance,
};