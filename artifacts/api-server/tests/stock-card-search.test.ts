import assert from "node:assert/strict";
import test from "node:test";
import {
  hasStockCardScannerSubstitution,
  normalizeStockCardSearchValue,
} from "../src/lib/stock-card-search";

test("normalizes scanner asterisks to stock-code hyphens", () => {
  assert.equal(normalizeStockCardSearchValue(" TST*HAM*0002 "), "TST-HAM-0002");
  assert.equal(hasStockCardScannerSubstitution("TST*HAM*0002"), true);
});

test("normalizes alternate Unicode dash characters", () => {
  assert.equal(normalizeStockCardSearchValue("tst‑ham–0002"), "TST-HAM-0002");
  assert.equal(hasStockCardScannerSubstitution("tst‑ham–0002"), true);
});

test("does not classify an ordinary hyphenated code as a scanner substitution", () => {
  assert.equal(normalizeStockCardSearchValue("tst-ham-0002"), "TST-HAM-0002");
  assert.equal(hasStockCardScannerSubstitution("TST-HAM-0002"), false);
});
