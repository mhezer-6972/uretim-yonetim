import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import {
  parseAccountWorkbook,
  parseMrpRecipeWorkbook,
  parseProductionDefinitionWorkbook,
  parseStockCardWorkbook,
} from "../src/pages/excel-import-policy";

test("cari Excel satırlarını müşteri/tedarikçi/taşeron API alanlarına dönüştürür", () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Cari Hesaplar");
  sheet.addRow(["Hesap türü", "Cari kodu", "Unvan", "E-posta", "Aktif"]);
  sheet.addRow(["tedarikçi", "TED-01", "Örnek tedarikçi", "satinalma@example.test", "Evet"]);
  sheet.addRow(["Taşeron", "TAS-01", "Örnek taşeron", "", "Evet"]);

  const parsed = parseAccountWorkbook(workbook);
  assert.equal(parsed.errors.length, 0);
  assert.deepEqual(parsed.records[0]?.value, {
    type: "supplier",
    code: "TED-01",
    name: "Örnek tedarikçi",
    email: "satinalma@example.test",
    phone: null,
    taxNumber: null,
    taxOffice: null,
    address: null,
    notes: null,
    active: true,
  });
  assert.equal(parsed.records[1]?.value.type, "subcontractor");
});

test("stok kartı Excel miktarlarını, ürün türünü ve seri takibini tanır", () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Stok Kartları");
  sheet.addRow(["Stok kodu", "Stok adı", "Ana birim", "Koli adedi", "Ürün tipi", "Takip yöntemi", "Minimum miktar", "Alış fiyatı", "Satış fiyatı", "KDV oranı"]);
  sheet.addRow(["STK-01", "Yarı mamul", "M2", 1, "Yarı Mamül", "serial", "2,5", 0, 10, 20]);

  const parsed = parseStockCardWorkbook(workbook);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.records[0]?.value.productKind, "semi_finished");
  assert.equal(parsed.records[0]?.value.trackingMode, "serial");
  assert.equal(parsed.records[0]?.value.minimumQuantity, 2.5);
});

test("production definitions validate stations and normalize shift working days", () => {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("İstasyonlar").addRows([
    ["İstasyon kodu", "İstasyon adı", "Açıklama", "Aktif"],
    ["IST-01", "Laminasyon", "", "Evet"],
  ]);
  workbook.addWorksheet("Vardiyalar").addRows([
    ["Vardiya kodu", "Vardiya adı", "Başlangıç", "Bitiş", "Mola dakikası", "Çalışma günleri"],
    ["GUN", "Gündüz", "08:00", "17:00", 60, "MON,TUE,WED"],
  ]);

  const parsed = parseProductionDefinitionWorkbook(workbook);
  assert.equal(parsed.errors.length, 0);
  assert.deepEqual(parsed.records.map(({ value }) => value.kind), ["station", "shift"]);
  const shift = parsed.records[1]?.value;
  assert.equal(shift?.kind, "shift");
  if (shift?.kind === "shift") assert.deepEqual(shift.data.workingDays, ["mon", "tue", "wed"]);
});

test("MRP recipe requires known stock and station references", () => {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Urunler").addRows([["Ürün stok kodu"], ["FG-01"]]);
  workbook.addWorksheet("Bilesenler").addRows([
    ["Ürün stok kodu", "Malzeme stok kodu", "Malzeme adı", "Birim", "Birim başına miktar", "Fire yüzdesi", "Yarı mamül ürün kodu"],
    ["FG-01", "RAW-01", "Hammadde", "kg", 2, 1, ""],
  ]);
  workbook.addWorksheet("Operasyonlar").addRows([
    ["Ürün stok kodu", "Sıra", "Operasyon adı", "İstasyon kodu", "Hazırlık dakikası", "Birim başına dakika", "Ücret türü"],
    ["FG-01", 1, "Montaj", "IST-01", 5, 2, "normal"],
  ]);
  const parsed = parseMrpRecipeWorkbook(workbook, {
    stockCards: [
      { id: "product-id", code: "FG-01", name: "Mamul", mainUnit: "adet" },
      { id: "material-id", code: "RAW-01", name: "Hammadde", mainUnit: "kg" },
    ],
    recipes: [],
    stations: [{ id: "station-id", code: "IST-01", name: "Montaj", description: null, active: true }],
  });

  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.records[0]?.value.productName, "Mamul");
  assert.equal(parsed.records[0]?.value.components[0]?.stockCardId, "material-id");
  assert.equal(parsed.records[0]?.value.components[0]?.quantityPerUnit, 2);
  assert.equal(parsed.records[0]?.value.operations[0]?.stationId, "station-id");
});
