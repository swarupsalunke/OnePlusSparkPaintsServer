const mongoose = require("mongoose");

const schemeSchema = new mongoose.Schema(
    {
        schemeId: {
            type: String,
            unique: true,
            required: true,
        },

        schemeName: {
            type: String,
            required: true,
            trim: true,
        },

        description: {
            type: String,
            required: true,
            trim: true,
        },

        schemeType: {
            type: String,
            enum: ["CASHBACK", "REWARD", "DISCOUNT"],
            required: true,
        },

        applicableTo: {
            type: String,
            enum: [
                "DEALERS",
                "PAINTERS",
                "BOTH",
            ],
            required: true,
        },

        banner: {
            type: String,
            default: "",
        },

        startDate: {
            type: Date,
            required: true,
        },

        endDate: {
            type: Date,
            required: true,
        },

        pdf: {
            type: String,
            default: "",
        },

        termsAndConditions: {
            type: String,
            default: "",
        },

        scanTarget: {
            type: Number,
            min: 1,
            validate: {
                validator: Number.isInteger,
                message: "Painter scan target must be a whole number",
            },
            required() {
                return ["PAINTERS", "BOTH"].includes(this.applicableTo);
            },
        },

        eligibilityRequirement: {
            type: String,
            enum: ["ACTIVE_PAINTER", "KYC_APPROVED"],
            required() {
                return ["PAINTERS", "BOTH"].includes(this.applicableTo);
            },
        },

        allowRepeatClaims: {
            type: Boolean,
            default: false,
        },

        rewardAmount: {
            type: Number,
            min: 0,
            required() {
                return (
                    ["PAINTERS", "BOTH"].includes(this.applicableTo) &&
                    ["REWARD", "CASHBACK"].includes(this.schemeType)
                );
            },
            validate: {
                validator(value) {
                    if (
                        ["PAINTERS", "BOTH"].includes(this.applicableTo) &&
                        ["REWARD", "CASHBACK"].includes(this.schemeType)
                    ) {
                        return Number.isFinite(value) && value > 0;
                    }

                    return true;
                },
                message: "Painter scheme reward amount must be greater than zero",
            },
        },

        status: {
            type: String,
            enum: [
                "DRAFT",
                "UPCOMING",
                "ACTIVE",
                "EXPIRED",
            ],
            default: "DRAFT",
        },
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model("Scheme", schemeSchema);