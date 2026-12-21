const RewardWallet = require("../../models/superadmin/RewardWallet");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");

const getDealerRewardWallet = async (req, res) => {
  try {
    const user = req.user.userId;
    const wallet = await RewardWallet.findOneAndUpdate(
      { user, userType: "DEALER" },
      { $setOnInsert: { user, userType: "DEALER" } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    return res.status(200).json({ success: true, wallet });
  } catch (error) {
    console.error("Get dealer reward wallet error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch reward wallet" });
  }
};

const getDealerRewardTransactions = async (req, res) => {
  try {
    const transactions = await RewardTransaction.find({
      user: req.user.userId,
      userType: "DEALER",
    }).sort({ createdAt: -1 });

    return res.status(200).json({ success: true, transactions });
  } catch (error) {
    console.error("Get dealer reward transactions error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch reward transactions" });
  }
};

module.exports = { getDealerRewardWallet, getDealerRewardTransactions };
