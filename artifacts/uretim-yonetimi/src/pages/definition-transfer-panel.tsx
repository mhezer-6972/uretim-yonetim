import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, Upload } from "lucide-react";
import {
  getGetProductionConfigurationQueryKey,
  useCreateProductionShift,
  useCreateProductionStation,
  type ProductionShift,
  type ProductionStation,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import {
  createDefinitionTransferProgress,
  getPendingDefinitions,
  importPendingDefinitions,
  parseDefinitionTransferJSON,
  type DefinitionTransfer,
  transferSchema,
} from "./definition-transfer-policy";
import {
  errorMessage,
  ManufacturingPanel,
  PanelHeading,
} from "./manufacturing-ui";

export function DefinitionTransferPanel({
  stations,
  shifts,
  disabled = false,
}: {
  stations: ProductionStation[];
  shifts: ProductionShift[];
  disabled?: boolean;
}) {
  const client = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const createStation = useCreateProductionStation();
  const createShift = useCreateProductionShift();
  const transferProgress = useRef(createDefinitionTransferProgress());
  const [payload, setPayload] = useState<DefinitionTransfer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const pending = payload
    ? getPendingDefinitions(payload, { stations, shifts }, transferProgress.current)
    : { stations: [], shifts: [], skippedStations: 0, skippedShifts: 0 };

  function exportDefinitions() {
    setError("");
    setNotice("");
    const data: DefinitionTransfer = {
      format: "uretim-tanimlari",
      version: 1,
      stations: stations.map(({ code, name, description, active }) => ({
        code,
        name,
        description: description ?? null,
        active,
      })),
      shifts: shifts.map(({ code, name, startTime, endTime, breakMinutes, workingDays }) => ({
        code: code ?? "",
        name,
        startTime,
        endTime,
        breakMinutes,
        workingDays,
      })),
    };
    const parsed = transferSchema.safeParse(data);
    if (!parsed.success) {
      setError("Dışa aktarılamadı. Kod atanmamış veya geçersiz vardiya bilgisi varsa önce vardiyayı düzenleyin.");
      return;
    }
    const blob = new Blob([JSON.stringify(parsed.data, null, 2)], { type: "application/json" });
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = "uretim-tanimlari.json";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 0);
    setNotice(`${stations.length} istasyon ve ${shifts.length} vardiya dışa aktarıldı. Kapasite ve MRP bakiyeleri bu dosyaya dahil değildir.`);
  }

  async function readImportFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    setPayload(null);
    setError("");
    setNotice("");
    if (!file) return;
    if (file.size > 1_000_000) {
      setError("Dosya 1 MB sınırını aşıyor.");
      return;
    }
    try {
      const parsed = parseDefinitionTransferJSON(await file.text());
      if (!parsed.ok) {
        if (parsed.reason === "json") {
          setError("JSON dosyası okunamadı. Dosyanın bozulmadığını kontrol edin.");
          return;
        }
        if (parsed.reason === "duplicates") {
          setError(parsed.message ?? "Dosyada yinelenen istasyon veya vardiya bulunuyor.");
          return;
        }
        if (parsed.reason === "empty") {
          setError("Dosyada aktarılacak istasyon veya vardiya bulunmuyor.");
          return;
        }
        setError("Dosya biçimi geçersiz. Üretim Tanımları sayfasından alınan JSON dosyasını seçin.");
        return;
      }
      setPayload(parsed.payload);
    } catch {
      setError("JSON dosyası okunamadı. Dosyanın bozulmadığını kontrol edin.");
    }
  }

  async function importDefinitions() {
    if (!payload || disabled || busy) return;
    if (!pending.stations.length && !pending.shifts.length) {
      setNotice("Yeni kayıt yok. Eşleşen canlı kayıtlar değiştirilmeden korundu.");
      setPayload(null);
      return;
    }
    const confirmed = window.confirm(
      `${pending.stations.length} istasyon ve ${pending.shifts.length} vardiya eklenecek. ` +
      `${pending.skippedStations + pending.skippedShifts} mevcut kayıt korunup atlanacak. Devam edilsin mi?`,
    );
    if (!confirmed) return;

    setBusy(true);
    setError("");
    setNotice("");
    let addedStations = 0;
    let addedShifts = 0;
    try {
      const added = await importPendingDefinitions(
        payload,
        { stations, shifts },
        transferProgress.current,
        (station) => createStation.mutateAsync({ data: station }),
        (shift) => createShift.mutateAsync({ data: shift }),
        (kind) => {
          if (kind === "station") addedStations += 1;
          else addedShifts += 1;
        },
      );
      addedStations = added.addedStations;
      addedShifts = added.addedShifts;
      await client.invalidateQueries({ queryKey: getGetProductionConfigurationQueryKey() });
      setPayload(null);
      setNotice(`${addedStations} istasyon ve ${addedShifts} vardiya eklendi. Mevcut kayıtlar değiştirilmedi.`);
    } catch (reason) {
      await client.invalidateQueries({ queryKey: getGetProductionConfigurationQueryKey() });
      setError(`Aktarım kısmen tamamlandı: ${addedStations} istasyon, ${addedShifts} vardiya eklendi. ${errorMessage(reason)} Dosyayı yeniden seçerseniz mevcut kayıtlar atlanır.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ManufacturingPanel className="mb-3">
      <PanelHeading
        title="İstasyon ve vardiya aktarımı"
        detail="Önce development'da JSON'u dışa aktarın, sonra yayımlanan production sayfasında içe aktarın. Kapasite ve MRP bakiyeleri bu dosyada yer almaz."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={exportDefinitions} disabled={disabled || busy || (!stations.length && !shifts.length)} data-testid="button-export-production-definitions">
              <Download className="size-3.5" /> Dışa aktar
            </Button>
            <Button size="sm" onClick={() => fileInput.current?.click()} disabled={disabled || busy} data-testid="button-select-production-definitions-import">
              <Upload className="size-3.5" /> JSON içe aktar
            </Button>
            <input
              ref={fileInput}
              className="hidden"
              type="file"
              accept=".json,application/json"
              onChange={(event) => void readImportFile(event)}
              data-testid="input-production-definitions-import"
            />
          </div>
        }
      />
      {payload ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-slate-50/70 px-4 py-3">
          <p className="text-xs text-muted-foreground" data-testid="text-production-definition-import-preview">
            <strong className="text-foreground">{pending.stations.length}</strong> istasyon ve{" "}
            <strong className="text-foreground">{pending.shifts.length}</strong> vardiya eklenecek.
            {" "}{pending.skippedStations + pending.skippedShifts} eşleşen kayıt değiştirilmeyecek.
          </p>
          <Button size="sm" onClick={() => void importDefinitions()} disabled={disabled || busy} data-testid="button-import-production-definitions">
            {busy ? "Aktarılıyor…" : "Eksik kayıtları ekle"}
          </Button>
        </div>
      ) : null}
      {error ? <p className="border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800" role="alert" data-testid="status-definition-transfer-error">{error}</p> : null}
      {notice ? <p className="border-t border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800" role="status" data-testid="status-definition-transfer">{notice}</p> : null}
    </ManufacturingPanel>
  );
}