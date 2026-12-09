import type {
  AccountInput,
  MrpRecipe,
  MrpRecipeInput,
  OperationDefinition,
  OperationDefinitionInput,
  ProductionStation,
  ProductionShiftInput,
  ProductionStationInput,
  RecipeSummary,
  RecipeInput,
  StockCardInput,
  WorkCenter,
  WarehouseInput,
  Weekday,
} from "@workspace/api-client-react";
import type ExcelJS from "exceljs";
import {
  excelCellNumber,
  excelCellText,
  getExcelRows,
  normalizeExcelHeader,
  type ExcelParseResult,
  type ExcelTemplateSheet,
} from "@/components/excel-import";

const value = (row: Record<string, unknown>, key: string) => excelCellText(row[key]);
const timeValue = (row: Record<string, unknown>, key: string) => {
  const raw = row[key];
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${String(raw.getUTCHours()).padStart(2, "0")}:${String(raw.getUTCMinutes()).padStart(2, "0")}`;
  }
  if (typeof raw === "number" && raw >= 0 && raw < 1) {
    const minutes = Math.round(raw * 24 * 60) % (24 * 60);
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }
  const text = excelCellText(raw);
  const match = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  return match ? `${match[1].padStart(2, "0")}:${match[2]}` : text;
};
const number = (row: Record<string, unknown>, key: string, fallback?: number) => {
  const parsed = excelCellNumber(row[key]);
  if (parsed === null && fallback !== undefined) return fallback;
  return parsed;
};
const optional = (text: string) => text || null;
const active = (text: string) => !["hayir", "hayır", "false", "0", "pasif", "inactive"].includes(normalizeExcelHeader(text));
const rowError = (errors: string[], rowNumber: number, message: string) => errors.push(`Satır ${rowNumber}: ${message}`);
const rowsFrom = (workbook: ExcelJS.Workbook, sheet: string, errors: string[]) => {
  try {
    return getExcelRows(workbook, sheet);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : `“${sheet}” sayfası okunamadı.`);
    return [];
  }
};

export const accountTemplate: ExcelTemplateSheet[] = [{
  name: "Cari Hesaplar",
  headers: ["Hesap türü", "Cari kodu", "Unvan", "E-posta", "Telefon", "Vergi numarası", "Vergi dairesi", "Adres", "Notlar", "Aktif"],
  example: ["customer", "M-001", "Örnek müşteri", "ornek@firma.com", "02120000000", "1234567890", "Merkez", "İstanbul", "", "Evet"],
}];
export const stockCardTemplate: ExcelTemplateSheet[] = [{
  name: "Stok Kartları",
  headers: ["Stok kodu", "Stok adı", "Ana birim", "Koli adedi", "Barkod", "OEM referansı", "Uyumlu marka model", "Ürün tipi", "Takip yöntemi", "Minimum miktar", "Alış fiyatı", "Alış fiyat tarihi", "Satış fiyatı", "Satış fiyat tarihi", "KDV oranı"],
  example: ["STK-001", "Örnek ürün", "ADET", 1, "", "", "", "raw_material", "none", 0, 0, "", 0, "", 20],
}];
export const warehouseTemplate: ExcelTemplateSheet[] = [{
  name: "Depolar",
  headers: ["Depo kodu", "Depo adı", "Depo türü", "Adres"],
  example: ["D-01", "Ana depo", "normal", "İstanbul"],
}];
export const operationTemplate: ExcelTemplateSheet[] = [{
  name: "Operasyonlar",
  headers: ["Operasyon kodu", "Operasyon adı", "Birim", "Sabit maliyet"],
  example: ["OP-01", "Montaj", "adet", 0],
}];
export const productionDefinitionTemplate: ExcelTemplateSheet[] = [
  { name: "İstasyonlar", headers: ["İstasyon kodu", "İstasyon adı", "Açıklama", "Aktif"], example: ["IST-01", "Montaj", "", "Evet"] },
  { name: "Vardiyalar", headers: ["Vardiya kodu", "Vardiya adı", "Başlangıç", "Bitiş", "Mola dakikası", "Çalışma günleri"], example: ["GUN", "Gündüz", "08:00", "17:00", 60, "mon,tue,wed,thu,fri"] },
];
export const stockRecipeTemplate: ExcelTemplateSheet[] = [
  { name: "Receteler", headers: ["Reçete kodu", "Reçete adı", "Ürün stok kodu", "Baz miktar", "Birim", "Fire oranı", "Operasyon maliyeti"], example: ["REC-001", "Örnek reçete", "STK-001", 1, "ADET", 0, 0] },
  { name: "Bilesenler", headers: ["Reçete kodu", "Tür", "Stok kodu", "Alt reçete kodu", "Miktar", "Birim", "Fire oranı", "Birim maliyet"], example: ["REC-001", "material", "HAM-001", "", 1, "ADET", 0, 0] },
  { name: "Operasyonlar", headers: ["Reçete kodu", "Operasyon adı", "İstasyon", "İş merkezi kodu", "Operasyon kodu", "Notlar", "Hazırlık dakikası", "İşlem dakikası"], example: ["REC-001", "Montaj", "Montaj istasyonu", "", "", "", 0, 1] },
];
export const mrpRecipeTemplate: ExcelTemplateSheet[] = [
  { name: "Urunler", headers: ["Ürün stok kodu"], example: ["STK-001"] },
  { name: "Bilesenler", headers: ["Ürün stok kodu", "Malzeme stok kodu", "Malzeme adı", "Birim", "Birim başına miktar", "Fire yüzdesi", "Yarı mamül ürün kodu"], example: ["STK-001", "HAM-001", "Sac Levha", "kg", 1, 0, ""] },
  { name: "Operasyonlar", headers: ["Ürün stok kodu", "Sıra", "Operasyon adı", "İstasyon kodu", "Hazırlık dakikası", "Birim başına dakika", "Ücret türü"], example: ["STK-001", 1, "Montaj", "IST-01", 0, 1, "normal"] },
];

export function parseAccountWorkbook(workbook: ExcelJS.Workbook): ExcelParseResult<AccountInput> {
  const errors: string[] = [];
  const records: ExcelParseResult<AccountInput>["records"] = [];
  for (const row of rowsFrom(workbook, "Cari Hesaplar", errors)) {
    const name = value(row.values, "unvan");
    const type = normalizeExcelHeader(value(row.values, "hesap_turu"));
    const code = value(row.values, "cari_kodu");
    if (!name || !["customer", "supplier", "subcontractor", "musteri", "tedarikci", "tasaron", "taseron", "taşeron"].includes(type)) {
      rowError(errors, row.rowNumber, "Unvan ve hesap türü (customer/supplier/subcontractor) zorunludur.");
      continue;
    }
    records.push({ rowNumber: row.rowNumber, value: {
      type: type === "supplier" || type === "tedarikci"
        ? "supplier"
        : ["subcontractor", "tasaron", "taseron", "taşeron"].includes(type)
          ? "subcontractor"
          : "customer",
      code: optional(code), name, email: optional(value(row.values, "e_posta")),
      phone: optional(value(row.values, "telefon")), taxNumber: optional(value(row.values, "vergi_numarasi")),
      taxOffice: optional(value(row.values, "vergi_dairesi")), address: optional(value(row.values, "adres")),
      notes: optional(value(row.values, "notlar")), active: active(value(row.values, "aktif")),
    } });
  }
  return { records, errors };
}

export function parseStockCardWorkbook(workbook: ExcelJS.Workbook): ExcelParseResult<StockCardInput> {
  const errors: string[] = [];
  const records: ExcelParseResult<StockCardInput>["records"] = [];
  const kinds: Record<string, NonNullable<StockCardInput["productKind"]>> = {
    raw_material: "raw_material", ilk_madde_ve_malzeme: "raw_material", semi_finished: "semi_finished",
    yari_mamul: "semi_finished", finished: "finished", mamul: "finished", consumable: "consumable", tuketim_malzemesi: "consumable",
  };
  const tracking: Record<string, NonNullable<StockCardInput["trackingMode"]>> = { none: "none", lot: "lot", seri: "serial", serial: "serial" };
  for (const row of rowsFrom(workbook, "Stok Kartları", errors)) {
    const code = value(row.values, "stok_kodu");
    const name = value(row.values, "stok_adi");
    const mainUnit = value(row.values, "ana_birim");
    const cartonQuantity = number(row.values, "koli_adedi", 1);
    const minimumQuantity = number(row.values, "minimum_miktar", 0);
    const purchasePrice = number(row.values, "alis_fiyati", 0);
    const salesPrice = number(row.values, "satis_fiyati", 0);
    const vatRate = number(row.values, "kdv_orani", 20);
    if (!code || !name || !mainUnit || cartonQuantity === null || cartonQuantity < 1 || minimumQuantity === null || minimumQuantity < 0 || purchasePrice === null || purchasePrice < 0 || salesPrice === null || salesPrice < 0 || vatRate === null || vatRate < 0 || vatRate > 100) {
      rowError(errors, row.rowNumber, "Kod, ad, ana birim ve geçerli sayısal alanlar zorunludur.");
      continue;
    }
    const kindText = normalizeExcelHeader(value(row.values, "urun_tipi"));
    const trackingText = normalizeExcelHeader(value(row.values, "takip_yontemi") || "none");
    if (kindText && !kinds[kindText]) { rowError(errors, row.rowNumber, "Ürün tipi raw_material, semi_finished, finished veya consumable olmalıdır."); continue; }
    if (!tracking[trackingText]) { rowError(errors, row.rowNumber, "Takip yöntemi none, lot veya serial olmalıdır."); continue; }
    records.push({ rowNumber: row.rowNumber, value: {
      code, name, mainUnit, cartonQuantity, minimumQuantity, purchasePrice, salesPrice, vatRate,
      barcode: optional(value(row.values, "barkod")), oemReference: optional(value(row.values, "oem_referansi")),
      compatibleBrandModel: optional(value(row.values, "uyumlu_marka_model")),
      productKind: kindText ? kinds[kindText] : null, trackingMode: tracking[trackingText],
      purchasePriceDate: optional(value(row.values, "alis_fiyat_tarihi")),
      salesPriceDate: optional(value(row.values, "satis_fiyat_tarihi")),
      group1Id: null, group2Id: null, group3Id: null, group4Id: null, group5Id: null,
    } });
  }
  return { records, errors };
}

export function parseWarehouseWorkbook(workbook: ExcelJS.Workbook): ExcelParseResult<WarehouseInput> {
  const errors: string[] = [];
  const records: ExcelParseResult<WarehouseInput>["records"] = [];
  for (const row of rowsFrom(workbook, "Depolar", errors)) {
    const code = value(row.values, "depo_kodu");
    const name = value(row.values, "depo_adi");
    const type = normalizeExcelHeader(value(row.values, "depo_turu") || "normal");
    if (!code || !name || !["normal", "consignment", "quarantine", "scrap", "emanet", "karantina", "hurda", "normal_depo", "emanet_depo", "karantina_depo", "hurda_depo"].includes(type)) {
      rowError(errors, row.rowNumber, "Depo kodu/adı gerekli; tür normal, consignment, quarantine veya scrap olmalıdır.");
      continue;
    }
    records.push({ rowNumber: row.rowNumber, value: {
      code, name, address: optional(value(row.values, "adres")),
      type: type === "emanet" || type === "emanet_depo" ? "consignment" : type === "karantina" || type === "karantina_depo" ? "quarantine" : type === "hurda" || type === "hurda_depo" ? "scrap" : "normal",
    } });
  }
  return { records, errors };
}

export function parseOperationWorkbook(workbook: ExcelJS.Workbook): ExcelParseResult<OperationDefinitionInput> {
  const errors: string[] = [];
  const records: ExcelParseResult<OperationDefinitionInput>["records"] = [];
  for (const row of rowsFrom(workbook, "Operasyonlar", errors)) {
    const code = value(row.values, "operasyon_kodu");
    const name = value(row.values, "operasyon_adi");
    const unit = value(row.values, "birim") || "adet";
    const fixedCost = number(row.values, "sabit_maliyet", 0);
    if (!code || !name || fixedCost === null || fixedCost < 0) {
      rowError(errors, row.rowNumber, "Operasyon kodu/adı ve sıfır veya daha büyük sabit maliyet gerekli.");
      continue;
    }
    records.push({ rowNumber: row.rowNumber, value: { code, name, unit, fixedCost } });
  }
  return { records, errors };
}

export type ProductionDefinitionImport =
  | { kind: "station"; key: string; data: ProductionStationInput }
  | { kind: "shift"; key: string; data: ProductionShiftInput };

const weekdays = new Set<Weekday>(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);
export function parseProductionDefinitionWorkbook(workbook: ExcelJS.Workbook): ExcelParseResult<ProductionDefinitionImport> {
  const errors: string[] = [];
  const records: ExcelParseResult<ProductionDefinitionImport>["records"] = [];
  for (const row of rowsFrom(workbook, "İstasyonlar", errors)) {
    const code = value(row.values, "istasyon_kodu");
    const name = value(row.values, "istasyon_adi");
    if (!code || !name) { rowError(errors, row.rowNumber, "İstasyon kodu ve adı zorunludur."); continue; }
    records.push({ rowNumber: row.rowNumber, value: { kind: "station", key: `station:${code}`, data: {
      code, name, description: optional(value(row.values, "aciklama")), active: active(value(row.values, "aktif")),
    } } });
  }
  for (const row of rowsFrom(workbook, "Vardiyalar", errors)) {
    const code = value(row.values, "vardiya_kodu");
    const name = value(row.values, "vardiya_adi");
    const startTime = timeValue(row.values, "baslangic");
    const endTime = timeValue(row.values, "bitis");
    const breakMinutes = number(row.values, "mola_dakikasi", 0);
    const workingDays = value(row.values, "calisma_gunleri").split(/[,; ]+/).map((day) => day.toLocaleLowerCase("en-US")).filter(Boolean) as Weekday[];
    if (!code || !name || !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime) || breakMinutes === null || breakMinutes < 0 || !workingDays.length || workingDays.some((day) => !weekdays.has(day))) {
      rowError(errors, row.rowNumber, "Vardiya kodu/adı, HH:MM saatleri, mola ve mon,tue,wed,thu,fri,sat,sun biçiminde çalışma günleri gerekli.");
      continue;
    }
    records.push({ rowNumber: row.rowNumber, value: { kind: "shift", key: `shift:${code}`, data: {
      code, name, startTime, endTime, breakMinutes, workingDays,
    } } });
  }
  return { records, errors };
}

type StockRecipeImportOptions = {
  stockCards: Array<{ id: string; code: string; name?: string }>;
  recipes: Array<Pick<RecipeSummary, "id" | "code" | "productName">>;
  workCenters: WorkCenter[];
  operationDefinitions: OperationDefinition[];
};
export function parseStockRecipeWorkbook(
  workbook: ExcelJS.Workbook,
  options: StockRecipeImportOptions,
): ExcelParseResult<RecipeInput> {
  const errors: string[] = [];
  const records: ExcelParseResult<RecipeInput>["records"] = [];
  const cards = new Map(options.stockCards.map((card) => [normalizeExcelHeader(card.code), card]));
  const liveRecipes = new Map(options.recipes.map((recipe) => [normalizeExcelHeader(recipe.code), recipe]));
  const workCenters = new Map(options.workCenters.map((center) => [normalizeExcelHeader(center.code), center]));
  const operationDefinitions = new Map(options.operationDefinitions.map((operation) => [normalizeExcelHeader(operation.code), operation]));
  const recipes = rowsFrom(workbook, "Receteler", errors);
  const componentRows = rowsFrom(workbook, "Bilesenler", errors);
  const operationRows = rowsFrom(workbook, "Operasyonlar", errors);
  const componentsByCode = new Map<string, RecipeInput["components"]>();
  const operationsByCode = new Map<string, RecipeInput["operations"]>();
  for (const row of componentRows) {
    const code = value(row.values, "recete_kodu");
    const kind = normalizeExcelHeader(value(row.values, "tur") || "material");
    const quantityPerBatch = number(row.values, "miktar");
    const wastePercent = number(row.values, "fire_orani", 0);
    const unitCost = number(row.values, "birim_maliyet", 0);
    const unit = value(row.values, "birim");
    if (!code || quantityPerBatch === null || quantityPerBatch <= 0 || wastePercent === null || wastePercent < 0 || wastePercent > 100 || unitCost === null || unitCost < 0 || !unit) {
      rowError(errors, row.rowNumber, "Bileşen için reçete kodu, pozitif miktar, birim ve geçerli fire/maliyet değerleri gerekli.");
      continue;
    }
    const components = componentsByCode.get(normalizeExcelHeader(code)) ?? [];
    if (kind === "subassembly" || kind === "alt_recete") {
      const child = liveRecipes.get(normalizeExcelHeader(value(row.values, "alt_recete_kodu")));
      if (!child) { rowError(errors, row.rowNumber, "Alt reçete kodu mevcut bir stok reçetesiyle eşleşmiyor; önce alt reçeteyi aktarın."); continue; }
      components.push({ kind: "subassembly", childRecipeId: child.id, quantityPerBatch, unit, wastePercent, unitCost });
    } else {
      const card = cards.get(normalizeExcelHeader(value(row.values, "stok_kodu")));
      if (!card) { rowError(errors, row.rowNumber, "Malzeme stok kodu mevcut bir stok kartıyla eşleşmiyor."); continue; }
      components.push({ kind: "material", stockCardId: card.id, quantityPerBatch, unit, wastePercent, unitCost });
    }
    componentsByCode.set(normalizeExcelHeader(code), components);
  }
  for (const row of operationRows) {
    const code = value(row.values, "recete_kodu");
    const name = value(row.values, "operasyon_adi");
    const setupMinutes = number(row.values, "hazirlik_dakikasi", 0);
    const runMinutes = number(row.values, "islem_dakikasi", 0);
    const workCenterCode = value(row.values, "is_merkezi_kodu");
    const definitionCode = value(row.values, "operasyon_kodu");
    const workCenter = workCenterCode ? workCenters.get(normalizeExcelHeader(workCenterCode)) : undefined;
    const definition = definitionCode ? operationDefinitions.get(normalizeExcelHeader(definitionCode)) : undefined;
    if (!code || !name || setupMinutes === null || setupMinutes < 0 || runMinutes === null || runMinutes < 0 || (workCenterCode && !workCenter) || (definitionCode && !definition)) {
      rowError(errors, row.rowNumber, "Operasyon adı, geçerli süreler ve varsa tanınan iş merkezi/operasyon kodları gerekli.");
      continue;
    }
    const list = operationsByCode.get(normalizeExcelHeader(code)) ?? [];
    list.push({
      name,
      station: optional(value(row.values, "istasyon")),
      workCenterId: workCenter?.id ?? null,
      operationDefinitionId: definition?.id ?? null,
      notes: optional(value(row.values, "notlar")),
      setupMinutes,
      runMinutes,
    });
    operationsByCode.set(normalizeExcelHeader(code), list);
  }
  for (const row of recipes) {
    const code = value(row.values, "recete_kodu");
    const name = value(row.values, "recete_adi");
    const stockCard = cards.get(normalizeExcelHeader(value(row.values, "urun_stok_kodu")));
    const baseQuantity = number(row.values, "baz_miktar");
    const wastePercent = number(row.values, "fire_orani", 0);
    const operationCost = number(row.values, "operasyon_maliyeti", 0);
    const unit = value(row.values, "birim");
    if (!code || !name || !stockCard || baseQuantity === null || baseQuantity <= 0 || !unit || wastePercent === null || wastePercent < 0 || wastePercent > 100 || operationCost === null || operationCost < 0) {
      rowError(errors, row.rowNumber, "Reçete kodu/adı, geçerli ürün stok kodu, baz miktar, birim ve maliyet alanları gerekli.");
      continue;
    }
    const key = normalizeExcelHeader(code);
    records.push({ rowNumber: row.rowNumber, value: {
      code, name, productName: stockCard.name ?? stockCard.code, stockCardId: stockCard.id, baseQuantity, unit, wastePercent, operationCost,
      components: componentsByCode.get(key) ?? [], operations: operationsByCode.get(key) ?? [],
    } });
  }
  return { records, errors };
}

export function parseMrpRecipeWorkbook(
  workbook: ExcelJS.Workbook,
  options: {
    stockCards: Array<{ id: string; code: string; name: string; mainUnit: string }>;
    recipes: MrpRecipe[];
    stations: ProductionStation[];
  },
): ExcelParseResult<MrpRecipeInput> {
  const errors: string[] = [];
  const records: ExcelParseResult<MrpRecipeInput>["records"] = [];
  const cards = new Map(options.stockCards.map((card) => [normalizeExcelHeader(card.code), card]));
  const existingRecipeByProduct = new Map(options.recipes.map((recipe) => [normalizeExcelHeader(recipe.stockCardId ?? recipe.productName), recipe]));
  const stations = new Map(options.stations.map((station) => [normalizeExcelHeader(station.code), station]));
  const productRows = rowsFrom(workbook, "Urunler", errors);
  const componentRows = rowsFrom(workbook, "Bilesenler", errors);
  const operationRows = rowsFrom(workbook, "Operasyonlar", errors);
  const componentsByCode = new Map<string, MrpRecipeInput["components"]>();
  const operationsByCode = new Map<string, MrpRecipeInput["operations"]>();
  for (const row of componentRows) {
    const productCode = value(row.values, "urun_stok_kodu");
    const materialName = value(row.values, "malzeme_adi");
    const unit = value(row.values, "birim");
    const materialCode = value(row.values, "malzeme_stok_kodu");
    const quantityPerUnit = number(row.values, "birim_basina_miktar");
    const scrapPercent = number(row.values, "fire_yuzdesi", 0);
    const childCode = value(row.values, "yari_mamul_urun_kodu");
    const child = childCode ? cards.get(normalizeExcelHeader(childCode)) : undefined;
    const childRecipe = child ? existingRecipeByProduct.get(normalizeExcelHeader(child.id)) : undefined;
    const materialCard = materialCode ? cards.get(normalizeExcelHeader(materialCode)) : undefined;
    const selectedCard = childRecipe ? child : materialCard;
    const expectedName = childRecipe?.productName ?? materialCard?.name;
    const expectedUnit = selectedCard?.mainUnit;
    if (!productCode || !materialName || !unit || quantityPerUnit === null || quantityPerUnit <= 0 || scrapPercent === null || scrapPercent < 0 || scrapPercent > 100 || (childCode && !childRecipe) || (!childCode && !materialCard)) {
      rowError(errors, row.rowNumber, "Bileşen için ürün ve malzeme stok kodları, geçerli ad/birim, pozitif miktar ve fire oranı gerekli; yarı mamül kodu varsa önce MRP reçetesi olmalı.");
      continue;
    }
    if (normalizeExcelHeader(materialName) !== normalizeExcelHeader(expectedName ?? "") || normalizeExcelHeader(unit) !== normalizeExcelHeader(expectedUnit ?? "")) {
      rowError(errors, row.rowNumber, "Malzeme adı ve birimi seçilen stok kartının/yarı mamülün adı ve ana birimiyle eşleşmeli.");
      continue;
    }
    const list = componentsByCode.get(normalizeExcelHeader(productCode)) ?? [];
    list.push({
      materialName: expectedName!,
      unit: expectedUnit!,
      stockCardId: childRecipe ? null : materialCard!.id,
      quantityPerUnit,
      scrapPercent,
      subassemblyRecipeId: childRecipe?.id ?? null,
    });
    componentsByCode.set(normalizeExcelHeader(productCode), list);
  }
  for (const row of operationRows) {
    const productCode = value(row.values, "urun_stok_kodu");
    const sequence = number(row.values, "sira");
    const name = value(row.values, "operasyon_adi");
    const station = stations.get(normalizeExcelHeader(value(row.values, "istasyon_kodu")));
    const setupMinutes = number(row.values, "hazirlik_dakikasi", 0);
    const runMinutesPerUnit = number(row.values, "birim_basina_dakika");
    const wageRateType = normalizeExcelHeader(value(row.values, "ucret_turu") || "normal");
    if (!productCode || sequence === null || !Number.isInteger(sequence) || sequence < 1 || !name || !station || setupMinutes === null || setupMinutes < 0 || runMinutesPerUnit === null || runMinutesPerUnit <= 0 || !["normal", "extra_time", "overtime"].includes(wageRateType)) {
      rowError(errors, row.rowNumber, "Operasyon için ürün kodu, sıra, ad, geçerli istasyon kodu, süre ve ücret türü gerekli.");
      continue;
    }
    const list = operationsByCode.get(normalizeExcelHeader(productCode)) ?? [];
    list.push({ sequence, name, stationId: station.id, setupMinutes, runMinutesPerUnit, wageRateType: wageRateType as MrpRecipeInput["operations"][number]["wageRateType"] });
    operationsByCode.set(normalizeExcelHeader(productCode), list);
  }
  for (const row of productRows) {
    const stockCard = cards.get(normalizeExcelHeader(value(row.values, "urun_stok_kodu")));
    if (!stockCard) { rowError(errors, row.rowNumber, "Ürün stok kodu mevcut bir stok kartıyla eşleşmiyor."); continue; }
    const key = normalizeExcelHeader(stockCard.code);
    const components = componentsByCode.get(key) ?? [];
    const operations = (operationsByCode.get(key) ?? []).sort((a, b) => a.sequence - b.sequence);
    if (!components.length || !operations.length) { rowError(errors, row.rowNumber, "Her MRP reçetesi en az bir bileşen ve bir operasyon içermelidir."); continue; }
    records.push({ rowNumber: row.rowNumber, value: { productName: stockCard.name, stockCardId: stockCard.id, components, operations } });
  }
  return { records, errors };
}
