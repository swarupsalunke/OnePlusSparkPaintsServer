const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const connectDB = require("../config/db");

test("requires MONGO_URI instead of falling back to an embedded database credential", async () => {
  const originalUri = process.env.MONGO_URI;
  const originalConnect = mongoose.connect;
  try {
    delete process.env.MONGO_URI;
    mongoose.connect = async () => {
      assert.fail("MongoDB must not connect without explicit environment configuration");
    };

    await assert.rejects(connectDB, /MONGO_URI environment variable is required/);
  } finally {
    if (originalUri === undefined) delete process.env.MONGO_URI;
    else process.env.MONGO_URI = originalUri;
    mongoose.connect = originalConnect;
  }
});

test("propagates MongoDB connection failures to backend startup", async () => {
  const originalUri = process.env.MONGO_URI;
  const originalConnect = mongoose.connect;
  try {
    process.env.MONGO_URI = "mongodb://localhost/test";
    mongoose.connect = async () => {
      throw new Error("test connection failure");
    };

    await assert.rejects(connectDB, /test connection failure/);
  } finally {
    if (originalUri === undefined) delete process.env.MONGO_URI;
    else process.env.MONGO_URI = originalUri;
    mongoose.connect = originalConnect;
  }
});
