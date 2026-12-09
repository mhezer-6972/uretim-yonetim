import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Boxes,
  Plus,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  Warehouse,
  X,
} from "lucide-react";
import {
  getGetReportsQueryKey,
  getGetStockBalancesQueryKey,
  getGetStockCountsQueryKey,
  getGetStockMovementsQueryKey,
  getGetStockLocationBalancesQueryKey,
  getGetStockTracesQueryKey,
  getGetStockWarehouseSettingsQueryKey,
  getGetWarehouseStockLocationsQueryKey,
  useCreateStockLocation,
  useCreateStockCount,
  useCreateStockMovement,
  useDeleteStockMovement,
  useDeleteStockLocation,
  useGetStockLocationBalances,
  useGetStockBalances,
  useGetStockCards,
  useGetStockCounts,
  useGetStockMovements,
  useGetStockWarehouseSettings,
  useGetWarehouses,
  useGetWarehouseStockLocations,
  useSeedStandardWarehouseRacks,
  useUpdateStockLocation,
  useUpdateStockMovement,
  type StockCountInput,
  type StockMovement,
  type StockMovementInput,
} from "@workspace/api-client-react";
import { matchAppendedStockCardBarcode, matchStockCardByBarcode, normalizeScannerValue } from "@/lib/stock-count-barcode";
import { calculatePurchaseUnitCost } from "@/lib/purchase-line-cost";
import { createEmptyStockCountLine, ensureNextStockCountLine, type StockCountLineDraft } from "@/lib/stock-count-lines";

type OperationTab = "movements" | "counts" | "locations";
type QuickMovementType = "receipt" | "issue" | "transfer";

const movementLabels = {
  receipt: "Stok girişi",
  issue: "Stok çıkışı",
  transfer: "Depolar arası transfer",
  count_adjustment: "Sayım düzeltmesi",
} as const;

const receiptSourceLabels = {
  purchase_invoice: "Alış faturası",
  production: "Üretim girişi",
  manual: "Diğer stok girişi",
  count_surplus: "Sayım fazlası",
} as const;

function localDate() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

function formatQuantity(value: number) {
  return new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 4 }).format(value);
}

function formatMoney(value: number, maximumFractionDigits = 2) {
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "TRY",
    maximumFractionDigits,
  }).format(value);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("tr-TR").format(new Date(`${value.slice(0, 10)}T00:00:00`));
}

function errorText(error: unknown) {
  if (error && typeof error === "object") {
    if ("data" in error && error.data && typeof error.data === "object" && "error" in error.data) {
      return String(error.data.error);
    }
    if ("message" in error) return String(error.message);
  }
  return "İşlem tamamlanamadı. Lütfen tekrar deneyin.";
}

function Notice({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div role="alert" aria-live="assertive" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      <span>{errorText(error)}</span>
      {retry && <button type="button" onClick={retry} className="inline-flex items-center gap-1 font-semibold underline" data-testid="button-retry-stock-inventory"><RefreshCw className="size-3" /> Yeniden dene</button>}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="stock-field"><span>{label}</span>{children}</label>;
}

function Metric({ icon, label, value, detail, tone = "neutral" }: { icon: ReactNode; label: string; value: string; detail: string; tone?: "neutral" | "warning" | "positive" }) {
  const toneClass = tone === "warning" ? "bg-[#fff8e8] text-[#9a6813]" : tone === "positive" ? "bg-[#eaf7f0] text-[#167847]" : "bg-[#eaf4f7] text-[#217392]";
  return <div className="stock-kpi flex items-center gap-3 rounded-lg px-3.5 py-3" data-testid={`metric-stock-${label.toLocaleLowerCase("tr").split(" ").join("-")}`}>
    <span className={`flex size-8 shrink-0 items-center justify-center rounded-md ${toneClass}`}>{icon}</span>
    <div className="min-w-0"><p className="stock-kpi-label truncate">{label}</p><p className="stock-kpi-value mt-0.5 text-lg font-bold leading-none">{value}</p><p className="mt-1 truncate text-[10px] text-muted-foreground">{detail}</p></div>
  </div>;
}

function Modal({ title, description, onClose, children }: { title: string; description: string; onClose: () => void; children: ReactNode }) {
  const dialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const dialogs = document.querySelectorAll('[role="dialog"]');
      if (event.key === "Escape" && dialogs[dialogs.length - 1] === dialogRef.current) onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);
  return createPortal(
    <div className="stock-modal-shade fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="stock-inventory-dialog-title" aria-describedby="stock-inventory-dialog-description" className="stock-dialog relative z-10 flex max-h-[min(92dvh,860px)] w-full max-w-[720px] flex-col overflow-hidden rounded-xl border border-[#dce5ec] bg-[#fdfefe] shadow-2xl" data-testid="dialog-stock-movement">
        <header className="flex items-start justify-between gap-4 border-b border-[#e7edf1] px-5 py-4 sm:px-6">
          <div><h2 id="stock-inventory-dialog-title" className="font-serif text-lg font-semibold tracking-tight text-[#172a3e]">{title}</h2><p id="stock-inventory-dialog-description" className="mt-1 text-xs text-muted-foreground">{description}</p></div>
          <button type="button" onClick={onClose} aria-label="Kapat" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted" data-testid="button-close-stock-inventory-dialog"><X className="size-4" /></button>
        </header>
        <div className="min-h-0 overflow-y-auto">{children}</div>
      </section>
    </div>,
    document.body,
  );
}

function invalidateInventory(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: getGetReportsQueryKey() }),
    queryClient.invalidateQueries({ queryKey: getGetStockBalancesQueryKey() }),
    queryClient.invalidateQueries({ queryKey: getGetStockMovementsQueryKey() }),
    queryClient.invalidateQueries({ queryKey: getGetStockCountsQueryKey() }),
    queryClient.invalidateQueries({ queryKey: getGetStockLocationBalancesQueryKey() }),
    queryClient.invalidateQueries({ queryKey: getGetStockTracesQueryKey() }),
  ]);
}

function MovementModal({
  onClose,
  initialMovementType = "receipt",
  initialMovement,
}: {
  onClose: () => void;
  initialMovementType?: QuickMovementType;
  initialMovement?: StockMovement;
}) {
  const queryClient = useQueryClient();
  const cards = useGetStockCards();
  const warehouses = useGetWarehouses();
  const create = useCreateStockMovement();
  const update = useUpdateStockMovement();
  const remove = useDeleteStockMovement();
  const editableInitialType = initialMovement?.movementType === "count_adjustment"
    ? initialMovementType
    : initialMovement?.movementType ?? initialMovementType;
  const [movementType, setMovementType] = useState<StockMovementInput["movementType"]>(editableInitialType);
  const [stockCardId, setStockCardId] = useState(initialMovement?.stockCardId ?? "");
  const [warehouseId, setWarehouseId] = useState(initialMovement?.warehouseId ?? "");
  const [targetWarehouseId, setTargetWarehouseId] = useState(initialMovement?.targetWarehouseId ?? "");
  const [locationId, setLocationId] = useState(initialMovement?.locationId ?? "");
  const [targetLocationId, setTargetLocationId] = useState(initialMovement?.targetLocationId ?? "");
  const sourceLocations = useGetWarehouseStockLocations(warehouseId, {
    query: {
      queryKey: getGetWarehouseStockLocationsQueryKey(warehouseId),
      enabled: Boolean(warehouseId),
      staleTime: 0,
      refetchOnMount: "always",
    },
  });
  const warehouseSettings = useGetStockWarehouseSettings(stockCardId, {
    query: {
      queryKey: getGetStockWarehouseSettingsQueryKey(stockCardId),
      enabled: Boolean(stockCardId && warehouseId && movementType === "receipt"),
      refetchOnMount: "always",
    },
  });
  const destinationLocations = useGetWarehouseStockLocations(targetWarehouseId || warehouseId, {
    query: {
      queryKey: getGetWarehouseStockLocationsQueryKey(targetWarehouseId || warehouseId),
      enabled: Boolean(targetWarehouseId || warehouseId),
      staleTime: 0,
      refetchOnMount: "always",
    },
  });
  const [quantity, setQuantity] = useState(initialMovement ? String(initialMovement.quantity) : "");
  const [traceAllocations, setTraceAllocations] = useState<Array<{ identifier: string; quantity: string }>>(
    (initialMovement?.traceAllocations ?? []).map((trace) => ({
      identifier: trace.identifier,
      quantity: String(trace.quantity),
    })),
  );
  const [receiptSource, setReceiptSource] = useState<"purchase_invoice" | "production" | "manual">(
    initialMovement?.receiptSource === "manual" || initialMovement?.receiptSource === "production"
      ? initialMovement.receiptSource
      : "purchase_invoice",
  );
  const [sourceReference, setSourceReference] = useState(initialMovement?.sourceReference ?? "");
  const [unitCost, setUnitCost] = useState(initialMovement?.unitCost === null || initialMovement?.unitCost === undefined ? "" : String(initialMovement.unitCost));
  const [purchaseLineTotal, setPurchaseLineTotal] = useState(() => {
    if (initialMovement?.receiptSource !== "purchase_invoice") return "";
    if (initialMovement.totalCost !== null && initialMovement.totalCost !== undefined) return String(initialMovement.totalCost);
    if (initialMovement.unitCost !== null && initialMovement.unitCost !== undefined) {
      return String(initialMovement.unitCost * initialMovement.quantity);
    }
    return "";
  });
  const [movementDate, setMovementDate] = useState(initialMovement?.movementDate ?? localDate());
  const [notes, setNotes] = useState(initialMovement?.notes ?? "");
  const [error, setError] = useState<unknown>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [barcodeValue, setBarcodeValue] = useState("");
  const [barcodeFeedback, setBarcodeFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const trackedCard = cards.data?.find((card) => card.id === stockCardId);
  const tracked = trackedCard?.trackingMode === "lot" || trackedCard?.trackingMode === "serial";
  const parsedPurchaseUnitCost = purchaseLineTotal.trim() && quantity.trim()
    ? calculatePurchaseUnitCost(Number(purchaseLineTotal), Number(quantity))
    : null;
  const preferredLocationId = warehouseSettings.data?.find((setting) => setting.warehouseId === warehouseId)?.defaultLocationId ?? "";
  const activeSourceLocations = sourceLocations.data?.filter((location) => location.isActive === "active") ?? [];
  const processScannedCard = useCallback((value: string) => {
    const scanned = value.trim();
    if (!scanned) return false;
    if (cards.isLoading || cards.isError || !cards.data) {
      setBarcodeFeedback({ type: "error", message: "Stok kartları henüz yüklenmedi. Yeniden deneyip barkodu okutun." });
      return false;
    }
    const card = matchStockCardByBarcode(cards.data, scanned);
    if (!card) {
      const shownValue = scanned.length > 48 ? `${scanned.slice(0, 48)}…` : scanned;
      setBarcodeFeedback({ type: "error", message: `“${shownValue}” barkodu için tekil bir stok kartı bulunamadı. Barkodun Test ortamındaki stok kartına kayıtlı olduğunu kontrol edin.` });
      return false;
    }
    setStockCardId(card.id);
    setLocationId("");
    setTraceAllocations([]);
    setError(null);
    setBarcodeValue("");
    setBarcodeFeedback({ type: "success", message: `${card.code} · ${card.name} stok kartı seçildi.` });
    window.requestAnimationFrame(() => barcodeInputRef.current?.focus());
    return true;
  }, [cards.data, cards.isError, cards.isLoading]);
  useEffect(() => {
    const scanned = barcodeValue.trim();
    if (!scanned || cards.isLoading || cards.isError || !cards.data || !matchStockCardByBarcode(cards.data, scanned)) return;
    const timeout = window.setTimeout(() => {
      if (barcodeInputRef.current?.value.trim() === scanned) processScannedCard(scanned);
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [barcodeValue, cards.data, cards.isError, cards.isLoading, processScannedCard]);
  const handleBarcodeKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation();
    processScannedCard(barcodeValue);
  };
  useEffect(() => {
    if (initialMovement) return;
    if (movementType !== "receipt" || !stockCardId || !warehouseId || warehouseSettings.isLoading || sourceLocations.isLoading) return;
    const preferredIsActive = preferredLocationId && sourceLocations.data?.some(
      (location) => location.id === preferredLocationId && location.isActive === "active",
    );
    setLocationId(preferredIsActive ? preferredLocationId : "");
  }, [
    initialMovement, movementType, stockCardId, warehouseId, preferredLocationId,
    warehouseSettings.isLoading, sourceLocations.data, sourceLocations.isLoading,
  ]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (movementType === "transfer" && !targetWarehouseId) {
      setError(new Error("Transfer için hedef depo seçin."));
      return;
    }
    const parsedQuantity = Number(quantity);
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
      setError(new Error("Miktar sıfırdan büyük geçerli bir sayı olmalıdır."));
      return;
    }
    const parsedUnitCost = receiptSource === "purchase_invoice"
      ? (purchaseLineTotal.trim() ? calculatePurchaseUnitCost(Number(purchaseLineTotal), parsedQuantity) : null)
      : (unitCost.trim() === "" ? null : Number(unitCost));
    if (
      movementType === "receipt" &&
      (parsedUnitCost === null || !Number.isFinite(parsedUnitCost) || parsedUnitCost < 0)
    ) {
      setError(new Error(receiptSource === "purchase_invoice"
        ? "KDV hariç fatura satır toplamı ve miktar geçerli olmalıdır."
        : "Stok girişi için sıfır veya daha büyük birim maliyet girin."));
      return;
    }
    const nonemptyTraceRows = traceAllocations.filter((trace) => trace.identifier.trim() || trace.quantity !== "");
    if (tracked && nonemptyTraceRows.some((trace) => !trace.identifier.trim() || trace.quantity === "")) {
      setError(new Error("Her parti/seri satırında kimlik ve miktar girin."));
      return;
    }
    if (tracked && movementType === "receipt" && !nonemptyTraceRows.length) {
      setError(new Error("Takipli stok girişi için lot veya seri kimliklerini belirtin."));
      return;
    }
    if (tracked && nonemptyTraceRows.length) {
      const traceTotal = nonemptyTraceRows.reduce((sum, trace) => sum + Number(trace.quantity), 0);
      const duplicateTrace = new Set(nonemptyTraceRows.map((trace) => trace.identifier.trim())).size !== nonemptyTraceRows.length;
      if (
        duplicateTrace ||
        nonemptyTraceRows.some((trace) => !Number.isFinite(Number(trace.quantity)) || Number(trace.quantity) <= 0) ||
        (trackedCard?.trackingMode === "serial" && nonemptyTraceRows.some((trace) => Number(trace.quantity) !== 1)) ||
        Math.round(traceTotal * 10_000) !== Math.round(parsedQuantity * 10_000)
      ) {
        setError(new Error("Lot/seri miktarlarının toplamı hareket miktarına eşit olmalı; her kimlik bir kez girilmeli ve her seri miktarı 1 olmalıdır."));
        return;
      }
    }
    const data: StockMovementInput = {
      stockCardId,
      movementType,
      warehouseId,
      targetWarehouseId: movementType === "transfer" ? targetWarehouseId : null,
      locationId: locationId || null,
      targetLocationId: movementType === "transfer" ? targetLocationId || null : null,
      quantity: parsedQuantity,
      movementDate,
      notes: notes.trim() || null,
      receiptSource: movementType === "receipt" ? receiptSource : null,
      sourceReference: movementType === "receipt" ? sourceReference.trim() || null : null,
      unitCost: movementType === "receipt" ? parsedUnitCost : null,
      traceAllocations: tracked && nonemptyTraceRows.length
        ? nonemptyTraceRows.map((trace) => ({ identifier: trace.identifier.trim(), quantity: Number(trace.quantity) }))
        : undefined,
    };
    try {
      if (initialMovement) {
        await update.mutateAsync({ id: initialMovement.id, data });
      } else {
        await create.mutateAsync({ data });
      }
      await invalidateInventory(queryClient);
      onClose();
    } catch (reason) {
      setError(reason);
    }
  };

  const deleteMovement = async () => {
    if (!initialMovement) return;
    setError(null);
    try {
      await remove.mutateAsync({ id: initialMovement.id });
      await invalidateInventory(queryClient);
      onClose();
    } catch (reason) {
      setError(reason);
      setConfirmDelete(false);
    }
  };

  const saving = create.isPending || update.isPending;
  const loading = cards.isLoading || warehouses.isLoading;
  const queryError = cards.isError ? cards.error
    : warehouses.isError ? warehouses.error
      : sourceLocations.isError ? sourceLocations.error
          : movementType === "receipt" && warehouseSettings.isError ? warehouseSettings.error
        : destinationLocations.isError ? destinationLocations.error : null;
  return (
    <Modal
      title={initialMovement ? "Stok hareketini düzenle" : "Stok hareketi kaydet"}
      description={initialMovement
        ? "Bağımsız kayıtlarda değişiklik depo bakiyesi, iz numaraları ve FIFO maliyetine birlikte uygulanır."
        : "Mal Kabul, üretim, sayım veya sevkiyata bağlı hareketleri ilgili kaynak ekranından kaydedin."}
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-4 p-5 sm:p-6" onKeyDown={(event) => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
      }}>
        {error !== null && <Notice error={error} />}
        {queryError !== null && <Notice error={queryError} retry={() => { void cards.refetch(); void warehouses.refetch(); void sourceLocations.refetch(); void warehouseSettings.refetch(); void destinationLocations.refetch(); }} />}
        {loading ? <div className="skeleton h-24 rounded-md" aria-label="Stok kartları ve depolar yükleniyor" /> : !cards.data?.length || !warehouses.data?.length ? <div className="stock-empty rounded-lg border border-dashed border-[#c9dce7] px-4 py-8 text-center text-xs text-muted-foreground">
          <Boxes className="mx-auto size-7 text-[#8fb0c2]" strokeWidth={1.4} />
          <p className="mt-2 font-semibold text-[#37546a]">{!cards.data?.length ? "Önce stok kartı oluşturun." : "Önce bir depo tanımlayın."}</p>
          <p className="mt-1">Hareket kaydı için en az bir stok kartı ve depo gerekir.</p>
        </div> : <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Hareket türü">
              <select value={movementType} onChange={(event) => { setMovementType(event.target.value as StockMovementInput["movementType"]); setLocationId(""); setTargetLocationId(""); setTraceAllocations([]); }} data-testid="select-stock-movement-type">
                <option value="receipt">Stok girişi</option><option value="issue">Stok çıkışı</option><option value="transfer">Depolar arası transfer</option>
              </select>
            </Field>
            <div className="space-y-3">
              <Field label="Stok kartı barkodu">
                <input
                  ref={barcodeInputRef}
                  autoFocus
                  autoComplete="off"
                  value={barcodeValue}
                  onChange={(event) => { setBarcodeValue(event.target.value); setBarcodeFeedback(null); }}
                  onKeyDown={handleBarcodeKeyDown}
                  placeholder="Barkodu okutun veya yazıp Enter'a basın"
                  disabled={loading || !cards.data?.length}
                  aria-label="Stok kartı barkodu okut"
                  data-testid="input-stock-movement-barcode"
                />
              </Field>
              <Field label="Stok kartı">
                <select required value={stockCardId} onChange={(event) => {
                  const selectedId = event.target.value;
                  setStockCardId(selectedId);
                  setLocationId("");
                  setTraceAllocations([]);
                  setBarcodeFeedback(null);
                }} data-testid="select-stock-movement-card">
                  <option value="">Stok kartı seçin</option>
                  {(cards.data ?? []).map((card) => <option key={card.id} value={card.id}>{card.code} · {card.name}{card.trackingMode === "lot" ? " · lot takibi" : card.trackingMode === "serial" ? " · seri takibi" : ""}</option>)}
                </select>
              </Field>
              {trackedCard && <div className="rounded-md border border-[#dce7ed] bg-[#f5fafb] px-3 py-2" aria-live="polite" data-testid="stock-movement-card-summary">
                <p className="text-[11px] font-semibold text-[#173248]">{trackedCard.code} · {trackedCard.name}</p>
                <p className="mt-0.5 text-[10px] text-[#71889a]">Ana birim: {trackedCard.mainUnit}{trackedCard.barcode ? ` · Barkod: ${trackedCard.barcode}` : ""}{trackedCard.trackingMode === "lot" ? " · Lot takibi" : trackedCard.trackingMode === "serial" ? " · Seri takibi" : ""}</p>
              </div>}
              {barcodeFeedback && <p role={barcodeFeedback.type === "error" ? "alert" : "status"} className={`text-[10px] ${barcodeFeedback.type === "error" ? "text-red-700" : "text-emerald-700"}`} data-testid="stock-movement-barcode-feedback">{barcodeFeedback.message}</p>}
            </div>
          </div>
          {tracked && <div className="space-y-2 rounded-md border border-cyan-200 bg-cyan-50/60 p-3 dark:border-cyan-900 dark:bg-cyan-950/20" data-testid="stock-movement-traces">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-[11px] font-bold text-cyan-950 dark:text-cyan-100">{movementType === "receipt" ? "Giriş lot/seri bilgisi" : "Lot/seri seçimi (isteğe bağlı)"}</p><p className="mt-0.5 text-[10px] text-cyan-900/80 dark:text-cyan-200/80">{movementType === "receipt" ? "Giriş miktarının tamamı iz numaralarına bağlanmalı." : "Boş bırakırsanız sistem mevcut lot/serilerden otomatik tahsis eder."}</p></div>
              <button type="button" onClick={() => setTraceAllocations((current) => [...current, { identifier: "", quantity: trackedCard?.trackingMode === "serial" ? "1" : "" }])} className="stock-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[10px] font-semibold" data-testid="button-add-stock-movement-trace"><Plus className="size-3" /> {trackedCard?.trackingMode === "serial" ? "Seri ekle" : "Lot ekle"}</button>
            </div>
            {traceAllocations.map((trace, index) => <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_140px_auto] sm:items-end">
              <Field label={`${trackedCard?.trackingMode === "serial" ? "Seri" : "Lot"} numarası ${index + 1}`}><input maxLength={120} value={trace.identifier} onChange={(event) => setTraceAllocations((current) => current.map((item, i) => i === index ? { ...item, identifier: event.target.value } : item))} data-testid={`input-stock-movement-trace-id-${index}`} /></Field>
              <Field label="Miktar"><input type="number" min={trackedCard?.trackingMode === "serial" ? "1" : "0.0001"} step={trackedCard?.trackingMode === "serial" ? "1" : "0.0001"} max="9999999999.9999" disabled={trackedCard?.trackingMode === "serial"} value={trace.quantity} onChange={(event) => setTraceAllocations((current) => current.map((item, i) => i === index ? { ...item, quantity: event.target.value } : item))} data-testid={`input-stock-movement-trace-quantity-${index}`} /></Field>
              <button type="button" onClick={() => setTraceAllocations((current) => current.filter((_, i) => i !== index))} aria-label={`Lot/seri satırı ${index + 1} sil`} className="mb-1 rounded-md p-2 text-red-700 hover:bg-red-50"><Trash2 className="size-3.5" /></button>
            </div>)}
          </div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={movementType === "receipt" ? "Giriş deposu" : "Kaynak depo"}>
              <select required value={warehouseId} onChange={(event) => {
                const nextWarehouseId = event.target.value;
                setWarehouseId(nextWarehouseId);
                setLocationId("");
                setTargetLocationId("");
                if (nextWarehouseId) {
                  void queryClient.invalidateQueries({ queryKey: getGetWarehouseStockLocationsQueryKey(nextWarehouseId) });
                }
              }} data-testid="select-stock-movement-warehouse">
                <option value="">Depo seçin</option>
                {(warehouses.data ?? []).map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}
              </select>
            </Field>
            {movementType === "transfer" && <Field label="Hedef depo">
              <select required value={targetWarehouseId} onChange={(event) => { setTargetWarehouseId(event.target.value); setTargetLocationId(""); }} data-testid="select-stock-movement-target">
                <option value="">Depo seçin</option>
                {(warehouses.data ?? []).map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}
              </select>
            </Field>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={movementType === "receipt" ? "Giriş rafı" : "Kaynak raf"}>
              <select value={locationId} onChange={(event) => setLocationId(event.target.value)} disabled={!warehouseId || sourceLocations.isFetching || (movementType === "receipt" && Boolean(stockCardId) && warehouseSettings.isLoading)} data-testid="select-stock-movement-location">
                <option value="">
                  {!warehouseId ? "Önce depo seçin"
                    : sourceLocations.isFetching ? "Raflar yükleniyor…"
                      : sourceLocations.isError ? "Raf listesi alınamadı"
                        : activeSourceLocations.length ? "Rafı belirlenmemiş"
                          : "Etkin raf tanımlanmamış"}
                </option>
                {activeSourceLocations.map((location) => (
                  <option key={location.id} value={location.id}>{location.code} · {location.name}</option>
                ))}
              </select>
              {movementType === "receipt" && preferredLocationId && <span className="mt-1 block text-[10px] text-muted-foreground">Stok kartının bu depo için varsayılan rafı seçildi; bu girişte değiştirebilirsiniz.</span>}
            </Field>
            {movementType === "transfer" && <Field label="Hedef raf">
              <select value={targetLocationId} onChange={(event) => setTargetLocationId(event.target.value)} data-testid="select-stock-movement-target-location">
                <option value="">Rafı belirlenmemiş</option>
                {(destinationLocations.data ?? []).filter((location) => location.isActive === "active").map((location) => (
                  <option key={location.id} value={location.id} disabled={targetWarehouseId === warehouseId && location.id === locationId}>
                    {location.code} · {location.name}
                  </option>
                ))}
              </select>
            </Field>}
          </div>
          {movementType === "transfer" && targetWarehouseId === warehouseId && locationId === targetLocationId && (
            <p className="text-xs text-amber-800">Aynı depo içinde transfer için kaynak ve hedef raf farklı olmalıdır.</p>
          )}
          {movementType === "receipt" && <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Giriş kaynağı">
                <select
                  value={receiptSource}
                  onChange={(event) => setReceiptSource(event.target.value as typeof receiptSource)}
                  data-testid="select-stock-receipt-source"
                >
                  <option value="purchase_invoice">Alış faturası (stok hareketi olarak)</option>
                  <option value="production" disabled={Boolean(initialMovement)}>Üretim girişi</option>
                  <option value="manual">Diğer stok girişi</option>
                </select>
              </Field>
              {receiptSource === "purchase_invoice" ? (
                <Field label="Fatura satır toplamı (₺, KDV hariç)">
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    value={purchaseLineTotal}
                    onChange={(event) => setPurchaseLineTotal(event.target.value)}
                    data-testid="input-stock-movement-purchase-line-total"
                  />
                  <span className="mt-1 block text-[10px] text-muted-foreground">
                    Bu stok kartının alış faturası satır tutarını girin; birim maliyet miktara göre hesaplanır.
                  </span>
                  {purchaseLineTotal.trim() && quantity.trim() && (
                    parsedPurchaseUnitCost === null
                      ? <span className="mt-1 block text-[10px] text-red-700" role="alert">Bu tutar ve miktar için geçerli birim maliyet hesaplanamıyor.</span>
                      : <span className="mt-1 block text-[10px] font-semibold text-[#167847]" data-testid="text-stock-movement-derived-unit-cost">Hesaplanan giriş birim maliyeti: {formatMoney(parsedPurchaseUnitCost, 4)}</span>
                  )}
                </Field>
              ) : (
                <Field label="Birim maliyet (₺)">
                  <input
                    required
                    type="number"
                    min="0"
                    max="9999999999.9999"
                    step="0.0001"
                    value={unitCost}
                    onChange={(event) => setUnitCost(event.target.value)}
                    data-testid="input-stock-movement-unit-cost"
                  />
                </Field>
              )}
            </div>
            <Field label={receiptSource === "purchase_invoice" ? "Fatura numarası (isteğe bağlı referans)" : "Belge / iş emri referansı (isteğe bağlı)"}>
              <input
                maxLength={120}
                value={sourceReference}
                onChange={(event) => setSourceReference(event.target.value)}
                data-testid="input-stock-movement-reference"
              />
            </Field>
            {receiptSource === "purchase_invoice" && <p className="text-[11px] text-muted-foreground">Bu kayıt yalnız stok hareketi ve FIFO maliyet katmanı oluşturur; tedarikçi faturası veya borç kaydı oluşturmaz. Fatura satır toplamı KDV hariç girilir.</p>}
          </>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Miktar">
              <input required type="number" min="0.0001" max="9999999999.9999" step="0.0001" value={quantity} onChange={(event) => setQuantity(event.target.value)} data-testid="input-stock-movement-quantity" />
            </Field>
            <Field label="Hareket tarihi">
              <input required type="date" value={movementDate} onChange={(event) => setMovementDate(event.target.value)} data-testid="input-stock-movement-date" />
            </Field>
          </div>
          <Field label="Açıklama"><textarea maxLength={1000} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="İsteğe bağlı hareket açıklaması" data-testid="input-stock-movement-notes" /></Field>
        </>}
        <footer className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="stock-secondary rounded-md px-4 py-2 text-xs font-semibold">Vazgeç</button>
          {initialMovement && <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            disabled={saving || remove.isPending}
            className="stock-danger mr-auto inline-flex items-center gap-1 rounded-md px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
            data-testid="button-delete-stock-movement"
          >
            <Trash2 className="size-3.5" /> Sil
          </button>}
          <button type="submit" disabled={loading || queryError !== null || saving || remove.isPending || !stockCardId || !warehouseId || !quantity || (movementType === "receipt" && !(receiptSource === "purchase_invoice" ? purchaseLineTotal.trim() : unitCost.trim())) || (tracked && !initialMovement) || !warehouses.data?.length || !cards.data?.length} className="stock-primary rounded-md px-4 py-2 text-xs font-semibold" data-testid="button-save-stock-movement">
            {saving ? "Kaydediliyor…" : initialMovement ? "Değişiklikleri kaydet" : "Hareketi kaydet"}
          </button>
        </footer>
        {confirmDelete && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4" role="alertdialog" aria-label="Stok hareketini sil" data-testid="confirm-delete-stock-movement">
          <p className="text-xs font-bold text-red-900">Bu hareket kalıcı olarak silinecek.</p>
          <p className="mt-1 text-[11px] text-red-800">Depo ve lot/seri bakiyesi ile FIFO maliyet katmanları aynı işlemde geri alınır. Silme işlemi geri alınamaz.</p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={() => setConfirmDelete(false)} disabled={remove.isPending} className="stock-secondary rounded-md px-3 py-2 text-xs font-semibold">Vazgeç</button>
            <button type="button" onClick={() => void deleteMovement()} disabled={remove.isPending} className="rounded-md bg-red-700 px-3 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50" data-testid="button-confirm-delete-stock-movement">
              {remove.isPending ? "Siliniyor…" : "Hareketi sil"}
            </button>
          </div>
        </div>}
      </form>
    </Modal>
  );
}

function MovementsPanel({ initialMovementType }: { initialMovementType?: QuickMovementType }) {
  const [warehouseId, setWarehouseId] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [showForm, setShowForm] = useState(Boolean(initialMovementType));
  const [editingMovement, setEditingMovement] = useState<StockMovement | null>(null);
  const normalizedSearch = normalizeScannerValue(debouncedSearch);
  const warehouses = useGetWarehouses();
  const cards = useGetStockCards();
  const balances = useGetStockBalances({
    ...(warehouseId ? { warehouseId } : {}),
    ...(normalizedSearch ? { search: normalizedSearch } : {}),
  });
  const movements = useGetStockMovements(warehouseId ? { warehouseId } : undefined);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  const cardById = new Map((cards.data ?? []).map((card) => [card.id, card]));
  const warehouseById = new Map((warehouses.data ?? []).map((warehouse) => [warehouse.id, warehouse]));
  const balanceRows = balances.data ?? [];
  const movementRows = movements.data ?? [];
  const visibleMovements = movementRows.filter((movement) => {
    if (!normalizedSearch) return true;
    const card = cardById.get(movement.stockCardId);
    return [
      card?.code,
      card?.name,
      card?.barcode,
      movement.notes,
      movement.sourceReference,
      movement.receiptSource ? receiptSourceLabels[movement.receiptSource] : null,
      movementLabels[movement.movementType],
      movement.movementDate,
    ].some((value) => value && normalizeScannerValue(value).includes(normalizedSearch));
  });
  const lowStockCount = balanceRows.filter((balance) => balance.quantity <= balance.minimumQuantity).length;

  return <div className="stock-inventory space-y-5 p-4 sm:p-5">
    <div className="stock-inventory-toolbar -mx-4 -mt-4 flex flex-col gap-4 border-b border-[#e4edf1] px-4 py-4 sm:-mx-5 sm:-mt-5 sm:flex-row sm:items-end sm:justify-between sm:px-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Depo filtresi">
          <select value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)} data-testid="select-stock-balance-warehouse">
            <option value="">Tüm depolar</option>
            {(warehouses.data ?? []).map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}
          </select>
        </Field>
        <Field label="Stok ara">
          <span className="relative block">
            <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Kod, ad, barkod veya açıklama" aria-label="Stok bakiyesi ve hareketlerinde ara" className="stock-search pl-9" data-testid="input-search-stock-movements" />
          </span>
        </Field>
      </div>
      <button type="button" onClick={() => { setEditingMovement(null); setShowForm(true); }} className="stock-primary inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-4 text-xs font-bold" data-testid="button-new-stock-movement"><Plus className="size-4" /> Yeni stok hareketi</button>
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
      <Metric icon={<Boxes className="size-4" />} label="Depo bakiyesi" value={balances.isLoading ? "…" : balances.isError ? "—" : formatQuantity(balanceRows.length)} detail={warehouseId ? "Seçili depodaki kart satırı" : "Tüm depo kart satırları"} />
      <Metric icon={<AlertTriangle className="size-4" />} label="Eşik altında" value={balances.isLoading ? "…" : balances.isError ? "—" : formatQuantity(lowStockCount)} detail="Minimum miktar veya altı" tone={lowStockCount ? "warning" : "positive"} />
      <Metric icon={<CheckCircle2 className="size-4" />} label="Kayıtlı hareket" value={movements.isLoading ? "…" : movements.isError ? "—" : formatQuantity(movementRows.length)} detail="Stok hareketi kaydı" tone="positive" />
    </div>
    {(warehouses.isError || cards.isError || balances.isError || movements.isError) && <Notice error={warehouses.error ?? cards.error ?? balances.error ?? movements.error} retry={() => { void warehouses.refetch(); void cards.refetch(); void balances.refetch(); void movements.refetch(); }} />}

       <section className="overflow-hidden rounded-lg border border-[#dce7ed] bg-white shadow-[0_2px_8px_rgba(19,40,61,.03)]">
      <div className="border-b border-border px-4 py-4"><h2 className="stock-section-heading text-sm font-bold">Depo bakiyeleri</h2><p className="stock-section-note mt-1 text-xs">Giriş, çıkış, transfer ve sayım düzeltmelerinden hesaplanan mevcut miktarlar ve FIFO değeri.</p></div>
      {balanceRows.some((balance) => balance.valuationIsEstimated) && <p className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-[11px] text-amber-900">Tahmini açılış değeri kalan stok var. Yeni girişler kendi maliyetiyle FIFO katmanı oluşturur; geçmiş bakiyeler ilk maliyetlendirmede stok kartının güncel alış fiyatını kullanır.</p>}
      {balances.isLoading ? <div className="space-y-2 p-4"><div className="skeleton h-10 rounded-md" /><div className="skeleton h-10 rounded-md" /></div>
         : !balances.data?.length ? <p className="px-4 py-8 text-center text-xs text-muted-foreground">{debouncedSearch ? "Aramayla eşleşen depo bakiyesi bulunamadı." : "Bu filtrede hareket görmüş stok bulunmuyor. İlk miktarı stok girişiyle kaydedin."}</p>
            : <div className="overflow-x-auto"><table className="stock-table w-full min-w-[940px] border-collapse text-left">
             <thead className="bg-[#f1f5f8] text-[10px] font-bold uppercase tracking-[.1em] text-[#667b8c]"><tr><th className="px-4 py-3">Stok kartı</th><th className="px-4 py-3">Depo</th><th className="px-4 py-3 text-right">Mevcut miktar</th><th className="px-4 py-3 text-right">FIFO değeri</th><th className="px-4 py-3 text-right">Birim maliyet</th><th className="px-4 py-3 text-right">Minimum</th><th className="px-4 py-3 text-right">Yeniden sipariş</th></tr></thead>
            <tbody>{balances.data.map((balance) => <tr key={`${balance.stockCardId}-${balance.warehouseId}`} className="border-t border-[#ecf1f4] text-xs">
              <td className="px-4 py-3"><span className="font-mono text-[10px] font-semibold text-primary">{balance.stockCode}</span><span className="ml-2 font-semibold">{balance.stockName}</span></td>
              <td className="px-4 py-3">{balance.warehouseCode} · {balance.warehouseName}</td>
              <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatQuantity(balance.quantity)} {balance.mainUnit}</td>
               <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatMoney(balance.inventoryValue)}{balance.valuationIsEstimated && <span className="ml-1 text-[9px] font-normal text-amber-800" title="Kalan açılış miktarı güncel alış fiyatıyla tahmin edilmiştir.">tahmini</span>}</td>
               <td className="px-4 py-3 text-right tabular-nums">{balance.averageUnitCost === null ? "—" : formatMoney(balance.averageUnitCost)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{formatQuantity(balance.minimumQuantity)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{balance.reorderQuantity === null ? "—" : formatQuantity(balance.reorderQuantity)}</td>
            </tr>)}</tbody>
          </table></div>}
    </section>

    <section className="overflow-hidden rounded-lg border border-[#dce7ed] bg-white shadow-[0_2px_8px_rgba(19,40,61,.03)]">
      <div className="border-b border-border px-4 py-4"><h2 className="stock-section-heading text-sm font-bold">Hareket geçmişi</h2><p className="stock-section-note mt-1 text-xs">Bağımsız hareketleri seçip düzenleyebilir veya silebilirsiniz. Kaynak belgeye bağlı kayıtlar ilgili ekrandan düzeltilir.</p></div>
      {movements.isLoading ? <div className="space-y-2 p-4"><div className="skeleton h-10 rounded-md" /><div className="skeleton h-10 rounded-md" /></div>
         : !visibleMovements.length ? <p className="px-4 py-8 text-center text-xs text-muted-foreground">{normalizedSearch ? "Aramayla eşleşen hareket bulunamadı." : warehouseId ? "Bu filtrede stok hareketi yok." : "Henüz stok hareketi yok."}</p>
            : <div className="divide-y divide-[#ecf1f4]">{visibleMovements.map((movement) => {
            const card = cardById.get(movement.stockCardId);
            const warehouse = warehouseById.get(movement.warehouseId);
            const target = movement.targetWarehouseId ? warehouseById.get(movement.targetWarehouseId) : null;
            const route = movement.movementType === "transfer" ? `${warehouse?.name ?? "Depo"} → ${target?.name ?? "Depo"}` : warehouse?.name ?? "Depo";
            const sourceShelf = movement.locationName ?? (movement.locationId ? "Bilinmeyen raf" : "Rafı belirlenmemiş");
            const targetShelf = movement.targetLocationName ?? (movement.targetLocationId ? "Bilinmeyen raf" : "Rafı belirlenmemiş");
            const shelfRoute = movement.movementType === "transfer" ? `${sourceShelf} → ${targetShelf}` : sourceShelf;
            const icon = movement.movementType === "receipt" ? <ArrowDownToLine className="size-4" /> : movement.movementType === "issue" ? <ArrowUpFromLine className="size-4" /> : movement.movementType === "transfer" ? <ArrowLeftRight className="size-4" /> : <ClipboardCheck className="size-4" />;
            const displayedQuantity = movement.movementType === "issue" ? -movement.quantity : movement.quantity;
             const sourceLabel = movement.receiptSource ? receiptSourceLabels[movement.receiptSource] : null;
              const displayedReference = movement.sourceReference?.startsWith("work-order-stock:") ? null : movement.sourceReference;
              const editBlocked = movement.movementType === "count_adjustment" ||
                Boolean(movement.stockCountId || movement.shipmentId) ||
                movement.receiptSource === "production" ||
                movement.receiptSource === "count_surplus" ||
                movement.sourceReference?.startsWith("work-order-stock:");
              const editBlockTitle = editBlocked
                ? "Sayım, üretim veya sevkiyata bağlı hareketler kendi kaynak ekranından düzeltilir."
                : "Stok hareketini düzenle";
             return <article key={movement.id} className="stock-movement-row flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs" data-testid={`row-stock-movement-${movement.id}`}>
                <div className="flex min-w-0 items-center gap-3"><span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[#edf5f8] text-primary">{icon}</span><div className="min-w-0"><p className="truncate font-semibold">{card?.code ?? "Stok"} · {card?.name ?? "Kart"}</p><p className="mt-0.5 truncate text-[11px] text-muted-foreground">{movementLabels[movement.movementType]}{sourceLabel ? ` · ${sourceLabel}` : ""} · {route} · Raf: {shelfRoute}{displayedReference ? ` · ${displayedReference}` : ""}{movement.notes ? ` · ${movement.notes}` : ""}</p></div></div>
                <div className="flex shrink-0 items-center gap-3">
                  <div className="text-right"><p className={`font-bold tabular-nums ${displayedQuantity < 0 ? "text-red-700" : "text-[#167847]"}`}>{displayedQuantity > 0 ? "+" : ""}{formatQuantity(displayedQuantity)}</p>{movement.totalCost !== null && <p className="mt-0.5 text-[10px] font-semibold text-[#526b7c]">{formatMoney(movement.totalCost)} FIFO</p>}<p className="mt-0.5 text-[10px] text-muted-foreground">{formatDate(movement.movementDate)}</p></div>
                  <button
                    type="button"
                    title={editBlockTitle}
                    disabled={editBlocked}
                    onClick={() => { setEditingMovement(movement); setShowForm(true); }}
                    className="stock-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-2 text-[10px] font-semibold disabled:cursor-not-allowed disabled:opacity-40"
                    data-testid={`button-edit-stock-movement-${movement.id}`}
                  >
                    <Pencil className="size-3.5" /> Düzenle
                  </button>
                </div>
            </article>;
          })}</div>}
    </section>
    {showForm && <MovementModal
      initialMovementType={initialMovementType}
      initialMovement={editingMovement ?? undefined}
      onClose={() => { setShowForm(false); setEditingMovement(null); }}
    />}
  </div>;
}

function CountsPanel() {
  const queryClient = useQueryClient();
  const warehouses = useGetWarehouses();
  const cards = useGetStockCards();
  const [filterWarehouseId, setFilterWarehouseId] = useState("");
  const [countWarehouseId, setCountWarehouseId] = useState("");
  const [countLocationId, setCountLocationId] = useState("");
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [countDate, setCountDate] = useState(localDate);
  const [notes, setNotes] = useState("");
  const [barcode, setBarcode] = useState("");
  const [barcodeNotice, setBarcodeNotice] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [lines, setLines] = useState<StockCountLineDraft[]>([createEmptyStockCountLine()]);
  const [error, setError] = useState<unknown>(null);
  const barcodeInput = useRef<HTMLInputElement | null>(null);
  const quantityInputs = useRef<Array<HTMLInputElement | null>>([]);
  const suppressNextQuantityEnter = useRef(false);
  const suppressNextQuantityEnterTimeout = useRef<number | null>(null);
  const create = useCreateStockCount();
  const countLocations = useGetWarehouseStockLocations(countWarehouseId, {
    query: {
      queryKey: getGetWarehouseStockLocationsQueryKey(countWarehouseId),
      enabled: showForm && Boolean(countWarehouseId),
    },
  });
  const balances = useGetStockLocationBalances(
    countWarehouseId ? { warehouseId: countWarehouseId } : undefined,
    {
      query: {
        queryKey: getGetStockLocationBalancesQueryKey(countWarehouseId ? { warehouseId: countWarehouseId } : undefined),
        enabled: showForm && Boolean(countWarehouseId),
      },
    },
  );
  const countCostBalances = useGetStockBalances(
    countWarehouseId ? { warehouseId: countWarehouseId } : undefined,
    {
      query: {
        queryKey: getGetStockBalancesQueryKey(countWarehouseId ? { warehouseId: countWarehouseId } : undefined),
        enabled: showForm && Boolean(countWarehouseId),
      },
    },
  );
  const counts = useGetStockCounts(filterWarehouseId ? { warehouseId: filterWarehouseId } : undefined);
  const balanceByCard = new Map((balances.data ?? [])
    .filter((balance) => balance.locationId === (countLocationId || null))
    .map((balance) => [balance.stockCardId, balance]));
  const costBalanceByCard = new Map((countCostBalances.data ?? [])
    .map((balance) => [balance.stockCardId, balance]));
  const cardsById = new Map((cards.data ?? []).map((card) => [card.id, card]));
  const countRows = counts.data ?? [];
  const normalizedSearch = search.trim().toLocaleLowerCase("tr");
  const visibleCounts = countRows.filter((count) => !normalizedSearch || [
    count.warehouseCode,
    count.warehouseName,
    count.locationName,
    count.notes,
    ...count.items.flatMap((item) => [item.stockCode, item.stockName]),
  ].some((value) => value?.toLocaleLowerCase("tr").includes(normalizedSearch)));
  const countedLines = visibleCounts.reduce((total, count) => total + count.items.length, 0);
  const varianceLines = visibleCounts.reduce((total, count) => total + count.items.filter((item) => item.variance !== 0).length, 0);

  const resetForm = () => {
    if (suppressNextQuantityEnterTimeout.current !== null) {
      window.clearTimeout(suppressNextQuantityEnterTimeout.current);
      suppressNextQuantityEnterTimeout.current = null;
    }
    suppressNextQuantityEnter.current = false;
    setCountDate(localDate());
    setNotes("");
    setCountLocationId("");
    setBarcode("");
    setBarcodeNotice(null);
    setLines([createEmptyStockCountLine()]);
    setError(null);
  };
  const clearSuppressedQuantityEnter = () => {
    suppressNextQuantityEnter.current = false;
    if (suppressNextQuantityEnterTimeout.current !== null) {
      window.clearTimeout(suppressNextQuantityEnterTimeout.current);
      suppressNextQuantityEnterTimeout.current = null;
    }
  };
  const suppressScannerTerminator = () => {
    clearSuppressedQuantityEnter();
    suppressNextQuantityEnter.current = true;
    suppressNextQuantityEnterTimeout.current = window.setTimeout(() => {
      suppressNextQuantityEnter.current = false;
      suppressNextQuantityEnterTimeout.current = null;
    }, 350);
  };
  const processScannedBarcode = useCallback((scannedValue: string): boolean => {
    const scanned = scannedValue.trim();
    if (!scanned) return false;
    setBarcodeNotice(null);
    if (!countWarehouseId) {
      setBarcodeNotice({ type: "error", message: "Barkod okutmaya başlamadan önce sayım deposunu seçin." });
      return false;
    }
    if (cards.isLoading || cards.isError || !cards.data) {
      setBarcodeNotice({ type: "error", message: "Stok kartları yüklenmedi. Yeniden deneyip barkodu okutun." });
      return false;
    }
    const card = matchStockCardByBarcode(cards.data, scanned);
    if (!card) {
      const displayedScan = scanned.length > 48 ? `${scanned.slice(0, 48)}…` : scanned;
      setBarcodeNotice({ type: "error", message: `“${displayedScan}” değeri seçili ortam ve firmanın stok kartlarında bulunamadı. Test tarafında kartın mevcut olduğunu ve barkod alanındaki değerin etiketteki kodla eşleştiğini kontrol edin.` });
      return false;
    }
    const existingIndex = lines.findIndex((line) => line.stockCardId === card.id);
    let targetIndex: number;
    if (existingIndex >= 0) {
      targetIndex = existingIndex;
      setBarcodeNotice({ type: "success", message: `${card.code} · ${card.name} satırı zaten var. Sayılan miktarı kontrol edip güncelleyin.` });
    } else {
      const emptyIndex = lines.findIndex((line) => !line.stockCardId && line.countedQuantity === "");
      if (emptyIndex >= 0) {
        targetIndex = emptyIndex;
        setLines((current) => current.map((line, index) => index === emptyIndex
          ? { ...line, stockCardId: card.id, surplusUnitCost: "", traceAllocations: [] }
          : line));
      } else {
        if (lines.length >= 500) {
          setBarcodeNotice({ type: "error", message: "Bir sayımda en fazla 500 stok kartı sayılabilir." });
          return false;
        }
        targetIndex = lines.length;
        setLines((current) => [...current, { stockCardId: card.id, countedQuantity: "", surplusUnitCost: "", traceAllocations: [] }]);
      }
      setBarcodeNotice({ type: "success", message: `${card.code} · ${card.name} eklendi. Fiziksel miktarı elle girin.` });
    }
    setBarcode("");
    window.requestAnimationFrame(() => {
      const input = quantityInputs.current[targetIndex];
      input?.focus();
      input?.select();
    });
    return true;
  }, [cards.data, cards.isError, cards.isLoading, countWarehouseId, lines]);
  useEffect(() => {
    const scanned = barcode.trim();
    if (!scanned || !countWarehouseId || cards.isLoading || cards.isError || !cards.data) return;
    if (!matchStockCardByBarcode(cards.data, scanned)) return;

    const timeout = window.setTimeout(() => {
      if (barcodeInput.current?.value.trim() !== scanned) return;
      if (processScannedBarcode(scanned)) suppressScannerTerminator();
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [barcode, cards.data, cards.isError, cards.isLoading, countWarehouseId, processScannedBarcode]);
  const addScannedBarcode = () => processScannedBarcode(barcode);
  const handleBarcodeKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation();
    addScannedBarcode();
  };
  const handleCountQuantityKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>, index: number) => {
    if (event.key !== "Enter") {
      if (suppressNextQuantityEnter.current) clearSuppressedQuantityEnter();
      return;
    }
    event.preventDefault();
    event.stopPropagation();

    if (suppressNextQuantityEnter.current) {
      clearSuppressedQuantityEnter();
      return;
    }
    const line = lines[index];
    const quantity = Number(line?.countedQuantity);
    if (!line?.stockCardId || line.countedQuantity === "" || !Number.isFinite(quantity) || quantity < 0) {
      setError(new Error("Yeni barkoda geçmeden önce stok kartı ve sayılan miktarı kontrol edin."));
      return;
    }
    const hasNextEmptyLine = lines.some((item, lineIndex) =>
      lineIndex !== index && !item.stockCardId && item.countedQuantity === "",
    );
    if (!hasNextEmptyLine && lines.length >= 500) {
      setError(new Error("Bir sayımda en fazla 500 stok kartı sayılabilir."));
      return;
    }

    setError(null);
    setLines((current) => ensureNextStockCountLine(current, index));
    window.requestAnimationFrame(() => {
      barcodeInput.current?.focus();
      barcodeInput.current?.select();
    });
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const duplicate = lines.some((line, index) => line.stockCardId && lines.findIndex((other) => other.stockCardId === line.stockCardId) !== index);
    if (duplicate) {
      setError(new Error("Aynı stok kartını sayım listesine birden fazla kez ekleyemezsiniz."));
      return;
    }
    if (lines.some((line) => !line.stockCardId || line.countedQuantity === "")) {
      setError(new Error("Her sayım satırında stok kartı ve sayılan miktar bulunmalıdır."));
      return;
    }
    if (!countWarehouseId) {
      setError(new Error("Sayım için depo seçin."));
      return;
    }
    if (balances.isLoading || balances.isFetching || balances.isError || !balances.data) {
      setError(new Error("Seçili deponun güncel bakiyesi yüklenmedi. Yeniden deneyin."));
      return;
    }
    if (countCostBalances.isLoading || countCostBalances.isFetching || countCostBalances.isError || !countCostBalances.data) {
      setError(new Error("Seçili deponun FIFO maliyeti yüklenmedi. Yeniden deneyin."));
      return;
    }
    if (lines.some((line) => {
      const value = Number(line.countedQuantity);
      const card = cardsById.get(line.stockCardId);
      if (!Number.isFinite(value) || value < 0) return true;
      if (card?.trackingMode !== "lot" && card?.trackingMode !== "serial") return false;
      const traceRows = line.traceAllocations.filter((allocation) => allocation.identifier.trim() && allocation.quantity !== "");
      const traceTotal = traceRows.reduce((sum, allocation) => sum + Number(allocation.quantity), 0);
      const duplicateTrace =
        new Set(traceRows.map((allocation) => allocation.identifier.trim())).size !== traceRows.length;
      return duplicateTrace ||
        (card.trackingMode === "serial" && traceRows.some((allocation) => Number(allocation.quantity) !== 1)) ||
        Math.round(traceTotal * 10_000) !== Math.round(value * 10_000);
    })) {
      setError(new Error("Sayılan miktar sıfır veya daha büyük olmalı. Her lot/seri kimliğini bir kez girin; iz miktarlarının toplamı fiziksel miktarla eşleşmeli ve her seri miktarı 1 olmalıdır."));
      return;
    }
    const missingSurplusCost = lines.some((line) => {
      const systemQuantity = balanceByCard.get(line.stockCardId)?.quantity ?? 0;
      const variance = Number(line.countedQuantity) - systemQuantity;
      const unitCost = line.surplusUnitCost.trim() === "" ? null : Number(line.surplusUnitCost);
      const hasFifoAverage = costBalanceByCard.get(line.stockCardId)?.averageUnitCost != null;
      return variance > 0 && !hasFifoAverage && (unitCost === null || !Number.isFinite(unitCost) || unitCost < 0);
    });
    if (missingSurplusCost) {
      setError(new Error("Seçili depoda FIFO maliyet ortalaması olmayan fazla sayım satırları için birim maliyet girin."));
      return;
    }
    const data: StockCountInput = {
      warehouseId: countWarehouseId,
      locationId: countLocationId || null,
      countDate,
      notes: notes.trim() || null,
      items: lines.map((line) => ({
        stockCardId: line.stockCardId,
        countedQuantity: Number(line.countedQuantity),
        expectedSystemQuantity: balanceByCard.get(line.stockCardId)?.quantity ?? 0,
        surplusUnitCost: Number(line.countedQuantity) > (balanceByCard.get(line.stockCardId)?.quantity ?? 0) &&
          costBalanceByCard.get(line.stockCardId)?.averageUnitCost == null
          ? Number(line.surplusUnitCost)
          : null,
        traceAllocations: line.traceAllocations
          .filter((allocation) => allocation.identifier.trim() && allocation.quantity !== "")
          .map((allocation) => ({
            identifier: allocation.identifier.trim(),
            quantity: Number(allocation.quantity),
          })),
      })),
    };
    try {
      await create.mutateAsync({ data });
      await invalidateInventory(queryClient);
      setShowForm(false);
      resetForm();
    } catch (reason) {
      setError(reason);
    }
  };

  return <div className="stock-inventory space-y-5 p-4 sm:p-5">
    <div className="stock-inventory-toolbar -mx-4 -mt-4 flex flex-col gap-4 border-b border-[#e4edf1] px-4 py-4 sm:-mx-5 sm:-mt-5 sm:flex-row sm:items-end sm:justify-between sm:px-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Depo filtresi">
          <select value={filterWarehouseId} onChange={(event) => setFilterWarehouseId(event.target.value)} data-testid="select-stock-count-warehouse-filter">
            <option value="">Tüm depolar</option>
            {(warehouses.data ?? []).map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}
          </select>
        </Field>
        <Field label="Sayım geçmişinde ara">
          <span className="relative block">
            <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Stok kodu, ad veya açıklama" aria-label="Stok sayımlarında ara" className="stock-search pl-9" data-testid="input-search-stock-counts" />
          </span>
        </Field>
      </div>
      <button type="button" onClick={() => { resetForm(); setCountWarehouseId(filterWarehouseId); setShowForm(true); }} className="stock-primary inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-4 text-xs font-bold" data-testid="button-new-stock-count"><Plus className="size-4" /> Yeni stok sayımı</button>
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
      <Metric icon={<ClipboardCheck className="size-4" />} label="Tamamlanan sayım" value={counts.isLoading ? "…" : counts.isError ? "—" : formatQuantity(visibleCounts.length)} detail="Kayıtlı depo sayımı" tone="positive" />
      <Metric icon={<Warehouse className="size-4" />} label="Sayım satırı" value={counts.isLoading ? "…" : counts.isError ? "—" : formatQuantity(countedLines)} detail="Sistem ile karşılaştırılan" />
      <Metric icon={<AlertTriangle className="size-4" />} label="Fark bulunan" value={counts.isLoading ? "…" : counts.isError ? "—" : formatQuantity(varianceLines)} detail="Düzeltme hareketi işlendi" tone={varianceLines ? "warning" : "positive"} />
    </div>
     {(warehouses.isError || cards.isError || counts.isError) && <Notice error={warehouses.error ?? cards.error ?? counts.error} retry={() => { void warehouses.refetch(); void cards.refetch(); void counts.refetch(); }} />}

    <section className="overflow-hidden rounded-lg border border-[#dce7ed] bg-white shadow-[0_2px_8px_rgba(19,40,61,.03)]">
      <div className="border-b border-border px-4 py-4"><h2 className="stock-section-heading text-sm font-bold">Tamamlanan sayımlar</h2><p className="stock-section-note mt-1 text-xs">Sayım, kayıt anındaki sistem miktarıyla karşılaştırılır ve fark stok hareketine eklenir.</p></div>
       {counts.isLoading ? <div className="space-y-2 p-4"><div className="skeleton h-10 rounded-md" /><div className="skeleton h-10 rounded-md" /></div>
         : !visibleCounts.length ? <p className="px-4 py-8 text-center text-xs text-muted-foreground">{normalizedSearch ? "Aramayla eşleşen sayım bulunamadı." : "Bu filtrede tamamlanmış sayım yok."}</p>
            : <div className="divide-y divide-[#ecf1f4]">{visibleCounts.map((count) => {
            const varianceCount = count.items.filter((item) => item.variance !== 0).length;
             return <details key={count.id} className="stock-count group" data-testid={`row-stock-count-${count.id}`}>
               <summary className="stock-count-summary flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-[#f8fbfc]">
                <span><strong>{count.warehouseCode} · {count.warehouseName}</strong><span className="ml-2 text-muted-foreground">Raf: {count.locationName} · {formatDate(count.countDate)}</span></span>
                <span className="text-muted-foreground">{count.items.length} satır · {varianceCount} fark</span>
              </summary>
              {count.notes && <p className="px-4 pb-2 text-[11px] text-muted-foreground">{count.notes}</p>}
              <div className="overflow-x-auto border-t border-[#ecf1f4] bg-[#fbfdfe]">
                <table className="w-full min-w-[560px] text-left text-[11px]">
                  <thead className="text-[10px] uppercase tracking-wide text-muted-foreground"><tr><th className="px-4 py-2">Stok kartı</th><th className="px-4 py-2 text-right">Sistem</th><th className="px-4 py-2 text-right">Sayılan</th><th className="px-4 py-2 text-right">Fark</th></tr></thead>
                  <tbody>{count.items.map((item) => <tr key={item.id} className="border-t border-[#ecf1f4]"><td className="px-4 py-2">{item.stockCode} · {item.stockName}</td><td className="px-4 py-2 text-right tabular-nums">{formatQuantity(item.systemQuantity)} {item.mainUnit}</td><td className="px-4 py-2 text-right tabular-nums">{formatQuantity(item.countedQuantity)}</td><td className={`px-4 py-2 text-right font-semibold tabular-nums ${item.variance < 0 ? "text-red-700" : item.variance > 0 ? "text-[#167847]" : "text-muted-foreground"}`}>{item.variance > 0 ? "+" : ""}{formatQuantity(item.variance)}</td></tr>)}</tbody>
                </table>
              </div>
            </details>;
          })}</div>}
    </section>

    {showForm && <Modal title="Yeni stok sayımı" description="Sayım kaydedilince farklar otomatik stok düzeltme hareketi oluşturur." onClose={() => setShowForm(false)}>
       <form onSubmit={submit} className="space-y-4 p-5 sm:p-6" onKeyDown={(event) => {
         if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
      }}>
        {error !== null && <Notice error={error} />}
         {(warehouses.isError || cards.isError || balances.isError || countCostBalances.isError || countLocations.isError) && <Notice error={warehouses.error ?? cards.error ?? balances.error ?? countCostBalances.error ?? countLocations.error} retry={() => { void warehouses.refetch(); void cards.refetch(); void balances.refetch(); void countCostBalances.refetch(); void countLocations.refetch(); }} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Depo">
            <select required value={countWarehouseId} onChange={(event) => { setCountWarehouseId(event.target.value); setCountLocationId(""); }} data-testid="select-stock-count-warehouse">
              <option value="">Depo seçin</option>
              {(warehouses.data ?? []).map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}
            </select>
          </Field>
          <Field label="Raf">
            <select value={countLocationId} onChange={(event) => setCountLocationId(event.target.value)} data-testid="select-stock-count-location">
              <option value="">Rafı belirlenmemiş</option>
              {(countLocations.data ?? []).filter((location) => location.isActive === "active").map((location) => (
                <option key={location.id} value={location.id}>{location.code} · {location.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Sayım tarihi"><input required type="date" value={countDate} onChange={(event) => setCountDate(event.target.value)} data-testid="input-stock-count-date" /></Field>
        </div>
        <Field label="Açıklama"><input maxLength={1000} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="İsteğe bağlı sayım açıklaması" data-testid="input-stock-count-notes" /></Field>
        <section className="space-y-3 rounded-lg border border-border bg-[#f8fbfc] p-3">
            <div className="flex items-center justify-between gap-2"><div><h3 className="text-xs font-bold">Sayım satırları</h3><p className="mt-1 text-[10px] text-muted-foreground">Fazla miktar otomatik hesaplanır ve mevcut FIFO ortalamasıyla maliyetlenir. Parti/seri takipli ürünlerde fizikselde görülen iz numaralarını da girin.</p></div><button type="button" onClick={() => setLines((current) => [...current, createEmptyStockCountLine()])} disabled={lines.length >= 500} className="stock-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[10px] font-semibold" data-testid="button-add-stock-count-line"><Plus className="size-3" /> Satır ekle</button></div>
           <div className="rounded-md border border-[#dce7ed] bg-white p-3">
             <label className="block">
               <span className="mb-1 block text-[11px] font-semibold text-[#173248]">Barkod okutun</span>
               <span className="flex flex-col gap-2 sm:flex-row">
                  <input ref={barcodeInput} value={barcode} onChange={(event) => { setBarcode(event.target.value); setBarcodeNotice(null); }} onKeyDown={handleBarcodeKeyDown} autoComplete="off" maxLength={120} placeholder="Barkod okuyucuyu kullanın veya kodu yazın" aria-label="Sayım için stok barkodu" data-testid="input-stock-count-barcode" className="stock-search min-w-0 flex-1" />
                 <button type="button" onClick={addScannedBarcode} disabled={!barcode.trim() || cards.isLoading || cards.isError} className="stock-secondary inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold disabled:opacity-50" data-testid="button-add-stock-count-barcode"><Search className="size-3.5" /> Barkodu bul</button>
               </span>
             </label>
              <p className="mt-1.5 text-[10px] leading-4 text-muted-foreground">Önce kayıtlı barkod aranır; barkod alanı boşsa stok kodu kullanılır. Okutucunun `*` veya farklı tire göndermesi de eşleştirilir. Okutucu Enter göndermese de eşleşme otomatik yapılır. Miktarı girip Enter’a basarak sonraki satırın barkod alanına geçin.</p>
             {barcodeNotice && <p role={barcodeNotice.type === "error" ? "alert" : "status"} aria-live="polite" className={`mt-2 text-[10px] font-semibold ${barcodeNotice.type === "error" ? "text-red-700" : "text-emerald-700"}`} data-testid="status-stock-count-barcode">{barcodeNotice.message}</p>}
           </div>
          {lines.map((line, index) => {
            const card = cardsById.get(line.stockCardId);
             const systemQuantity = balanceByCard.get(line.stockCardId)?.quantity ?? 0;
             const costBalance = costBalanceByCard.get(line.stockCardId);
             const fifoUnitCost = costBalance?.averageUnitCost ?? null;
            const trackedCard = card?.trackingMode === "lot" || card?.trackingMode === "serial";
            const variance = line.countedQuantity === "" ? null : Number(line.countedQuantity) - systemQuantity;
            const selectedWarehouse = warehouses.data?.find((warehouse) => warehouse.id === countWarehouseId);
            const selectedLocation = countLocations.data?.find((location) => location.id === countLocationId);
             return <div key={`${index}`} className="space-y-3 rounded-md border border-[#e6edf1] bg-white p-3" data-testid={`stock-count-line-${index}`}>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(190px,1fr)_minmax(160px,1fr)] sm:items-end">
               <Field label={`Stok kartı ${index + 1}`}>
                <select required value={line.stockCardId} onChange={(event) => {
                  setBarcodeNotice(null);
                  setLines((current) => current.map((item, i) => i === index ? { ...item, stockCardId: event.target.value, surplusUnitCost: "", traceAllocations: [] } : item));
                }} data-testid={`select-stock-count-card-${index}`}>
                  <option value="">Stok kartı seçin</option>
                  {(cards.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}{item.trackingMode === "lot" ? " · lot takibi" : item.trackingMode === "serial" ? " · seri takibi" : ""}</option>)}
                </select>
              </Field>
                <div className="min-h-[58px] rounded-md border border-[#dce7ed] bg-[#f5fafb] px-3 py-2" aria-live="polite" data-testid={`stock-count-system-balance-${index}`}>
                  <span className="block text-[9px] font-semibold uppercase tracking-wide text-[#71889a]">Sayım kapsamındaki mevcut miktar</span>
                  <strong className="mt-1 block text-sm tabular-nums text-[#173248]">
                    {!card ? "Önce stok kartı seçin" : !countWarehouseId ? "Depo seçin" : balances.isFetching ? "Yükleniyor…" : balances.isError ? "Bakiye alınamadı" : `${formatQuantity(systemQuantity)} ${card.mainUnit}`}
                  </strong>
                  {card && countWarehouseId && !balances.isFetching && !balances.isError && <span className="mt-0.5 block truncate text-[9px] text-[#71889a]">
                    {selectedWarehouse?.code ?? "Depo"} · {selectedLocation ? selectedLocation.code : "Rafı belirlenmemiş"}
                  </span>}
                </div>
                <Field label="Fiziksel sayım miktarı">
                  <input ref={(element) => { quantityInputs.current[index] = element; }} onKeyDown={(event) => handleCountQuantityKeyDown(event, index)} required type="number" min="0" max="9999999999.9999" step="0.0001" value={line.countedQuantity} onChange={(event) => {
                    const nextValue = event.target.value;
                    const matchedScan = line.countedQuantity !== ""
                      ? matchAppendedStockCardBarcode(cards.data ?? [], nextValue)
                      : null;
                    if (matchedScan) {
                      setLines((current) => current.map((item, i) => i === index
                        ? { ...item, countedQuantity: matchedScan.quantityValue }
                        : item));
                      processScannedBarcode(matchedScan.scannedValue);
                      suppressScannerTerminator();
                      return;
                    }
                    setLines((current) => current.map((item, i) => i === index ? { ...item, countedQuantity: nextValue } : item));
                  }} data-testid={`input-stock-count-quantity-${index}`} />
              </Field>
              </div>
              {trackedCard && <div className="space-y-2 rounded-md border border-cyan-200 bg-cyan-50/60 p-3 dark:border-cyan-900 dark:bg-cyan-950/20" data-testid={`stock-count-traces-${index}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><p className="text-[11px] font-bold text-cyan-950 dark:text-cyan-100">{card?.trackingMode === "serial" ? "Sayımda bulunan seri numaraları" : "Sayımda bulunan lotlar"}</p><p className="mt-0.5 text-[10px] text-cyan-900/80 dark:text-cyan-200/80">Girilen iz miktarı fiziksel sayım miktarına eşit olmalı.</p></div>
                  <button type="button" onClick={() => setLines((current) => current.map((item, i) => i === index ? { ...item, traceAllocations: [...item.traceAllocations, { identifier: "", quantity: card?.trackingMode === "serial" ? "1" : "" }] } : item))} className="stock-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[10px] font-semibold" data-testid={`button-add-stock-count-trace-${index}`}><Plus className="size-3" /> {card?.trackingMode === "serial" ? "Seri ekle" : "Lot ekle"}</button>
                </div>
                {line.traceAllocations.map((allocation, traceIndex) => <div key={traceIndex} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_140px_auto] sm:items-end">
                  <Field label={card?.trackingMode === "serial" ? `Seri numarası ${traceIndex + 1}` : `Lot numarası ${traceIndex + 1}`}>
                    <input required maxLength={120} value={allocation.identifier} onChange={(event) => setLines((current) => current.map((item, i) => i === index ? { ...item, traceAllocations: item.traceAllocations.map((trace, j) => j === traceIndex ? { ...trace, identifier: event.target.value } : trace) } : item))} placeholder={card?.trackingMode === "serial" ? "Seri numarasını okutun veya yazın" : "Lot numarasını okutun veya yazın"} data-testid={`input-stock-count-trace-id-${index}-${traceIndex}`} />
                  </Field>
                  <Field label={`Miktar (${card?.mainUnit ?? "birim"})`}>
                    <input required type="number" min={card?.trackingMode === "serial" ? "1" : "0.0001"} step={card?.trackingMode === "serial" ? "1" : "0.0001"} max="9999999999.9999" disabled={card?.trackingMode === "serial"} value={allocation.quantity} onChange={(event) => setLines((current) => current.map((item, i) => i === index ? { ...item, traceAllocations: item.traceAllocations.map((trace, j) => j === traceIndex ? { ...trace, quantity: event.target.value } : trace) } : item))} data-testid={`input-stock-count-trace-quantity-${index}-${traceIndex}`} />
                  </Field>
                  <button type="button" onClick={() => setLines((current) => current.map((item, i) => i === index ? { ...item, traceAllocations: item.traceAllocations.filter((_, j) => j !== traceIndex) } : item))} aria-label={`İz satırı ${traceIndex + 1} sil`} className="mb-1 rounded-md p-2 text-red-700 hover:bg-red-50" data-testid={`button-remove-stock-count-trace-${index}-${traceIndex}`}><Trash2 className="size-3.5" /></button>
                </div>)}
                <p className="text-[10px] font-semibold tabular-nums text-cyan-950 dark:text-cyan-100" role="status" aria-live="polite">İz toplamı: {formatQuantity(line.traceAllocations.reduce((sum, allocation) => sum + (Number(allocation.quantity) || 0), 0))} / fiziksel sayım: {line.countedQuantity === "" ? "—" : formatQuantity(Number(line.countedQuantity))} {card?.mainUnit ?? ""}</p>
              </div>}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#edf1f4] pt-2">
                <div className={`rounded-md px-3 py-2 text-[11px] font-bold tabular-nums ${variance === null ? "bg-[#f2f5f7] text-[#667b8c]" : variance < 0 ? "bg-red-50 text-red-700" : variance > 0 ? "bg-emerald-50 text-emerald-800" : "bg-[#edf7f1] text-[#287a57]"}`} role="status" aria-live="polite" data-testid={`stock-count-variance-${index}`}>
                  {variance === null || !Number.isFinite(variance) ? "Sayım miktarını girin; fark otomatik hesaplanır." : variance === 0 ? `Fark yok · ${formatQuantity(variance)} ${card?.mainUnit ?? ""}` : `${variance > 0 ? "Fazla" : "Eksik"} · ${variance > 0 ? "+" : ""}${formatQuantity(variance)} ${card?.mainUnit ?? ""}`}
                </div>
                <button type="button" onClick={() => setLines((current) => current.filter((_, i) => i !== index))} disabled={lines.length <= 1} aria-label={`Sayım satırı ${index + 1} sil`} className="rounded-md p-2 text-red-700 hover:bg-red-50 disabled:opacity-30" data-testid={`button-remove-stock-count-line-${index}`}><Trash2 className="size-3.5" /></button>
              </div>
              {variance !== null && variance > 0 && countCostBalances.isFetching && <p className="text-[10px] text-[#71889a]">Seçili deponun FIFO maliyeti yükleniyor…</p>}
              {variance !== null && variance > 0 && !countCostBalances.isFetching && fifoUnitCost !== null && <div className="grid gap-2 rounded-md border border-emerald-200 bg-emerald-50/70 p-3 sm:grid-cols-2" data-testid={`stock-count-surplus-cost-${index}`}>
                <div><span className="block text-[9px] font-semibold uppercase tracking-wide text-emerald-800">FIFO ortalama birim maliyeti</span><strong className="mt-1 block text-xs text-emerald-950">{formatMoney(fifoUnitCost)} / {card?.mainUnit ?? "birim"}</strong></div>
                <div><span className="block text-[9px] font-semibold uppercase tracking-wide text-emerald-800">Fazla miktarın toplam maliyeti</span><strong className="mt-1 block text-xs text-emerald-950">{formatQuantity(variance)} {card?.mainUnit ?? ""} × {formatMoney(fifoUnitCost)} = {formatMoney(variance * fifoUnitCost)}</strong></div>
                {costBalance?.valuationIsEstimated && <p className="text-[10px] leading-4 text-amber-900 sm:col-span-2">Bu depo maliyetinde tahmini açılış stok değeri bulunuyor; sayım fazlası aynı FIFO ortalamasıyla kaydedilecek.</p>}
              </div>}
              {variance !== null && variance > 0 && !countCostBalances.isFetching && !countCostBalances.isError && fifoUnitCost === null && <div className="space-y-2">
                <Field label="Depoda FIFO ortalaması yok · birim maliyeti girin (₺)">
                  <input required type="number" min="0" max="9999999999.9999" step="0.0001" value={line.surplusUnitCost} onChange={(event) => setLines((current) => current.map((item, i) => i === index ? { ...item, surplusUnitCost: event.target.value } : item))} data-testid={`input-stock-count-surplus-cost-${index}`} />
                </Field>
                <p className="text-[10px] leading-4 text-[#71889a]">Bu depoda maliyetli mevcut stok olmadığından otomatik FIFO ortalaması bulunamadı. Fazla bulunan {formatQuantity(variance)} {card?.mainUnit ?? "birim"} için birim maliyet girin.</p>
              </div>}
            </div>;
          })}
        </section>
         <footer className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
          <button type="button" onClick={() => setShowForm(false)} className="stock-secondary rounded-md px-4 py-2 text-xs font-semibold">Vazgeç</button>
           <button type="submit" disabled={create.isPending || !countWarehouseId || cards.isLoading || cards.isError || warehouses.isLoading || warehouses.isError || balances.isFetching || balances.isError || !balances.data || countCostBalances.isFetching || countCostBalances.isError || !countCostBalances.data || !cards.data?.length || !warehouses.data?.length || lines.some((line) => !line.stockCardId || line.countedQuantity === "")} className="stock-primary rounded-md px-4 py-2 text-xs font-semibold" data-testid="button-save-stock-count">{create.isPending ? "Kaydediliyor…" : balances.isFetching || countCostBalances.isFetching ? "Bakiye yükleniyor…" : "Sayımı kaydet ve farkları işle"}</button>
        </footer>
      </form>
    </Modal>}
  </div>;
}

function LocationsPanel() {
  const queryClient = useQueryClient();
  const warehouses = useGetWarehouses();
  const [warehouseId, setWarehouseId] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [editingLocation, setEditingLocation] = useState<{ id: string; code: string; name: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [successMessage, setSuccessMessage] = useState("");
  const selectedWarehouse = (warehouses.data ?? []).find((warehouse) => warehouse.id === warehouseId);
  const standardRackWarehouse = selectedWarehouse && (
    (selectedWarehouse.code === "DP-EMN-01" && selectedWarehouse.type === "consignment") ||
    (selectedWarehouse.code === "DP-HUR" && selectedWarehouse.type === "scrap") ||
    (selectedWarehouse.code === "DP-KAR" && selectedWarehouse.type === "quarantine")
  ) ? selectedWarehouse : undefined;
  const locations = useGetWarehouseStockLocations(warehouseId, {
    query: {
      queryKey: getGetWarehouseStockLocationsQueryKey(warehouseId),
      enabled: Boolean(warehouseId),
    },
  });
  const balances = useGetStockLocationBalances(
    warehouseId ? { warehouseId } : undefined,
    {
      query: {
        queryKey: getGetStockLocationBalancesQueryKey(warehouseId ? { warehouseId } : undefined),
        enabled: Boolean(warehouseId),
      },
    },
  );
  const create = useCreateStockLocation();
  const seedStandardWarehouseRacks = useSeedStandardWarehouseRacks();
  const update = useUpdateStockLocation();
  const remove = useDeleteStockLocation();
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getGetWarehouseStockLocationsQueryKey(warehouseId) }),
      invalidateInventory(queryClient),
      queryClient.invalidateQueries({
        predicate: (query) => {
          const key = query.queryKey[0];
          return typeof key === "string" && key.startsWith("/api/stock-cards/") && key.endsWith("/warehouse-settings");
        },
      }),
    ]);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSuccessMessage("");
    if (!warehouseId || !code.trim() || !name.trim()) {
      setError(new Error("Depo, raf kodu ve raf adı girin."));
      return;
    }
    try {
      if (editingLocation) {
        await update.mutateAsync({ id: editingLocation.id, data: { code: code.trim(), name: name.trim() } });
        setSuccessMessage("Raf bilgileri güncellendi. Mevcut stok hareketlerinin miktarları değişmedi.");
      } else {
        await create.mutateAsync({ id: warehouseId, data: { code: code.trim(), name: name.trim() } });
      }
      setEditingLocation(null);
      setCode("");
      setName("");
      await refresh();
    } catch (reason) {
      setError(reason);
    }
  };

  const createStandardWarehouseRacks = async () => {
    if (!standardRackWarehouse) return;
    const confirmed = window.confirm(
      `${standardRackWarehouse.code} · ${standardRackWarehouse.name} için 4 koridor × 8 sıra × 4 kat olacak şekilde 128 raf oluşturulacak. Mevcut rafların üzerine yazılmaz veya silinmez; depoda başka raf kayıtları varsa işlem durur. Devam edilsin mi?`,
    );
    if (!confirmed) return;

    setError(null);
    setSuccessMessage("");
    try {
      const result = await seedStandardWarehouseRacks.mutateAsync({ id: warehouseId });
      setSuccessMessage(result.message);
      await refresh();
    } catch (reason) {
      setError(reason);
    }
  };

  const toggle = async (id: string, isActive: "active" | "inactive") => {
    setError(null);
    setSuccessMessage("");
    try {
      await update.mutateAsync({ id, data: { isActive: isActive === "active" ? "inactive" : "active" } });
      await refresh();
    } catch (reason) {
      setError(reason);
    }
  };

  const deleteLocation = async (id: string, label: string) => {
    if (!window.confirm(`“${label}” rafı silinsin mi? Hareketlerde kullanılan raflar silinemez.`)) return;
    setError(null);
    try {
      await remove.mutateAsync({ id });
      await refresh();
    } catch (reason) {
      setError(reason);
    }
  };

  return <div className="space-y-4" data-testid="stock-locations-panel">
    <section className="overflow-hidden rounded-lg border border-[#dce7ed] bg-white shadow-[0_2px_8px_rgba(19,40,61,.03)]">
      <div className="border-b border-border px-4 py-4">
        <h2 className="stock-section-heading text-sm font-bold">Depo rafları</h2>
        <p className="stock-section-note mt-1 text-xs">Her raf için ayrı stok ve hareket bakiyesi tutulur. Eski hareketlerden gelen miktarlar rafı belirlenmemiş olarak kalır.</p>
      </div>
      <div className="space-y-4 p-4">
        {error !== null && <Notice error={error} />}
        {warehouses.isError && <Notice error={warehouses.error} retry={() => void warehouses.refetch()} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Depo">
            <select value={warehouseId} onChange={(event) => { setWarehouseId(event.target.value); setError(null); setSuccessMessage(""); setEditingLocation(null); setCode(""); setName(""); }} data-testid="select-stock-location-warehouse">
              <option value="">Depo seçin</option>
              {(warehouses.data ?? []).map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}
            </select>
          </Field>
          <div className="rounded-md border border-[#e6edf1] bg-[#f7fafb] px-3 py-2 text-[11px] leading-5 text-muted-foreground">
            Raf konumları depo bazında tanımlanır. Miktarı bir raftan diğerine taşımak için <strong>Stok Hareketleri → Transfer</strong> kullanın.
          </div>
        </div>
        {standardRackWarehouse && <section className="flex flex-col gap-3 rounded-lg border border-[#dce7ed] bg-[#f4fafb] p-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-xs font-bold text-[#173248]">{standardRackWarehouse.name} standart rafları</h3>
            <p className="mt-1 max-w-2xl text-[11px] leading-5 text-muted-foreground">4 koridor, 8 sıra ve 4 kat için 128 raf ekler. Mevcut kayıtlar değiştirilmez. Depoda başka raflar varsa işlem güvenlik için durur.</p>
          </div>
          <button type="button" onClick={() => void createStandardWarehouseRacks()} disabled={seedStandardWarehouseRacks.isPending || locations.isLoading || locations.isError} className="stock-primary inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold disabled:opacity-50" data-testid="button-seed-standard-racks">
            <Boxes className="size-3.5" /> {seedStandardWarehouseRacks.isPending ? "Raflar oluşturuluyor…" : "128 standart rafı oluştur"}
          </button>
        </section>}
        {successMessage && <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"><CheckCircle2 className="size-4 shrink-0" />{successMessage}</div>}
        <form onSubmit={submit} className="grid gap-3 rounded-lg border border-[#e6edf1] bg-[#fbfdfe] p-3 sm:grid-cols-[1fr_1.5fr_auto] sm:items-end">
          <Field label="Raf kodu"><input maxLength={60} value={code} onChange={(event) => setCode(event.target.value)} placeholder="A-01-02" data-testid="input-stock-location-code" /></Field>
          <Field label="Raf adı"><input maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="A koridoru · 1. sıra · 2. raf" data-testid="input-stock-location-name" /></Field>
          <div className="flex gap-2">
            {editingLocation && <button type="button" onClick={() => { setEditingLocation(null); setCode(""); setName(""); setError(null); }} className="stock-secondary min-h-9 rounded-md px-3 text-xs font-semibold" data-testid="button-cancel-edit-stock-location">Vazgeç</button>}
            <button type="submit" disabled={!warehouseId || !code.trim() || !name.trim() || create.isPending || update.isPending} className="stock-primary inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold disabled:opacity-50" data-testid={editingLocation ? "button-update-stock-location" : "button-create-stock-location"}>
              {editingLocation ? <Pencil className="size-3.5" /> : <Plus className="size-3.5" />} {editingLocation ? (update.isPending ? "Güncelleniyor…" : "Rafı güncelle") : (create.isPending ? "Kaydediliyor…" : "Raf ekle")}
            </button>
          </div>
        </form>
        {editingLocation && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] leading-4 text-amber-900" data-testid="notice-edit-stock-location-history">Kod veya ad değişikliği, geçmiş hareketlerde görünen raf etiketini de güncelleyebilir. Stok miktarları ve hareket kayıtları değişmez.</p>}
        {warehouseId && locations.isError && <Notice error={locations.error} retry={() => void locations.refetch()} />}
        {warehouseId && balances.isError && <Notice error={balances.error} retry={() => void balances.refetch()} />}
        {warehouseId && <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-lg border border-[#e6edf1]">
            <h3 className="border-b border-[#e6edf1] px-3 py-2.5 text-xs font-bold">Tanımlı raflar</h3>
            {locations.isLoading ? <p className="p-3 text-xs text-muted-foreground">Raflar yükleniyor…</p>
              : !locations.data?.length ? <p className="p-3 text-xs text-muted-foreground">Bu depoda henüz raf tanımlanmamış.</p>
                : <div className="divide-y divide-[#ecf1f4]">{locations.data.map((location) => (
                  <div key={location.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5" data-testid={`row-stock-location-${location.id}`}>
                    <div><p className="text-xs font-semibold">{location.code} · {location.name}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{location.isActive === "active" ? "Etkin" : "Pasif"}</p></div>
                    <div className="flex gap-1.5">
                      <button type="button" disabled={update.isPending} onClick={() => { setEditingLocation({ id: location.id, code: location.code, name: location.name }); setCode(location.code); setName(location.name); setError(null); setSuccessMessage(""); }} className="stock-secondary inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-[10px] font-semibold" data-testid={`button-edit-stock-location-${location.id}`}><Pencil className="size-3" /> Düzenle</button>
                      <button type="button" disabled={update.isPending} onClick={() => void toggle(location.id, location.isActive)} className="stock-secondary rounded-md px-2 py-1.5 text-[10px] font-semibold" data-testid={`button-toggle-stock-location-${location.id}`}>{location.isActive === "active" ? "Pasifleştir" : "Etkinleştir"}</button>
                      <button type="button" disabled={remove.isPending} onClick={() => void deleteLocation(location.id, `${location.code} · ${location.name}`)} className="stock-danger rounded-md px-2 py-1.5 text-[10px] font-semibold" data-testid={`button-delete-stock-location-${location.id}`}>Sil</button>
                    </div>
                  </div>
                ))}</div>}
          </section>
          <section className="rounded-lg border border-[#e6edf1]">
            <h3 className="border-b border-[#e6edf1] px-3 py-2.5 text-xs font-bold">Raf bazında miktarlar</h3>
            {balances.isLoading ? <p className="p-3 text-xs text-muted-foreground">Bakiyeler yükleniyor…</p>
              : !balances.data?.length ? <p className="p-3 text-xs text-muted-foreground">Bu depoda hareket kaydı bulunmuyor.</p>
                : <div className="max-h-80 overflow-auto">
                  <table className="w-full min-w-[420px] text-left text-[10px]">
                    <thead className="sticky top-0 bg-[#f7fafb] text-muted-foreground"><tr><th className="px-3 py-2">Raf</th><th className="px-3 py-2">Stok kartı</th><th className="px-3 py-2 text-right">Miktar</th></tr></thead>
                    <tbody>{balances.data.map((balance) => <tr key={`${balance.stockCardId}:${balance.locationId ?? "unassigned"}`} className="border-t border-[#ecf1f4]">
                      <td className="px-3 py-2">{balance.locationCode ?? "—"} · {balance.locationName}</td>
                      <td className="px-3 py-2"><span className="font-semibold">{balance.stockCode}</span><span className="ml-1 text-muted-foreground">{balance.stockName}</span></td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatQuantity(balance.quantity)} {balance.mainUnit}</td>
                    </tr>)}</tbody>
                  </table>
                </div>}
          </section>
        </div>}
      </div>
    </section>
  </div>;
}

export default function StockInventoryPage({ tab, initialMovementType }: { tab: OperationTab; initialMovementType?: QuickMovementType }) {
  return tab === "movements" ? <MovementsPanel initialMovementType={initialMovementType} />
    : tab === "counts" ? <CountsPanel /> : <LocationsPanel />;
}