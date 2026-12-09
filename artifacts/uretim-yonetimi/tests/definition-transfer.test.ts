import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createDefinitionTransferProgress,
  getPendingDefinitions,
  importPendingDefinitions,
  parseDefinitionTransferJSON,
  type DefinitionTransfer,
} from "../src/pages/definition-transfer-policy.ts";

const validTransfer: DefinitionTransfer = {
  format: "uretim-tanimlari",
  version: 1,
  stations: [{ code: "KESIM", name: "Kesim", description: null, active: true }],
  shifts: [{
    code: "GUN",
    name: "Gündüz",
    startTime: "08:00",
    endTime: "16:00",
    breakMinutes: 30,
    workingDays: ["mon", "tue", "wed", "thu", "fri"],
  }],
};

function parseTransfer(value: unknown): ReturnType<typeof parseDefinitionTransferJSON> {
  return parseDefinitionTransferJSON(JSON.stringify(value));
}

function parseValidTransfer(value: unknown): DefinitionTransfer {
  const parsed = parseTransfer(value);
  if (!parsed.ok) throw new Error(`Test fixture was rejected: ${parsed.reason}`);
  return parsed.payload;
}

test("invalid JSON is rejected before any definitions are imported", () => {
  assert.deepEqual(
    parseDefinitionTransferJSON("{not-json"),
    { ok: false, reason: "json" },
  );
});

test("invalid shift codes, weekdays, and out-of-range times are rejected before import", () => {
  const invalidShifts = [
    { ...validTransfer.shifts[0], code: "GUN!" },
    { ...validTransfer.shifts[0], workingDays: ["mon", "funday"] },
    { ...validTransfer.shifts[0], startTime: "24:00" },
    { ...validTransfer.shifts[0], endTime: "12:60" },
  ];

  for (const shift of invalidShifts) {
    const parsed = parseTransfer({ ...validTransfer, shifts: [shift] });
    assert.equal(parsed.ok, false);
    if (!parsed.ok) assert.equal(parsed.reason, "schema");
  }
});

test("a shift with a break as long as its working duration is rejected", () => {
  const parsed = parseTransfer({
    ...validTransfer,
    shifts: [{ ...validTransfer.shifts[0], startTime: "08:00", endTime: "08:30", breakMinutes: 30 }],
  });

  assert.equal(parsed.ok, false);
  if (!parsed.ok) assert.equal(parsed.reason, "schema");
});

test("duplicate rows inside one transfer file are rejected", () => {
  const parsed = parseTransfer({
    ...validTransfer,
    stations: [
      ...validTransfer.stations,
      { ...validTransfer.stations[0], code: "kesım" },
    ],
  });

  assert.deepEqual(parsed, {
    ok: false,
    reason: "duplicates",
    message: "Dosyada kesım istasyon kodu birden fazla kez bulunuyor.",
  });
});

test("re-importing the same file preserves existing records and schedules no duplicates", () => {
  const payload = parseValidTransfer(validTransfer);
  const pending = getPendingDefinitions(payload, {
    stations: payload.stations,
    shifts: payload.shifts,
  }, createDefinitionTransferProgress());

  assert.deepEqual(pending.stations, []);
  assert.deepEqual(pending.shifts, []);
  assert.equal(pending.skippedStations, 1);
  assert.equal(pending.skippedShifts, 1);
});

test("retry after a partial failure schedules only definitions that were not created", async () => {
  const payload = parseValidTransfer({
    ...validTransfer,
    stations: [
      ...validTransfer.stations,
      { code: "BOYA", name: "Boya", description: null, active: true },
    ],
  });
  const progress = createDefinitionTransferProgress();
  const stationCalls: string[] = [];
  const shiftCalls: string[] = [];
  let failBoyaOnce = true;

  await assert.rejects(importPendingDefinitions(
    payload,
    { stations: [], shifts: [] },
    progress,
    async (station) => {
      stationCalls.push(station.code);
      if (station.code === "BOYA" && failBoyaOnce) {
        failBoyaOnce = false;
        throw new Error("temporary failure");
      }
    },
    async (shift) => { shiftCalls.push(shift.code); },
  ), /temporary failure/);

  const retry = await importPendingDefinitions(
    payload,
    { stations: [], shifts: [] },
    progress,
    async (station) => { stationCalls.push(station.code); },
    async (shift) => { shiftCalls.push(shift.code); },
  );

  assert.deepEqual(stationCalls, ["KESIM", "BOYA", "BOYA"]);
  assert.deepEqual(shiftCalls, ["GUN"]);
  assert.deepEqual(retry, { addedStations: 1, addedShifts: 1 });
});