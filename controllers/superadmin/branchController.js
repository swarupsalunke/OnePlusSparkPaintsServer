const Branch = require("../../models/superadmin/Branch");
const User = require("../../models/superadmin/User");

exports.getBranches = async (req, res) => {
  try {
    const [branches, existingNames] = await Promise.all([
      Branch.find().sort({ branchName: 1 }),
      User.distinct("branch", { branch: { $nin: ["", null] } }),
    ]);

    const branchOptions = new Map();

    branches.forEach((branch) => {
      branchOptions.set(branch.branchName.trim().toLowerCase(), {
        _id: branch._id,
        branchName: branch.branchName,
        storeName: branch.storeName || branch.branchName,
      });
    });

    existingNames.forEach((name) => {
      if (typeof name !== "string" || !name.trim()) {
        return;
      }

      const branchName = name.trim();
      const key = branchName.toLowerCase();

      if (!branchOptions.has(key)) {
        branchOptions.set(key, {
          _id: `legacy-${key}`,
          branchName,
          storeName: branchName,
        });
      }
    });

    res.status(200).json({
      success: true,
      branches: Array.from(branchOptions.values()).sort((a, b) =>
        a.branchName.localeCompare(b.branchName)
      ),
    });
  } catch (error) {
    console.error("Get branches error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch branches",
    });
  }
};

exports.createBranch = async (req, res) => {
  try {
    const branchName =
      typeof req.body.branchName === "string"
        ? req.body.branchName.trim()
        : "";
    const storeName =
      typeof req.body.storeName === "string"
        ? req.body.storeName.trim()
        : "";

    if (!branchName) {
      return res.status(400).json({
        success: false,
        message: "Branch name is required",
      });
    }

    const branch = await Branch.create({
      branchName,
      storeName: storeName || branchName,
      normalizedName: branchName.toLowerCase(),
    });

    res.status(201).json({
      success: true,
      message: "Branch created successfully",
      branch,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This branch already exists",
      });
    }

    console.error("Create branch error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to create branch",
    });
  }
};
