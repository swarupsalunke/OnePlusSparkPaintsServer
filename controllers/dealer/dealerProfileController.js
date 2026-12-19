const DealerProfile = require("../../models/dealer/DealerProfile");
const User = require("../../models/superadmin/User");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");

const getDealerId = (req) => {
  return req.user?._id || req.user?.id || req.user?.userId;
};

const getDealerProfile = async (req, res) => {
  try {
    const dealerId = getDealerId(req);
    if (!mongoose.isValidObjectId(dealerId)) {
      return res.status(401).json({ success: false, message: "Dealer authentication required" });
    }
    const dealer = await User.findOne({ _id: dealerId, role: "DEALER" })
      .select("name email mobile address city district state pinCode")
      .lean();
    if (!dealer) {
      return res.status(404).json({
        success: false,
        message: "Dealer account not found",
      });
    }

    const profile = await DealerProfile.findOneAndUpdate(
      { dealer: dealerId },
      {
        $setOnInsert: {
          dealer: dealerId,
          dealerName: dealer.name,
          email: dealer.email,
          mobileNumber: dealer.mobile,
          businessAddress: dealer.address,
          city: dealer.city,
          district: dealer.district,
          state: dealer.state,
          pinCode: dealer.pinCode,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).populate("dealer", "name email mobile role");
    const profileData = profile.toObject();
    profileData.dealerName = profileData.dealerName || dealer.name;
    profileData.mobileNumber = profileData.mobileNumber || dealer.mobile;
    profileData.email = profileData.email || dealer.email;
    profileData.businessAddress = profileData.businessAddress || dealer.address;
    profileData.city = profileData.city || dealer.city;
    profileData.district = profileData.district || dealer.district;
    profileData.state = profileData.state || dealer.state;
    profileData.pinCode = profileData.pinCode || dealer.pinCode;

    return res.status(200).json({
      success: true,
      profile: profileData,
    });
  } catch (error) {
    console.error("Get dealer profile error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch dealer profile",
      error: error.message,
    });
  }
};

const getDealerKycStatus = async (req, res) => {
  try {
    const dealerId = getDealerId(req);
    if (!mongoose.isValidObjectId(dealerId)) {
      return res.status(401).json({ success: false, message: "Dealer authentication required" });
    }
    const dealer = await User.findOne({ _id: dealerId, role: "DEALER" })
      .select("kyc kycStatus kycRemarks")
      .lean();
    if (!dealer) return res.status(404).json({ success: false, message: "Dealer account not found" });
    const kyc = dealer.kyc || {};
    return res.status(200).json({
      success: true,
      kycStatus: dealer.kycStatus || "NOT_SUBMITTED",
      remarks: dealer.kycRemarks || "",
      details: {
        aadhaarNumber: kyc.aadhaarNumber || "",
        panNumber: kyc.panNumber || "",
        gstNumber: kyc.gstNumber || "",
        shopActLicenceNumber: kyc.shopActLicenceNumber || "",
        bankAccountNumber: kyc.bankAccountNumber || "",
        ifscCode: kyc.ifscCode || "",
      },
      documents: {
        aadhaar: Boolean(kyc.aadhaarImage),
        panCard: Boolean(kyc.panImage),
        gstCertificate: Boolean(kyc.gstCertificate),
        shopPhotograph: Boolean(kyc.shopPhotograph),
        cancelledCheque: Boolean(kyc.cancelledChequeImage),
        bankPassbook: Boolean(kyc.bankPassbook),
      },
    });
  } catch (error) {
    console.error("Get Dealer KYC status error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Dealer KYC status" });
  }
};

const submitDealerKyc = async (req, res) => {
  const dealerId = getDealerId(req);
  const {
    aadhaarNumber = "",
    panNumber = "",
    gstNumber = "",
    shopActLicenceNumber = "",
    bankAccountNumber = "",
    ifscCode = "",
  } = req.body || {};
  const files = req.files || {};
  const getFileUrl = (field) => files[field]?.[0]?.path || "";
  if (!/^\d{12}$/.test(String(aadhaarNumber).trim())) {
    return res.status(400).json({ success: false, message: "Enter a valid 12-digit Aadhaar number" });
  }
  if (panNumber && !/^[A-Z]{5}\d{4}[A-Z]$/.test(String(panNumber).trim().toUpperCase())) {
    return res.status(400).json({ success: false, message: "Enter a valid PAN number" });
  }
  if (!String(bankAccountNumber).trim() || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(ifscCode).trim().toUpperCase())) {
    return res.status(400).json({ success: false, message: "Enter a bank account number and valid IFSC code" });
  }

  try {
    if (!mongoose.isValidObjectId(dealerId)) {
      return res.status(401).json({ success: false, message: "Dealer authentication required" });
    }
    const dealer = await User.findOne({ _id: dealerId, role: "DEALER" });
    if (!dealer) return res.status(404).json({ success: false, message: "Dealer account not found" });
    if (dealer.kycStatus === "APPROVED") {
      return res.status(409).json({ success: false, message: "Dealer KYC is already approved" });
    }

    const currentKyc = dealer.kyc?.toObject?.() || dealer.kyc || {};
    const nextKyc = {
      ...currentKyc,
      aadhaarNumber: String(aadhaarNumber).trim(),
      aadhaarImage: getFileUrl("aadhaar") || currentKyc.aadhaarImage || "",
      panNumber: String(panNumber).trim().toUpperCase(),
      panImage: getFileUrl("panCard") || currentKyc.panImage || "",
      gstNumber: String(gstNumber).trim().toUpperCase(),
      gstCertificate: getFileUrl("gstCertificate") || currentKyc.gstCertificate || "",
      shopActLicenceNumber: String(shopActLicenceNumber).trim(),
      shopPhotograph: getFileUrl("shopPhotograph") || currentKyc.shopPhotograph || "",
      businessLicence: getFileUrl("businessLicence") || currentKyc.businessLicence || "",
      bankAccountNumber: String(bankAccountNumber).trim(),
      ifscCode: String(ifscCode).trim().toUpperCase(),
      cancelledChequeImage: getFileUrl("cancelledCheque") || currentKyc.cancelledChequeImage || "",
      bankPassbook: getFileUrl("bankPassbook") || currentKyc.bankPassbook || "",
    };
    const requiredDocuments = [
      ["Aadhaar", nextKyc.aadhaarImage],
      ["Shop Photograph", nextKyc.shopPhotograph],
      ["Cancelled Cheque", nextKyc.cancelledChequeImage],
      ["Bank Passbook", nextKyc.bankPassbook],
    ];
    const missingDocuments = requiredDocuments
      .filter(([, path]) => !path)
      .map(([name]) => name);
    if (missingDocuments.length) {
      return res.status(400).json({
        success: false,
        message: "Upload all required Dealer KYC documents",
        missingDocuments,
      });
    }

    dealer.kyc = nextKyc;
    dealer.kycStatus = "PENDING";
    dealer.kycRemarks = "";
    await dealer.save();
    return res.status(200).json({
      success: true,
      message: "Dealer KYC submitted for Company Admin approval",
      kycStatus: dealer.kycStatus,
    });
  } catch (error) {
    console.error("Submit Dealer KYC error:", error);
    if (error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: "Failed to submit Dealer KYC" });
  }
};

const createOrUpdateDealerProfile = async (req, res) => {
  try {
    const dealerId = getDealerId(req);
    if (!mongoose.isValidObjectId(dealerId)) {
      return res.status(401).json({ success: false, message: "Dealer authentication required" });
    }
    const {
      dealerName,
      businessName,
      mobileNumber,
      email,
      registrationDate,
      businessAddress,
      city,
      district,
      state,
      pinCode,
      bankName,
      accountHolder,
    } = req.body;

    const normalizedEmail = String(email || "").trim().toLowerCase();
    const normalizedMobile = String(mobileNumber || "").replace(/\D/g, "");
    const requiredFields = [
      dealerName,
      businessName,
      normalizedMobile,
      normalizedEmail,
      businessAddress,
      city,
      district,
      state,
      pinCode,
    ];
    if (requiredFields.some((value) => !String(value || "").trim())) {
      return res.status(400).json({ success: false, message: "Complete all required personal and business details" });
    }
    if (!/^\d{10}$/.test(normalizedMobile)) {
      return res.status(400).json({ success: false, message: "Enter a valid 10-digit mobile number" });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: "Enter a valid email address" });
    }
    if (!/^\d{6}$/.test(String(pinCode).trim())) {
      return res.status(400).json({ success: false, message: "Enter a valid 6-digit pincode" });
    }

    const dealer = await User.findOne({ _id: dealerId, role: "DEALER" });
    if (!dealer) {
      return res.status(404).json({ success: false, message: "Dealer account not found" });
    }
    const existingAccount = await User.findOne({
      _id: { $ne: dealerId },
      $or: [{ email: normalizedEmail }, { mobile: normalizedMobile }],
    }).select("_id");
    if (existingAccount) {
      return res.status(409).json({ success: false, message: "That email or mobile number is already in use" });
    }

    dealer.name = String(dealerName).trim();
    dealer.email = normalizedEmail;
    dealer.mobile = normalizedMobile;
    dealer.address = String(businessAddress).trim();
    dealer.addressLine1 = String(businessAddress).trim();
    dealer.city = String(city).trim();
    dealer.district = String(district).trim();
    dealer.state = String(state).trim();
    dealer.pinCode = String(pinCode).trim();
    const [, profile] = await Promise.all([
      dealer.save(),
      DealerProfile.findOneAndUpdate(
        { dealer: dealerId },
        {
          $set: {
            dealer: dealerId,
            dealerName: String(dealerName).trim(),
            businessName: String(businessName).trim(),
            mobileNumber: normalizedMobile,
            email: normalizedEmail,
            registrationDate: registrationDate || null,
            businessAddress: String(businessAddress).trim(),
            city: String(city).trim(),
            district: String(district).trim(),
            state: String(state).trim(),
            pinCode: String(pinCode).trim(),
            "bankDetails.bankName": String(bankName || "").trim(),
            "bankDetails.accountHolder": String(accountHolder || "").trim(),
          },
        },
        { returnDocument: "after", upsert: true, runValidators: true }
      ),
    ]);

    res.status(200).json({
      success: true,
      message: "Dealer profile updated successfully",
      profile,
    });
  } catch (error) {
    console.error("Update dealer profile error:", error);
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "That email or mobile number is already in use" });
    }

    res.status(500).json({
      success: false,
      message: "Failed to update dealer profile",
      error: error.message,
    });
  }
};

const updateBankDetails = async (req, res) => {
  try {
    const dealerId = getDealerId(req);

    const {
      bankName,
      accountHolder,
      accountNumber,
      ifsc,
    } = req.body;

    const profile = await DealerProfile.findOneAndUpdate(
      { dealer: dealerId },
      {
        $set: {
          "bankDetails.bankName": bankName || "",
          "bankDetails.accountHolder": accountHolder || "",
          "bankDetails.accountNumber": accountNumber || "",
          "bankDetails.ifsc": ifsc || "",
        },
      },
      {
        returnDocument: "after",
        upsert: true,
        runValidators: true,
      }
    );

    res.status(200).json({
      success: true,
      message: "Bank details updated successfully",
      profile,
    });
  } catch (error) {
    console.error("Update bank details error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to update bank details",
      error: error.message,
    });
  }
};

const updateProfilePicture = async (req, res) => {
  try {
    const dealerId = getDealerId(req);

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Profile picture is required",
      });
    }

    const profilePicture = req.file.path;

    const profile = await DealerProfile.findOneAndUpdate(
      { dealer: dealerId },
      {
        $set: {
          profilePicture,
        },
      },
      {
        returnDocument: "after",
        upsert: true,
        runValidators: true,
      }
    );

    res.status(200).json({
      success: true,
      message: "Profile picture updated successfully",
      profilePicture: profile.profilePicture,
      profile,
    });
  } catch (error) {
    console.error("Update profile picture error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to update profile picture",
      error: error.message,
    });
  }
};

const updateNotificationPreferences = async (req, res) => {
  try {
    const dealerId = getDealerId(req);

    const {
      orderUpdates,
      paymentUpdates,
      rewardUpdates,
      promotionalCampaigns,
    } = req.body;

    const profile = await DealerProfile.findOneAndUpdate(
      { dealer: dealerId },
      {
        $set: {
          "notificationPreferences.orderUpdates":
            orderUpdates ?? true,
          "notificationPreferences.paymentUpdates":
            paymentUpdates ?? true,
          "notificationPreferences.rewardUpdates":
            rewardUpdates ?? true,
          "notificationPreferences.promotionalCampaigns":
            promotionalCampaigns ?? true,
        },
      },
      {
        returnDocument: "after",
        upsert: true,
        runValidators: true,
      }
    );

    res.status(200).json({
      success: true,
      message: "Notification preferences updated successfully",
      profile,
    });
  } catch (error) {
    console.error("Update notification preferences error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to update notification preferences",
      error: error.message,
    });
  }
};

const changeDealerPassword = async (req, res) => {
  try {
    const dealerId = getDealerId(req);

    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Current password and new password are required",
      });
    }

    const dealer = await User.findById(dealerId);

    if (!dealer) {
      return res.status(404).json({
        success: false,
        message: "Dealer not found",
      });
    }

    const isMatch = await bcrypt.compare(
      currentPassword,
      dealer.password
    );

    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: "Current password is incorrect",
      });
    }

    dealer.password = await bcrypt.hash(newPassword, 10);

    await dealer.save();

    res.status(200).json({
      success: true,
      message: "Password changed successfully",
    });
  } catch (error) {
    console.error("Change password error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to change password",
      error: error.message,
    });
  }
};

module.exports = {
  getDealerProfile,
  getDealerKycStatus,
  submitDealerKyc,
  createOrUpdateDealerProfile,
  updateBankDetails,
  updateProfilePicture,
  updateNotificationPreferences,
  changeDealerPassword,
};