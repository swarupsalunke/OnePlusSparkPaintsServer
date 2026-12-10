const test = require("node:test");
const assert = require("node:assert/strict");
const { canRoleDownloadDocument } = require("../utils/documentAccess");

test("allows a painter to download documents published to painters", () => {
  assert.equal(canRoleDownloadDocument("PAINTER", ["PAINTERS"]), true);
});

test("allows a super admin to download a published document", () => {
  assert.equal(canRoleDownloadDocument("SUPER_ADMIN", ["PAINTERS"]), true);
});

test("does not allow a role to download documents outside its access group", () => {
  assert.equal(canRoleDownloadDocument("PAINTER", ["SALES_TEAM"]), false);
  assert.equal(canRoleDownloadDocument("SALES_EXECUTIVE", ["PAINTERS"]), false);
  assert.equal(canRoleDownloadDocument("SUPER_ADMIN", []), false);
});

test("rejects unknown roles and malformed access lists", () => {
  assert.equal(canRoleDownloadDocument("ACCOUNTANT", ["PAINTERS"]), false);
  assert.equal(canRoleDownloadDocument("PAINTER", null), false);
});
