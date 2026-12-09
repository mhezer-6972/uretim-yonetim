import assert from "node:assert/strict";
import { test } from "node:test";
import { cartonReplacementDecision } from "../src/lib/work-order-carton-mutation-policy.ts";

test("a shipment-linked carton remains locked even when a replacement keeps its quantity", () => {
  assert.equal(
    cartonReplacementDecision({ hasShipmentLink: true, sameQuantity: true }),
    "shipped",
  );
});

test("an unshipped carton with an unchanged quantity does not create a replacement", () => {
  assert.equal(
    cartonReplacementDecision({ hasShipmentLink: false, sameQuantity: true }),
    "unchanged",
  );
});

test("an unshipped carton with a corrected quantity may be replaced", () => {
  assert.equal(
    cartonReplacementDecision({ hasShipmentLink: false, sameQuantity: false }),
    "replace",
  );
});