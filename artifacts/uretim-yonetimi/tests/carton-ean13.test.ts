import assert from "node:assert/strict";
import test from "node:test";
import {
  ean13FromPrefix,
  ean13Svg,
  isValidEan13,
} from "../src/lib/ean13";
import {
  chooseShipmentBarcodeScan,
  extractCartonBarcode,
} from "../src/pages/shipment-barcode-scanning";

test("EAN-13 matches the standard sample and generates an SVG barcode", () => {
  const ean = ean13FromPrefix("400638133393");
  assert.equal(ean, "4006381333931");
  assert.equal(isValidEan13(ean), true);
  assert.match(ean13Svg(ean), /viewBox="0 0 117 64"/);
});

test("shipment scanner accepts EAN-13 and AIM-prefixed EAN-13 values", () => {
  assert.equal(extractCartonBarcode("4006381333931"), "4006381333931");
  assert.equal(extractCartonBarcode("]E04006381333931"), "4006381333931");
});

test("camera scan prefers a matching product barcode over an EAN carton code", () => {
  assert.equal(
    chooseShipmentBarcodeScan(["4006381333931"], ["4006381333931"]),
    "4006381333931",
  );
});
