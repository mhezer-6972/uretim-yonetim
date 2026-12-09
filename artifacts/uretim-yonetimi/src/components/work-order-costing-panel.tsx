import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetStockBalancesQueryKey,
  getGetStockMovementsQueryKey,
  getGetWarehouseStockLocationsQueryKey,
  getGetWorkOrderCostBreakdownQueryKey,
  getGetWorkOrderExecutionQueryKey,
  getGetWorkOrderMaterialConsumptionsQueryKey,
  getGetWorkOrderScrapRecordsQueryKey,
  useCreateWorkOrderMaterialConsumption,
  useCreateWorkOrderScrapRecord,
  useGetStockCards,
  useGetWarehouses,
  useGetWarehouseStockLocations,
  useGetWorkOrderCostBreakdown,
  useGetWorkOrderMaterialConsumptions,
  useGetWorkOrderScrapRecords,
  type WorkOrder,
  type WorkOrderExecution,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Props = {
  work: WorkOrder;
  execution?: WorkOrderExecution;
  isOwner: boolean;
  canExecute: boolean;
};

type TraceLine = { identifier: string; quantity: string };

const subcategories = [
  ["raw_material", "İlk madde ve malzeme"],
  ["semi_finished", "Yarı mamul"],
  ["primary_packaging", "Birincil ambalaj"],
] as const;

function errorMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message?: unknown }).message ?? "İşlem tamamlanamadı.");
  }
  return "İşlem tamamlanamadı. Bilgileri kontrol edip tekrar deneyin.";
}

function money(value: number) {
  return `${new Intl.NumberFormat("tr-TR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)} TL`;
}

export function WorkOrderCostingPanel({ work, execution, isOwner, canExecute }: Props) {
  const client = useQueryClient();
  const cardsQuery = useGetStockCards();
  const warehousesQuery = useGetWarehouses();
  const consumptionsQuery = useGetWorkOrderMaterialConsumptions(work.id);
  const costQuery = useGetWorkOrderCostBreakdown(work.id, {
    query: {
      queryKey: getGetWorkOrderCostBreakdownQueryKey(work.id),
      enabled: isOwner && work.status === "completed",
    },
  });
  const scrapQuery = useGetWorkOrderScrapRecords(work.id);
  const createConsumption = useCreateWorkOrderMaterialConsumption();
  const createScrap = useCreateWorkOrderScrapRecord();
  const [stockCardId, setStockCardId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [subcategory, setSubcategory] = useState<(typeof subcategories)[number][0]>("raw_material");
  const [quantity, setQuantity] = useState("");
  const [traceLines, setTraceLines] = useState<TraceLine[]>([{ identifier: "", quantity: "" }]);
  const [scrapQuantity, setScrapQuantity] = useState("");
  const [scrapReason, setScrapReason] = useState("");
  const [scrapOperationId, setScrapOperationId] = useState("");

  const locationsQuery = useGetWarehouseStockLocations(warehouseId, {
    query: {
      queryKey: getGetWarehouseStockLocationsQueryKey(warehouseId),
      enabled: Boolean(warehouseId),
    },
  });
  const cards = cardsQuery.data ?? [];
  const warehouses = (warehousesQuery.data ?? []).filter(
    (warehouse) => warehouse.type === "normal" || warehouse.type === "consignment",
  );
  const selectedCard = cards.find((card) => card.id === stockCardId);
  const trackingMode = selectedCard?.trackingMode ?? "none";
  const trackingRequired = trackingMode === "lot" || trackingMode === "serial";
  const parsedQuantity = Number(quantity.replace(",", "."));
  const traceTotal = useMemo(
    () => traceLines.reduce((sum, line) => sum + Number(line.quantity.replace(",", ".") || 0), 0),
    [traceLines],
  );
  const traceValid = !trackingRequired || (
    traceLines.length > 0 &&
    traceLines.every((line) => line.identifier.trim() && Number(line.quantity.replace(",", ".")) > 0) &&
    Math.abs(traceTotal - parsedQuantity) < 0.000001 &&
    (trackingMode !== "serial" || traceLines.every((line) => Number(line.quantity) === 1))
  );
  const canSaveConsumption =
    canExecute &&
    Boolean(stockCardId && warehouseId) &&
    Number.isFinite(parsedQuantity) &&
    parsedQuantity > 0 &&
    traceValid &&
    !createConsumption.isPending;
  const active = work.status === "in_progress" || work.status === "paused";

  useEffect(() => {
    if (!warehouses.length) {
      setWarehouseId("");
      return;
    }
    if (!warehouses.some((warehouse) => warehouse.id === warehouseId)) {
      setWarehouseId(warehouses[0]!.id);
    }
  }, [warehouses, warehouseId]);

  useEffect(() => {
    setLocationId("");
  }, [warehouseId]);

  useEffect(() => {
    if (!trackingRequired) {
      setTraceLines([]);
    } else if (traceLines.length === 0) {
      setTraceLines([{ identifier: "", quantity: quantity || "" }]);
    }
  }, [trackingRequired, trackingMode]);

  useEffect(() => {
    if (trackingMode === "serial" && Number.isInteger(parsedQuantity) && parsedQuantity > 0 && parsedQuantity <= 100) {
      setTraceLines((current) => {
        const next = Array.from({ length: parsedQuantity }, (_, index) => current[index] ?? { identifier: "", quantity: "1" });
        return next.map((line) => ({ ...line, quantity: "1" }));
      });
    } else if (trackingMode === "lot" && traceLines.length === 1 && traceLines[0]?.quantity !== quantity) {
      setTraceLines((current) => current.map((line, index) => index === 0 ? { ...line, quantity } : line));
    }
  }, [trackingMode, parsedQuantity, quantity]);

  const refreshConsumption = () => {
    void client.invalidateQueries({ queryKey: getGetWorkOrderMaterialConsumptionsQueryKey(work.id) });
    void client.invalidateQueries({ queryKey: getGetWorkOrderCostBreakdownQueryKey(work.id) });
    void client.invalidateQueries({ queryKey: getGetStockMovementsQueryKey() });
    void client.invalidateQueries({ queryKey: getGetStockBalancesQueryKey() });
    void client.invalidateQueries({ queryKey: getGetWorkOrderExecutionQueryKey(work.id) });
  };

  const saveConsumption = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSaveConsumption) return;
    createConsumption.mutate(
      {
        id: work.id,
        data: {
          stockCardId,
          warehouseId,
          locationId: locationId || null,
          quantity: parsedQuantity,
          subcategory,
          traceAllocations: trackingRequired
            ? traceLines.map((line) => ({
                identifier: line.identifier.trim(),
                quantity: Number(line.quantity.replace(",", ".")),
              }))
            : [],
        },
      },
      {
        onSuccess: () => {
          refreshConsumption();
          setQuantity("");
          setTraceLines(trackingRequired ? [{ identifier: "", quantity: "" }] : []);
        },
      },
    );
  };

  const saveScrap = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amount = Number(scrapQuantity.replace(",", "."));
    if (!canExecute || !Number.isFinite(amount) || amount <= 0 || !scrapReason.trim() || createScrap.isPending) return;
    createScrap.mutate(
      { id: work.id, data: { quantity: amount, reason: scrapReason.trim(), operationId: scrapOperationId || null } },
      {
        onSuccess: () => {
          void client.invalidateQueries({ queryKey: getGetWorkOrderScrapRecordsQueryKey(work.id) });
          void client.invalidateQueries({ queryKey: getGetWorkOrderExecutionQueryKey(work.id) });
          void client.invalidateQueries({ queryKey: getGetWorkOrderCostBreakdownQueryKey(work.id) });
          setScrapQuantity("");
          setScrapReason("");
          setScrapOperationId("");
        },
      },
    );
  };

  return (
    <section className="space-y-4 rounded-lg border border-border bg-white p-4" data-testid="panel-work-order-costing">
      <div>
        <h2 className="text-sm font-bold text-[#18324c]">Gerçek tüketim, fire ve maliyet</h2>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Hammadde tüketimi FIFO lot maliyetiyle kaydedilir. Operatör birim maliyeti girmez; işçilik gerçek süre ve şirket varsayımından, genel giderler operasyon dakikasından hesaplanır.
        </p>
      </div>

      {canExecute && active ? (
        <form onSubmit={saveConsumption} className="space-y-3 rounded-md border border-slate-200 bg-slate-50 p-3" data-testid="form-work-order-material-consumption">
          <h3 className="text-xs font-semibold text-slate-800">Gerçek hammadde / yarı mamul tüketimi</h3>
          {cardsQuery.isError || warehousesQuery.isError ? <p className="text-xs text-red-700" role="alert">Stok kartları veya depolar yüklenemedi.</p> : null}
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="control-label">Stok kartı</span>
              <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs" value={stockCardId} onChange={(event) => setStockCardId(event.target.value)} required data-testid="select-consumption-stock-card">
                <option value="">Stok kartı seçin</option>
                {cards.map((card) => <option key={card.id} value={card.id}>{card.code} · {card.name}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="control-label">Çıkış deposu</span>
              <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs" value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)} required data-testid="select-consumption-warehouse">
                <option value="">Depo seçin</option>
                {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="control-label">Raf / lokasyon</span>
              <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs" value={locationId} onChange={(event) => setLocationId(event.target.value)} data-testid="select-consumption-location">
                <option value="">Varsayılan / belirtilmemiş</option>
                {(locationsQuery.data ?? []).map((location) => <option key={location.id} value={location.id}>{location.code} · {location.name}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="control-label">Tüketim türü</span>
              <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs" value={subcategory} onChange={(event) => setSubcategory(event.target.value as (typeof subcategories)[number][0])}>
                {subcategories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="control-label">Gerçek tüketim miktarı</span>
              <Input type="number" min="0.000001" step="0.000001" value={quantity} onChange={(event) => setQuantity(event.target.value)} required data-testid="input-consumption-quantity" />
            </label>
          </div>
          {trackingRequired ? (
            <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3">
              <p className="text-xs font-semibold text-amber-950">
                {trackingMode === "serial" ? "Her seri numarası için bir satır ekleyin." : "Çıkış yapılan lotları ve miktarlarını girin."}
              </p>
              {traceLines.map((line, index) => (
                <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,0.5fr)_auto]">
                  <Input value={line.identifier} onChange={(event) => setTraceLines((current) => current.map((item, row) => row === index ? { ...item, identifier: event.target.value } : item))} placeholder={trackingMode === "serial" ? "Seri numarası" : "Lot numarası"} aria-label={`Lot veya seri ${index + 1}`} />
                  <Input type="number" min="0.000001" step="0.000001" value={line.quantity} disabled={trackingMode === "serial"} onChange={(event) => setTraceLines((current) => current.map((item, row) => row === index ? { ...item, quantity: event.target.value } : item))} aria-label={`Lot miktarı ${index + 1}`} />
                  {trackingMode === "lot" ? <Button type="button" variant="outline" className="h-9 text-xs" onClick={() => setTraceLines((current) => current.filter((_, row) => row !== index))} disabled={traceLines.length <= 1}>Kaldır</Button> : <span />}
                </div>
              ))}
              {trackingMode === "lot" ? <Button type="button" variant="outline" className="h-8 text-xs" onClick={() => setTraceLines((current) => [...current, { identifier: "", quantity: "" }])}>Lot ekle</Button> : null}
              <p className={`text-[10px] ${traceValid ? "text-amber-900" : "text-red-700"}`}>
                Lot/seri miktar toplamı tüketim miktarıyla aynı olmalı. Mevcut izlenebilirlik zorunluluğu aşılmaz.
              </p>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[10px] text-muted-foreground">{selectedCard ? `${selectedCard.code} · ${selectedCard.mainUnit} · ${trackingMode === "none" ? "Lot/seri takibi yok" : `İzlenebilirlik: ${trackingMode}`}` : "Tüketilen stok kartını seçin."}</p>
            <Button type="submit" className="h-9 text-xs" disabled={!canSaveConsumption} data-testid="button-save-material-consumption">{createConsumption.isPending ? "Kaydediliyor…" : "Tüketimi kaydet"}</Button>
          </div>
          {createConsumption.isError ? <p className="text-xs text-red-700" role="alert">{errorMessage(createConsumption.error)}</p> : null}
        </form>
      ) : null}

      {consumptionsQuery.isLoading ? <p className="text-xs text-muted-foreground">Tüketim kayıtları yükleniyor…</p> : consumptionsQuery.isError ? <p className="text-xs text-red-700" role="alert">Gerçek tüketim kayıtları yüklenemedi.</p> : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600"><tr><th className="px-3 py-2">Stok kartı</th><th className="px-3 py-2">Depo / raf</th><th className="px-3 py-2">Tür</th><th className="px-3 py-2 text-right">Miktar</th><th className="px-3 py-2 text-right">FIFO birim maliyet</th><th className="px-3 py-2 text-right">Tutar</th></tr></thead>
            <tbody className="divide-y divide-border">
              {(consumptionsQuery.data?.items ?? []).map((item) => (
                <tr key={item.id}>
                  <td className="px-3 py-2 font-semibold">{item.stockCardName}</td>
                  <td className="px-3 py-2">{item.warehouseName}{item.locationName ? ` · ${item.locationName}` : ""}</td>
                  <td className="px-3 py-2">{item.subcategory}</td>
                  <td className="px-3 py-2 text-right">{item.quantity} {item.unit}</td>
                  <td className="px-3 py-2 text-right">{money(item.unitCost)}</td>
                  <td className="px-3 py-2 text-right font-semibold">{money(item.totalCost)}</td>
                </tr>
              ))}
              {!consumptionsQuery.data?.items.length ? <tr><td colSpan={6} className="px-3 py-5 text-center text-muted-foreground">Henüz gerçek tüketim kaydı yok.</td></tr> : null}
            </tbody>
          </table>
        </div>
      )}

      {canExecute && active ? (
        <form onSubmit={saveScrap} className="grid gap-2 rounded-md border border-amber-200 bg-amber-50/50 p-3 sm:grid-cols-[10rem_minmax(0,1fr)_minmax(10rem,0.8fr)_auto]" data-testid="form-work-order-scrap">
          <label className="space-y-1"><span className="control-label">Kesin üretim firesi</span><Input type="number" min="0.000001" step="0.000001" value={scrapQuantity} onChange={(event) => setScrapQuantity(event.target.value)} required data-testid="input-work-order-scrap-quantity" /></label>
          <label className="space-y-1"><span className="control-label">Fire nedeni</span><Input value={scrapReason} onChange={(event) => setScrapReason(event.target.value)} required maxLength={500} placeholder="Örn. kesim hatası" data-testid="input-work-order-scrap-reason" /></label>
          <label className="space-y-1"><span className="control-label">Operasyon</span><select className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs" value={scrapOperationId} onChange={(event) => setScrapOperationId(event.target.value)} data-testid="select-work-order-scrap-operation"><option value="">Genel iş emri firesi</option>{execution?.operations.map((operation) => <option key={operation.id} value={operation.id}>{operation.name}</option>)}</select></label>
          <div className="flex items-end"><Button type="submit" variant="outline" className="h-9 w-full text-xs sm:w-auto" disabled={createScrap.isPending} data-testid="button-save-work-order-scrap">{createScrap.isPending ? "Kaydediliyor…" : "Fireyi kaydet"}</Button></div>
          {createScrap.isError ? <p className="text-xs text-red-700 sm:col-span-3" role="alert">{errorMessage(createScrap.error)}</p> : null}
        </form>
      ) : null}
      {scrapQuery.isError ? <p className="text-xs text-red-700" role="alert">Fire kayıtları yüklenemedi.</p> : null}
      {(scrapQuery.data?.items.length ?? 0) > 0 ? (
        <div className="rounded-md border border-amber-200 bg-amber-50/40 p-3" data-testid="list-work-order-scrap">
          <p className="text-xs font-semibold text-amber-950">Kesin fire · toplam {scrapQuery.data?.totalQuantity} adet</p>
          <ul className="mt-2 space-y-1 text-xs text-amber-950">{scrapQuery.data?.items.map((item) => <li key={item.id}>{item.quantity} adet · {item.reason} · {new Date(item.createdAt).toLocaleString("tr-TR")}</li>)}</ul>
        </div>
      ) : null}

      {isOwner && work.status === "completed" ? (
        <div className="rounded-md border border-sky-200 bg-sky-50/60 p-3" data-testid="work-order-cost-breakdown">
          <h3 className="text-xs font-semibold text-sky-950">Üretim maliyet hesabı</h3>
          {costQuery.isLoading ? <p className="mt-2 text-xs text-muted-foreground">Maliyet hesaplanıyor…</p> : costQuery.isError ? <p className="mt-2 text-xs text-red-700" role="alert">Maliyet hesabı alınamadı.</p> : costQuery.data ? (
            <>
              <div className="mt-2 grid gap-2 sm:grid-cols-4">
                <div><span className="block text-[10px] text-muted-foreground">Direkt malzeme</span><strong className="text-xs">{money(costQuery.data.directMaterials)}</strong></div>
                <div><span className="block text-[10px] text-muted-foreground">Direkt işçilik</span><strong className="text-xs">{money(costQuery.data.directLabor)}</strong></div>
                <div><span className="block text-[10px] text-muted-foreground">Genel üretim gideri</span><strong className="text-xs">{money(costQuery.data.generalOverhead)}</strong></div>
                <div><span className="block text-[10px] text-muted-foreground">Toplam maliyet</span><strong className="text-xs">{money(costQuery.data.totalCost)}</strong></div>
              </div>
              <div className="mt-2 border-t border-sky-200 pt-2 text-xs font-bold text-sky-950">
                {costQuery.data.status === "ready" && costQuery.data.unitCost !== null
                  ? `Kalite onaylı ${costQuery.data.outputQuantity} adet için birim maliyet: ${money(costQuery.data.unitCost)}`
                  : "Maliyet ve stoğa aktarım henüz hazır değil."}
              </div>
              {costQuery.data.missingPrerequisites.length ? <ul className="mt-2 list-disc space-y-1 pl-4 text-[10px] text-amber-900">{costQuery.data.missingPrerequisites.map((item) => <li key={item}>{item}</li>)}</ul> : null}
            </>
          ) : null}
        </div>
      ) : null}
      <p className="text-[10px] leading-4 text-muted-foreground">
        Kalite red miktarı yeniden kontrol veya kesin fire kararı gelene kadar maliyet ve mamul stoğu hesabından bekletilir.
      </p>
      {execution ? <p className="text-[10px] text-muted-foreground">İş emri ilerlemesi: {execution.packedQuantity} paketlenmiş · {execution.scrapQuantity} kesin fire · {execution.remainingQuantity} kalan.</p> : null}
    </section>
  );
}
