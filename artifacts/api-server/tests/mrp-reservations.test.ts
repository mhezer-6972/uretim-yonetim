import assert from "node:assert/strict";
import { test } from "node:test";
import {
  materialKey,
  reservedNeedsForRuns,
  shortageAfterReservations,
  stockCardMaterialKey,
} from "../src/lib/mrp-reservations.ts";

const earlierRun = {
  orderIds: ["first-order"],
  planningStart: "2026-10-05",
  planningEnd: "2026-10-09",
  result: {
    materials: [{ materialName: "Sac Levha", unit: "adet", requiredQuantity: 10 }],
    capacities: [{ stationId: "station-1", requiredMinutes: 300 }],
  },
};

test("a separate order cannot reuse material reserved by an active saved plan", () => {
  const reserved = reservedNeedsForRuns(
    [earlierRun],
    new Set(["first-order"]),
    { planningStart: "2026-10-12", planningEnd: "2026-10-16" },
  );
  const committed = reserved.materials.get(materialKey("sac levha", "Adet")) ?? 0;
  assert.equal(committed, 10);
  assert.equal(shortageAfterReservations(10, committed, 10), 10);
  assert.equal(reserved.capacities.size, 0);
});

test("an overlapping order cannot reuse station minutes committed to an earlier plan", () => {
  const reserved = reservedNeedsForRuns(
    [earlierRun],
    new Set(["first-order"]),
    { planningStart: "2026-10-08", planningEnd: "2026-10-15" },
  );
  const committed = reserved.capacities.get("station-1") ?? 0;
  assert.equal(committed, 300);
  assert.equal(shortageAfterReservations(300, committed, 300), 300);
});

test("a completed order releases its reservation", () => {
  const reserved = reservedNeedsForRuns(
    [earlierRun],
    new Set<string>(),
    { planningStart: "2026-10-08", planningEnd: "2026-10-15" },
  );
  assert.equal(reserved.materials.size, 0);
  assert.equal(reserved.capacities.size, 0);
});

test("a later snapshot reserves only its own demand, never its earlier-plan column", () => {
  const laterRun = {
    ...earlierRun,
    orderIds: ["second-order"],
    result: {
      materials: [{
        materialName: "Sac Levha",
        unit: "adet",
        requiredQuantity: 10,
        reservedQuantity: 10,
      }],
      capacities: [{
        stationId: "station-1",
        requiredMinutes: 300,
        reservedMinutes: 300,
      }],
    },
  };
  const reserved = reservedNeedsForRuns(
    [earlierRun, laterRun],
    new Set(["first-order", "second-order"]),
    { planningStart: "2026-10-08", planningEnd: "2026-10-15" },
  );
  assert.equal(reserved.materials.get(materialKey("Sac Levha", "adet")), 20);
  assert.equal(reserved.capacities.get("station-1"), 600);
});

test("new MRP plans reserve by stock card instead of merging same-name materials", () => {
  const run = {
    ...earlierRun,
    result: {
      materials: [
        { stockCardId: "card-a", materialName: "Sac", unit: "kg", requiredQuantity: 4 },
        { stockCardId: "card-b", materialName: "Sac", unit: "kg", requiredQuantity: 7 },
      ],
      capacities: [],
    },
  };
  const reserved = reservedNeedsForRuns(
    [run],
    new Set(["first-order"]),
    { planningStart: "2026-10-12", planningEnd: "2026-10-16" },
  );

  assert.equal(reserved.materials.get(stockCardMaterialKey("card-a")), 4);
  assert.equal(reserved.materials.get(stockCardMaterialKey("card-b")), 7);
});

test("a malformed saved plan fails instead of understating demand", () => {
  assert.throws(
    () => reservedNeedsForRuns(
      [{ ...earlierRun, result: { materials: [], capacities: [{ stationId: "station-1", requiredMinutes: -20 }] } }],
      new Set(["first-order"]),
      { planningStart: "2026-10-08", planningEnd: "2026-10-15" },
    ),
    /kapasite ihtiyacı geçersiz/,
  );
});