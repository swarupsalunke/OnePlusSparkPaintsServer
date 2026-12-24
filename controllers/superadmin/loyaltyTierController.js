const LoyaltyTier = require("../../models/superadmin/loyaltyTierModel");
const LoyaltyTierType = require("../../models/superadmin/loyaltyTierTypeModel");
const {
    DIRECT_CASH_REWARD_CHART,
    VOICE_OF_PAINTER_MILESTONES,
} = require("../../utils/sparkClubDefaults");

const normalizeTierRequestBody = (req) => {
    const body = { ...req.body };
    for (const key of ["effectiveFrom", "effectiveTo"]) {
        if (body[key] === "") body[key] = null;
    }
    for (const key of ["benefits", "qualificationRules"]) {
        if (typeof body[key] === "string") {
            try {
                body[key] = JSON.parse(body[key]);
            } catch {
                const error = new Error(`Invalid ${key} value`);
                error.statusCode = 400;
                throw error;
            }
        }
    }
    body.applicableTo = ["PAINTER"];
    if (req.file?.path) body.giftImageUrl = req.file.path;
    return body;
};

const hasOverlappingPainterSlab = (minPoints, maxPoints, excludeId) => {
    const filter = {
        applicableTo: "PAINTER",
        minPoints: { $lte: Number(maxPoints) },
        maxPoints: { $gte: Number(minPoints) },
    };
    if (excludeId) filter._id = { $ne: excludeId };
    return LoyaltyTier.exists(filter);
};

// =====================================================
// CREATE LOYALTY TIER
// =====================================================


exports.createLoyaltyTier = async (req, res) => {
    try {
        const body = normalizeTierRequestBody(req);
        const {
            tierName,
            level,
            tierType,
            minPurchase,
            rewardPointsMultiplier,
            cashbackPercentage,
            benefits,
            qualificationRules,
            status,
            effectiveFrom,
            effectiveTo,
            description,
            minPoints,
            maxPoints,
            cashReward,
            giftReward,
            giftImageUrl,
        } = body;

        // Required field validation
        if (!tierName || !tierName.trim() || !level) {
            return res.status(400).json({
                success: false,
                message: "Tier name and level are required",
            });
        }

        // Point range validation
        if (
            minPoints === undefined ||
            maxPoints === undefined ||
            Number(minPoints) < 0 ||
            Number(maxPoints) < Number(minPoints)
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid minimum and maximum points are required",
            });
        }

        // Check duplicate tier name and point range
        const existingTier = await LoyaltyTier.findOne({
            applicableTo: "PAINTER",
            tierName: {
                $regex: `^${tierName.trim()}$`,
                $options: "i",
            },
            minPoints: Number(minPoints),
            maxPoints: Number(maxPoints),
        });

        if (existingTier) {
            return res.status(400).json({
                success: false,
                message: "This tier point range already exists",
            });
        }

        if (await hasOverlappingPainterSlab(minPoints, maxPoints)) {
            return res.status(409).json({
                success: false,
                message: "Painter tier point ranges cannot overlap",
            });
        }

        // Create loyalty tier
        const tier = await LoyaltyTier.create({
            tierName: tierName.trim(),
            level: Number(level),
            tierType,
            minPurchase,
            rewardPointsMultiplier,
            cashbackPercentage,
            benefits,
            qualificationRules,
            status,
            effectiveFrom,
            effectiveTo,
            description,
            minPoints: Number(minPoints),
            maxPoints: Number(maxPoints),
            cashReward: Number(cashReward) || 0,
            giftReward: giftReward || "-",
            giftImageUrl: giftImageUrl || "",
            applicableTo: ["PAINTER"],
        });

        return res.status(201).json({
            success: true,
            message: "Loyalty tier created successfully",
            tier,
        });

    } catch (error) {
        if (error.statusCode === 400) {
            return res.status(400).json({
                success: false,
                message: error.message,
            });
        }
        return res.status(500).json({
            success: false,
            message: "Failed to create loyalty tier",
            error: error.message,
        });
    }
};


// =====================================================
// GET ALL LOYALTY TIERS
// =====================================================

exports.getAllLoyaltyTiers = async (req, res) => {
    try {
        const tiers = await LoyaltyTier.find({ applicableTo: "PAINTER" }).sort({ level: 1 });

        return res.status(200).json({
            success: true,
            count: tiers.length,
            tiers,
            directCashRewardChart: DIRECT_CASH_REWARD_CHART,
            voiceOfPainterMilestones: VOICE_OF_PAINTER_MILESTONES,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Failed to fetch loyalty tiers",
            error: error.message,
        });
    }
};

// =====================================================
// GET SINGLE LOYALTY TIER
// =====================================================

exports.getLoyaltyTierById = async (req, res) => {
    try {
        const tier = await LoyaltyTier.findOne({
            _id: req.params.id,
            applicableTo: "PAINTER",
        });

        if (!tier) {
            return res.status(404).json({
                success: false,
                message: "Loyalty tier not found",
            });
        }

        return res.status(200).json({
            success: true,
            tier,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Failed to fetch loyalty tier",
            error: error.message,
        });
    }
};

// =====================================================
// UPDATE LOYALTY TIER
// =====================================================


exports.updateLoyaltyTier = async (req, res) => {
    try {
        const body = normalizeTierRequestBody(req);
        const {
            tierName,
            minPoints,
            maxPoints,
        } = body;

        // Find existing tier
        const currentTier = await LoyaltyTier.findOne({
            _id: req.params.id,
            applicableTo: "PAINTER",
        });

        if (!currentTier) {
            return res.status(404).json({
                success: false,
                message: "Loyalty tier not found",
            });
        }

        const updatedTierName = tierName ?? currentTier.tierName;
        const updatedMinPoints = minPoints ?? currentTier.minPoints;
        const updatedMaxPoints = maxPoints ?? currentTier.maxPoints;

        // Validate point range
        if (
            Number(updatedMinPoints) < 0 ||
            Number(updatedMaxPoints) < Number(updatedMinPoints)
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid minimum and maximum points are required",
            });
        }

        // Check duplicate tier name and point range
        const existingTier = await LoyaltyTier.findOne({
            _id: { $ne: req.params.id },
            applicableTo: "PAINTER",
            tierName: {
                $regex: `^${updatedTierName.trim()}$`,
                $options: "i",
            },
            minPoints: Number(updatedMinPoints),
            maxPoints: Number(updatedMaxPoints),
        });

        if (existingTier) {
            return res.status(400).json({
                success: false,
                message: "This tier point range already exists",
            });
        }

        if (
            await hasOverlappingPainterSlab(
                updatedMinPoints,
                updatedMaxPoints,
                req.params.id
            )
        ) {
            return res.status(409).json({
                success: false,
                message: "Painter tier point ranges cannot overlap",
            });
        }

        // Update tier
        const tier = await LoyaltyTier.findByIdAndUpdate(
            req.params.id,
            {
                ...body,
                tierName: updatedTierName.trim(),
                minPoints: Number(updatedMinPoints),
                maxPoints: Number(updatedMaxPoints),
                cashReward: Number(body.cashReward ?? currentTier.cashReward) || 0,
                giftReward: body.giftReward ?? currentTier.giftReward,
                giftImageUrl: body.giftImageUrl ?? currentTier.giftImageUrl ?? "",
                applicableTo: ["PAINTER"],
            },
            {
                returnDocument: "after",
                runValidators: true,
            }
        );

        return res.status(200).json({
            success: true,
            message: "Loyalty tier updated successfully",
            tier,
        });

    } catch (error) {
        if (error.statusCode === 400) {
            return res.status(400).json({
                success: false,
                message: error.message,
            });
        }
        return res.status(500).json({
            success: false,
            message: "Failed to update loyalty tier",
            error: error.message,
        });
    }
};


// =====================================================
// UPDATE TIER STATUS
// =====================================================

exports.updateLoyaltyTierStatus = async (req, res) => {
    try {
        const { status } = req.body;

        const tier = await LoyaltyTier.findOneAndUpdate(
            { _id: req.params.id, applicableTo: "PAINTER" },
            { status },
            {
                returnDocument: "after",
                runValidators: true,
            }
        );

        if (!tier) {
            return res.status(404).json({
                success: false,
                message: "Loyalty tier not found",
            });
        }

        return res.status(200).json({
            success: true,
            message: "Loyalty tier status updated successfully",
            tier,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Failed to update loyalty tier status",
            error: error.message,
        });
    }
};

// =====================================================
// DELETE LOYALTY TIER
// =====================================================

exports.deleteLoyaltyTier = async (req, res) => {
    try {
        const tier = await LoyaltyTier.findOneAndDelete({
            _id: req.params.id,
            applicableTo: "PAINTER",
        });

        if (!tier) {
            return res.status(404).json({
                success: false,
                message: "Loyalty tier not found",
            });
        }

        return res.status(200).json({
            success: true,
            message: "Loyalty tier deleted successfully",
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Failed to delete loyalty tier",
            error: error.message,
        });
    }
};

// =====================================================
// GET LOYALTY TIER STATS
// =====================================================

exports.getLoyaltyTierStats = async (req, res) => {
    try {
        const filter = { applicableTo: "PAINTER" };
        const total = await LoyaltyTier.countDocuments(filter);
        const active = await LoyaltyTier.countDocuments({ ...filter, status: "ACTIVE" });
        const inactive = await LoyaltyTier.countDocuments({ ...filter, status: "INACTIVE" });

        return res.status(200).json({
            success: true,
            stats: {
                total,
                active,
                inactive,
            },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Failed to fetch loyalty tier stats",
            error: error.message,
        });
    }
};

// =====================================================
// CREATE CUSTOM TIER TYPE
// =====================================================

exports.createLoyaltyTierType = async (req, res) => {
    try {
        const { typeName } = req.body;

        if (!typeName || !typeName.trim()) {
            return res.status(400).json({
                success: false,
                message: "Tier type name is required",
            });
        }

        const existingType = await LoyaltyTierType.findOne({
            typeName: { $regex: `^${typeName.trim()}$`, $options: "i" },
        });

        if (existingType) {
            return res.status(400).json({
                success: false,
                message: "Tier type already exists",
            });
        }

        const tierType = await LoyaltyTierType.create({
            typeName: typeName.trim(),
        });

        return res.status(201).json({
            success: true,
            message: "Tier type created successfully",
            tierType,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Failed to create tier type",
            error: error.message,
        });
    }
};

// =====================================================
// GET ALL TIER TYPES
// =====================================================

exports.getAllLoyaltyTierTypes = async (req, res) => {
    try {
        const tierTypes = await LoyaltyTierType.find().sort({ typeName: 1 });

        return res.status(200).json({
            success: true,
            count: tierTypes.length,
            tierTypes,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Failed to fetch tier types",
            error: error.message,
        });
    }
};