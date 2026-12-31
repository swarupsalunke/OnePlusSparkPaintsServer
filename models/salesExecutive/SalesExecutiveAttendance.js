const mongoose = require("mongoose");

const salesExecutiveAttendanceSchema = new mongoose.Schema(
  {
    salesExecutive: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    date: {
      type: String,
      required: true,
    },

    checkIn: {
      timestamp: {
        type: Date,
        default: null,
      },
      latitude: {
        type: Number,
        default: null,
      },
      longitude: {
        type: Number,
        default: null,
      },
      accuracy: {
        type: Number,
        default: null,
      },
      speed: {
        type: Number,
        default: null,
      },
      selfie: {
        type: String,
        default: null,
      },
      remarks: {
        type: String,
        trim: true,
        default: "",
      },
    },

    checkOut: {
      timestamp: {
        type: Date,
        default: null,
      },
      latitude: {
        type: Number,
        default: null,
      },
      longitude: {
        type: Number,
        default: null,
      },
      accuracy: {
        type: Number,
        default: null,
      },
      speed: {
        type: Number,
        default: null,
      },
    },

    liveLocation: {
      latitude: {
        type: Number,
        default: null,
      },
      longitude: {
        type: Number,
        default: null,
      },
      accuracy: {
        type: Number,
        default: null,
      },
      speed: {
        type: Number,
        default: null,
      },
      updatedAt: {
        type: Date,
        default: null,
      },
    },

    locationHistory: [
      {
        attendanceId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "SalesExecutiveAttendance",
          default: null,
        },
        salesExecutive: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          default: null,
        },
        latitude: { type: Number, required: true },
        longitude: { type: Number, required: true },
        accuracy: { type: Number, default: null },
        speed: { type: Number, default: null },
        routeSegment: { type: Number, default: 0 },
        updatedAt: { type: Date, default: Date.now },
      },
    ],
    signalGaps: [
      {
        startedAt: { type: Date, required: true },
        endedAt: { type: Date, required: true },
        durationSeconds: { type: Number, default: 0, min: 0 },
      },
    ],
    currentRouteSegment: {
      type: Number,
      default: 0,
      min: 0,
    },
    traveledDistanceKm: {
      type: Number,
      default: 0,
      min: 0,
    },
    movementTimeSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    workingTimeSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    stoppedTimeSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    stopHistory: [
      {
        latitude: { type: Number, required: true },
        longitude: { type: Number, required: true },
        startTime: { type: Date, required: true },
        endTime: { type: Date, default: null },
        durationSeconds: { type: Number, default: 0, min: 0 },
      },
    ],
    activeStop: {
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null },
      startTime: { type: Date, default: null },
    },

    status: {
      type: String,
      enum: ["CHECKED_IN", "CHECKED_OUT"],
      default: "CHECKED_IN",
    },
  },
  {
    timestamps: true,
  }
);

salesExecutiveAttendanceSchema.index(
  { salesExecutive: 1, date: 1 },
  { unique: true }
);
salesExecutiveAttendanceSchema.index({ date: 1, status: 1 });

module.exports = mongoose.model(
  "SalesExecutiveAttendance",
  salesExecutiveAttendanceSchema
);