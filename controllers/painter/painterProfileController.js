const PainterProfile = require("../../models/painter/PainterProfile");
const User = require("../../models/superadmin/User");
const PainterAddressDetails = require("../../models/painter/PainterAddressDetails");
const PainterBankDetails = require("../../models/painter/PainterBankDetails");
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
      .select("name email mobile address addressLine1 city district state pinCode profilePicture status kycStatus kyc.aadhaarNumber kyc.aadhaarImage kyc.profilePhoto kyc.panNumber kyc.panImage kyc.bankPassbook kyc.cancelledChequeImage kyc.bankAccountNumber kyc.accountHolder kyc.bankName kyc.gstNumber kyc.shopActLicenceNumber kyc.ifscCode")
      .lean();
    const [wallet, tiers, addressDetails, bankDetails] = await Promise.all([
      RewardWallet.findOne({
        user: painterId,
        userType: "PAINTER",
      }).lean(),
      getActivePainterTiers(),
      PainterAddressDetails.findOne({ painterId }).lean(),
      PainterBankDetails.findOne({ painterId }).select("accountHolder bankName").lean(),
    ]);
    const { currentTier } = getPainterTierState(
      tiers,
      wallet?.currentPoints || 0
    );

    const kycStatus = user?.kycStatus || "NOT_SUBMITTED";
    const profileData = profile.toObject();
    profileData.name = profileData.name || user?.name || "";
    profileData.mobile = profileData.mobile || user?.mobile || "";
    const savedEmail = profileData.email || user?.email || "";
    profileData.email = savedEmail.toLowerCase().endsWith("@accounts.invalid")
      ? ""
      : savedEmail;
    profileData.city = addressDetails?.city || profileData.city || user?.city || "";
    profileData.address = addressDetails?.address || user?.address || user?.addressLine1 || "";
    profileData.district = addressDetails?.district || user?.district || "";
    profileData.state = addressDetails?.state || user?.state || "";
    profileData.pinCode = addressDetails?.pinCode || user?.pinCode || "";
    profileData.profileImage = profileData.profileImage || user?.kyc?.profilePhoto || user?.profilePicture || "";
    profileData.tier = currentTier?.tierName || "-";
    profileData.kycStatus = kycStatus;
    profileData.accountStatus = user?.status || "ACTIVE";
    profileData.payoutEligible = kycStatus === "APPROVED";
    profileData.kycDetails = {
      aadhaarNumber: user?.kyc?.aadhaarNumber || "",
      panNumber: user?.kyc?.panNumber || "",
      bankAccountNumber: user?.kyc?.bankAccountNumber || "",
      accountHolder: user?.kyc?.accountHolder || bankDetails?.accountHolder || "",
      bankName: user?.kyc?.bankName || bankDetails?.bankName || "",
      ifscCode: user?.kyc?.ifscCode || "",
      gstNumber: user?.kyc?.gstNumber || "",
      shopActLicenceNumber: user?.kyc?.shopActLicenceNumber || "",
    };
    profileData.kycDocuments = {
      aadhaar: Boolean(user?.kyc?.aadhaarImage),
      profilePhoto: Boolean(user?.kyc?.profilePhoto || profile.profileImage),
      panCard: Boolean(user?.kyc?.panImage),
      bankPassbook: Boolean(user?.kyc?.bankPassbook),
      cancelledCheque: Boolean(user?.kyc?.cancelledChequeImage),
    };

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

const submitMyKyc = async (req, res) => {
  try {
    const painterId = req.user.userId;
    const {
      aadhaarNumber = "",
      accountHolder = "",
      bankName = "",
      bankAccountNumber = "",
      ifscCode = "",
      panNumber = "",
      gstNumber = "",
      shopActLicenceNumber = "",
    } = req.body || {};
    if (!/^\d{12}$/.test(String(aadhaarNumber).trim())) {
      return res.status(400).json({ success: false, message: "Enter a valid 12-digit Aadhaar number" });
    }
    if (!String(bankAccountNumber).trim() || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(ifscCode).trim().toUpperCase())) {
      return res.status(400).json({ success: false, message: "Enter a bank account number and valid IFSC code" });
    }
    if (!String(accountHolder).trim() || !String(bankName).trim()) {
      return res.status(400).json({ success: false, message: "Enter the bank account holder and bank name" });
    }
    if (panNumber && !/^[A-Z]{5}\d{4}[A-Z]$/.test(String(panNumber).trim().toUpperCase())) {
      return res.status(400).json({ success: false, message: "Enter a valid PAN number" });
    }

    const [user, profile] = await Promise.all([
      User.findOne({ _id: painterId, role: "PAINTER" }),
      PainterProfile.findOne({ painterId }),
    ]);
    if (!user || !profile) {
      return res.status(404).json({ success: false, message: "Painter account or profile not found" });
    }
    if (user.kycStatus === "APPROVED") {
      return res.status(409).json({ success: false, message: "KYC is already approved" });
    }

    const uploaded = req.files || {};
    const filePath = (field) => uploaded[field]?.[0]?.path || "";
    const existing = user.kyc?.toObject?.() || user.kyc || {};
    const nextKyc = {
      ...existing,
      aadhaarNumber: String(aadhaarNumber).trim(),
      aadhaarImage: filePath("aadhaar") || existing.aadhaarImage || "",
      profilePhoto: filePath("profilePhoto") || existing.profilePhoto || profile.profileImage || "",
      panNumber: String(panNumber).trim().toUpperCase(),
      panImage: filePath("panCard") || existing.panImage || "",
      gstNumber: String(gstNumber).trim().toUpperCase(),
      shopActLicenceNumber: String(shopActLicenceNumber).trim(),
      accountHolder: String(accountHolder).trim(),
      bankName: String(bankName).trim(),
      bankAccountNumber: String(bankAccountNumber).trim(),
      ifscCode: String(ifscCode).trim().toUpperCase(),
      bankPassbook: filePath("bankPassbook") || existing.bankPassbook || "",
      cancelledChequeImage: filePath("cancelledCheque") || existing.cancelledChequeImage || "",
    };
    const missingDocuments = [];
    if (!nextKyc.aadhaarImage) missingDocuments.push("Aadhaar");
    if (!nextKyc.profilePhoto) missingDocuments.push("Profile Photo");
    if (!nextKyc.bankPassbook && !nextKyc.cancelledChequeImage) {
      missingDocuments.push("Bank Passbook or Cancelled Cheque");
    }
    if (missingDocuments.length) {
      return res.status(400).json({
        success: false,
        message: "Upload all required Painter KYC documents",
        missingDocuments,
      });
    }

    user.kyc = nextKyc;
    user.kycStatus = "PENDING";
    user.kycRemarks = "";
    if (filePath("profilePhoto")) profile.profileImage = filePath("profilePhoto");
    profile.kycStatus = "Pending";
    await Promise.all([user.save(), profile.save()]);

    return res.status(200).json({
      success: true,
      message: "KYC submitted for verification",
      kycStatus: user.kycStatus,
    });
  } catch (error) {
    console.error("Submit Painter KYC error:", error);
    if (error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: "Failed to submit KYC" });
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
  submitMyKyc,
  createPainterProfile,
};