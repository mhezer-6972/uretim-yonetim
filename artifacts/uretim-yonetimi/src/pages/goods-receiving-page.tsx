import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useFieldArray, useForm } from "react-hook-form";
import {
  AlertTriangle, ArrowDownToLine, ArrowRight, Barcode, Building2, Check, CheckCircle2, ChevronDown, ClipboardList,
  Clock3, FileText, Loader2, PackageCheck, Pencil, Plus, RefreshCw, Search, ScanLine, Trash2, Truck, X,
} from "lucide-react";
import {
  getGetGoodsReceiptsQueryKey, getGetPurchaseOrdersQueryKey,
  getGetPurchasingDepartmentsQueryKey,
  getGetPutawayTasksQueryKey, getGetStockBalancesQueryKey,
  getGetStockLocationBalancesQueryKey, getGetStockMovementsQueryKey, getGetStockTracesQueryKey,
  getGetWarehouseStockLocationsQueryKey,
  useCancelPurchaseOrder, useCompletePutawayTask, useCreatePurchasingDepartment,
  useCreateGoodsReceipt, useCreatePurchaseOrder, useGetAccounts, useGetGoodsReceipts,
  useGetAccountingWorkspace, useGetPurchaseOrders, useGetPurchasingDepartments, useGetPutawayTasks, useGetStockCards, useGetStockTraces,
  useUpdatePurchasingDepartment,
  useGetWarehouseStockLocations,
  useGetWarehouses, useUpdatePurchaseOrder, type GoodsReceiptInput, type PurchaseOrder,
  type PurchaseOrderInput, type PutawayTask,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";

const poLineSchema = z.object({
  itemType: z.enum(["stock", "expense"]),
  stockCardId: z.string().optional(),
  description: z.string().optional(),
  unit: z.string().min(1, "Birim gerekli."),
  departmentId: z.string().min(1, "Bölüm seçin."),
  responsibilityCenterId: z.string().min(1, "Sorumluluk merkezi seçin."),
  orderedQuantity: z.coerce.number().positive("Miktar sıfırdan büyük olmalı."),
  unitCost: z.coerce.number().min(0),
  vatRate: z.coerce.number().min(0).max(100),
  notes: z.string().optional(),
}).superRefine((line, ctx) => {
  if (line.itemType === "stock" && !line.stockCardId) ctx.addIssue({ code: "custom", path: ["stockCardId"], message: "Stok kartı seçin." });
  if (line.itemType === "expense" && !line.description?.trim()) ctx.addIssue({ code: "custom", path: ["description"], message: "Gider açıklaması girin." });
});
const poSchema = z.object({
  supplierId: z.string().min(1, "Tedarikçi seçin."), orderDate: z.string().min(1, "Sipariş tarihi gerekli."),
  expectedDate: z.string().optional(), currency: z.string().min(3).max(3), notes: z.string().optional(),
  items: z.array(poLineSchema).min(1, "En az bir satır ekleyin."),
});
type PoFormValues = z.infer<typeof poSchema>;

type ReceiptDraft = { receivedQuantity: string; damagedQuantity: string; notes: string; traces: { identifier: string; quantity: string; disposition: "usable" | "damaged" }[] };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const qty = (n: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 4 }).format(n);
const money = (n: number, currency = "TRY") => new Intl.NumberFormat("tr-TR", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
const dateLabel = (s: string) => s ? new Intl.DateTimeFormat("tr-TR").format(new Date(`${s.slice(0, 10)}T00:00:00`)) : "—";
const errorMessage = (error: unknown) => error && typeof error === "object" && "message" in error ? String(error.message) : "İşlem tamamlanamadı. Bilgileri kontrol edip yeniden deneyin.";

function StatePanel({ kind, title, detail, action }: { kind: "loading" | "error" | "empty"; title: string; detail: string; action?: ReactNode }) {
  const Icon = kind === "loading" ? Loader2 : kind === "error" ? AlertTriangle : PackageCheck;
  return <div className="flex min-h-36 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/30 px-5 py-8 text-center" role={kind === "error" ? "alert" : "status"} data-testid={`status-receiving-${kind}`}>
    <span className={`mb-3 grid size-10 place-items-center rounded-lg ${kind === "error" ? "bg-amber-100 text-amber-800" : "bg-accent text-accent-foreground"}`}><Icon className={`size-5 ${kind === "loading" ? "animate-spin" : ""}`} /></span>
    <p className="text-sm font-semibold">{title}</p><p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">{detail}</p>{action && <div className="mt-4">{action}</div>}
  </div>;
}
function StatusPill({ status, label }: { status: string; label: string }) {
  const styles: Record<string, string> = { draft: "border-slate-200 bg-slate-100 text-slate-700", open: "border-sky-200 bg-sky-50 text-sky-800", partially_received: "border-amber-200 bg-amber-50 text-amber-900", received: "border-emerald-200 bg-emerald-50 text-emerald-800", cancelled: "border-red-200 bg-red-50 text-red-800", posted: "border-teal-200 bg-teal-50 text-teal-900", pending: "border-amber-200 bg-amber-50 text-amber-900", completed: "border-emerald-200 bg-emerald-50 text-emerald-800", passed: "border-emerald-200 bg-emerald-50 text-emerald-800", failed: "border-red-200 bg-red-50 text-red-800", not_required: "border-slate-200 bg-slate-100 text-slate-700" };
  return <Badge variant="outline" className={`font-semibold ${styles[status] ?? ""}`} data-testid={`status-pill-${status}`}>{label}</Badge>;
}
function SectionTitle({ icon, eyebrow, title, detail, trailing }: { icon: ReactNode; eyebrow: string; title: string; detail: string; trailing?: ReactNode }) {
  return <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
    <div className="flex items-start gap-3"><span className="grid size-10 place-items-center rounded-lg border border-primary/15 bg-primary/10 text-primary">{icon}</span><div><p className="eyebrow">{eyebrow}</p><h2 className="mt-1 text-lg font-bold tracking-tight">{title}</h2><p className="mt-1 text-xs text-muted-foreground">{detail}</p></div></div>{trailing}
  </div>;
}

export default function GoodsReceivingPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [directOrderId] = useState(() => new URLSearchParams(window.location.search).get("purchaseOrderId"));
  const [tab, setTab] = useState<"orders" | "receipts" | "putaway" | "departments">("orders");
  const [search, setSearch] = useState("");
  const [orderStatus, setOrderStatus] = useState("all");
  const [orderDialog, setOrderDialog] = useState(false);
  const [editingOrder, setEditingOrder] = useState<PurchaseOrder | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<PurchaseOrder | null>(null);
  const [receiptDate, setReceiptDate] = useState(today());
  const [deliveryNote, setDeliveryNote] = useState("");
  const [invoiceReference, setInvoiceReference] = useState("");
  const [receiptNotes, setReceiptNotes] = useState("");
  const [receiptDrafts, setReceiptDrafts] = useState<Record<string, ReceiptDraft>>({});
  const [barcodeValue, setBarcodeValue] = useState("");
  const [scanMessage, setScanMessage] = useState("");
  const [traceCardId, setTraceCardId] = useState("");
  const [putawayTarget, setPutawayTarget] = useState<PutawayTask | null>(null);
  const [targetWarehouseId, setTargetWarehouseId] = useState("");
  const [targetLocationId, setTargetLocationId] = useState("");
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState("");
  const [newDepartmentName, setNewDepartmentName] = useState("");
  const [departmentError, setDepartmentError] = useState("");

  const ordersQuery = useGetPurchaseOrders({ ...(orderStatus !== "all" ? { status: orderStatus as "draft" | "open" | "partially_received" | "received" | "cancelled" } : {}), ...(search.trim() ? { search: search.trim() } : {}) });
  const receiptsQuery = useGetGoodsReceipts(search.trim() ? { search: search.trim() } : undefined);
  const putawayQuery = useGetPutawayTasks({ status: "pending" });
  const accountsQuery = useGetAccounts({ type: "supplier", includeSubcontractors: true });
  const departmentsQuery = useGetPurchasingDepartments();
  const accountingWorkspaceQuery = useGetAccountingWorkspace();
  const stockCardsQuery = useGetStockCards();
  const warehousesQuery = useGetWarehouses();
  const orders = ordersQuery.data ?? [];
  const receipts = receiptsQuery.data ?? [];
  const tasks = putawayQuery.data ?? [];
  const suppliers = (accountsQuery.data ?? []).filter((account) => account.active);
  const stockCards = stockCardsQuery.data ?? [];
  const warehouses = warehousesQuery.data ?? [];
  const departments = departmentsQuery.data ?? [];
  const activeDepartments = departments.filter((department) => department.active);
  const responsibilityCenters = (accountingWorkspaceQuery.data?.responsibilityCenters ?? []).filter((center) => center.active);
  const receivingWarehouse = warehouses.find((w) => w.code === "D-03");
  useEffect(() => {
    if (!directOrderId || ordersQuery.isLoading || ordersQuery.isError) return;
    if (!orders.some((order) => order.id === directOrderId)) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(`purchase-order-${directOrderId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [directOrderId, orders, ordersQuery.isError, ordersQuery.isLoading]);
  const selectedTraceCard = traceCardId;
  const traceQueryParams = { stockCardId: selectedTraceCard ?? "", warehouseId: receivingWarehouse?.id ?? "" };
  const tracesQuery = useGetStockTraces(traceQueryParams, { query: { enabled: Boolean(selectedTraceCard && receivingWarehouse?.id), queryKey: getGetStockTracesQueryKey(traceQueryParams) } });
  const putawayLocationsQuery = useGetWarehouseStockLocations(targetWarehouseId, {
    query: {
      enabled: Boolean(targetWarehouseId),
      queryKey: getGetWarehouseStockLocationsQueryKey(targetWarehouseId),
    },
  });
  const activePutawayLocations = (putawayLocationsQuery.data ?? []).filter((location) => location.isActive === "active");

  const createOrder = useCreatePurchaseOrder();
  const createDepartment = useCreatePurchasingDepartment();
  const updateDepartment = useUpdatePurchasingDepartment();
  const updateOrder = useUpdatePurchaseOrder();
  const cancelOrder = useCancelPurchaseOrder();
  const createReceipt = useCreateGoodsReceipt();
  const completePutaway = useCompletePutawayTask();
  const ordersKey = getGetPurchaseOrdersQueryKey();
  const receiptsKey = getGetGoodsReceiptsQueryKey();
  const departmentsKey = getGetPurchasingDepartmentsQueryKey();
  const tasksKey = getGetPutawayTasksQueryKey();
  const refreshStock = () => {
    void queryClient.invalidateQueries({ queryKey: getGetStockBalancesQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetStockLocationBalancesQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetStockMovementsQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetStockTracesQueryKey(traceQueryParams) });
  };
  const refreshOrders = () => { void queryClient.invalidateQueries({ queryKey: ordersKey }); };
  const refreshReceipts = () => { void queryClient.invalidateQueries({ queryKey: receiptsKey }); void queryClient.invalidateQueries({ queryKey: tasksKey }); };

  const blankOrderLine = () => ({ itemType: "stock" as const, stockCardId: "", description: "", unit: "adet", departmentId: "", responsibilityCenterId: "", orderedQuantity: 1, unitCost: 0, vatRate: 20, notes: "" });
  const orderForm = useForm<PoFormValues>({ resolver: zodResolver(poSchema), defaultValues: { supplierId: "", orderDate: today(), expectedDate: "", currency: "TRY", notes: "", items: [blankOrderLine()] } });
  const orderLines = useFieldArray({ control: orderForm.control, name: "items" });

  const openOrderForm = (order?: PurchaseOrder) => {
    setEditingOrder(order ?? null);
    orderForm.reset(order ? { supplierId: order.supplierId, orderDate: order.orderDate.slice(0, 10), expectedDate: order.expectedDate?.slice(0, 10) ?? "", currency: order.currency, notes: order.notes ?? "", items: order.items.map((line) => ({ itemType: line.itemType, stockCardId: line.stockCardId ?? "", description: line.description ?? "", unit: line.mainUnit, departmentId: line.departmentId ?? "", responsibilityCenterId: line.responsibilityCenterId ?? "", orderedQuantity: line.orderedQuantity, unitCost: line.unitCost, vatRate: line.vatRate, notes: line.notes ?? "" })) } : { supplierId: "", orderDate: today(), expectedDate: "", currency: "TRY", notes: "", items: [blankOrderLine()] });
    setOrderDialog(true);
  };
  const submitOrder = orderForm.handleSubmit(async (values) => {
    setMutationError("");
    const data: PurchaseOrderInput = { supplierId: values.supplierId, orderDate: values.orderDate, expectedDate: values.expectedDate || null, currency: values.currency.toUpperCase(), notes: values.notes || null, items: values.items.map((item) => ({ itemType: item.itemType, stockCardId: item.itemType === "stock" ? item.stockCardId || null : null, description: item.itemType === "expense" ? item.description?.trim() || null : null, unit: item.unit.trim(), departmentId: item.departmentId, responsibilityCenterId: item.responsibilityCenterId, orderedQuantity: Number(item.orderedQuantity), unitCost: Number(item.unitCost), vatRate: Number(item.vatRate), notes: item.notes || null })) };
    try {
      if (editingOrder) await updateOrder.mutateAsync({ id: editingOrder.id, data }); else await createOrder.mutateAsync({ data });
      refreshOrders(); setOrderDialog(false); toast({ title: editingOrder ? "Satın alma siparişi güncellendi" : "Satın alma siparişi oluşturuldu", description: "Sipariş kaydı yenilendi." });
    } catch (error) { setMutationError(errorMessage(error)); }
  });
  const addDepartment = async () => {
    const name = newDepartmentName.trim();
    if (!name) { setDepartmentError("Bölüm adı girin."); return; }
    setDepartmentError("");
    try {
      await createDepartment.mutateAsync({ data: { name } });
      setNewDepartmentName("");
      void queryClient.invalidateQueries({ queryKey: departmentsKey });
      toast({ title: "Bölüm eklendi", description: `${name} artık satın alma satırlarında seçilebilir.` });
    } catch (error) { setDepartmentError(errorMessage(error)); }
  };
  const setDepartmentActive = async (id: string, active: boolean) => {
    setDepartmentError("");
    try {
      await updateDepartment.mutateAsync({ id, data: { active } });
      void queryClient.invalidateQueries({ queryKey: departmentsKey });
    } catch (error) { setDepartmentError(errorMessage(error)); }
  };

  const startReceipt = (order: PurchaseOrder) => {
    setReceiptOrder(order); setReceiptDate(today()); setDeliveryNote(""); setInvoiceReference(""); setReceiptNotes(""); setBarcodeValue(""); setScanMessage("");
    setTraceCardId("");
    const fresh: Record<string, ReceiptDraft> = {};
    order.items.filter((line) => line.remainingQuantity > 0).forEach((line) => { fresh[line.id] = { receivedQuantity: "0", damagedQuantity: "0", notes: "", traces: [] }; });
    setReceiptDrafts(fresh); setTab("orders");
  };
  const patchReceiptDraft = (lineId: string, patch: Partial<ReceiptDraft>) => setReceiptDrafts((current) => ({ ...current, [lineId]: { ...(current[lineId] ?? { receivedQuantity: "0", damagedQuantity: "0", notes: "", traces: [] }), ...patch } }));
  const scanBarcode = (event: FormEvent) => {
    event.preventDefault();
    const scanned = barcodeValue.trim();
    if (!scanned || !receiptOrder) return;
    const matchedCard = stockCards.find((card) => card.barcode?.toLocaleLowerCase() === scanned.toLocaleLowerCase() || card.code.toLocaleLowerCase() === scanned.toLocaleLowerCase());
    const matchedLine = matchedCard && receiptOrder.items.find((line) => line.stockCardId === matchedCard.id && line.remainingQuantity > 0);
    if (!matchedLine) { setScanMessage("Barkod bu açık siparişte kalan bir satırla eşleşmedi."); return; }
    setReceiptDrafts((current) => { const draft = current[matchedLine.id] ?? { receivedQuantity: "0", damagedQuantity: "0", notes: "", traces: [] }; return { ...current, [matchedLine.id]: { ...draft, receivedQuantity: String((Number(draft.receivedQuantity) || 0) + 1) } }; });
    setTraceCardId(matchedCard.id);
    // Keep the match feedback explicit; barcode scans only identify the PO line and increment its counted quantity.
    setScanMessage(`${matchedLine.stockCode} · ${matchedLine.stockName} satırına 1 ${matchedLine.mainUnit} eklendi.`); setBarcodeValue("");
  };
  const addTrace = (lineId: string) => patchReceiptDraft(lineId, { traces: [...(receiptDrafts[lineId]?.traces ?? []), { identifier: "", quantity: "", disposition: "usable" }] });
  const patchTrace = (lineId: string, index: number, patch: Partial<ReceiptDraft["traces"][number]>) => patchReceiptDraft(lineId, { traces: (receiptDrafts[lineId]?.traces ?? []).map((trace, i) => i === index ? { ...trace, ...patch } : trace) });
  const removeTrace = (lineId: string, index: number) => patchReceiptDraft(lineId, { traces: (receiptDrafts[lineId]?.traces ?? []).filter((_, i) => i !== index) });
  const submitReceipt = async () => {
    if (!receiptOrder) return;
    setMutationError("");
    const items = receiptOrder.items.map((line) => {
      const draft = receiptDrafts[line.id]; const receivedQuantity = Number(draft?.receivedQuantity) || 0;
      return { purchaseOrderItemId: line.id, receivedQuantity, damagedQuantity: Number(draft?.damagedQuantity) || 0, traceAllocations: (draft?.traces ?? []).filter((t) => t.identifier.trim() && Number(t.quantity) > 0).map((t) => ({ identifier: t.identifier.trim(), quantity: Number(t.quantity), disposition: t.disposition })), notes: draft?.notes || null };
    }).filter((line) => line.receivedQuantity > 0);
    if (!items.length) { setMutationError("Teslim alınan miktarı olan en az bir satır girin."); return; }
    for (const item of items) {
      const source = receiptOrder.items.find((line) => line.id === item.purchaseOrderItemId);
      const traceMode = source?.trackingMode;
      if (traceMode && traceMode !== "none") {
        const allocated = item.traceAllocations.reduce((sum, a) => sum + a.quantity, 0);
        if (Math.abs(allocated - item.receivedQuantity) > 0.0001) { setMutationError(`${source?.stockCode}: lot/seri tahsis toplamı teslim miktarıyla aynı olmalı.`); return; }
        if (traceMode === "serial" && item.traceAllocations.some((a) => a.quantity !== 1)) { setMutationError(`${source?.stockCode}: seri numaralı her birim için miktar 1 olmalı.`); return; }
        const damagedTraceTotal = item.traceAllocations.filter((allocation) => allocation.disposition === "damaged").reduce((sum, allocation) => sum + allocation.quantity, 0);
        if (Math.abs(damagedTraceTotal - item.damagedQuantity) > 0.0001) { setMutationError(`${source?.stockCode}: hasarlı lot/seri tahsisi hasarlı miktarla aynı olmalı.`); return; }
      }
      if (item.damagedQuantity > item.receivedQuantity) { setMutationError(`${source?.stockCode}: hasarlı miktar teslim miktarını aşamaz.`); return; }
    }
    const data: GoodsReceiptInput = { purchaseOrderId: receiptOrder.id, receivedDate: receiptDate, deliveryNoteNumber: deliveryNote.trim() || null, supplierInvoiceNumber: invoiceReference.trim() || null, notes: receiptNotes.trim() || null, items };
    try {
      await createReceipt.mutateAsync({ data });
      refreshOrders(); refreshReceipts(); refreshStock(); setReceiptOrder(null);
      toast({ title: "Mal kabul kaydedildi", description: "Teslimat D-03 kabul alanına işlendi. Fatura numarası yalnızca referans olarak saklandı." });
    } catch (error) { setMutationError(errorMessage(error)); }
  };

  const activePutawayWarehouses = warehouses.filter((w) => w.type === "normal");
  const completeTask = async () => {
    if (!putawayTarget || !targetWarehouseId) return;
    setMutationError("");
    try {
      await completePutaway.mutateAsync({ id: putawayTarget.id, data: { targetWarehouseId, targetLocationId: targetLocationId.trim() || null } });
      void queryClient.invalidateQueries({ queryKey: tasksKey }); refreshStock(); setPutawayTarget(null);
      toast({ title: "Rafa yerleştirme tamamlandı", description: `${putawayTarget.stockCode} hedef depoya aktarıldı.` });
    } catch (error) { setMutationError(errorMessage(error)); }
  };
  const cancelOpenOrder = async (order: PurchaseOrder) => {
    if (!window.confirm(`${order.orderNumber} siparişini iptal etmek istediğinize emin misiniz?`)) return;
    setBusyOrderId(order.id); setMutationError("");
    try { await cancelOrder.mutateAsync({ id: order.id }); refreshOrders(); toast({ title: "Sipariş iptal edildi", description: order.orderNumber }); }
    catch (error) { setMutationError(errorMessage(error)); } finally { setBusyOrderId(null); }
  };
  const pendingPutawayCount = tasks.filter((task) => task.status === "pending").length;
  const postedReceiptCount = receipts.filter((receipt) => receipt.status === "posted").length;
  const openOrderCount = orders.filter((order) => ["open", "partially_received"].includes(order.status)).length;

  return <main className="mx-auto min-h-[100dvh] max-w-[1560px] space-y-6 px-4 py-5 md:px-7 md:py-7" data-testid="page-goods-receiving">
    <header className="relative overflow-hidden rounded-xl border border-[#24415a] bg-[#102b43] px-5 py-5 text-white shadow-sm md:px-7">
      <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-[38%] opacity-25 md:block" style={{ backgroundImage: "linear-gradient(90deg,transparent,rgba(66,174,196,.24)), repeating-linear-gradient(135deg,transparent 0 12px,rgba(255,255,255,.08) 12px 13px)" }} />
      <div className="relative flex flex-wrap items-end justify-between gap-5">
        <div><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-cyan-200"><span className="size-1.5 rounded-full bg-cyan-300" /> Tedarik · Depo · Kalite</div><h1 className="mt-2 font-serif text-3xl font-semibold tracking-[-.035em] md:text-4xl">Mal Kabul</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">Satın alma siparişini teslimatla eşleştirin. Her miktar, hasar ve izlenebilirlik kaydı aynı kabulde tutulur.</p></div>
        <div className="flex flex-wrap gap-2 text-xs"><div className="rounded-md border border-white/15 bg-white/5 px-3 py-2"><span className="block text-[10px] uppercase tracking-wider text-slate-300">Mal kabul alanı</span><span className="mono mt-1 block font-bold" data-testid="text-receiving-warehouse">{receivingWarehouse ? `${receivingWarehouse.code} · ${receivingWarehouse.name}` : "D-03 · depo aranıyor"}</span></div><div className="rounded-md border border-white/15 bg-white/5 px-3 py-2"><span className="block text-[10px] uppercase tracking-wider text-slate-300">Açık sipariş</span><span className="mono mt-1 block text-lg font-bold" data-testid="metric-open-purchase-orders">{openOrderCount}</span></div><div className="rounded-md border border-white/15 bg-white/5 px-3 py-2"><span className="block text-[10px] uppercase tracking-wider text-slate-300">Raf bekleyen</span><span className="mono mt-1 block text-lg font-bold" data-testid="metric-pending-putaway">{pendingPutawayCount}</span></div></div>
      </div>
    </header>

    {(mutationError || (!receivingWarehouse && !warehousesQuery.isLoading && !warehousesQuery.isError)) && <div role="alert" aria-live="assertive" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950" data-testid="alert-receiving-error"><span>{mutationError || "D-03 kodlu mal kabul deposu bulunamadı. Yeni depo oluşturulmadı; mal kabul kaydı açılamaz."}</span>{mutationError && <button type="button" className="rounded px-2 py-1 font-semibold underline" onClick={() => setMutationError("")} data-testid="button-dismiss-receiving-error">Kapat</button>}</div>}

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <button type="button" onClick={() => setTab("orders")} className={`flex min-h-[70px] items-center gap-3 rounded-lg border px-4 text-left transition-colors ${tab === "orders" ? "border-primary/50 bg-primary/5 shadow-sm" : "border-border bg-card hover:bg-muted/50"}`} data-testid="tab-purchase-orders"><span className="grid size-9 place-items-center rounded-md bg-sky-100 text-sky-800"><ClipboardList className="size-4" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-bold">Satın alma siparişleri</span><span className="mt-0.5 block text-xs text-muted-foreground">Açık sipariş ve teslim alma</span></span><ChevronDown className={`size-4 text-muted-foreground transition-transform ${tab === "orders" ? "-rotate-90" : ""}`} /></button>
      <button type="button" onClick={() => setTab("receipts")} className={`flex min-h-[70px] items-center gap-3 rounded-lg border px-4 text-left transition-colors ${tab === "receipts" ? "border-primary/50 bg-primary/5 shadow-sm" : "border-border bg-card hover:bg-muted/50"}`} data-testid="tab-posted-receipts"><span className="grid size-9 place-items-center rounded-md bg-teal-100 text-teal-800"><ArrowDownToLine className="size-4" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-bold">Kaydedilmiş kabuller</span><span className="mt-0.5 block text-xs text-muted-foreground">{postedReceiptCount} kayıt · irsaliye ve fatura referansı</span></span><ChevronDown className={`size-4 text-muted-foreground transition-transform ${tab === "receipts" ? "-rotate-90" : ""}`} /></button>
      <button type="button" onClick={() => setTab("putaway")} className={`flex min-h-[70px] items-center gap-3 rounded-lg border px-4 text-left transition-colors ${tab === "putaway" ? "border-primary/50 bg-primary/5 shadow-sm" : "border-border bg-card hover:bg-muted/50"}`} data-testid="tab-putaway"><span className="grid size-9 place-items-center rounded-md bg-amber-100 text-amber-800"><Truck className="size-4" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-bold">Rafa yerleştirme</span><span className="mt-0.5 block text-xs text-muted-foreground">{pendingPutawayCount} işlem hedef konum bekliyor</span></span><ChevronDown className={`size-4 text-muted-foreground transition-transform ${tab === "putaway" ? "-rotate-90" : ""}`} /></button>
      <button type="button" onClick={() => setTab("departments")} className={`flex min-h-[70px] items-center gap-3 rounded-lg border px-4 text-left transition-colors ${tab === "departments" ? "border-primary/50 bg-primary/5 shadow-sm" : "border-border bg-card hover:bg-muted/50"}`} data-testid="tab-purchasing-departments"><span className="grid size-9 place-items-center rounded-md bg-indigo-100 text-indigo-800"><Building2 className="size-4" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-bold">Bölümler ve maliyet</span><span className="mt-0.5 block text-xs text-muted-foreground">{activeDepartments.length} etkin bölüm · sorumluluk merkezi</span></span><ChevronDown className={`size-4 text-muted-foreground transition-transform ${tab === "departments" ? "-rotate-90" : ""}`} /></button>
    </div>

    {tab === "departments" && <section className="legacy-panel animate-rise p-4 md:p-6" data-testid="section-purchasing-departments">
      <SectionTitle icon={<Building2 className="size-5" />} eyebrow="Maliyet dağılımı" title="Bölümler ve sorumluluk merkezleri" detail="Her satın alma satırına bölüm ve muhasebe sorumluluk merkezi atayın. Bölümler sipariş yönetiminde, merkezler FVYS / Muhasebe tanımlarında yönetilir." />
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(280px,.8fr)_1.2fr]">
        <form onSubmit={(event) => { event.preventDefault(); void addDepartment(); }} className="rounded-lg border border-border bg-muted/20 p-4">
          <h3 className="text-sm font-bold">Yeni bölüm</h3>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Örnek: Üretim, İdari İşler, Bakım, Mutfak veya Kalite.</p>
          <div className="mt-3 flex gap-2"><Input value={newDepartmentName} onChange={(event) => setNewDepartmentName(event.target.value)} maxLength={120} placeholder="Bölüm adı" data-testid="input-purchasing-department-name" /><Button type="submit" disabled={createDepartment.isPending} className="shrink-0 gap-1.5" data-testid="button-create-purchasing-department"><Plus className="size-4" /> Ekle</Button></div>
          {departmentError && <p role="alert" className="mt-2 text-xs text-destructive" data-testid="text-purchasing-department-error">{departmentError}</p>}
        </form>
        <div className="rounded-lg border border-border">
          <div className="border-b border-border px-4 py-3"><h3 className="text-sm font-bold">Etkin sorumluluk merkezleri</h3><p className="mt-1 text-xs text-muted-foreground">Satın alma satırında seçilen merkez stok giriş hareketine aktarılır.</p></div>
          {accountingWorkspaceQuery.isLoading ? <p className="p-4 text-sm text-muted-foreground">Merkezler yükleniyor…</p> : accountingWorkspaceQuery.isError ? <p className="p-4 text-sm text-destructive">FVYS / Muhasebe merkezleri yüklenemedi. Muhasebe tanımlarını kontrol edin.</p> : responsibilityCenters.length ? <div className="divide-y divide-border">{responsibilityCenters.map((center) => <div key={center.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm"><span className="mono font-semibold">{center.code}</span><span className="min-w-0 flex-1 truncate">{center.name}</span><Badge variant="outline">Etkin</Badge></div>)}</div> : <p className="p-4 text-sm text-muted-foreground">Henüz etkin sorumluluk merkezi yok. FVYS / Muhasebe bölümünde merkez tanımı oluşturun.</p>}
        </div>
      </div>
      {departmentsQuery.isLoading ? <p className="mt-5 text-sm text-muted-foreground">Bölüm listesi yükleniyor…</p> : departmentsQuery.isError ? <StatePanel kind="error" title="Bölüm listesi yüklenemedi" detail={errorMessage(departmentsQuery.error)} action={<Button variant="outline" onClick={() => void departmentsQuery.refetch()}>Yeniden dene</Button>} /> : <div className="mt-5 overflow-hidden rounded-lg border border-border">
        <div className="border-b border-border bg-muted/30 px-4 py-3"><h3 className="text-sm font-bold">Bölüm listesi</h3></div>
        {departments.length ? <div className="divide-y divide-border">{departments.map((department) => <div key={department.id} className="flex flex-wrap items-center gap-3 px-4 py-3"><span className="min-w-0 flex-1 text-sm font-semibold">{department.name}</span><StatusPill status={department.active ? "completed" : "cancelled"} label={department.active ? "Etkin" : "Pasif"} /><Button variant="outline" size="sm" onClick={() => void setDepartmentActive(department.id, !department.active)} disabled={updateDepartment.isPending} data-testid={`button-toggle-department-${department.id}`}>{department.active ? "Pasifleştir" : "Etkinleştir"}</Button></div>)}</div> : <p className="p-6 text-center text-sm text-muted-foreground">Henüz bölüm yok. İlk bölümü yukarıdan ekleyin.</p>}
      </div>}
      {departmentError && <p role="alert" className="mt-3 text-sm text-destructive">{departmentError}</p>}
    </section>}

    {tab === "orders" && <section className="legacy-panel animate-rise p-4 md:p-6" data-testid="section-purchase-orders">
      <SectionTitle icon={<ClipboardList className="size-5" />} eyebrow="Satın alma" title="Sipariş karşılama" detail="Siparişi düzenleyin veya kısmi / tam teslimatı sipariş satırlarına işleyin." trailing={<Button onClick={() => openOrderForm()} className="gap-2" data-testid="button-create-purchase-order"><Plus className="size-4" /> Yeni sipariş</Button>} />
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Sipariş no veya tedarikçi ara" className="pl-9" data-testid="input-receiving-search" /></div>
        <div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">Durum</span><Select value={orderStatus} onValueChange={setOrderStatus}><SelectTrigger className="w-[190px]" data-testid="select-purchase-order-status"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Tüm siparişler</SelectItem><SelectItem value="draft">Taslak</SelectItem><SelectItem value="open">Açık</SelectItem><SelectItem value="partially_received">Kısmi teslim</SelectItem><SelectItem value="received">Teslim alındı</SelectItem><SelectItem value="cancelled">İptal</SelectItem></SelectContent></Select></div>
      </div>
      {ordersQuery.isLoading ? <div className="mt-5 space-y-3" role="status" aria-live="polite" data-testid="status-loading-purchase-orders">{[1,2,3].map((n) => <div key={n} className="skeleton h-16 rounded-md" />)}</div> : ordersQuery.isError ? <div className="mt-5"><StatePanel kind="error" title="Siparişler yüklenemedi" detail={errorMessage(ordersQuery.error)} action={<Button variant="outline" onClick={() => void ordersQuery.refetch()} className="gap-2" data-testid="button-retry-purchase-orders"><RefreshCw className="size-3.5" /> Yeniden yükle</Button>} /></div> : orders.length === 0 ? <div className="mt-5"><StatePanel kind="empty" title="Eşleşen satın alma siparişi yok" detail="Arama veya durum filtresini değiştirin ya da yeni bir sipariş oluşturun." action={<Button variant="outline" onClick={() => openOrderForm()} className="gap-2" data-testid="button-empty-create-order"><Plus className="size-4" /> Sipariş oluştur</Button>} /></div> : <div className="mt-5 space-y-3">
        {directOrderId && !ordersQuery.isLoading && !orders.some((order) => order.id === directOrderId) && <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="purchase-order-deeplink-not-found">Sipariş bu ortamda bulunamadı. Test/Canlı ortamını ve erişim yetkinizi kontrol edin.</p>}
        {orders.map((order) => <article key={order.id} id={`purchase-order-${order.id}`} className={`overflow-hidden rounded-lg border bg-card ${order.id === directOrderId ? "border-primary ring-2 ring-primary/20" : "border-border"}`} data-testid={`card-purchase-order-${order.id}`}>
          <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5 md:items-center"><div className="flex min-w-[220px] flex-1 items-start gap-3"><span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-md bg-muted text-primary"><FileText className="size-4" /></span><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="mono text-sm font-bold" data-testid={`text-order-number-${order.id}`}>{order.orderNumber}</span><StatusPill status={order.status} label={{ draft: "Taslak", open: "Açık", partially_received: "Kısmi teslim", received: "Teslim alındı", cancelled: "İptal" }[order.status] ?? order.status} /></div><p className="mt-1 truncate text-sm font-semibold">{order.supplierName}</p><p className="mt-1 text-xs text-muted-foreground">Sipariş {dateLabel(order.orderDate)} · Beklenen {dateLabel(order.expectedDate ?? "")}</p></div></div>
            <div className="text-right"><p className="mono text-sm font-bold">{money(order.totalGross, order.currency)}</p><p className="mt-1 text-xs text-muted-foreground">{order.items.length} satır</p></div>
            <div className="flex w-full flex-wrap items-center gap-2 border-t border-border pt-3 md:w-auto md:border-0 md:pt-0">
              {(["draft", "open", "partially_received"].includes(order.status)) && <><Button variant="outline" size="sm" onClick={() => openOrderForm(order)} className="gap-1.5" data-testid={`button-edit-order-${order.id}`}><Pencil className="size-3.5" /> Düzenle</Button>{order.status !== "draft" && <Button size="sm" onClick={() => startReceipt(order)} disabled={!receivingWarehouse} className="gap-1.5" data-testid={`button-receive-order-${order.id}`}><ArrowDownToLine className="size-3.5" /> Teslim al</Button>}<Button variant="ghost" size="sm" onClick={() => void cancelOpenOrder(order)} disabled={busyOrderId === order.id || cancelOrder.isPending} className="gap-1.5 text-muted-foreground hover:text-destructive" data-testid={`button-cancel-order-${order.id}`}><X className="size-3.5" /> İptal et</Button></>}
              {order.status === "draft" && <span className="text-xs text-muted-foreground">Taslak sipariş mal kabul için açılmadan önce güncellenebilir.</span>}
            </div>
          </div>
           <div className="overflow-x-auto border-t border-border bg-muted/20"><table className="w-full min-w-[880px] text-left text-xs"><thead><tr className="legacy-table-head"><th className="px-4 py-2.5">Ürün / gider · bölüm · merkez</th><th className="px-3 py-2.5 text-right">Sipariş</th><th className="px-3 py-2.5 text-right">Teslim</th><th className="px-3 py-2.5 text-right">Kalan</th><th className="px-4 py-2.5 text-right">Birim fiyat</th></tr></thead><tbody>{order.items.map((line) => <tr key={line.id} className="border-t border-border/70"><td className="px-4 py-2.5"><span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold">{line.itemType === "stock" ? "STOK" : "GİDER"}</span><span className="ml-2 mono font-semibold">{line.stockCode ?? ""}</span><span className="ml-2 text-muted-foreground">{line.stockName}</span><span className="mt-1 block text-[10px] text-muted-foreground">{line.departmentName ?? "Bölüm yok"} · {line.responsibilityCenterCode ? `${line.responsibilityCenterCode} · ` : ""}{line.responsibilityCenterName ?? "Merkez yok"}</span>{line.trackingMode && line.trackingMode !== "none" && <span className="ml-2 rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-accent-foreground">{line.trackingMode === "lot" ? "LOT" : "SERİ"} TAKİPLİ</span>}</td><td className="px-3 py-2.5 text-right mono">{qty(line.orderedQuantity)} {line.mainUnit}</td><td className="px-3 py-2.5 text-right mono">{qty(line.receivedQuantity)}</td><td className="px-3 py-2.5 text-right mono font-semibold">{qty(line.remainingQuantity)}</td><td className="px-4 py-2.5 text-right mono">{money(line.unitCost, order.currency)}</td></tr>)}</tbody></table></div>
        </article>)}
      </div>}
    </section>}

    {tab === "receipts" && <section className="legacy-panel animate-rise p-4 md:p-6" data-testid="section-posted-receipts">
      <SectionTitle icon={<ArrowDownToLine className="size-5" />} eyebrow="Stok girişi" title="Kaydedilmiş mal kabuller" detail="Kabul edilen toplam, hasarlı miktar ve kalite kontrol bekleyen satırları ayrı ayrı izleyin." trailing={<div className="rounded-md border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900" data-testid="note-invoice-reference-only">Fatura numarası yalnızca referanstır; fatura / borç kaydı oluşturmaz.</div>} />
      {receiptsQuery.isLoading ? <div className="mt-5 space-y-3" data-testid="status-loading-goods-receipts">{[1,2].map((n) => <div key={n} className="skeleton h-20 rounded-md" />)}</div> : receiptsQuery.isError ? <div className="mt-5"><StatePanel kind="error" title="Mal kabul geçmişi yüklenemedi" detail={errorMessage(receiptsQuery.error)} action={<Button variant="outline" onClick={() => void receiptsQuery.refetch()} data-testid="button-retry-goods-receipts"><RefreshCw className="mr-2 size-3.5" /> Yeniden yükle</Button>} /></div> : receipts.length === 0 ? <div className="mt-5"><StatePanel kind="empty" title="Henüz kaydedilmiş mal kabul yok" detail="Açık bir satın alma siparişinde Teslim al işlemini başlatın. Kabul sonrası stok D-03 alanına kaydedilir." /></div> : <div className="mt-5 space-y-3">{receipts.map((receipt) => <article key={receipt.id} className="rounded-lg border border-border bg-card" data-testid={`card-goods-receipt-${receipt.id}`}>
        <div className="flex flex-wrap items-start justify-between gap-4 p-4"><div><div className="flex flex-wrap items-center gap-2"><span className="mono font-bold" data-testid={`text-receipt-number-${receipt.id}`}>{receipt.receiptNumber}</span><StatusPill status={receipt.status} label={receipt.status === "posted" ? "Kaydedildi" : "İptal"} /><span className="text-xs text-muted-foreground">Sipariş {receipt.orderNumber}</span></div><p className="mt-1 text-sm font-semibold">{receipt.supplierName}</p><p className="mt-1 text-xs text-muted-foreground">{dateLabel(receipt.receivedDate)} · {receipt.receivingWarehouseName}</p></div><div className="grid grid-cols-2 gap-x-5 gap-y-1 text-xs"><span className="text-muted-foreground">İrsaliye</span><span className="mono text-right">{receipt.deliveryNoteNumber || "—"}</span><span className="text-muted-foreground">Fatura referansı</span><span className="mono text-right">{receipt.supplierInvoiceNumber || "—"}</span></div></div>
        <div className="overflow-x-auto border-t border-border"><table className="w-full min-w-[900px] text-left text-xs"><thead><tr className="legacy-table-head"><th className="px-4 py-2.5">Ürün / gider · bölüm · merkez</th><th className="px-3 py-2.5 text-right">Teslim toplamı</th><th className="px-3 py-2.5 text-right">Hasarlı</th><th className="px-3 py-2.5 text-right">Kullanılabilir</th><th className="px-3 py-2.5">Kontrol durumu</th><th className="px-4 py-2.5">İz kaydı</th></tr></thead><tbody>{receipt.items.map((line) => <tr key={line.id} className="border-t border-border/70"><td className="px-4 py-3"><span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold">{line.itemType === "stock" ? "STOK" : "GİDER"}</span><span className="ml-2 mono font-semibold">{line.stockCode ?? ""}</span><span className="ml-2 text-muted-foreground">{line.stockName}</span><span className="mt-1 block text-[10px] text-muted-foreground">{line.departmentName ?? "Bölüm yok"} · {line.responsibilityCenterCode ? `${line.responsibilityCenterCode} · ` : ""}{line.responsibilityCenterName ?? "Merkez yok"}</span></td><td className="px-3 py-3 text-right mono">{qty(line.receivedQuantity)} {line.mainUnit}</td><td className="px-3 py-3 text-right mono font-semibold text-amber-800">{qty(line.damagedQuantity)} {line.mainUnit}</td><td className="px-3 py-3 text-right mono">{qty(line.usableQuantity)} {line.mainUnit}</td><td className="px-3 py-3"><div className="flex flex-wrap items-center gap-1.5"><StatusPill status={line.inspectionStatus} label={{ pending: "Kalite bekliyor", passed: "Kontrol geçti", failed: "Kontrol başarısız", not_required: "Kontrol gerekmiyor" }[line.inspectionStatus] ?? line.inspectionStatus} />{line.inspectionStatus === "pending" && <span className="text-[10px] text-muted-foreground">Kullanılabilir miktar kalite onayı anlamına gelmez.</span>}</div></td><td className="px-4 py-3">{line.traceAllocations.length ? line.traceAllocations.map((trace, i) => <div key={`${trace.identifier}-${i}`} className="mono text-[11px]">{trace.identifier} · {qty(trace.quantity)} ({trace.disposition === "damaged" ? "hasarlı" : "kullanılabilir"})</div>) : <span className="text-muted-foreground">Takip gerekmiyor</span>}</td></tr>)}</tbody></table></div>
      </article>)}</div>}
    </section>}

    {tab === "putaway" && <section className="legacy-panel animate-rise p-4 md:p-6" data-testid="section-putaway-tasks">
      <SectionTitle icon={<PackageCheck className="size-5" />} eyebrow="Depo operasyonu" title="Rafa yerleştirme" detail="Kabul alanındaki kullanılabilir malzemeyi hedef depo ve raf konumuna taşıyın." trailing={<div className="flex items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"><Clock3 className="size-4" /> {pendingPutawayCount} bekliyor</div>} />
      {putawayQuery.isLoading ? <div className="mt-5 space-y-3" data-testid="status-loading-putaway">{[1,2].map((n) => <div key={n} className="skeleton h-20 rounded-md" />)}</div> : putawayQuery.isError ? <div className="mt-5"><StatePanel kind="error" title="Yerleştirme görevleri yüklenemedi" detail={errorMessage(putawayQuery.error)} action={<Button variant="outline" onClick={() => void putawayQuery.refetch()} data-testid="button-retry-putaway"><RefreshCw className="mr-2 size-3.5" /> Yeniden yükle</Button>} /></div> : tasks.length === 0 ? <div className="mt-5"><StatePanel kind="empty" title="Bekleyen yerleştirme görevi yok" detail="Kaydedilmiş bir kabulden sonra oluşturulan görevler burada görünür." /></div> : <div className="mt-5 divide-y divide-border rounded-lg border border-border">{tasks.map((task) => <article key={task.id} className="flex flex-col gap-4 p-4 md:flex-row md:items-center" data-testid={`row-putaway-task-${task.id}`}><div className="grid size-10 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-800"><PackageCheck className="size-5" /></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="mono text-sm font-bold">{task.stockCode}</span><StatusPill status={task.status} label="Yerleştirme bekliyor" /><span className="mono text-xs text-muted-foreground">{task.receiptNumber} / {task.purchaseOrderNumber}</span></div><p className="mt-1 truncate text-sm font-semibold">{task.stockName}</p><p className="mt-1 text-xs text-muted-foreground">Kaynak: {task.sourceWarehouseName} · <span className="mono font-semibold">{qty(task.quantity)} {task.mainUnit}</span></p></div><Button onClick={() => { setPutawayTarget(task); setTargetWarehouseId(""); setTargetLocationId(""); }} className="gap-2" data-testid={`button-start-putaway-${task.id}`}><ArrowRight className="size-4" /> Hedef seç</Button></article>)}</div>}
    </section>}

    <Dialog open={orderDialog} onOpenChange={setOrderDialog}><DialogContent className="max-h-[92dvh] max-w-4xl overflow-y-auto" data-testid="dialog-purchase-order"><DialogHeader><DialogTitle>{editingOrder ? "Satın alma siparişini düzenle" : "Yeni satın alma siparişi"}</DialogTitle><DialogDescription>Tedarikçiyi ve sipariş satırlarını kaydedin. Sipariş tarihi ve miktarlar stok hareketi oluşturmaz.</DialogDescription></DialogHeader>
      {accountsQuery.isLoading || stockCardsQuery.isLoading || departmentsQuery.isLoading || accountingWorkspaceQuery.isLoading ? <div className="space-y-3 py-5" role="status" data-testid="status-loading-order-form"><div className="skeleton h-10 rounded-md" /><div className="skeleton h-28 rounded-md" /></div> : accountsQuery.isError || stockCardsQuery.isError || departmentsQuery.isError || accountingWorkspaceQuery.isError ? <StatePanel kind="error" title="Form verileri yüklenemedi" detail="Tedarikçi, stok kartı, bölüm veya sorumluluk merkezi listesine erişilemedi." action={<Button variant="outline" onClick={() => { void accountsQuery.refetch(); void stockCardsQuery.refetch(); void departmentsQuery.refetch(); void accountingWorkspaceQuery.refetch(); }} data-testid="button-retry-order-form"><RefreshCw className="mr-2 size-4" /> Yeniden dene</Button>} /> : <Form {...orderForm}><form onSubmit={submitOrder} className="space-y-5">
        <div className="grid gap-4 md:grid-cols-4"><FormField control={orderForm.control} name="supplierId" render={({ field }) => <FormItem className="md:col-span-2"><FormLabel>Tedarikçi</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger data-testid="select-order-supplier"><SelectValue placeholder="Tedarikçi seçin" /></SelectTrigger></FormControl><SelectContent>{suppliers.map((supplier) => <SelectItem key={supplier.id} value={supplier.id}>{supplier.code ? `${supplier.code} · ` : ""}{supplier.name}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>} />
          <FormField control={orderForm.control} name="orderDate" render={({ field }) => <FormItem><FormLabel>Sipariş tarihi</FormLabel><FormControl><Input type="date" {...field} data-testid="input-order-date" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={orderForm.control} name="expectedDate" render={({ field }) => <FormItem><FormLabel>Beklenen tarih</FormLabel><FormControl><Input type="date" {...field} value={field.value ?? ""} data-testid="input-order-expected-date" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={orderForm.control} name="currency" render={({ field }) => <FormItem><FormLabel>Para birimi</FormLabel><FormControl><Input maxLength={3} className="mono uppercase" {...field} data-testid="input-order-currency" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={orderForm.control} name="notes" render={({ field }) => <FormItem className="md:col-span-3"><FormLabel>Sipariş notu</FormLabel><FormControl><Input {...field} value={field.value ?? ""} data-testid="input-order-notes" /></FormControl><FormMessage /></FormItem>} />
        </div>
        {(!activeDepartments.length || !responsibilityCenters.length) && <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-950" role="status" data-testid="alert-cost-allocation-setup">
          <p className="font-semibold">Sipariş satırlarına maliyet dağıtmak için önce tanımları tamamlayın.</p>
          <p className="mt-1">{!activeDepartments.length ? "Etkin bölüm ekleyin. " : ""}{!responsibilityCenters.length ? "FVYS / Muhasebe tanımlarında etkin sorumluluk merkezi oluşturun." : ""}</p>
          <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => { setOrderDialog(false); setTab("departments"); }}>Bölüm ve merkezleri görüntüle</Button>
        </div>}
        <div className="flex items-center justify-between border-t border-border pt-4"><div><h3 className="text-sm font-bold">Sipariş satırları</h3><p className="text-xs text-muted-foreground">Stoklu alım stok hareketi oluşturur; doğrudan gider alımı stoku artırmaz. Her satır bir bölüm ve sorumluluk merkeziyle etiketlenir.</p></div><Button type="button" variant="outline" size="sm" onClick={() => orderLines.append(blankOrderLine())} className="gap-1.5" data-testid="button-add-order-line"><Plus className="size-3.5" /> Satır ekle</Button></div>
        <div className="space-y-3">{orderLines.fields.map((row, index) => {
          const itemType = orderForm.watch(`items.${index}.itemType`);
          return <div key={row.id} className="space-y-3 rounded-lg border border-border bg-muted/20 p-3" data-testid={`row-order-line-${index}`}>
            <div className="grid items-start gap-3 md:grid-cols-3">
              <FormField control={orderForm.control} name={`items.${index}.itemType`} render={({ field }) => <FormItem><FormLabel>Alım türü</FormLabel><Select onValueChange={(value: "stock" | "expense") => { field.onChange(value); if (value === "expense") orderForm.setValue(`items.${index}.stockCardId`, ""); else orderForm.setValue(`items.${index}.description`, ""); }} value={field.value}><FormControl><SelectTrigger data-testid={`select-order-item-type-${index}`}><SelectValue /></SelectTrigger></FormControl><SelectContent><SelectItem value="stock">Stok kartlı alım</SelectItem><SelectItem value="expense">Stok dışı gider</SelectItem></SelectContent></Select><FormMessage /></FormItem>} />
              <FormField control={orderForm.control} name={`items.${index}.departmentId`} render={({ field }) => <FormItem><FormLabel>Bölüm</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger data-testid={`select-order-department-${index}`}><SelectValue placeholder="Bölüm seçin" /></SelectTrigger></FormControl><SelectContent>{activeDepartments.map((department) => <SelectItem key={department.id} value={department.id}>{department.name}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>} />
              <FormField control={orderForm.control} name={`items.${index}.responsibilityCenterId`} render={({ field }) => <FormItem><FormLabel>Sorumluluk merkezi</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger data-testid={`select-order-center-${index}`}><SelectValue placeholder="Merkez seçin" /></SelectTrigger></FormControl><SelectContent>{responsibilityCenters.map((center) => <SelectItem key={center.id} value={center.id}>{center.code} · {center.name}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>} />
            </div>
            <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {itemType === "stock" ? <FormField control={orderForm.control} name={`items.${index}.stockCardId`} render={({ field }) => <FormItem className="xl:col-span-2"><FormLabel>Stok kartı</FormLabel><Select onValueChange={(value) => { field.onChange(value); const selected = stockCards.find((card) => card.id === value); if (selected) orderForm.setValue(`items.${index}.unit`, selected.mainUnit); }} value={field.value}><FormControl><SelectTrigger data-testid={`select-order-stock-${index}`}><SelectValue placeholder="Stok seçin" /></SelectTrigger></FormControl><SelectContent>{stockCards.map((card) => <SelectItem key={card.id} value={card.id}>{card.code} · {card.name}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>} /> : <FormField control={orderForm.control} name={`items.${index}.description`} render={({ field }) => <FormItem className="xl:col-span-2"><FormLabel>Gider kalemi</FormLabel><FormControl><Input placeholder="Örn. kırtasiye, mutfak malzemesi" {...field} value={field.value ?? ""} data-testid={`input-order-expense-description-${index}`} /></FormControl><FormMessage /></FormItem>} />}
              <FormField control={orderForm.control} name={`items.${index}.unit`} render={({ field }) => <FormItem><FormLabel>Birim</FormLabel><FormControl><Input placeholder="adet, paket, kg…" {...field} disabled={itemType === "stock"} data-testid={`input-order-unit-${index}`} /></FormControl><FormMessage /></FormItem>} />
              <FormField control={orderForm.control} name={`items.${index}.orderedQuantity`} render={({ field }) => <FormItem><FormLabel>Miktar</FormLabel><FormControl><Input type="number" min="0.0001" step="any" {...field} data-testid={`input-order-quantity-${index}`} /></FormControl><FormMessage /></FormItem>} />
              <FormField control={orderForm.control} name={`items.${index}.unitCost`} render={({ field }) => <FormItem><FormLabel>Birim fiyat</FormLabel><FormControl><Input type="number" min="0" step="any" {...field} data-testid={`input-order-unit-cost-${index}`} /></FormControl><FormMessage /></FormItem>} />
              <div className="flex items-end gap-2"><FormField control={orderForm.control} name={`items.${index}.vatRate`} render={({ field }) => <FormItem className="min-w-0 flex-1"><FormLabel>KDV %</FormLabel><FormControl><Input type="number" min="0" max="100" step="any" {...field} data-testid={`input-order-vat-${index}`} /></FormControl><FormMessage /></FormItem>} /><Button type="button" variant="ghost" size="icon" className="mb-1 text-muted-foreground hover:text-destructive" onClick={() => orderLines.remove(index)} disabled={orderLines.fields.length <= 1} aria-label="Satırı kaldır" data-testid={`button-remove-order-line-${index}`}><Trash2 className="size-4" /></Button></div>
            </div>
            <FormField control={orderForm.control} name={`items.${index}.notes`} render={({ field }) => <FormItem><FormControl><Input placeholder="Satır notu (isteğe bağlı)" {...field} value={field.value ?? ""} data-testid={`input-order-line-notes-${index}`} /></FormControl><FormMessage /></FormItem>} />
          </div>;
        })}</div>
        {mutationError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" data-testid="text-order-form-error">{mutationError}</p>}
        <div className="flex justify-end gap-2 border-t border-border pt-4"><Button type="button" variant="outline" onClick={() => setOrderDialog(false)} data-testid="button-close-order-form">Vazgeç</Button><Button type="submit" disabled={createOrder.isPending || updateOrder.isPending || suppliers.length === 0 || stockCards.length === 0 || !activeDepartments.length || !responsibilityCenters.length} className="gap-2" data-testid="button-save-purchase-order">{createOrder.isPending || updateOrder.isPending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}{editingOrder ? "Değişiklikleri kaydet" : "Siparişi oluştur"}</Button></div>
      </form></Form>}
    </DialogContent></Dialog>

    <Dialog open={Boolean(receiptOrder)} onOpenChange={(open) => { if (!open) setReceiptOrder(null); }}><DialogContent className="max-h-[95dvh] max-w-6xl overflow-y-auto" data-testid="dialog-goods-receipt"><DialogHeader><DialogTitle>Mal kabul · {receiptOrder?.orderNumber}</DialogTitle><DialogDescription>{receiptOrder?.supplierName} · Teslimat D-03 kabul deposuna işlenecek. Hasarlı ürünler ve kalite kontrol bekleyen miktarlar kullanılabilir stok olarak değerlendirilmez.</DialogDescription></DialogHeader>
      {receiptOrder && <div className="space-y-5">
        {!receivingWarehouse && <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" data-testid="alert-missing-receiving-warehouse">D-03 deposu bulunamadı. Bu kabul kaydedilemez.</div>}
        <form onSubmit={scanBarcode} className="rounded-lg border border-primary/20 bg-primary/[.035] p-3"><div className="flex flex-wrap items-end gap-3"><div className="min-w-[240px] flex-1"><label className="control-label" htmlFor="receiving-barcode">Barkod okut / stok kodu</label><div className="relative"><Barcode className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input id="receiving-barcode" autoFocus value={barcodeValue} onChange={(event) => { setBarcodeValue(event.target.value); setScanMessage(""); }} placeholder="Barkodu okutun ve Enter'a basın" className="pl-9 mono" data-testid="input-receiving-barcode" /></div></div><Button type="submit" variant="outline" className="gap-2" data-testid="button-match-receiving-barcode"><ScanLine className="size-4" /> Sipariş satırıyla eşleştir</Button></div><p className={`mt-2 text-xs ${scanMessage.includes("eşleşmedi") ? "text-amber-800" : "text-muted-foreground"}`} aria-live="polite" data-testid="status-barcode-match">{scanMessage || "Eşleşen barkod, ilgili sipariş satırının teslim sayacını bir birim artırır."}</p></form>
        <div className="grid gap-3 md:grid-cols-4"><label className="space-y-1"><span className="control-label">Teslim tarihi</span><Input type="date" value={receiptDate} onChange={(e) => setReceiptDate(e.target.value)} data-testid="input-receipt-date" /></label><label className="space-y-1"><span className="control-label">İrsaliye numarası</span><Input value={deliveryNote} onChange={(e) => setDeliveryNote(e.target.value)} maxLength={120} placeholder="İsteğe bağlı" data-testid="input-delivery-note-number" /></label><label className="space-y-1"><span className="control-label">Tedarikçi fatura no. · referans</span><Input value={invoiceReference} onChange={(e) => setInvoiceReference(e.target.value)} maxLength={120} placeholder="Yalnızca referans" data-testid="input-supplier-invoice-reference" /></label><label className="space-y-1"><span className="control-label">Mal kabul notu</span><Input value={receiptNotes} onChange={(e) => setReceiptNotes(e.target.value)} maxLength={2000} data-testid="input-receipt-notes" /></label></div>
        <div className="space-y-3">{receiptOrder.items.filter((line) => line.remainingQuantity > 0).map((line) => {
          const draft = receiptDrafts[line.id] ?? { receivedQuantity: "0", damagedQuantity: "0", notes: "", traces: [] };
          const received = Number(draft.receivedQuantity) || 0; const damaged = Number(draft.damagedQuantity) || 0;
          const traced = draft.traces.reduce((sum, trace) => sum + (Number(trace.quantity) || 0), 0);
          return <article key={line.id} className="rounded-lg border border-border bg-card" data-testid={`card-receipt-line-${line.id}`}>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border bg-muted/20 px-4 py-3"><div><div className="flex flex-wrap items-center gap-2"><span className="mono text-sm font-bold">{line.stockCode}</span><span className="text-sm font-semibold">{line.stockName}</span>{line.trackingMode && line.trackingMode !== "none" && <Badge variant="outline" className="bg-accent text-accent-foreground">{line.trackingMode === "lot" ? "LOT İZLEME" : "SERİ NO"}</Badge>}</div><p className="mt-1 text-xs text-muted-foreground">Sipariş {qty(line.orderedQuantity)} · Önceki teslim {qty(line.receivedQuantity)} · Kalan {qty(line.remainingQuantity)} {line.mainUnit}</p></div><div className="mono rounded bg-slate-100 px-2 py-1 text-xs font-semibold">{line.mainUnit}</div></div>
            <div className="grid gap-3 p-4 sm:grid-cols-3"><label className="space-y-1"><span className="control-label">Bu teslimde alınan</span><Input type="number" min="0" max={line.remainingQuantity} step="any" value={draft.receivedQuantity} onChange={(e) => patchReceiptDraft(line.id, { receivedQuantity: e.target.value })} data-testid={`input-received-quantity-${line.id}`} /></label><label className="space-y-1"><span className="control-label">Hasarlı miktar</span><Input type="number" min="0" max={received} step="any" value={draft.damagedQuantity} onChange={(e) => patchReceiptDraft(line.id, { damagedQuantity: e.target.value })} data-testid={`input-damaged-quantity-${line.id}`} /></label><label className="space-y-1"><span className="control-label">Satır notu</span><Input value={draft.notes} onChange={(e) => patchReceiptDraft(line.id, { notes: e.target.value })} data-testid={`input-receipt-line-notes-${line.id}`} /></label></div>
            {line.trackingMode && line.trackingMode !== "none" && <div className="border-t border-border bg-sky-50/50 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold">{line.trackingMode === "lot" ? "Lot kimlikleri" : "Seri numaraları"}</p><p className="mt-1 text-[11px] text-muted-foreground">Tahsis toplamı teslim miktarına eşit olmalı. Hasarlı tahsisi ayrıca işaretleyin.</p></div><div className="flex items-center gap-2"><span className={`mono text-xs font-semibold ${Math.abs(traced - received) > .0001 && received > 0 ? "text-amber-800" : "text-muted-foreground"}`} data-testid={`status-trace-allocation-${line.id}`}>İz {qty(traced)} / {qty(received)}</span><Button type="button" variant="outline" size="sm" onClick={() => addTrace(line.id)} className="gap-1" data-testid={`button-add-trace-${line.id}`}><Plus className="size-3.5" /> İz ekle</Button></div></div>
              {(draft.traces.length === 0 && received > 0) && <p className="mt-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status" data-testid={`status-trace-needed-${line.id}`}>Bu stok kartı {line.trackingMode === "lot" ? "lot" : "seri numarası"} iz kaydı gerektiriyor.</p>}
              <div className="mt-3 space-y-2">{draft.traces.map((trace, index) => <div key={index} className="grid gap-2 sm:grid-cols-[minmax(180px,1.5fr)_1fr_1fr_auto]" data-testid={`row-trace-allocation-${line.id}-${index}`}><Input value={trace.identifier} onChange={(e) => patchTrace(line.id, index, { identifier: e.target.value })} placeholder={line.trackingMode === "lot" ? "Lot numarası" : "Seri numarası"} maxLength={120} data-testid={`input-trace-identifier-${line.id}-${index}`} /><Input type="number" min="0.0001" step="any" value={trace.quantity} onChange={(e) => patchTrace(line.id, index, { quantity: e.target.value })} placeholder={`Miktar (${line.mainUnit})`} data-testid={`input-trace-quantity-${line.id}-${index}`} /><Select value={trace.disposition} onValueChange={(value: "usable" | "damaged") => patchTrace(line.id, index, { disposition: value })}><SelectTrigger data-testid={`select-trace-disposition-${line.id}-${index}`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="usable">Kullanılabilir / QC</SelectItem><SelectItem value="damaged">Hasarlı</SelectItem></SelectContent></Select><Button type="button" variant="ghost" size="icon" onClick={() => removeTrace(line.id, index)} aria-label="İz satırını kaldır" data-testid={`button-remove-trace-${line.id}-${index}`}><Trash2 className="size-4" /></Button></div>)}</div>
            </div>}
            {line.trackingMode && line.trackingMode !== "none" && selectedTraceCard === line.stockCardId && tracesQuery.data && tracesQuery.data.length > 0 && <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground" data-testid={`text-existing-traces-${line.id}`}>D-03 mevcut iz kaydı: {tracesQuery.data.slice(0, 4).map((trace) => `${trace.identifier} (${qty(trace.availableQuantity)})`).join(" · ")}</div>}
          </article>;
        })}</div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-sky-200 bg-sky-50 px-3 py-2.5 text-xs text-sky-950"><span>Toplam teslim, kullanılabilir toplam değildir. Hasarlı miktar DP-KAR kalite/hasar sürecine ayrılır; kalite kontrol bekleyen stok serbest bırakılmış sayılmaz.</span><span className="shrink-0 font-semibold">Kabul deposu: D-03</span></div>
        {mutationError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" data-testid="text-receipt-form-error">{mutationError}</p>}
        <div className="flex justify-end gap-2 border-t border-border pt-4"><Button type="button" variant="outline" onClick={() => setReceiptOrder(null)} data-testid="button-close-receipt">Vazgeç</Button><Button type="button" onClick={() => void submitReceipt()} disabled={createReceipt.isPending || !receivingWarehouse} className="gap-2" data-testid="button-post-goods-receipt">{createReceipt.isPending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} Kabulü kaydet</Button></div>
      </div>}
    </DialogContent></Dialog>

    <Dialog open={Boolean(putawayTarget)} onOpenChange={(open) => { if (!open) setPutawayTarget(null); }}><DialogContent className="max-w-lg" data-testid="dialog-complete-putaway"><DialogHeader><DialogTitle>Hedef konumu belirle</DialogTitle><DialogDescription>{putawayTarget?.stockCode} · {putawayTarget ? qty(putawayTarget.quantity) : ""} {putawayTarget?.mainUnit} miktarını hedef depoya ve rafa yerleştirin.</DialogDescription></DialogHeader><div className="space-y-4"><div className="rounded-md border border-border bg-muted/30 p-3 text-xs"><span className="text-muted-foreground">Kaynak depo</span><p className="mt-1 font-semibold">{putawayTarget?.sourceWarehouseName} <span className="text-muted-foreground">· {putawayTarget?.receiptNumber}</span></p></div><label className="block space-y-1"><span className="control-label">Hedef depo</span><Select value={targetWarehouseId} onValueChange={(value) => { setTargetWarehouseId(value); setTargetLocationId(""); }}><SelectTrigger data-testid="select-putaway-target-warehouse"><SelectValue placeholder="Depo seçin" /></SelectTrigger><SelectContent>{activePutawayWarehouses.map((warehouse) => <SelectItem key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</SelectItem>)}</SelectContent></Select></label><label className="block space-y-1"><span className="control-label">Hedef raf / konum</span><Select value={targetLocationId} onValueChange={setTargetLocationId} disabled={!targetWarehouseId || putawayLocationsQuery.isLoading || putawayLocationsQuery.isError || activePutawayLocations.length === 0}><SelectTrigger data-testid="select-putaway-target-location"><SelectValue placeholder={!targetWarehouseId ? "Önce hedef depo seçin" : putawayLocationsQuery.isLoading ? "Konumlar yükleniyor…" : putawayLocationsQuery.isError ? "Konumlar yüklenemedi" : activePutawayLocations.length === 0 ? "Aktif raf bulunamadı" : "Raf / konum seçin"} /></SelectTrigger><SelectContent>{activePutawayLocations.map((location) => <SelectItem key={location.id} value={location.id}>{location.code} · {location.name}</SelectItem>)}</SelectContent></Select>{targetWarehouseId && putawayLocationsQuery.isError && <span className="flex items-center justify-between gap-2 text-[11px] text-destructive" role="alert" data-testid="status-putaway-locations-error">Raf listesi alınamadı.<button type="button" className="font-semibold underline" onClick={() => void putawayLocationsQuery.refetch()} data-testid="button-retry-putaway-locations">Yeniden dene</button></span>}{targetWarehouseId && !putawayLocationsQuery.isLoading && !putawayLocationsQuery.isError && activePutawayLocations.length === 0 && <span className="block text-[11px] text-muted-foreground" role="status" data-testid="status-no-active-putaway-locations">Bu depoda aktif raf / konum bulunmuyor.</span>}</label>{mutationError && <p role="alert" className="text-sm text-red-700" data-testid="text-putaway-error">{mutationError}</p>}<div className="flex justify-end gap-2 border-t border-border pt-4"><Button variant="outline" onClick={() => setPutawayTarget(null)} data-testid="button-close-putaway">Vazgeç</Button><Button onClick={() => void completeTask()} disabled={!targetWarehouseId || !targetLocationId || putawayLocationsQuery.isLoading || putawayLocationsQuery.isError || completePutaway.isPending} className="gap-2" data-testid="button-complete-putaway">{completePutaway.isPending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Yerleştirmeyi tamamla</Button></div></div></DialogContent></Dialog>
  </main>;
}
