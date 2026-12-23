const mongoose = require("mongoose");

const connectDB = async () => {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    const error = new Error("MONGO_URI environment variable is required");
    error.code = "MISSING_MONGO_URI";
    throw error;
  }

  try {
    await mongoose.connect(uri);
    console.log("MongoDB connected successfully");
  } catch (error) {
    console.error("MongoDB connection failed:", error.name || "DatabaseError");
    throw error;
  }
};

module.exports = connectDB;