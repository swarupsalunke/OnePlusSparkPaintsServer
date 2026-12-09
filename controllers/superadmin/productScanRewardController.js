const mongoose = require("mongoose");
const Product = require("../../models/superadmin/Product");
const ProductScanReward = require("../../models/superadmin/ProductScanReward");

const getProductScanRewards = async (req, res) => {
  try {
    const rewards = await ProductScanReward.find()
      .populate("product", "productName packingSize category sku status")
      .sort({ createdAt: -1 });

    return res.status(200).json({ success: true, rewards });
  } catch (error) {
    console.error("Get product scan rewards error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch product scan rewards",
    });
  }
};

const createProductScanReward = async (req, res) => {
  try {
    const { productId, cashbackAmount } = req.body;
    const amount = Number(cashbackAmount);

    if (!mongoose.isValidObjectId(productId) || !Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({
        success: false,
        message: "A valid product and cashback amount greater than zero are required",
      });
    }

    const product = await Product.findById(productId);
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const reward = await ProductScanReward.create({
      product: productId,
      cashbackAmount: amount,
    });
    await reward.populate("product", "productName packingSize category sku status");

    return res.status(201).json({
      success: true,
      message: "Product scan reward created successfully",
      reward,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A cashback reward already exists for this product and pack size",
      });
    }

    console.error("Create product scan reward error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to create product scan reward",
    });
  }
};

const updateProductScanReward = async (req, res) => {
  try {
    const { id } = req.params;
    const { productId, cashbackAmount } = req.body;
    const amount = Number(cashbackAmount);

    if (
      !mongoose.isValidObjectId(id) ||
      !mongoose.isValidObjectId(productId) ||
      !Number.isFinite(amount) ||
      amount <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid product and cashback amount greater than zero are required",
      });
    }

    const product = await Product.findById(productId);
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const reward = await ProductScanReward.findById(id);
    if (!reward) {
      return res.status(404).json({
        success: false,
        message: "Product scan reward not found",
      });
    }

    reward.product = productId;
    reward.cashbackAmount = amount;
    await reward.save();
    await reward.populate("product", "productName packingSize category sku status");

    return res.status(200).json({
      success: true,
      message: "Product scan reward updated successfully",
      reward,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A cashback reward already exists for this product and pack size",
      });
    }

    console.error("Update product scan reward error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update product scan reward",
    });
  }
};

const deleteProductScanReward = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product scan reward",
      });
    }

    const reward = await ProductScanReward.findByIdAndDelete(req.params.id);
    if (!reward) {
      return res.status(404).json({
        success: false,
        message: "Product scan reward not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Product scan reward deleted successfully",
    });
  } catch (error) {
    console.error("Delete product scan reward error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete product scan reward",
    });
  }
};

module.exports = {
  getProductScanRewards,
  createProductScanReward,
  updateProductScanReward,
  deleteProductScanReward,
};
