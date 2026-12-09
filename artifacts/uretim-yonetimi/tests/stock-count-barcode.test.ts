import assert from "node:assert/strict";
import test from "node:test";
import { matchAppendedStockCardBarcode, matchStockCardByBarcode, normalizeScannerValue } from "../src/lib/stock-count-barcode";

const cards = [
  { id: "1", code: "STK-01", barcode: "8690000000012" },
  { id: "2", code: "STK-02", barcode: null },
];

test("matches only a saved barcode and trims scanner whitespace", () => {
  assert.equal(matchStockCardByBarcode(cards, " 8690000000012\r\n")?.id, "1");
});

test("matches the stock code only when the stock card barcode field is blank", () => {
  assert.equal(matchStockCardByBarcode(cards, "STK-02")?.id, "2");
  assert.equal(matchStockCardByBarcode(cards, "STK-01"), null);
  assert.equal(matchStockCardByBarcode(cards, "missing"), null);
  assert.equal(matchStockCardByBarcode(cards, "   "), null);
});

test("normalizes scanner asterisks and dash variants when matching blank-barcode stock codes", () => {
  const testCards = [{ id: "mam", code: "TST-MAM-0001", barcode: null }];

  assert.equal(matchStockCardByBarcode(testCards, "TST*MAM*0001")?.id, "mam");
  assert.equal(matchStockCardByBarcode(testCards, "tst‑mam–0001")?.id, "mam");
  assert.equal(matchStockCardByBarcode(testCards, "TST*MAM*0002"), null);
});

test("normalizes scanner search input so asterisk-substituted stock codes remain searchable", () => {
  assert.equal(normalizeScannerValue(" tst*mam*0002 "), "TST-MAM-0002");
  assert.equal(normalizeScannerValue("tst‑mam–0002"), "TST-MAM-0002");
});

test("normalizes scanner punctuation when matching a saved barcode", () => {
  const testCards = [{ id: "mam", code: "TST-MAM-0002", barcode: "TST-MAM-0002" }];

  assert.equal(matchStockCardByBarcode(testCards, "TST*MAM*0002")?.id, "mam");
});

test("does not choose a card when scanner normalization makes saved barcodes ambiguous", () => {
  const testCards = [
    { id: "hyphen", code: "A-B-1234", barcode: "A-B-1234" },
    { id: "asterisk", code: "A*B*1234", barcode: "A*B*1234" },
  ];

  assert.equal(matchStockCardByBarcode(testCards, "A*B*1234")?.id, "asterisk");
  assert.equal(matchStockCardByBarcode(testCards, "A‑B‑1234"), null);
});

test("detects a saved barcode typed after a counted quantity", () => {
  assert.deepEqual(matchAppendedStockCardBarcode(cards, "128690000000012"), {
    card: cards[0],
    quantityValue: "12",
    scannedValue: "8690000000012",
  });
});

test("detects a saved stock barcode appended after a quantity despite scanner punctuation substitutions", () => {
  const testCards = [{ id: "mam", code: "TST-MAM-0002", barcode: "TST-MAM-0002" }];

  assert.deepEqual(matchAppendedStockCardBarcode(testCards, "12TST*MAM*0002"), {
    card: testCards[0],
    quantityValue: "12",
    scannedValue: "TST-MAM-0002",
  });
});

test("detects a stock code appended after a counted quantity when no barcode is saved", () => {
  assert.deepEqual(matchAppendedStockCardBarcode(cards, "12STK-02"), {
    card: cards[1],
    quantityValue: "12",
    scannedValue: "STK-02",
  });
});

test("detects an appended stock code with scanner punctuation substitutions", () => {
  const testCards = [{ id: "mam", code: "TST-MAM-0001", barcode: null }];

  assert.deepEqual(matchAppendedStockCardBarcode(testCards, "12TST*MAM*0001"), {
    card: testCards[0],
    quantityValue: "12",
    scannedValue: "TST-MAM-0001",
  });
});

test("does not treat a short numeric quantity as an appended barcode", () => {
  assert.equal(matchAppendedStockCardBarcode(cards, "123456"), null);
});
