const ACCESS_GROUP_BY_ROLE = Object.freeze({
  DEALER: "DEALERS",
  PAINTER: "PAINTERS",
  SALES_EXECUTIVE: "SALES_TEAM",
});

const canRoleDownloadDocument = (role, accessTo) => {
  if (!Array.isArray(accessTo) || accessTo.length === 0) {
    return false;
  }

  if (role === "SUPER_ADMIN") {
    return true;
  }

  const accessGroup = ACCESS_GROUP_BY_ROLE[role];
  return Boolean(accessGroup && accessTo.includes(accessGroup));
};

module.exports = { canRoleDownloadDocument };
