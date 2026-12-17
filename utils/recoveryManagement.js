const DEFAULT_CREDIT_PERIOD_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const normalizeInvoiceReference = (value) => String(value || "").trim().toLowerCase();
const calendarDay = (date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;

const isFollowUpDue = (nextFollowUpDate, now = new Date()) => {
  if (!nextFollowUpDate) return false;
  const parsedDate = new Date(nextFollowUpDate);
  if (Number.isNaN(parsedDate.getTime())) return false;
  const endOfToday = new Date(now);
  endOfToday.setHours(0, 0, 0, 0);
  endOfToday.setDate(endOfToday.getDate() + 1);
  return parsedDate < endOfToday;
};

const getInvoiceReferences = (invoice) => new Set(
  [invoice?.invoice, invoice?.transactionId]
    .map(normalizeInvoiceReference)
    .filter(Boolean)
);

const calculateInvoiceRecovery = (invoice, payments = [], now = new Date()) => {
  const invoiceReferences = getInvoiceReferences(invoice);
  const receivedAmount = payments
    .filter((payment) =>
      payment.type === "PAYMENT_RECEIVED" &&
      payment.status === "RECEIVED" &&
      invoiceReferences.has(normalizeInvoiceReference(payment.invoice))
    )
    .reduce((total, payment) => total + Math.max(0, Number(payment.amount) || 0), 0);

  const parsedCreditDays = invoice?.creditPeriodDays == null || invoice.creditPeriodDays === ""
    ? Number.NaN
    : Number(invoice.creditPeriodDays);
  const creditPeriodDays = Number.isInteger(parsedCreditDays) && parsedCreditDays >= 0
    ? parsedCreditDays
    : DEFAULT_CREDIT_PERIOD_DAYS;
  const invoiceDate = new Date(invoice.date);
  const dueDate = new Date(invoiceDate);
  dueDate.setDate(dueDate.getDate() + creditPeriodDays);

  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const dueDay = new Date(dueDate);
  dueDay.setHours(0, 0, 0, 0);
  const overdueDays = Math.max(0, calendarDay(today) - calendarDay(dueDay));
  const invoiceAmount = Math.max(0, Number(invoice.amount) || 0);
  const isMarkedPaid = ["PAID", "RECEIVED"].includes(String(invoice.status || "").toUpperCase());
  const finalReceivedAmount = isMarkedPaid ? Math.max(invoiceAmount, receivedAmount) : receivedAmount;
  const outstandingAmount = isMarkedPaid ? 0 : Math.max(0, invoiceAmount - receivedAmount);

  return {
    invoiceAmount,
    receivedAmount: finalReceivedAmount,
    outstandingAmount,
    creditPeriodDays,
    dueDate,
    overdueDays,
  };
};

const buildAgingSummary = (rows) => {
  const buckets = {
    days0To30: 0,
    days31To60: 0,
    days61To90: 0,
    above90Days: 0,
  };
  let totalOutstanding = 0;

  rows.forEach((row) => {
    const outstanding = Math.max(0, Number(row.outstandingAmount) || 0);
    if (!outstanding) return;
    totalOutstanding += outstanding;
    if (row.overdueDays <= 30) buckets.days0To30 += outstanding;
    else if (row.overdueDays <= 60) buckets.days31To60 += outstanding;
    else if (row.overdueDays <= 90) buckets.days61To90 += outstanding;
    else buckets.above90Days += outstanding;
  });

  return { totalOutstanding, buckets };
};

module.exports = {
  DEFAULT_CREDIT_PERIOD_DAYS,
  buildAgingSummary,
  calculateInvoiceRecovery,
  getInvoiceReferences,
  isFollowUpDue,
  normalizeInvoiceReference,
};
