export const syntheticTestStations = [
  { code: "10.001", name: "Enjeksiyon İstasyonu 1" },
  { code: "20.001", name: "CNC Torna İstasyonu 1" },
  { code: "30.001", name: "Manuel Montaj Masası 1" },
  { code: "40.001", name: "Otomatik Paketleme Hattı 1" },
  { code: "WS-BYA-01", name: "Boya / Kaplama" },
  { code: "WS-BYA-02", name: "Boya / Kaplama" },
  { code: "WS-CNC-01", name: "CNC / Talaşlı İmalat" },
  { code: "WS-CNC-02", name: "CNC / Talaşlı İmalat" },
  { code: "WS-ENJ-01", name: "Enjeksiyon / Döküm" },
  { code: "WS-ENJ-02", name: "Enjeksiyon / Döküm" },
  { code: "WS-KKT-01", name: "Kalite Kontrol Test Alanı" },
  { code: "WS-KKT-02", name: "Kalite Kontrol Test Alanı" },
  { code: "WS-KYN-01", name: "Kaynak / Metal İşleme" },
  { code: "WS-KYN-02", name: "Kaynak / Metal İşleme" },
  { code: "WS-MON-01", name: "Montaj Hattı" },
  { code: "WS-MON-02", name: "Montaj Hattı" },
  { code: "WS-PAK-01", name: "Paketleme / Ambalaj" },
  { code: "WS-PAK-02", name: "Paketleme / Ambalaj" },
] as const;

export const syntheticOperations = [
  { code: "OP-INJ", name: "Enjeksiyon" },
  { code: "OP-CNC", name: "CNC İşleme" },
  { code: "OP-PAINT", name: "Yüzey Kaplama" },
  { code: "OP-WELD", name: "Kaynak" },
  { code: "OP-MANUAL", name: "Manuel Montaj" },
  { code: "OP-ASSEMBLY", name: "Montaj" },
  { code: "OP-QUALITY", name: "Kalite Kontrol" },
  { code: "OP-PACK", name: "Paketleme" },
] as const;

export function hasExistingSyntheticTestData(counts: {
  stockCards: number;
  stockRecipes: number;
  mrpRecipes: number;
}): boolean {
  return counts.stockCards > 0 || counts.stockRecipes > 0 || counts.mrpRecipes > 0;
}

const semiProcessRoutes = [
  { name: "Enjeksiyon", code: "OP-INJ", station: "10.001" },
  { name: "CNC İşleme", code: "OP-CNC", station: "20.001" },
  { name: "Yüzey Kaplama", code: "OP-PAINT", station: "WS-BYA-01" },
  { name: "Kaynak", code: "OP-WELD", station: "WS-KYN-01" },
  { name: "Manuel Montaj", code: "OP-MANUAL", station: "30.001" },
] as const;

function pad(value: number): string {
  return String(value).padStart(4, "0");
}

function rawCode(index: number): string {
  return `TST-HAM-${pad(index)}`;
}

function semiCode(index: number): string {
  return `TST-YRM-${pad(index)}`;
}

function finishedCode(index: number): string {
  return `TST-MAM-${pad(index)}`;
}

export function syntheticStockCards() {
  return [
    ...Array.from({ length: 100 }, (_, offset) => ({
      code: rawCode(offset + 1),
      name: `TEST İlk Madde ve Malzeme ${pad(offset + 1)}`,
      productKind: "raw_material" as const,
    })),
    ...Array.from({ length: 100 }, (_, offset) => ({
      code: semiCode(offset + 1),
      name: `TEST Yarı Mamul ${pad(offset + 1)}`,
      productKind: "semi_finished" as const,
    })),
    ...Array.from({ length: 1000 }, (_, offset) => ({
      code: finishedCode(offset + 1),
      name: `TEST Mamul ${pad(offset + 1)}`,
      productKind: "finished" as const,
    })),
  ].map((card) => ({
    ...card,
    mainUnit: "ADET",
    cartonQuantity: 1,
    barcode: null,
    oemReference: null,
    compatibleBrandModel: null,
    trackingMode: "none" as const,
    minimumQuantity: 0,
    purchasePrice: 0,
    purchasePriceDate: null,
    salesPrice: 0,
    salesPriceDate: null,
    vatRate: 20,
  }));
}

export function stockRecipeRows(
  ownerId: string,
  cardIds: Map<string, string>,
  recipeIds: Map<string, string>,
  operationIds: Map<string, string>,
) {
  const components: Array<Record<string, unknown>> = [];
  const operations: Array<Record<string, unknown>> = [];
  const stationName = new Map<string, string>(
    syntheticTestStations.map((station) => [station.code, station.name]),
  );
  const addRouteOperation = (
    recipeId: string,
    sequence: number,
    operationName: string,
    operationCode: string,
    stationCode: string,
    setupMinutes: number,
    runMinutes: number,
  ) => {
    operations.push({
      ownerId,
      recipeId,
      sequence,
      name: operationName,
      station: `${stationCode} - ${stationName.get(stationCode) ?? stationCode}`,
      workCenterId: null,
      operationDefinitionId: operationIds.get(operationCode) ?? null,
      notes: "Sentetik test rotası",
      setupMinutes,
      runMinutes,
    });
  };

  for (let index = 1; index <= 100; index += 1) {
    const recipeId = recipeIds.get(`TST-REC-YRM-${pad(index)}`);
    if (!recipeId) throw new Error(`Yarı mamul reçetesi eksik: ${pad(index)}`);
    const firstRaw = ((index - 1) % 50) * 2 + 1;
    for (let part = 0; part < 2; part += 1) {
      components.push({
        ownerId,
        recipeId,
        kind: "material",
        materialName: null,
        childRecipeId: null,
        stockCardId: cardIds.get(rawCode(firstRaw + part)),
        quantityPerBatch: part + 1,
        unit: "ADET",
        wastePercent: 0.5,
        unitCost: 0,
        position: part,
      });
    }
    const process = semiProcessRoutes[(index - 1) % semiProcessRoutes.length]!;
    addRouteOperation(recipeId, 1, process.name, process.code, process.station, 5, 2);
    addRouteOperation(recipeId, 2, "Kalite Kontrol", "OP-QUALITY", "WS-KKT-01", 0, 0.5);
  }

  for (let index = 1; index <= 1000; index += 1) {
    const recipeId = recipeIds.get(`TST-REC-MAM-${pad(index)}`);
    const childRecipeId = recipeIds.get(
      `TST-REC-YRM-${pad(((index - 1) % 100) + 1)}`,
    );
    if (!recipeId || !childRecipeId) {
      throw new Error(`Mamul reçete bağlantısı eksik: ${pad(index)}`);
    }
    const rawIndex = ((index + 16) % 100) + 1;
    components.push({
      ownerId,
      recipeId,
      kind: "subassembly",
      materialName: null,
      childRecipeId,
      stockCardId: null,
      quantityPerBatch: 1,
      unit: "ADET",
      wastePercent: 0,
      unitCost: 0,
      position: 0,
    });
    components.push({
      ownerId,
      recipeId,
      kind: "material",
      materialName: null,
      childRecipeId: null,
      stockCardId: cardIds.get(rawCode(rawIndex)),
      quantityPerBatch: 1,
      unit: "ADET",
      wastePercent: 0.5,
      unitCost: 0,
      position: 1,
    });

    const odd = index % 2 === 1;
    addRouteOperation(
      recipeId,
      1,
      "Montaj",
      "OP-ASSEMBLY",
      odd ? "30.001" : "WS-MON-01",
      5,
      1,
    );
    addRouteOperation(
      recipeId,
      2,
      "Kalite Kontrol",
      "OP-QUALITY",
      odd ? "WS-KKT-01" : "WS-KKT-02",
      0,
      0.25,
    );
    addRouteOperation(
      recipeId,
      3,
      "Paketleme",
      "OP-PACK",
      odd ? "40.001" : "WS-PAK-01",
      0,
      0.25,
    );
  }

  return { components, operations };
}

export function mrpRecipeRows(
  recipeIds: Map<string, string>,
  cardIds: Map<string, string>,
  stationIds: Map<string, string>,
) {
  const components: Array<Record<string, unknown>> = [];
  const operations: Array<Record<string, unknown>> = [];
  const addOperation = (
    recipeId: string,
    sequence: number,
    name: string,
    stationCode: string,
    setupMinutes: number,
    runMinutesPerUnit: number,
  ) => {
    const stationId = stationIds.get(stationCode);
    if (!stationId) throw new Error(`MRP istasyonu bulunamadı: ${stationCode}`);
    operations.push({
      recipeId,
      sequence,
      name,
      stationId,
      setupMinutes,
      runMinutesPerUnit,
      wageRateType: "normal" as const,
    });
  };

  for (let index = 1; index <= 100; index += 1) {
    const recipeId = recipeIds.get(semiCode(index));
    if (!recipeId) throw new Error(`MRP yarı mamul reçetesi eksik: ${pad(index)}`);
    const firstRaw = ((index - 1) % 50) * 2 + 1;
    for (let part = 0; part < 2; part += 1) {
      components.push({
        recipeId,
        subassemblyRecipeId: null,
        materialName: `TEST İlk Madde ve Malzeme ${pad(firstRaw + part)}`,
        unit: "ADET",
        quantityPerUnit: part + 1,
        scrapPercent: 0.5,
      });
    }
    const process = semiProcessRoutes[(index - 1) % semiProcessRoutes.length]!;
    addOperation(recipeId, 1, process.name, process.station, 5, 2);
    addOperation(recipeId, 2, "Kalite Kontrol", "WS-KKT-01", 0, 0.5);
  }

  for (let index = 1; index <= 1000; index += 1) {
    const recipeId = recipeIds.get(finishedCode(index));
    const semiIndex = ((index - 1) % 100) + 1;
    const semiRecipeId = recipeIds.get(semiCode(semiIndex));
    if (!recipeId || !semiRecipeId) {
      throw new Error(`MRP mamul reçete bağlantısı eksik: ${pad(index)}`);
    }
    const rawIndex = ((index + 16) % 100) + 1;
    components.push({
      recipeId,
      subassemblyRecipeId: semiRecipeId,
      materialName: `TEST Yarı Mamul ${pad(semiIndex)}`,
      unit: "ADET",
      quantityPerUnit: 1,
      scrapPercent: 0,
    });
    components.push({
      recipeId,
      subassemblyRecipeId: null,
      materialName: `TEST İlk Madde ve Malzeme ${pad(rawIndex)}`,
      unit: "ADET",
      quantityPerUnit: 1,
      scrapPercent: 0.5,
    });

    const odd = index % 2 === 1;
    addOperation(recipeId, 1, "Montaj", odd ? "30.001" : "WS-MON-01", 5, 1);
    addOperation(
      recipeId,
      2,
      "Kalite Kontrol",
      odd ? "WS-KKT-01" : "WS-KKT-02",
      0,
      0.25,
    );
    addOperation(recipeId, 3, "Paketleme", odd ? "40.001" : "WS-PAK-01", 0, 0.25);
  }

  return { components, operations };
}
