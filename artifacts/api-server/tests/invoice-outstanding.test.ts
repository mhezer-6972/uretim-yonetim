import assert from "node:assert/strict";
import { test } from "node:test";
import { invoiceOutstanding } from "../src/lib/invoice-outstanding";

test("freshly issued invoice is fully collectible, not already paid", () => {
  assert.equal(invoiceOutstanding([1200]), 1200);
});
test("partial and full collections reduce the outstanding debt", () => {
  assert.equal(invoiceOutstanding([1200, -200]), 1000);
  assert.equal(invoiceOutstanding([1200, -200, -1000]), 0);
});
test("adjustments, precision and overpayments retain their signed meaning", () => {
  assert.equal(invoiceOutstanding([1200, -100, -200]), 900);
  assert.equal(invoiceOutstanding([0.3, -0.1, -0.2]), 0);
  assert.equal(invoiceOutstanding([1200, -1300]), -100);
  assert.equal(invoiceOutstanding([]), 0);
});
