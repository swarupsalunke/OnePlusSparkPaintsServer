const mongoose = require("mongoose");

const incentivePolicySchema = new mongoose.Schema(
  {
    cashSales: { type: Number, min: 0, default: 1 },
    creditWithin60Days: { type: Number, min: 0, default: 1 },
    credit61To90Days: { type: Number, min: 0, default: 0.5 },
    pendingBeyond90DaysPenalty: { type: Number, min: 0, default: 1 },
    excludedProductsSales: { type: Number, min: 0, default: 0 },
    calculationBasis: {
      type: String,
      enum: ["NET_SALES_EX_GST", "PAYMENT_REALIZATION", "TARGET_BASED"],
      default: "NET_SALES_EX_GST",
    },
    deductPainterCommission: { type: Boolean, default: true },
    applySalesExclusions: { type: Boolean, default: true },
    deductReturnsAndCancellations: { type: Boolean, default: true },
    eligibilityTargetPercentage: { type: Number, min: 0, default: 100 },
    paymentPeriodDays: { type: Number, min: 0, default: 30 },
  },
  { _id: false }
);

const managerAssignmentSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    userId: { type: String, default: "" },
    role: { type: String, default: "" },
    department: { type: String, default: "" },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
    employeeId: { type: String, default: "" },
    name: { type: String, default: "" },
    contactNumber: { type: String, default: "" },
    email: { type: String, default: "" },
    designation: { type: String, default: "" },
    assistantManagerUser: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    assistantManagerEmployee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
    alternateManagerUser: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    alternateManagerEmployee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
    reportingAuthority: { type: String, trim: true, default: "" },
    assignedStores: [{ type: mongoose.Schema.Types.ObjectId, ref: "Store" }],
    joiningDate: { type: Date, default: null },
    rolePermissions: { type: [String], default: [] },
    effectiveDate: { type: Date, default: null },
    fixedMonthlySalary: { type: Number, min: 0, default: 0 },
    monthlySalesTarget: { type: Number, min: 0, default: 0 },
    monthlyCollectionTarget: { type: Number, min: 0, default: 0 },
    expenseApprovalLimit: { type: Number, min: 0, default: 0 },
    discountApprovalLimit: { type: Number, min: 0, default: 0 },
    employmentStatus: { type: String, default: "ACTIVE" },
    incentivePolicy: { type: incentivePolicySchema, default: () => ({}) },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const managerHistorySchema = new mongoose.Schema(
  {
    assignment: { type: managerAssignmentSchema, required: true },
    effectiveFrom: { type: Date, required: true },
    effectiveTo: { type: Date, default: null },
  },
  { timestamps: true }
);

const employeeAssignmentSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    employeeId: { type: String, default: "" },
    name: { type: String, default: "" },
    contactNumber: { type: String, default: "" },
    designation: { type: String, default: "" },
    monthlySalary: { type: Number, min: 0, default: 0 },
    incentivePercent: { type: Number, min: 0, default: 0 },
    joiningDate: { type: Date, default: null },
    assignmentDate: { type: Date, default: Date.now },
    employmentStatus: { type: String, default: "ACTIVE" },
    incentivePolicy: { type: incentivePolicySchema, default: () => ({}) },
  },
  { _id: true }
);

const employeeAssignmentHistorySchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
    employeeId: { type: String, default: "" },
    name: { type: String, default: "" },
    designation: { type: String, default: "" },
    action: {
      type: String,
      enum: ["ASSIGNED", "UPDATED", "TRANSFERRED", "REMOVED"],
      required: true,
    },
    effectiveFrom: { type: Date, default: Date.now },
    effectiveTo: { type: Date, default: null },
    targetStore: { type: String, default: "" },
    monthlySalary: { type: Number, min: 0, default: 0 },
    incentivePercent: { type: Number, min: 0, default: 0 },
    joiningDate: { type: Date, default: null },
    employmentStatus: { type: String, default: "ACTIVE" },
  },
  { timestamps: true }
);

const cashierAssignmentSchema = new mongoose.Schema(
  {
    primary: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
    alternate: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
    primaryUser: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    alternateUser: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    assignedShift: {
      type: String,
      enum: ["FULL_DAY", "MORNING", "EVENING", "NIGHT"],
      default: "FULL_DAY",
    },
    effectiveDate: { type: Date, default: null },
    cashHandlingPermission: { type: Boolean, default: true },
    dailyReportPermission: { type: Boolean, default: true },
    expenseEntryPermission: { type: Boolean, default: false },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const cashierAssignmentHistorySchema = new mongoose.Schema(
  {
    assignment: { type: cashierAssignmentSchema, required: true },
    effectiveFrom: { type: Date, required: true },
    handoverVerified: { type: Boolean, default: false },
    takeoverVerified: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const bankAccountSchema = new mongoose.Schema(
  {
    bankMasterAccount: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CompanyBankAccount",
      required: true,
    },
    isPrimary: { type: Boolean, default: false },
  },
  { _id: true }
);

const storeBankDetailsSchema = new mongoose.Schema(
  {
    accountHolderName: { type: String, required: true, trim: true },
    branchName: { type: String, required: true, trim: true },
    accountNumberEncrypted: { type: String, required: true, select: false },
    encryptionIv: { type: String, required: true, select: false },
    encryptionAuthTag: { type: String, required: true, select: false },
    accountNumberLast4: { type: String, required: true, match: /^\d{4}$/ },
    ifscCode: { type: String, required: true, trim: true, uppercase: true },
    upiId: { type: String, trim: true, default: "" },
    merchantQrPosId: { type: String, trim: true, default: "" },
    accountType: {
      type: String,
      enum: ["CURRENT", "SAVINGS", "CASH_CREDIT", "OTHER"],
      default: "CURRENT",
    },
  },
  { _id: true }
);

const storePhotoSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: "" },
    url: { type: String, trim: true, default: "" },
    publicId: { type: String, trim: true, default: "" },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const ownerAgreementSchema = new mongoose.Schema(
  {
    agreementNumber: { type: String, trim: true, default: "" },
    agreementType: { type: String, trim: true, default: "" },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
  },
  { _id: false }
);

const ownerAssignmentSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    ownerId: { type: String, default: "" },
    name: { type: String, default: "" },
    mobile: { type: String, default: "" },
    email: { type: String, default: "" },
    businessEntityName: { type: String, trim: true, default: "" },
    loginAccess: { type: Boolean, default: true },
    agreement: { type: ownerAgreementSchema, default: () => ({}) },
    permissions: { type: [String], default: [] },
    effectiveDate: { type: Date, default: null },
  },
  { _id: false }
);

const storeSchema = new mongoose.Schema(
  {
    storeId: { type: String, required: true, unique: true, immutable: true },
    storeCode: { type: String, required: true, unique: true, immutable: true },
    isDraft: { type: Boolean, default: false, index: true },
    draftStep: { type: Number, min: 1, max: 11, default: 1 },
    draftData: { type: mongoose.Schema.Types.Mixed, default: null },
    draftCreatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    storeName: { type: String, required: function () { return !this.isDraft; }, trim: true, default: "" },
    storeType: { type: String, required: function () { return !this.isDraft; }, trim: true, default: "" },
    ownershipType: {
      type: String,
      enum: ["COMPANY_OWNED", "FRANCHISE_OWNED", "DEALER_OUTLET", "DISTRIBUTOR_OUTLET", ""],
      default: "",
    },
    legalBusinessName: { type: String, trim: true, default: "" },
    gstin: { type: String, trim: true, uppercase: true, default: "" },
    whatsappNumber: { type: String, trim: true, default: "" },
    storePhoto: { type: storePhotoSchema, default: null },
    googleMapsLocation: {
      url: { type: String, trim: true, default: "" },
      latitude: { type: Number, min: -90, max: 90, default: null },
      longitude: { type: Number, min: -180, max: 180, default: null },
    },
    ownerAssignments: { type: [ownerAssignmentSchema], default: [] },
    address: { type: String, required: function () { return !this.isDraft; }, trim: true, default: "" },
    city: { type: String, trim: true, default: "" },
    district: { type: String, trim: true, default: "" },
    state: { type: String, trim: true, default: "" },
    pinCode: { type: String, trim: true, default: "" },
    contactNumber: { type: String, trim: true, default: "" },
    email: { type: String, trim: true, lowercase: true, default: "" },
    openingDate: { type: Date, default: null },
    openingTime: { type: String, required: function () { return !this.isDraft; }, default: "09:00" },
    closingTime: { type: String, required: function () { return !this.isDraft; }, default: "20:00" },
    openingPhoto: { type: storePhotoSchema, default: null },
    closingPhoto: { type: storePhotoSchema, default: null },
    weeklyHoliday: { type: String, default: "NONE" },
    status: { type: String, enum: ["ACTIVE", "INACTIVE"], default: "ACTIVE" },
    erpIntegrationEnabled: { type: Boolean, default: true },
    documents: [
      {
        name: { type: String, required: true },
        url: { type: String, required: true },
        publicId: { type: String, default: "" },
        uploadedAt: { type: Date, default: Date.now },
      },
    ],
    managementNotes: { type: String, trim: true, default: "" },
    ownerUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    managerAssignment: { type: managerAssignmentSchema, default: null },
    managerAssignmentHistory: { type: [managerHistorySchema], default: [] },
    employeeAssignments: [{ type: mongoose.Schema.Types.ObjectId, ref: "Employee" }],
    employeeAssignmentDetails: { type: [employeeAssignmentSchema], default: [] },
    employeeAssignmentHistory: { type: [employeeAssignmentHistorySchema], default: [] },
    cashier: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
    cashierAssignment: { type: cashierAssignmentSchema, default: () => ({}) },
    cashierAssignmentHistory: { type: [cashierAssignmentHistorySchema], default: [] },
    financialSettings: {
      dailyOpeningCash: { type: Number, min: 0, default: 0 },
      cashVarianceApprovalLimit: { type: Number, min: 0, default: 0 },
      minimumOpeningCash: { type: Number, min: 0, default: 0 },
      maximumClosingCashLimit: { type: Number, min: 0, default: 0 },
      dailyExpenseLimit: { type: Number, min: 0, default: 0 },
      singleExpenseApprovalLimit: { type: Number, min: 0, default: 0 },
      customerCreditApprovalLimit: { type: Number, min: 0, default: 0 },
      automaticCashLimitAlerts: { type: Boolean, default: true },
      mandatoryPhysicalCashVerification: { type: Boolean, default: true },
      cashDepositFrequency: {
        type: String,
        enum: ["DAILY", "WEEKLY", "AS_REQUIRED"],
        default: "DAILY",
      },
      permittedPaymentModes: {
        type: [{ type: String, enum: ["CASH", "UPI", "CARD", "NET_BANKING", "OTHER"] }],
        default: ["CASH", "UPI", "CARD", "NET_BANKING"],
      },
      settlementAccountName: { type: String, trim: true, default: "" },
    },
    bankAccounts: { type: [bankAccountSchema], default: [] },
    bankDetails: { type: [storeBankDetailsSchema], default: [] },
    tallyIntegration: {
      enabled: { type: Boolean, default: false },
      companyName: { type: String, trim: true, default: "" },
      godownLocation: { type: String, trim: true, default: "" },
      syncFrequency: {
        type: String,
        enum: ["15_MINUTES", "30_MINUTES", "HOURLY", "DAILY"],
        default: "30_MINUTES",
      },
      status: {
        type: String,
        enum: ["NOT_CONNECTED", "PENDING_CONFIGURATION", "CONNECTED", "SYNC_ERROR"],
        default: "NOT_CONNECTED",
      },
      closingStockValue: { type: Number, default: null },
      valuationDate: { type: Date, default: null },
      lastSyncedAt: { type: Date, default: null },
      lastAttemptedAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Store", storeSchema);
