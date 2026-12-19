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
const StoreSparkClubTask = require("../../models/painter/StoreSparkClubTask");
const StoreSparkClubDailyReport = require("../../models/painter/StoreSparkClubDailyReport");
const {
  getActivePainterTiers,
  getPainterTierState,
} = require("../../utils/painterLoyaltyTiers");
const { getStoreAccessFilter } = require("../../middleware/storeAccessMiddleware");

const ADMIN_ROLES = ["SUPER_ADMIN", "DIRECTOR"];
const STORE_ROLES = ["STORE_OWNER", "STORE_MANAGER", "MANAGER"];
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
    }
    return [...new Set(painterIds)];
  }

  if (["STORE_OWNER", "STORE_MANAGER", "MANAGER"].includes(role)) {
    const stores = await getAccessibleStores(req);
    const storeIds = stores.map((store) => String(store._id));
    const profiles = await PainterProfile.find({
      "registrationSource.type": "STORE",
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
        { $group: { _id: "$user", references: { $addToSet: "$reference" } } },
      ]),
      RewardTransaction.aggregate([
        {
          $match: {
            user: { $in: painterIds },
            userType: "PAINTER",
            rewardType: "CASH",
            transactionType: "ADD",
            status: { $in: ["COMPLETED", "RELEASED", "APPROVED"] },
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
      const rawKycStatus = String(user.kycStatus || profile?.kycStatus || "").toUpperCase();
      const kycStatus = rawKycStatus === "VERIFIED" || rawKycStatus === "APPROVED"
        ? "VERIFIED"
        : rawKycStatus === "REJECTED"
          ? "REJECTED"
          : "PENDING";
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
          validScans:
            Number(scansByPainter.get(id)?.count || 0) +
            Number(barcodeByPainter.get(id)?.count || 0) +
            Number(qr?.count || 0),
          points,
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
  const { note, followUpDate, nextFollowUpDate } = req.body || {};
  if (!String(note || "").trim() || !followUpDate || Number.isNaN(Date.parse(followUpDate))) {
    return res.status(400).json({ success: false, message: "A note and valid follow-up date are required" });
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
    const followUp = await PainterCRMFollowUp.create({
      painter: painterId,
      actor: getActorId(req),
      actorRole,
      sourceType: role === "DIRECTOR" || role === "SUPER_ADMIN"
        ? "COMPANY_ADMIN"
        : role === "STORE_OWNER" || role === "STORE_MANAGER" || role === "MANAGER"
          ? "STORE"
          : role,
      note: String(note).trim(),
      followUpDate: new Date(followUpDate),
      nextFollowUpDate: nextFollowUpDate ? new Date(nextFollowUpDate) : null,
      status: nextFollowUpDate ? "PENDING" : "COMPLETED",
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
    const tasks = await StoreSparkClubTask.find(filter)
      .populate("storeId", "storeCode storeName ownershipType")
      .populate("assignedBy", "name userId")
      .populate("completedBy", "name userId")
      .sort({ status: 1, dueDate: 1, createdAt: -1 })
      .lean();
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
