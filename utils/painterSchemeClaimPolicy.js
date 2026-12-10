const isPainterSchemeClaimConfigurationValid = (scheme) =>
  Number.isInteger(scheme.scanTarget) &&
  scheme.scanTarget > 0 &&
  ["ACTIVE_PAINTER", "KYC_APPROVED"].includes(
    scheme.eligibilityRequirement
  ) &&
  (!["REWARD", "CASHBACK"].includes(scheme.schemeType) ||
    (Number.isFinite(scheme.rewardAmount) && scheme.rewardAmount > 0));

const getSchemeScanWindow = (scheme) => {
  const start = new Date(scheme.startDate);
  start.setUTCHours(0, 0, 0, 0);

  const end = new Date(scheme.endDate);
  end.setUTCHours(23, 59, 59, 999);

  return { $gte: start, $lte: end };
};

const getAvailableScanCodes = (scans, reservedCodes = []) => {
  const reserved = new Set(reservedCodes);
  const seen = new Set();
  const available = [];

  for (const scan of scans) {
    const code = scan.scanCode?.trim();
    if (!code || seen.has(code) || reserved.has(code)) continue;
    seen.add(code);
    available.push(code);
  }

  return available;
};

module.exports = {
  isPainterSchemeClaimConfigurationValid,
  getSchemeScanWindow,
  getAvailableScanCodes,
};
