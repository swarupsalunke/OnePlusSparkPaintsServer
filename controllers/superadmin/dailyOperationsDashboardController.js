const mongoose = require("mongoose");
const DailyCashReport = require("../../models/superadmin/DailyCashReport");
const Store = require("../../models/superadmin/Store");
const { getManualReportMetrics, sumKnown } = require("../../utils/dailyOperationsDashboard");

const dayStart = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (
    date.getUTCFullYear() !== Number(match[1]) ||
    date.getUTCMonth() !== Number(match[2]) - 1 ||
    date.getUTCDate() !== Number(match[3])
  ) return null;
  date.setUTCHours(0, 0, 0, 0);
  return date;
};

const dayEnd = (date) => {
  const end = new Date(date);
  end.setUTCHours(23, 59, 59, 999);
  return end;
};

const dateKey = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value))
  ? String(value)
  : new Date(value).toISOString().slice(0, 10);

const buildComparisonPeriods = (anchor) => {
  const currentDay = new Date(anchor);
  currentDay.setUTCHours(0, 0, 0, 0);
  const previousDay = new Date(currentDay);
  previousDay.setUTCDate(previousDay.getUTCDate() - 1);

  const currentWeekStart = new Date(currentDay);
  currentWeekStart.setUTCDate(currentWeekStart.getUTCDate() - ((currentWeekStart.getUTCDay() + 6) % 7));
  const currentWeekEnd = dayEnd(currentDay);
  const previousWeekStart = new Date(currentWeekStart);
  previousWeekStart.setUTCDate(previousWeekStart.getUTCDate() - 7);
  const previousWeekAnchor = new Date(currentDay);
  previousWeekAnchor.setUTCDate(previousWeekAnchor.getUTCDate() - 7);
  const previousWeekEnd = dayEnd(previousWeekAnchor);

  const currentMonthStart = new Date(Date.UTC(currentDay.getUTCFullYear(), currentDay.getUTCMonth(), 1));
  const previousMonthStart = new Date(Date.UTC(currentDay.getUTCFullYear(), currentDay.getUTCMonth() - 1, 1));
  const previousMonthDays = new Date(Date.UTC(currentDay.getUTCFullYear(), currentDay.getUTCMonth(), 0)).getUTCDate();
  const previousMonthAnchor = new Date(
    Date.UTC(
      currentDay.getUTCFullYear(),
      currentDay.getUTCMonth() - 1,
      Math.min(currentDay.getUTCDate(), previousMonthDays)
    )
  );
  const currentMonthEnd = dayEnd(currentDay);
  const previousMonthEnd = dayEnd(previousMonthAnchor);

  return {
    daily: {
      current: { start: currentDay, end: dayEnd(currentDay), label: dateKey(currentDay) },
      previous: { start: previousDay, end: dayEnd(previousDay), label: dateKey(previousDay) },
    },
    weekly: {
      current: { start: currentWeekStart, end: currentWeekEnd, label: `${dateKey(currentWeekStart)} - ${dateKey(currentWeekEnd)}` },
      previous: { start: previousWeekStart, end: previousWeekEnd, label: `${dateKey(previousWeekStart)} - ${dateKey(previousWeekEnd)}` },
    },
    monthly: {
      current: {
        start: currentMonthStart,
        end: currentMonthEnd,
        label: currentDay.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }),
      },
      previous: {
        start: previousMonthStart,
        end: previousMonthEnd,
        label: previousMonthStart.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }),
      },
    },
  };
};

const matchesPeriod = (row, period) => {
  const value = /^\d{4}-\d{2}-\d{2}$/.test(String(row.reportDate))
    ? String(row.reportDate)
    : dateKey(row.reportDate);
  return value >= dateKey(period.start) && value <= dateKey(period.end);
};

const serializeReport = (report, store) => {
  const metrics = getManualReportMetrics(report);
  return {
    reportId: String(report._id),
    storeId: String(store._id),
    locationName: store.storeName,
    storeType: store.storeType || "",
    branch: report.branch || store.storeName,
    reportDate: dateKey(report.reportDate),
    reportTime: report.reportTime || "",
    shift: report.shift || "",
    managerName: report.storeManagerName || "",
    status: report.status,
    ...metrics,
    attendancePresent: metrics.attendance?.present ?? null,
    attendanceHalfDay: metrics.attendance?.halfDay ?? null,
    attendanceLeave: metrics.attendance?.leave ?? null,
  };
};

const aggregateSummary = (reportRows) => ({
  submittedReportCount: reportRows.length,
  pendingReviewCount: reportRows.filter((row) => row.status === "SUBMITTED").length,
  totalSales: sumKnown(reportRows, "totalSales"),
  cashSales: sumKnown(reportRows, "cashSales"),
  onlineSales: sumKnown(reportRows, "onlineSales"),
  creditSales: sumKnown(reportRows, "creditSales"),
  cashCollections: sumKnown(reportRows, "cashCollections"),
  onlineCollections: sumKnown(reportRows, "onlineCollections"),
  totalCollections: sumKnown(reportRows, "totalCollections"),
  creditRecovery: sumKnown(reportRows, "creditRecovery"),
  expenses: sumKnown(reportRows, "expenses"),
  expectedClosingCash: sumKnown(reportRows, "expectedClosingCash"),
  actualClosingCash: sumKnown(reportRows, "actualClosingCash"),
  cashDifference: sumKnown(reportRows, "cashDifference"),
  stockInwardValue: sumKnown(reportRows, "stockInwardValue"),
  stockOutwardValue: sumKnown(reportRows, "stockOutwardValue"),
  stockInwardQuantity: sumKnown(reportRows, "stockInwardQuantity"),
  stockOutwardQuantity: sumKnown(reportRows, "stockOutwardQuantity"),
  closingStockValue: sumKnown(reportRows, "closingStockValue"),
  attendancePresent: sumKnown(reportRows, "attendancePresent"),
  attendanceHalfDay: sumKnown(reportRows, "attendanceHalfDay"),
  attendanceLeave: sumKnown(reportRows, "attendanceLeave"),
});

const aggregateSalesByLocation = (reportRows) => {
  const locations = new Map();
  reportRows.forEach((row) => {
    if (!Number.isFinite(row.totalSales)) return;
    const current = locations.get(row.storeId) || {
      storeId: row.storeId,
      locationName: row.locationName,
      storeType: row.storeType,
      sales: 0,
    };
    current.sales += row.totalSales;
    locations.set(row.storeId, current);
  });
  return Array.from(locations.values()).sort((left, right) => right.sales - left.sales);
};

const latestClosingStockByLocation = (reportRows) => {
  const latest = new Map();
  reportRows.forEach((row) => {
    if (!Number.isFinite(row.closingStockValue)) return;
    const current = latest.get(row.storeId);
    if (!current || `${row.reportDate} ${row.reportTime}` > `${current.reportDate} ${current.reportTime}`) {
      latest.set(row.storeId, {
        storeId: row.storeId,
        locationName: row.locationName,
        storeType: row.storeType,
        reportDate: row.reportDate,
        value: row.closingStockValue,
      });
    }
  });
  return Array.from(latest.values()).sort((left, right) => right.value - left.value);
};

const getCentralizedOperationsDashboard = async (req, res) => {
  try {
    const { date, startDate, endDate, branch, storeId } = req.query;
    if (storeId && !mongoose.isValidObjectId(storeId)) {
      return res.status(400).json({ success: false, message: "Invalid Store / Location filter" });
    }

    const hasDateRange = Boolean(startDate || endDate);
    const parsedStart = startDate ? dayStart(startDate) : null;
    const parsedEnd = endDate ? dayStart(endDate) : null;
    const parsedDate = date ? dayStart(date) : null;
    if (
      (startDate && !parsedStart) ||
      (endDate && !parsedEnd) ||
      (!hasDateRange && date && !parsedDate)
    ) {
      return res.status(400).json({ success: false, message: "Enter a valid dashboard date or date range" });
    }
    const defaultToday = dayStart(dateKey(new Date()));
    const selectedStart = hasDateRange
      ? parsedStart || parsedEnd
      : parsedDate || defaultToday;
    const selectedEnd = hasDateRange
      ? parsedEnd || parsedStart
      : selectedStart;
    if (!selectedStart || !selectedEnd) {
      return res.status(400).json({ success: false, message: "Enter a valid dashboard date or date range" });
    }
    if (selectedStart > selectedEnd) {
      return res.status(400).json({ success: false, message: "Start date must be on or before end date" });
    }
    const selectedWindow = { start: selectedStart, end: dayEnd(selectedEnd) };
    const selectedRange = { $gte: selectedWindow.start, $lte: selectedWindow.end };
    const anchor = selectedEnd;
    const periods = buildComparisonPeriods(anchor);
    const allLocations = await Store.find({})
      .select("_id storeName storeType status")
      .sort({ storeName: 1 })
      .lean();
    const matchingLocations = allLocations.filter((store) =>
      (!branch || store.storeName === branch) &&
      (!storeId || String(store._id) === String(storeId))
    );
    const storeById = new Map(allLocations.map((store) => [String(store._id), store]));
    const nameCounts = new Map();
    allLocations.forEach((store) => {
      const key = String(store.storeName || "").trim().toLowerCase();
      nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
    });
    const uniqueLocationNames = matchingLocations
      .map((store) => store.storeName)
      .filter((name) => name && nameCounts.get(String(name).trim().toLowerCase()) === 1);
    const storeByUniqueName = new Map(
      matchingLocations
        .filter((store) => nameCounts.get(String(store.storeName || "").trim().toLowerCase()) === 1)
        .map((store) => [String(store.storeName).trim().toLowerCase(), store])
    );

    const reportRows = [];
    const comparisonRows = [];
    const draftRows = [];
    if (matchingLocations.length) {
      const comparisonStart = new Date(Math.min(
        selectedStart.getTime(),
        periods.daily.previous.start.getTime(),
        periods.weekly.previous.start.getTime(),
        periods.monthly.previous.start.getTime()
      ));
      const comparisonEnd = new Date(Math.max(
        dayEnd(selectedEnd).getTime(),
        periods.daily.current.end.getTime(),
        periods.weekly.current.end.getTime(),
        periods.monthly.current.end.getTime()
      ));
      const storeIds = matchingLocations.map((store) => store._id);
      const legacyStoreFilter = uniqueLocationNames.length
        ? [{ storeId: null, storeName: { $in: uniqueLocationNames } }]
        : [];
      const linkedStoreFilter = [{ storeId: { $in: storeIds } }, ...legacyStoreFilter];
      const projection = [
        "reportDate", "reportTime", "shift", "branch", "storeName", "storeId",
        "storeManagerName", "status", "sectionData", "openingCashBalance",
        "actualClosingCash", "cashTransfersIn", "cashTransfersOut", "officeTransfer", "receipts",
        "creditBills", "expenses", "advanceSalary", "purchaseBills", "salesReturns",
        "tallyClosingStockAmount",
      ].join(" ");
      const [submittedReports, separateReports] = await Promise.all([
        DailyCashReport.find({
          status: { $in: ["SUBMITTED", "APPROVED"] },
          reportDate: { $gte: comparisonStart, $lte: comparisonEnd },
          $or: linkedStoreFilter,
        }).select(projection).lean(),
        DailyCashReport.find({
          status: { $in: ["DRAFT", "REJECTED"] },
          reportDate: selectedRange,
          $or: linkedStoreFilter,
        }).select("reportDate reportTime shift branch storeName storeId storeManagerName status").lean(),
      ]);

      submittedReports.forEach((report) => {
        const store = report.storeId
          ? storeById.get(String(report.storeId))
          : storeByUniqueName.get(String(report.storeName || "").trim().toLowerCase());
        if (!store) return;
        const serialized = serializeReport(report, store);
        comparisonRows.push(serialized);
        if (matchesPeriod(report, selectedWindow)) reportRows.push(serialized);
      });
      separateReports.forEach((report) => {
        const store = report.storeId
          ? storeById.get(String(report.storeId))
          : storeByUniqueName.get(String(report.storeName || "").trim().toLowerCase());
        if (!store) return;
        draftRows.push({
          reportId: String(report._id),
          storeId: String(store._id),
          locationName: store.storeName,
          reportDate: dateKey(report.reportDate),
          reportTime: report.reportTime || "",
          shift: report.shift || "",
          managerName: report.storeManagerName || "",
          status: report.status,
        });
      });
    }

    reportRows.sort((left, right) =>
      left.locationName.localeCompare(right.locationName) ||
      right.reportDate.localeCompare(left.reportDate) ||
      right.reportTime.localeCompare(left.reportTime)
    );
    draftRows.sort((left, right) =>
      right.reportDate.localeCompare(left.reportDate) ||
      left.locationName.localeCompare(right.locationName)
    );
    const visibleReportStoreIds = new Set(reportRows.map((row) => row.storeId));
    const tableRows = [
      ...reportRows,
      ...matchingLocations
        .filter((store) => !visibleReportStoreIds.has(String(store._id)))
        .map((store) => ({
          reportId: null,
          storeId: String(store._id),
          locationName: store.storeName,
          storeType: store.storeType || "",
          branch: store.storeName,
          reportDate: null,
          reportTime: "",
          shift: "",
          managerName: "",
          status: null,
          totalSales: null,
          cashSales: null,
          onlineSales: null,
          creditSales: null,
          totalCollections: null,
          expenses: null,
          expectedClosingCash: null,
          actualClosingCash: null,
          closingStockValue: null,
        })),
    ];
    tableRows.sort((left, right) =>
      left.locationName.localeCompare(right.locationName) ||
      (right.reportDate || "").localeCompare(left.reportDate || "") ||
      right.reportTime.localeCompare(left.reportTime)
    );

    const comparisonFor = (period) => ({
      current: {
        label: period.current.label,
        totalSales: sumKnown(comparisonRows.filter((row) => matchesPeriod(row, period.current)), "totalSales"),
      },
      previous: {
        label: period.previous.label,
        totalSales: sumKnown(comparisonRows.filter((row) => matchesPeriod(row, period.previous)), "totalSales"),
      },
    });
    const summary = aggregateSummary(reportRows);
    return res.json({
      success: true,
      filters: {
        date: dateKey(selectedStart),
        startDate: dateKey(selectedStart),
        endDate: dateKey(selectedEnd),
        branch: branch || "",
        storeId: storeId || "",
      },
      branches: [...new Set(allLocations.map((store) => store.storeName).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
      locations: allLocations.map((store) => ({
        storeId: String(store._id),
        name: store.storeName,
        storeType: store.storeType || "",
        branch: store.storeName,
        status: store.status,
      })),
      summary,
      rows: tableRows,
      submittedReports: reportRows,
      drafts: draftRows,
      comparisons: {
        daily: comparisonFor(periods.daily),
        weekly: comparisonFor(periods.weekly),
        monthly: comparisonFor(periods.monthly),
      },
      locationSales: aggregateSalesByLocation(reportRows),
      locationClosingStock: latestClosingStockByLocation(reportRows),
    });
  } catch (error) {
    console.error("Centralized operations dashboard error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load centralized daily operations dashboard",
    });
  }
};

module.exports = {
  getCentralizedOperationsDashboard,
  buildComparisonPeriods,
  aggregateSummary,
};
