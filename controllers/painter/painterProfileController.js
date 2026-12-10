const PainterProfile = require("../../models/painter/PainterProfile");
const User = require("../../models/superadmin/User");
const RewardWallet = require("../../models/superadmin/RewardWallet");
const {
  getActivePainterTiers,
  getPainterTierState,
} = require("../../utils/painterLoyaltyTiers");

const getMyProfile = async (req, res) => {
  try {
    const painterId = req.user.userId;

    let profile = await PainterProfile.findOne({
      painterId,
    });

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Painter profile not found",
      });
    }

    const user = await User.findById(painterId)
      .select("status kycStatus kycRemarks")
      .lean();
    const [wallet, tiers] = await Promise.all([
      RewardWallet.findOne({
        user: painterId,
        userType: "PAINTER",
      }).lean(),
      getActivePainterTiers(),
    ]);
    const { currentTier } = getPainterTierState(
      tiers,
      wallet?.currentPoints || 0
    );

    const kycStatus = user?.kycStatus || "NOT_SUBMITTED";
    const profileData = profile.toObject();
    profileData.tier = currentTier?.tierName || "-";
    profileData.kycStatus = kycStatus;
    profileData.accountStatus = user?.status || "ACTIVE";
    profileData.kycRemarks = user?.kycRemarks || "";
    profileData.payoutEligible = kycStatus === "APPROVED";

    res.status(200).json({
      success: true,
      data: profileData,
    });
  } catch (error) {
    console.error("Get Painter Profile Error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch painter profile",
      error: error.message,
    });
  }
};

const createPainterProfile = async (req, res) => {
  try {
    
    const painterId = req.user.userId;

    const existingProfile = await PainterProfile.findOne({
      painterId,
    });

    if (existingProfile) {
      return res.status(400).json({
        success: false,
        message: "Painter profile already exists",
      });
    }

    const {
      name,
      mobile,
      email,
      profileImage,
      city,
      serviceableArea,
      kycStatus,
      joinedAt,
    } = req.body;

    if (!name || !mobile) {
      return res.status(400).json({
        success: false,
        message: "Name and mobile are required",
      });
    }

    const profile = await PainterProfile.create({
      painterId,
      name,
      mobile,
      email,
      profileImage,
      city,
      serviceableArea,
      kycStatus,
      joinedAt,
    });

    res.status(201).json({
      success: true,
      message: "Painter profile created successfully",
      data: profile,
    });
  } catch (error) {
    console.error("Create Painter Profile Error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to create painter profile",
      error: error.message,
    });
  }
};

module.exports = {
  getMyProfile,
  createPainterProfile,
};