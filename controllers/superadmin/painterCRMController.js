const mongoose = require("mongoose");
const crypto = require("crypto");
const User = require("../../models/superadmin/User");
const Store = require("../../models/superadmin/Store");
const PainterProfile = require("../../models/painter/PainterProfile");
const PainterRegistration = require("../../models/salesExecutive/PainterRegistration");
const PainterScan = require("../../models/painter/PainterScan");
const PainterBarcodeScan = require("../../models/painter/PainterBarcodeScan");
const QRScanHistory = require("../../models/superadmin/QRScanHistory");
const RewardWallet = require("../../models/superadmin/RewardWallet");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");
const PainterFeedback = require("../../models/painter/PainterFeedback");
const PainterVoiceImage = require("../../models/painter/PainterVoiceImage");
const PainterVoiceVideo = require("../../models/painter/PainterVoiceVideo");
const PainterCRMFollowUp = require("../../models/painter/PainterCRMFollowUp");
const PainterCRMAssignment = require("../../models/painter/PainterCRMAssignment");
const Complaint = require("../../models/painter/Complaint");
const StoreSparkClubTask = require("../../models/painter/StoreSparkClubTask");
const StoreSparkClubDailyReport = require("../../models/painter/StoreSparkClubDailyReport");
const {
  getActivePainterTiers,
  getPainterTierState,
} = require("../../utils/painterLoyaltyTiers");
const { getStoreAccessFilter } = require("../../middleware/storeAccessMiddleware");

const ADMIN_ROLES = ["SUPER_ADMIN", "DIRECTOR"];
const STORE_ROLES = ["STORE_OWNER", "STORE_MANAGER", "MANAGER", "FRANCHISE_MANAGER"];
const CRM_ROLES = [
  ...ADMIN_ROLES,
  ...STORE_ROLES,
  "SALES_EXECUTIVE",
  "DEALER",
];
const STORE_PAINTER_ROLES = [...STORE_ROLES];
const SPARK_CLUB_ROLES = [...ADMIN_ROLES, ...STORE_PAINTER_ROLES];
const SOURCE_TYPES = [
  "COMPANY_ADMIN",
  "STORE",
  "DEALER",
  "FRANCHISE",
  "SALES_EXECUTIVE",
];
const normalizeKycStatus = (status) => {
  const normalized = String(status || "").toUpperCase();
  if (normalized === "APPROVED" || normalized === "VERIFIED") return "VERIFIED";
  if (normalized === "REJECTED") return "REJECTED";
  if (normalized === "CORRECTION_REQUIRED") return normalized;
  return "PENDING";
};

const getActorId = (req) => req.storeUser?._id || req.user?.userId;

const getAccessibleStores = (req) =>
  Store.find({ isDraft: { $ne: true }, ...getStoreAccessFilter(req.storeUser) })
    .select("_id storeCode storeName ownershipType")
    .lean();

const getVisiblePainterIds = async (req) => {
  const role = req.storeUser?.role || req.user?.role;
  if (ADMIN_ROLES.includes(role)) return null;

  if (role === "SALES_EXECUTIVE" || role === "DEALER") {
    const sourceType = role;
    const profiles = await PainterProfile.find({
      "registrationSource.type": sourceType,
      "registrationSource.referenceId": String(getActorId(req)),
    }).select("painterId").lean();
    const painterIds = profiles.map((profile) => String(profile.painterId));
    if (role === "SALES_EXECUTIVE") {
      const registrations = await PainterRegistration.find({
        salesExecutive: getActorId(req),
        painterUser: { $ne: null },
      }).select("painterUser").lean();
      painterIds.push(...registrations.map((registration) => String(registration.painterUser)));
      const assignments = await PainterCRMAssignment.find({
        assignedTo: getActorId(req),
        status: { $ne: "CANCELLED" },
      }).select("assignmentType painterIds channelType channelId").lean();
      const assignedPainterIds = assignments
        .filter((assignment) => assignment.assignmentType !== "CHANNEL")
        .flatMap((assignment) => (assignment.painterIds || []).map(String));
      const channelFilters = assignments
        .filter((assignment) => assignment.assignmentType === "CHANNEL" && assignment.channelType && assignment.channelId)
        .map((assignment) => ({
          "registrationSource.type": assignment.channelType,
          "registrationSource.referenceId": String(assignment.channelId),
        }));
      if (channelFilters.length) {
        const channelProfiles = await PainterProfile.find({ $or: channelFilters })
          .select("painterId").lean();
        assignedPainterIds.push(...channelProfiles.map((profile) => String(profile.painterId)));
      }
      painterIds.push(...assignedPainterIds);
    }
    return [...new Set(painterIds)];
  }

  if (["STORE_OWNER", "STORE_MANAGER", "MANAGER", "FRANCHISE_MANAGER"].includes(role)) {
    const stores = await getAccessibleStores(req);
    const storeIds = stores.map((store) => String(store._id));
    if (!storeIds.length) return [];
    const profiles = await PainterProfile.find({
      "registrationSource.type": { $in: ["STORE", "FRANCHISE"] },
      "registrationSource.referenceId": { $in: storeIds },
    }).select("painterId").lean();
    return profiles.map((profile) => profile.painterId);
  }

  return [];
};

exports.getStoreSparkClubContext = async (req, res) => {
  try {
    const stores = await Store.find({
      isDraft: { $ne: true },
      ...getStoreAccessFilter(req.storeUser),
    })
      .select("_id storeCode storeName ownershipType")
      .sort({ storeName: 1 })
      .lean();
    return res.status(200).json({ success: true, stores });
  } catch (error) {
    console.error("Get Store Spark Club context error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch assigned stores" });
  }
};

exports.getStorePainterRegistrations = async (req, res) => {
  try {
    const stores = await getAccessibleStores(req);
    const storeIds = stores.map((store) => store._id);
    if (!storeIds.length) return res.status(200).json({ success: true, count: 0, registrations: [] });

    const filter = { storeId: { $in: storeIds } };
    if (req.query.status && req.query.status !== "ALL") {
      if (!PainterRegistration.schema.path("status").enumValues.includes(req.query.status)) {
        return res.status(400).json({ success: false, message: "Invalid registration status" });
      }
      filter.status = req.query.status;
    }
    if (req.query.search?.trim()) {
      const regex = new RegExp(req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [
        { name: regex },
        { mobile: regex },
        { email: regex },
        { registrationId: regex },
      ];
    }

    const registrations = await PainterRegistration.find(filter)
      .populate("storeId", "storeCode storeName")
      .populate("painterUser", "name userId status kycStatus")
      .sort({ createdAt: -1 })
      .lean();
    return res.status(200).json({ success: true, count: registrations.length, registrations });
  } catch (error) {
    console.error("Get Store Painter registrations error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Store Painter registrations" });
  }
};

exports.createStorePainterRegistration = async (req, res) => {
  try {
    const actorId = getActorId(req);
    const actor = await User.findById(actorId).select("_id role name status");
    if (!actor || !SPARK_CLUB_ROLES.includes(actor.role)) {
      return res.status(403).json({ success: false, message: "You cannot register a Painter for a Store" });
    }

    const storeId = String(req.body.storeId || "");
    if (!mongoose.isValidObjectId(storeId)) {
      return res.status(400).json({ success: false, message: "Select a valid Store" });
    }
    const store = await Store.findOne({ _id: storeId, ...getStoreAccessFilter(req.storeUser) })
      .select("_id storeCode storeName")
      .lean();
    if (!store) return res.status(403).json({ success: false, message: "You are not assigned to the selected Store" });

    const {
      name, mobile, email, address, city, serviceableArea, experience,
      specialization, bankAccountNumber, ifscCode,
    } = req.body;
    if ([name, mobile, address, city, serviceableArea, experience, specialization, bankAccountNumber, ifscCode]
      .some((value) => value == null || !String(value).trim())) {
      return res.status(400).json({ success: false, message: "Please fill all required Painter details" });
    }
    if (!Number.isInteger(Number(experience)) || Number(experience) < 0) {
      return res.status(400).json({ success: false, message: "Experience must be a non-negative whole number" });
    }
    const normalizedMobile = String(mobile).trim();
    const normalizedEmail = String(email || "").trim().toLowerCase();
    if (!/^\d{10}$/.test(normalizedMobile)) {
      return res.status(400).json({ success: false, message: "Enter a valid 10-digit mobile number" });
    }
    if (normalizedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: "Enter a valid email address" });
    }

    const existingUser = await User.findOne({ mobile: normalizedMobile });
    if (existingUser) return res.status(409).json({ success: false, message: "This mobile number is already registered" });
    const existingRegistration = await PainterRegistration.findOne({
      mobile: normalizedMobile,
      status: { $ne: "REJECTED" },
    });
    if (existingRegistration) {
      return res.status(409).json({ success: false, message: "A Painter registration already exists for this mobile number" });
    }
    if (normalizedEmail) {
      const [existingEmail, existingRegistrationEmail] = await Promise.all([
        User.findOne({ email: normalizedEmail }),
        PainterRegistration.findOne({ email: normalizedEmail, status: { $ne: "REJECTED" } }),
      ]);
      if (existingEmail || existingRegistrationEmail) {
        return res.status(409).json({ success: false, message: "This email is already registered" });
      }
    }

    const files = req.files || {};
    const getFileUrl = (file) => file?.path || "";
    const aadhaar = getFileUrl(files.aadhaar?.[0]);
    const profilePhoto = getFileUrl(files.profilePhoto?.[0]);
    const panCard = getFileUrl(files.panCard?.[0]);
    const passbook = getFileUrl(files.passbook?.[0]);
    const cancelledCheque = getFileUrl(files.cancelledCheque?.[0]);
    if (!aadhaar || !profilePhoto) {
      return res.status(400).json({ success: false, message: "Aadhaar and Profile Photo are required" });
    }
    if (!passbook && !cancelledCheque) {
      return res.status(400).json({ success: false, message: "Please upload either Passbook or Cancelled Cheque" });
    }

    const registration = await PainterRegistration.create({
      registrationId: `PR-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
      storeId: store._id,
      registrationSource: {
        type: "STORE",
        referenceId: String(store._id),
        name: `${store.storeName} (${store.storeCode})`,
        registeredBy: actor._id,
      },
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
    });
    return res.status(201).json({
      success: true,
      message: "Painter registration submitted for KYC review",
      registration,
    });
  } catch (error) {
    console.error("Create Store Painter registration error:", error);
    if (error.code === 11000) return res.status(409).json({ success: false, message: "Duplicate Painter registration" });
    if (error.name === "ValidationError") return res.status(400).json({ success: false, message: error.message });
    return res.status(500).json({ success: false, message: "Failed to submit Painter registration" });
  }
};

exports.getStorePainterFeedback = async (req, res) => {
  try {
    const visiblePainterIds = await getVisiblePainterIds(req);
    const painterIds = visiblePainterIds === null
      ? await User.find({ role: "PAINTER" }).distinct("_id")
      : visiblePainterIds;
    if (!painterIds.length) return res.status(200).json({ success: true, feedback: [] });
    const [feedback, images, videos] = await Promise.all([
      PainterFeedback.find({ painter: { $in: painterIds } })
        .populate("painter", "name userId mobile")
        .sort({ createdAt: -1 }).lean(),
      PainterVoiceImage.find({ painter: { $in: painterIds } })
        .populate("painter", "name userId mobile")
        .sort({ createdAt: -1 }).lean(),
      PainterVoiceVideo.find({ painter: { $in: painterIds } })
        .populate("painter", "name userId mobile")
        .sort({ createdAt: -1 }).lean(),
    ]);
    const submissions = [
      ...feedback.map((item) => ({ ...item, submissionType: "Feedback" })),
      ...images.map((item) => ({ ...item, submissionType: "Images" })),
      ...videos.map((item) => ({ ...item, submissionType: "Video" })),
    ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return res.status(200).json({ success: true, feedback: submissions });
  } catch (error) {
    console.error("Get Store Painter feedback error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Painter feedback" });
  }
};

const getPainterAccess = async (req, painterId) => {
  if (!mongoose.isValidObjectId(painterId)) return false;
  const role = req.storeUser?.role || req.user?.role;
  if (ADMIN_ROLES.includes(role)) return true;
  const visibleIds = await getVisiblePainterIds(req);
  return visibleIds.some((id) => String(id) === String(painterId));
};

exports.getPainter360Profile = async (req, res) => {
  const { painterId } = req.params;
  try {
    if (!(await getPainterAccess(req, painterId))) {
      return res.status(403).json({ success: false, message: "You cannot access this Painter's profile" });
    }

    const [user, profile, wallet, transactions, followUps, feedback, images, videos, complaints, tiers] =
      await Promise.all([
        User.findOne({ _id: painterId, role: "PAINTER" })
          .select("_id userId name mobile email city status kycStatus kycRemarks kyc createdAt")
          .lean(),
        PainterProfile.findOne({ painterId }).lean(),
        RewardWallet.findOne({ user: painterId, userType: "PAINTER" }).lean(),
        RewardTransaction.find({ user: painterId, userType: "PAINTER" })
          .sort({ createdAt: -1 })
          .lean(),
        PainterCRMFollowUp.find({ painter: painterId })
          .populate("actor", "name userId role")
          .sort({ createdAt: -1 })
          .lean(),
        PainterFeedback.find({ painter: painterId }).sort({ createdAt: -1 }).lean(),
        PainterVoiceImage.find({ painter: painterId }).sort({ createdAt: -1 }).lean(),
        PainterVoiceVideo.find({ painter: painterId }).sort({ createdAt: -1 }).lean(),
        Complaint.find({ painterId }).sort({ submittedAt: -1 }).lean(),
        getActivePainterTiers(),
      ]);

    if (!user) {
      return res.status(404).json({ success: false, message: "Painter account not found" });
    }

    const [taskAssignments, executiveAssignments] = await Promise.all([
      PainterCRMAssignment.find({
        painterIds: painterId,
        assignmentType: "SPECIFIC_TASK",
      })
        .populate("assignedTo", "name userId")
        .populate("assignedBy", "name userId")
        .populate("completedBy", "name userId")
        .sort({ createdAt: -1 })
        .lean(),
      PainterCRMAssignment.find({
        status: "ACTIVE",
        assignmentType: { $in: ["PERMANENT_PAINTER", "CHANNEL"] },
        $or: [
          { painterIds: painterId },
          {
            assignmentType: "CHANNEL",
            channelType: profile?.registrationSource?.type || "__NONE__",
            channelId: profile?.registrationSource?.referenceId || "__NONE__",
          },
        ],
      })
        .populate("assignedTo", "name userId")
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    const postedStatuses = new Set(["RELEASED", "COMPLETED"]);
    const pendingStatuses = new Set(["PENDING", "APPROVED"]);
    const confirmedScanStatuses = new Set(["RELEASED", "COMPLETED", "APPROVED"]);
    const creditTypes = new Set(["ADD", "APPROVE", "RELEASE"]);
    const cashTransactions = transactions.filter((item) => item.rewardType === "CASH");
    const pointTransactions = transactions.filter((item) => item.rewardType === "POINTS");
    const cashEarned = cashTransactions
      .filter((item) => creditTypes.has(item.transactionType) && postedStatuses.has(item.status))
      .reduce((total, item) => total + Number(item.cashAmount || 0), 0);
    const cashPoints = cashTransactions
      .filter((item) =>
        item.transactionType === "ADD" && item.reference && confirmedScanStatuses.has(item.status)
      )
      .reduce((total, item) => total + Number(item.cashAmount || 0), 0);
    const cashPaid = cashTransactions
      .filter((item) => item.transactionType === "DEDUCT" && postedStatuses.has(item.status))
      .reduce((total, item) => total + Number(item.cashAmount || 0), 0);
    const cashPending = cashTransactions
      .filter((item) => creditTypes.has(item.transactionType) && pendingStatuses.has(item.status))
      .reduce((total, item) => total + Number(item.cashAmount || 0), 0);
    const pointsEarned = pointTransactions
      .filter((item) => creditTypes.has(item.transactionType) && postedStatuses.has(item.status))
      .reduce((total, item) => total + Number(item.points || 0), 0);
    const { currentTier, nextTierTarget, pointsNeeded } = getPainterTierState(
      tiers,
      wallet?.currentPoints || 0
    );
    const latestCashScan = cashTransactions.find((item) =>
      item.reference && item.transactionType === "ADD" && confirmedScanStatuses.has(item.status)
    )?.createdAt || null;
    const latestPointScan = pointTransactions.find((item) =>
      item.reference && item.transactionType === "ADD" && confirmedScanStatuses.has(item.status)
    )?.createdAt || null;
    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const followUpTasks = followUps.filter((item) => !item.assignment).map((item) => {
      const dueDate = item.nextFollowUpDate || item.followUpDate;
      const overdue = item.status === "PENDING" && dueDate && new Date(dueDate) < startOfToday;
      return { ...item, recordType: "FOLLOW_UP", taskStatus: overdue ? "OVERDUE" : item.status };
    });
    const assignedTasks = taskAssignments.map((item) => {
      const overdue = item.status !== "COMPLETED" && item.dueDate && new Date(item.dueDate) < startOfToday;
      return {
        ...item,
        recordType: "ASSIGNMENT",
        taskStatus: overdue ? "OVERDUE" : item.status,
      };
    });

    return res.status(200).json({
      success: true,
      profile: {
        id: user._id,
        userId: user.userId,
        name: user.name,
        mobile: user.mobile,
        email: user.email,
        registrationDate: profile?.joinedAt || user.createdAt,
        channel: profile?.registrationSource || { type: "UNKNOWN", name: "" },
        kycStatus: normalizeKycStatus(user.kycStatus || profile?.kycStatus),
        kycRemarks: user.kycRemarks || "",
        kycDetails: {
          aadhaarNumber: user.kyc?.aadhaarNumber
            ? `XXXX-XXXX-${String(user.kyc.aadhaarNumber).slice(-4)}`
            : "",
          panNumber: user.kyc?.panNumber
            ? `${String(user.kyc.panNumber).slice(0, 2)}*****${String(user.kyc.panNumber).slice(-2)}`
            : "",
          documents: [
            ["Aadhaar", user.kyc?.aadhaarImage],
            ["Profile photo", user.kyc?.profilePhoto],
            ["PAN", user.kyc?.panImage],
            ["Bank passbook", user.kyc?.bankPassbook],
            ["Cancelled cheque", user.kyc?.cancelledChequeImage],
          ].filter(([, url]) => Boolean(url)).map(([label, url]) => ({ label, url })),
        },
      },
      salesExecutiveAssignments: executiveAssignments,
      cashToken: {
        total: new Set(cashTransactions
          .filter((item) => item.transactionType === "ADD" && item.reference && confirmedScanStatuses.has(item.status))
          .map((item) => item.reference)).size,
        cashPoints,
        latestScanDate: latestCashScan,
        history: cashTransactions,
      },
      cashback: {
        earned: cashEarned,
        paid: cashPaid,
        pending: cashPending,
        history: cashTransactions,
      },
      loyalty: {
        totalPoints: Number(wallet?.currentPoints || 0),
        pointsEarned,
        latestPointScanDate: latestPointScan,
        scanDays: latestPointScan
          ? Math.max(0, Math.floor((now.getTime() - new Date(latestPointScan).getTime()) / 86400000))
          : null,
        history: pointTransactions,
      },
      tier: {
        current: currentTier?.tierName || "-",
        nextTarget: nextTierTarget,
        pointsNeeded,
        rewards: transactions.filter((item) => item.status === "RELEASED" || item.status === "COMPLETED"),
      },
      followUps,
      tasks: [...assignedTasks, ...followUpTasks],
      feedback: [
        ...feedback.map((item) => ({ ...item, submissionType: "Feedback" })),
        ...images.map((item) => ({ ...item, submissionType: "Images" })),
        ...videos.map((item) => ({ ...item, submissionType: "Video" })),
      ].sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt)),
      complaints,
    });
  } catch (error) {
    console.error("Get Painter 360 profile error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Painter 360 profile" });
  }
};

exports.getPainterCRMOptions = async (_req, res) => {
  try {
    const [stores, franchiseStores, dealers, salesExecutives] = await Promise.all([
      Store.find({ isDraft: { $ne: true } })
        .select("_id storeCode storeName ownershipType")
        .sort({ storeName: 1 })
        .lean(),
      Store.find({ isDraft: { $ne: true }, ownershipType: "FRANCHISE_OWNED" })
        .select("_id storeCode storeName ownershipType")
        .sort({ storeName: 1 })
        .lean(),
      User.find({ role: "DEALER", status: "ACTIVE" })
        .select("_id userId name")
        .sort({ name: 1 })
        .lean(),
      User.find({ role: "SALES_EXECUTIVE", status: "ACTIVE" })
        .select("_id userId name")
        .sort({ name: 1 })
        .lean(),
    ]);

    return res.status(200).json({ success: true, stores, franchiseStores, dealers, salesExecutives });
  } catch (error) {
    console.error("Get Painter CRM options error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Painter CRM options" });
  }
};

exports.getPainterCRMAssignments = async (_req, res) => {
  try {
    const assignments = await PainterCRMAssignment.find({})
      .populate("assignedTo", "name userId")
      .populate("assignedBy", "name userId")
      .populate("painterIds", "name userId mobile")
      .populate("completedBy", "name userId")
      .sort({ createdAt: -1 })
      .lean();
    return res.status(200).json({ success: true, assignments });
  } catch (error) {
    console.error("Get Painter CRM assignments error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Painter assignments" });
  }
};

exports.createPainterCRMAssignment = async (req, res) => {
  const {
    assignmentType,
    assignedTo,
    painterIds = [],
    painterId,
    channelType,
    channelId,
    taskType,
    priority = "NORMAL",
    dueDate,
    instructions = "",
  } = req.body || {};
  try {
    if (!["PERMANENT_PAINTER", "CHANNEL", "SPECIFIC_TASK"].includes(assignmentType)) {
      return res.status(400).json({ success: false, message: "Select a valid assignment type" });
    }
    if (!mongoose.isValidObjectId(assignedTo)) {
      return res.status(400).json({ success: false, message: "Select a Sales Executive" });
    }
    if (!["NORMAL", "HIGH", "URGENT"].includes(priority)) {
      return res.status(400).json({ success: false, message: "Select a valid priority" });
    }
    if (String(instructions).length > 2000) {
      return res.status(400).json({ success: false, message: "Instructions must be 2000 characters or fewer" });
    }
    const executive = await User.findOne({
      _id: assignedTo,
      role: "SALES_EXECUTIVE",
      status: "ACTIVE",
    }).select("_id");
    if (!executive) {
      return res.status(404).json({ success: false, message: "Active Sales Executive not found" });
    }

    const assignmentData = {
      assignmentType,
      assignedTo: executive._id,
      assignedBy: getActorId(req),
      instructions: String(instructions).trim(),
      priority,
      status: assignmentType === "SPECIFIC_TASK" ? "PENDING" : "ACTIVE",
    };
    if (assignmentType === "PERMANENT_PAINTER" || assignmentType === "SPECIFIC_TASK") {
      const selectedPainterIds = assignmentType === "SPECIFIC_TASK" ? [painterId] : painterIds;
      if (!Array.isArray(selectedPainterIds) || !selectedPainterIds.length ||
          selectedPainterIds.some((id) => !mongoose.isValidObjectId(id))) {
        return res.status(400).json({
          success: false,
          message: assignmentType === "SPECIFIC_TASK" ? "Select a Painter for this task" : "Select at least one Painter",
        });
      }
      if (assignmentType === "SPECIFIC_TASK" && !String(taskType || "").trim()) {
        return res.status(400).json({ success: false, message: "Enter the specific task purpose" });
      }
      if (assignmentType === "SPECIFIC_TASK" && (!dueDate || Number.isNaN(Date.parse(dueDate)))) {
        return res.status(400).json({ success: false, message: "Enter a valid task due date" });
      }
      const uniqueIds = [...new Set(selectedPainterIds.map(String))];
      const validPainters = await User.find({
        _id: { $in: uniqueIds },
        role: "PAINTER",
      }).distinct("_id");
      if (validPainters.length !== uniqueIds.length) {
        return res.status(400).json({ success: false, message: "One or more selected Painters are invalid" });
      }
      assignmentData.painterIds = uniqueIds;
      if (assignmentType === "SPECIFIC_TASK") {
        assignmentData.taskType = String(taskType).trim();
        assignmentData.dueDate = new Date(dueDate);
      }
    } else {
      if (!["STORE", "DEALER", "FRANCHISE"].includes(channelType) || !mongoose.isValidObjectId(channelId)) {
        return res.status(400).json({ success: false, message: "Select a valid Store, Dealer or Franchise" });
      }
      let channel;
      if (channelType === "DEALER") {
        channel = await User.findOne({ _id: channelId, role: "DEALER", status: "ACTIVE" })
          .select("name userId").lean();
        assignmentData.channelName = channel ? `${channel.name} (${channel.userId})` : "";
      } else {
        channel = await Store.findOne({
          _id: channelId,
          isDraft: { $ne: true },
          ...(channelType === "FRANCHISE" ? { ownershipType: "FRANCHISE_OWNED" } : {}),
        }).select("storeName storeCode").lean();
        assignmentData.channelName = channel ? `${channel.storeName} (${channel.storeCode})` : "";
      }
      if (!channel) return res.status(404).json({ success: false, message: `${channelType} channel not found` });
      assignmentData.channelType = channelType;
      assignmentData.channelId = String(channelId);
    }

    assignmentData.statusHistory = [{
      status: assignmentData.status,
      changedBy: getActorId(req),
      changedAt: new Date(),
      note: "Assignment created",
    }];
    const assignment = await PainterCRMAssignment.create(assignmentData);
    await assignment.populate([
      { path: "assignedTo", select: "name userId" },
      { path: "assignedBy", select: "name userId" },
      { path: "painterIds", select: "name userId mobile" },
    ]);
    return res.status(201).json({ success: true, assignment });
  } catch (error) {
    console.error("Create Painter CRM assignment error:", error);
    if (error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: "Failed to create Painter assignment" });
  }
};

exports.updatePainterCRMAssignmentStatus = async (req, res) => {
  const { assignmentId } = req.params;
  const { status, completionNote = "" } = req.body || {};
  if (!["PENDING", "IN_PROGRESS", "COMPLETED"].includes(status)) {
    return res.status(400).json({ success: false, message: "Invalid task status" });
  }
  if (String(completionNote).length > 2000) {
    return res.status(400).json({ success: false, message: "Completion note must be 2000 characters or fewer" });
  }
  try {
    if (!mongoose.isValidObjectId(assignmentId)) {
      return res.status(400).json({ success: false, message: "Invalid assignment ID" });
    }
    const assignment = await PainterCRMAssignment.findOne({
      _id: assignmentId,
      assignmentType: "SPECIFIC_TASK",
    });
    if (!assignment) return res.status(404).json({ success: false, message: "Painter task not found" });
    const actorId = getActorId(req);
    const role = req.storeUser?.role || req.user?.role;
    if (!ADMIN_ROLES.includes(role) &&
        (role !== "SALES_EXECUTIVE" || String(assignment.assignedTo) !== String(actorId))) {
      return res.status(403).json({ success: false, message: "Only the assigned Sales Executive can update this task" });
    }

    const changedAt = new Date();
    assignment.status = status;
    assignment.statusHistory.push({
      status,
      changedBy: actorId,
      changedAt,
      note: String(completionNote).trim(),
    });
    if (status === "COMPLETED") {
      assignment.completedBy = actorId;
      assignment.completedAt = changedAt;
      assignment.completionNote = String(completionNote).trim();
    } else {
      assignment.completedBy = null;
      assignment.completedAt = null;
      assignment.completionNote = "";
    }
    await assignment.save();

    if (status === "COMPLETED" && assignment.painterIds.length) {
      const existingCompletion = await PainterCRMFollowUp.findOne({ assignment: assignment._id }).select("_id");
      if (!existingCompletion) {
        const [painter, profile, actor] = await Promise.all([
          User.findById(assignment.painterIds[0]).select("_id name userId mobile"),
          PainterProfile.findOne({ painterId: assignment.painterIds[0] }).lean(),
          User.findById(actorId).select("name role"),
        ]);
        if (!painter || !actor) {
          return res.status(500).json({ success: false, message: "Task completed, but its shared history could not be recorded" });
        }
        await PainterCRMFollowUp.create({
          painter: painter._id,
          actor: actorId,
          actorName: actor.name || "",
          actorRole: role === "DIRECTOR" || role === "SUPER_ADMIN" ? "COMPANY_ADMIN" : role,
          sourceType: role === "DIRECTOR" || role === "SUPER_ADMIN" ? "COMPANY_ADMIN" : role,
          painterName: painter.name || "",
          painterUserId: painter.userId || "",
          painterMobile: painter.mobile || "",
          channelType: profile?.registrationSource?.type || "",
          channelId: profile?.registrationSource?.referenceId || "",
          channelName: profile?.registrationSource?.name || "",
          purpose: assignment.taskType,
          contactMethod: "TASK",
          contactStatus: "TASK_COMPLETED",
          note: assignment.instructions || `Completed task: ${assignment.taskType}`,
          response: assignment.completionNote || "Assigned task completed.",
          nextAction: "Task completed",
          followUpDate: changedAt,
          status: "COMPLETED",
          assignment: assignment._id,
        });
      }
    }

    await assignment.populate([
      { path: "assignedTo", select: "name userId" },
      { path: "assignedBy", select: "name userId" },
      { path: "completedBy", select: "name userId" },
      { path: "painterIds", select: "name userId mobile" },
    ]);
    return res.status(200).json({ success: true, assignment });
  } catch (error) {
    console.error("Update Painter CRM task status error:", error);
    if (error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: "Failed to update Painter task" });
  }
};

exports.getPainterCRM = async (req, res) => {
  try {
    const visibleIds = await getVisiblePainterIds(req);
    const users = await User.find({
      role: "PAINTER",
      ...(visibleIds === null ? {} : { _id: { $in: visibleIds } }),
    })
      .select("_id userId name mobile email city status kycStatus createdAt")
      .sort({ createdAt: -1 })
      .lean();
    const painterIds = users.map((user) => user._id);

    if (!painterIds.length) {
      return res.status(200).json({
        success: true,
        painters: [],
        summary: {
          painters: 0,
          validScans: 0,
          points: 0,
          cashback: 0,
          followUps: 0,
          todayFollowUps: 0,
          dueTodayFollowUps: 0,
          pendingFollowUps: 0,
          overdueFollowUps: 0,
          bySource: {},
        },
      });
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const startOfTomorrow = new Date(startOfToday);
    startOfTomorrow.setDate(startOfTomorrow.getDate() + 1);

    const [
      profiles,
      wallets,
      painterScans,
      barcodeScans,
      qrScans,
      pointTransactions,
      cashTransactions,
      feedback,
      voiceImages,
      voiceVideos,
      followUps,
      tiers,
    ] = await Promise.all([
      PainterProfile.find({ painterId: { $in: painterIds } }).lean(),
      RewardWallet.find({ user: { $in: painterIds }, userType: "PAINTER" }).lean(),
      PainterScan.aggregate([
        { $match: { painter: { $in: painterIds }, scanStatus: "VALID" } },
        { $group: { _id: "$painter", count: { $sum: 1 }, lastScanAt: { $max: "$createdAt" } } },
      ]),
      PainterBarcodeScan.aggregate([
        { $match: { painter: { $in: painterIds }, scanStatus: "VALID" } },
        { $group: { _id: "$painter", count: { $sum: 1 }, lastScanAt: { $max: "$createdAt" } } },
      ]),
      QRScanHistory.aggregate([
        { $match: { painter: { $in: painterIds }, scanStatus: "Valid" } },
        {
          $group: {
            _id: "$painter",
            count: { $sum: 1 },
            points: { $sum: "$pointsAwarded" },
            lastScanAt: { $max: "$createdAt" },
          },
        },
      ]),
      RewardTransaction.aggregate([
        {
          $match: {
            user: { $in: painterIds },
            userType: "PAINTER",
            rewardType: "POINTS",
            transactionType: "ADD",
            status: { $in: ["COMPLETED", "RELEASED", "APPROVED"] },
          },
        },
        {
          $group: {
            _id: "$user",
            references: { $addToSet: "$reference" },
            lastScanAt: { $max: "$createdAt" },
          },
        },
      ]),
      RewardTransaction.aggregate([
        {
          $match: {
            user: { $in: painterIds },
            userType: "PAINTER",
            rewardType: "CASH",
            transactionType: "ADD",
            status: { $in: ["COMPLETED", "RELEASED", "APPROVED"] },
            reference: { $exists: true, $nin: [null, ""] },
          },
        },
        {
          $group: {
            _id: "$user",
            references: { $addToSet: "$reference" },
            amount: { $sum: "$cashAmount" },
            lastScanAt: { $max: "$createdAt" },
          },
        },
      ]),
      PainterFeedback.aggregate([
        { $match: { painter: { $in: painterIds } } },
        { $group: { _id: "$painter", count: { $sum: 1 } } },
      ]),
      PainterVoiceImage.aggregate([
        { $match: { painter: { $in: painterIds } } },
        { $group: { _id: "$painter", count: { $sum: 1 } } },
      ]),
      PainterVoiceVideo.aggregate([
        { $match: { painter: { $in: painterIds } } },
        { $group: { _id: "$painter", count: { $sum: 1 } } },
      ]),
      PainterCRMFollowUp.aggregate([
        { $match: { painter: { $in: painterIds } } },
        {
          $group: {
            _id: "$painter",
            count: { $sum: 1 },
            todayCount: {
              $sum: {
                $cond: [
                  {
                    $gte: [
                      "$createdAt",
                        startOfToday,
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            dueTodayCount: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ["$status", "PENDING"] },
                      { $gte: [{ $ifNull: ["$nextFollowUpDate", "$followUpDate"] }, startOfToday] },
                      { $lt: [{ $ifNull: ["$nextFollowUpDate", "$followUpDate"] }, startOfTomorrow] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            pendingCount: { $sum: { $cond: [{ $eq: ["$status", "PENDING"] }, 1, 0] } },
            completedCount: { $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] } },
            overdueCount: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ["$status", "PENDING"] },
                      { $lt: [{ $ifNull: ["$nextFollowUpDate", "$followUpDate"] }, startOfToday] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            lastFollowUpAt: { $max: "$createdAt" },
            nextFollowUpAt: {
              $min: {
                $cond: [
                  { $eq: ["$status", "PENDING"] },
                  { $ifNull: ["$nextFollowUpDate", "$followUpDate"] },
                  new Date("9999-12-31T00:00:00.000Z"),
                ],
              },
            },
          },
        },
      ]),
      getActivePainterTiers(),
    ]);

    const mapById = (items) => new Map(items.map((item) => [String(item._id), item]));
    const profileByPainter = new Map(profiles.map((item) => [String(item.painterId), item]));
    const walletByPainter = new Map(wallets.map((item) => [String(item.user), item]));
    const scansByPainter = mapById(painterScans);
    const barcodeByPainter = mapById(barcodeScans);
    const qrByPainter = mapById(qrScans);
    const pointByPainter = mapById(pointTransactions);
    const cashByPainter = mapById(cashTransactions);
    const feedbackByPainter = mapById(feedback);
    const voiceImagesByPainter = mapById(voiceImages);
    const voiceVideosByPainter = mapById(voiceVideos);
    const followUpsByPainter = mapById(followUps);

    const painters = users.map((user) => {
      const id = String(user._id);
      const profile = profileByPainter.get(id);
      const wallet = walletByPainter.get(id);
      const qr = qrByPainter.get(id);
      const pointsTransactionReferences = pointByPainter.get(id)?.references || [];
      const cashTransaction = cashByPainter.get(id);
      const lastTokenScanAt = [
        scansByPainter.get(id)?.lastScanAt,
        barcodeByPainter.get(id)?.lastScanAt,
        qr?.lastScanAt,
      ]
        .filter(Boolean)
        .sort((left, right) => new Date(right).getTime() - new Date(left).getTime())[0] || null;
      const feedbackCount =
        Number(feedbackByPainter.get(id)?.count || 0) +
        Number(voiceImagesByPainter.get(id)?.count || 0) +
        Number(voiceVideosByPainter.get(id)?.count || 0);
      const points = Number(wallet?.currentPoints || 0);
      const tier = getPainterTierState(tiers, points).currentTier;
      const kycStatus = normalizeKycStatus(user.kycStatus || profile?.kycStatus);
      return {
        ...user,
        registrationSource: profile?.registrationSource || { type: "UNKNOWN", name: "" },
        kycStatus,
        registeredAt: profile?.joinedAt || user.createdAt,
        metrics: {
          pointTokenScans: Math.max(
            Number(qr?.count || 0),
            pointsTransactionReferences.filter(Boolean).length
          ),
          cashTokenScans: (cashTransaction?.references || []).filter(Boolean).length,
          lastPointScanAt: pointByPainter.get(id)?.lastScanAt || null,
          validScans:
            Number(scansByPainter.get(id)?.count || 0) +
            Number(barcodeByPainter.get(id)?.count || 0) +
            Number(qr?.count || 0),
          points,
          cashPoints: Number(cashTransaction?.amount || 0),
          cashback: Number(wallet?.currentCashBalance || 0),
          cashbackEarned: Number(cashTransaction?.amount || 0),
          lastCashScanAt: cashTransaction?.lastScanAt || null,
          lastTokenScanAt,
          tierStatus: tier?.tierName || "-",
          feedbackCount,
          followUpCount: Number(followUpsByPainter.get(id)?.count || 0),
          lastFollowUpAt: followUpsByPainter.get(id)?.lastFollowUpAt || null,
          todayFollowUps: Number(followUpsByPainter.get(id)?.todayCount || 0),
          dueTodayFollowUps: Number(followUpsByPainter.get(id)?.dueTodayCount || 0),
          pendingFollowUps: Number(followUpsByPainter.get(id)?.pendingCount || 0),
          completedFollowUps: Number(followUpsByPainter.get(id)?.completedCount || 0),
          overdueFollowUps: Number(followUpsByPainter.get(id)?.overdueCount || 0),
          nextFollowUpAt: followUpsByPainter.get(id)?.nextFollowUpAt?.getFullYear?.() === 9999
            ? null
            : followUpsByPainter.get(id)?.nextFollowUpAt || null,
        },
      };
    });

    const summary = painters.reduce(
      (totals, painter) => ({
        painters: totals.painters + 1,
        validScans: totals.validScans + painter.metrics.validScans,
        points: totals.points + painter.metrics.points,
        cashback: totals.cashback + painter.metrics.cashback,
        followUps: totals.followUps + painter.metrics.followUpCount,
        todayFollowUps: totals.todayFollowUps + painter.metrics.todayFollowUps,
        dueTodayFollowUps: totals.dueTodayFollowUps + painter.metrics.dueTodayFollowUps,
        pendingFollowUps: totals.pendingFollowUps + painter.metrics.pendingFollowUps,
        overdueFollowUps: totals.overdueFollowUps + painter.metrics.overdueFollowUps,
      }),
        {
          painters: 0,
          validScans: 0,
          points: 0,
          cashback: 0,
          followUps: 0,
          todayFollowUps: 0,
          dueTodayFollowUps: 0,
          pendingFollowUps: 0,
          overdueFollowUps: 0,
        }
    );
    summary.bySource = painters.reduce((counts, painter) => {
      const source = painter.registrationSource?.type || "UNKNOWN";
      counts[source] = (counts[source] || 0) + 1;
      return counts;
    }, {});

    return res.status(200).json({ success: true, painters, summary });
  } catch (error) {
    console.error("Get Painter CRM error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Painter CRM data" });
  }
};

exports.updatePainterSource = async (req, res) => {
  const { painterId } = req.params;
  const { type, referenceId = "", name = "" } = req.body || {};
  if (!mongoose.isValidObjectId(painterId)) {
    return res.status(400).json({ success: false, message: "Invalid Painter ID" });
  }
  if (!SOURCE_TYPES.includes(type) || !String(name).trim()) {
    return res.status(400).json({ success: false, message: "Select a valid source and enter its name" });
  }
  if (referenceId && !mongoose.isValidObjectId(referenceId)) {
    return res.status(400).json({ success: false, message: "Invalid source reference" });
  }
  if (["STORE", "DEALER", "SALES_EXECUTIVE"].includes(type) && !referenceId) {
    return res.status(400).json({ success: false, message: "Select a source record" });
  }
  try {
    const user = await User.findOne({ _id: painterId, role: "PAINTER" })
      .select("_id name mobile email");
    if (!user) return res.status(404).json({ success: false, message: "Painter not found" });
    let sourceName = String(name).trim();
    if (referenceId && type === "STORE") {
      const store = await Store.findOne({ _id: referenceId, isDraft: { $ne: true } })
        .select("storeName storeCode")
        .lean();
      if (!store) return res.status(404).json({ success: false, message: "Store source not found" });
      sourceName = `${store.storeName} (${store.storeCode})`;
    } else if (referenceId && type === "FRANCHISE") {
      const franchise = await Store.findOne({
        _id: referenceId,
        isDraft: { $ne: true },
        ownershipType: "FRANCHISE_OWNED",
      }).select("storeName storeCode").lean();
      if (!franchise) return res.status(404).json({ success: false, message: "Franchise source not found" });
      sourceName = `${franchise.storeName} (${franchise.storeCode})`;
    } else if (referenceId && ["DEALER", "SALES_EXECUTIVE"].includes(type)) {
      const sourceUser = await User.findOne({
        _id: referenceId,
        role: type,
        status: "ACTIVE",
      }).select("name userId").lean();
      if (!sourceUser) return res.status(404).json({ success: false, message: `${type === "DEALER" ? "Dealer" : "Sales Executive"} source not found` });
      sourceName = `${sourceUser.name} (${sourceUser.userId})`;
    }
    const profile = await PainterProfile.findOneAndUpdate(
      { painterId },
      {
        $set: {
          painterId,
          registrationSource: {
            type,
            referenceId: String(referenceId),
            name: sourceName,
            assignedBy: getActorId(req),
            assignedAt: new Date(),
          },
        },
        $setOnInsert: {
          name: user.name || "",
          mobile: user.mobile || "",
          email: user.email || "",
        },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );
    return res.status(200).json({ success: true, registrationSource: profile.registrationSource });
  } catch (error) {
    console.error("Update Painter source error:", error);
    return res.status(500).json({ success: false, message: "Failed to update Painter source" });
  }
};

exports.getPainterFollowUps = async (req, res) => {
  try {
    if (!(await getPainterAccess(req, req.params.painterId))) {
      return res.status(403).json({ success: false, message: "You cannot access this Painter's follow-up history" });
    }
    const followUps = await PainterCRMFollowUp.find({ painter: req.params.painterId })
      .populate("actor", "name userId role")
      .sort({ createdAt: -1 })
      .lean();
    return res.status(200).json({ success: true, followUps });
  } catch (error) {
    console.error("Get Painter follow-ups error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Painter follow-up history" });
  }
};

exports.createPainterFollowUp = async (req, res) => {
  const { painterId } = req.params;
  const {
    purpose,
    contactMethod,
    contactStatus,
    note,
    response,
    nextAction,
    status,
    nextFollowUpDate,
  } = req.body || {};
  if (!String(purpose || "").trim() ||
      !String(contactMethod || "").trim() ||
      !String(contactStatus || "").trim() ||
      !String(note || "").trim() ||
      !String(response || "").trim() ||
      !String(nextAction || "").trim()) {
    return res.status(400).json({
      success: false,
      message: "Purpose, contact method, contact status, Painter response, comment and next action are required",
    });
  }
  if (!["PENDING", "COMPLETED"].includes(status)) {
    return res.status(400).json({ success: false, message: "Invalid follow-up status" });
  }
  if (status === "PENDING" && !nextFollowUpDate) {
    return res.status(400).json({ success: false, message: "A next follow-up date is required for pending follow-ups" });
  }
  if (nextFollowUpDate && Number.isNaN(Date.parse(nextFollowUpDate))) {
    return res.status(400).json({ success: false, message: "Enter a valid next follow-up date" });
  }
  try {
    if (!(await getPainterAccess(req, painterId))) {
      return res.status(403).json({ success: false, message: "You cannot follow up with this Painter" });
    }
    const role = req.storeUser?.role || req.user.role;
    const actorRole = role === "MANAGER" ? "STORE_MANAGER" : role;
    const [painter, profile, actor] = await Promise.all([
      User.findOne({ _id: painterId, role: "PAINTER" }).select("_id name userId mobile"),
      PainterProfile.findOne({ painterId }).lean(),
      User.findById(getActorId(req)).select("name"),
    ]);
    if (!painter || !actor) {
      return res.status(404).json({ success: false, message: "Painter or follow-up user not found" });
    }
    const followUp = await PainterCRMFollowUp.create({
      painter: painterId,
      actor: getActorId(req),
      actorName: actor.name || "",
      actorRole,
      sourceType: role === "DIRECTOR" || role === "SUPER_ADMIN"
        ? "COMPANY_ADMIN"
        : role === "STORE_OWNER" || role === "STORE_MANAGER" || role === "MANAGER"
          ? "STORE"
          : role === "FRANCHISE_MANAGER"
            ? "FRANCHISE"
          : role,
      painterName: painter.name || "",
      painterUserId: painter.userId || "",
      painterMobile: painter.mobile || "",
      channelType: profile?.registrationSource?.type || "",
      channelId: profile?.registrationSource?.referenceId || "",
      channelName: profile?.registrationSource?.name || "",
      purpose: String(purpose).trim(),
      contactMethod: String(contactMethod).trim(),
      contactStatus: String(contactStatus).trim(),
      note: String(note).trim(),
      response: String(response).trim(),
      nextAction: String(nextAction).trim(),
      followUpDate: new Date(),
      nextFollowUpDate: nextFollowUpDate ? new Date(nextFollowUpDate) : null,
      status,
    });
    await followUp.populate("actor", "name userId role");
    return res.status(201).json({ success: true, followUp });
  } catch (error) {
    console.error("Create Painter follow-up error:", error);
    if (error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: "Failed to save Painter follow-up" });
  }
};

exports.updatePainterFollowUpStatus = async (req, res) => {
  const { painterId, followUpId } = req.params;
  const { status } = req.body || {};
  if (!["PENDING", "COMPLETED"].includes(status)) {
    return res.status(400).json({ success: false, message: "Invalid follow-up status" });
  }
  try {
    if (!(await getPainterAccess(req, painterId))) {
      return res.status(403).json({ success: false, message: "You cannot update this Painter's follow-up" });
    }
    if (!mongoose.isValidObjectId(followUpId)) {
      return res.status(400).json({ success: false, message: "Invalid follow-up ID" });
    }
    const followUp = await PainterCRMFollowUp.findOne({ _id: followUpId, painter: painterId });
    if (!followUp) return res.status(404).json({ success: false, message: "Follow-up not found" });
    followUp.status = status;
    followUp.statusHistory.push({
      status,
      changedBy: getActorId(req),
      changedAt: new Date(),
    });
    await followUp.save();
    await followUp.populate("actor", "name userId role");
    return res.status(200).json({ success: true, followUp });
  } catch (error) {
    console.error("Update Painter follow-up status error:", error);
    if (error.name === "ValidationError") return res.status(400).json({ success: false, message: error.message });
    return res.status(500).json({ success: false, message: "Failed to update follow-up status" });
  }
};

const getSparkClubStoreScope = async (req) => {
  if (ADMIN_ROLES.includes(req.storeUser?.role || req.user?.role)) return null;
  const stores = await getAccessibleStores(req);
  return stores.map((store) => String(store._id));
};

const getScopedStoreFilter = async (req, res) => {
  const storeIds = await getSparkClubStoreScope(req);
  const requestedStoreId = String(req.query.storeId || "");
  if (requestedStoreId && !mongoose.isValidObjectId(requestedStoreId)) {
    res.status(400).json({ success: false, message: "Invalid Store ID" });
    return null;
  }
  if (requestedStoreId && storeIds && !storeIds.includes(requestedStoreId)) {
    res.status(403).json({ success: false, message: "You are not assigned to this Store" });
    return null;
  }
  if (requestedStoreId) return { storeId: requestedStoreId };
  return storeIds ? { storeId: { $in: storeIds } } : {};
};

exports.getStoreSparkClubTasks = async (req, res) => {
  try {
    const filter = await getScopedStoreFilter(req, res);
    if (!filter) return;
    const storeTasks = await StoreSparkClubTask.find(filter)
      .populate("storeId", "storeCode storeName ownershipType")
      .populate("assignedBy", "name userId")
      .populate("completedBy", "name userId")
      .sort({ status: 1, dueDate: 1, createdAt: -1 })
      .lean();
    const scopedStoreIds = filter.storeId
      ? [String(filter.storeId)]
      : await getSparkClubStoreScope(req);
    const stores = await Store.find({
      isDraft: { $ne: true },
      ...(scopedStoreIds ? { _id: { $in: scopedStoreIds } } : {}),
    }).select("_id storeCode storeName ownershipType").lean();
    const storeById = new Map(stores.map((store) => [String(store._id), store]));
    const profiles = stores.length
      ? await PainterProfile.find({
        "registrationSource.type": { $in: ["STORE", "FRANCHISE"] },
        "registrationSource.referenceId": { $in: stores.map((store) => String(store._id)) },
      }).select("painterId registrationSource").lean()
      : [];
    const painterIds = profiles.map((profile) => profile.painterId);
    const executiveTasks = painterIds.length
      ? await PainterCRMAssignment.find({
        assignmentType: "SPECIFIC_TASK",
        painterIds: { $in: painterIds },
      })
        .populate("assignedTo", "name userId")
        .populate("assignedBy", "name userId")
        .populate("completedBy", "name userId")
        .populate("painterIds", "name userId mobile")
        .sort({ status: 1, dueDate: 1, createdAt: -1 })
        .lean()
      : [];
    const profileByPainterId = new Map(profiles.map((profile) => [String(profile.painterId), profile]));
    const sharedExecutiveTasks = executiveTasks.map((task) => {
      const painter = task.painterIds?.[0];
      const profile = painter && profileByPainterId.get(String(painter._id));
      const storeId = profile?.registrationSource?.referenceId;
      return {
        ...task,
        title: task.taskType,
        description: [
          `Painter: ${painter?.name || "Painter"} · ${painter?.userId || ""} · ${painter?.mobile || ""}`,
          task.instructions,
        ].filter(Boolean).join("\n"),
        storeId: storeById.get(String(storeId)) || null,
        isPainterExecutiveTask: true,
      };
    });
    const tasks = [...storeTasks, ...sharedExecutiveTasks]
      .sort((left, right) => {
        if (left.status !== right.status) return left.status === "PENDING" ? -1 : 1;
        return new Date(left.dueDate || 0) - new Date(right.dueDate || 0);
      });
    return res.status(200).json({ success: true, tasks });
  } catch (error) {
    console.error("Get Store Spark Club tasks error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Store tasks" });
  }
};

exports.createStoreSparkClubTask = async (req, res) => {
  const { storeId, title, description = "", dueDate = "" } = req.body || {};
  if (!mongoose.isValidObjectId(storeId) || !String(title || "").trim()) {
    return res.status(400).json({ success: false, message: "Select a Store and enter a task title" });
  }
  if (dueDate && Number.isNaN(Date.parse(dueDate))) {
    return res.status(400).json({ success: false, message: "Enter a valid task due date" });
  }
  try {
    const store = await Store.findOne({ _id: storeId, isDraft: { $ne: true } })
      .select("_id")
      .lean();
    if (!store) return res.status(404).json({ success: false, message: "Store not found" });
    const task = await StoreSparkClubTask.create({
      storeId: store._id,
      title: String(title).trim(),
      description: String(description).trim(),
      dueDate: dueDate ? new Date(dueDate) : null,
      assignedBy: getActorId(req),
    });
    await task.populate([
      { path: "storeId", select: "storeCode storeName ownershipType" },
      { path: "assignedBy", select: "name userId" },
    ]);
    return res.status(201).json({ success: true, task });
  } catch (error) {
    console.error("Create Store Spark Club task error:", error);
    if (error.name === "ValidationError") return res.status(400).json({ success: false, message: error.message });
    return res.status(500).json({ success: false, message: "Failed to assign Store task" });
  }
};

exports.updateStoreSparkClubTaskStatus = async (req, res) => {
  const { taskId } = req.params;
  const { status, completionNote = "" } = req.body || {};
  const role = req.storeUser?.role || req.user?.role;
  if (!mongoose.isValidObjectId(taskId)) {
    return res.status(400).json({ success: false, message: "Invalid task ID" });
  }
  if (!["PENDING", "COMPLETED"].includes(status)) {
    return res.status(400).json({ success: false, message: "Invalid task status" });
  }
  if (!ADMIN_ROLES.includes(role) && status !== "COMPLETED") {
    return res.status(403).json({ success: false, message: "Store users can only complete assigned tasks" });
  }
  try {
    const storeIds = await getSparkClubStoreScope(req);
    const taskFilter = { _id: taskId, ...(storeIds ? { storeId: { $in: storeIds } } : {}) };
    const task = await StoreSparkClubTask.findOne(taskFilter);
    if (!task) return res.status(404).json({ success: false, message: "Assigned task not found" });
    if (task.status !== status) {
      task.status = status;
      task.completedBy = status === "COMPLETED" ? getActorId(req) : null;
      task.completedAt = status === "COMPLETED" ? new Date() : null;
      task.completionNote = status === "COMPLETED" ? String(completionNote).trim() : "";
      task.statusHistory.push({
        status,
        changedBy: getActorId(req),
        changedAt: new Date(),
        note: task.completionNote,
      });
      await task.save();
    }
    await task.populate([
      { path: "storeId", select: "storeCode storeName ownershipType" },
      { path: "assignedBy", select: "name userId" },
      { path: "completedBy", select: "name userId" },
    ]);
    return res.status(200).json({ success: true, task });
  } catch (error) {
    console.error("Update Store Spark Club task status error:", error);
    if (error.name === "ValidationError") return res.status(400).json({ success: false, message: error.message });
    return res.status(500).json({ success: false, message: "Failed to update Store task" });
  }
};

const DAILY_REPORT_COUNT_FIELDS = [
  "registrationsContacted",
  "pendingKycContacted",
  "inactivePaintersContacted",
  "followUpsCompleted",
  "feedbackCollected",
  "tokenIssuesReported",
];

exports.getStoreSparkClubDailyReports = async (req, res) => {
  try {
    const filter = await getScopedStoreFilter(req, res);
    if (!filter) return;
    const reports = await StoreSparkClubDailyReport.find(filter)
      .populate("storeId", "storeCode storeName ownershipType")
      .populate("submittedBy", "name userId")
      .sort({ reportDate: -1, createdAt: -1 })
      .lean();
    return res.status(200).json({ success: true, reports });
  } catch (error) {
    console.error("Get Store Spark Club daily reports error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch daily Spark Club reports" });
  }
};

exports.createStoreSparkClubDailyReport = async (req, res) => {
  const body = req.body || {};
  const { storeId, reportDate, notes = "", nextDayPlan = "" } = body;
  if (!mongoose.isValidObjectId(storeId) || !reportDate || Number.isNaN(Date.parse(reportDate))) {
    return res.status(400).json({ success: false, message: "Select a Store and a valid report date" });
  }
  const countValues = {};
  for (const field of DAILY_REPORT_COUNT_FIELDS) {
    const value = body[field] == null || body[field] === "" ? 0 : Number(body[field]);
    if (!Number.isInteger(value) || value < 0) {
      return res.status(400).json({ success: false, message: `${field} must be a non-negative whole number` });
    }
    countValues[field] = value;
  }
  if (!String(notes).trim() && !String(nextDayPlan).trim() &&
    !Object.values(countValues).some((value) => value > 0)) {
    return res.status(400).json({ success: false, message: "Add activity counts, notes, or a next-day plan before submitting" });
  }
  try {
    const store = await Store.findOne({
      _id: storeId,
      isDraft: { $ne: true },
      ...getStoreAccessFilter(req.storeUser),
    })
      .select("_id")
      .lean();
    if (!store) return res.status(403).json({ success: false, message: "You are not assigned to the selected Store" });
    const normalizedDate = new Date(reportDate);
    normalizedDate.setHours(0, 0, 0, 0);
    const report = await StoreSparkClubDailyReport.create({
      storeId: store._id,
      submittedBy: getActorId(req),
      reportDate: normalizedDate,
      ...countValues,
      notes: String(notes).trim(),
      nextDayPlan: String(nextDayPlan).trim(),
    });
    await report.populate([
      { path: "storeId", select: "storeCode storeName ownershipType" },
      { path: "submittedBy", select: "name userId" },
    ]);
    return res.status(201).json({ success: true, report });
  } catch (error) {
    console.error("Submit Store Spark Club daily report error:", error);
    if (error.name === "ValidationError") return res.status(400).json({ success: false, message: error.message });
    return res.status(500).json({ success: false, message: "Failed to submit daily Spark Club report" });
  }
};

exports.CRM_ROLES = CRM_ROLES;
exports.ADMIN_ROLES = ADMIN_ROLES;
exports.STORE_PAINTER_ROLES = STORE_PAINTER_ROLES;
exports.SPARK_CLUB_ROLES = SPARK_CLUB_ROLES;
