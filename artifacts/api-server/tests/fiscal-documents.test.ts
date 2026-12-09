import assert from "node:assert/strict";
import { test } from "node:test";
import { formatFiscalNumber } from "../src/lib/fiscal-document-numbers";
import { allocateShipmentQuantities, type ShipmentBilling } from "../src/lib/invoice-shipments";

test("invoice and dispatch have separate 16-character annual series", () => {
  assert.equal(formatFiscalNumber("invoice", 2026, 1), "FVS2026000000001");
  assert.equal(formatFiscalNumber("shipment", 2026, 125), "IRS2026000000125");
  assert.equal(formatFiscalNumber("invoice", 2027, 1), "FVS2027000000001");
  assert.equal(formatFiscalNumber("invoice", 2026, 999999999).length, 16);
});

test("out-of-range and fractional sequence/year are rejected, never truncated", () => {
  for (const sequence of [0, -1, 1.5, 1000000000, NaN]) assert.throws(() => formatFiscalNumber("invoice", 2026, sequence));
  for (const year of [0, 10000, 2026.5, NaN]) assert.throws(() => formatFiscalNumber("invoice", year, 1));
});

const billing = (): Map<string, ShipmentBilling> => new Map([
  ["a", { billingStatus: "unbilled", billableItems: [{ stockCardId: "product", stockCode: "P", stockName: "Product", unit: "ADET", remainingQuantity: 6 }] }],
  ["b", { billingStatus: "partially_invoiced", billableItems: [{ stockCardId: "product", stockCode: "P", stockName: "Product", unit: "ADET", remainingQuantity: 4 }] }],
]);

test("one invoice allocates a product across multiple dispatches deterministically", () => {
  assert.deepEqual(allocateShipmentQuantities(["b", "a"], billing(), new Map([["product", 10]])), [
    { shipmentId: "a", stockCardId: "product", quantity: 6 },
    { shipmentId: "b", stockCardId: "product", quantity: 4 },
  ]);
});

test("partial billing consumes only available quantity", () => {
  assert.deepEqual(allocateShipmentQuantities(["a", "b"], billing(), new Map([["product", 8]])), [
    { shipmentId: "a", stockCardId: "product", quantity: 6 },
    { shipmentId: "b", stockCardId: "product", quantity: 2 },
  ]);
});

test("reserved/overbilled quantities, wrong products and empty dispatch references are rejected", () => {
  assert.equal(allocateShipmentQuantities(["a", "b"], billing(), new Map([["product", 10.0001]])), null);
  assert.equal(allocateShipmentQuantities(["a"], billing(), new Map([["other", 1]])), null);
  assert.equal(allocateShipmentQuantities(["a", "b"], billing(), new Map([["product", 2]])), null);
  const reserved = billing();
  reserved.set("a", { billingStatus: "draft", billableItems: [] });
  assert.equal(allocateShipmentQuantities(["a"], reserved, new Map([["product", 1]])), null);
});

test("four-decimal quantities don't over-allocate because of floating point residues", () => {
  const fractional: Map<string, ShipmentBilling> = new Map([
    ["a", { billingStatus: "unbilled", billableItems: [{ stockCardId: "p", stockCode: "P", stockName: "P", unit: "KG", remainingQuantity: 0.1 }] }],
    ["b", { billingStatus: "unbilled", billableItems: [{ stockCardId: "p", stockCode: "P", stockName: "P", unit: "KG", remainingQuantity: 0.2 }] }],
  ]);
  const result = allocateShipmentQuantities(["a", "b"], fractional, new Map([["p", 0.3]]));
  assert.equal(result?.length, 2);
  assert.equal(result?.[0]?.quantity, 0.1);
  assert.equal(result?.[1]?.quantity, 0.2);
});
