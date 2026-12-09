import assert from "node:assert/strict";
import test from "node:test";
import { getAccountCodeSuggestion, isSupplierCompatibleAccountType, validateAccountCodes } from "../src/lib/account-codes";

test("suggests separate THP and warehouse codes for suppliers", () => {
  assert.deepEqual(getAccountCodeSuggestion("supplier", []), {
    accountingCode: "320.01.001",
    warehouseCode: "TED-1001",
  });
});

test("suggests separate THP and warehouse codes for customers", () => {
  assert.deepEqual(getAccountCodeSuggestion("customer", []), {
    accountingCode: "120.01.001",
    warehouseCode: "MUS-1001",
  });
});

test("suggests a 320 THP code and a separate TAS operational code for subcontractors", () => {
  assert.deepEqual(getAccountCodeSuggestion("subcontractor", [
    { accountingCode: "320.01.004", warehouseCode: "TED-1009" },
    { accountingCode: "320.02.015", warehouseCode: "TAS-1003" },
  ]), {
    accountingCode: "320.01.005",
    warehouseCode: "TAS-1004",
  });
});

test("subcontractors remain eligible for supplier workflows without becoming supplier accounts", () => {
  assert.equal(isSupplierCompatibleAccountType("subcontractor"), true);
  assert.equal(isSupplierCompatibleAccountType("supplier"), true);
  assert.equal(isSupplierCompatibleAccountType("customer"), false);
});

test("increments each code family from its own highest existing value", () => {
  assert.deepEqual(getAccountCodeSuggestion("supplier", [
    { accountingCode: "320.01.004", warehouseCode: "TED-1002" },
    { accountingCode: "320.02.080", warehouseCode: "MUS-9000" },
    { accountingCode: "not-a-code", warehouseCode: "TED-1007" },
  ]), {
    accountingCode: "320.01.005",
    warehouseCode: "TED-1008",
  });
});

test("validates that account code prefixes match the account type", () => {
  assert.equal(validateAccountCodes("supplier", "320.01.001", "TED-1001"), undefined);
  assert.equal(validateAccountCodes("customer", "120.01.001", "MUS-1001"), undefined);
  assert.equal(validateAccountCodes("subcontractor", "320.01.001", "TAS-1001"), undefined);
  assert.match(validateAccountCodes("supplier", "120.01.001", "TED-1001") ?? "", /320/);
  assert.match(validateAccountCodes("customer", "120.01.001", "TED-1001") ?? "", /MUS/);
});
