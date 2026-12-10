const Scheme = require("../../models/superadmin/schemeModel");
const PainterSchemeClaim = require("../../models/painter/PainterSchemeClaim");
const { getSchemeAvailabilityFilter } = require("../../utils/painterSchemeAvailability");

const validatePainterSchemeSettings = ({
  applicableTo,
  schemeType,
  scanTarget,
  eligibilityRequirement,
  rewardAmount,
}) => {
  if (!["PAINTERS", "BOTH"].includes(applicableTo)) {
    return null;
  }

  if (!Number.isInteger(Number(scanTarget)) || Number(scanTarget) < 1) {
    return "Painter schemes require a whole-number scan target greater than zero";
  }

  if (!["ACTIVE_PAINTER", "KYC_APPROVED"].includes(eligibilityRequirement)) {
    return "Select the painter eligibility requirement";
  }

  if (
    ["REWARD", "CASHBACK"].includes(schemeType) &&
    (!Number.isFinite(Number(rewardAmount)) || Number(rewardAmount) <= 0)
  ) {
    return "Reward and cashback schemes require an amount greater than zero";
  }

  return null;
};

// Generate Scheme ID
const generateSchemeId = async () => {
  const year = new Date().getFullYear();

  const count = await Scheme.countDocuments();

  const number = String(count + 1).padStart(4, "0");

  return `SCHM-${year}-${number}`;
};


// Calculate status from dates
const getSchemeStatus = (startDate, endDate) => {
  const today = new Date();

  const start = new Date(startDate);
  const end = new Date(endDate);

  today.setHours(0, 0, 0, 0);
  start.setHours(0, 0, 0, 0);
  end.setHours(23, 59, 59, 999);

  if (today < start) {
    return "UPCOMING";
  }

  if (today > end) {
    return "EXPIRED";
  }

  return "ACTIVE";
};


// Create Scheme
exports.createScheme = async (req, res) => {
  try {
    const {
      schemeName,
      description,
      schemeType,
      applicableTo,
      startDate,
      endDate,
      termsAndConditions,
      scanTarget,
      eligibilityRequirement,
      allowRepeatClaims,
      rewardAmount,
    } = req.body;

    // Required fields validation
    if (
      !schemeName ||
      !description ||
      !schemeType ||
      !applicableTo ||
      !startDate ||
      !endDate
    ) {
      return res.status(400).json({
        success: false,
        message: "Required fields are missing",
      });
    }

    // Date validation
    if (new Date(endDate) < new Date(startDate)) {
      return res.status(400).json({
        success: false,
        message: "End date cannot be before start date",
      });
    }

    const settingsError = validatePainterSchemeSettings({
      applicableTo,
      schemeType,
      scanTarget,
      eligibilityRequirement,
      rewardAmount,
    });
    if (settingsError) {
      return res.status(400).json({
        success: false,
        message: settingsError,
      });
    }

    // Generate unique scheme ID
    let schemeId = await generateSchemeId();

    // Extra safety check for duplicate schemeId
    let existingScheme = await Scheme.findOne({ schemeId });

    while (existingScheme) {
      const currentNumber = parseInt(
        schemeId.split("-").pop(),
        10
      );

      const year = new Date().getFullYear();

      const nextNumber = currentNumber + 1;

      schemeId = `SCHM-${year}-${String(nextNumber).padStart(4, "0")}`;

      existingScheme = await Scheme.findOne({ schemeId });
    }

    // Banner upload
    const banner = req.files?.banner?.[0]?.path || "";

    // PDF upload
    const pdf = req.files?.pdf?.[0]?.path || "";

    // Calculate status
    const status = getSchemeStatus(startDate, endDate);

    // Create scheme
    const scheme = await Scheme.create({
      schemeId,
      schemeName: schemeName.trim(),
      description: description.trim(),
      schemeType,
      applicableTo,
      banner,
      startDate,
      endDate,
      pdf,
      termsAndConditions: termsAndConditions
        ? termsAndConditions.trim()
        : "",
      scanTarget: ["PAINTERS", "BOTH"].includes(applicableTo)
        ? Number(scanTarget)
        : undefined,
      eligibilityRequirement: ["PAINTERS", "BOTH"].includes(applicableTo)
        ? eligibilityRequirement
        : undefined,
      allowRepeatClaims:
        allowRepeatClaims === true || allowRepeatClaims === "true",
      rewardAmount:
        ["REWARD", "CASHBACK"].includes(schemeType) &&
        ["PAINTERS", "BOTH"].includes(applicableTo)
          ? Number(rewardAmount)
          : undefined,
      status,
    });

    return res.status(201).json({
      success: true,
      message: "Scheme created successfully",
      scheme,
    });
  } catch (error) {
    console.error("Create scheme error:", error);

    if (error.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    // Duplicate key error
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Scheme ID already exists. Please try again.",
        error: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to create scheme",
      error: error.message,
    });
  }
};


// Get All Schemes
exports.getDealerSchemes = async (req, res) => {
  try {
    const filter = getSchemeAvailabilityFilter("DEALERS");
    const schemes = await Scheme.find(filter).sort({ createdAt: -1 }).lean();

    res.status(200).json({
      success: true,
      count: schemes.length,
      schemes: schemes.map((scheme) => ({ ...scheme, status: "ACTIVE" })),
    });
  } catch (error) {
    console.error("Get dealer schemes error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch dealer schemes" });
  }
};

exports.getAllSchemes = async (req, res) => {
  try {
    const {
      search,
      schemeType,
      applicableTo,
      status,
      startDate,
      endDate,
    } = req.query;

    const filter = {};

    // Search
    if (search) {
      filter.$or = [
        {
          schemeName: {
            $regex: search,
            $options: "i",
          },
        },
        {
          schemeId: {
            $regex: search,
            $options: "i",
          },
        },
        {
          schemeType: {
            $regex: search,
            $options: "i",
          },
        },
      ];
    }

    // Scheme Type
    if (schemeType && schemeType !== "ALL") {
      filter.schemeType = schemeType;
    }

    // Applicable To
    if (applicableTo && applicableTo !== "ALL") {
      filter.applicableTo = applicableTo;
    }

    // Status
    if (status && status !== "ALL") {
      filter.status = status;
    }

    // Date Range
    if (startDate || endDate) {
      filter.startDate = {};

      if (startDate) {
        filter.startDate.$gte = new Date(startDate);
      }

      if (endDate) {
        filter.startDate.$lte = new Date(endDate);
      }
    }

    const schemes = await Scheme.find(filter)
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: schemes.length,
      schemes,
    });
  } catch (error) {
    console.error("Get schemes error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch schemes",
      error: error.message,
    });
  }
};


// Get Single Scheme
exports.getSchemeById = async (req, res) => {
  try {
    const scheme = await Scheme.findById(req.params.id);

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
    res.status(500).json({
      success: false,
      message: "Failed to fetch scheme",
      error: error.message,
    });
  }
};


// Update Scheme
exports.updateScheme = async (req, res) => {
  try {
    const scheme = await Scheme.findById(req.params.id);

    if (!scheme) {
      return res.status(404).json({
        success: false,
        message: "Scheme not found",
      });
    }

    const {
      schemeName,
      description,
      schemeType,
      applicableTo,
      startDate,
      endDate,
      termsAndConditions,
      scanTarget,
      eligibilityRequirement,
      allowRepeatClaims,
      rewardAmount,
    } = req.body;

    if (
      startDate &&
      endDate &&
      new Date(endDate) < new Date(startDate)
    ) {
      return res.status(400).json({
        success: false,
        message: "End date cannot be before start date",
      });
    }

    if (schemeName !== undefined) {
      scheme.schemeName = schemeName;
    }

    if (description !== undefined) {
      scheme.description = description;
    }

    if (schemeType !== undefined) {
      scheme.schemeType = schemeType;
    }

    if (applicableTo !== undefined) {
      scheme.applicableTo = applicableTo;
    }

    if (startDate !== undefined) {
      scheme.startDate = startDate;
    }

    if (endDate !== undefined) {
      scheme.endDate = endDate;
    }

    if (termsAndConditions !== undefined) {
      scheme.termsAndConditions = termsAndConditions;
    }

    if (scanTarget !== undefined) {
      scheme.scanTarget = scanTarget;
    }

    if (eligibilityRequirement !== undefined) {
      scheme.eligibilityRequirement = eligibilityRequirement;
    }

    if (allowRepeatClaims !== undefined) {
      scheme.allowRepeatClaims =
        allowRepeatClaims === true || allowRepeatClaims === "true";
    }

    if (rewardAmount !== undefined) {
      scheme.rewardAmount = rewardAmount;
    }

    const settingsError = validatePainterSchemeSettings({
      applicableTo: scheme.applicableTo,
      schemeType: scheme.schemeType,
      scanTarget: scheme.scanTarget,
      eligibilityRequirement: scheme.eligibilityRequirement,
      rewardAmount: scheme.rewardAmount,
    });
    if (settingsError) {
      return res.status(400).json({
        success: false,
        message: settingsError,
      });
    }

    if (req.files?.banner) {
      scheme.banner = req.files.banner[0].path;
    }

    if (req.files?.pdf) {
      scheme.pdf = req.files.pdf[0].path;
    }

    scheme.status = getSchemeStatus(
      scheme.startDate,
      scheme.endDate
    );

    await scheme.save();

    res.status(200).json({
      success: true,
      message: "Scheme updated successfully",
      scheme,
    });
  } catch (error) {
    console.error("Update scheme error:", error);

    if (error.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    res.status(500).json({
      success: false,
      message: "Failed to update scheme",
      error: error.message,
    });
  }
};


// Delete Scheme
exports.deleteScheme = async (req, res) => {
  try {
    const hasClaims = await PainterSchemeClaim.exists({
      scheme: req.params.id,
    });
    if (hasClaims) {
      return res.status(409).json({
        success: false,
        message: "Schemes with painter claims cannot be deleted",
      });
    }

    const scheme = await Scheme.findByIdAndDelete(req.params.id);

    if (!scheme) {
      return res.status(404).json({
        success: false,
        message: "Scheme not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Scheme deleted successfully",
    });
  } catch (error) {
    console.error("Delete scheme error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to delete scheme",
      error: error.message,
    });
  }
};