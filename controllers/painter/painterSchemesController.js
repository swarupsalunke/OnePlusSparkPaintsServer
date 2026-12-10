const Scheme = require("../../models/superadmin/schemeModel");
const User = require("../../models/superadmin/User");
const PainterProfile = require("../../models/painter/PainterProfile");
const { getPainterSchemeAvailabilityFilter } = require("../../utils/painterSchemeAvailability");
const { getPainterSchemeProgress } = require("./painterSchemeClaimController");

// Get All Painter Schemes
exports.getPainterSchemes = async (req, res) => {
  try {
    const painterId = req.user?.userId || req.user?._id || req.user?.id;
    const user = await User.findById(painterId).select(
      "role status isManuallyInactive"
    ).lean();
    const profile = await PainterProfile.findOne({ painterId }).select("_id").lean();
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

    res.status(200).json({
      success: true,
      count: schemes.length,
      schemes: await Promise.all(
        schemes.map(async (scheme) => {
          const progress = await getPainterSchemeProgress(
            painterId,
            scheme,
            null
          );
          const { claims, ...claimProgress } = progress;
          return {
            ...scheme,
            status: "ACTIVE",
            claimProgress,
          };
        })
      ),
    });
  } catch (error) {
    console.error("Get painter schemes error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch painter schemes",
      error: error.message,
    });
  }
};


// Get Single Painter Scheme
exports.getPainterSchemeById = async (req, res) => {
  try {
    const scheme = await Scheme.findOne({
      ...getPainterSchemeAvailabilityFilter(),
      _id: req.params.id,
    }).lean();

    if (!scheme) {
      return res.status(404).json({
        success: false,
        message: "Scheme not found",
      });
    }

    res.status(200).json({
      success: true,
      scheme,
    });
  } catch (error) {
    console.error("Get painter scheme by ID error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch scheme details",
      error: error.message,
    });
  }
};

// Download Painter Scheme PDF
exports.downloadPainterSchemePdf = async (req, res) => {
  try {
    const scheme = await Scheme.findOne({
      ...getPainterSchemeAvailabilityFilter(),
      _id: req.params.id,
    }).lean();

    if (!scheme) {
      return res.status(404).json({
        success: false,
        message: "Scheme not found",
      });
    }

    if (!scheme.pdf) {
      return res.status(404).json({
        success: false,
        message: "Scheme PDF not available",
      });
    }

    if (/^https?:\/\//i.test(scheme.pdf)) {
      return res.redirect(scheme.pdf);
    }

    const path = require("path");

    const relativePath = scheme.pdf.replace(/^[/\\]+/, "");

    const pdfPath = path.join(
      __dirname,
      "../../",
      relativePath
    );

    return res.download(
      pdfPath,
      `${scheme.schemeName || "scheme"}.pdf`,
      (error) => {
        if (error) {
          console.error(
            "Scheme PDF download error:",
            error
          );

          if (!res.headersSent) {
            return res.status(500).json({
              success: false,
              message: "Failed to download scheme PDF",
            });
          }
        }
      }
    );
  } catch (error) {
    console.error(
      "Download painter scheme PDF error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to download scheme PDF",
      error: error.message,
    });
  }
};