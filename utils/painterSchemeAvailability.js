const getSchemeAvailabilityFilter = (audience, now = new Date()) => {
  const startOfToday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000 - 1);

  return {
    applicableTo: { $in: [audience, "BOTH"] },
    status: { $ne: "DRAFT" },
    startDate: { $lte: endOfToday },
    endDate: { $gte: startOfToday },
  };
};

const getPainterSchemeAvailabilityFilter = (now = new Date()) =>
  getSchemeAvailabilityFilter("PAINTERS", now);

module.exports = {
  getSchemeAvailabilityFilter,
  getPainterSchemeAvailabilityFilter,
};
