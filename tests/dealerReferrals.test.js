const test = require("node:test");
const assert = require("node:assert/strict");
const DealerReferral = require("../models/dealer/DealerReferral");
const { createReferral, getDealerReferrals, getReferralDetails } = require("../controllers/dealer/dealerReferralController");

const response = () => ({
  status(code) { this.code = code; return this; },
  json(body) { this.body = body; return this; },
});

test("dealer referrals validate input and scope created and listed records", async () => {
  const originals = { create: DealerReferral.create, find: DealerReferral.find };
  try {
    DealerReferral.create = async (value) => ({ ...value, _id: "created" });
    DealerReferral.find = (filter) => {
      assert.deepEqual(filter, { referrer: "dealer-1" });
      return { sort: async () => [{ referralId: "REF-1" }] };
    };
    for (const body of [
      { category: "Invalid", referredName: "Name", referredMobile: "123" },
      { category: "Painter", referredName: "  ", referredMobile: "123" },
    ]) {
      const res = response();
      await createReferral({ user: { userId: "dealer-1" }, body }, res);
      assert.equal(res.code, 400);
    }
    const created = response();
    await createReferral({ user: { userId: "dealer-1" }, body: { category: "Painter", referredName: "Name", referredMobile: "123" } }, created);
    assert.equal(created.code, 201);
    assert.equal(created.body.referral.referrer, "dealer-1");
    const list = response();
    await getDealerReferrals({ user: { userId: "dealer-1" } }, list);
    assert.equal(list.body.referrals.length, 1);
    const invalid = response();
    await getReferralDetails({ user: { userId: "dealer-1" }, params: { id: "invalid" } }, invalid);
    assert.equal(invalid.code, 400);
  } finally {
    DealerReferral.create = originals.create;
    DealerReferral.find = originals.find;
  }
});
