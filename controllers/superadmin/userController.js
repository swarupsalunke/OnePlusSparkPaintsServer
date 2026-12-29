const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const csv = require("csv-parser");
const { Readable } = require("stream");
const User = require("../../models/superadmin/User");
const Employee = require("../../models/superadmin/employeeModel");
const Store = require("../../models/superadmin/Store");
const UserActivity = require("../../models/superadmin/UserActivity");
const Order = require("../../models/superadmin/Order");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");
const PainterProfile = require("../../models/painter/PainterProfile");
const DealerRegistration = require("../../models/salesExecutive/DealerRegistration");
const PainterRegistration = require("../../models/salesExecutive/PainterRegistration");
const { creditPainterTierRewards } = require("../../utils/painterTierRewardService");
const {
  getStoreAccessFilter,
  STORE_MANAGER_ROLES,
} = require("../../middleware/storeAccessMiddleware");

const USER_ACTIVITY_TYPES = [
  "Notes Added",
  "Interested",
  "Customer is busy",
  "Call back later",
  "Not Interested",
];
const DASHBOARD_TIME_ZONE = "Asia/Kolkata";
const DASHBOARD_TIME_ZONE_OFFSET = "+05:30";
const DASHBOARD_TIME_ZONE_OFFSET_MINUTES = 330;

const getUserActivity = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    const user = await User.findById(req.params.id).select("_id");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const activities = await UserActivity.find({ user: user._id })
      .sort({ occurredAt: -1, createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      activities,
    });
  } catch (error) {
    console.error("Get user activity error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch user activity",
    });
  }
};

const createUserActivity = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    const activityType = String(req.body.activityType || "").trim();
    const note = String(req.body.note || "").trim();

    if (!USER_ACTIVITY_TYPES.includes(activityType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid activity type",
      });
    }

    if (activityType === "Notes Added" && !note && !req.file) {
      return res.status(400).json({
        success: false,
        message: "Add a note or attach a file",
      });
    }

    const user = await User.findById(req.params.id).select("_id role");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const attachment = req.file
      ? {
          url: req.file.path,
          name: req.file.originalname,
          mimeType: req.file.mimetype,
          size: req.file.size,
        }
      : undefined;

    const activity = await UserActivity.create({
      user: user._id,
      role: user.role,
      activityType,
      occurredAt: new Date(),
      metadata: {
        description:
          note ||
          (attachment
            ? `Attachment added: ${attachment.name}`
            : activityType),
        ...(note && { note }),
        ...(attachment && { attachment }),
      },
    });

    return res.status(201).json({
      success: true,
      message: "Activity saved successfully",
      activity,
    });
  } catch (error) {
    console.error("Create user activity error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to save user activity",
    });
  }
};

// ==========================================
// CREATE USER
// POST /api/users
// ==========================================

const generateNextUserId = async () => {
  const users = await User.find({ userId: /^USR\d+$/ })
    .select("userId")
    .lean();
  const maxNumber = users.reduce((max, existing) => {
    const number = Number(existing.userId.slice(3));
    if (!Number.isSafeInteger(number) || number >= Number.MAX_SAFE_INTEGER) {
      throw new Error("Cannot generate the next user ID");
    }
    return Math.max(max, number);
  }, 0);
  return `USR${String(maxNumber + 1).padStart(3, "0")}`;
};

const getNextUserId = async (req, res) => {
  try {
    const userId = await generateNextUserId();
    res.set("Cache-Control", "no-store");
    return res.status(200).json({ success: true, userId });
  } catch (error) {
    console.error("Generate user ID error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to generate user ID",
    });
  }
};

const createUser = async (req, res) => {
  try {
    const {
      name,
      userId,
      email,
      mobile,
      password,
      role,
      employee: employeeId,

      // Personal Details
      dateOfBirth,
      gender,

      // Address Details
      address,
      addressLine1,
      addressLine2,
      country,
      state,
      district,
      city,
      pinCode,

      // Role & Reporting
      reportingTo,
      department,

      designation,
      branch,
      territory,
      assignedDealers,

      // Other Details
      language,
      notifications,

      // Additional Status
      employeeWorkStatus,
      dealerApprovalStatus,

      // Account Details
      loginType,
      status,

      // Permissions
      permissions,

      // Notes
      notes,

      // Existing KYC support
      kyc,
    } = req.body;

    // ==========================================
    // PROFILE PICTURE
    // ==========================================

    const profilePicture = req.file
      ? req.file.path
      : "";

    // ==========================================
    // REQUIRED FIELDS
    // ==========================================

    if (
      !name ||
      !email ||
      !mobile ||
      !password ||
      !role
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Name, email, mobile, password and role are required",
      });
    }

    if (role === "PAINTER") {
      const normalizedPainterMobile = String(mobile).trim();
      if (!/^\d{10}$/.test(normalizedPainterMobile)) {
        return res.status(400).json({ success: false, message: "Painter mobile number must contain 10 digits." });
      }
      const [existingPainter, existingRegistration] = await Promise.all([
        User.exists({ role: "PAINTER", mobile: normalizedPainterMobile }),
        PainterRegistration.exists({
          mobile: normalizedPainterMobile,
          status: { $ne: "REJECTED" },
        }),
      ]);
      if (existingPainter || existingRegistration) {
        return res.status(409).json({
          success: false,
          message: "A Painter account or registration already exists for this mobile number.",
        });
      }
    }

    if (employeeId) {
      if (!mongoose.isValidObjectId(employeeId) || !["STORE_EMPLOYEE", "STORE_CASHIER"].includes(role)) {
        return res.status(400).json({ success: false, message: "Invalid employee or store user role" });
      }
      const employee = await Employee.findById(employeeId);
      if (!employee || employee.status !== "ACTIVE" ||
          employee.email?.trim().toLowerCase() !== String(email).trim().toLowerCase() ||
          employee.mobile?.trim() !== String(mobile).trim()) {
        return res.status(400).json({ success: false, message: "Select an active employee with matching email and mobile" });
      }
      if (await User.exists({ employee: employeeId })) {
        return res.status(409).json({ success: false, message: "A user account already exists for this employee" });
      }
    }


    // ==========================================
    // CHECK EXISTING USER ID
    // ==========================================

    if (userId != null && typeof userId !== "string") {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    const suppliedUserId = userId ? userId.trim() : "";
    if (suppliedUserId) {
      const existingUserId = await User.findOne({
        userId: suppliedUserId,
      });

      if (existingUserId) {
        return res.status(409).json({
          success: false,
          code: "USER_ID_EXISTS",
          message: "User ID already exists",
        });
      }
    }

    // ==========================================
    // CHECK EXISTING EMAIL
    // ==========================================

    const existingEmail = await User.findOne({
      email: email.toLowerCase(),
    });

    if (existingEmail) {
      return res.status(409).json({
        success: false,
        message: "Email already exists",
      });
    }

    // ==========================================
    // HASH PASSWORD
    // ==========================================

    const hashedPassword = await bcrypt.hash(
      password,
      10
    );

    // ==========================================
    // PARSE PERMISSIONS
    // ==========================================

    let parsedPermissions = [];

    if (permissions) {
      try {
        parsedPermissions =
          Array.isArray(permissions)
            ? permissions
            : JSON.parse(permissions);
      } catch (error) {
        parsedPermissions = [];
      }
    }

    // ==========================================
    // PARSE KYC
    // ==========================================

    let parsedKyc = {};

    if (kyc) {
      try {
        parsedKyc =
          typeof kyc === "string"
            ? JSON.parse(kyc)
            : kyc;
      } catch (error) {
        parsedKyc = {};
      }
    }

    // ==========================================
    // PARSE ASSIGNED DEALERS
    // ==========================================

    let parsedAssignedDealers = [];

    if (assignedDealers) {
      try {
        parsedAssignedDealers = Array.isArray(assignedDealers)
          ? assignedDealers
          : JSON.parse(assignedDealers);
      } catch (error) {
        parsedAssignedDealers = [];
      }
    }

    // ==========================================
    // VALIDATE ASSIGNED DEALERS
    // ==========================================

    if (parsedAssignedDealers.length > 0) {
      if (role !== "SALES_EXECUTIVE") {
        return res.status(400).json({
          success: false,
          message: "Assigned dealers are only allowed for Sales Executives",
        });
      }

      const invalidIds = parsedAssignedDealers.some(
        (dealerId) => !mongoose.isValidObjectId(dealerId)
      );

      if (invalidIds) {
        return res.status(400).json({
          success: false,
          message: "Invalid dealer ID",
        });
      }

      const validDealers = await User.find({
        _id: { $in: parsedAssignedDealers },
        role: "DEALER",
      }).select("_id");

      if (validDealers.length !== parsedAssignedDealers.length) {
        return res.status(400).json({
          success: false,
          message: "One or more assigned dealer IDs are invalid",
        });
      }
    }

    // ==========================================
    // PARSE NOTIFICATIONS
    // ==========================================

    let parsedNotifications = {};

    if (notifications) {
      try {
        parsedNotifications =
          typeof notifications === "string"
            ? JSON.parse(notifications)
            : notifications;
      } catch (error) {
        parsedNotifications = {};
      }
    }

    // ==========================================
    // CREATE USER
    // ==========================================

    const userData = {
      name: name.trim(),
      ...(employeeId ? { employee: employeeId } : {}),
      email: email.toLowerCase(),
      mobile,
      password: hashedPassword,
      role,
      profilePicture,
      dateOfBirth: dateOfBirth || null,
      gender: gender || "",
      address: address || "",
      addressLine1: addressLine1 || "",
      addressLine2: addressLine2 || "",
      country: country || "",
      state: state || "",
      district: district || "",
      city: city || "",
      pinCode: pinCode || "",
      reportingTo: reportingTo || "",
      department: department || "",
      designation: designation || "",
      branch: branch || "",
      territory: territory || "",
      assignedDealers: parsedAssignedDealers,
      loginType: loginType || "",
      language: language || "English",
      notifications: parsedNotifications,
      status: status || "ACTIVE",
      employeeWorkStatus: employeeWorkStatus || "WORKING",
      dealerApprovalStatus: dealerApprovalStatus || "PENDING",
      permissions: parsedPermissions,
      notes: notes || "",
      kyc: parsedKyc,
    };

    let user;
    for (let attempt = 0; attempt < 5; attempt++) {
      let generatedUserId = suppliedUserId;
      if (!generatedUserId) {
        generatedUserId = await generateNextUserId();
      }

      try {
        user = await User.create({ ...userData, userId: generatedUserId });
        break;
      } catch (error) {
        if (suppliedUserId || error.code !== 11000 || !error.keyPattern?.userId || attempt === 4) {
          throw error;
        }
      }
    }

    if (role === "PAINTER") {
      await PainterProfile.create({
        painterId: user._id,
        name: name.trim(),
        mobile,
        email: email.toLowerCase(),
        profileImage: profilePicture,
        city: city || "",
        serviceableArea: "",
        registrationSource: {
          type: "COMPANY_ADMIN",
          referenceId: String(req.user?.userId || ""),
          name: "Company Admin",
          assignedBy: req.user?.userId || null,
          assignedAt: new Date(),
        },
      });
    }

    // ==========================================
    // REMOVE PASSWORD FROM RESPONSE
    // ==========================================

    const userResponse = user.toObject();

    delete userResponse.password;

    // ==========================================
    // SUCCESS RESPONSE
    // ==========================================

    return res.status(201).json({
      success: true,
      message: "User created successfully",
      user: userResponse,
    });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.userId) {
      return res.status(409).json({
        success: false,
        code: "USER_ID_EXISTS",
        message: "User ID already exists",
      });
    }
    if (error.code === 11000 && error.keyPattern?.mobile) {
      return res.status(409).json({
        success: false,
        message: "The database still has a unique mobile index. Run the shared-mobile migration before retrying.",
      });
    }
    if (error.code === 11000 && (error.keyPattern?.employee || error.keyPattern?.email)) {
      return res.status(409).json({
        success: false,
        message: "A user with this employee or email already exists",
      });
    }
    console.error(
      "Create user error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to create user",
      error: error.message,
    });
  }
};

// get user

const getUnlinkedStoreStaff = async (_req, res) => {
  try {
    const stores = await Store.find()
      .select("storeName employeeAssignments employeeAssignmentDetails.employee cashier cashierAssignment.primary cashierAssignment.alternate")
      .lean();
    const assignments = new Map();
    for (const store of stores) {
      const staffIds = [
        ...(store.employeeAssignments || []),
        ...(store.employeeAssignmentDetails || []).map((assignment) => assignment.employee),
      ];
      const cashierIds = [store.cashier, store.cashierAssignment?.primary, store.cashierAssignment?.alternate];
      for (const [ids, role] of [[staffIds, "STORE_EMPLOYEE"], [cashierIds, "STORE_CASHIER"]]) {
        for (const id of ids.filter(Boolean)) {
          const key = String(id);
          const previous = assignments.get(key);
          assignments.set(key, {
            role: role === "STORE_CASHIER" ? role : previous?.role || role,
            stores: [...new Set([...(previous?.stores || []), store.storeName].filter(Boolean))],
          });
        }
      }
    }

    const ids = [...assignments.keys()];
    if (!ids.length) return res.status(200).json({ success: true, staff: [] });
    const [employees, users] = await Promise.all([
      Employee.find({ _id: { $in: ids } }).select("employeeId name email mobile department designation status createdAt").lean(),
      User.find({ employee: { $in: ids } }).select("employee").lean(),
    ]);
    const linked = new Set(users.map((user) => String(user.employee)));
    const staff = employees.filter((employee) => !linked.has(String(employee._id))).map((employee) => ({
      employeeId: employee._id,
      employeeCode: employee.employeeId,
      name: employee.name,
      email: employee.email,
      mobile: employee.mobile,
      department: employee.department || "Store",
      designation: employee.designation,
      employeeStatus: employee.status,
      role: assignments.get(String(employee._id)).role,
      stores: assignments.get(String(employee._id)).stores,
      createdAt: employee.createdAt,
    }));
    return res.status(200).json({ success: true, staff });
  } catch (error) {
    console.error("Get unlinked store staff error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch store employees and cashiers" });
  }
};

const getUsers = async (req, res) => {
  try {
    const [users, dealerRegistrations, painterRegistrations] =
      await Promise.all([
        User.find()
          .select("-password")
          .sort({ createdAt: -1 })
          .lean(),

        DealerRegistration.find({
          status: { $in: ["PENDING", "KYC_VERIFIED", "CORRECTION_REQUIRED"] },
        })
          .populate("salesExecutive", "name userId")
          .sort({ createdAt: -1 })
          .lean(),

        PainterRegistration.find({
          status: { $in: ["PENDING", "KYC_VERIFIED", "CORRECTION_REQUIRED"] },
        })
          .populate("salesExecutive", "name userId")
          .sort({ createdAt: -1 })
          .lean(),
      ]);

    const formattedDealers = dealerRegistrations.map((registration) => ({
      ...registration,
      name: registration.dealerName,
      role: "DEALER",
      registrationType: "DEALER",
      registrationStatus: registration.status,
      isRegistrationRequest: true,
      userId: registration.registrationId,
    }));

    const formattedPainters = painterRegistrations.map((registration) => ({
      ...registration,
      role: "PAINTER",
      registrationType: "PAINTER",
      registrationStatus: registration.status,
      isRegistrationRequest: true,
      userId: registration.registrationId,
    }));

    const formattedUsers = users.map((user) => ({
      ...user,
      registrationType: null,
      registrationStatus: null,
      isRegistrationRequest: false,
    }));

    const allUsers = [
      ...formattedDealers,
      ...formattedPainters,
      ...formattedUsers,
    ].sort(
      (a, b) =>
        new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
    );

    return res.status(200).json({
      success: true,
      count: allUsers.length,
      users: allUsers,
    });
  } catch (error) {
    console.error("Get users error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch users",
      error: error.message,
    });
  }
};

// ==========================================
// GET SINGLE USER
// GET /api/users/:id
// ==========================================


const getUserById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user or registration ID",
      });
    }

    // 1. First check normal User collection
    const user = await User.findById(id);

    if (user) {
      const userResponse = user.toObject();
      userResponse.hasPassword = Boolean(user.password);
      delete userResponse.password;

      return res.status(200).json({
        success: true,
        registrationType: null,
        isRegistrationRequest: false,
        user: userResponse,
      });
    }

    // 2. Check Dealer registration
    const dealerRegistration = await DealerRegistration.findById(id)
      .populate("salesExecutive", "name userId email mobile");

    if (dealerRegistration) {
      const registration = dealerRegistration.toObject();

      return res.status(200).json({
        success: true,
        registrationType: "DEALER",
        isRegistrationRequest: true,
        user: {
          ...registration,
          name: registration.dealerName,
          role: "DEALER",
          registrationType: "DEALER",
          registrationStatus: registration.status,
          isRegistrationRequest: true,
          userId: registration.registrationId,
        },
      });
    }

    // 3. Check Painter registration
    const painterRegistration = await PainterRegistration.findById(id)
      .populate("salesExecutive", "name userId email mobile");

    if (painterRegistration) {
      const registration = painterRegistration.toObject();

      return res.status(200).json({
        success: true,
        registrationType: "PAINTER",
        isRegistrationRequest: true,
        user: {
          ...registration,
          name: registration.name,
          role: "PAINTER",
          registrationType: "PAINTER",
          registrationStatus: registration.status,
          isRegistrationRequest: true,
          userId: registration.registrationId,
        },
      });
    }

    return res.status(404).json({
      success: false,
      message: "User or registration not found",
    });
  } catch (error) {
    console.error("Get user error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch user details",
    });
  }
};


// ==========================================
// UPDATE USER
// PUT /api/users/:id
// ==========================================

const updateUser = async (req, res) => {
  try {
    const id = req.params.id;

    const {
      name,
      userId,
      email,
      mobile,
      password,
      role,

      // Personal Details
      dateOfBirth,
      gender,

      // Address Details
      address,
      addressLine1,
      addressLine2,
      country,
      state,
      district,
      city,
      pinCode,

      // Role & Reporting
      reportingTo,
      department,
      designation,
      branch,
      territory,
      assignedDealers,

      // Other Details
      language,
      notifications,

      // Additional Status
      employeeWorkStatus,
      dealerApprovalStatus,

      // Account Details
      loginType,
      permissions,
      notes,
      status,

      // Existing KYC
      kyc,
      kycStatus,
      kycRemarks,
    } = req.body;

    const user = await User.findById(id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }
    // PREVENT DEACTIVATION OF ACTIVE SUPER ADMIN
    if (
      user.role === "SUPER_ADMIN" &&
      user.status === "ACTIVE" &&
      req.body.status !== undefined &&
      req.body.status !== "ACTIVE"
    ) {
      return res.status(403).json({
        success: false,
        message: "Active Super Admin cannot be deactivated or blocked",
      });
    }

    // ONLY SUPER ADMIN CAN CHANGE USER PERMISSIONS
    if (
      Object.prototype.hasOwnProperty.call(req.body, "permissions") &&
      req.user.role !== "SUPER_ADMIN"
    ) {
      return res.status(403).json({
        success: false,
        message: "Only Super Admin can change user permissions",
      });
    }

    // ONLY SUPER ADMIN CAN CHANGE USER ROLE
    if (
      Object.prototype.hasOwnProperty.call(req.body, "role") &&
      req.body.role !== user.role &&
      req.user.role !== "SUPER_ADMIN"
    ) {
      return res.status(403).json({
        success: false,
        message: "Only Super Admin can change user roles",
      });
    }

    // ==========================================
    // PREVENT DEACTIVATION OF ACTIVE SUPER ADMIN
    // ==========================================

    if (
      user.role === "SUPER_ADMIN" &&
      user.status === "ACTIVE" &&
      status !== undefined &&
      status !== "ACTIVE"
    ) {
      return res.status(403).json({
        success: false,
        message: "Active Super Admin cannot be deactivated or blocked",
      });
    }

    // ==========================================
    // CHECK USER ID UNIQUENESS
    // ==========================================

    if (
      userId !== undefined &&
      userId.trim() !== user.userId
    ) {
      const existingUserId = await User.findOne({
        userId: userId.trim(),
        _id: { $ne: id },
      });

      if (existingUserId) {
        return res.status(409).json({
          success: false,
          message: "User ID already exists",
        });
      }

      user.userId = userId.trim();
    }

    // ==========================================
    // CHECK EMAIL UNIQUENESS
    // ==========================================

    if (
      email &&
      email.toLowerCase() !== user.email
    ) {
      const existingEmail = await User.findOne({
        email: email.toLowerCase(),
        _id: { $ne: id },
      });

      if (existingEmail) {
        return res.status(409).json({
          success: false,
          message: "Email already exists",
        });
      }

      user.email = email.toLowerCase();
    }

    if (
      mobile &&
      mobile !== user.mobile
    ) {
      user.mobile = mobile;
    }

    // ==========================================
    // BASIC INFORMATION
    // ==========================================

    if (name !== undefined) {
      user.name = name;
    }

    if (role !== undefined) {
      user.role = role;
    }
    if (password && password.trim()) {
      user.password = await bcrypt.hash(password, 10);
    }

    // ==========================================
    // PROFILE PICTURE
    // ==========================================

    if (req.file) {
      user.profilePicture = req.file.path;
    }

    // ==========================================
    // PERSONAL DETAILS
    // ==========================================

    if (dateOfBirth !== undefined) {
      user.dateOfBirth = dateOfBirth || null;
    }

    if (gender !== undefined) {
      user.gender = gender;
    }

    // ==========================================
    // ADDRESS DETAILS
    // ==========================================

    if (address !== undefined) {
      user.address = address;
    }

    if (addressLine1 !== undefined) {
      user.addressLine1 = addressLine1;
    }

    if (addressLine2 !== undefined) {
      user.addressLine2 = addressLine2;
    }

    if (country !== undefined) {
      user.country = country;
    }

    if (state !== undefined) {
      user.state = state;
    }

    if (district !== undefined) {
      user.district = district;
    }

    if (city !== undefined) {
      user.city = city;
    }

    if (pinCode !== undefined) {
      user.pinCode = pinCode;
    }

    // ==========================================
    // ROLE & REPORTING
    // ==========================================

    if (reportingTo !== undefined) {
      user.reportingTo = reportingTo;
    }

    if (department !== undefined) {
      user.department = department;
    }

    if (designation !== undefined) {
      user.designation = designation;
    }

    if (branch !== undefined) {
      user.branch = branch;
    }

    if (territory !== undefined) {
      user.territory = territory;
    }

    // ==========================================
    // ASSIGNED DEALERS
    // ==========================================

    if (assignedDealers !== undefined) {
      let parsedAssignedDealers;

      try {
        parsedAssignedDealers =
          Array.isArray(assignedDealers)
            ? assignedDealers
            : JSON.parse(assignedDealers);

        if (!Array.isArray(parsedAssignedDealers)) {
          return res.status(400).json({
            success: false,
            message: "Assigned dealers must be an array",
          });
        }
      } catch (error) {
        return res.status(400).json({
          success: false,
          message: "Invalid assigned dealers data",
        });
      }

      const effectiveRole = role !== undefined ? role : user.role;

      if (
        parsedAssignedDealers.length > 0 &&
        effectiveRole !== "SALES_EXECUTIVE"
      ) {
        return res.status(400).json({
          success: false,
          message: "Assigned dealers are only allowed for Sales Executives",
        });
      }

      const validDealers = await User.find({
        _id: { $in: parsedAssignedDealers },
        role: "DEALER",
      }).select("_id");

      if (validDealers.length !== parsedAssignedDealers.length) {
        return res.status(400).json({
          success: false,
          message: "One or more assigned dealer IDs are invalid",
        });
      }

      user.assignedDealers = parsedAssignedDealers;
    }

    // ==========================================
    // VALIDATE ROLE AND ASSIGNED DEALERS
    // ==========================================

    if (
      user.role !== "SALES_EXECUTIVE" &&
      user.assignedDealers?.length > 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Please remove assigned dealers before changing this user's role",
      });
    }

    // ==========================================
    // ACCOUNT DETAILS
    // ==========================================

    if (loginType !== undefined) {
      user.loginType = loginType;
    }

    // ==========================================
    // OTHER DETAILS
    // ==========================================

    if (language !== undefined) {
      user.language = language;
    }

    if (notifications !== undefined) {
      let parsedNotifications;

      try {
        parsedNotifications =
          typeof notifications === "string"
            ? JSON.parse(notifications)
            : notifications;

        if (
          !parsedNotifications ||
          typeof parsedNotifications !== "object" ||
          Array.isArray(parsedNotifications)
        ) {
          return res.status(400).json({
            success: false,
            message: "Invalid notifications data",
          });
        }

        user.notifications = {
          ...(user.notifications?.toObject
            ? user.notifications.toObject()
            : user.notifications || {}),
          ...parsedNotifications,
        };
      } catch (error) {
        return res.status(400).json({
          success: false,
          message: "Invalid notifications data",
        });
      }
    }

    // ==========================================
    // ADDITIONAL STATUS
    // ==========================================

    if (employeeWorkStatus !== undefined) {
      user.employeeWorkStatus = employeeWorkStatus;
    }

    if (dealerApprovalStatus !== undefined) {
      user.dealerApprovalStatus = dealerApprovalStatus;
    }

    if (status !== undefined) {
      user.status = status;

      // Track manual activation / deactivation
      if (status === "INACTIVE") {
        user.isManuallyInactive = true;
      } else if (status === "ACTIVE") {
        user.isManuallyInactive = false;
      }
    }

    // ==========================================
    // PERMISSIONS
    // ==========================================

    if (permissions !== undefined) {
      user.permissions = Array.isArray(permissions)
        ? permissions
        : [];
    }

    // ==========================================
    // NOTES / REMARKS
    // ==========================================

    if (notes !== undefined) {
      user.notes = notes;
    }

    // ==========================================
    // UPDATE KYC
    // ==========================================

    if (kyc !== undefined) {
      user.kyc = {
        ...(user.kyc?.toObject
          ? user.kyc.toObject()
          : user.kyc || {}),
        ...kyc,
      };
    }

    if (kycStatus !== undefined) {
      user.kycStatus = kycStatus;
    }

    if (kycRemarks !== undefined) {
      user.kycRemarks = kycRemarks;
    }

    // ==========================================
    // SAVE USER
    // ==========================================

    await user.save();

    // ==========================================
    // REMOVE PASSWORD FROM RESPONSE
    // ==========================================

    const userResponse = user.toObject();

    delete userResponse.password;

    return res.status(200).json({
      success: true,
      message: "User updated successfully",
      user: userResponse,
    });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.mobile) {
      return res.status(409).json({
        success: false,
        message: "The database still has a unique mobile index. Run the shared-mobile migration before retrying.",
      });
    }
    console.error("Update user error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update user",
    });
  }
};

// ==========================================
// DELETE USER
// DELETE /api/users/:id
// ==========================================

const deleteUser = async (req, res) => {
  try {
    const userId = req.params.id;

    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    await User.findByIdAndDelete(userId);

    return res.status(200).json({
      success: true,
      message: "User deleted successfully",
    });
  } catch (error) {
    console.error("Delete user error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete user",
    });
  }
};

// ==========================================
// SUBMIT KYC
// POST /api/users/:id/kyc/submit
// ==========================================

const submitKyc = async (req, res) => {
  try {
    const userId = req.params.id;

    const {
      aadhaarNumber,
      aadhaarImage,
      panNumber,
      panImage,
      bankAccountNumber,
      ifscCode,
      cancelledChequeImage,
      shopActLicenceNumber,
      gstNumber,
      emergencyContact,
    } = req.body;

    // Find user
    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // KYC already approved
    if (user.kycStatus === "APPROVED") {
      return res.status(400).json({
        success: false,
        message: "KYC is already approved",
      });
    }

    // Update KYC information
    user.kyc = {
      aadhaarNumber: aadhaarNumber || "",
      aadhaarImage: aadhaarImage || "",
      panNumber: panNumber || "",
      panImage: panImage || "",
      bankAccountNumber: bankAccountNumber || "",
      ifscCode: ifscCode || "",
      cancelledChequeImage: cancelledChequeImage || "",
      shopActLicenceNumber:
        shopActLicenceNumber || "",
      gstNumber: gstNumber || "",
      emergencyContact: {
        name: emergencyContact?.name || "",
        mobile: emergencyContact?.mobile || "",
        relation: emergencyContact?.relation || "",
      },
    };

    // KYC goes for review
    user.kycStatus = "PENDING";
    user.kycRemarks = "";

    await user.save();

    const userResponse = user.toObject();

    delete userResponse.password;

    return res.status(200).json({
      success: true,
      message: "KYC submitted successfully",
      user: userResponse,
    });
  } catch (error) {
    console.error("Submit KYC error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to submit KYC",
    });
  }
};

// ==========================================
// APPROVE KYC
// PUT /api/users/:id/kyc/approve
// ==========================================

const approveKyc = async (req, res) => {
  try {
    const userId = req.params.id;

    const { remarks } = req.body;

    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // KYC must be pending
    if (user.kycStatus !== "PENDING") {
      return res.status(400).json({
        success: false,
        message: "Only pending KYC can be approved",
      });
    }

    // Update KYC status
    user.kycStatus = "APPROVED";
    user.kycRemarks = remarks || "KYC approved";
    if (user.role === "DEALER") {
      user.dealerApprovalStatus = "APPROVED";
      if (user.status === "PENDING") user.status = "ACTIVE";
    }

    await user.save();

    if (user.role === "PAINTER") {
      await creditPainterTierRewards(user._id);
    }

    const userResponse = user.toObject();

    delete userResponse.password;

    return res.status(200).json({
      success: true,
      message: "KYC approved successfully",
      user: userResponse,
    });
  } catch (error) {
    console.error("Approve KYC error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to approve KYC",
    });
  }
};

// ==========================================
// REJECT KYC
// PUT /api/users/:id/kyc/reject
// ==========================================

const rejectKyc = async (req, res) => {
  try {
    const userId = req.params.id;

    const { remarks } = req.body;

    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Only pending KYC can be rejected
    if (user.kycStatus !== "PENDING") {
      return res.status(400).json({
        success: false,
        message: "Only pending KYC can be rejected",
      });
    }

    // Rejection reason required
    if (!remarks || !remarks.trim()) {
      return res.status(400).json({
        success: false,
        message: "Rejection reason is required",
      });
    }

    user.kycStatus = "REJECTED";
    user.kycRemarks = remarks.trim();

    await user.save();

    const userResponse = user.toObject();

    delete userResponse.password;

    return res.status(200).json({
      success: true,
      message: "KYC rejected successfully",
      user: userResponse,
    });
  } catch (error) {
    console.error("Reject KYC error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to reject KYC",
    });
  }
};

// ==========================================
// REQUEST KYC CORRECTION
// PUT /api/users/:id/kyc/correction
// ==========================================

const requestKycCorrection = async (req, res) => {
  try {
    const userId = req.params.id;

    const { remarks } = req.body;

    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // KYC should be pending for correction request
    if (user.kycStatus !== "PENDING") {
      return res.status(400).json({
        success: false,
        message:
          "Only pending KYC can be sent for correction",
      });
    }

    // Correction reason required
    if (!remarks || !remarks.trim()) {
      return res.status(400).json({
        success: false,
        message: "Correction remarks are required",
      });
    }

    user.kycStatus = "CORRECTION_REQUIRED";
    user.kycRemarks = remarks.trim();

    await user.save();

    const userResponse = user.toObject();

    delete userResponse.password;

    return res.status(200).json({
      success: true,
      message:
        "KYC correction requested successfully",
      user: userResponse,
    });
  } catch (error) {
    console.error("KYC correction error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to request KYC correction",
    });
  }
};

// ==========================================
// GET USER STATS
// GET /api/users/stats
// ==========================================

const getUserStats = async (req, res) => {
  try {
    const isStoreManager = STORE_MANAGER_ROLES.includes(req.storeUser?.role);
    const assignedStoreIds = isStoreManager
      ? (await Store.find(getStoreAccessFilter(req.storeUser)).select("_id").lean())
        .map((store) => store._id)
      : [];
    const orderFilter = isStoreManager
      ? { storeId: { $in: assignedStoreIds } }
      : {};
    const { fromDate: requestedFromDate, toDate: requestedToDate } = req.query;
    const hasDateRange =
      requestedFromDate !== undefined || requestedToDate !== undefined;
    let startDate;
    let endDate;
    let startDateKey;
    let endDateKey;

    if (hasDateRange) {
      const isValidDate = (value) => {
        if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
          return false;
        }

        const date = new Date(`${value}T00:00:00.000Z`);
        return (
          !Number.isNaN(date.getTime()) &&
          date.toISOString().slice(0, 10) === value
        );
      };

      if (
        !isValidDate(requestedFromDate) ||
        !isValidDate(requestedToDate) ||
        requestedFromDate > requestedToDate
      ) {
        return res.status(400).json({
          success: false,
          message: "Please provide a valid fromDate and toDate range (YYYY-MM-DD).",
        });
      }

      startDateKey = requestedFromDate;
      endDateKey = requestedToDate;
      startDate = new Date(
        `${requestedFromDate}T00:00:00${DASHBOARD_TIME_ZONE_OFFSET}`
      );
      endDate = new Date(
        `${requestedToDate}T00:00:00${DASHBOARD_TIME_ZONE_OFFSET}`
      );
      endDate.setUTCDate(endDate.getUTCDate() + 1);
    } else {
      const todayInDashboardTimeZone = new Date(
        Date.now() + DASHBOARD_TIME_ZONE_OFFSET_MINUTES * 60 * 1000
      );
      endDateKey = todayInDashboardTimeZone.toISOString().slice(0, 10);
      const firstDate = new Date(`${endDateKey}T00:00:00.000Z`);
      firstDate.setUTCDate(firstDate.getUTCDate() - 6);
      startDateKey = firstDate.toISOString().slice(0, 10);
      startDate = new Date(
        `${startDateKey}T00:00:00${DASHBOARD_TIME_ZONE_OFFSET}`
      );
      endDate = new Date(
        `${endDateKey}T00:00:00${DASHBOARD_TIME_ZONE_OFFSET}`
      );
      endDate.setUTCDate(endDate.getUTCDate() + 1);
    }

    // ==========================================
    // BASIC COUNTS
    // ==========================================

    const totalUsers = isStoreManager ? null : await User.countDocuments();

    const totalDealers = isStoreManager
      ? (await Order.distinct("dealer", orderFilter)).length
      : await User.countDocuments({ role: "DEALER" });

    const totalOrders = await Order.countDocuments(orderFilter);

    // ==========================================
    // TOTAL SALES
    // ==========================================

    const totalSalesResult = await Order.aggregate([
      ...(isStoreManager ? [{ $match: orderFilter }] : []),
      {
        $group: {
          _id: null,
          total: {
            $sum: "$totalAmount",
          },
          unpricedOrders: {
            $sum: { $cond: [{ $eq: [{ $ifNull: ["$totalAmount", null] }, null] }, 1, 0] },
          },
        },
      },
    ]);

    const totalSales =
      totalSalesResult[0]?.total || 0;
    const unpricedOrders =
      totalSalesResult[0]?.unpricedOrders || 0;

    // ==========================================
    // SALES OVERVIEW - SELECTED DATE RANGE
    // ==========================================

    const salesData = await Order.aggregate([
      {
        $match: {
          ...orderFilter,
          orderDate: {
            $gte: startDate,
            $lt: endDate,
          },
        },
      },

      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$orderDate",
              timezone: DASHBOARD_TIME_ZONE,
            },
          },

          sales: {
            $sum: "$totalAmount",
          },
        },
      },

      {
        $sort: {
          _id: 1,
        },
      },
    ]);

    const salesByDate = new Map(
      salesData.map((item) => [item._id, item.sales])
    );

    // ==========================================
    // CREATE DAILY DATA FOR THE SELECTED RANGE
    // ==========================================

    const salesOverview = [];

    for (
      const date = new Date(`${startDateKey}T00:00:00.000Z`),
        lastDate = new Date(`${endDateKey}T00:00:00.000Z`);
      date <= lastDate;
      date.setUTCDate(date.getUTCDate() + 1)
    ) {
      const dateKey = date.toISOString().slice(0, 10);
      const labelDate = new Date(`${dateKey}T12:00:00.000Z`);

      salesOverview.push({
        label: hasDateRange
          ? labelDate.toLocaleDateString("en-IN", {
              day: "2-digit",
              month: "short",
              year: "numeric",
              timeZone: DASHBOARD_TIME_ZONE,
            })
          : labelDate.toLocaleDateString("en-IN", {
              weekday: "short",
              timeZone: DASHBOARD_TIME_ZONE,
            }),

        sales: salesByDate.get(dateKey) || 0,
      });
    }

    // ==========================================
    // ORDER STATUS OVERVIEW
    // ==========================================

    const orderStatusPipeline = [];

    if (hasDateRange || isStoreManager) {
      orderStatusPipeline.push({
        $match: {
          ...orderFilter,
          ...(hasDateRange
            ? {
                orderDate: {
                  $gte: startDate,
                  $lt: endDate,
                },
              }
            : {}),
        },
      });
    }

    orderStatusPipeline.push({
      $group: {
        _id: "$status",
        value: {
          $sum: 1,
        },
      },
    });

    const orderStatusData = await Order.aggregate(orderStatusPipeline);

    const orderStatuses = [
      "Draft",
      "New",
      "Processing",
      "Approved",
      "Dispatched",
      "Delivered",
      "Cancelled",
    ];

    const orderStatus = orderStatuses.map(
      (status) => {
        const found = orderStatusData.find(
          (item) => item._id === status
        );

        return {
          label: status,
          value: found ? found.value : 0,
        };
      }
    );

    // ==========================================
    // TOP SELLING PRODUCTS
    // ==========================================

    const topSellingProducts =
      await Order.aggregate([
        ...(isStoreManager ? [{ $match: orderFilter }] : []),
        {
          $unwind: "$items",
        },

        {
          $group: {
            _id: "$items.product",

            soldUnits: {
              $sum: "$items.quantity",
            },

            revenue: {
              $sum: "$items.total",
            },
          },
        },

        {
          $sort: {
            soldUnits: -1,
          },
        },

        {
          $limit: 5,
        },

        {
          $lookup: {
            from: "products",
            localField: "_id",
            foreignField: "_id",
            as: "product",
          },
        },

        {
          $unwind: {
            path: "$product",
            preserveNullAndEmptyArrays: true,
          },
        },

        {
          $project: {
            _id: 0,

            name: {
              $ifNull: [
                "$product.productName",
                "Unknown Product",
              ],
            },

            category: {
              $ifNull: [
                "$product.category",
                "Unknown",
              ],
            },

            soldUnits: 1,

            revenue: 1,
          },
        },
      ]);

    // ==========================================
    // TOP DEALERS
    // ==========================================

    const topDealers = await Order.aggregate([
      ...(isStoreManager ? [{ $match: orderFilter }] : []),
      {
        $group: {
          _id: "$dealer",

          orders: {
            $sum: 1,
          },

          sales: {
            $sum: "$totalAmount",
          },
        },
      },

      {
        $sort: {
          sales: -1,
        },
      },

      {
        $limit: 5,
      },

      {
        $lookup: {
          from: "users",
          localField: "_id",
          foreignField: "_id",
          as: "dealer",
        },
      },

      {
        $unwind: {
          path: "$dealer",
          preserveNullAndEmptyArrays: true,
        },
      },

      {
        $project: {
          _id: 1,

          name: {
            $ifNull: [
              "$dealer.name",
              "Unknown Dealer",
            ],
          },

          orders: 1,

          sales: 1,
        },
      },
    ]);

    // ==========================================
    // RECENT ACTIVITIES
    // ==========================================

    const recentActivities = await Order.find(orderFilter)
      .populate("dealer", "name")
      .sort({
        createdAt: -1,
      })
      .limit(5)
      .lean();

    const formattedActivities =
      recentActivities.map((order) => {
        let title = "Order Activity";
        let description = "";

        switch (order.status) {
          case "New":
            title = "New Order Created";
            description = `${order.orderNumber} created`;
            break;

          case "Processing":
            title = "Order Processing";
            description =
              `${order.orderNumber} is being processed`;
            break;

          case "Approved":
            title = "Order Approved";
            description =
              `${order.orderNumber} approved`;
            break;

          case "Dispatched":
            title = "Order Dispatched";
            description =
              `${order.orderNumber} dispatched`;
            break;

          case "Delivered":
            title = "Order Delivered";
            description =
              `${order.orderNumber} delivered`;
            break;

          case "Cancelled":
            title = "Order Cancelled";
            description =
              `${order.orderNumber} cancelled`;
            break;

          case "Draft":
            title = "Order Draft Created";
            description =
              `${order.orderNumber} saved as draft`;
            break;

          default:
            title = "Order Updated";
            description =
              `${order.orderNumber} updated`;
        }

        return {
          _id: order._id,
          title,
          description,
          time: order.createdAt,
        };
      });

    // ==========================================
    // SYSTEM OVERVIEW
    // ==========================================

    const systemOverview = isStoreManager ? [] : [
      {
        name: "Database",
        status: "active",
        message: "MongoDB connected",
        icon: "database",
      },

      {
        name: "API Server",
        status: "active",
        message: "API server running",
        icon: "server",
      },

      {
        name: "Order Management",
        status: "active",
        message:
          `${totalOrders} orders available`,
        icon: "server",
      },

      {
        name: "User Management",
        status: "active",
        message:
          `${totalUsers} users registered`,
        icon: "server",
      },
    ];

    // ==========================================
    // TOTAL REWARDS
    // ==========================================

    const totalRewards = isStoreManager ? null :
      await RewardTransaction.countDocuments({
        transactionType: "ADD",
      });

    // ==========================================
    // USER STATUS
    // ==========================================

    const activeUsers = isStoreManager ? null : await User.countDocuments({
      status: "ACTIVE",
    });

    const inactiveUsers = isStoreManager ? null :
      await User.countDocuments({
        status: "INACTIVE",
      });

    // ==========================================
    // KYC
    // ==========================================

    const pendingKyc = isStoreManager ? null : await User.countDocuments({
      kycStatus: "PENDING",
    });

    const approvedKyc = isStoreManager ? null : await User.countDocuments({
      kycStatus: "APPROVED",
    });

    const rejectedKyc = isStoreManager ? null : await User.countDocuments({
      kycStatus: "REJECTED",
    });

    const correctionRequired = isStoreManager ? null :
      await User.countDocuments({
        kycStatus: "CORRECTION_REQUIRED",
      });

    // ==========================================
    // RESPONSE
    // ==========================================

    return res.status(200).json({
      success: true,

      stats: {
        totalUsers,
        totalDealers,
        totalOrders,
        totalSales,
        unpricedOrders,
        salesOverview,
        orderStatus,
        topSellingProducts,
        topDealers,
        recentActivities: formattedActivities,
        systemOverview,
        totalRewards,
        activeUsers,
        inactiveUsers,

        kyc: {
          pending: pendingKyc,
          approved: approvedKyc,
          rejected: rejectedKyc,
          correctionRequired,
        },
      },
    });
  } catch (error) {
    console.error(
      "Get user stats error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Failed to fetch user statistics",
      error: error.message,
    });
  }
};

// ==========================================
// DOWNLOAD USER IMPORT TEMPLATE
// ==========================================

const downloadUserTemplate = async (req, res) => {
  try {
    const headers = [
      "User ID",
      "Name",
      "Email",
      "Mobile",
      "Role",
      "Department",
      "Reporting To",
      "Login Type",
      "Status",
    ];

    const csv = headers.map((value) => `"${value}"`).join(",");

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="users-import-template.csv"'
    );

    return res.status(200).send("\uFEFF" + csv);
  } catch (error) {
    console.error("Download User Template Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to download import template",
    });
  }
};

// ==========================================
// PREVIEW USERS CSV
// POST /api/users/import-preview
// ==========================================

const previewUsersImport = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please upload a CSV file",
      });
    }

    const rows = await new Promise((resolve, reject) => {
      const parsedRows = [];

      Readable.from([req.file.buffer])
        .pipe(
          csv({
            mapHeaders: ({ header }) =>
              header.replace(/^\uFEFF/, "").trim(),
          })
        )
        .on("data", (row) => parsedRows.push(row))
        .on("end", () => resolve(parsedRows))
        .on("error", reject);
    });

    if (!rows.length) {
      return res.status(400).json({
        success: false,
        message: "CSV file is empty",
      });
    }

    const requiredHeaders = [
      "User ID",
      "Name",
      "Email",
      "Mobile",
      "Role",
      "Department",
      "Reporting To",
      "Login Type",
      "Status",
    ];

    const uploadedHeaders = Object.keys(rows[0] || {});

    const missingHeaders = requiredHeaders.filter(
      (header) => !uploadedHeaders.includes(header)
    );

    if (missingHeaders.length) {
      return res.status(400).json({
        success: false,
        message: "CSV headers are missing",
        missingHeaders,
      });
    }
    const roleOptions = User.schema.path("role").enumValues;
    const statusOptions = User.schema.path("status").enumValues;

    const userIds = [];
    const emails = [];

    const normalizedRows = rows.map((row, index) => {
      const user = {
        userId: (row["User ID"] || "").trim(),
        name: (row["Name"] || "").trim(),
        email: (row["Email"] || "").trim().toLowerCase(),
        mobile: (row["Mobile"] || "").trim(),
        role: (row["Role"] || "").trim().toUpperCase(),
        department: (row["Department"] || "").trim(),
        reportingTo: (row["Reporting To"] || "").trim(),
        loginType: (row["Login Type"] || "").trim(),
        status: (row["Status"] || "").trim().toUpperCase(),
      };

      userIds.push(user.userId);
      emails.push(user.email);

      return {
        rowNumber: index + 2,
        user,
        errors: [],
      };
    });

    const existingUsers = await User.find({
      $or: [
        { userId: { $in: userIds.filter(Boolean) } },
        { email: { $in: emails.filter(Boolean) } },
      ],
    })
      .select("userId email")
      .lean();

    const existingUserIds = new Set(
      existingUsers.map((u) => u.userId)
    );

    const existingEmails = new Set(
      existingUsers.map((u) => u.email?.toLowerCase())
    );

    const seenUserIds = new Set();
    const seenEmails = new Set();
    const seenPainterMobiles = new Set();

    normalizedRows.forEach(({ user, errors }) => {
      if (!user.userId) errors.push("User ID is required");
      if (!user.name) errors.push("Name is required");
      if (!user.email) errors.push("Email is required");
      if (!user.mobile) errors.push("Mobile is required");
      if (!user.role) errors.push("Role is required");

      if (
        user.email &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email)
      ) {
        errors.push("Invalid email format");
      }

      if (user.role && !roleOptions.includes(user.role)) {
        errors.push("Invalid role");
      }

      if (user.status && !statusOptions.includes(user.status)) {
        errors.push("Invalid status");
      }

      if (user.userId && existingUserIds.has(user.userId)) {
        errors.push("User ID already exists");
      }

      if (user.email && existingEmails.has(user.email)) {
        errors.push("Email already exists");
      }

      if (user.userId && seenUserIds.has(user.userId)) {
        errors.push("Duplicate User ID in CSV");
      }

      if (user.email && seenEmails.has(user.email)) {
        errors.push("Duplicate Email in CSV");
      }

      if (user.userId) seenUserIds.add(user.userId);
      if (user.email) seenEmails.add(user.email);
    });

    const validRows = normalizedRows.filter(
      (row) => row.errors.length === 0
    );

    const invalidRows = normalizedRows.filter(
      (row) => row.errors.length > 0
    );

    return res.status(200).json({
      success: true,
      message: "CSV preview completed",
      summary: {
        totalRows: rows.length,
        validRows: validRows.length,
        invalidRows: invalidRows.length,
      },
      validRows,
      invalidRows,
    });
  } catch (error) {
    console.error("Preview Users Import Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to preview CSV file",
    });
  }
};
// ==========================================
// CONFIRM USERS CSV IMPORT
// POST /api/users/import-confirm
// ==========================================

const confirmUsersImport = async (req, res) => {
  try {
    const { users } = req.body;

    if (!Array.isArray(users) || users.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No users provided for import",
      });
    }

    const roleOptions = User.schema.path("role").enumValues;
    const statusOptions = User.schema.path("status").enumValues;

    const seenUserIds = new Set();
    const seenEmails = new Set();

    const createdUsers = [];
    const failedUsers = [];

    for (const row of users) {
      const {
        rowNumber,
        user = {},
        password,
      } = row || {};

      const {
        userId,
        name,
        email,
        mobile,
        role,
        department,
        reportingTo,
        loginType,
        status,
      } = user;

      const errors = [];

      const normalizedUserId = String(userId || "").trim();
      const normalizedName = String(name || "").trim();
      const normalizedEmail = String(email || "").trim().toLowerCase();
      const normalizedMobile = String(mobile || "").trim();
      const normalizedRole = String(role || "").trim().toUpperCase();
      const normalizedStatus = String(status || "ACTIVE").trim().toUpperCase();

      // Required fields
      if (
        !normalizedUserId ||
        !normalizedName ||
        !normalizedEmail ||
        !normalizedMobile ||
        !password ||
        !normalizedRole
      ) {
        errors.push(
          "User ID, name, email, mobile, role and password are required"
        );
      }

      // Email validation
      if (
        normalizedEmail &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
      ) {
        errors.push("Invalid email format");
      }

      // Role validation
      if (
        normalizedRole &&
        !roleOptions.includes(normalizedRole)
      ) {
        errors.push("Invalid role");
      }

      // Status validation
      if (!statusOptions.includes(normalizedStatus)) {
        errors.push("Invalid status");
      }

      // Duplicate checks within current import request
      if (normalizedUserId && seenUserIds.has(normalizedUserId)) {
        errors.push("Duplicate User ID in import");
      }

      if (normalizedEmail && seenEmails.has(normalizedEmail)) {
        errors.push("Duplicate email in import");
      }
      if (normalizedRole === "PAINTER" && normalizedMobile && seenPainterMobiles.has(normalizedMobile)) {
        errors.push("Duplicate Painter mobile number in import");
      }

      seenUserIds.add(normalizedUserId);
      seenEmails.add(normalizedEmail);
      if (normalizedRole === "PAINTER") seenPainterMobiles.add(normalizedMobile);

      // Recheck duplicates in database
      if (normalizedUserId) {
        const existingUserId = await User.findOne({
          userId: normalizedUserId,
        });

        if (existingUserId) {
          errors.push("User ID already exists");
        }
      }

      if (normalizedEmail) {
        const existingEmail = await User.findOne({
          email: normalizedEmail,
        });

        if (existingEmail) {
          errors.push("Email already exists");
        }
        if (normalizedRole === "PAINTER") {
          if (!/^\d{10}$/.test(normalizedMobile)) {
            errors.push("Painter mobile number must contain 10 digits");
          } else {
            const [existingPainter, existingRegistration] = await Promise.all([
              User.exists({ role: "PAINTER", mobile: normalizedMobile }),
              PainterRegistration.exists({
                mobile: normalizedMobile,
                status: { $ne: "REJECTED" },
              }),
            ]);
            if (existingPainter || existingRegistration) {
              errors.push("A Painter account or registration already exists for this mobile number");
            }
          }
        }
      }

      if (errors.length > 0) {
        failedUsers.push({
          rowNumber,
          userId: normalizedUserId,
          name: normalizedName,
          errors,
        });

        continue;
      }

      let createdUser = null;

      try {
        // Hash manually entered password
        const hashedPassword = await bcrypt.hash(
          password,
          10
        );

        // Create user
        createdUser = await User.create({
          userId: normalizedUserId,
          name: normalizedName,
          email: normalizedEmail,
          mobile: normalizedMobile,
          password: hashedPassword,
          role: normalizedRole,

          department: department || "",
          reportingTo: reportingTo || "",
          loginType: loginType || "",
          status: normalizedStatus,

          profilePicture: "",
          dateOfBirth: null,
          gender: "",

          address: "",
          addressLine1: "",
          addressLine2: "",
          country: "",
          state: "",
          district: "",
          city: "",
          pinCode: "",

          permissions: [],
          notes: "",
          kyc: {},
        });

        // Create Painter profile when role is PAINTER
        if (normalizedRole === "PAINTER") {
          await PainterProfile.create({
            painterId: createdUser._id,
            name: normalizedName,
            mobile: normalizedMobile,
            email: normalizedEmail,
            profileImage: "",
            city: "",
            serviceableArea: "",
            registrationSource: {
              type: "COMPANY_ADMIN",
              referenceId: String(req.user?.userId || ""),
              name: "Company Admin",
              assignedBy: req.user?.userId || null,
              assignedAt: new Date(),
            },
          });
        }

        createdUsers.push({
          rowNumber,
          userId: createdUser.userId,
          name: createdUser.name,
          email: createdUser.email,
          role: createdUser.role,
        });

      } catch (error) {
        // Avoid keeping a User record if PainterProfile creation fails
        if (createdUser && normalizedRole === "PAINTER") {
          await User.deleteOne({
            _id: createdUser._id,
          }).catch(() => { });
        }

        let message = "Failed to create user";

        if (error.code === 11000) {
          message = error.keyPattern?.mobile
            ? "The database still has a unique mobile index. Run the shared-mobile migration before retrying."
            : "Duplicate User ID or email";
        } else if (error.name === "ValidationError") {
          message = error.message;
        }

        failedUsers.push({
          rowNumber,
          userId: normalizedUserId,
          name: normalizedName,
          errors: [message],
        });
      }
    }

    return res.status(200).json({
      success: true,
      message: "CSV import process completed",
      summary: {
        totalRows: users.length,
        created: createdUsers.length,
        failed: failedUsers.length,
      },
      createdUsers,
      failedUsers,
    });

  } catch (error) {
    console.error("Confirm Users Import Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to confirm users import",
    });
  }
};

// ==========================================
// EXPORT USERS - CSV
// ONLY SAFE USER DETAILS
// ==========================================

const exportUsers = async (req, res) => {
  try {
    const users = await User.find()
      .select(
        "userId name email mobile role department reportingTo loginType status createdAt"
      )
      .populate("reportingTo", "name userId")
      .lean();

    const headers = [
      "User ID",
      "Name",
      "Email",
      "Mobile",
      "Role",
      "Department",
      "Reporting To",
      "Login Type",
      "Status",
      "Created At",
    ];

    const escapeCSV = (value) => {
      const text = value == null ? "" : String(value);
      return `"${text.replace(/"/g, '""')}"`;
    };

    const rows = users.map((user) => [
      user.userId,
      user.name,
      user.email,
      user.mobile,
      user.role,
      user.department,
      user.reportingTo?.name || "",
      user.loginType,
      user.status,
      user.createdAt
        ? new Date(user.createdAt).toLocaleDateString("en-IN")
        : "",
    ]);

    const csv = [
      headers.map(escapeCSV).join(","),
      ...rows.map((row) => row.map(escapeCSV).join(",")),
    ].join("\n");

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="users-export.csv"'
    );

    return res.status(200).send("\uFEFF" + csv);
  } catch (error) {
    console.error("Export Users Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to export users",
    });
  }
};

// ==========================================
// EXPORTS
// ==========================================

module.exports = {
  createUser,
  getNextUserId,
  getUsers,
  getUnlinkedStoreStaff,
  getUserById,
  updateUser,
  deleteUser,
  submitKyc,
  approveKyc,
  rejectKyc,
  requestKycCorrection,
  downloadUserTemplate,
  exportUsers,
  getUserStats,
  previewUsersImport,
  confirmUsersImport,
  getUserActivity,
  createUserActivity,
};