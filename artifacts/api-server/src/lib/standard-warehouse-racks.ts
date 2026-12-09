export const STANDARD_RACK_WAREHOUSES = {
  "DP-EMN-01": { name: "Emanet Depo", type: "consignment" },
  "DP-HUR": { name: "Hurda Deposu", type: "scrap" },
  "DP-KAR": { name: "Karantina Deposu", type: "quarantine" },
} as const;

export type StandardRackWarehouseCode = keyof typeof STANDARD_RACK_WAREHOUSES;

export type StandardRackDefinition = {
  code: string;
  name: string;
};

export function buildStandardWarehouseRacks(): StandardRackDefinition[] {
  const racks: StandardRackDefinition[] = [];

  for (let corridor = 1; corridor <= 4; corridor += 1) {
    for (let row = 1; row <= 8; row += 1) {
      for (let level = 1; level <= 4; level += 1) {
        racks.push({
          code: `K${String(corridor).padStart(2, "0")}-S${String(row).padStart(2, "0")}-K${level}`,
          name: `${corridor}. Koridor · ${row}. Sıra · ${level}. Kat`,
        });
      }
    }
  }

  return racks;
}
