const crypto = require("crypto");
const mongoose = require("mongoose");
const User = require("../../models/superadmin/User");
const PainterProfile = require("../../models/painter/PainterProfile");
const PainterRegistration = require("../../models/salesExecutive/PainterRegistration");
const PainterCRMFollowUp = require("../../models/painter/PainterCRMFollowUp");
const RewardWallet = require("../../models/superadmin/RewardWallet");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");
const TokenRedemption = require("../../models/superadmin/TokenRedemption");

const getDealerId = (req) => req.user?._id || req.user?.id || req.user?.userId;

const getDealerPainterIds = async (dealerId) => {
  const profiles = await PainterProfile.find({
    "registrationSource.type": "DEALER",
    "registrationSource.referenceId": String(dealerId),
  }).select("painterId").lean();
  return profiles.map((profile) => profile.painterId);
};

const getDealerPainterAccess = async (dealerId, painterId) => {
  if (!mongoose.isValidObjectId(painterId)) return false;
  const profile = await PainterProfile.findOne({
    painterId,
    "registrationSource.type": "DEALER",
    "registrationSource.referenceId": String(dealerId),
  }).select("_id").lean();
  return Boolean(profile);
};

const getIndiaMonthStart = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "numeric",
  }).formatToParts(date);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  return new Date(Date.UTC(year, month - 1, 1, -5, -30));
};

const getIndiaDateKey = (date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

const getDealerPainterGeneratedPoints = async (req, res) => {
  try {
    const dealerId = getDealerId(req);
    if (!mongoose.isValidObjectId(dealerId)) {
      return res.status(401).json({ success: false, message: "Dealer authentication required" });
    }

    const mappedPainterIds = await getDealerPainterIds(dealerId);
    const mappedPainters = mappedPainterIds.length
      ? await User.find({ _id: { $in: mappedPainterIds }, role: "PAINTER" })
        .select("name mobile userId")
        .sort({ name: 1 })
        .lean()
      : [];
    const painterIds = mappedPainters.map((painter) => painter._id);
    const monthStart = getIndiaMonthStart();
    const pointRows = painterIds.length
      ? await TokenRedemption.aggregate([
        {
          $match: {
            dealer: new mongoose.Types.ObjectId(String(dealerId)),
            painter: { $in: painterIds },
            status: "COMPLETED",
          },
        },
        {
          $group: {
            _id: "$painter",
            totalTokensScanned: { $sum: 1 },
            totalDealerPointsGenerated: { $sum: { $ifNull: ["$dealerPoints", 0] } },
            totalDealerPointsThisMonth: {
              $sum: {
                $cond: [
                  { $gte: ["$scannedAt", monthStart] },
                  { $ifNull: ["$dealerPoints", 0] },
                  0,
                ],
              },
            },
            lastTokenScanAt: { $max: "$scannedAt" },
          },
        },
      ])
      : [];
    const pointsByPainter = new Map(
      pointRows.map((row) => [String(row._id), row])
    );
    const painters = mappedPainters.map((painter) => {
      const points = pointsByPainter.get(String(painter._id)) || {};
      return {
        _id: painter._id,
        name: painter.name,
        mobile: painter.mobile || "",
        userId: painter.userId || "",
        totalTokensScanned: points.totalTokensScanned || 0,
        totalDealerPointsGenerated: points.totalDealerPointsGenerated || 0,
        lastTokenScanAt: points.lastTokenScanAt || null,
      };
    });

    return res.status(200).json({
      success: true,
      summary: {
        totalPainters: painters.length,
        totalTokensScanned: painters.reduce((total, painter) => total + painter.totalTokensScanned, 0),
        totalDealerPointsGenerated: painters.reduce((total, painter) => total + painter.totalDealerPointsGenerated, 0),
        totalDealerPointsThisMonth: pointRows.reduce(
          (total, row) => total + (row.totalDealerPointsThisMonth || 0),
          0
        ),
      },
      painters,
    });
  } catch (error) {
    console.error("Get Dealer Painter-generated points error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Painter-generated Dealer points" });
  }
};

const getDealerPainterGeneratedPointsDetails = async (req, res) => {
  try {
    const dealerId = getDealerId(req);
    const { painterId } = req.params;
    if (!mongoose.isValidObjectId(dealerId)) {
      return res.status(401).json({ success: false, message: "Dealer authentication required" });
    }
    if (!(await getDealerPainterAccess(dealerId, painterId))) {
      return res.status(403).json({ success: false, message: "This Painter is not registered under your Dealer account" });
    }

    const [painter, redemptions] = await Promise.all([
      User.findOne({ _id: painterId, role: "PAINTER" })
        .select("name mobile userId status")
        .lean(),
      TokenRedemption.find({
        dealer: new mongoose.Types.ObjectId(String(dealerId)),
        painter: new mongoose.Types.ObjectId(String(painterId)),
        status: "COMPLETED",
      })
        .select("tokenId productName bucketSize dealerPoints scannedAt")
        .sort({ scannedAt: -1 })
        .lean(),
    ]);
    if (!painter) {
      return res.status(404).json({ success: false, message: "Painter account not found" });
    }

    const productPoints = new Map();
    const datePoints = new Map();
    for (const redemption of redemptions) {
      const productKey = `${redemption.productName}\u0000${redemption.bucketSize}`;
      const product = productPoints.get(productKey) || {
        productName: redemption.productName,
        bucketSize: redemption.bucketSize,
        totalTokensScanned: 0,
        dealerPointsGenerated: 0,
      };
      product.totalTokensScanned += 1;
      product.dealerPointsGenerated += redemption.dealerPoints || 0;
      productPoints.set(productKey, product);

      const date = getIndiaDateKey(redemption.scannedAt);
      const daily = datePoints.get(date) || {
        date,
        totalTokensScanned: 0,
        dealerPointsEarned: 0,
      };
      daily.totalTokensScanned += 1;
      daily.dealerPointsEarned += redemption.dealerPoints || 0;
      datePoints.set(date, daily);
    }

    return res.status(200).json({
      success: true,
      painter: {
        _id: painter._id,
        name: painter.name,
        mobile: painter.mobile || "",
        userId: painter.userId || "",
        status: painter.status,
      },
      summary: {
        totalTokensScanned: redemptions.length,
        totalDealerPointsEarned: redemptions.reduce(
          (total, redemption) => total + (redemption.dealerPoints || 0),
          0
        ),
      },
      productBreakdown: [...productPoints.values()].sort((left, right) =>
        left.productName.localeCompare(right.productName) ||
        left.bucketSize.localeCompare(right.bucketSize)
      ),
      scanHistory: redemptions,
      dateWisePoints: [...datePoints.values()].sort((left, right) =>
        right.date.localeCompare(left.date)
      ),
    });
  } catch (error) {
    console.error("Get Dealer Painter-generated points details error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Painter point history" });
  }
};

const getDealerPainterRegistrations = async (req, res) => {
  try {
    const dealerId = getDealerId(req);
    if (!mongoose.isValidObjectId(dealerId)) {
      return res.status(401).json({ success: false, message: "Dealer authentication required" });
    }

    const registrations = await PainterRegistration.find({
      "registrationSource.type": "DEALER",
      "registrationSource.referenceId": String(dealerId),
    })
      .select("registrationId name mobile email city serviceableArea status adminRemarks painterUser createdAt updatedAt")
      .populate("painterUser", "name userId status kycStatus")
      .sort({ createdAt: -1 })
      .lean();
    return res.status(200).json({ success: true, registrations });
  } catch (error) {
    console.error("Get Dealer Spark Club registrations error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Dealer Painter registrations" });
  }
};

const createDealerPainterRegistration = async (req, res) => {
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
  } = req.body || {};
  const requiredValues = [
    name, mobile, address, city, serviceableArea, experience, specialization,
    bankAccountNumber, ifscCode,
  ];
  if (requiredValues.some((value) => value == null || !String(value).trim())) {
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

  const files = req.files || {};
  const getFileUrl = (file) => file?.path || "";
  const aadhaar = getFileUrl(files.aadhaar?.[0]);
  const profilePhoto = getFileUrl(files.profilePhoto?.[0]);
  const panCard = getFileUrl(files.panCard?.[0]);
  const passbook = getFileUrl(files.passbook?.[0]);
  if (!aadhaar || !profilePhoto) {
    return res.status(400).json({ success: false, message: "Aadhaar and Profile Photo are required" });
  }
  if (!passbook) {
    return res.status(400).json({ success: false, message: "Please upload a Bank Passbook" });
  }

  try {
    const dealerId = getDealerId(req);
    if (!mongoose.isValidObjectId(dealerId)) {
      return res.status(401).json({ success: false, message: "Dealer authentication required" });
    }
    const dealer = await User.findOne({ _id: dealerId, role: "DEALER" }).select("_id name");
    if (!dealer) return res.status(403).json({ success: false, message: "Dealer account not found" });

    const existingUser = await User.findOne({
      $or: [
        { mobile: normalizedMobile },
        ...(normalizedEmail ? [{ email: normalizedEmail }] : []),
      ],
    }).select("_id");
    if (existingUser) {
      return res.status(409).json({ success: false, message: "This mobile number or email is already registered" });
    }
    const existingRegistration = await PainterRegistration.findOne({
      $or: [
        { mobile: normalizedMobile },
        ...(normalizedEmail ? [{ email: normalizedEmail }] : []),
      ],
      status: { $ne: "REJECTED" },
    }).select("_id");
    if (existingRegistration) {
      return res.status(409).json({ success: false, message: "A Painter registration already exists for this mobile number or email" });
    }

    const registration = await PainterRegistration.create({
      registrationId: `PR-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
      registrationSource: {
        type: "DEALER",
        referenceId: String(dealer._id),
        name: dealer.name,
        registeredBy: dealer._id,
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
      status: "PENDING",
    });

    return res.status(201).json({
      success: true,
      message: "Painter registration submitted for KYC review",
      registration,
    });
  } catch (error) {
    console.error("Create Dealer Painter registration error:", error);
    if (error.code === 11000) return res.status(409).json({ success: false, message: "Duplicate Painter registration" });
    if (error.name === "ValidationError") return res.status(400).json({ success: false, message: error.message });
    return res.status(500).json({ success: false, message: "Failed to submit Painter registration" });
  }
};

const getDealerPainterRewards = async (req, res) => {
  try {
    const dealerId = getDealerId(req);
    const { painterId } = req.params;
    if (!(await getDealerPainterAccess(dealerId, painterId))) {
      return res.status(403).json({ success: false, message: "This Painter is not registered under your Dealer account" });
    }

    const [wallet, transactions] = await Promise.all([
      RewardWallet.findOne({ user: painterId, userType: "PAINTER" }).lean(),
      RewardTransaction.find({ user: painterId, userType: "PAINTER" })
        .sort({ createdAt: -1 })
        .lean(),
    ]);
    return res.status(200).json({
      success: true,
      ledgerType: "PAINTER_SPARK_CLUB",
      wallet: wallet || { currentPoints: 0, currentCashBalance: 0, lifetimeEarnings: 0 },
      transactions,
    });
  } catch (error) {
    console.error("Get Dealer Painter Spark Club ledger error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Painter Spark Club ledger" });
  }
};

const getDealerSparkClubDailyReports = async (req, res) => {
  try {
    const dealerId = getDealerId(req);
    if (!mongoose.isValidObjectId(dealerId)) {
      return res.status(401).json({ success: false, message: "Dealer authentication required" });
    }
    const [painterIds, registrations] = await Promise.all([
      getDealerPainterIds(dealerId),
      PainterRegistration.find({
        "registrationSource.type": "DEALER",
        "registrationSource.referenceId": String(dealerId),
      }).select("createdAt").lean(),
    ]);
    const followUps = painterIds.length
      ? await PainterCRMFollowUp.find({
          painter: { $in: painterIds },
          sourceType: "DEALER",
        }).select("createdAt status").lean()
      : [];
    const reportsByDate = new Map();
    const getReport = (date) => {
      const key = new Date(date).toISOString().slice(0, 10);
      if (!reportsByDate.has(key)) {
        reportsByDate.set(key, {
          reportDate: key,
          registrations: 0,
          followUps: 0,
          completedFollowUps: 0,
        });
      }
      return reportsByDate.get(key);
    };
    registrations.forEach((registration) => {
      getReport(registration.createdAt).registrations += 1;
    });
    followUps.forEach((followUp) => {
      const report = getReport(followUp.createdAt);
      report.followUps += 1;
      if (followUp.status === "COMPLETED") report.completedFollowUps += 1;
    });

    return res.status(200).json({
      success: true,
      reports: [...reportsByDate.values()].sort((a, b) => b.reportDate.localeCompare(a.reportDate)),
    });
  } catch (error) {
    console.error("Get Dealer Spark Club daily reports error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch Dealer Spark Club activity reports" });
  }
};

module.exports = {
  getDealerPainterRegistrations,
  createDealerPainterRegistration,
  getDealerPainterRewards,
  getDealerSparkClubDailyReports,
  getDealerPainterGeneratedPoints,
  getDealerPainterGeneratedPointsDetails,
};
