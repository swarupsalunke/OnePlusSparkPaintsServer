const bcrypt = require("bcryptjs");
const User = require("../../models/superadmin/User");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const OTP = require("../../models/superadmin/OTP");
const mongoose = require("mongoose");
const Store = require("../../models/superadmin/Store");
const PainterProfile = require("../../models/painter/PainterProfile");
const DealerProfile = require("../../models/dealer/DealerProfile");
const sendPasswordResetEmail = require("../../services/passwordResetEmailService");

const PAINTER_CHANNEL_TYPES = ["STORE", "DEALER", "FRANCHISE", "SALES_EXECUTIVE"];

const normalizeMobile = (value) => String(value || "").replace(/\D/g, "");

const isValidMobile = (mobile) => /^\d{10}$/.test(mobile);

const getPainterStoreFilter = (type, storeId) => ({
  ...(storeId ? { _id: storeId } : {}),
  isDraft: { $ne: true },
  status: "ACTIVE",
  ownershipType: type === "FRANCHISE"
    ? "FRANCHISE_OWNED"
    : { $in: ["COMPANY_OWNED", ""] },
});

const generateUserId = async () => {
  const lastUser = await User.findOne({ userId: /^USR\d+$/ })
    .sort({ createdAt: -1 })
    .select("userId")
    .lean();
  const lastNumber = Number(lastUser?.userId?.match(/^USR(\d+)$/)?.[1] || 0);
  return `USR${String(lastNumber + 1).padStart(3, "0")}`;
};

const resolvePainterChannel = async (type, channelId) => {
  if (!PAINTER_CHANNEL_TYPES.includes(type) || !mongoose.isValidObjectId(channelId)) {
    return null;
  }

  if (type === "STORE" || type === "FRANCHISE") {
    const store = await Store.findOne(getPainterStoreFilter(type, channelId))
      .select("_id storeName storeCode")
      .lean();
    return store
      ? { id: String(store._id), name: store.storeName, code: store.storeCode }
      : null;
  }

  if (type === "DEALER") {
    const dealer = await User.findOne({
      _id: channelId,
      role: "DEALER",
      status: "ACTIVE",
      kycStatus: "APPROVED",
    })
      .select("_id name userId")
      .lean();
    if (!dealer) return null;
    const profile = await DealerProfile.findOne({ dealer: dealer._id })
      .select("businessName")
      .lean();
    return {
      id: String(dealer._id),
      name: profile?.businessName || dealer.name,
      code: dealer.userId,
    };
  }

  const salesExecutive = await User.findOne({
    _id: channelId,
    role: "SALES_EXECUTIVE",
    status: "ACTIVE",
  })
    .select("_id name userId")
    .lean();
  return salesExecutive
    ? { id: String(salesExecutive._id), name: salesExecutive.name, code: salesExecutive.userId }
    : null;
};

const getRegistrationChannels = async (req, res) => {
  const type = String(req.query.type || "").trim().toUpperCase();
  if (!PAINTER_CHANNEL_TYPES.includes(type)) {
    return res.status(400).json({ success: false, message: "Select a valid Painter channel type" });
  }

  try {
    let channels = [];
    if (type === "STORE" || type === "FRANCHISE") {
      const stores = await Store.find(getPainterStoreFilter(type))
        .select("_id storeName")
        .sort({ storeName: 1 })
        .lean();
      channels = stores.map((store) => ({ id: String(store._id), name: store.storeName }));
    } else if (type === "DEALER") {
      const dealers = await User.find({
        role: "DEALER",
        status: "ACTIVE",
        kycStatus: "APPROVED",
      })
        .select("_id name")
        .sort({ name: 1 })
        .lean();
      const dealerIds = dealers.map((dealer) => dealer._id);
      const profiles = await DealerProfile.find({ dealer: { $in: dealerIds } })
        .select("dealer businessName")
        .lean();
      const businessNames = new Map(
        profiles.map((profile) => [String(profile.dealer), profile.businessName])
      );
      channels = dealers.map((dealer) => ({
        id: String(dealer._id),
        name: businessNames.get(String(dealer._id)) || dealer.name,
      }));
    } else {
      const salesExecutives = await User.find({ role: "SALES_EXECUTIVE", status: "ACTIVE" })
        .select("_id name")
        .sort({ name: 1 })
        .lean();
      channels = salesExecutives.map((salesExecutive) => ({
        id: String(salesExecutive._id),
        name: salesExecutive.name,
      }));
    }

    return res.status(200).json({ success: true, channels });
  } catch (error) {
    console.error("Get registration channels error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch registration channels" });
  }
};

const registerUser = async (req, res) => {
  try {
    const role = String(req.body.role || "").trim().toUpperCase();
    const mobile = normalizeMobile(req.body.mobile);
    const password = String(req.body.password || "");
    const confirmPassword = String(req.body.confirmPassword || "");
    if (!["PAINTER", "DEALER", "FRANCHISE_MANAGER"].includes(role)) {
      return res.status(400).json({ success: false, message: "Only Painter, Dealer and Franchise Owner accounts can be created here" });
    }
    if (!isValidMobile(mobile)) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid 10-digit mobile number",
      });
    }
    if (password.length < 8) {
      return res.status(400).json({ success: false, message: "Password must be at least 8 characters" });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ success: false, message: "Password and confirmation do not match" });
    }

    let accountName;
    let email = "";
    let channel = null;
    let addressDetails = {};
    if (role === "PAINTER") {
      accountName = String(req.body.name || req.body.painterName || "").trim();
      email = String(req.body.email || "").trim().toLowerCase();
      const channelType = String(req.body.channelType || "").trim().toUpperCase();
      channel = await resolvePainterChannel(channelType, req.body.channelId);
      if (!accountName || !email || !channel) {
        return res.status(400).json({
          success: false,
          message: !accountName
            ? "Painter name is required"
            : !email
              ? "Painter email is required"
              : "Select an active channel",
        });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ success: false, message: "Enter a valid email address" });
      }
    } else {
      accountName = role === "DEALER"
        ? String(req.body.ownerName || "").trim()
        : String(req.body.name || "").trim();
      const businessName = String(req.body.businessName || "").trim();
      email = String(req.body.email || "").trim().toLowerCase();
      const state = String(req.body.state || "").trim();
      const district = String(req.body.district || "").trim();
      const city = String(req.body.city || "").trim();
      const address = String(req.body.address || "").trim();
      const pinCode = String(req.body.pinCode || "").trim();
      if (
        !accountName ||
        !email ||
        !state ||
        !district ||
        !city ||
        !address ||
        !pinCode ||
        (role === "DEALER" && !businessName)
      ) {
        return res.status(400).json({
          success: false,
          message: role === "DEALER"
            ? "Complete all required Dealer details"
            : "Complete all required Franchise Owner details",
        });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ success: false, message: "Enter a valid email address" });
      }
      if (!/^\d{6}$/.test(pinCode)) {
        return res.status(400).json({ success: false, message: "Enter a valid 6-digit pincode" });
      }
      addressDetails = { businessName, state, district, city, address, pinCode };
    }

    const existingUser = await User.findOne({
      $or: [{ email }, { mobile }],
    }).select("_id");
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "An account with this mobile number or email already exists",
      });
    }

    const userId = await generateUserId();
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.create({
      name: accountName,
      userId,
      email,
      mobile,
      password: hashedPassword,
      role,
      ...(role === "PAINTER"
        ? {
            status: "ACTIVE",
            kycStatus: "NOT_SUBMITTED",
          }
        : {
            status: "PENDING",
            kycStatus: "NOT_SUBMITTED",
            address: addressDetails.address,
            addressLine1: addressDetails.address,
            state: addressDetails.state,
            district: addressDetails.district,
            city: addressDetails.city,
            pinCode: addressDetails.pinCode,
          }),
    });

    try {
      if (role === "PAINTER") {
        await PainterProfile.create({
          painterId: user._id,
          name: accountName,
          mobile,
          email,
          registrationSource: {
            type: String(req.body.channelType).trim().toUpperCase(),
            referenceId: channel.id,
            channelCode: channel.code,
            name: channel.name,
            assignedAt: new Date(),
          },
          kycStatus: "Pending",
        });
      } else if (role === "DEALER") {
        await DealerProfile.create({
          dealer: user._id,
          dealerName: accountName,
          businessName: addressDetails.businessName,
          mobileNumber: mobile,
          email,
          businessAddress: addressDetails.address,
          city: addressDetails.city,
          district: addressDetails.district,
          state: addressDetails.state,
          pinCode: addressDetails.pinCode,
        });
      }
    } catch (profileError) {
      await User.deleteOne({ _id: user._id });
      throw profileError;
    }

    return res.status(201).json({
      success: true,
      message: role === "DEALER"
        ? "Dealer account created. Sign in to submit your KYC for Admin approval."
        : role === "FRANCHISE_MANAGER"
          ? "Franchise Owner account created and is pending Admin approval. Admin will create and assign the Franchise before enabling access."
          : "Painter account created. You can now sign in with your email or mobile number.",
      user: {
        id: user._id,
        userId: user.userId,
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        role: user.role,
        permissions: user.permissions || [],
        status: user.status,
        kycStatus: user.kycStatus,
      },
    });
  } catch (error) {
    console.error("Register account error:", error);
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "An account with these details already exists" });
    }
    if (error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: "Failed to create account" });
  }
};

const loginUser = async (req, res) => {
  try {
    const { email, identifier, mobile, password } = req.body;
    const loginIdentifier = String(identifier || email || mobile || "").trim();

    // 1. Check required fields
    if (!loginIdentifier || !password) {
      return res.status(400).json({
        success: false,
        message: "Email or mobile number and password are required",
      });
    }

    // Check database connection state
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        message: "Database connection is not ready. Please try again shortly.",
      });
    }

    // 2. Find user
    const mobileIdentifier = normalizeMobile(loginIdentifier);
    const userFilter = isValidMobile(mobileIdentifier)
      ? {
          $or: [
            { email: loginIdentifier.toLowerCase() },
            { mobile: mobileIdentifier },
          ],
        }
      : { email: loginIdentifier.toLowerCase() };
    const user = await User.findOne(userFilter);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }


    // Allow ACTIVE and INACTIVE users to login
    const pendingDealerKyc = user.role === "DEALER" &&
      user.status === "PENDING" &&
      user.kycStatus !== "APPROVED";
    if (
      ["BLOCKED", "SUSPENDED"].includes(user.status) ||
      (user.status === "PENDING" && !pendingDealerKyc)
    ) {
      return res.status(403).json({
        success: false,
        message: "Your account is not allowed to login",
      });
    }

    // 4. Compare password
    const isPasswordCorrect = await bcrypt.compare(
      password,
      user.password
    );

    if (!isPasswordCorrect) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // 5. Generate JWT
    const token = jwt.sign(
      {
        userId: user._id,
        role: user.role,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "1d",
      }
    );

    // 6. Update last login
    user.lastLogin = new Date();
    await user.save();

    // 7. Send response
    res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        role: user.role,
        status: user.status,
        kycStatus: user.kycStatus,
        payoutEligible: user.role === "PAINTER"
          ? user.kycStatus === "APPROVED"
          : true,
      },
    });
  } catch (error) {
    console.error("Login error:", error.message);

    res.status(500).json({
      success: false,
      message: error.message || "Server error",
    });
  }
};

const sendForgotPasswordOTP = async (req, res) => {
  try {
    const { identifier } = req.body;

    if (typeof identifier !== "string" || !identifier.trim()) {
      return res.status(400).json({
        success: false,
        message: "Email address is required",
      });
    }

    const normalizedIdentifier = identifier.trim();

    const user = await User.findOne({
      email: normalizedIdentifier.toLowerCase(),
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "No account found with this email address",
      });
    }

    // Allow only ACTIVE and INACTIVE users to login
    if (!["ACTIVE", "INACTIVE"].includes(user.status)) {
      return res.status(403).json({
        success: false,
        message: "Your account is not allowed to login",
      });
    }

    // Check 45-second resend restriction
    const existingOTP = await OTP.findOne({
      userId: user._id,
      verified: false,
    }).sort({ createdAt: -1 });

    if (existingOTP) {
      const secondsPassed =
        (Date.now() - existingOTP.lastSentAt.getTime()) / 1000;

      if (secondsPassed < 45) {
        const remainingSeconds = Math.ceil(45 - secondsPassed);

        return res.status(429).json({
          success: false,
          message: `Please wait ${remainingSeconds} seconds before requesting another OTP`,
          remainingSeconds,
        });
      }
    }

    // Generate 6-digit OTP
    const otp = crypto.randomInt(100000, 1000000).toString();

    // OTP expires after 10 minutes
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    const otpRecord = await OTP.create({
      userId: user._id,
      otp,
      expiresAt,
      lastSentAt: new Date(),
    });

    try {
      await sendPasswordResetEmail(user.email, otp);
    } catch (error) {
      await OTP.deleteOne({ _id: otpRecord._id });
      throw error;
    }

    await OTP.deleteMany({
      userId: user._id,
      _id: { $ne: otpRecord._id },
    });

    res.status(200).json({
      success: true,
      message: "OTP sent successfully",
      expiresIn: 600,
      resendAfter: 45,
    });
  } catch (error) {
    console.error("Send OTP error:", error.message);

    res.status(error.code === "SMTP_NOT_CONFIGURED" ? 503 : 502).json({
      success: false,
      message: "Unable to send OTP email. Please try again later.",
    });
  }
};

const verifyForgotPasswordOTP = async (req, res) => {
  try {
    const { identifier, otp } = req.body;

    if (
      typeof identifier !== "string" ||
      !identifier.trim() ||
      typeof otp !== "string" ||
      !/^\d{6}$/.test(otp)
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid email address and 6-digit OTP are required",
      });
    }

    const normalizedIdentifier = identifier.trim();

    const user = await User.findOne({
      email: normalizedIdentifier.toLowerCase(),
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const otpRecord = await OTP.findOne({
      userId: user._id,
      verified: false,
    }).sort({ createdAt: -1 });

    if (!otpRecord) {
      return res.status(400).json({
        success: false,
        message: "OTP not found or already used",
      });
    }

    if (otpRecord.failedAttempts >= 5) {
      return res.status(429).json({
        success: false,
        message: "Too many incorrect attempts. Please request a new OTP.",
      });
    }

    // Check expiry
    if (new Date() > otpRecord.expiresAt) {
      await OTP.deleteOne({ _id: otpRecord._id });

      return res.status(400).json({
        success: false,
        message: "OTP has expired",
      });
    }

    // Check OTP
    if (otpRecord.otp !== otp) {
      await OTP.updateOne(
        {
          _id: otpRecord._id,
          verified: false,
          failedAttempts: { $lt: 5 },
        },
        { $inc: { failedAttempts: 1 } }
      );

      return res.status(400).json({
        success: false,
        message: "Invalid OTP",
      });
    }

    const verifiedOtp = await OTP.findOneAndUpdate(
      {
        _id: otpRecord._id,
        verified: false,
        failedAttempts: { $lt: 5 },
        expiresAt: { $gt: new Date() },
      },
      { $set: { verified: true } },
      { new: true }
    );

    if (!verifiedOtp) {
      return res.status(400).json({
        success: false,
        message: "OTP is invalid or has expired",
      });
    }

    // Generate short-lived password reset token
    const resetToken = jwt.sign(
      {
        userId: user._id,
        purpose: "PASSWORD_RESET",
        otpId: verifiedOtp._id.toString(),
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "10m",
      }
    );

    res.status(200).json({
      success: true,
      message: "OTP verified successfully",
      resetToken,
    });
  } catch (error) {
    console.error("Verify OTP error:", error.message);

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

const resetPassword = async (req, res) => {
  try {
    const { resetToken, newPassword, confirmPassword } = req.body;

    if (!resetToken || !newPassword || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match",
      });
    }

    // Password validation
    const passwordRegex =
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&]).{8,}$/;

    if (!passwordRegex.test(newPassword)) {
      return res.status(400).json({
        success: false,
        message:
          "Password must contain at least 8 characters, one lowercase letter, one uppercase letter, one number and one special character",
      });
    }

    // Verify reset token
    let decoded;

    try {
      decoded = jwt.verify(
        resetToken,
        process.env.JWT_SECRET
      );
    } catch (error) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired reset token",
      });
    }

    if (
      decoded.purpose !== "PASSWORD_RESET" ||
      !mongoose.isValidObjectId(decoded.userId) ||
      !mongoose.isValidObjectId(decoded.otpId)
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid password reset token",
      });
    }

    const user = await User.findById(decoded.userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const verifiedOtp = await OTP.findOne({
      _id: decoded.otpId,
      userId: user._id,
      verified: true,
      resetUsed: false,
      expiresAt: { $gt: new Date() },
    });

    if (!verifiedOtp) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired reset token",
      });
    }

    // Prevent using the current password again
    const samePassword = await bcrypt.compare(
      newPassword,
      user.password
    );

    if (samePassword) {
      return res.status(400).json({
        success: false,
        message: "New password must be different from current password",
      });
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    const resetClaim = await OTP.findOneAndUpdate(
      {
        _id: verifiedOtp._id,
        userId: user._id,
        verified: true,
        resetUsed: false,
        expiresAt: { $gt: new Date() },
      },
      { $set: { resetUsed: true } },
      { new: true }
    );

    if (!resetClaim) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired reset token",
      });
    }

    user.password = hashedPassword;

    await user.save();

    res.status(200).json({
      success: true,
      message: "Password reset successfully",
    });
  } catch (error) {
    console.error("Reset password error:", error.message);

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

module.exports = {
  registerUser,
  getRegistrationChannels,
  loginUser,
  sendForgotPasswordOTP,
  verifyForgotPasswordOTP,
  resetPassword,
};