const User = require("../models/superadmin/User");

const getVisitAssignees = async (user) => {
  const name = String(user.name || "").trim();
  const duplicateName = name && await User.countDocuments({ name, role: "SALES_EXECUTIVE" }) > 1;
  const assignees = [String(user._id), user.userId].filter(Boolean);
  if (name && !duplicateName) assignees.push(name);
  return {
    assignees,
    warning: duplicateName
      ? "Some visits may be hidden because multiple executives have the same name. Ask your administrator to assign visits using your user ID."
      : "",
  };
};

module.exports = getVisitAssignees;
