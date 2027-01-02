const mongoose = require("mongoose");

const customerMeetingSchema = new mongoose.Schema(
  {
    customerName: { type: String, required: true, trim: true, maxlength: 120 },
    customerMobile: { type: String, trim: true, default: "", maxlength: 30 },
    meetingAt: { type: Date, required: true },
    meetingNotes: { type: String, trim: true, default: "", maxlength: 4000 },
    productDiscussion: { type: String, trim: true, default: "", maxlength: 4000 },
    customerRequirements: { type: String, trim: true, default: "", maxlength: 4000 },
    meetingOutcome: { type: String, trim: true, default: "", maxlength: 2000 },
    followUpRequired: { type: Boolean, default: false },
    followUpDate: { type: Date, default: null },
    remarks: { type: String, trim: true, default: "", maxlength: 2000 },
  },
  { timestamps: true }
);

const visitSchema = new mongoose.Schema(
  {
    visitType: {
      type: String,
      enum: ["DEALER", "RETAILER", "PAINTER"],
      required: true,
    },

    customerName: {
      type: String,
      required: true,
      trim: true,
    },

    customerId: {
      type: String,
      trim: true,
      default: "",
    },

    customerMobile: {
      type: String,
      trim: true,
      default: "",
    },

    territory: {
      type: String,
      trim: true,
      default: "",
    },

    beat: {
      type: String,
      trim: true,
      default: "",
    },

    route: {
      type: String,
      trim: true,
      default: "",
    },

    visitDate: {
      type: Date,
      required: true,
    },

    visitTime: {
      type: String,
      trim: true,
      default: "",
    },

    assignedTo: {
      type: String,
      trim: true,
      default: "",
    },

    location: {
      latitude: {
        type: Number,
        default: null,
      },

      longitude: {
        type: Number,
        default: null,
      },
    },

    actualCheckIn: {
      timestamp: { type: Date, default: null },
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null },
      accuracy: { type: Number, default: null },
    },

    actualCheckOut: {
      timestamp: { type: Date, default: null },
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null },
      accuracy: { type: Number, default: null },
    },

    visitDurationSeconds: {
      type: Number,
      min: 0,
      default: 0,
    },

    meetings: {
      type: [customerMeetingSchema],
      default: [],
    },

    visitStatus: {
      type: String,
      enum: [
        "PLANNED",
        "IN_PROGRESS",
        "COMPLETED",
        "CANCELLED",
        "MISSED",
        "RESCHEDULED",
      ],
      default: "PLANNED",
    },

    gpsTracking: {
      enabled: {
        type: Boolean,
        default: false,
      },

      lastLatitude: {
        type: Number,
        default: null,
      },

      lastLongitude: {
        type: Number,
        default: null,
      },

      lastTrackedAt: {
        type: Date,
        default: null,
      },
    },

    visitPhoto: {
      type: String,
      trim: true,
      default: "",
    },

    meetingNotes: {
      type: String,
      trim: true,
      default: "",
    },

    followUpDate: {
      type: Date,
      default: null,
    },

    productDiscussion: {
      type: String,
      trim: true,
      default: "",
    },

    orderBooking: {
      type: String,
      trim: true,
      default: "",
    },

    collectionEntry: {
      type: String,
      trim: true,
      default: "",
    },

    complaintRegistration: {
      type: String,
      trim: true,
      default: "",
    },

    remarks: {
      type: String,
      trim: true,
      default: "",
    },
  },
  {
    timestamps: true,
  }
);

visitSchema.index({ assignedTo: 1, visitDate: 1, visitStatus: 1 });
visitSchema.index({ visitDate: 1, visitType: 1, visitStatus: 1 });

module.exports = mongoose.model("Visit", visitSchema);