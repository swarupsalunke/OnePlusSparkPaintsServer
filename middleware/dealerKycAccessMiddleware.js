const mongoose = require("mongoose");
const User = require("../models/superadmin/User");

const requireDealerKyc = async (req, res, next) => {
  try {
    const dealerId = req.user?.userId;
    if (!mongoose.isValidObjectId(dealerId)) {
      return res.status(401).json({ success: false, message: "Invalid Dealer authentication" });
    }

    const dealer = await User.findById(dealerId).select("_id role status kycStatus").lean();
    if (!dealer || dealer.role !== "DEALER" || ["BLOCKED", "SUSPENDED"].includes(dealer.status)) {
      return res.status(403).json({ success: false, message: "Dealer account is not allowed to access the portal" });
    }

    const isProfileRoute = req.path === "/profile" || req.path.startsWith("/profile/");
    if (dealer.status === "PENDING" && !isProfileRoute) {
      return res.status(403).json({ success: false, message: "Dealer account is not allowed to access the portal" });
    }

    if (isProfileRoute) {
      return next();
    }

    if (dealer.kycStatus !== "APPROVED") {
      return res.status(403).json({
        success: false,
        code: "DEALER_KYC_REQUIRED",
        message: "Complete Dealer KYC and wait for Company approval to access the portal",
        kycStatus: dealer.kycStatus || "NOT_SUBMITTED",
      });
    }

    return next();
  } catch (error) {
    console.error("Verify Dealer KYC access error:", error);
    return res.status(500).json({ success: false, message: "Failed to verify Dealer KYC access" });
  }
};

const requireApprovedDealer = (req, res, next) => {
  if (req.user?.role !== "DEALER") return next();
  return requireDealerKyc(req, res, next);
};

requireDealerKyc.requireApprovedDealer = requireApprovedDealer;

module.exports = requireDealerKyc;
