import { useRef, useState } from "react";
import ExcelJS from "exceljs";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

export type ExcelImportRecord<T> = { rowNumber: number; value: T };
export type ExcelTemplateSheet = {
  name: string;
  headers: string[];
  example?: Array<string | number | boolean | null>;
};
export type ExcelParseResult<T> = {
  records: ExcelImportRecord<T>[];
  errors: string[];
};

export type ExcelImportPanelProps<T> = {
  title: string;
  description: string;
  fileName: string;
  testId: string;
  sheets: ExcelTemplateSheet[];
  existingKeys: string[];
  getKey: (value: T) => string;
  parseWorkbook: (workbook: ExcelJS.Workbook) => Promise<ExcelParseResult<T>> | ExcelParseResult<T>;
  importRecord: (value: T) => Promise<void>;
  onImported: () => Promise<unknown> | void;
  disabled?: boolean;
};

export function normalizeExcelHeader(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function excelCellText(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    const cell = value as { text?: unknown; result?: unknown; richText?: Array<{ text?: unknown }> };
    if (Array.isArray(cell.richText)) return cell.richText.map((part) => String(part.text ?? "")).join("").trim();
    if (cell.result !== undefined) return excelCellText(cell.result);
    if (cell.text !== undefined) return String(cell.text).trim();
  }
  return String(value).trim();
}

export function excelCellNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = excelCellText(value).replace(/\s/g, "");
  if (!text) return null;
  const comma = text.lastIndexOf(",");
  const dot = text.lastIndexOf(".");
  let normalized = text;
  if (comma >= 0 && dot >= 0) {
    const decimal = comma > dot ? "," : ".";
    normalized = text.replace(decimal === "," ? /\./g : /,/g, "").replace(decimal, ".");
  } else if (comma >= 0) {
    normalized = text.replace(/\./g, "").replace(",", ".");
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function getExcelRows(
  workbook: ExcelJS.Workbook,
  sheetName: string,
): Array<{ rowNumber: number; values: Record<string, unknown> }> {
  const worksheet = workbook.getWorksheet(sheetName);
  if (!worksheet) throw new Error(`Dosyada “${sheetName}” sayfası bulunamadı.`);
  const headers = worksheet.getRow(1).values as unknown[];
  const keys = headers.slice(1).map(normalizeExcelHeader);
  if (!keys.length || keys.some((key) => !key)) {
    throw new Error(`“${sheetName}” sayfasında ilk satıra sütun başlıklarını ekleyin.`);
  }
  const result: Array<{ rowNumber: number; values: Record<string, unknown> }> = [];
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const values: Record<string, unknown> = {};
    keys.forEach((key, index) => {
      values[key] = row.getCell(index + 1).value;
    });
    if (Object.values(values).some((value) => excelCellText(value) !== "")) {
      result.push({ rowNumber, values });
    }
  });
  return result;
}

export function ExcelImportPanel<T>({
  title,
  description,
  fileName,
  testId,
  sheets,
  existingKeys,
  getKey,
  parseWorkbook,
  importRecord,
  onImported,
  disabled = false,
}: ExcelImportPanelProps<T>) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [records, setRecords] = useState<ExcelImportRecord<T>[]>([]);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [working, setWorking] = useState(false);
  const [fileLabel, setFileLabel] = useState("");

  const existing = new Set(existingKeys.map((key) => normalizeExcelHeader(key)));
  const seen = new Set<string>();
  const newRecords = records.filter(({ value }) => {
    const key = normalizeExcelHeader(getKey(value));
    if (!key || existing.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const skipped = records.length - newRecords.length;

  async function downloadTemplate() {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Üretim Yönetimi";
    for (const sheet of sheets) {
      const worksheet = workbook.addWorksheet(sheet.name);
      worksheet.addRow(sheet.headers);
      if (sheet.example) worksheet.addRow(sheet.example);
      worksheet.getRow(1).font = { bold: true };
      worksheet.views = [{ state: "frozen", ySplit: 1 }];
      worksheet.columns = sheet.headers.map((header) => ({ header, width: Math.max(16, header.length + 3) }));
    }
    const buffer = await workbook.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buffer as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName.endsWith(".xlsx") ? fileName : `${fileName}.xlsx`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function readFile(file?: File) {
    setRecords([]);
    setParseErrors([]);
    setStatus("");
    setFileLabel("");
    if (!file) return;
    if (!file.name.toLocaleLowerCase("tr-TR").endsWith(".xlsx")) {
      setParseErrors(["Lütfen .xlsx biçimindeki Excel dosyasını seçin."]);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setParseErrors(["Dosya 10 MB sınırını aşıyor."]);
      return;
    }
    try {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await file.arrayBuffer());
      const parsed = await parseWorkbook(workbook);
      const totalRows = workbook.worksheets.reduce((sum, sheet) => sum + Math.max(0, sheet.rowCount - 1), 0);
      if (totalRows > 5000) throw new Error("Dosya 5.000 satır sınırını aşıyor.");
      setRecords(parsed.records);
      setParseErrors(parsed.errors);
      setFileLabel(file.name);
      if (!parsed.records.length && !parsed.errors.length) {
        setParseErrors(["Dosyada aktarılabilir satır bulunamadı."]);
      }
    } catch (error) {
      setParseErrors([error instanceof Error ? error.message : "Excel dosyası okunamadı."]);
    }
  }

  async function importRows() {
    if (working || disabled || !newRecords.length) return;
    setWorking(true);
    setStatus("");
    const failures: string[] = [];
    let added = 0;
    try {
      for (const record of newRecords) {
        try {
          await importRecord(record.value);
          added += 1;
        } catch (error) {
          failures.push(`Satır ${record.rowNumber}: ${error instanceof Error ? error.message : "Kayıt eklenemedi."}`);
        }
      }
      try {
        if (added) await onImported();
      } catch {
        failures.push("Kayıtlar eklendi ancak liste yenilenemedi. Sayfayı yenileyip kayıtları kontrol edin.");
      }
      setStatus(
        `${added} kayıt eklendi; ${skipped} mevcut/tekrarlı kayıt atlandı.` +
        (failures.length ? ` ${failures.length} satır eklenemedi veya yenileme hatası oluştu.` : ""),
      );
      setParseErrors((current) => [...current, ...failures].slice(0, 8));
      setRecords([]);
      setFileLabel("");
      if (inputRef.current) inputRef.current.value = "";
    } finally {
      setWorking(false);
    }
  }

  return (
    <section className="mb-3 rounded-lg border border-border bg-card p-3" data-testid={`excel-import-${testId}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 text-xs font-bold"><FileSpreadsheet className="size-3.5 text-emerald-700" />{title}</h3>
          <p className="mt-1 text-[10px] text-muted-foreground">{description}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={disabled || working} onClick={() => void downloadTemplate()} data-testid={`button-excel-template-${testId}`}>
            <Download className="size-3.5" /> Excel şablonu
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={disabled || working} onClick={() => inputRef.current?.click()} data-testid={`button-excel-select-${testId}`}>
            <Upload className="size-3.5" /> Excel seç
          </Button>
          <input ref={inputRef} className="hidden" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={disabled || working} onChange={(event) => { void readFile(event.currentTarget.files?.[0]); }} data-testid={`input-excel-${testId}`} />
        </div>
      </div>
      {fileLabel ? <p className="mt-2 text-[10px] text-muted-foreground">{fileLabel}: {newRecords.length} yeni kayıt, {skipped} atlanacak, {parseErrors.length} hatalı satır.</p> : null}
      {newRecords.length ? <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-2">
        <p className="text-[10px] text-slate-700">Mevcut kayıtlar değiştirilmez; yalnızca yeni kayıtlar eklenir.</p>
        <Button type="button" size="sm" disabled={working || disabled} onClick={() => void importRows()} data-testid={`button-excel-import-${testId}`}>{working ? "Aktarılıyor…" : "Yeni kayıtları aktar"}</Button>
      </div> : null}
      {parseErrors.length ? <ul className="mt-2 space-y-1 text-[10px] text-red-700" role="alert" data-testid={`status-excel-errors-${testId}`}>{parseErrors.slice(0, 8).map((error, index) => <li key={`${index}-${error}`}>{error}</li>)}</ul> : null}
      {status ? <p className="mt-2 text-[10px] text-emerald-800" role="status" data-testid={`status-excel-import-${testId}`}>{status}</p> : null}
    </section>
  );
}
