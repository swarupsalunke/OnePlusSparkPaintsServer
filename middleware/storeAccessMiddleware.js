const mongoose = require("mongoose");
const User = require("../models/superadmin/User");
const Store = require("../models/superadmin/Store");
const DailyCashReport = require("../models/superadmin/DailyCashReport");
const FinanceTransaction = require("../models/superadmin/financeTransactionModel");
const FollowUp = require("../models/superadmin/FollowUp");

const ADMIN_ROLES = ["SUPER_ADMIN", "DIRECTOR"];
const STORE_MANAGER_ROLES = ["STORE_MANAGER", "MANAGER"];

const loadStoreAccessUser = async (req, res, next) => {
  try {
    const userId = req.user?.userId;
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(401).json({ success: false, message: "Invalid authenticated user" });
    }

    const user = await User.findById(userId).select("_id role employee permissions status");
    if (!user || user.status !== "ACTIVE") {
      return res.status(401).json({ success: false, message: "User account is unavailable" });
    }

    req.storeUser = user;
    req.user.role = user.role;
    return next();
  } catch (error) {
    console.error("Load store access user error:", error);
    return res.status(500).json({ success: false, message: "Failed to verify store access" });
  }
};

const getStoreAccessFilter = (user) => {
  if (!user || ADMIN_ROLES.includes(user.role)) return {};
  if (user.role === "STORE_OWNER") return { ownerUsers: user._id };
  if (STORE_MANAGER_ROLES.includes(user.role)) {
    const assignments = [{ "managerAssignment.user": user._id }];
    if (user.employee) assignments.push({ "managerAssignment.employee": user.employee });
    return { $or: assignments };
  }
  return { _id: null };
};

const canAccessStore = async (user, storeId) => {
  if (!user || !mongoose.isValidObjectId(storeId)) return false;
  if (ADMIN_ROLES.includes(user.role)) return true;
  return Boolean(await Store.exists({ _id: storeId, ...getStoreAccessFilter(user) }));
};

const requireStoreRead = async (req, res, next) => {
  try {
    if (await canAccessStore(req.storeUser, req.params.id)) return next();
    return res.status(403).json({ success: false, message: "You are not assigned to this store" });
  } catch (error) {
    console.error("Check store read access error:", error);
    return res.status(500).json({ success: false, message: "Failed to verify store access" });
  }
};

const requireStorePermission = (permission) => (req, res, next) => {
  if (ADMIN_ROLES.includes(req.storeUser?.role)) return next();
  if (
    req.storeUser?.role === "STORE_OWNER" &&
    (Array.isArray(permission)
      ? permission.some((item) => req.storeUser.permissions?.includes(item))
      : req.storeUser.permissions?.includes(permission))
  ) {
    return next();
  }
  return res.status(403).json({ success: false, message: "You do not have permission to perform this action" });
};

const requireDailyReportPermission = (permission) => (req, res, next) => {
  if (ADMIN_ROLES.includes(req.storeUser?.role)) return next();
  if (
    STORE_MANAGER_ROLES.includes(req.storeUser?.role) &&
    permission === "daily-report:create"
  ) return next();
  if (
    req.storeUser?.role === "STORE_OWNER" &&
    req.storeUser.permissions?.includes(permission)
  ) return next();
  return res.status(403).json({ success: false, message: "You do not have permission to perform this action" });
};

const requireAssignedReportStore = async (req, res, next) => {
  try {
    const user = req.storeUser;
    const scopedRoles = [...STORE_MANAGER_ROLES, "STORE_OWNER"];
    if (!scopedRoles.includes(user?.role)) {
      req.allowedStoreIds = null;
      return next();
    }

    const stores = await Store.find(getStoreAccessFilter(user)).select("_id").lean();
    req.allowedStoreIds = stores.map((store) => String(store._id));

    if (req.params.id) {
      const report = await DailyCashReport.findById(req.params.id).select("storeId").lean();
      if (!report || !req.allowedStoreIds.includes(String(report.storeId || ""))) {
        return res.status(403).json({ success: false, message: "You are not assigned to this report's store" });
      }
    }

    if (
      Object.prototype.hasOwnProperty.call(req.body || {}, "storeId") &&
      (!req.body.storeId || !req.allowedStoreIds.includes(String(req.body.storeId)))
    ) {
      return res.status(403).json({ success: false, message: "You are not assigned to the selected store" });
    }
    if (req.method === "POST" && req.path === "/" && !req.body?.storeId) {
      return res.status(400).json({ success: false, message: "Store ID is required for daily report entry" });
    }

    return next();
  } catch (error) {
    console.error("Check daily report store access error:", error);
    return res.status(500).json({ success: false, message: "Failed to verify daily report access" });
  }
};

const requireFinancialStoreAccess = async (req, res, next) => {
  try {
    const user = req.storeUser;
    if (ADMIN_ROLES.includes(user?.role) || user?.role === "ACCOUNTANT") {
      req.allowedStoreIds = null;
      return next();
    }

    if (
      STORE_MANAGER_ROLES.includes(user?.role) &&
      !user.permissions?.includes("store:financial:view")
    ) {
      return res.status(403).json({ success: false, message: "Financial data access is not enabled for this account" });
    }
    if (!["STORE_OWNER", ...STORE_MANAGER_ROLES].includes(user?.role)) {
      return res.status(403).json({ success: false, message: "You do not have permission to access finance" });
    }

    const stores = await Store.find(getStoreAccessFilter(user)).select("_id").lean();
    req.allowedStoreIds = stores.map((store) => String(store._id));
    if (!req.allowedStoreIds.length) {
      return res.status(403).json({ success: false, message: "No stores are assigned to this account" });
    }

    if (req.params.id) {
      const transaction = await FinanceTransaction.findById(req.params.id).select("storeId").lean();
      if (!transaction || !req.allowedStoreIds.includes(String(transaction.storeId || ""))) {
        return res.status(403).json({ success: false, message: "You do not have access to this store transaction" });
      }
    }

    if (
      Object.prototype.hasOwnProperty.call(req.body || {}, "storeId") &&
      (!req.body.storeId || !req.allowedStoreIds.includes(String(req.body.storeId)))
    ) {
      return res.status(403).json({ success: false, message: "You are not assigned to the selected store" });
    }
    if (["POST", "PUT"].includes(req.method) && !req.body?.storeId) {
      return res.status(400).json({ success: false, message: "Store ID is required for this finance operation" });
    }

    return next();
  } catch (error) {
    console.error("Check finance store access error:", error);
    return res.status(500).json({ success: false, message: "Failed to verify finance access" });
  }
};

const requireFollowUpStoreAccess = async (req, res, next) => {
  try {
    const user = req.storeUser;
    if (ADMIN_ROLES.includes(user?.role)) {
      req.allowedStoreIds = null;
      return next();
    }
    if (!["STORE_OWNER", ...STORE_MANAGER_ROLES].includes(user?.role)) {
      return res.status(403).json({ success: false, message: "You do not have permission to access recovery follow-ups" });
    }

    const stores = await Store.find(getStoreAccessFilter(user)).select("_id").lean();
    req.allowedStoreIds = stores.map((store) => String(store._id));
    if (req.params.id) {
      const followUp = await FollowUp.findById(req.params.id).select("storeId").lean();
      if (!followUp || !req.allowedStoreIds.includes(String(followUp.storeId || ""))) {
        return res.status(403).json({ success: false, message: "You are not assigned to this follow-up's store" });
      }
    }
    if (
      Object.prototype.hasOwnProperty.call(req.body || {}, "storeId") &&
      (!req.body.storeId || !req.allowedStoreIds.includes(String(req.body.storeId)))
    ) {
      return res.status(403).json({ success: false, message: "You are not assigned to the selected store" });
    }
    if (req.method === "POST" && req.path === "/" && !req.body?.storeId) {
      return res.status(400).json({ success: false, message: "Store ID is required for recovery follow-ups" });
    }
    return next();
  } catch (error) {
    console.error("Check recovery follow-up store access error:", error);
    return res.status(500).json({ success: false, message: "Failed to verify recovery follow-up access" });
  }
};

module.exports = {
  ADMIN_ROLES,
  STORE_MANAGER_ROLES,
  canAccessStore,
  getStoreAccessFilter,
  loadStoreAccessUser,
  requireAssignedReportStore,
  requireDailyReportPermission,
  requireFinancialStoreAccess,
  requireFollowUpStoreAccess,
  requireStorePermission,
  requireStoreRead,
};
