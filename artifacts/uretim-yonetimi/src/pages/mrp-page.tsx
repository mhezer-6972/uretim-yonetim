import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetWorkOrdersQueryKey,
  getGetMrpRunsQueryKey,
  useApproveMrpWorkOrderSuggestion,
  useGetMrpRuns,
  useGetOrders,
  usePreviewMrp,
  useRunMrp,
  type MrpPreview,
  type MrpRequest,
  type MrpWorkOrderSuggestion,
} from "@workspace/api-client-react";
import { AlertCircle, CheckCircle2, Clock3, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  EmptyState,
  errorMessage,
  formatDateTime,
  formatQuantity,
  LoadingState,
  ManufacturingHeader,
  ManufacturingPanel,
  PanelHeading,
  QueryError,
} from "./manufacturing-ui";

function isActiveOrder(status: string) {
  return status === "new" || status === "planned" || status === "in_progress";
}

function formatMoney(value: number) {
  return `${new Intl.NumberFormat("tr-TR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)} TL`;
}

function wageRateLabel(rate: string) {
  if (rate === "extra_time") return "Fazla süre · 1,25×";
  if (rate === "overtime") return "Fazla çalışma · 1,50×";
  return "Normal · 1,00×";
}

function MrpResultTables({
  result,
  runId,
  onApprove,
  pendingSuggestionId,
}: {
  result: MrpPreview;
  runId?: string;
  onApprove?: (suggestion: MrpWorkOrderSuggestion) => void;
  pendingSuggestionId?: string;
}) {
  const workOrderSuggestions = result.workOrderSuggestions ?? [];
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <ManufacturingPanel>
        <PanelHeading
          title="Malzeme ihtiyacı"
          detail="Stok, hareket kayıtlarından normal depolar için hesaplanır; karantina ve konsinye stok kullanılabilir sayılmaz."
        />
        {result.materials.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[650px] text-left text-xs">
              <thead className="legacy-table-head">
                <tr>
                  <th className="px-3 py-2">Malzeme</th>
                  <th className="px-3 py-2 text-right">Gerekli</th>
                  <th className="px-3 py-2 text-right">Önceki plan</th>
                  <th className="px-3 py-2 text-right">Eldeki</th>
                  <th className="px-3 py-2 text-right">Planlı üretim</th>
                  <th className="px-3 py-2 text-right">Açık</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.materials.map((item) => (
                  <tr key={item.stockCardId ?? `${item.materialName}-${item.unit}`} data-testid={`mrp-material-${item.stockCardId ?? item.materialName}`}>
                    <td className="px-3 py-2.5 font-medium">
                      {item.materialName} <span className="text-muted-foreground">({item.unit})</span>
                      <span className="mt-0.5 block text-[10px] text-muted-foreground">
                        {item.stockCode ? `Stok kartı ${item.stockCode}` : "Stok kartı eşlemesi eksik"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">{formatQuantity(item.requiredQuantity)}</td>
                    <td className="px-3 py-2.5 text-right">{formatQuantity(item.reservedQuantity ?? 0)}</td>
                    <td className="px-3 py-2.5 text-right">
                      {item.onHandQuantity === null ? "Eksik" : formatQuantity(item.onHandQuantity)}
                    </td>
                    <td className="px-3 py-2.5 text-right">{formatQuantity(item.plannedSupplyQuantity ?? 0)}</td>
                    <td className={`px-3 py-2.5 text-right font-semibold ${item.shortageQuantity === null ? "text-slate-500" : item.shortageQuantity > 0 ? "text-red-700" : "text-emerald-700"}`}>
                      {item.shortageQuantity === null ? "—" : formatQuantity(item.shortageQuantity)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="Malzeme hesabı yok" detail="Seçilen siparişlerde hesaplanabilir reçete bileşeni bulunamadı." />
        )}
      </ManufacturingPanel>

      <ManufacturingPanel className="xl:col-span-2">
        <PanelHeading
          title="Yarı mamül iş emri önerileri"
          detail="Öneri, yarı mamül MRP stok bakiyesi ve önceki planlı iş emirleri düşüldükten sonra oluşur. İş emri yalnızca onayladığınızda açılır."
        />
        {workOrderSuggestions.length ? (
          <div className="divide-y divide-border">
            {workOrderSuggestions.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                data-testid={`mrp-work-order-suggestion-${item.id}`}
              >
                <div>
                  <p className="text-xs font-semibold text-[#18324c]">{item.productName}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Gereken {formatQuantity(item.requiredQuantity)} {item.unit}
                    {" · "}önceki plan {formatQuantity(item.reservedQuantity)}
                    {" · "}eldeki {item.onHandQuantity === null ? "eksik" : formatQuantity(item.onHandQuantity)}
                    {" · "}planlı üretim {formatQuantity(item.plannedSupplyQuantity)}
                  </p>
                  <p className={`mt-1 text-[10px] font-semibold ${(item.shortageQuantity ?? 0) > 0 ? "text-amber-800" : "text-emerald-700"}`}>
                    {item.shortageQuantity === null
                      ? "Stok kartı eşleşmesi eksik; reçeteyi stok kartıyla eşleştirin."
                      : item.shortageQuantity > 0
                        ? `Üretim açığı ${formatQuantity(item.shortageQuantity)} ${item.unit} · iş emri ${item.workOrderQuantity} ${item.unit} olarak yuvarlanır.`
                        : "Stok yeterli; iş emri gerekmiyor."}
                    {item.workOrderNumber ? ` · İş emri ${item.workOrderNumber}` : ""}
                  </p>
                </div>
                {item.workOrderId ? (
                  <Badge variant="secondary">İş emri açıldı</Badge>
                ) : item.shortageQuantity !== null && item.shortageQuantity > 0 ? (
                  runId && onApprove ? (
                    <Button
                      size="sm"
                      onClick={() => onApprove(item)}
                      disabled={pendingSuggestionId === item.id}
                      data-testid={`button-approve-mrp-work-order-${item.id}`}
                    >
                      {pendingSuggestionId === item.id ? "Açılıyor…" : "Onayla ve iş emri aç"}
                    </Button>
                  ) : (
                    <Badge variant="outline">Önizleme · çalıştırınca onaylanabilir</Badge>
                  )
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            title="Yarı mamül önerisi yok"
            detail="Seçilen reçetelerde açıkça bağlanmış yarı mamül reçetesi bulunamadı."
          />
        )}
      </ManufacturingPanel>

      <ManufacturingPanel>
        <PanelHeading
          title="İstasyon kapasitesi"
          detail={`Tanımlı vardiya günlerinde ${result.planningStart} – ${result.planningEnd} arası uygun dakika. Çakışan önceki planların tüm istasyon yükü güvenli tarafta kalmak için ayrılır.`}
        />
        {result.capacities.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[570px] text-left text-xs">
              <thead className="legacy-table-head">
                <tr>
                  <th className="px-3 py-2">İstasyon</th>
                  <th className="px-3 py-2 text-right">Gerekli dk</th>
                  <th className="px-3 py-2 text-right">Önceki plan dk</th>
                  <th className="px-3 py-2 text-right">Uygun dk</th>
                  <th className="px-3 py-2 text-right">Eksik dk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.capacities.map((item) => (
                  <tr key={item.stationId} data-testid={`mrp-capacity-${item.stationId}`}>
                    <td className="px-3 py-2.5 font-medium">{item.stationName}</td>
                    <td className="px-3 py-2.5 text-right">{formatQuantity(item.requiredMinutes)}</td>
                    <td className="px-3 py-2.5 text-right">{formatQuantity(item.reservedMinutes ?? 0)}</td>
                    <td className="px-3 py-2.5 text-right">
                      {item.availableMinutes === null ? "Eksik" : formatQuantity(item.availableMinutes, 0)}
                    </td>
                    <td className={`px-3 py-2.5 text-right font-semibold ${item.shortageMinutes === null ? "text-slate-500" : item.shortageMinutes > 0 ? "text-amber-700" : "text-emerald-700"}`}>
                      {item.shortageMinutes === null ? "—" : formatQuantity(item.shortageMinutes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="Kapasite hesabı yok" detail="Seçilen ürün reçetelerinde operasyon rotası bulunamadı." />
        )}
      </ManufacturingPanel>
      <ManufacturingPanel className="xl:col-span-2">
        <PanelHeading
          title="Tahmini işçilik maliyeti"
          detail="Operasyon reçetesindeki kurulum ve ürün başı süreler, o adım için seçilen ücret oranıyla hesaplanır. Malzeme ve genel giderler dahil değildir."
          action={
            result.laborCost === undefined ? null : (
              <span className="text-sm font-bold text-[#18324c]" data-testid="mrp-labor-cost-total">
                {formatMoney(result.laborCost)}
              </span>
            )
          }
        />
        {result.laborCostDetails === undefined ? (
          <p className="p-4 text-xs text-muted-foreground" data-testid="mrp-labor-cost-unavailable">
            Bu geçmiş MRP kaydı işçilik maliyeti hesabı eklenmeden önce oluşturulmuş.
          </p>
        ) : result.laborCostDetails.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead className="legacy-table-head">
                <tr>
                  <th className="px-3 py-2">Sipariş / ürün</th>
                  <th className="px-3 py-2">Operasyon / istasyon</th>
                  <th className="px-3 py-2 text-right">Planlanan dk</th>
                  <th className="px-3 py-2">Ücret türü</th>
                  <th className="px-3 py-2 text-right">Saatlik</th>
                  <th className="px-3 py-2 text-right">İşçilik</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.laborCostDetails.map((item, index) => (
                  <tr
                    key={`${item.orderId}-${item.operationName}-${index}`}
                    data-testid={`mrp-labor-cost-row-${index}`}
                  >
                    <td className="px-3 py-2.5">
                      <span className="block font-medium">{item.orderNumber}</span>
                      <span className="text-[10px] text-muted-foreground">{item.productName}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="block font-medium">{item.operationName}</span>
                      <span className="text-[10px] text-muted-foreground">{item.stationName}</span>
                    </td>
                    <td className="px-3 py-2.5 text-right">{formatQuantity(item.plannedMinutes)}</td>
                    <td className="px-3 py-2.5">{wageRateLabel(item.wageRateType)}</td>
                    <td className="px-3 py-2.5 text-right">{formatMoney(item.hourlyRate)}</td>
                    <td className="px-3 py-2.5 text-right font-semibold">{formatMoney(item.laborCost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="İşçilik hesabı yok" detail="Seçilen siparişlerde hesaplanabilir operasyon süresi bulunamadı." />
        )}
      </ManufacturingPanel>
    </div>
  );
}

export function MrpPlanningPage() {
  const client = useQueryClient();
  const ordersQuery = useGetOrders();
  const history = useGetMrpRuns();
  const previewMutation = usePreviewMrp();
  const runMutation = useRunMrp();
  const approveMutation = useApproveMrpWorkOrderSuggestion();
  const [selected, setSelected] = useState<string[]>([]);
  const [planningStart, setPlanningStart] = useState("");
  const [planningEnd, setPlanningEnd] = useState("");
  const [preview, setPreview] = useState<MrpPreview>();
  const [expandedRun, setExpandedRun] = useState<string>();
  const [notice, setNotice] = useState("");
  const [justRunOrderIds, setJustRunOrderIds] = useState<string[]>([]);
  const orders = ordersQuery.data ?? [];
  const activeOrders = useMemo(() => orders.filter((order) => isActiveOrder(order.status)), [orders]);
  const previouslyPlanned = useMemo(
    () => new Set([
      ...(history.data?.flatMap((run) => run.result.orders.map((order) => order.orderId)) ?? []),
      ...justRunOrderIds,
    ]),
    [history.data, justRunOrderIds],
  );
  const selectableOrders = activeOrders.filter((order) => !previouslyPlanned.has(order.id));
  const allSelected = selectableOrders.length > 0 && selectableOrders.every((order) => selected.includes(order.id));
  const request: MrpRequest | undefined =
    selected.length && planningStart && planningEnd
      ? { orderIds: selected, planningStart, planningEnd }
      : undefined;
  const toggle = (id: string) => {
    setPreview(undefined);
    setNotice("");
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };
  const toggleAll = () => {
    setPreview(undefined);
    setNotice("");
    setSelected(allSelected ? [] : selectableOrders.map((order) => order.id));
  };
  const updateStart = (value: string) => {
    setPlanningStart(value);
    setPreview(undefined);
    setNotice("");
  };
  const updateEnd = (value: string) => {
    setPlanningEnd(value);
    setPreview(undefined);
    setNotice("");
  };
  const previewIsPending = previewMutation.isPending;
  const runIsPending = runMutation.isPending;
  const canPreview = Boolean(
    request &&
      !history.isLoading &&
      !history.isError &&
      new Date(`${planningStart}T00:00:00`).getTime() <=
        new Date(`${planningEnd}T00:00:00`).getTime(),
  );
  const showPreview = () => {
    if (!request || !canPreview) return;
    setNotice("");
    previewMutation.mutate(
      { data: request },
      {
        onSuccess: (result) => setPreview(result),
      },
    );
  };
  const runMrp = () => {
    if (
      !request ||
      !preview?.readyToRun ||
      selected.some((orderId) => previouslyPlanned.has(orderId))
    ) return;
    runMutation.mutate(
      { data: request },
      {
        onSuccess: (run) => {
          setPreview(run.result);
          setJustRunOrderIds((current) => [
            ...new Set([
              ...current,
              ...run.result.orders.map((order) => order.orderId),
            ]),
          ]);
          setNotice("MRP çalıştırıldı ve sonuç kaydedildi.");
          void client.invalidateQueries({ queryKey: getGetMrpRunsQueryKey() });
        },
      },
    );
  };
  const approveWorkOrder = (runId: string, suggestion: MrpWorkOrderSuggestion) => {
    const approved = window.confirm(
      `${suggestion.productName} için ${suggestion.workOrderQuantity} ${suggestion.unit} miktarında planlı iş emri açılsın mı? Operatör seçimi boş bırakılacak.`,
    );
    if (!approved) return;
    approveMutation.mutate(
      { id: runId, suggestionId: suggestion.id },
      {
        onSuccess: () => {
          setNotice("Yarı mamül iş emri oluşturuldu; operatör seçimi boş bırakıldı.");
          void client.invalidateQueries({ queryKey: getGetMrpRunsQueryKey() });
          void client.invalidateQueries({ queryKey: getGetWorkOrdersQueryKey() });
        },
      },
    );
  };

  return (
    <div className="animate-rise">
      <ManufacturingHeader
        eyebrow="Malzeme ihtiyaç planlaması"
        title="Planlama / MRP"
        description="Siparişleri seçin, planlama aralığını belirleyin ve reçete, gerçek stok, vardiya ve istasyon kapasitesiyle önizleyin."
      />
      {notice ? (
        <p className="mb-3 flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800" data-testid="status-mrp-run">
          <CheckCircle2 className="size-4" /> {notice}
        </p>
      ) : null}
      {approveMutation.error ? (
        <p className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">
          {errorMessage(approveMutation.error)}
        </p>
      ) : null}
      <ManufacturingPanel>
        <PanelHeading
          title="Planlamaya alınacak siparişler"
          detail="Tamamlanmış veya iptal edilmiş siparişler seçilemez."
        />
        <div className="grid gap-3 border-b border-border bg-slate-50/70 p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label>
            <span className="control-label">Planlama başlangıcı</span>
            <Input type="date" value={planningStart} onChange={(event) => updateStart(event.target.value)} data-testid="input-mrp-start-date" />
          </label>
          <label>
            <span className="control-label">Planlama bitişi</span>
            <Input type="date" min={planningStart || undefined} value={planningEnd} onChange={(event) => updateEnd(event.target.value)} data-testid="input-mrp-end-date" />
          </label>
          <Button
            variant="outline"
            onClick={showPreview}
            disabled={!canPreview || previewIsPending || runIsPending}
            data-testid="button-preview-mrp"
          >
            {previewIsPending ? <RefreshCw className="size-3.5 animate-spin" /> : null}
            Önizlemeyi hesapla
          </Button>
        </div>
        {ordersQuery.isLoading ? (
          <LoadingState />
        ) : ordersQuery.isError ? (
          <div className="p-3">
            <QueryError onRetry={() => void ordersQuery.refetch()} />
          </div>
        ) : activeOrders.length ? (
          <div className="max-h-[340px] overflow-auto">
            <table className="w-full min-w-[650px] text-left text-xs">
              <thead className="legacy-table-head">
                <tr>
                  <th className="w-10 px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      aria-label="Planlanabilir tüm siparişleri seç"
                      data-testid="checkbox-select-all-orders"
                    />
                  </th>
                  <th className="px-3 py-2.5">Sipariş</th>
                  <th className="px-3 py-2.5">Müşteri / ürün</th>
                  <th className="px-3 py-2.5 text-right">Miktar</th>
                  <th className="px-3 py-2.5">Termin</th>
                  <th className="px-3 py-2.5">Durum</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {orders.map((order) => {
                  const alreadyPlanned = previouslyPlanned.has(order.id);
                  const selectable = isActiveOrder(order.status) && !alreadyPlanned;
                  return (
                    <tr
                      key={order.id}
                      className={selectable ? "hover:bg-sky-50/30" : "bg-slate-50/60 text-muted-foreground"}
                      data-testid={`row-planning-order-${order.id}`}
                    >
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={selected.includes(order.id)}
                          disabled={!selectable}
                          onChange={() => toggle(order.id)}
                          aria-label={`${order.orderNumber} seç`}
                          data-testid={`checkbox-planning-order-${order.id}`}
                        />
                      </td>
                      <td className="px-3 py-2.5 font-bold text-primary">{order.orderNumber}</td>
                      <td className="px-3 py-2.5">
                        <p className="font-medium">{order.customerName}</p>
                        <p className="text-[10px] text-muted-foreground">{order.productName}</p>
                      </td>
                      <td className="px-3 py-2.5 text-right">{formatQuantity(order.quantity, 0)}</td>
                      <td className="px-3 py-2.5">{new Intl.DateTimeFormat("tr-TR").format(new Date(order.dueDate))}</td>
                      <td className="px-3 py-2.5">
                        <Badge variant={alreadyPlanned ? "default" : selectable ? "secondary" : "outline"} className="text-[9px]">
                          {alreadyPlanned ? "MRP çalıştı" : order.status.replaceAll("_", " ")}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="Planlanabilir sipariş yok" detail="MRP için önce yeni, planlanan veya üretimde durumundaki bir sipariş kaydedin." />
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2.5">
          <span className="text-[10px] font-semibold text-sky-800" data-testid="text-mrp-selected-count">
            {selected.length} sipariş seçildi
          </span>
          <Button
            onClick={runMrp}
            disabled={!request || !preview?.readyToRun || selected.some((orderId) => previouslyPlanned.has(orderId)) || runIsPending || previewIsPending}
            data-testid="button-run-mrp"
          >
            {runIsPending ? <RefreshCw className="size-3.5 animate-spin" /> : null}
            Seçilen siparişler için MRP çalıştır
          </Button>
        </div>
      </ManufacturingPanel>

      {planningEnd && planningStart && planningEnd < planningStart ? (
        <p className="mt-2 text-xs text-red-700" data-testid="text-mrp-date-error">Planlama bitişi başlangıçtan önce olamaz.</p>
      ) : null}
      {history.isError ? (
        <div className="mt-3">
          <QueryError
            message="MRP geçmişi alınamadı; daha önce çalıştırılmış siparişlerin kontrolü yapılamıyor."
            onRetry={() => void history.refetch()}
          />
        </div>
      ) : null}
      {previewMutation.error ? (
        <p className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800" role="alert" data-testid="error-mrp-preview">
          {errorMessage(previewMutation.error)}
        </p>
      ) : null}
      {runMutation.error ? (
        <p className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800" role="alert" data-testid="error-mrp-run">
          {errorMessage(runMutation.error)}
        </p>
      ) : null}
      {preview ? (
        <section className="mt-3 space-y-3" data-testid="mrp-preview-result">
          <ManufacturingPanel>
            <div className={`flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3 ${preview.readyToRun ? "border-emerald-200 bg-emerald-50/70" : "border-amber-200 bg-amber-50/70"}`}>
              <div className="flex items-start gap-2.5">
                {preview.readyToRun ? <CheckCircle2 className="mt-0.5 size-4 text-emerald-700" /> : <AlertCircle className="mt-0.5 size-4 text-amber-700" />}
                <div>
                  <h2 className="text-xs font-bold text-[#18324c]">
                    {preview.readyToRun ? "Gerekli veriler tamamlandı" : "MRP çalıştırılmadan önce gereken veriler"}
                  </h2>
                  <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
                    {preview.readyToRun
                      ? "Malzeme veya kapasite açığı varsa aşağıda görünür; bu açıklar çalıştırmayı engellemez."
                      : "Aşağıdaki reçete, stok veya kapasite tanımlarını tamamlayıp önizlemeyi yeniden hesaplayın."}
                  </p>
                </div>
              </div>
              <Badge variant={preview.readyToRun ? "default" : "secondary"} className="text-[9px]">
                {preview.readyToRun ? "Çalıştırılabilir" : `${preview.blockingIssues.length} eksik`}
              </Badge>
            </div>
            {preview.blockingIssues.length ? (
              <ul className="space-y-1 border-b border-border px-4 py-3 text-[11px] text-amber-900" data-testid="list-mrp-blockers">
                {preview.blockingIssues.map((issue, index) => <li key={`${issue}-${index}`}>• {issue}</li>)}
              </ul>
            ) : null}
            <div className="grid gap-2 p-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-md bg-slate-50 p-3">
                <p className="control-label">Sipariş</p>
                <p className="mt-1 text-lg font-bold text-[#18324c]">{preview.orders.length}</p>
              </div>
              <div className="rounded-md bg-slate-50 p-3">
                <p className="control-label">Malzeme kalemi</p>
                <p className="mt-1 text-lg font-bold text-[#18324c]">{preview.materials.length}</p>
              </div>
              <div className="rounded-md bg-slate-50 p-3">
                <p className="control-label">Operasyon istasyonu</p>
                <p className="mt-1 text-lg font-bold text-[#18324c]">{preview.capacities.length}</p>
              </div>
              <div className="rounded-md bg-emerald-50 p-3">
                <p className="control-label">Tahmini işçilik</p>
                <p className="mt-1 text-lg font-bold text-emerald-800">
                  {preview.laborCost === undefined ? "—" : formatMoney(preview.laborCost)}
                </p>
              </div>
            </div>
          </ManufacturingPanel>
          <MrpResultTables result={preview} />
        </section>
      ) : null}

      <ManufacturingPanel className="mt-3">
        <PanelHeading
          title="MRP işlem geçmişi"
          detail="Her kayıt, çalıştırma anındaki sipariş, reçete, stok ve kapasite sonuçlarının anlık görüntüsüdür."
          action={<Clock3 className="size-4 text-sky-700" />}
        />
        {history.isLoading ? (
          <LoadingState />
        ) : history.isError ? (
          <div className="p-3"><QueryError onRetry={() => void history.refetch()} /></div>
        ) : history.data?.length ? (
          <div className="divide-y divide-border">
            {history.data.map((run) => (
              <div key={run.id} data-testid={`mrp-run-${run.id}`}>
                <button
                  className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-slate-50"
                  onClick={() => setExpandedRun(expandedRun === run.id ? undefined : run.id)}
                  data-testid={`button-toggle-mrp-run-${run.id}`}
                >
                  <span>
                    <span className="block text-xs font-semibold text-[#18324c]">Plan {run.result.planningStart} – {run.result.planningEnd}</span>
                    <span className="mt-1 block text-[10px] text-muted-foreground">
                      {formatDateTime(run.createdAt)} · {run.result.orders.length} sipariş · {run.result.materials.length} malzeme · {run.result.capacities.length} istasyon
                    </span>
                  </span>
                  <Badge variant="secondary" className="text-[9px]">
                    {run.result.materials.filter((item) => (item.shortageQuantity ?? 0) > 0).length} malzeme açığı · {run.result.capacities.filter((item) => (item.shortageMinutes ?? 0) > 0).length} kapasite açığı
                  </Badge>
                </button>
                {expandedRun === run.id ? (
                  <div className="space-y-3 border-t border-border bg-slate-50/60 p-3">
                    <div className="flex flex-wrap gap-2">
                      {run.result.orders.map((order) => (
                        <span key={order.orderId} className="rounded border border-border bg-white px-2 py-1 text-[10px]" data-testid={`mrp-run-order-${order.orderId}`}>
                          {order.orderNumber} · {order.productName} × {order.quantity}
                        </span>
                      ))}
                    </div>
                    <MrpResultTables
                      result={run.result}
                      runId={run.id}
                      onApprove={(suggestion) => approveWorkOrder(run.id, suggestion)}
                      pendingSuggestionId={
                        approveMutation.isPending
                          ? approveMutation.variables?.suggestionId
                          : undefined
                      }
                    />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="Henüz MRP çalıştırılmadı" detail="Önizleme tamamlanıp MRP çalıştırıldığında kaydedilen sonuçlar burada görünür." />
        )}
      </ManufacturingPanel>
    </div>
  );
}