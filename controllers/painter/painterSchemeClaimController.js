const mongoose = require("mongoose");
const PainterBarcodeScan = require("../../models/painter/PainterBarcodeScan");
const PainterProfile = require("../../models/painter/PainterProfile");
const PainterSchemeClaim = require("../../models/painter/PainterSchemeClaim");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");
const RewardWallet = require("../../models/superadmin/RewardWallet");
const Scheme = require("../../models/superadmin/schemeModel");
const User = require("../../models/superadmin/User");
const { getPainterSchemeAvailabilityFilter } = require("../../utils/painterSchemeAvailability");
const {
  getAvailableScanCodes,
  getSchemeScanWindow,
  isPainterSchemeClaimConfigurationValid,
} = require("../../utils/painterSchemeClaimPolicy");

const CLAIMABLE_STATUSES = ["PENDING", "APPROVED"];

const createError = (statusCode, message) =>
  Object.assign(new Error(message), { statusCode });

const getPainterId = (req) => {
  const painterId = req.user?.userId || req.user?._id || req.user?.id;
  if (!painterId || !mongoose.isValidObjectId(painterId)) {
    throw createError(401, "Painter authentication required");
  }
  return painterId;
};

const getPainterAccount = async (painterId, session) => {
  const userQuery = User.findById(painterId);
  const profileQuery = PainterProfile.findOne({ painterId });
  if (session) {
    userQuery.session(session);
    profileQuery.session(session);
  }
  const [user, profile] = await Promise.all([
    userQuery.lean(),
    profileQuery.lean(),
  ]);

  if (
    !user ||
    user.role !== "PAINTER" ||
    user.status !== "ACTIVE" ||
    user.isManuallyInactive ||
    !profile
  ) {
    throw createError(403, "An active registered painter account is required");
  }

  return user;
};

const validateSchemeConfiguration = (scheme) => {
  if (!isPainterSchemeClaimConfigurationValid(scheme)) {
    throw createError(409, "This scheme is not configured for painter claims");
  }
};

const validateEligibility = (scheme, user) => {
  if (
    scheme.eligibilityRequirement === "KYC_APPROVED" &&
    user.kycStatus !== "APPROVED"
  ) {
    throw createError(403, "Approved KYC is required for this scheme");
  }
};

const getProgress = async (painterId, scheme, session) => {
  const claimsQuery = PainterSchemeClaim.find({
    painter: painterId,
    scheme: scheme._id,
  }).sort({ claimSequence: 1 });
  if (session) claimsQuery.session(session);
  const claims = await claimsQuery.lean();

  const claimableClaims = claims.filter((claim) =>
    CLAIMABLE_STATUSES.includes(claim.status)
  );
  const reservedCodes = claimableClaims.flatMap(
    (claim) => claim.validScanCodes || []
  );
  const scansQuery = PainterBarcodeScan.find({
    painter: painterId,
    scanStatus: "VALID",
    createdAt: getSchemeScanWindow(scheme),
  })
    .sort({ createdAt: 1, _id: 1 })
    .select("scanCode");
  if (session) scansQuery.session(session);
  const scans = await scansQuery.lean();

  const availableScanCodes = getAvailableScanCodes(scans, reservedCodes);
  const alreadyClaimed = claimableClaims.length > 0;
  const canRepeat = scheme.allowRepeatClaims === true;

  return {
    scanTarget: scheme.scanTarget,
    eligibleScanCount: availableScanCodes.length,
    progress: Math.min(availableScanCodes.length, scheme.scanTarget || 0),
    available: canRepeat || !alreadyClaimed,
    claimStatus: claims.length ? claims[claims.length - 1].status : null,
    canClaim:
      Number.isInteger(scheme.scanTarget) &&
      scheme.scanTarget > 0 &&
      (canRepeat || !alreadyClaimed) &&
      availableScanCodes.length >= scheme.scanTarget,
    allowRepeatClaims: canRepeat,
    claims,
  };
};

exports.getPainterSchemeClaimProgress = async (req, res) => {
  try {
    const painterId = getPainterId(req);
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid scheme ID",
      });
    }
    const session = await mongoose.startSession();

    try {
      const scheme = await Scheme.findOne({
        ...getPainterSchemeAvailabilityFilter(),
        _id: req.params.id,
      })
        .session(session)
        .lean();

      if (!scheme) {
        return res.status(404).json({
          success: false,
          message: "Scheme not found or no longer active",
        });
      }

      const user = await getPainterAccount(painterId, session);
      let configurationAvailable = true;
      let configurationMessage = "";
      try {
        validateSchemeConfiguration(scheme);
      } catch (error) {
        if (error.statusCode !== 409) throw error;
        configurationAvailable = false;
        configurationMessage = error.message;
      }

      const progress = await getProgress(painterId, scheme, session);
      const eligible =
        scheme.eligibilityRequirement !== "KYC_APPROVED" ||
        user.kycStatus === "APPROVED";

      return res.status(200).json({
        success: true,
        ...progress,
        configurationAvailable,
        configurationMessage,
        eligible,
        eligibilityMessage: eligible
          ? ""
          : "Approved KYC is required for this scheme",
        canClaim:
          configurationAvailable && eligible && progress.canClaim,
      });
    } finally {
      await session.endSession();
    }
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Get painter scheme claim progress error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch scheme claim progress",
    });
  }
};

exports.getPainterSchemeClaims = async (req, res) => {
  try {
    const painterId = getPainterId(req);
    await getPainterAccount(painterId, null);

    const claims = await PainterSchemeClaim.find({ painter: painterId })
      .populate("scheme", "schemeId schemeName schemeType")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      claims,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Get painter scheme claims error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch scheme claims",
    });
  }
};

exports.createPainterSchemeClaim = async (req, res) => {
  let session;
  let createdClaim;

  try {
    const painterId = getPainterId(req);
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid scheme ID",
      });
    }
    session = await mongoose.startSession();

    await session.withTransaction(async () => {
      const scheme = await Scheme.findOne({
        ...getPainterSchemeAvailabilityFilter(),
        _id: req.params.id,
      }).session(session);

      if (!scheme) {
        throw createError(404, "Scheme not found or no longer active");
      }

      const user = await getPainterAccount(painterId, session);
      validateSchemeConfiguration(scheme);
      validateEligibility(scheme, user);

      const existingClaims = await PainterSchemeClaim.find({
        painter: painterId,
        scheme: scheme._id,
      })
        .session(session)
        .sort({ claimSequence: 1 });
      const blockingClaim = existingClaims.some((claim) =>
        CLAIMABLE_STATUSES.includes(claim.status)
      );

      if (!scheme.allowRepeatClaims && blockingClaim) {
        throw createError(409, "A claim is already pending or approved");
      }

      const reservedCodes = existingClaims
        .filter((claim) => CLAIMABLE_STATUSES.includes(claim.status))
        .flatMap((claim) => claim.validScanCodes || []);
      const scans = await PainterBarcodeScan.find({
        painter: painterId,
        scanStatus: "VALID",
        createdAt: getSchemeScanWindow(scheme),
      })
        .session(session)
        .sort({ createdAt: 1, _id: 1 })
        .select("scanCode")
        .lean();
      const availableScanCodes = getAvailableScanCodes(scans, reservedCodes);

      if (availableScanCodes.length < scheme.scanTarget) {
        throw createError(
          400,
          `Scan ${scheme.scanTarget} unique valid product codes before claiming`
        );
      }

      const rewardType =
        scheme.schemeType === "REWARD"
          ? "POINTS"
          : scheme.schemeType === "CASHBACK"
            ? "CASH"
            : "DISCOUNT";
      const [claim] = await PainterSchemeClaim.create(
        [
          {
            scheme: scheme._id,
            painter: painterId,
            claimSequence: existingClaims.length + 1,
            scanTarget: scheme.scanTarget,
            eligibilityRequirement: scheme.eligibilityRequirement,
            validScanCodes: availableScanCodes.slice(0, scheme.scanTarget),
            rewardType,
            rewardAmount:
              rewardType === "DISCOUNT" ? 0 : scheme.rewardAmount,
            status: "PENDING",
            history: [
              {
                status: "PENDING",
                actor: painterId,
                note: "Claim submitted by painter",
              },
            ],
          },
        ],
        { session }
      );

      createdClaim = claim;
    });

    return res.status(201).json({
      success: true,
      message: "Scheme claim submitted for admin review",
      claim: createdClaim,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A claim using these scans was submitted concurrently",
      });
    }

    console.error("Create painter scheme claim error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to submit scheme claim",
    });
  } finally {
    if (session) await session.endSession();
  }
};

exports.getPainterSchemeProgress = getProgress;

