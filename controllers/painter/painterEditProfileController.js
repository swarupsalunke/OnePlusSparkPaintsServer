const PainterProfile = require("../../models/painter/PainterProfile");
const User = require("../../models/superadmin/User");
const PainterAddressDetails = require("../../models/painter/PainterAddressDetails");

const editPainterProfile = async (req, res) => {
  try {
    const painterId = req.user.userId;
    const {
      name,
      mobile,
      email,
      address,
      city,
      district,
      state,
      pinCode,
      serviceableArea,
    } = req.body;
    const normalizedMobile = String(mobile || "").replace(/\D/g, "");
    const normalizedEmail = String(email || "").trim().toLowerCase();

    if (!String(name || "").trim() || !/^\d{10}$/.test(normalizedMobile)) {
      return res.status(400).json({
        success: false,
        message: "Enter your name and a valid 10-digit mobile number",
      });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: "Enter a valid email address" });
    }
    const addressDetails = { address, city, district, state, pinCode };
    const hasAddressDetails = Object.values(addressDetails)
      .some((value) => String(value || "").trim());
    const hasCompleteAddress = Object.values(addressDetails)
      .every((value) => String(value || "").trim());
    if (hasAddressDetails && !hasCompleteAddress) {
      return res.status(400).json({
        success: false,
        message: "Complete all address fields or leave them blank",
      });
    }
    if (hasCompleteAddress && !/^\d{6}$/.test(String(pinCode).trim())) {
      return res.status(400).json({ success: false, message: "Enter a valid 6-digit PIN code" });
    }

    const [profile, user, existingAccount] = await Promise.all([
      PainterProfile.findOne({ painterId }),
      User.findOne({ _id: painterId, role: "PAINTER" }),
      User.findOne({
        _id: { $ne: painterId },
        $or: [{ email: normalizedEmail }, { mobile: normalizedMobile }],
      }).select("_id"),
    ]);

    if (!profile || !user) {
      return res.status(404).json({
        success: false,
        message: "Painter account or profile not found",
      });
    }
    if (existingAccount) {
      return res.status(409).json({
        success: false,
        message: "That email or mobile number is already in use",
      });
    }

    profile.name = String(name).trim();
    profile.mobile = normalizedMobile;
    profile.email = normalizedEmail;
    profile.city = String(city || "").trim();
    profile.serviceableArea = String(serviceableArea || "").trim();

    if (req.file) {
      profile.profileImage = req.file.path;
      user.profilePicture = req.file.path;
    }

    user.name = profile.name;
    user.mobile = normalizedMobile;
    user.email = normalizedEmail;
    user.city = profile.city;
    if (hasCompleteAddress) {
      user.address = String(address).trim();
      user.addressLine1 = String(address).trim();
      user.city = String(city).trim();
      user.district = String(district).trim();
      user.state = String(state).trim();
      user.pinCode = String(pinCode).trim();
    }
    const saves = [profile.save(), user.save()];
    if (hasCompleteAddress) {
      saves.push(PainterAddressDetails.findOneAndUpdate(
        { painterId },
        {
          $set: {
            painterId,
            address: String(address).trim(),
            city: String(city).trim(),
            district: String(district).trim(),
            state: String(state).trim(),
            pinCode: String(pinCode).trim(),
          },
        },
        { new: true, upsert: true, runValidators: true }
      ));
    }
    await Promise.all(saves);

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      data: profile,
    });
  } catch (error) {
    console.error("Edit Painter Profile Error:", error);
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "That email or mobile number is already in use",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to edit painter profile",
      error: error.message,
    });
  }
};

module.exports = {
  editPainterProfile,
};