import assert from "node:assert/strict";
import test from "node:test";
import { isGuardedLiveSalesRule } from "../src/lib/accounting-live-rule-guard";

const accountCodeById = new Map([
  ["receivable", "120"],
  ["sales", "600"],
  ["vat", "391"],
]);
const validLines = [
  { chartAccountId: "receivable", direction: "debit", amountBasis: "invoice_gross" },
  { chartAccountId: "sales", direction: "credit", amountBasis: "invoice_net" },
  { chartAccountId: "vat", direction: "credit", amountBasis: "invoice_tax" },
];

test("Live accepts only the balanced domestic sales template with auto-post off", () => {
  assert.equal(isGuardedLiveSalesRule("sales_invoice_issued", false, validLines, accountCodeById), true);
});

test("Live rejects automatic posting, other events, and non-template account mappings", () => {
  assert.equal(isGuardedLiveSalesRule("sales_invoice_issued", true, validLines, accountCodeById), false);
  assert.equal(isGuardedLiveSalesRule("purchase_invoice_received", false, validLines, accountCodeById), false);
  assert.equal(isGuardedLiveSalesRule("sales_invoice_issued", false, [
    ...validLines.slice(0, 2),
    { chartAccountId: "vat", direction: "debit", amountBasis: "invoice_tax" },
  ], accountCodeById), false);
});

test("Live rejects missing, duplicate, or unknown accounts", () => {
  assert.equal(isGuardedLiveSalesRule("sales_invoice_issued", false, validLines.slice(0, 2), accountCodeById), false);
  assert.equal(isGuardedLiveSalesRule("sales_invoice_issued", false, [
    validLines[0],
    validLines[1],
    { chartAccountId: "receivable", direction: "credit", amountBasis: "invoice_tax" },
  ], accountCodeById), false);
  assert.equal(isGuardedLiveSalesRule("sales_invoice_issued", false, [
    ...validLines.slice(0, 2),
    { chartAccountId: "unknown", direction: "credit", amountBasis: "invoice_tax" },
  ], accountCodeById), false);
});
