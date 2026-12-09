import { useState } from "react";
import { getGetStockTracesQueryKey, useGetStockMovements, useGetStockTraces, useGetWarehouses, type StockCard } from "@workspace/api-client-react";
import { History, LoaderCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const formatQuantity = (value: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 4 }).format(value);
const movementLabels: Record<string, string> = {
  receipt: "Stok girişi",
  issue: "Stok çıkışı",
  transfer: "Depo transferi",
  count_adjustment: "Sayım düzeltmesi",
};
const receiptSourceLabels: Record<string, string> = {
  purchase_invoice: "Alış faturası",
  production: "Üretim",
  manual: "Manuel giriş",
  count_surplus: "Sayım fazlası",
};

function dateLabel(value: string) {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

export default function StockTraceHistoryDialog({ card, onClose }: { card: StockCard; onClose: () => void }) {
  const [warehouseId, setWarehouseId] = useState("");
  const warehousesQuery = useGetWarehouses();
  const movementsQuery = useGetStockMovements({ stockCardId: card.id });
  const warehouses = warehousesQuery.data ?? [];
  const preferredWarehouse = warehouses.find((warehouse) => warehouse.code === "D-03");
  const selectedWarehouseId = warehouseId || preferredWarehouse?.id || warehouses[0]?.id || "";
  const selectedWarehouse = warehouses.find((warehouse) => warehouse.id === selectedWarehouseId);
  const traceParams = { stockCardId: card.id, warehouseId: selectedWarehouseId };
  const tracesQuery = useGetStockTraces(traceParams, {
    query: { queryKey: getGetStockTracesQueryKey(traceParams), enabled: Boolean(selectedWarehouseId) },
  });
  const warehouseById = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse]));
  const warehouseLocation = (warehouseId: string, locationName?: string | null) => {
    const warehouse = warehouseById.get(warehouseId);
    return [warehouse?.code, warehouse?.name, locationName].filter(Boolean).join(" · ") || "Depo bilgisi yok";
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[92dvh] max-w-5xl overflow-hidden p-0" data-testid="dialog-stock-trace-history">
        <DialogHeader className="border-b border-border px-5 py-4 text-left sm:px-6">
          <DialogTitle className="flex items-center gap-2">
            <History className="size-4 text-primary" />
            Lot/seri bakiyesi ve hareket geçmişi
          </DialogTitle>
          <DialogDescription>{card.code} · {card.name} · {card.trackingMode === "serial" ? "Seri takibi" : "Lot takibi"} · Ana birim: {card.mainUnit}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[calc(92dvh-96px)] space-y-5 overflow-y-auto p-5 sm:p-6">
          <section className="rounded-lg border border-border bg-card" aria-label="Lot ve seri bakiyesi">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
              <div>
                <h3 className="text-sm font-bold">Mevcut lot/seri bakiyesi</h3>
                <p className="mt-1 text-xs text-muted-foreground">Bakiye, seçilen depodaki kullanılabilir miktardır.</p>
              </div>
              {warehouses.length > 0 && (
                <label className="flex items-center gap-2 text-xs">
                  <span className="font-semibold">Depo</span>
                  <select
                    value={selectedWarehouseId}
                    onChange={(event) => setWarehouseId(event.target.value)}
                    className="h-9 min-w-[210px] rounded-md border border-input bg-background px-3 text-xs"
                    data-testid="select-trace-history-warehouse"
                    aria-label="Lot/seri bakiyesi deposu"
                  >
                    {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}
                  </select>
                </label>
              )}
            </div>
            {warehousesQuery.isLoading ? (
              <div className="flex items-center gap-2 p-5 text-xs text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> Depolar yükleniyor…</div>
            ) : warehousesQuery.isError ? (
              <div className="p-4 text-xs text-destructive" role="alert">Depo listesi yüklenemedi.</div>
            ) : tracesQuery.isLoading ? (
              <div className="flex items-center gap-2 p-5 text-xs text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> Lot/seri bakiyesi yükleniyor…</div>
            ) : tracesQuery.isError ? (
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs text-destructive" role="alert">
                <span>Lot/seri bakiyesi yüklenemedi.</span>
                <Button variant="outline" size="sm" onClick={() => void tracesQuery.refetch()}><RefreshCw className="mr-2 size-3" />Yeniden dene</Button>
              </div>
            ) : !selectedWarehouse ? (
              <p className="p-5 text-xs text-muted-foreground">Bu şirkette tanımlı depo yok.</p>
            ) : tracesQuery.data?.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] text-left text-xs">
                  <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                    <tr><th className="px-4 py-2.5">İz kimliği</th><th className="px-4 py-2.5">Depo / raf</th><th className="px-4 py-2.5 text-right">Kullanılabilir bakiye</th></tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {tracesQuery.data.map((trace) => (
                      <tr key={trace.id} data-testid={`row-stock-trace-balance-${trace.id}`}>
                        <td className="px-4 py-3 font-mono font-semibold">{trace.identifier}</td>
                        <td className="px-4 py-3 text-muted-foreground">{warehouseLocation(trace.warehouseId, trace.locationName)}</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">{formatQuantity(trace.availableQuantity)} {card.mainUnit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="p-5 text-center text-xs text-muted-foreground">Bu depoda kullanılabilir lot/seri bakiyesi bulunmuyor.</p>
            )}
          </section>

          <section className="rounded-lg border border-border bg-card" aria-label="Lot ve seri hareket geçmişi">
            <div className="border-b border-border px-4 py-3">
              <h3 className="text-sm font-bold">Hareket geçmişi</h3>
              <p className="mt-1 text-xs text-muted-foreground">Stok kartına ait giriş, çıkış, transfer ve sayım kayıtları.</p>
            </div>
            {movementsQuery.isLoading ? (
              <div className="flex items-center gap-2 p-5 text-xs text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> Hareketler yükleniyor…</div>
            ) : movementsQuery.isError ? (
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs text-destructive" role="alert">
                <span>Hareket geçmişi yüklenemedi.</span>
                <Button variant="outline" size="sm" onClick={() => void movementsQuery.refetch()}><RefreshCw className="mr-2 size-3" />Yeniden dene</Button>
              </div>
            ) : movementsQuery.data?.length ? (
              <div className="max-h-[340px] overflow-auto">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="sticky top-0 bg-muted/80 text-[10px] uppercase tracking-wide text-muted-foreground backdrop-blur">
                    <tr><th className="px-4 py-2.5">Tarih</th><th className="px-4 py-2.5">İşlem</th><th className="px-4 py-2.5">Depo / raf</th><th className="px-4 py-2.5 text-right">Miktar</th><th className="px-4 py-2.5">Lot/seri</th><th className="px-4 py-2.5">Kaynak / açıklama</th></tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {movementsQuery.data.map((movement) => {
                      const sourceLocation = warehouseLocation(movement.warehouseId, movement.locationName);
                      const targetLocation = movement.targetWarehouseId
                        ? warehouseLocation(movement.targetWarehouseId, movement.targetLocationName)
                        : null;
                      return (
                        <tr key={movement.id} data-testid={`row-stock-trace-movement-${movement.id}`}>
                          <td className="whitespace-nowrap px-4 py-3">{dateLabel(movement.movementDate)}</td>
                          <td className="px-4 py-3 font-semibold">{movementLabels[movement.movementType] ?? movement.movementType}</td>
                          <td className="px-4 py-3">{targetLocation ? `${sourceLocation} → ${targetLocation}` : sourceLocation}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums">{formatQuantity(movement.quantity)} {card.mainUnit}</td>
                          <td className="px-4 py-3">
                            {movement.traceAllocations?.length
                              ? movement.traceAllocations.map((trace) => `${trace.identifier} (${formatQuantity(trace.quantity)})`).join(", ")
                              : "—"}
                          </td>
                          <td className="max-w-[220px] px-4 py-3 text-muted-foreground">
                            <span className="block truncate">{movement.sourceReference || (movement.receiptSource ? receiptSourceLabels[movement.receiptSource] : null) || movement.notes || "—"}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="p-5 text-center text-xs text-muted-foreground">Bu stok kartı için hareket kaydı yok.</p>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
