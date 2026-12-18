const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");

const PainterRegistration = require("../../models/salesExecutive/PainterRegistration");
const User = require("../../models/superadmin/User");
const PainterProfile = require("../../models/painter/PainterProfile");
const PainterBankDetails = require("../../models/painter/PainterBankDetails");

// Generate next User ID
const generateUserId = async () => {
  const lastUser = await User.findOne({
    userId: /^USR\d+$/,
  }).sort({ createdAt: -1 });

  const lastNumber = lastUser
    ? parseInt(lastUser.userId.replace("USR", ""), 10)
    : 0;

  return `USR${String(lastNumber + 1).padStart(3, "0")}`;
};

// Generate registration ID
const generateRegistrationId = () => {
  return `PR-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
};

// Get uploaded file URL
const getFileUrl = (file) => {
  return file?.path || "";
};

// ======================================
// CREATE PAINTER REGISTRATION
// ======================================
exports.createPainterRegistration = async (req, res) => {
  try {
    const {
      name,
      mobile,
      email,
      address,
      city,
      serviceableArea,
      experience,
      specialization,
      bankAccountNumber,
      ifscCode,
    } = req.body;

    if ([name, mobile, address, city, serviceableArea, experience, specialization, bankAccountNumber, ifscCode]
      .some((value) => value == null || !String(value).trim())) {
      return res.status(400).json({
        success: false,
        message: "Please fill all required painter details.",
      });
    }

    if (
      !Number.isInteger(Number(experience)) ||
      Number(experience) < 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Experience must be a non-negative whole number.",
      });
    }

    if (!mongoose.isValidObjectId(req.user.userId)) {
      return res.status(401).json({
        success: false,
        message: "Invalid Sales Executive session.",
      });
    }

    const salesExecutive = await User.findById(req.user.userId);

    if (!salesExecutive || salesExecutive.role !== "SALES_EXECUTIVE") {
      return res.status(403).json({
        success: false,
        message: "Only Sales Executives can register painters.",
      });
    }

    let existing;
    if (req.params?.id) {
      if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({ success: false, message: "Invalid registration ID." });
      }
      existing = await PainterRegistration.findOne({
        _id: req.params.id,
        salesExecutive: salesExecutive._id,
      });
      if (!existing) return res.status(404).json({ success: false, message: "Painter registration not found." });
      if (existing.status !== "CORRECTION_REQUIRED") {
        return res.status(409).json({ success: false, message: "Only registrations requiring correction can be resubmitted." });
      }
    }

    const normalizedMobile = String(mobile).trim();
    const normalizedEmail = String(email || "").trim().toLowerCase();
    if (!/^\d{10}$/.test(normalizedMobile)) {
      return res.status(400).json({ success: false, message: "Enter a valid 10-digit mobile number." });
    }
    if (normalizedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: "Enter a valid email address." });
    }

    // Check existing User mobile
    const existingUser = await User.findOne({
      mobile: normalizedMobile,
      ...(existing?.painterUser ? { _id: { $ne: existing.painterUser } } : {}),
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "This mobile number is already registered.",
      });
    }

    // Check existing Painter registration
    const existingRegistration = await PainterRegistration.findOne({
      mobile: normalizedMobile,
      status: { $ne: "REJECTED" },
      ...(existing ? { _id: { $ne: existing._id } } : {}),
    });

    if (existingRegistration) {
      return res.status(409).json({
        success: false,
        message: "A painter registration already exists for this mobile number.",
      });
    }

    // Check email only when provided
    if (normalizedEmail) {
      const existingEmail = await User.findOne({
        email: normalizedEmail,
        ...(existing?.painterUser ? { _id: { $ne: existing.painterUser } } : {}),
      });

      if (existingEmail) {
        return res.status(409).json({
          success: false,
          message: "This email is already registered.",
        });
      }

      const existingPainterEmail = await PainterRegistration.findOne({
        email: normalizedEmail,
        status: { $ne: "REJECTED" },
        ...(existing ? { _id: { $ne: existing._id } } : {}),
      });

      if (existingPainterEmail) {
        return res.status(409).json({
          success: false,
          message: "A painter registration already exists for this email.",
        });
      }
    }

    const files = req.files || {};

    const aadhaar = getFileUrl(files.aadhaar?.[0]) || existing?.aadhaar || "";
    const profilePhoto = getFileUrl(files.profilePhoto?.[0]) || existing?.profilePhoto || "";
    const panCard = getFileUrl(files.panCard?.[0]) || existing?.panCard || "";
    const passbook = getFileUrl(files.passbook?.[0]) || existing?.passbook || "";
    const cancelledCheque = getFileUrl(files.cancelledCheque?.[0]) || existing?.cancelledCheque || "";

    if (!aadhaar || !profilePhoto) {
      return res.status(400).json({
        success: false,
        message: "Aadhaar and Profile Photo are required.",
      });
    }

    if (!passbook && !cancelledCheque) {
      return res.status(400).json({
        success: false,
        message: "Please upload either Passbook or Cancelled Cheque.",
      });
    }

    const details = {
      name: String(name).trim(),
      mobile: normalizedMobile,
      email: normalizedEmail,
      address: String(address).trim(),
      city: String(city).trim(),
      serviceableArea: String(serviceableArea).trim(),
      experience: Number(experience),
      specialization: String(specialization).trim(),
      aadhaar,
      panCard,
      bankAccountNumber: String(bankAccountNumber).trim(),
      ifscCode: String(ifscCode).trim().toUpperCase(),
      profilePhoto,
      passbook,
      cancelledCheque,
      status: "PENDING",
      registrationSource: {
        type: "SALES_EXECUTIVE",
        referenceId: String(salesExecutive._id),
        name: salesExecutive.name,
      },
    };
    const registration = existing
      ? await PainterRegistration.findOneAndUpdate(
          { _id: existing._id, salesExecutive: salesExecutive._id, status: "CORRECTION_REQUIRED" },
          { $set: { ...details, adminRemarks: "", reviewedBy: null, reviewedAt: null } },
          { new: true, runValidators: true }
        )
      : await PainterRegistration.create({
          registrationId: generateRegistrationId(),
          salesExecutive: salesExecutive._id,
          ...details,
        });
    if (!registration) return res.status(409).json({ success: false, message: "Registration status changed. Refresh and try again." });

    return res.status(existing ? 200 : 201).json({
      success: true,
      message: existing ? "Painter registration resubmitted successfully." : "Painter registration submitted successfully.",
      data: registration,
    });
  } catch (error) {
    console.error("Create Painter Registration Error:", error);

    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "Duplicate painter registration." });
    }
    if (error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(500).json({
      success: false,
      message: "Failed to submit painter registration.",
    });
  }
};

// ======================================
// GET PAINTER REGISTRATIONS
// ======================================
exports.getPainterRegistrations = async (req, res) => {
  try {
    const { status, search } = req.query;
    const filter = {};

    // Sales Executive sees their own registrations.
    // SUPER_ADMIN can see all registrations.
    if (req.user.role === "SALES_EXECUTIVE") {
      if (!mongoose.isValidObjectId(req.user.userId)) {
        return res.status(401).json({ success: false, message: "Invalid Sales Executive session." });
      }
      filter.salesExecutive = req.user.userId;
    } else if (req.user.role !== "SUPER_ADMIN") {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view these registrations.",
      });
    }

    if (status) {
      const allowedStatuses = [
        "PENDING",
        "KYC_VERIFIED",
        "APPROVED",
        "REJECTED",
        "CORRECTION_REQUIRED",
      ];

      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid registration status.",
        });
      }

      filter.status = status;
    }

    if (search && search.trim()) {
      const regex = new RegExp(
        search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        "i"
      );

      filter.$or = [
        { name: regex },
        { mobile: regex },
        { email: regex },
        { city: regex },
        { registrationId: regex },
      ];
    }

    const registrations = await PainterRegistration.find(filter)
      .populate("salesExecutive", "name userId email mobile")
      .populate("reviewedBy", "name userId")
      .populate("painterUser", "name userId status")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: registrations.length,
      data: registrations,
    });
  } catch (error) {
    console.error("Get Painter Registrations Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch painter registrations.",
      error: error.message,
    });
  }
};

// ======================================
// GET PAINTER REGISTRATION BY ID
// ======================================
exports.getPainterRegistrationById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid registration ID.",
      });
    }

    if (!["SALES_EXECUTIVE", "SUPER_ADMIN"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "You are not authorized to view this registration." });
    }
    if (req.user.role === "SALES_EXECUTIVE" && !mongoose.isValidObjectId(req.user.userId)) {
      return res.status(401).json({ success: false, message: "Invalid Sales Executive session." });
    }
    const filter = { _id: id };
    if (req.user.role === "SALES_EXECUTIVE") filter.salesExecutive = req.user.userId;
    const registration = await PainterRegistration.findOne(filter)
      .populate("salesExecutive", "name userId email mobile")
      .populate("reviewedBy", "name userId")
      .populate("painterUser", "name userId status");

    if (!registration) {
      return res.status(404).json({
        success: false,
        message: "Painter registration not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: registration,
    });
  } catch (error) {
    console.error("Get Painter Registration Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch painter registration.",
      error: error.message,
    });
  }
};

// ======================================
// REVIEW / VERIFY / APPROVE / REJECT
// ======================================
exports.reviewPainterRegistration = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, remarks } = req.body;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid registration ID.",
      });
    }

    if (req.user.role !== "SUPER_ADMIN") {
      return res.status(403).json({
        success: false,
        message: "Only Super Admin can approve or reject registrations.",
      });
    }

    const allowedStatuses = [
      "KYC_VERIFIED",
      "APPROVED",
      "REJECTED",
      "CORRECTION_REQUIRED",
    ];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid review status.",
      });
    }

    const registration = await PainterRegistration.findById(id);

    if (!registration) {
      return res.status(404).json({
        success: false,
        message: "Painter registration not found.",
      });
    }

    if (["APPROVED", "REJECTED"].includes(registration.status)) {
      return res.status(400).json({
        success: false,
        message: "This registration has already been finalized.",
      });
    }

    if (registration.status === "CORRECTION_REQUIRED" && ["KYC_VERIFIED", "APPROVED"].includes(status)) {
      return res.status(409).json({ success: false, message: "Registration must be resubmitted before KYC verification." });
    }

    if (status === "APPROVED" && registration.status !== "KYC_VERIFIED") {
      return res.status(400).json({
        success: false,
        message: "Verify KYC before approving this painter.",
      });
    }

    if (
      status === "KYC_VERIFIED" &&
      (
        !registration.aadhaar ||
        !registration.profilePhoto ||
        !registration.bankAccountNumber ||
        !registration.ifscCode ||
        (!registration.passbook && !registration.cancelledCheque)
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Required KYC documents or bank details are missing.",
      });
    }

    if (
      ["REJECTED", "CORRECTION_REQUIRED"].includes(status) &&
      !String(remarks || "").trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide remarks for this decision.",
      });
    }

    // Create an active Painter account once KYC verification is reached.
    // Pending KYC users can use the app, but payouts remain blocked until
    // the KYC is fully approved.
    if (
      ["KYC_VERIFIED", "APPROVED"].includes(status) &&
      !registration.painterUser
    ) {
      const existingUser = await User.findOne({
        mobile: registration.mobile,
      });

      if (existingUser) {
        return res.status(409).json({
          success: false,
          message: "A User account with this mobile number already exists.",
        });
      }

      const userId = await generateUserId();

      // User model requires email, although Painter email is optional.
      // Use an internal placeholder when no email was provided.
      const accountEmail =
        registration.email ||
        `painter.${registration.mobile}@accounts.invalid`;

      const temporaryPassword = crypto.randomBytes(32).toString("hex");
      const hashedPassword = await bcrypt.hash(temporaryPassword, 10);

      const painterUser = await User.create({
        name: registration.name,
        userId,
        email: accountEmail,
        mobile: registration.mobile,
        password: hashedPassword,
        profilePicture: registration.profilePhoto,
        address: registration.address,
        city: registration.city,
        role: "PAINTER",
        status: "ACTIVE",
        kycStatus: status === "APPROVED" ? "APPROVED" : "PENDING",
        kyc: {
          aadhaarImage: registration.aadhaar,
          panImage: registration.panCard,
          bankAccountNumber: registration.bankAccountNumber,
          ifscCode: registration.ifscCode,
          cancelledChequeImage:
            registration.cancelledCheque || registration.passbook,
        },
      });

      const registrationSource =
        registration.registrationSource?.toObject?.() ||
        registration.registrationSource ||
        {};
      const sourceType = registrationSource.type || "SALES_EXECUTIVE";
      await PainterProfile.findOneAndUpdate(
        { painterId: painterUser._id },
        {
          painterId: painterUser._id,
          name: registration.name,
          mobile: registration.mobile,
          email: registration.email || painterUser.email,
          profileImage: registration.profilePhoto,
          city: registration.city,
          serviceableArea: registration.serviceableArea,
          registrationSource: {
            type: sourceType,
            referenceId: registrationSource.referenceId || String(registration.salesExecutive || ""),
            name: registrationSource.name || (sourceType === "STORE" ? "Store" : "Sales Executive"),
            assignedBy: registrationSource.registeredBy || registration.salesExecutive || null,
            assignedAt: registration.createdAt || new Date(),
          },
          kycStatus:
            status === "APPROVED" ? "Verified" : "Pending",
        },
        { upsert: true, setDefaultsOnInsert: true }
      );

      await PainterBankDetails.findOneAndUpdate(
        { painterId: painterUser._id },
        {
          painterId: painterUser._id,
          accountHolder: registration.name,
          bankName: "",
          accountNumber: registration.bankAccountNumber,
          ifsc: registration.ifscCode,
          verificationStatus:
            status === "APPROVED" ? "Verified" : "Pending",
        },
        { upsert: true, setDefaultsOnInsert: true, runValidators: false }
      );

      registration.painterUser = painterUser._id;
    }

    if (registration.painterUser) {
      const painterUser = await User.findById(registration.painterUser);

      if (painterUser) {
        if (status === "KYC_VERIFIED") {
          const accountEmail = registration.email || `painter.${registration.mobile}@accounts.invalid`;
          const duplicate = await User.findOne({
            _id: { $ne: painterUser._id },
            $or: [{ mobile: registration.mobile }, { email: accountEmail }],
          });
          if (duplicate) {
            return res.status(409).json({ success: false, message: "A user with this email or mobile already exists." });
          }
          painterUser.name = registration.name;
          painterUser.mobile = registration.mobile;
          painterUser.email = accountEmail;
          painterUser.profilePicture = registration.profilePhoto;
          painterUser.address = registration.address;
          painterUser.city = registration.city;
          painterUser.kyc = {
            ...(painterUser.kyc?.toObject ? painterUser.kyc.toObject() : painterUser.kyc),
            aadhaarImage: registration.aadhaar,
            panImage: registration.panCard,
            bankAccountNumber: registration.bankAccountNumber,
            ifscCode: registration.ifscCode,
            cancelledChequeImage: registration.cancelledCheque || registration.passbook,
          };
          painterUser.status = "ACTIVE";
          painterUser.kycStatus = "PENDING";
        } else if (status === "APPROVED") {
          painterUser.status = "ACTIVE";
          painterUser.kycStatus = "APPROVED";
        } else if (status === "CORRECTION_REQUIRED") {
          painterUser.kycStatus = "CORRECTION_REQUIRED";
        } else if (status === "REJECTED") {
          painterUser.status = "BLOCKED";
          painterUser.kycStatus = "REJECTED";
        }

        await painterUser.save();

        await PainterProfile.findOneAndUpdate(
          { painterId: painterUser._id },
          {
            ...(status === "KYC_VERIFIED" ? {
              name: registration.name,
              mobile: registration.mobile,
              email: painterUser.email,
              profileImage: registration.profilePhoto,
              city: registration.city,
              serviceableArea: registration.serviceableArea,
            } : {}),
            kycStatus:
              status === "APPROVED"
                ? "Verified"
                : status === "REJECTED"
                  ? "Rejected"
                  : "Pending",
          }
        );

        await PainterBankDetails.findOneAndUpdate(
          { painterId: painterUser._id },
          {
            ...(status === "KYC_VERIFIED" ? {
              accountHolder: registration.name,
              accountNumber: registration.bankAccountNumber,
              ifsc: registration.ifscCode,
            } : {}),
            verificationStatus:
              status === "APPROVED"
                ? "Verified"
                : status === "REJECTED"
                  ? "Rejected"
                  : "Pending",
          }
        );
      }
    }

    registration.status = status;
    registration.adminRemarks = String(remarks || "").trim();
    registration.reviewedBy = req.user.userId;
    registration.reviewedAt = new Date();

    await registration.save();

    return res.status(200).json({
      success: true,
      message:
        status === "KYC_VERIFIED"
          ? "Painter KYC verified successfully."
          : status === "APPROVED"
          ? "Painter registration and KYC approved. Account is active."
          : status === "REJECTED"
          ? "Painter registration rejected."
          : "Painter registration marked for correction.",
      data: registration,
    });
  } catch (error) {
    console.error("Review Painter Registration Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to review painter registration.",
      error: error.message,
    });
  }
};