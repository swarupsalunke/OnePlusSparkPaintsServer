const DealerOrder = require("../../models/dealer/DealerOrder");
const RewardTransaction = require("../../models/superadmin/RewardTransaction");
const Product = require("../../models/superadmin/Product");

const getDealerPurchaseAnalytics = async (req, res) => {
  try {
    const dealerId =
      req.user?._id ||
      req.user?.id ||
      req.user?.userId;

    if (!dealerId) {
      return res.status(401).json({
        success: false,
        message: "Dealer authentication required",
      });
    }

    const orders = await DealerOrder.find({
      dealer: dealerId,
      status: { $ne: "Cancelled" },
    }).sort({ createdAt: -1 });

    const totalPurchase = orders.reduce(
      (sum, order) => sum + Number(order.totalAmount || 0),
      0
    );

    const now = new Date();
    const currentYear = now.getFullYear();

    const annualPurchase = orders
      .filter(
        (order) =>
          new Date(order.createdAt).getFullYear() === currentYear
      )
      .reduce(
        (sum, order) => sum + Number(order.totalAmount || 0),
        0
      );

    const monthlyPurchase = orders
      .filter((order) => {
        const date = new Date(order.createdAt);
        return (
          date.getFullYear() === now.getFullYear() &&
          date.getMonth() === now.getMonth()
        );
      })
      .reduce(
        (sum, order) => sum + Number(order.totalAmount || 0),
        0
      );

    const productWisePurchase = new Map();
    const categoryWisePurchase = new Map();
    const monthlyTrend = new Map();
    const legacyProductIds = [...new Set(orders.flatMap((order) =>
      (order.items || [])
        .filter((item) => !item.category && item.product)
        .map((item) => String(item.product))
    ))];
    const legacyProducts = legacyProductIds.length
      ? await Product.find({ _id: { $in: legacyProductIds } }).select("category").lean()
      : [];
    const legacyCategories = new Map(legacyProducts.map((product) => [String(product._id), product.category]));

    orders.forEach((order) => {
      const date = new Date(order.createdAt);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      const month = monthlyTrend.get(key) || { date: new Date(date.getFullYear(), date.getMonth(), 1), amount: 0 };
      month.amount += Number(order.totalAmount || 0);
      monthlyTrend.set(key, month);
      (order.items || []).forEach((item) => {
        const productName = item.productName || "Unknown Product";
        const amount = item.total != null
          ? Number(item.total)
          : Number(item.price || 0) * Number(item.quantity || 0);
        const category = item.category || legacyCategories.get(String(item.product)) || "Uncategorized";
        productWisePurchase.set(productName, (productWisePurchase.get(productName) || 0) + amount);
        categoryWisePurchase.set(category, (categoryWisePurchase.get(category) || 0) + amount);
      });
    });

    const rewardTransactions = await RewardTransaction.find({
      user: dealerId,
      userType: "DEALER",
    }).sort({ createdAt: -1 });

    const rewardPointsEarned = rewardTransactions
      .filter((item) => item.rewardType === "POINTS" &&
        ["ADD", "APPROVE", "RELEASE"].includes(item.transactionType) &&
        ["RELEASED", "COMPLETED"].includes(item.status))
      .reduce(
        (sum, item) => sum + Number(item.points || 0),
        0
      );

    const cashbackEarned = rewardTransactions
      .filter((item) => item.rewardType === "CASH" &&
        ["ADD", "APPROVE", "RELEASE"].includes(item.transactionType) &&
        ["RELEASED", "COMPLETED"].includes(item.status))
      .reduce(
        (sum, item) => sum + Number(item.cashAmount || 0),
        0
      );

    return res.status(200).json({
      success: true,

      summary: {
        monthlyPurchase,
        annualPurchase,
        totalPurchase,
        orderFrequency: orders.length,
        rewardPointsEarned,
        cashbackEarned,
      },

      productWisePurchase: Array.from(productWisePurchase).map(
        ([productName, amount]) => ({
          productName,
          amount,
        })
      ),

      categoryWisePurchase: Array.from(categoryWisePurchase).map(
        ([category, amount]) => ({
          category,
          amount,
        })
      ),

      purchaseTrend: Array.from(monthlyTrend.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, month]) => month),

      orders,
    });
  } catch (error) {
    console.error(
      "Dealer purchase analytics error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch purchase analytics",
      error: error.message,
    });
  }
};

module.exports = {
  getDealerPurchaseAnalytics,
};