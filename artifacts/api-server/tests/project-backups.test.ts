import assert from "node:assert/strict";
import test from "node:test";
import { getIstanbulScheduleSlot } from "../src/lib/project-backups";

test("Istanbul backup schedule recognizes noon and midnight only", () => {
  assert.equal(
    getIstanbulScheduleSlot(new Date("2026-10-17T09:00:00.000Z")),
    "2026-10-17-1200",
  );
  assert.equal(
    getIstanbulScheduleSlot(new Date("2026-10-16T21:00:00.000Z")),
    "2026-10-17-0000",
  );
  assert.equal(
    getIstanbulScheduleSlot(new Date("2026-10-17T08:59:00.000Z")),
    null,
  );
  assert.equal(
    getIstanbulScheduleSlot(new Date("2026-10-17T12:00:00.000Z")),
    null,
  );
});
