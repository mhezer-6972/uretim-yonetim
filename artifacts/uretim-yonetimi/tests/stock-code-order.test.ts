import assert from "node:assert/strict";
import test from "node:test";
import { compareStockCardsByCode } from "../src/pages/stock-code-order";

test("sorts stock codes in natural ascending order", () => {
  const cards = [
    { id: "4", code: "STK-10" },
    { id: "3", code: "STK-2" },
    { id: "2", code: "STK-01" },
    { id: "1", code: "STK-1" },
  ];

  assert.deepEqual(
    cards.sort(compareStockCardsByCode).map((card) => card.code),
    ["STK-1", "STK-01", "STK-2", "STK-10"],
  );
});

test("uses the id as a stable tie-breaker for equivalent codes", () => {
  const cards = [
    { id: "z-card", code: "abc-1" },
    { id: "a-card", code: "ABC-1" },
  ];

  assert.deepEqual(
    cards.sort(compareStockCardsByCode).map((card) => card.id),
    ["a-card", "z-card"],
  );
});
