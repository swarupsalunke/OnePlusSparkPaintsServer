const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const PainterSchemeClaim = require("../models/painter/PainterSchemeClaim");
const Scheme = require("../models/superadmin/schemeModel");

const schemeFields = {
  schemeId: "SCHM-TEST-1",
  schemeName: "Painter scan reward",
  description: "Test claim configuration",
  schemeType: "REWARD",
  applicableTo: "PAINTERS",
  startDate: new Date("2026-06-01T00:00:00.000Z"),
  endDate: new Date("2026-06-30T00:00:00.000Z"),
  scanTarget: 2,
  eligibilityRequirement: "ACTIVE_PAINTER",
  rewardAmount: 25,
};

test("painter scheme model validates complete claim settings", async () => {
  await new Scheme(schemeFields).validate();
});

test("painter reward schemes require a positive reward amount", async () => {
  const scheme = new Scheme({ ...schemeFields, rewardAmount: 0 });

  await assert.rejects(scheme.validate(), /Painter scheme reward amount/);
});

test("discount schemes can use manual entitlement without wallet amount", async () => {
  const scheme = new Scheme({
    ...schemeFields,
    schemeType: "DISCOUNT",
    rewardAmount: undefined,
  });

  await scheme.validate();
});

test("claim records must retain exactly the configured scan target", async () => {
  const claim = new PainterSchemeClaim({
    scheme: new mongoose.Types.ObjectId(),
    painter: new mongoose.Types.ObjectId(),
    claimSequence: 1,
    scanTarget: 2,
    eligibilityRequirement: "ACTIVE_PAINTER",
    validScanCodes: ["CODE-1"],
    rewardType: "POINTS",
    rewardAmount: 25,
    status: "PENDING",
    history: [
      {
        status: "PENDING",
        actor: new mongoose.Types.ObjectId(),
      },
    ],
  });

  await assert.rejects(claim.validate(), /exactly the target number/);
});
