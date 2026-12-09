import assert from "node:assert/strict";
import test from "node:test";
import {
  ean13CheckDigit,
  ean13FromPrefix,
  incrementEan13Prefix,
} from "../lib/carton-ean13";

test("EAN-13 check digit matches the published example", () => {
  assert.equal(ean13FromPrefix("400638133393"), "4006381333931");
});

test("EAN-13 prefix increments while preserving leading zeroes", () => {
  assert.equal(incrementEan13Prefix("000000000009"), "000000000010");
  assert.equal(incrementEan13Prefix("999999999999"), null);
});

test("EAN-13 check digit rejects values that are not twelve digits", () => {
  assert.throws(() => ean13CheckDigit("123"), /12 rakam/);
});
