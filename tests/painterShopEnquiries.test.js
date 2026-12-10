const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const Product = require("../models/superadmin/Product");
const User = require("../models/superadmin/User");
const Enquiry = require("../models/painter/PainterShopEnquiry");
const painterRoutes = require("../routes/painter/painterShopEnquiryRoutes");
const dealerRoutes = require("../routes/dealer/dealerPainterEnquiryRoutes");

test("shop enquiries validate products, dealer and roles and remain scoped to their owners", async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originals = {
    countDocuments: Product.countDocuments,
    exists: User.exists,
    create: Enquiry.create,
    findOne: Enquiry.findOne,
    findOneAndUpdate: Enquiry.findOneAndUpdate,
  };
  const painterId = "507f1f77bcf86cd799439011";
  const dealerId = "507f1f77bcf86cd799439012";
  const productId = "507f1f77bcf86cd799439013";
  const enquiryId = "507f1f77bcf86cd799439014";
  let created;
  let activeProducts = 1;
  let validDealer = true;
  let dealerFilter;
  process.env.JWT_SECRET = "test-shop-secret";
  Product.countDocuments = async () => activeProducts;
  User.exists = async () => validDealer;
  Enquiry.create = async (data) => {
    created = { ...data, _id: enquiryId, createdAt: new Date() };
    return created;
  };
  Enquiry.findOne = (filter) => {
    const result = created && filter._id === enquiryId && filter.painter === painterId
      ? { ...created, products: [{ product: { productName: "Paint", mrp: 100 }, quantity: 2 }] }
      : null;
    return { populate() { return this; }, then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); } };
  };
  Enquiry.findOneAndUpdate = async (filter, update) => {
    dealerFilter = filter;
    if (created && filter._id === enquiryId && filter.preferredDealer === dealerId) {
      created.status = update.status;
      return created;
    }
    return null;
  };
  const app = express();
  app.use(express.json());
  app.use("/api/painter", painterRoutes);
  app.use("/api/dealer/painter-enquiries", dealerRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  const token = (id, role) => jwt.sign({ userId: id, role }, process.env.JWT_SECRET);
  const request = async (path, roleToken, method = "GET", body) => {
    const response = await fetch(url + path, {
      method,
      headers: { Authorization: `Bearer ${roleToken}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const payload = { products: [{ product: productId, quantity: 2 }], preferredDealer: dealerId, remarks: "Delivery" };
  const painter = token(painterId, "PAINTER");
  const dealer = token(dealerId, "DEALER");

  try {
    assert.equal((await request("/api/painter/shop-enquiries", dealer, "POST", payload)).status, 403);
    for (const quantity of [0, 1.5, "2", null]) {
      assert.equal((await request("/api/painter/shop-enquiries", painter, "POST", {
        ...payload, products: [{ product: productId, quantity }],
      })).status, 400);
    }
    assert.equal((await request("/api/painter/shop-enquiries", painter, "POST", {
      ...payload, products: [payload.products[0], payload.products[0]],
    })).status, 400);
    activeProducts = 0;
    assert.equal((await request("/api/painter/shop-enquiries", painter, "POST", payload)).status, 400);
    activeProducts = 1;
    validDealer = false;
    assert.equal((await request("/api/painter/shop-enquiries", painter, "POST", payload)).status, 400);
    validDealer = true;
    assert.equal((await request("/api/painter/shop-enquiries", painter, "POST", payload)).status, 201);
    assert.equal(created.painter, painterId);
    assert.equal(created.remarks, "Delivery");
    const detail = await request(`/api/painter/shop-enquiries/${enquiryId}`, painter);
    assert.equal(detail.body.enquiry.value, 200);
    assert.equal((await request(`/api/painter/shop-enquiries/${enquiryId}`, token(dealerId, "PAINTER"))).status, 404);
    assert.equal((await request("/api/painter/shop-enquiries/invalid", painter)).status, 400);
    assert.equal((await request(`/api/dealer/painter-enquiries/${enquiryId}/status`, dealer, "PUT", { status: "ACCEPTED" })).status, 200);
    assert.equal(dealerFilter.preferredDealer, dealerId);
    assert.equal((await request("/api/dealer/painter-enquiries/invalid/status", dealer, "PUT", { status: "ACCEPTED" })).status, 400);
    assert.equal((await request(`/api/painter/shop-enquiries/${enquiryId}`, painter)).body.enquiry.status, "ACCEPTED");
    assert.equal((await request(`/api/dealer/painter-enquiries/${enquiryId}/status`, token(painterId, "DEALER"), "PUT", { status: "REJECTED" })).status, 404);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    Product.countDocuments = originals.countDocuments;
    User.exists = originals.exists;
    Enquiry.create = originals.create;
    Enquiry.findOne = originals.findOne;
    Enquiry.findOneAndUpdate = originals.findOneAndUpdate;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});
