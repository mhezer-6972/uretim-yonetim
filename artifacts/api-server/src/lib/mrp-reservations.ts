type SavedRun = {
  orderIds: string[];
  planningStart: string;
  planningEnd: string;
  result: unknown;
};

type PlanningPeriod = { planningStart: string; planningEnd: string };

export function materialKey(name: string, unit: string): string {
  return `${name.trim().toLocaleLowerCase("tr-TR")}|${unit.trim().toLocaleLowerCase("tr-TR")}`;
}

export function stockCardMaterialKey(stockCardId: string): string {
  return `stock-card:${stockCardId}`;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function demand(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function shortageAfterReservations(
  required: number,
  reserved: number,
  available: number,
): number {
  return Math.max(0, required + reserved - available);
}

/**
 * Earlier plans do not consume inventory. Reserve their original demand rather
 * than their displayed shortage or cumulative reservation, which would count
 * the same planned order more than once.
 */
export function reservedNeedsForRuns(
  runs: SavedRun[],
  activeOrderIds: ReadonlySet<string>,
  period: PlanningPeriod,
): { materials: Map<string, number>; capacities: Map<string, number> } {
  const materials = new Map<string, number>();
  const capacities = new Map<string, number>();

  for (const run of runs) {
    if (!run.orderIds.some((id) => activeOrderIds.has(id))) continue;
    const result = run.result;
    if (!record(result) || !Array.isArray(result.materials) || !Array.isArray(result.capacities)) {
      throw new Error("Kaydedilmiş MRP planı okunamadı; yeni plan hesaplanamaz.");
    }
    for (const item of result.materials) {
      if (!record(item) || typeof item.materialName !== "string" ||
          typeof item.unit !== "string" || !demand(item.requiredQuantity)) {
        throw new Error("Kaydedilmiş MRP malzeme ihtiyacı geçersiz.");
      }
      const key = typeof item.stockCardId === "string"
        ? stockCardMaterialKey(item.stockCardId)
        : materialKey(item.materialName, item.unit);
      materials.set(key, (materials.get(key) ?? 0) + item.requiredQuantity);
    }

    // The saved plan has an interval total, not daily assignments. Counting the
    // full load on any overlap is conservative: it cannot claim free capacity
    // that may already be committed to a previous plan.
    if (run.planningStart > period.planningEnd || run.planningEnd < period.planningStart) continue;
    for (const item of result.capacities) {
      if (!record(item) || typeof item.stationId !== "string" ||
          !demand(item.requiredMinutes)) {
        throw new Error("Kaydedilmiş MRP kapasite ihtiyacı geçersiz.");
      }
      capacities.set(
        item.stationId,
        (capacities.get(item.stationId) ?? 0) + item.requiredMinutes,
      );
    }
  }

  return { materials, capacities };
}