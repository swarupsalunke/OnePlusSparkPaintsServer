const bcrypt = require("bcryptjs");
const User = require("../../models/superadmin/User");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const OTP = require("../../models/superadmin/OTP");
const mongoose = require("mongoose");
const sendPasswordResetEmail = require("../../services/passwordResetEmailService");

// 3. Generate a unique User ID
// let userId;
// let isUnique = false;f

// while (!isUnique) {
//   const lastUser = await User.findOne(
//     {},
//     { userId: 1 }
//   ).sort({ createdAt: -1 });

//   let nextNumber = 1;

//   if (lastUser && lastUser.userId) {
//     const match = lastUser.userId.match(/^USR(\d+)$/);

//     if (match) {
//       nextNumber = Number(match[1]) + 1;
//     } else {
//       nextNumber = Date.now();
//     }
//   }

//   userId = `USR${String(nextNumber).padStart(3, "0")}`;

//   const existingId = await User.findOne({ userId });

//   if (!existingId) {
//     isUnique = true;
//   }
// }

const registerUser = async (req, res) => {
  try {
    const { name, email, mobile, password, role } = req.body;

    // 1. Required fields check
    if (!name || !email || !mobile || !password || !role) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    // 2. Check existing user
    const existingUser = await User.findOne({
      $or: [{ email }, { mobile }],
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "User with this email or mobile already exists",
      });
    }

    // 3. Generate User ID
    const lastUser = await User.findOne(
      {},
      { userId: 1 }
    ).sort({ createdAt: -1 });

    let nextNumber = 1;

    if (lastUser && lastUser.userId) {
      const lastNumber = parseInt(
        lastUser.userId.replace("USR", ""),
        10
      );

      if (!isNaN(lastNumber)) {
        nextNumber = lastNumber + 1;
      }
    }

    const userId = `USR${String(nextNumber).padStart(3, "0")}`;

    // 4. Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // 5. Create user
    const user = await User.create({
      name,
      userId,
      email,
      mobile,
      password: hashedPassword,
      role,
    });

    // 6. Response
    res.status(201).json({
      success: true,
      message: "User registered successfully",
      user: {
        id: user._id,
        userId: user.userId,
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        role: user.role,
        permissions: user.permissions || [],
        status: user.status,
      },
    });
  } catch (error) {
    console.error("Register error:", error.message);

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    // 1. Check required fields
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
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
    const user = await User.findOne({ email });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }


    // Allow ACTIVE and INACTIVE users to login
    if (["BLOCKED", "PENDING", "SUSPENDED"].includes(user.status)) {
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
  loginUser,
  sendForgotPasswordOTP,
  verifyForgotPasswordOTP,
  resetPassword,
};