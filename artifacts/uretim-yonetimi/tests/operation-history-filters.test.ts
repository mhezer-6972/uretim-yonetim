import assert from "node:assert/strict";
import { test } from "node:test";
import { operationHistoryDateBoundary } from "../src/lib/operation-history-filters";

test("partial, malformed and overflowing dates cannot crash the history panel", () => {
  for (const value of ["", "2026", "2026-10", "202026-10-10", "NaN-10-10", "2026-02-30", "2026-13-10", "0000-10-10", "2026-10-00"]) {
    assert.equal(operationHistoryDateBoundary(value, false), undefined, value);
    assert.equal(operationHistoryDateBoundary(value, true), undefined, value);
  }
});

test("calendar date boundaries include the entire end day and handle leap/month/year changes", () => {
  for (const value of ["2026-10-10", "2024-02-29", "2026-12-31"]) {
    const start = operationHistoryDateBoundary(value, false)!;
    const end = operationHistoryDateBoundary(value, true)!;
    assert.ok(Number.isFinite(Date.parse(start)));
    assert.ok(Date.parse(end) > Date.parse(start));
    const next = new Date(end);
    const expected = new Date(`${value}T00:00:00`);
    expected.setDate(expected.getDate() + 1);
    assert.equal(next.getTime(), expected.getTime());
  }
});
