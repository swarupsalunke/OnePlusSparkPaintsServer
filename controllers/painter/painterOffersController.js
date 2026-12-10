const Scheme = require("../../models/superadmin/schemeModel");
const { getPainterSchemeAvailabilityFilter } = require("../../utils/painterSchemeAvailability");

// Get All Painter Offers
exports.getPainterOffers = async (req, res) => {
  try {
    const offers = await Scheme.find(
      getPainterSchemeAvailabilityFilter()
    )
      .sort({ createdAt: -1 })
      .lean();
    const availableOffers = offers.map((offer) => ({
      ...offer,
      status: "ACTIVE",
    }));

    // Get offer types dynamically from database
    const offerTypes = [
      ...new Set(
        availableOffers
          .map((offer) => offer.schemeType)
          .filter(Boolean)
      ),
    ];

    res.status(200).json({
      success: true,
      count: availableOffers.length,
      offerTypes,
      offers: availableOffers,
    });
  } catch (error) {
    console.error("Get painter offers error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch painter offers",
      error: error.message,
    });
  }
};


// Get Single Painter Offer
exports.getPainterOfferById = async (req, res) => {
  try {
    const offer = await Scheme.findOne({
      ...getPainterSchemeAvailabilityFilter(),
      _id: req.params.id,
    }).lean();

    if (!offer) {
      return res.status(404).json({
        success: false,
        message: "Offer not found",
      });
    }

    res.status(200).json({
      success: true,
      offer: {
        ...offer,
        status: "ACTIVE",
      },
    });
  } catch (error) {
    console.error("Get painter offer by ID error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch offer details",
      error: error.message,
    });
  }
};