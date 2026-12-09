import assert from "node:assert/strict";
import test from "node:test";
import { isStandardSalesInvoiceRule } from "../src/lib/accounting-rule-validation";

const standardLines = [
  { chartAccountId: "receivable", direction: "debit", amountBasis: "invoice_gross" },
  { chartAccountId: "sales", direction: "credit", amountBasis: "invoice_net" },
  { chartAccountId: "vat", direction: "credit", amountBasis: "invoice_tax" },
];

test("accepts the standard three-line sales invoice rule", () => {
  assert.equal(isStandardSalesInvoiceRule(standardLines), true);
});

test("rejects a sales rule that changes direction, omits a basis, or reuses an account", () => {
  assert.equal(isStandardSalesInvoiceRule(standardLines.slice(0, 2)), false);
  assert.equal(isStandardSalesInvoiceRule([
    ...standardLines.slice(0, 2),
    { ...standardLines[2]!, direction: "debit" },
  ]), false);
  assert.equal(isStandardSalesInvoiceRule([
    standardLines[0]!,
    standardLines[1]!,
    { ...standardLines[2]!, chartAccountId: "sales" },
  ]), false);
});
