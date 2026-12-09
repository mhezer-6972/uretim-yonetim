import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetGoodsReceiptsQueryKey,
  getGetPutawayTasksQueryKey,
  getGetQualityWorkspaceQueryKey,
  getGetStockBalancesQueryKey,
  getGetStockLocationBalancesQueryKey,
  getGetStockMovementsQueryKey,
  useCreateQualityControlPlan,
  useCreateQualityInspection,
  useGetQualityWorkspace,
  useGetGoodsReceipts,
  useReplaceWorkOrderQualityCheckpoints,
  useScrapQualityHold,
  useUpdateQualityControlPlan,
  useUpdateQualityNonconformity,
} from '@workspace/api-client-react';
import type {
  QualityControlPlan,
  QualityControlPlanInput,
  QualityCriterionInput,
  QualityInspectionInput,
  QualityNonconformity,
  QualityNonconformityUpdate,
  QualityWorkspace,
  WorkOrderQualityCheckpointInput,
} from '@workspace/api-client-react';
import { CSVLink } from 'react-csv';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  AlertTriangle, ArrowDownToLine, Check, ChevronDown, ClipboardCheck, FileText,
  Plus, Printer, RefreshCw, ShieldAlert, X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppTheme } from '@/components/theme-provider';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useSignedInOrganizationContext } from '@/lib/use-signed-in-organization-context';
import { canEmployeeAccessMenu } from '@/lib/employee-menu-permissions';
import { criteriaForQualityOperation } from '@/lib/quality-operation-criteria';

type PageTab = 'overview' | 'inspections' | 'plans' | 'nonconformities' | 'holds' | 'reports';
type InspectionStage = 'incoming' | 'process' | 'final';
type CheckpointKind = 'first_sample' | 'process' | 'final';
type InspectionResult = { criterionId: string; outcome: 'pass' | 'fail' | 'not_applicable' | 'unrecorded'; measuredValue: string; notes: string };
type PlanCriterion = QualityCriterionInput & { id: string };
type WorkOrderPlanOperation = { id: string; name: string; sequence: number };
type WorkOrderPlanContext = {
  workOrderNumber: string;
  stockCardId: string;
  initialOperationId: string;
  operations: WorkOrderPlanOperation[];
};
type PlanDetailsDraft = Omit<QualityControlPlanInput['details'], 'originalDate' | 'revisionDate' | 'approvalDate'> & {
  originalDate: string;
  revisionDate: string;
  approvalDate: string;
};
const STAGE_LABELS: Record<string, string> = { incoming: 'Giriş', process: 'Proses', final: 'Final', first_sample: 'İlk numune' };
const PRODUCTION_PHASE_LABELS: Record<string, string> = { prototype: 'Prototip', pre_series: 'Ön seri', serial: 'Seri üretim' };
const STATUS_LABELS: Record<string, string> = { passed: 'Kabul', failed: 'Ret', open: 'Açık', in_progress: 'İşlemde', effectiveness: 'Etkinlik kontrolü', closed: 'Kapalı', active: 'Karantinada', released: 'Serbest', scrapped: 'Hurdaya ayrıldı' };
const WORK_ORDER_STATUS_LABELS: Record<string, string> = { planned: 'Planlandı', in_progress: 'Üretimde', paused: 'Duraklatıldı', completed: 'Üretim tamamlandı', cancelled: 'İptal' };
const METHOD_LABELS: Record<string, string> = { visual: 'Görsel', measurement: 'Ölçüm', functional: 'Fonksiyon', document: 'Doküman' };
const INTERVALS = [{ label: '5 dakika', ms: 300000 }, { label: '15 dakika', ms: 900000 }, { label: '1 saat', ms: 3600000 }];
const COLORS = { teal: '#167d78', blue: '#31788d', red: '#bd5549', amber: '#b47a2a' };

const fmt = (value: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(value);
const dateLabel = (value: string | Date) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
};
const chartMonth = (value: string) => {
  const date = new Date(`${value}-01T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('tr-TR', { month: 'short', year: '2-digit' }).format(date);
};
function errorMessage(error: unknown) {
  const err = error as { status?: number; response?: { status?: number }; message?: string };
  return err?.status === 403 || err?.response?.status === 403 ? 'Bu işlem için yönetici yetkisi gerekir.' : err?.message || 'İşlem tamamlanamadı. Bilgileri kontrol edip yeniden deneyin.';
}
function Field({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return <div className={`space-y-1.5 ${className}`}><Label className="text-xs font-semibold text-muted-foreground">{label}</Label>{children}</div>;
}
function Empty({ title, detail }: { title: string; detail: string }) {
  return <div className="rounded-lg border border-dashed border-border bg-muted/30 px-5 py-9 text-center"><div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground"><ClipboardCheck className="size-5" /></div><p className="text-sm font-semibold">{title}</p><p className="mx-auto mt-1 max-w-md text-xs leading-5 text-muted-foreground">{detail}</p></div>;
}
function CsvAction<T extends object>({ data, filename }: { data: T[]; filename: string }) {
  return <CSVLink data={data} filename={filename} onClick={(event) => { if (!data.length) event.preventDefault(); }} aria-disabled={!data.length} tabIndex={data.length ? 0 : -1} title={data.length ? 'CSV olarak indir' : 'Dışa aktarılacak veri yok'} className={`flex size-8 items-center justify-center rounded-md border border-border text-muted-foreground transition print:hidden ${data.length ? 'hover:bg-accent hover:text-accent-foreground' : 'cursor-not-allowed opacity-40'}`} aria-label="CSV olarak indir"><ArrowDownToLine className="size-4" /></CSVLink>;
}

export default function QualityPage() {
  const queryClient = useQueryClient();
  const organization = useSignedInOrganizationContext();
  const query = useGetQualityWorkspace({ query: { queryKey: getGetQualityWorkspaceQueryKey(), staleTime: 30_000, refetchOnWindowFocus: true, refetchInterval: 60_000 } });
  const createPlan = useCreateQualityControlPlan();
  const updatePlan = useUpdateQualityControlPlan();
  const createInspection = useCreateQualityInspection();
  const replaceCheckpoints = useReplaceWorkOrderQualityCheckpoints();
  const updateNcr = useUpdateQualityNonconformity();
  const scrapHold = useScrapQualityHold();
  const [tab, setTab] = useState<PageTab>('overview');
  const { isDark: dark } = useAppTheme();
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [interval, setInterval] = useState(300000);
  const [intervalMenu, setIntervalMenu] = useState(false);
  const refreshMenuRef = useRef<HTMLDivElement>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const [inspectionPrefill, setInspectionPrefill] = useState<{ workOrderId: string; stage: InspectionStage; holdId?: string; checkpointId?: string } | null>(null);
  const queryInspectionPrefillHandled = useRef<string | null>(null);
  const [checkpointWorkOrderId, setCheckpointWorkOrderId] = useState<string | null>(null);
  const [ncrTarget, setNcrTarget] = useState<QualityNonconformity | null>(null);
  const [scrapTarget, setScrapTarget] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const loading = query.isLoading || query.isFetching;
  const workspace = query.data as QualityWorkspace | undefined;
  const plans = workspace?.controlPlans ?? [];
  const inspections = workspace?.inspections ?? [];
  const nonconformities = workspace?.nonconformities ?? [];
  const holds = (workspace?.holds ?? []).filter((hold) => hold.status === 'active');
  const locations = workspace?.locations ?? [];
  const warehouses = workspace?.warehouses ?? [];

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => void query.refetch(), Math.max(interval, 300000));
    return () => window.clearInterval(timer);
  }, [autoRefresh, interval, query.refetch]);
  useEffect(() => {
    const outside = (event: MouseEvent) => {
      if (refreshMenuRef.current && !refreshMenuRef.current.contains(event.target as Node)) setIntervalMenu(false);
    };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, []);
  const refreshTime = query.dataUpdatedAt ? new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(query.dataUpdatedAt) : null;
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: getGetQualityWorkspaceQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetGoodsReceiptsQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetPutawayTasksQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetStockBalancesQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetStockLocationBalancesQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetStockMovementsQueryKey() });
  };
  const activePlans = plans.filter((plan) => plan.isActive);
  const activeQuarantineQty = holds.reduce((sum, hold) => sum + hold.quantity, 0);
  const sourceCsv = useMemo(() => (workspace?.reports.monthlyTrend ?? []).map((row) => ({ Ay: row.month, 'Kontrol edilen': row.inspected, Kabul: row.passed, Ret: row.failed })), [workspace?.reports.monthlyTrend]);
  const tickColor = dark ? '#a8b5b9' : '#718083';
  const gridColor = dark ? 'rgba(236,245,241,.1)' : '#e2e9e4';

  const tabs: { key: PageTab; label: string; count?: number }[] = [
    { key: 'overview', label: 'Genel bakış' },
    { key: 'inspections', label: 'Kontroller', count: inspections.length },
    { key: 'plans', label: 'Kontrol planları', count: plans.length },
    { key: 'nonconformities', label: 'DÖF', count: nonconformities.filter((n) => n.status !== 'closed').length },
    { key: 'holds', label: 'Karantina', count: holds.length },
    { key: 'reports', label: 'Raporlar' },
  ];
  const openInspection = useCallback((workOrderId?: string, stage?: InspectionStage, holdId?: string, checkpointId?: string) => {
    setActionError('');
    setActionNotice(null);
    setInspectionPrefill(workOrderId && stage ? { workOrderId, stage, holdId, checkpointId } : null);
    setInspectionOpen(true);
  }, []);
  const canEditQuality = Boolean(organization.data && (
    organization.data.isOwner ||
    canEmployeeAccessMenu(
      organization.data.role,
      organization.data.employee?.menuPermissions,
      'quality',
      'edit',
    )
  ));
  useEffect(() => {
    if (typeof window === 'undefined' || !workspace) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('quick') === 'inspection') {
      if (!canEditQuality || queryInspectionPrefillHandled.current === 'quick:inspection') return;
      queryInspectionPrefillHandled.current = 'quick:inspection';
      params.delete('quick');
      const search = params.toString();
      window.history.replaceState(
        window.history.state,
        '',
        `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`,
      );
      openInspection();
      return;
    }
    const workOrderId = params.get('workOrderId');
    const stageValue = params.get('stage');
    if (!workOrderId || (stageValue !== 'process' && stageValue !== 'final')) return;
    const prefillKey = `${workOrderId}:${stageValue}`;
    if (queryInspectionPrefillHandled.current === prefillKey) return;
    if (!workspace.workOrders.some((workOrder) => workOrder.id === workOrderId)) return;
    queryInspectionPrefillHandled.current = prefillKey;
    openInspection(workOrderId, stageValue);
  }, [canEditQuality, workspace, openInspection]);

  return <main className="quality-page min-h-[100dvh] bg-background px-4 py-5 text-foreground sm:px-6 lg:px-8">
    <div className="mx-auto max-w-[1480px]">
      <header className="mb-6 border-b border-border pb-5">
        <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-end">
          <div>
            <div className="mb-2 flex items-center gap-2"><span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground"><ShieldAlert className="size-4" /></span><span className="eyebrow">ÜRETİM SİSTEMİ / KALİTE GÜVENCESİ</span></div>
            <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-[2.5rem]">Kalite kontrolü</h1>
            <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">Kontrol planından lot kararına kadar her ölçüm izlenebilir. Ret miktarı, kaydedildiği anda karantinaya alınır.</p>
            {refreshTime && <p className="mt-2 text-[11px] text-muted-foreground">Son güncelleme: {refreshTime}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <div className="relative flex h-9 items-center rounded-md border border-border bg-card" ref={refreshMenuRef}>
              <button type="button" className="flex h-full items-center gap-2 px-3 text-xs font-semibold transition hover:bg-accent disabled:opacity-50" onClick={() => void query.refetch()} disabled={loading}><RefreshCw className={`size-3.5 ${query.isFetching ? 'animate-spin' : ''}`} /> Yenile</button>
              <span className="h-5 border-l border-border" />
              <button type="button" aria-label="Otomatik yenileme seçenekleri" className="flex h-full items-center px-2 hover:bg-accent" onClick={() => setIntervalMenu((open) => !open)}><ChevronDown className="size-3.5" /></button>
              {intervalMenu && <div className="absolute right-0 top-11 z-30 w-56 rounded-lg border border-border bg-popover p-2 shadow-lg">
                <label className="flex cursor-pointer items-center justify-between rounded-md px-2 py-2 text-xs font-semibold hover:bg-accent"><span>Otomatik yenileme</span><input type="checkbox" checked={autoRefresh} onChange={(event) => setAutoRefresh(event.target.checked)} className="accent-primary" /></label>
                <p className="px-2 pb-1 text-[10px] text-muted-foreground">Yenileme aralığı</p>
                {INTERVALS.map((option) => <button key={option.ms} type="button" onClick={() => { setInterval(option.ms); setIntervalMenu(false); }} className="flex w-full items-center justify-between rounded px-2 py-1.5 text-xs hover:bg-accent">{option.label}{interval === option.ms && <Check className="size-3.5 text-primary" />}</button>)}
              </div>}
            </div>
            <button type="button" onClick={() => window.print()} className="flex size-9 items-center justify-center rounded-md border border-border bg-card transition hover:bg-accent" aria-label="Yazdır veya PDF kaydet"><Printer className="size-4" /></button>
            <Button onClick={() => openInspection()} className="h-9 gap-2"><Plus className="size-4" /> Kontrol kaydet</Button>
          </div>
        </div>
      </header>

      {actionNotice && <div role="status" className={`mb-4 flex items-start justify-between gap-3 rounded-md border px-3 py-2.5 text-sm ${actionNotice.tone === 'success' ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-amber-300 bg-amber-50 text-amber-950'}`}><span>{actionNotice.text}</span><button aria-label="Bilgiyi kapat" onClick={() => setActionNotice(null)}><X className="size-4" /></button></div>}

      <nav aria-label="Kalite bölümleri" className="mb-5 flex gap-1 overflow-x-auto border-b border-border">
        {tabs.map((item) => <button key={item.key} onClick={() => setTab(item.key)} className={`relative -mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-semibold transition ${tab === item.key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{item.label}{item.count !== undefined && <span className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${tab === item.key ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>{item.count}</span>}</button>)}
      </nav>

      {query.isError ? <section className="rounded-lg border border-destructive/30 bg-destructive/5 p-8 text-center"><AlertTriangle className="mx-auto mb-3 size-7 text-destructive" /><h2 className="text-base font-semibold">Kalite çalışma alanı alınamadı</h2><p className="mt-1 text-sm text-muted-foreground">Bağlantı veya erişim yetkisini kontrol edin. Kayıtlar yüklenmeden işlem yapılamaz.</p><Button variant="outline" className="mt-4" onClick={() => void query.refetch()}>Yeniden dene</Button></section>
      : loading && !workspace ? <LoadingState />
      : !workspace ? <Empty title="Kalite alanı hazır değil" detail="Kalite çalışma alanından veri alınamadı. Yenileyerek tekrar deneyin." />
      : <div className="space-y-5">
        {actionError && <div role="alert" className="flex items-start justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive"><span>{actionError}</span><button aria-label="Uyarıyı kapat" onClick={() => setActionError('')}><X className="size-4" /></button></div>}
        {tab === 'overview' && <Overview workspace={workspace} loading={loading} activePlans={activePlans} holds={holds} onTab={setTab} onNewInspection={openInspection} onConfigureCheckpoints={(workOrderId) => { setActionError(''); setCheckpointWorkOrderId(workOrderId); }} />}
        {tab === 'inspections' && <InspectionList inspections={inspections} plans={plans} stockCards={workspace.stockCards} onNew={openInspection} />}
        {tab === 'plans' && <PlansPanel plans={plans} stockCards={workspace.stockCards} pending={createPlan.isPending || updatePlan.isPending} onNew={() => { setActionError(''); setPlanOpen(true); }} onToggle={(plan) => updatePlan.mutate({ id: plan.id, data: { isActive: !plan.isActive } }, { onSuccess: invalidate, onError: (error) => setActionError(errorMessage(error)) })} />}
        {tab === 'nonconformities' && <NonconformityPanel items={nonconformities} employees={workspace.employees} onEdit={(item) => { setActionError(''); setNcrTarget(item); }} />}
        {tab === 'holds' && <HoldsPanel holds={holds} warehouses={warehouses} locations={locations} onScrap={(id) => { setActionError(''); setScrapTarget(id); }} />}
        {tab === 'reports' && <Reports workspace={workspace} loading={loading} dark={dark} tickColor={tickColor} gridColor={gridColor} />}
      </div>}
    </div>

    <PlanDialog open={planOpen} onOpenChange={setPlanOpen} pending={createPlan.isPending} stockCards={workspace?.stockCards ?? []} serverError={actionError} onSubmit={(data) => createPlan.mutate({ data }, { onSuccess: () => { invalidate(); setPlanOpen(false); }, onError: (error) => setActionError(errorMessage(error)) })} />
    <CheckpointDialog
      open={Boolean(checkpointWorkOrderId)}
      onOpenChange={(open) => { if (!open) setCheckpointWorkOrderId(null); }}
      workOrder={workspace?.workOrders.find((item) => item.id === checkpointWorkOrderId) ?? null}
      workspace={workspace}
      pending={replaceCheckpoints.isPending}
      serverError={actionError}
      onSubmit={(id, checkpoints) => replaceCheckpoints.mutate({ id, data: { checkpoints } }, {
        onSuccess: () => { invalidate(); setCheckpointWorkOrderId(null); setActionError(''); },
        onError: (error) => setActionError(errorMessage(error)),
      })}
    />
    <InspectionDialog open={inspectionOpen} onOpenChange={setInspectionOpen} workspace={workspace} initialWorkOrderId={inspectionPrefill?.workOrderId} initialStage={inspectionPrefill?.stage} initialHoldId={inspectionPrefill?.holdId} initialCheckpointId={inspectionPrefill?.checkpointId} pending={createInspection.isPending} serverError={actionError} onSubmit={(data) => createInspection.mutate({ data }, { onSuccess: (result) => {
      invalidate();
      setInspectionOpen(false);
      setActionError('');
      if (result.productionReceiptStatus === 'received' && result.productionReceipt) {
        setActionNotice({
          tone: 'success',
          text: `Final kalite onaylandı. ${fmt(result.productionReceipt.quantity)} adet, hesaplanan maliyetle ${result.productionReceipt.warehouseName} stoğuna alındı; iş emri sevke hazır.`,
        });
      } else if (result.productionReceiptStatus === 'cost_incomplete') {
        setActionNotice({
          tone: 'warning',
          text: `Final kalite kabul edildi ancak maliyet tamamlanmadığı için stok girişi yapılmadı. Eksikler: ${result.missingCostPrerequisites.join(' · ')}`,
        });
      } else if (result.productionReceiptStatus === 'quality_hold') {
        setActionNotice({
          tone: 'warning',
          text: 'Final kontroldeki ret miktarı karantinada. Yeniden kontrol veya kesin hurda kararı tamamlanmadan üretim stoğa aktarılmayacak.',
        });
      } else if (result.productionReceiptStatus === 'existing') {
        setActionNotice({ tone: 'success', text: 'Kontrol kaydedildi; bu iş emri için üretim stok girişi zaten mevcut.' });
      } else {
        setActionNotice({ tone: 'success', text: 'Muayene kaydedildi.' });
      }
    }, onError: (error) => { setActionNotice(null); setActionError(errorMessage(error)); } })} />
    <NonconformityDialog item={ncrTarget} onOpenChange={(open) => { if (!open) setNcrTarget(null); }} employees={workspace?.employees ?? []} pending={updateNcr.isPending} serverError={actionError} onSubmit={(id, data) => updateNcr.mutate({ id, data }, { onSuccess: () => { invalidate(); setNcrTarget(null); }, onError: (error) => setActionError(errorMessage(error)) })} />
    <ScrapDialog holdId={scrapTarget} warehouses={warehouses.filter((warehouse) => warehouse.type === 'scrap')} locations={locations} pending={scrapHold.isPending} serverError={actionError} onOpenChange={(open) => { if (!open) setScrapTarget(null); }} onSubmit={(id, data) => scrapHold.mutate({ id, data }, { onSuccess: () => { invalidate(); setScrapTarget(null); setActionError(''); }, onError: (error) => setActionError(errorMessage(error)) })} />
  </main>;
}

function LoadingState() {
  return <div className="space-y-5" aria-label="Yükleniyor"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((key) => <Card key={key}><CardContent className="space-y-3 p-4"><Skeleton className="h-3 w-24" /><Skeleton className="h-8 w-20" /><Skeleton className="h-3 w-32" /></CardContent></Card>)}</div><div className="grid gap-4 lg:grid-cols-2"><Card><CardContent className="p-4"><Skeleton className="h-64 w-full" /></CardContent></Card><Card><CardContent className="p-4"><Skeleton className="h-64 w-full" /></CardContent></Card></div></div>;
}

type PendingWorkOrderCheck = {
  workOrder: QualityWorkspace['workOrders'][number];
  stage: InspectionStage;
  hold?: QualityWorkspace['holds'][number];
  latestInspection?: QualityWorkspace['inspections'][number];
  checkpoint?: QualityWorkspace['qualityCheckpoints'][number];
  planName: string;
};

function pendingWorkOrderChecks(
  workspace: QualityWorkspace,
  activePlans: QualityControlPlan[],
  holds: QualityWorkspace['holds'],
): PendingWorkOrderCheck[] {
  const queue: PendingWorkOrderCheck[] = [];
  const applicablePlans = (stage: InspectionStage, stockCardId: string | null) => {
    const matching = activePlans.filter((plan) =>
      plan.stage === stage && (!plan.stockCardId || !stockCardId || plan.stockCardId === stockCardId),
    );
    const specific = matching.filter((plan) => plan.stockCardId === stockCardId);
    return specific.length ? specific : matching;
  };

  for (const workOrder of workspace.workOrders) {
    if (workOrder.status === 'cancelled') continue;
    const inspections = workspace.inspections
      .filter((inspection) => inspection.workOrderId === workOrder.id)
      .sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)));
    const inspectionsById = new Map(inspections.map((inspection) => [inspection.id, inspection]));
    const orderHolds = holds.filter((hold) => inspectionsById.has(hold.inspectionId));
    const checkpoints = workspace.qualityCheckpoints.filter((checkpoint) => checkpoint.workOrderId === workOrder.id);

    for (const hold of orderHolds) {
      const inspection = inspectionsById.get(hold.inspectionId);
      if (!inspection) continue;
      queue.push({
        workOrder,
        stage: inspection.stage,
        hold,
        latestInspection: inspection,
        planName: workspace.controlPlans.find((plan) => plan.id === inspection.planId)?.name ?? 'Kontrol planı',
      });
    }

    for (const checkpoint of checkpoints) {
      if (checkpoint.status === 'passed') continue;
      const activeHoldForCheckpoint = orderHolds.some((hold) =>
        inspectionsById.get(hold.inspectionId)?.checkpointId === checkpoint.id,
      );
      if (activeHoldForCheckpoint) continue;
      const latestInspection = inspections.find((inspection) => inspection.checkpointId === checkpoint.id);
      queue.push({
        workOrder,
        stage: checkpoint.kind === 'final' ? 'final' : 'process',
        checkpoint,
        latestInspection,
        planName: `${checkpoint.label} · ${workspace.controlPlans.find((plan) => plan.id === checkpoint.planId)?.name ?? 'Kontrol planı'}`,
      });
    }

    if (['planned', 'in_progress', 'paused'].includes(workOrder.status)) {
      const processPlans = checkpoints.some((checkpoint) => checkpoint.kind !== 'final')
        ? []
        : applicablePlans('process', workOrder.stockCardId);
      const latestProcess = inspections.find((inspection) => inspection.stage === 'process');
      const hasProcessHold = orderHolds.some((hold) => inspectionsById.get(hold.inspectionId)?.stage === 'process');
      if (processPlans.length && !hasProcessHold) {
        queue.push({
          workOrder,
          stage: 'process',
          latestInspection: latestProcess,
          planName: processPlans.length === 1 ? processPlans[0]!.name : `${processPlans.length} etkin proses planı`,
        });
      }
      continue;
    }

    if (workOrder.status === 'completed') {
      if (checkpoints.some((checkpoint) => checkpoint.kind === 'final')) continue;
      const finalPlans = applicablePlans('final', workOrder.stockCardId);
      if (!finalPlans.length) continue;
      const latestFinal = inspections.find((inspection) => inspection.stage === 'final');
      const hasFinalHold = orderHolds.some((hold) => inspectionsById.get(hold.inspectionId)?.stage === 'final');
      if (!latestFinal && !hasFinalHold) {
        queue.push({
          workOrder,
          stage: 'final',
          planName: finalPlans.length === 1 ? finalPlans[0]!.name : `${finalPlans.length} etkin final planı`,
        });
      }
    }
  }
  return queue;
}

function CheckpointSchedulePanel({ workspace, onConfigure }: { workspace: QualityWorkspace; onConfigure: (workOrderId: string) => void }) {
  const plannedOrders = workspace.workOrders.filter((workOrder) => workOrder.status === 'planned');
  return <Card>
    <CardHeader className="flex-row items-start justify-between gap-3 border-b border-border px-4 py-3">
      <div><p className="eyebrow">İŞ EMRİ KALİTE PLANI</p><CardTitle className="mt-1 text-base">Kontrol sıraları</CardTitle><CardDescription>Üretim başlamadan ilk numuneyi, operasyon arası kontrolleri ve final onayını ilgili adımlara bağlayın.</CardDescription></div>
      <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-bold tabular-nums text-primary">{plannedOrders.length}</span>
    </CardHeader>
    <CardContent className="p-0">
      {plannedOrders.length ? <div className="divide-y divide-border">{plannedOrders.slice(0, 8).map((workOrder) => {
        const checkpoints = workspace.qualityCheckpoints.filter((checkpoint) => checkpoint.workOrderId === workOrder.id);
        return <div key={workOrder.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="font-mono text-xs font-semibold text-primary">{workOrder.workOrderNumber} <span className="font-sans font-normal text-foreground">· {workOrder.productName}</span></p>
            <p className="mt-1 truncate text-[11px] text-muted-foreground">{checkpoints.length
              ? checkpoints.map((checkpoint) => `${checkpoint.sequence}. ${checkpoint.label} · ${STATUS_LABELS[checkpoint.status] ?? checkpoint.status}`).join('  /  ')
              : 'Kontrol noktası tanımlanmamış'}</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => onConfigure(workOrder.id)}>{checkpoints.length ? 'Sırayı düzenle' : 'Sıra tanımla'}</Button>
        </div>;
      })}</div> : <div className="p-4"><Empty title="Planlanan iş emri yok" detail="Kontrol sırası, yeni veya henüz üretime başlamamış iş emirlerinde tanımlanabilir." /></div>}
      {plannedOrders.length > 8 && <p className="border-t border-border px-4 py-2 text-[10px] text-muted-foreground">İlk 8 planlanan iş emri gösteriliyor. Diğer emirleri iş emri ekranından açın.</p>}
    </CardContent>
  </Card>;
}

function Overview({ workspace, loading, activePlans, holds, onTab, onNewInspection, onConfigureCheckpoints }: { workspace: QualityWorkspace; loading: boolean; activePlans: QualityControlPlan[]; holds: QualityWorkspace['holds']; onTab: (tab: PageTab) => void; onNewInspection: (workOrderId?: string, stage?: InspectionStage, holdId?: string, checkpointId?: string) => void; onConfigureCheckpoints: (workOrderId: string) => void }) {
  const summary = workspace.summary;
  const pendingChecks = pendingWorkOrderChecks(workspace, activePlans, holds);
  const kpis = [
    { label: 'Bu ay kontrol', value: summary.inspectionsThisMonth.toLocaleString('tr-TR'), note: 'Kaydedilen muayene', tone: 'text-primary' },
    { label: 'Kabul oranı', value: `${fmt(summary.passRate)}%`, note: 'Tüm kalite kontrolleri', tone: 'text-emerald-700 dark:text-emerald-400' },
    { label: 'Açık DÖF', value: summary.openNonconformities.toLocaleString('tr-TR'), note: 'Kapatılmayı bekliyor', tone: summary.openNonconformities ? 'text-amber-700 dark:text-amber-300' : 'text-primary' },
    { label: 'Karantina miktarı', value: `${fmt(summary.activeHeldQuantity)}`, note: 'Aktif bloke stok', tone: holds.length ? 'text-rose-700 dark:text-rose-300' : 'text-primary' },
  ];
  return <div className="space-y-5">
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{kpis.map((item) => <Card key={item.label} className="overflow-hidden"><CardContent className="relative p-4"><span className="absolute left-0 top-0 h-full w-1 bg-primary/60" /><p className="text-[11px] font-bold uppercase tracking-[.12em] text-muted-foreground">{item.label}</p>{loading ? <Skeleton className="mt-2 h-8 w-24" /> : <p className={`mt-2 font-serif text-3xl font-semibold tabular-nums ${item.tone}`}>{item.value}</p>}<p className="mt-1 text-[11px] text-muted-foreground">{item.note}</p></CardContent></Card>)}</div>
    <CheckpointSchedulePanel workspace={workspace} onConfigure={onConfigureCheckpoints} />
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div><p className="eyebrow">ÜRETİM İLE KALİTE ARASI</p><CardTitle className="mt-1 text-base">Kontrol bekleyen iş emirleri</CardTitle><CardDescription>İlk numune, ara kontrol ve final onayı; üretim sırasını kontrol kapılarıyla birlikte izler.</CardDescription></div>
        <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-bold tabular-nums text-primary">{pendingChecks.length}</span>
      </CardHeader>
      <CardContent className="p-0">
        {loading ? <div className="space-y-3 p-4"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
          : pendingChecks.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-muted/70 text-[10px] font-bold uppercase tracking-wider text-muted-foreground"><tr><th className="px-4 py-2.5">İş emri / lot</th><th className="px-3 py-2.5">Ürün</th><th className="px-3 py-2.5">İş emri durumu</th><th className="px-3 py-2.5">Kontrol aşaması</th><th className="px-3 py-2.5">Kontrol planı / durum</th><th className="px-4 py-2.5 text-right">İşlem</th></tr></thead>
            <tbody className="divide-y divide-border">{pendingChecks.map((item, index) => <tr key={`${item.workOrder.id}-${item.hold?.id ?? item.stage}-${index}`} className="hover:bg-muted/30">
              <td className="px-4 py-3"><span className="block font-mono text-xs font-semibold text-primary">{item.workOrder.workOrderNumber}</span><span className="mt-0.5 block text-[11px] text-muted-foreground">{item.workOrder.lotNumber ? `Lot ${item.workOrder.lotNumber}` : 'Lot belirtilmedi'}</span></td>
              <td className="px-3 py-3 text-xs">{item.workOrder.productName}</td>
              <td className="px-3 py-3 text-xs">{WORK_ORDER_STATUS_LABELS[item.workOrder.status] ?? item.workOrder.status}</td>
              <td className="px-3 py-3 text-xs font-semibold">{item.checkpoint?.kind === 'first_sample' ? 'İlk numune' : item.checkpoint?.kind === 'process' ? 'Ara kontrol' : STAGE_LABELS[item.stage]}{item.checkpoint && <span className="mt-1 block text-[10px] font-medium text-muted-foreground">{item.checkpoint.label}</span>}{item.hold ? <span className="mt-1 block text-[10px] font-medium text-rose-700">Yeniden kontrol · {fmt(item.hold.quantity)} karantinada</span> : null}</td>
              <td className="px-3 py-3 text-xs"><span className="block">{item.planName}</span><span className="mt-1 block text-[10px] text-muted-foreground">{item.latestInspection ? `Son kontrol: ${STATUS_LABELS[item.latestInspection.status] ?? item.latestInspection.status} · ${dateLabel(item.latestInspection.inspectionDate)}` : 'Kontrol bekliyor'}</span></td>
              <td className="px-4 py-3 text-right"><Button size="sm" variant={item.hold ? 'destructive' : 'default'} onClick={() => onNewInspection(item.workOrder.id, item.stage, item.hold?.id, item.checkpoint?.id)}>{item.hold ? 'Yeniden kontrol' : item.latestInspection?.status === 'failed' ? 'Kontrolü yinele' : 'Kontrol başlat'}</Button></td>
            </tr>)}</tbody>
          </table></div>
          : <div className="p-4"><Empty title="Kontrol bekleyen iş emri yok" detail="Aktif kalite planına bağlı açık üretim emirleri ve Final kalite kontrolü bekleyen tamamlanmış emirler burada görünür." /></div>}
      </CardContent>
    </Card>
    <div className="grid gap-4 xl:grid-cols-[1.55fr_1fr]">
      <Card>
        <CardHeader className="flex-row items-start justify-between border-b border-border px-4 py-3"><div><p className="eyebrow">KONTROL AKIŞI</p><CardTitle className="mt-1 text-base">Son muayeneler</CardTitle></div><button onClick={() => onTab('inspections')} className="text-xs font-semibold text-primary hover:underline">Tüm kayıtlar</button></CardHeader>
        <CardContent className="p-0">{loading ? <div className="space-y-3 p-4"><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /></div> : workspace.inspections.length ? <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-muted/70 text-[10px] font-bold uppercase tracking-wider text-muted-foreground"><tr><th className="px-4 py-2.5">Kontrol / lot</th><th className="px-3 py-2.5">Aşama</th><th className="px-3 py-2.5 text-right">Miktar</th><th className="px-3 py-2.5">Karar</th><th className="px-4 py-2.5 text-right">Tarih</th></tr></thead><tbody className="divide-y divide-border">{workspace.inspections.slice(0, 6).map((inspection) => <tr key={inspection.id} className="hover:bg-muted/30"><td className="px-4 py-3"><span className="block font-mono text-xs font-semibold text-primary">{inspection.inspectionNumber}</span><span className="mt-0.5 block text-xs text-muted-foreground">{workspace.stockCards.find((card) => card.id === inspection.stockCardId)?.name ?? inspection.stockCardId}{inspection.lotNumber ? ` · Lot ${inspection.lotNumber}` : ''}</span></td><td className="px-3 py-3 text-xs">{STAGE_LABELS[inspection.stage] ?? inspection.stage}</td><td className="px-3 py-3 text-right tabular-nums">{fmt(inspection.quantity)}</td><td className="px-3 py-3"><StatusTag status={inspection.status} /></td><td className="px-4 py-3 text-right text-xs text-muted-foreground">{dateLabel(inspection.inspectionDate)}</td></tr>)}</tbody></table></div> : <div className="p-4"><Empty title="Henüz muayene kaydı yok" detail="İlk giriş, proses veya final kontrolünü kaydederek lot izlenebilirliğini başlatın." /></div>}</CardContent>
      </Card>
      <Card className="flex flex-col">
        <CardHeader className="border-b border-border px-4 py-3"><p className="eyebrow">KALİTE KAPILARI</p><CardTitle className="mt-1 text-base">Aktif kontrol planları</CardTitle></CardHeader>
        <CardContent className="flex-1 p-0">{activePlans.length ? <div className="divide-y divide-border">{activePlans.slice(0, 5).map((plan) => <div key={plan.id} className="flex items-center justify-between gap-3 px-4 py-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{plan.name}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{STAGE_LABELS[plan.stage]} · Rev. {plan.revision} · {plan.criteria.length} kriter</p></div><span className="rounded border border-border px-1.5 py-1 font-mono text-[10px] text-muted-foreground">n={plan.sampleSize}</span></div>)}</div> : <div className="p-4"><Empty title="Aktif plan yok" detail="Kontrol planı tanımlandığında ilgili kalite kapısında seçim yapılabilir." /></div>}</CardContent>
        <div className="border-t border-border p-4"><Button className="w-full" onClick={() => onNewInspection()} disabled={!activePlans.length}><Plus className="mr-2 size-4" />Muayene başlat</Button>{!activePlans.length && <p className="mt-2 text-center text-[10px] text-muted-foreground">Önce bir kontrol planını etkinleştirin.</p>}</div>
      </Card>
    </div>
    <div className="grid gap-4 md:grid-cols-2">
      <div className="flex items-start gap-3 rounded-lg border border-rose-300/60 bg-rose-50/70 p-4 dark:border-rose-900 dark:bg-rose-950/25"><span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300"><ShieldAlert className="size-4" /></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold">Aktif karantina</p><button onClick={() => onTab('holds')} className="text-xs font-semibold text-rose-800 underline underline-offset-2 dark:text-rose-300">Karantinayı incele</button></div><p className="mt-1 text-xs leading-5 text-muted-foreground">{holds.length ? `${holds.length} aktif bekletme · ${fmt(holds.reduce((sum, hold) => sum + hold.quantity, 0))} miktar bloke.` : 'Aktif bekletme kaydı yok.'} Karantina ve hurda depolarındaki stok normal çıkışa kapalıdır.</p></div></div>
      <div className="flex items-start gap-3 rounded-lg border border-border bg-card p-4"><span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground"><FileText className="size-4" /></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold">DÖF takibi</p><button onClick={() => onTab('nonconformities')} className="text-xs font-semibold text-primary underline underline-offset-2">Açık kayıtlar</button></div><p className="mt-1 text-xs leading-5 text-muted-foreground">{workspace.nonconformities.filter((item) => item.status !== 'closed').length} açık uygunsuzluk. Kök neden ve düzeltici faaliyetlerle kapanış kanıtını tek kayıtta tutun.</p></div></div>
    </div>
  </div>;
}

function StatusTag({ status }: { status: string }) {
  const tone = status === 'passed' || status === 'closed' || status === 'released' ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300' : status === 'failed' || status === 'active' || status === 'critical' ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300' : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300';
  return <span className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-bold ${tone}`}>{STATUS_LABELS[status] ?? status}</span>;
}

function InspectionList({ inspections, plans, stockCards, onNew }: { inspections: QualityWorkspace['inspections']; plans: QualityControlPlan[]; stockCards: QualityWorkspace['stockCards']; onNew: () => void }) {
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('all');
  const filtered = inspections.filter((item) => (stage === 'all' || item.stage === stage) && `${item.inspectionNumber} ${item.lotNumber ?? ''} ${item.supplierName ?? ''} ${stockCards.find((card) => card.id === item.stockCardId)?.name ?? ''}`.toLowerCase().includes(search.toLowerCase()));
  return <Card><CardHeader className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="eyebrow">İZLENEBİLİR KAYIT DEFTERİ</p><CardTitle className="mt-1 text-lg">Muayene kayıtları</CardTitle><CardDescription>Lot, kaynak belge, ölçüm sonuçları ve karar geçmişi.</CardDescription></div><Button onClick={onNew} disabled={!plans.some((plan) => plan.isActive)}><Plus className="mr-2 size-4" />Yeni kontrol</Button></CardHeader>
    <CardContent className="space-y-4 p-4"><div className="grid gap-3 sm:grid-cols-[1fr_200px]"><Input placeholder="Kontrol no, lot, ürün veya tedarikçi ara" value={search} onChange={(event) => setSearch(event.target.value)} /><Select value={stage} onValueChange={setStage}><SelectTrigger><SelectValue placeholder="Tüm aşamalar" /></SelectTrigger><SelectContent><SelectItem value="all">Tüm aşamalar</SelectItem><SelectItem value="incoming">Giriş kontrolü</SelectItem><SelectItem value="process">Proses kontrolü</SelectItem><SelectItem value="final">Final kontrolü</SelectItem></SelectContent></Select></div>
    {filtered.length ? <div className="overflow-x-auto rounded-md border border-border"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-muted text-[10px] font-bold uppercase tracking-wider text-muted-foreground"><tr><th className="px-3 py-2.5">Kontrol / plan</th><th className="px-3 py-2.5">Ürün / lot</th><th className="px-3 py-2.5">Kaynak</th><th className="px-3 py-2.5 text-right">Kontrol / ret</th><th className="px-3 py-2.5">Sonuç</th><th className="px-3 py-2.5">Ölçüm özeti</th><th className="px-3 py-2.5">Tarih</th></tr></thead><tbody className="divide-y divide-border">{filtered.map((inspection) => <tr key={inspection.id} className="align-top hover:bg-muted/30"><td className="px-3 py-3"><span className="font-mono text-xs font-bold text-primary">{inspection.inspectionNumber}</span><span className="mt-1 block text-[11px] text-muted-foreground">{plans.find((plan) => plan.id === inspection.planId)?.name ?? 'Plan kaldırılmış'}</span><span className="mt-1 block text-[10px] text-muted-foreground">{STAGE_LABELS[inspection.stage]}{inspection.reinspectionOfId ? ' · Yeniden muayene' : ''}</span></td><td className="px-3 py-3"><span className="font-medium">{stockCards.find((card) => card.id === inspection.stockCardId)?.name ?? inspection.stockCardId}</span><span className="mt-1 block text-[11px] text-muted-foreground">{inspection.lotNumber ? `Lot ${inspection.lotNumber}` : 'Lot belirtilmedi'} · {fmt(inspection.quantity)} adet</span></td><td className="px-3 py-3 text-xs">{inspection.supplierName || inspection.sourceDocument || '—'}<span className="mt-1 block text-[10px] text-muted-foreground">{inspection.sourceDocument || ''}</span></td><td className="px-3 py-3 text-right tabular-nums">{fmt(inspection.acceptedQuantity)} / {fmt(inspection.rejectedQuantity)}</td><td className="px-3 py-3"><StatusTag status={inspection.status} /></td><td className="max-w-[250px] px-3 py-3">{inspection.results.length ? <ul className="space-y-1">{inspection.results.slice(0, 3).map((result) => <li key={result.criterionId} className="truncate text-[11px]"><span className={result.outcome === 'fail' ? 'font-semibold text-destructive' : 'text-muted-foreground'}>{String(('criterionName' in result ? result.criterionName : '') || result.criterionId)}: </span>{result.measuredValue || STATUS_LABELS[result.outcome] || result.outcome}</li>)}</ul> : '—'}</td><td className="whitespace-nowrap px-3 py-3 text-xs text-muted-foreground">{dateLabel(inspection.inspectionDate)}</td></tr>)}</tbody></table></div> : <Empty title={search || stage !== 'all' ? 'Eşleşen kontrol bulunamadı' : 'Muayene kaydı yok'} detail={search || stage !== 'all' ? 'Arama veya aşama filtresini değiştirin.' : 'Yeni bir giriş, proses veya final kontrolü kaydedin.'} />}</CardContent></Card>;
}

function PlansPanel({ plans, stockCards, pending, onNew, onToggle }: { plans: QualityControlPlan[]; stockCards: QualityWorkspace['stockCards']; pending: boolean; onNew: () => void; onToggle: (plan: QualityControlPlan) => void }) {
  return <Card>
    <CardHeader className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="eyebrow">ÖRNEKLEME VE KABUL KRİTERLERİ</p>
        <CardTitle className="mt-1 text-lg">Kontrol planları</CardTitle>
        <CardDescription>Parça, proses, karakteristik, ölçüm yöntemi ve uygunsuzluk reaksiyonunu birlikte izleyin.</CardDescription>
      </div>
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <Button onClick={onNew} disabled={stockCards.length === 0}><Plus className="mr-2 size-4" />Plan oluştur</Button>
        {stockCards.length === 0 && <span className="text-[10px] text-amber-700 dark:text-amber-300">Önce Stok/Depo bölümünde stok kartı oluşturun.</span>}
      </div>
    </CardHeader>
    <CardContent className="p-4">
      <section aria-labelledby="quality-plan-flow-title" className="mb-4 rounded-lg border border-primary/20 bg-primary/5 p-4">
        <div className="flex items-start gap-3">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">i</span>
          <div className="min-w-0 flex-1">
            <h3 id="quality-plan-flow-title" className="text-sm font-semibold">Kontrol planı hazırlama standardı</h3>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">Her planı ürün ve üretim aşaması için tanımlayın. Her satırda neyin kontrol edileceğini, kabul şartını, nasıl ve ne sıklıkta kontrol edileceğini ve uygunsuzlukta izlenecek yolu belirtin.</p>
            <ol className="mt-3 grid gap-2 sm:grid-cols-3">
              {[
                { number: '1', title: 'Giriş / mal kabul', text: 'Tedarikçi malzemesi, miktar, kimlik ve kabul şartları.' },
                { number: '2', title: 'Proses / operasyonlar', text: 'İş emrindeki her üretim aşamasının karakteristik ve örneklemesi.' },
                { number: '3', title: 'Final / sevk öncesi', text: 'Bitmiş ürünün şartname, fonksiyon ve ambalaj uygunluğu.' },
              ].map((step) => <li key={step.number} className="flex gap-2 rounded-md border border-border/70 bg-background/80 p-2.5">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 text-[10px] font-bold text-primary">{step.number}</span>
                <div><p className="text-[11px] font-semibold">{step.title}</p><p className="mt-0.5 text-[10px] leading-4 text-muted-foreground">{step.text}</p></div>
              </li>)}
            </ol>
            <p className="mt-2 text-[10px] leading-4 text-muted-foreground">Proses kontrolleri iş emrindeki gerçek operasyonlara bağlanır. Kontrol sonucu uygunsuzsa ilgili kalite kapısı geçilmez; ürün/miktar için sistemin karantina ve yeniden kontrol akışı izlenir.</p>
          </div>
        </div>
      </section>
      {plans.length ? <div className="grid gap-3 xl:grid-cols-2">{plans.map((plan) => {
        const criteria = plan.criteria as PlanCriterion[];
        const card = stockCards.find((item) => item.id === plan.stockCardId);
        const details = plan.details;
        return <article key={plan.id} className={`rounded-lg border bg-card p-4 transition ${plan.isActive ? 'border-primary/40' : 'border-border opacity-75'}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">{plan.name}</h3>
                <StatusTag status={plan.isActive ? 'passed' : 'open'} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {STAGE_LABELS[plan.stage]} · {card ? `${card.code} · ${card.name}` : plan.stockCardId ? 'Ürün kartı bulunamadı' : 'Tüm ürünler (eski plan)'}
              </p>
            </div>
            <button onClick={() => onToggle(plan)} disabled={pending} className="shrink-0 rounded-md border border-border px-2.5 py-1.5 text-xs font-semibold transition hover:bg-accent disabled:opacity-50">{plan.isActive ? 'Devre dışı bırak' : 'Etkinleştir'}</button>
          </div>
          <div className="mt-4 flex flex-wrap gap-2 border-y border-border py-3 text-[11px]">
            {details?.planNumber && <span className="rounded bg-muted px-2 py-1">Plan no <b className="ml-1 font-mono">{details.planNumber}</b></span>}
            <span className="rounded bg-muted px-2 py-1">Revizyon <b className="ml-1 font-mono">{plan.revision}</b></span>
            {details?.productionPhase && <span className="rounded bg-muted px-2 py-1">{PRODUCTION_PHASE_LABELS[details.productionPhase]}</span>}
            {details?.partRevision && <span className="rounded bg-muted px-2 py-1">Parça rev. <b className="ml-1">{details.partRevision}</b></span>}
            <span className="rounded bg-muted px-2 py-1">Örneklem <b className="ml-1">{fmt(plan.sampleSize)}</b></span>
            <span className="rounded bg-muted px-2 py-1">{criteria.filter((criterion) => criterion.required).length} zorunlu kriter</span>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {criteria.map((criterion) => <div key={criterion.id} className="min-w-0 rounded bg-muted/50 px-2.5 py-2 text-xs">
              <p className="truncate font-semibold">{criterion.characteristicNumber ? `${criterion.characteristicNumber} · ` : ''}{criterion.name}</p>
              <p className="mt-1 truncate text-[10px] text-muted-foreground">{criterion.processNumber ? `${criterion.processNumber} · ` : ''}{criterion.processName || METHOD_LABELS[criterion.method]}{criterion.machineEquipment ? ` · ${criterion.machineEquipment}` : ''}</p>
              <p className="mt-1 truncate text-[10px] text-muted-foreground">{criterion.specificationTolerance || [criterion.lowerLimit, criterion.upperLimit].some((value) => value !== null) ? criterion.specificationTolerance || `${criterion.lowerLimit ?? '–'}–${criterion.upperLimit ?? '–'}${criterion.unit ? ` ${criterion.unit}` : ''}` : 'Tolerans belirtilmedi'}</p>
            </div>)}
          </div>
          <details className="mt-3 rounded-md border border-border/70">
            <summary className="cursor-pointer px-3 py-2 text-[11px] font-semibold text-primary">Kontrol planı başlığı ve reaksiyon ayrıntıları</summary>
            <div className="space-y-4 border-t border-border/70 p-3">
              {details && <div className="grid gap-x-5 gap-y-2 text-[11px] sm:grid-cols-2">
                {[
                  ['Firma', details.companyName],
                  ['Hazırlayan', [details.responsibleName, details.responsibleContact].filter(Boolean).join(' · ')],
                  ['Onaylayan', [details.approvedBy, details.approvedByContact].filter(Boolean).join(' · ')],
                  ['Parça revizyonu', details.partRevision],
                  ['İlk yayın', details.originalDate ? dateLabel(details.originalDate) : null],
                  ['Revizyon tarihi', details.revisionDate ? dateLabel(details.revisionDate) : null],
                  ['Onay tarihi', details.approvalDate ? dateLabel(details.approvalDate) : null],
                ].map(([label, value]) => <p key={label}><span className="text-muted-foreground">{label}: </span><b>{value || '—'}</b></p>)}
              </div>}
              <div className="space-y-3">
                {criteria.map((criterion, index) => <div key={criterion.id} className="rounded-md border border-border/70 p-3">
                  <p className="text-xs font-semibold">Kontrol {index + 1}: {criterion.characteristicNumber ? `${criterion.characteristicNumber} · ` : ''}{criterion.name}</p>
                  <div className="mt-2 grid gap-x-4 gap-y-1.5 text-[10px] sm:grid-cols-2">
                    <p><span className="text-muted-foreground">Proses: </span>{[criterion.processNumber, criterion.processName].filter(Boolean).join(' · ') || '—'}</p>
                    <p><span className="text-muted-foreground">Karakteristik: </span>{criterion.characteristicType === 'product' ? 'Ürün' : criterion.characteristicType === 'process' ? 'Proses' : '—'}{criterion.specialCharacteristicClass ? ` · ${criterion.specialCharacteristicClass}` : ''}</p>
                    <p><span className="text-muted-foreground">Makine / ekipman: </span>{criterion.machineEquipment || '—'}</p>
                    <p><span className="text-muted-foreground">Şartname / tolerans: </span>{criterion.specificationTolerance || '—'}</p>
                    <p><span className="text-muted-foreground">Değerlendirme: </span>{criterion.evaluationTechnique || METHOD_LABELS[criterion.method]}</p>
                    <p><span className="text-muted-foreground">Örnekleme: </span>{criterion.sampleQuantity ?? plan.sampleSize}{criterion.sampleFrequency ? ` · ${criterion.sampleFrequency}` : ''}</p>
                    <p><span className="text-muted-foreground">Kontrol yöntemi: </span>{criterion.controlMethod || '—'}</p>
                    <p><span className="text-muted-foreground">Hedef / sınırlar: </span>{criterion.targetValue || '—'}{criterion.lowerLimit !== null || criterion.upperLimit !== null ? ` · ${criterion.lowerLimit ?? '–'}–${criterion.upperLimit ?? '–'}${criterion.unit ? ` ${criterion.unit}` : ''}` : ''}</p>
                    <p className="sm:col-span-2"><span className="text-muted-foreground">Uygunsuzluk reaksiyon planı: </span>{criterion.reactionPlan || '—'}</p>
                  </div>
                </div>)}
              </div>
            </div>
          </details>
          <p className="mt-3 text-[10px] text-muted-foreground">Güncellendi {dateLabel(plan.updatedAt)}</p>
        </article>;
      })}</div> : <Empty title="Kontrol planı tanımlanmamış" detail="Önce kontrol edilecek stok kartını seçin; ardından plan başlığını ve proses kontrol maddelerini oluşturun." />}
    </CardContent>
  </Card>;
}

function NonconformityPanel({ items, employees, onEdit }: { items: QualityNonconformity[]; employees: QualityWorkspace['employees']; onEdit: (item: QualityNonconformity) => void }) {
  return <Card><CardHeader className="border-b border-border px-4 py-4"><p className="eyebrow">DÜZELTİCİ / ÖNLEYİCİ FAALİYET</p><CardTitle className="mt-1 text-lg">Uygunsuzluk ve DÖF kayıtları</CardTitle><CardDescription>Başarısız kontrollerle otomatik ilişkilendirilen kök neden ve aksiyon kayıtları.</CardDescription></CardHeader><CardContent className="p-4">{items.length ? <div className="space-y-3">{items.map((item) => <article key={item.id} className="rounded-lg border border-border bg-card p-4"><div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs font-bold text-primary">{item.code}</span><StatusTag status={item.status} /><span className={`text-[10px] font-bold uppercase tracking-wider ${item.severity === 'critical' ? 'text-destructive' : item.severity === 'major' ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}`}>{item.severity === 'critical' ? 'Kritik' : item.severity === 'major' ? 'Majör' : 'Minör'}</span></div><h3 className="mt-2 text-sm font-semibold">{item.title}</h3><p className="mt-1 max-w-3xl text-xs leading-5 text-muted-foreground">{item.description}</p><div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[10px] text-muted-foreground"><span>Muayene: <b className="font-mono text-foreground">{item.inspectionNumber}</b></span><span>Sorumlu: <b className="text-foreground">{employees.find((employee) => employee.id === item.responsibleEmployeeId)?.name ?? 'Atanmadı'}</b></span><span>Termin: <b className="text-foreground">{item.dueDate ? dateLabel(item.dueDate) : 'Belirtilmedi'}</b></span></div></div><Button variant="outline" size="sm" onClick={() => onEdit(item)}>DÖF’ü düzenle</Button></div></article>)}</div> : <Empty title="Uygunsuzluk kaydı yok" detail="Reddedilen bir kontrol kaydedildiğinde izlenebilir DÖF kaydı burada görünür." />}</CardContent></Card>;
}

function HoldsPanel({ holds, warehouses, locations, onScrap }: { holds: QualityWorkspace['holds']; warehouses: QualityWorkspace['warehouses']; locations: QualityWorkspace['locations']; onScrap: (id: string) => void }) {
  return <div className="space-y-4"><div className="flex items-start gap-3 rounded-lg border border-rose-300 bg-rose-50 p-4 text-rose-950 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-100"><ShieldAlert className="mt-0.5 size-5 shrink-0" /><div><p className="text-sm font-bold">Karantina stokları kullanım dışıdır</p><p className="mt-1 text-xs leading-5 opacity-80">Karantinaya alınan miktar normal stok çıkışı ve sevkiyatından bloke edilir. Yeniden muayene kabul edilirse orijinal depoya/rafa geri döner; ret halinde karantinada kalır. Hurdaya ayırma yalnızca sunucu tarafından yetkilendirilmiş yöneticilerce tamamlanabilir.</p></div></div>
    <Card><CardHeader className="border-b border-border px-4 py-4"><p className="eyebrow">AKTİF STOK BLOKAJLARI</p><CardTitle className="mt-1 text-lg">Karantina bekletmeleri</CardTitle></CardHeader><CardContent className="p-4">{holds.length ? <div className="space-y-3">{holds.map((hold) => <article key={hold.id} className="grid gap-4 rounded-lg border border-rose-200 bg-card p-4 dark:border-rose-900/70 lg:grid-cols-[1fr_auto]"><div><div className="flex flex-wrap items-center gap-2"><StatusTag status="active" /><span className="font-mono text-xs font-bold">{hold.inspectionNumber}</span><span className="text-[11px] text-muted-foreground">Bekletme {dateLabel(hold.createdAt)}</span></div><h3 className="mt-2 font-semibold">{hold.stockCode} · {hold.stockName}</h3><div className="mt-2 grid gap-2 text-xs sm:grid-cols-3"><p><span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Bloke miktar</span><b className="mt-1 block text-base tabular-nums text-rose-700 dark:text-rose-300">{fmt(hold.quantity)}</b></p><p><span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Karantina konumu</span><b className="mt-1 block">{hold.quarantineWarehouseName}{hold.quarantineLocationName ? ` / ${hold.quarantineLocationName}` : ''}</b></p><p><span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Orijinal konum</span><b className="mt-1 block">{hold.sourceWarehouseName}{hold.sourceLocationName ? ` / ${hold.sourceLocationName}` : ''}</b></p></div><p className="mt-3 text-[10px] text-muted-foreground">Yeniden muayene oluştururken bu bekletmeyi seçin; kabul kararı miktarı otomatik iade eder.</p></div><div className="flex items-center"><Button variant="outline" className="border-destructive/30 text-destructive hover:bg-destructive/5" onClick={() => onScrap(hold.id)} disabled={!warehouses.some((warehouse) => warehouse.type === 'scrap')}>Hurdaya ayır</Button></div></article>)}</div> : <Empty title="Aktif karantina yok" detail="İlk kalite reddinde karantina deposuna taşınan stoklar burada takip edilir." />}</CardContent></Card>
    {!warehouses.some((warehouse) => warehouse.type === 'scrap') && <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">Hurdaya ayırma için tanımlı hurda tipi depo bulunamadı. Depo tanımlandıktan sonra işlem etkinleşir.</p>}
    <p className="text-[10px] text-muted-foreground">{locations.length} aktif raf konumu kayıtlı.</p>
  </div>;
}

function Reports({ workspace, loading, dark, tickColor, gridColor }: { workspace: QualityWorkspace; loading: boolean; dark: boolean; tickColor: string; gridColor: string }) {
  const reports = workspace.reports;
  const monthly = reports.monthlyTrend.map((row) => ({ ...row, label: chartMonth(row.month) }));
  const supplier = reports.supplierPerformance;
  const defects = reports.defectsByCriterion;
  const measurements = reports.measurementSeries;
  const surface = { backgroundColor: dark ? '#192927' : '#f8faf7', border: `1px solid ${gridColor}`, borderRadius: 6, color: dark ? '#e3ece7' : '#263d39', fontSize: 12 };
  const cardHeader = (title: string, subtitle: string, data: object[], filename: string) => <CardHeader className="flex-row items-start justify-between gap-3 border-b border-border px-4 py-3"><div><p className="eyebrow">KALİTE RAPORU</p><CardTitle className="mt-1 text-base">{title}</CardTitle><CardDescription className="mt-1 text-xs">{subtitle}</CardDescription></div><CsvAction data={data} filename={filename} /></CardHeader>;
  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
      ['Bu ay kontrol', fmt(workspace.summary.inspectionsThisMonth), 'Gerçekleşen muayene'],
      ['Kabul oranı', `${fmt(workspace.summary.passRate)}%`, 'Tüm kalite kontrolleri'],
      ['Açık DÖF', fmt(workspace.summary.openNonconformities), 'Kapatılmayı bekliyor'],
      ['Aktif karantina', fmt(workspace.summary.activeHeldQuantity), 'Bloke miktar'],
    ].map(([label, value, note], index) => <Card key={label}><CardContent className="p-4"><p className="text-[10px] font-bold uppercase tracking-[.13em] text-muted-foreground">{label}</p>{loading ? <Skeleton className="mt-2 h-8 w-20" /> : <p className={`mt-2 font-serif text-2xl font-semibold tabular-nums ${index === 2 && workspace.summary.openNonconformities ? 'text-amber-700 dark:text-amber-300' : index === 3 && workspace.summary.activeHeldQuantity ? 'text-rose-700 dark:text-rose-300' : 'text-primary'}`}>{value}</p>}<p className="mt-1 text-[10px] text-muted-foreground">{note}</p></CardContent></Card>)}</div>
    <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4"><div><p className="eyebrow">RAPOR KAPSAMI</p><p className="mt-1 text-sm font-semibold">Gerçekleşen muayene ve tedarikçi kalite kayıtları</p><p className="mt-1 text-xs text-muted-foreground">Grafikler yalnızca çalışma alanında bulunan kayıtları gösterir. Boş seriler için değer türetilmez.</p></div><span className="rounded-md border border-border bg-muted/60 px-3 py-2 text-xs">Aktif plan <b className="ml-1 tabular-nums">{workspace.controlPlans.filter((plan) => plan.isActive).length}</b></span></CardContent></Card>
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>{cardHeader('Aylık kontrol eğilimi', 'Kontrol sayısı ve kabul / ret dağılımı', monthly.map(({ label, ...row }) => ({ Ay: label, Kontrol: row.inspected, Kabul: row.passed, Ret: row.failed })), 'aylik-kalite-kontrol.csv')}<CardContent className="p-4">{loading ? <Skeleton className="h-[270px] w-full" /> : monthly.length ? <ResponsiveContainer width="100%" height={270}><AreaChart data={monthly} margin={{ top: 10, right: 10, left: -14, bottom: 0 }}><defs><linearGradient id="inspectionGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={COLORS.blue} stopOpacity={0.27} /><stop offset="100%" stopColor={COLORS.blue} stopOpacity={0.02} /></linearGradient></defs><CartesianGrid stroke={gridColor} vertical={false} /><XAxis dataKey="label" tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} /><YAxis tick={{ fill: tickColor, fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} /><Tooltip contentStyle={surface} /><Area dataKey="inspected" name="Kontrol" type="monotone" stroke={COLORS.blue} fill="url(#inspectionGradient)" strokeWidth={2} isAnimationActive={false} /><Line dataKey="passed" name="Kabul" type="monotone" stroke={COLORS.teal} dot={false} strokeWidth={2} isAnimationActive={false} /><Line dataKey="failed" name="Ret" type="monotone" stroke={COLORS.red} dot={false} strokeWidth={2} isAnimationActive={false} /></AreaChart></ResponsiveContainer> : <Empty title="Aylık kontrol verisi yok" detail="Rapor, kontrol kaydı oluştuğunda aylık eğilimi gösterecek." />}</CardContent></Card>
      <Card>{cardHeader('Tedarikçi kalite performansı', 'Kontrol edilen miktar ve ret oranı', supplier.map((row) => ({ Tedarikçi: row.supplierName, Muayene: row.inspections, 'Kontrol miktarı': row.checkedQuantity, 'Ret miktarı': row.rejectedQuantity, 'Ret oranı (%)': row.rejectionRate })), 'tedarikci-kalite-performansi.csv')}<CardContent className="p-4">{loading ? <Skeleton className="h-[270px] w-full" /> : supplier.length ? <ResponsiveContainer width="100%" height={270}><ComposedChart data={supplier.slice(0, 10)} margin={{ top: 10, right: 4, left: -12, bottom: 20 }}><CartesianGrid stroke={gridColor} vertical={false} /><XAxis dataKey="supplierName" tick={{ fill: tickColor, fontSize: 10 }} angle={-20} textAnchor="end" interval={0} axisLine={false} tickLine={false} /><YAxis yAxisId="qty" tick={{ fill: tickColor, fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis yAxisId="rate" orientation="right" tick={{ fill: tickColor, fontSize: 10 }} unit="%" axisLine={false} tickLine={false} /><Tooltip contentStyle={surface} /><Bar yAxisId="qty" dataKey="checkedQuantity" name="Kontrol miktarı" fill={COLORS.blue} fillOpacity={0.82} radius={[3, 3, 0, 0]} isAnimationActive={false} /><Line yAxisId="rate" dataKey="rejectionRate" name="Ret oranı (%)" stroke={COLORS.red} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} /></ComposedChart></ResponsiveContainer> : <Empty title="Tedarikçi verisi yok" detail="Tedarikçi bilgisiyle kaydedilen giriş muayeneleri burada değerlendirilir." />}</CardContent></Card>
      <Card>{cardHeader('En sık başarısız kriterler', 'Kriter bazında başarısız ölçüm sayısı', defects.map((row) => ({ Kriter: row.criterionName, Başarısızlık: row.failures })), 'basarisiz-kriterler.csv')}<CardContent className="p-4">{loading ? <Skeleton className="h-[260px] w-full" /> : defects.length ? <ResponsiveContainer width="100%" height={260}><BarChart data={defects.slice(0, 10)} layout="vertical" margin={{ top: 4, right: 16, left: 12, bottom: 0 }}><CartesianGrid stroke={gridColor} horizontal={false} /><XAxis type="number" tick={{ fill: tickColor, fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} /><YAxis type="category" dataKey="criterionName" width={130} tick={{ fill: tickColor, fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip contentStyle={surface} /><Bar dataKey="failures" name="Başarısızlık" fill={COLORS.amber} fillOpacity={0.85} radius={[0, 3, 3, 0]} isAnimationActive={false} /></BarChart></ResponsiveContainer> : <Empty title="Başarısız kriter kaydı yok" detail="Ölçüm ve kontrol sonuçlarındaki retler kriter bazında raporlanır." />}</CardContent></Card>
      <Card>{cardHeader('Ölçüm izleme / SPC', 'Ölçüm serisi ve tanımlı alt-üst sınırlar', measurements.flatMap((series) => series.points.map((point) => ({ Kriter: series.criterionName, Tarih: point.inspectionDate, Değer: point.value, Birim: series.unit ?? '', 'Alt limit': series.lowerLimit ?? '', 'Üst limit': series.upperLimit ?? '' }))), 'olcum-izleme-serileri.csv')}<CardContent className="space-y-5 p-4">{loading ? <Skeleton className="h-[270px] w-full" /> : measurements.length ? measurements.filter((series) => series.points.length).map((series) => <div key={series.criterionId} className="border-b border-border pb-4 last:border-0 last:pb-0"><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold">{series.criterionName}{series.unit ? ` (${series.unit})` : ''}</p><span className="text-[10px] text-muted-foreground">Alt {series.lowerLimit ?? '—'} · Üst {series.upperLimit ?? '—'}</span></div><ResponsiveContainer width="100%" height={150}><AreaChart data={series.points} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}><CartesianGrid stroke={gridColor} vertical={false} /><XAxis dataKey="inspectionDate" tickFormatter={(value: string) => dateLabel(value)} tick={{ fill: tickColor, fontSize: 9 }} axisLine={false} tickLine={false} /><YAxis tick={{ fill: tickColor, fontSize: 9 }} axisLine={false} tickLine={false} domain={['auto', 'auto']} /><Tooltip contentStyle={surface} labelFormatter={(value) => dateLabel(String(value))} /><Area dataKey="value" name={series.criterionName} type="linear" stroke={COLORS.teal} fill={COLORS.teal} fillOpacity={0.12} strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />{series.lowerLimit !== null && <ReferenceLine y={series.lowerLimit} stroke={COLORS.amber} strokeDasharray="4 3" />}{series.upperLimit !== null && <ReferenceLine y={series.upperLimit} stroke={COLORS.red} strokeDasharray="4 3" />}</AreaChart></ResponsiveContainer></div>) : <Empty title="Ölçüm serisi yok" detail="Sayısal değer girilen ölçüm kriterleri ve limitleri burada izlenir." />}</CardContent></Card>
    </div>
  </div>;
}

export function PlanDialog({ open, onOpenChange, pending, stockCards, serverError, onSubmit, workOrderContext }: { open: boolean; onOpenChange: (open: boolean) => void; pending: boolean; stockCards: QualityWorkspace['stockCards']; serverError: string; onSubmit: (data: QualityControlPlanInput) => void; workOrderContext?: WorkOrderPlanContext }) {
  const emptyCriterion = (): QualityCriterionInput => ({
    name: '', method: 'measurement', unit: null, targetValue: null, lowerLimit: null, upperLimit: null, required: true,
    processNumber: null, processName: null, machineEquipment: null, characteristicNumber: null,
    characteristicType: 'product', specialCharacteristicClass: null, specificationTolerance: null,
    evaluationTechnique: null, sampleQuantity: null, sampleFrequency: null, controlMethod: null, reactionPlan: null,
  });
  const emptyDetails = (): PlanDetailsDraft => ({
    productionPhase: 'serial', planNumber: '', companyName: '', partRevision: '',
    originalDate: '', revisionDate: '', responsibleName: '', responsibleContact: '',
    approvedBy: '', approvedByContact: '', approvalDate: '',
  });
  const [name, setName] = useState('');
  const [stage, setStage] = useState<InspectionStage>('incoming');
  const [stockCardId, setStockCardId] = useState('');
  const [stockCardSearch, setStockCardSearch] = useState('');
  const [revision, setRevision] = useState('A');
  const [sampleSize, setSampleSize] = useState('1');
  const [details, setDetails] = useState<PlanDetailsDraft>(emptyDetails());
  const [criteria, setCriteria] = useState<QualityCriterionInput[]>([emptyCriterion()]);
  const [error, setError] = useState('');
  const [contextOperationId, setContextOperationId] = useState(workOrderContext?.initialOperationId ?? '');
  const selectedCard = stockCards.find((card) => card.id === stockCardId);
  const selectedContextOperation = workOrderContext?.operations.find((operation) => operation.id === contextOperationId);
  const filteredStockCards = useMemo(() => {
    const query = stockCardSearch.trim().toLocaleLowerCase('tr-TR');
    if (!query) return stockCards;
    return stockCards.filter((card) =>
      `${card.code} ${card.name}`.toLocaleLowerCase('tr-TR').includes(query),
    );
  }, [stockCards, stockCardSearch]);

  useEffect(() => {
    if (!open) {
      setName('');
      setStage('incoming');
      setStockCardId('');
      setStockCardSearch('');
      setRevision('A');
      setSampleSize('1');
      setDetails(emptyDetails());
      setCriteria([emptyCriterion()]);
      setError('');
      setContextOperationId('');
      return;
    }
    if (workOrderContext) {
      const operation = workOrderContext.operations.find((item) => item.id === workOrderContext.initialOperationId) ?? workOrderContext.operations[0];
      setName(operation ? `${operation.name} proses kontrol planı` : `${workOrderContext.workOrderNumber} proses kontrol planı`);
      setStage('process');
      setStockCardId(workOrderContext.stockCardId);
      setStockCardSearch('');
      setRevision('A');
      setSampleSize('1');
      setDetails(emptyDetails());
      setContextOperationId(operation?.id ?? '');
      setCriteria([{
        ...emptyCriterion(),
        ...(operation ? {
          processNumber: String(operation.sequence + 1),
          processName: operation.name,
          characteristicType: 'process' as const,
        } : {}),
      }]);
      setError('');
    }
  }, [open, workOrderContext?.initialOperationId, workOrderContext?.stockCardId, workOrderContext?.workOrderNumber]);

  const updateCriterion = (index: number, change: Partial<QualityCriterionInput>) =>
    setCriteria((items) => items.map((item, position) => position === index ? { ...item, ...change } : item));
  const emptyContextCriterion = () => ({
    ...emptyCriterion(),
    ...(selectedContextOperation ? {
      processNumber: String(selectedContextOperation.sequence + 1),
      processName: selectedContextOperation.name,
      characteristicType: 'process' as const,
    } : {}),
  });
  const changeContextOperation = (operationId: string) => {
    const operation = workOrderContext?.operations.find((item) => item.id === operationId);
    setContextOperationId(operationId);
    if (!operation) return;
    setCriteria((items) => items.map((item) => ({
      ...item,
      processNumber: String(operation.sequence + 1),
      processName: operation.name,
      characteristicType: item.characteristicType ?? 'process',
    })));
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!stockCardId || !selectedCard) { setError('Kontrol edilecek stok kartını önce seçmelisiniz.'); return; }
    if (!name.trim() || !revision.trim() || !criteria.length || criteria.some((item) => !item.name.trim())) {
      setError('Plan adı, revizyon ve adı girilmiş en az bir kontrol karakteristiği gereklidir.');
      return;
    }
    const size = Number(sampleSize);
    if (!Number.isInteger(size) || size < 1 || size > 1_000_000) {
      setError('Genel örneklem büyüklüğü 1 ile 1.000.000 arasında tam sayı olmalıdır.');
      return;
    }
    if (criteria.some((item) =>
      (item.lowerLimit !== null && !Number.isFinite(item.lowerLimit)) ||
      (item.upperLimit !== null && !Number.isFinite(item.upperLimit)) ||
      (item.lowerLimit !== null && item.upperLimit !== null && item.lowerLimit > item.upperLimit) ||
      (item.sampleQuantity != null && (!Number.isInteger(item.sampleQuantity) || item.sampleQuantity < 1 || item.sampleQuantity > 1_000_000))
    )) {
      setError('Alt sınır üst sınırdan büyük olamaz; örnek miktarı da 1 ile 1.000.000 arasında tam sayı olmalıdır.');
      return;
    }
    const dateValue = (value: string) => value || null;
    onSubmit({
      name: name.trim(),
      stage: workOrderContext ? 'process' : stage,
      stockCardId: workOrderContext?.stockCardId ?? stockCardId,
      revision: revision.trim(),
      sampleSize: size,
      details: {
        ...details,
        planNumber: details.planNumber?.trim() || null,
        companyName: details.companyName?.trim() || null,
        partRevision: details.partRevision?.trim() || null,
        responsibleName: details.responsibleName?.trim() || null,
        responsibleContact: details.responsibleContact?.trim() || null,
        approvedBy: details.approvedBy?.trim() || null,
        approvedByContact: details.approvedByContact?.trim() || null,
        originalDate: dateValue(details.originalDate),
        revisionDate: dateValue(details.revisionDate),
        approvalDate: dateValue(details.approvalDate),
      },
      criteria: criteria.map((item) => ({
        ...item,
        name: item.name.trim(),
        unit: item.unit?.trim() || null,
        targetValue: item.targetValue?.trim() || null,
        processNumber: selectedContextOperation ? String(selectedContextOperation.sequence + 1) : item.processNumber?.trim() || null,
        processName: selectedContextOperation ? selectedContextOperation.name : item.processName?.trim() || null,
        machineEquipment: item.machineEquipment?.trim() || null,
        characteristicNumber: item.characteristicNumber?.trim() || null,
        specialCharacteristicClass: item.specialCharacteristicClass?.trim() || null,
        specificationTolerance: item.specificationTolerance?.trim() || null,
        evaluationTechnique: item.evaluationTechnique?.trim() || null,
        sampleFrequency: item.sampleFrequency?.trim() || null,
        controlMethod: item.controlMethod?.trim() || null,
        reactionPlan: item.reactionPlan?.trim() || null,
      })),
    });
  };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-5xl">
      <DialogHeader>
        <DialogTitle>Kontrol planı oluştur</DialogTitle>
        <DialogDescription>{workOrderContext ? `${workOrderContext.workOrderNumber} iş emrinin operasyonlarından birini seçin. Oluşturulan etkin proses planı, bu iş emrinin ürününe ve seçilen aşamaya bağlanır.` : 'Önce kontrol edilecek parçayı belirleyin. Plan başlığı ve proses kontrol satırları bu seçime bağlanır.'}</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-5">
        <section className="rounded-lg border border-primary/25 bg-primary/5 p-4">
          <div className="flex items-start gap-3">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">1</span>
            <div className="min-w-0 flex-1">
              {workOrderContext ? <Field label="İş emrinin ürünü">
                <div className="rounded-md border border-border bg-background px-3 py-2.5 text-sm font-medium">{selectedCard ? `${selectedCard.code} · ${selectedCard.name}` : 'Ürün kartı bulunamadı'}</div>
              </Field> : <Field label="Kontrol edilecek parça / stok kartı (zorunlu)">
                <div className="space-y-2">
                  <Input
                    value={stockCardSearch}
                    onChange={(event) => setStockCardSearch(event.target.value)}
                    placeholder="Stok kodu veya ürün adı ara"
                    aria-label="Stok kartlarında ara"
                    autoComplete="off"
                  />
                  <Select value={stockCardId} onValueChange={(value) => { setStockCardId(value); setStockCardSearch(''); setError(''); }}>
                    <SelectTrigger aria-label="Kontrol edilecek parça">
                      <SelectValue placeholder="Stok kodu veya ürün adı seçin" />
                    </SelectTrigger>
                    <SelectContent
                      className="max-h-64 overflow-y-scroll [scrollbar-width:thin] [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:rounded-full [&::-webkit-scrollbar-track]:bg-muted [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-muted-foreground/40"
                      style={{ maxHeight: 'min(60vh, 16rem)', overflowY: 'auto', scrollbarWidth: 'thin' }}
                    >
                      {filteredStockCards.map((card) => <SelectItem key={card.id} value={card.id}>{card.code} · {card.name}</SelectItem>)}
                      {filteredStockCards.length === 0 && <div className="px-3 py-5 text-center text-xs text-muted-foreground">Aramayla eşleşen stok kartı bulunamadı.</div>}
                    </SelectContent>
                  </Select>
                </div>
              </Field>}
              {stockCards.length === 0 && <p className="mt-2 text-xs text-amber-800 dark:text-amber-200">Bu firma için stok kartı listesi boş. Önce Stok/Depo bölümünde kontrol edilecek parçanın kartını oluşturun.</p>}
              {selectedCard && <p className="mt-2 text-xs text-primary">Seçilen parça: <b>{selectedCard.code} · {selectedCard.name}</b>. Aşağıda bu parçanın plan ayrıntılarını doldurun.</p>}
            </div>
          </div>
        </section>

        {selectedCard && <>
          <section className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-xs font-bold">2</span>
              <div><p className="text-sm font-semibold">Kontrol planı başlığı</p><p className="text-[11px] text-muted-foreground">Plan numarası, üretim safhası, revizyon ve sorumluluk bilgileri.</p></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Field label="Plan adı"><Input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required placeholder="Örn. Mamul final kontrol planı" /></Field>
              <Field label="Plan numarası"><Input value={details.planNumber ?? ''} onChange={(event) => setDetails((old) => ({ ...old, planNumber: event.target.value }))} maxLength={40} placeholder="Örn. KP-1001" /></Field>
              {workOrderContext
                ? <Field label="Kontrol aşaması"><div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm font-medium">Proses · {selectedContextOperation?.name ?? 'Operasyon seçin'}</div></Field>
                : <Field label="Kontrol aşaması"><Select value={stage} onValueChange={(value) => setStage(value as InspectionStage)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="incoming">Giriş</SelectItem><SelectItem value="process">Proses</SelectItem><SelectItem value="final">Final</SelectItem></SelectContent></Select></Field>}
              {workOrderContext && <Field label="İş emri operasyonu"><Select value={contextOperationId} onValueChange={changeContextOperation}><SelectTrigger><SelectValue placeholder="İş emri aşaması seçin" /></SelectTrigger><SelectContent>{workOrderContext.operations.map((operation) => <SelectItem key={operation.id} value={operation.id}>{operation.sequence + 1}. {operation.name}</SelectItem>)}</SelectContent></Select></Field>}
              <Field label="Üretim safhası"><Select value={details.productionPhase} onValueChange={(value) => setDetails((old) => ({ ...old, productionPhase: value as PlanDetailsDraft['productionPhase'] }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="prototype">Prototip</SelectItem><SelectItem value="pre_series">Ön seri</SelectItem><SelectItem value="serial">Seri üretim</SelectItem></SelectContent></Select></Field>
              <Field label="Firma adı"><Input value={details.companyName ?? ''} onChange={(event) => setDetails((old) => ({ ...old, companyName: event.target.value }))} maxLength={160} /></Field>
              <Field label="Parça revizyonu"><Input value={details.partRevision ?? ''} onChange={(event) => setDetails((old) => ({ ...old, partRevision: event.target.value }))} maxLength={40} placeholder="Örn. 1357 / B" /></Field>
              <Field label="Plan revizyonu"><Input value={revision} onChange={(event) => setRevision(event.target.value)} required maxLength={20} /></Field>
              <Field label="Genel örneklem miktarı"><Input type="number" min={1} max={1_000_000} value={sampleSize} onChange={(event) => setSampleSize(event.target.value)} required /></Field>
              <Field label="İlk yayın tarihi"><Input type="date" value={details.originalDate} onChange={(event) => setDetails((old) => ({ ...old, originalDate: event.target.value }))} /></Field>
              <Field label="Revizyon tarihi"><Input type="date" value={details.revisionDate} onChange={(event) => setDetails((old) => ({ ...old, revisionDate: event.target.value }))} /></Field>
              <Field label="Onay tarihi"><Input type="date" value={details.approvalDate} onChange={(event) => setDetails((old) => ({ ...old, approvalDate: event.target.value }))} /></Field>
              <Field label="Firma / müşteri iletişim bilgisi"><Input value={details.responsibleContact ?? ''} onChange={(event) => setDetails((old) => ({ ...old, responsibleContact: event.target.value }))} maxLength={240} placeholder="Telefon veya e-posta" /></Field>
              <Field label="Hazırlayan"><Input value={details.responsibleName ?? ''} onChange={(event) => setDetails((old) => ({ ...old, responsibleName: event.target.value }))} maxLength={160} /></Field>
              <Field label="Onaylayan"><Input value={details.approvedBy ?? ''} onChange={(event) => setDetails((old) => ({ ...old, approvedBy: event.target.value }))} maxLength={160} /></Field>
              <Field label="Onaylayan iletişim bilgisi"><Input value={details.approvedByContact ?? ''} onChange={(event) => setDetails((old) => ({ ...old, approvedByContact: event.target.value }))} maxLength={240} /></Field>
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-xs font-bold">3</span>
                <div><p className="text-sm font-semibold">Proses ve kontrol karakteristikleri</p><p className="text-[11px] text-muted-foreground">Proses akışındaki her adım için ekipmanı, toleransı, örneklemeyi ve reaksiyonu tanımlayın.</p></div>
              </div>
               <Button type="button" variant="outline" size="sm" onClick={() => setCriteria((items) => [...items, workOrderContext ? emptyContextCriterion() : emptyCriterion()])}><Plus className="mr-1.5 size-3.5" />Satır ekle</Button>
            </div>
            {criteria.map((criterion, index) => <div key={index} className="space-y-3 rounded-lg border border-border bg-muted/10 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Proses / kontrol satırı {index + 1}</span>
                <button type="button" disabled={criteria.length === 1} onClick={() => setCriteria((items) => items.filter((_, position) => position !== index))} className="text-[10px] text-muted-foreground hover:text-destructive disabled:opacity-40">Satırı kaldır</button>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                 <Field label="Proses / parça no"><Input value={criterion.processNumber ?? ''} onChange={(event) => updateCriterion(index, { processNumber: event.target.value })} maxLength={40} placeholder="Örn. 4" readOnly={Boolean(workOrderContext)} /></Field>
                 <Field label="Proses adı / tanımı"><Input value={criterion.processName ?? ''} onChange={(event) => updateCriterion(index, { processName: event.target.value })} maxLength={160} placeholder="Örn. Plastik enjeksiyon" readOnly={Boolean(workOrderContext)} /></Field>
                <Field label="Makine / cihaz / mastar / kalıp"><Input value={criterion.machineEquipment ?? ''} onChange={(event) => updateCriterion(index, { machineEquipment: event.target.value })} maxLength={160} placeholder="Örn. Enjeksiyon presi No 03" /></Field>
              </div>
              <div className="border-t border-border/70 pt-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">1 · Kontrol edilecek özellik</p>
                <p className="mt-1 text-[10px] text-muted-foreground">Ölçülebilir veya gözlenebilir ürün/proses karakteristiğini seçin.</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-4">
                <Field label="Karakteristik no"><Input value={criterion.characteristicNumber ?? ''} onChange={(event) => updateCriterion(index, { characteristicNumber: event.target.value })} maxLength={40} placeholder="Örn. 12" /></Field>
                <Field label="Karakteristik türü"><Select value={criterion.characteristicType ?? 'product'} onValueChange={(value) => updateCriterion(index, { characteristicType: value as NonNullable<QualityCriterionInput['characteristicType']> })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="product">Ürün</SelectItem><SelectItem value="process">Proses</SelectItem></SelectContent></Select></Field>
                <Field label="Özel karakteristik sınıfı"><Input value={criterion.specialCharacteristicClass ?? ''} onChange={(event) => updateCriterion(index, { specialCharacteristicClass: event.target.value })} maxLength={80} placeholder="Örn. kritik / müşteri özel" /></Field>
                <Field label="Kontrol edilecek özellik"><Input aria-label={`Kontrol satırı ${index + 1} karakteristiği`} value={criterion.name} onChange={(event) => updateCriterion(index, { name: event.target.value })} maxLength={120} required placeholder="Örn. Dış çap" /></Field>
              </div>
              <div className="border-t border-border/70 pt-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">2 · Kabul şartı ve kontrol tekniği</p>
                <p className="mt-1 text-[10px] text-muted-foreground">Şartname/tolerans ile ölçüm veya değerlendirme aracını yazın; sayısal sonuçlarda alt ve üst limitleri de girin.</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="Ürün / proses şartnamesi ve toleransı"><Input value={criterion.specificationTolerance ?? ''} onChange={(event) => updateCriterion(index, { specificationTolerance: event.target.value })} maxLength={500} placeholder="Örn. 15 ± 1 mm veya çizim no / tolerans" /></Field>
                <Field label="Değerlendirme / ölçüm tekniği"><Input value={criterion.evaluationTechnique ?? ''} onChange={(event) => updateCriterion(index, { evaluationTechnique: event.target.value })} maxLength={240} placeholder="Örn. Mastar #12, dijital kumpas" /></Field>
              </div>
              <div className="grid gap-2 sm:grid-cols-4">
                <Field label="Kayıt yöntemi"><Select value={criterion.method} onValueChange={(value) => updateCriterion(index, { method: value as QualityCriterionInput['method'] })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="measurement">Ölçüm</SelectItem><SelectItem value="visual">Görsel</SelectItem><SelectItem value="functional">Fonksiyon</SelectItem><SelectItem value="document">Doküman</SelectItem></SelectContent></Select></Field>
                <Field label="Birim"><Input value={criterion.unit ?? ''} onChange={(event) => updateCriterion(index, { unit: event.target.value || null })} maxLength={24} placeholder="mm" /></Field>
                <Field label="Hedef değer"><Input value={criterion.targetValue ?? ''} onChange={(event) => updateCriterion(index, { targetValue: event.target.value || null })} maxLength={80} /></Field>
                <Field label="Alt / üst ölçüm sınırları"><div className="grid grid-cols-2 gap-2"><Input aria-label="Alt limit" type="number" value={criterion.lowerLimit ?? ''} onChange={(event) => updateCriterion(index, { lowerLimit: event.target.value === '' ? null : Number(event.target.value) })} placeholder="Alt" /><Input aria-label="Üst limit" type="number" value={criterion.upperLimit ?? ''} onChange={(event) => updateCriterion(index, { upperLimit: event.target.value === '' ? null : Number(event.target.value) })} placeholder="Üst" /></div></Field>
              </div>
              <div className="border-t border-border/70 pt-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">3 · Örnekleme planı</p>
                <p className="mt-1 text-[10px] text-muted-foreground">Kontrol edilecek miktarı ve hangi olayda/sıklıkta tekrar edileceğini tanımlayın.</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <Field label="Örnek büyüklüğü"><Input type="number" min={1} max={1_000_000} value={criterion.sampleQuantity ?? ''} onChange={(event) => updateCriterion(index, { sampleQuantity: event.target.value === '' ? null : Number(event.target.value) })} placeholder={`Boşsa genel örneklem: ${sampleSize || '1'}`} /></Field>
                <Field label="Örnek sıklığı"><Input value={criterion.sampleFrequency ?? ''} onChange={(event) => updateCriterion(index, { sampleFrequency: event.target.value })} maxLength={160} placeholder="Örn. her vardiyada / saatte bir" /></Field>
                <Field label="Kontrol yöntemi"><Input value={criterion.controlMethod ?? ''} onChange={(event) => updateCriterion(index, { controlMethod: event.target.value })} maxLength={240} placeholder="Örn. kontrol kartı / ilk parça onayı" /></Field>
              </div>
              <div className="border-t border-border/70 pt-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">4 · Uygunsuzlukta yapılacaklar</p>
                <p className="mt-1 text-[10px] text-muted-foreground">Durdurma, ayırma/karantina, sorumluya bildirim ve yeniden kontrol adımlarını yazın.</p>
              </div>
              <Field label="Uygunsuzluk reaksiyon planı"><Textarea value={criterion.reactionPlan ?? ''} onChange={(event) => updateCriterion(index, { reactionPlan: event.target.value })} maxLength={1000} rows={2} placeholder="Uygunsuzlukta yapılacak ilk işlem, bilgilendirilecek sorumlu ve gerekli durdurma/ayırma adımları" /></Field>
              <label className="inline-flex items-center gap-2 text-[11px] font-medium"><input type="checkbox" checked={criterion.required} onChange={(event) => updateCriterion(index, { required: event.target.checked })} className="accent-primary" />Bu karakteristikte zorunlu kontrol</label>
            </div>)}
          </section>
        </>}

        {(error || serverError) && <p role="alert" className="rounded border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">{error || serverError}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button>
          {selectedCard && <Button type="submit" disabled={pending}>{pending ? 'Kaydediliyor…' : 'Planı kaydet'}</Button>}
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

export function CheckpointDialog({ open, onOpenChange, workOrder, workspace, pending, serverError, onSubmit }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workOrder: QualityWorkspace['workOrders'][number] | null;
  workspace?: QualityWorkspace;
  pending: boolean;
  serverError: string;
  onSubmit: (workOrderId: string, checkpoints: WorkOrderQualityCheckpointInput[]) => void;
}) {
  const [rows, setRows] = useState<WorkOrderQualityCheckpointInput[]>([]);
  const [error, setError] = useState('');
  const operations = (workspace?.workOrderOperations ?? [])
    .filter((operation) => operation.workOrderId === workOrder?.id)
    .sort((left, right) => left.sequence - right.sequence);
  const plans = workspace?.controlPlans ?? [];
  useEffect(() => {
    if (!open || !workOrder) return;
    setRows((workspace?.qualityCheckpoints ?? [])
      .filter((checkpoint) => checkpoint.workOrderId === workOrder.id)
      .sort((left, right) => left.sequence - right.sequence)
      .map(({ kind, planId, operationId, label }) => ({ kind, planId, operationId, label })));
    setError('');
  }, [open, workOrder?.id, workspace?.qualityCheckpoints]);
  const planOptions = (kind: CheckpointKind) => plans.filter((plan) =>
    plan.isActive &&
    plan.stage === (kind === 'final' ? 'final' : 'process') &&
    (!plan.stockCardId || !workOrder?.stockCardId || plan.stockCardId === workOrder.stockCardId),
  );
  const addRow = (kind: CheckpointKind) => {
    setRows((current) => {
      const row: WorkOrderQualityCheckpointInput = {
        kind,
        planId: '',
        operationId: kind === 'final' ? null : operations[0]?.id ?? null,
        label: kind === 'first_sample' ? 'İlk numune' : kind === 'final' ? 'Final onayı' : `Ara kontrol ${current.filter((item) => item.kind === 'process').length + 1}`,
      };
      if (kind === 'first_sample') return [row, ...current];
      if (kind === 'final') return [...current, row];
      const finalIndex = current.findIndex((item) => item.kind === 'final');
      return finalIndex < 0 ? [...current, row] : [...current.slice(0, finalIndex), row, ...current.slice(finalIndex)];
    });
    setError('');
  };
  const changeRow = (index: number, change: Partial<WorkOrderQualityCheckpointInput>) =>
    setRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, ...change } : row));
  const moveRow = (index: number, direction: -1 | 1) => setRows((current) => {
    const target = index + direction;
    if (target < 0 || target >= current.length) return current;
    const moved = [...current];
    [moved[index], moved[target]] = [moved[target]!, moved[index]!];
    return moved;
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!workOrder) return;
    if (rows.filter((row) => row.kind === 'first_sample').length > 1 || rows.filter((row) => row.kind === 'final').length > 1) {
      setError('Bir iş emrinde en fazla bir ilk numune ve bir final kontrolü tanımlanabilir.'); return;
    }
    if (rows.some((row, index) =>
      (row.kind === 'first_sample' && index !== 0) ||
      (row.kind === 'final' && index !== rows.length - 1),
    )) { setError('İlk numune ilk sırada, final kontrolü son sırada olmalıdır.'); return; }
    const invalid = rows.find((row) =>
      !row.label.trim() ||
      !planOptions(row.kind).some((plan) => plan.id === row.planId) ||
      (row.kind !== 'final' && !operations.some((operation) => operation.id === row.operationId)),
    );
    if (invalid) { setError('Her kontrol noktası için geçerli bir plan, işlem adı ve operasyon seçin.'); return; }
    onSubmit(workOrder.id, rows.map((row) => ({
      ...row,
      operationId: row.kind === 'final' ? null : row.operationId,
      label: row.label.trim(),
    })));
  };
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
    <DialogHeader><DialogTitle>İş emri kontrol sırası</DialogTitle><DialogDescription>{workOrder ? `${workOrder.workOrderNumber} · ${workOrder.productName}` : 'İş emri yükleniyor.'} İlk numune ilgili ilk operasyonu, ara kontrol seçilen operasyon tamamlandıktan sonraki adımı, final kontrol ise stok onayını yönetir.</DialogDescription></DialogHeader>
    {workOrder ? <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={!operations.length || rows.some((row) => row.kind === 'first_sample')} onClick={() => addRow('first_sample')}>İlk numune ekle</Button>
        <Button type="button" variant="outline" disabled={!operations.length} onClick={() => addRow('process')}>Ara kontrol ekle</Button>
        <Button type="button" variant="outline" disabled={rows.some((row) => row.kind === 'final')} onClick={() => addRow('final')}>Final kontrol ekle</Button>
        <Button type="button" variant="ghost" disabled={!rows.length} onClick={() => setRows([])}>Tümünü kaldır</Button>
      </div>
      {!operations.length && <p role="alert" className="rounded border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">Önce iş emrine en az bir operasyon ekleyin.</p>}
      {rows.length ? <div className="space-y-3">{rows.map((row, index) => <div key={`${row.kind}-${index}`} className="rounded-lg border border-border p-3">
        <div className="mb-3 flex items-center justify-between gap-3"><p className="text-xs font-bold">{index + 1}. kontrol · {row.kind === 'first_sample' ? 'İlk numune' : row.kind === 'final' ? 'Final' : 'Ara kontrol'}</p><div className="flex gap-1"><Button type="button" size="sm" variant="ghost" disabled={index === 0} onClick={() => moveRow(index, -1)}>Yukarı</Button><Button type="button" size="sm" variant="ghost" disabled={index === rows.length - 1} onClick={() => moveRow(index, 1)}>Aşağı</Button><Button type="button" size="sm" variant="ghost" onClick={() => setRows((current) => current.filter((_, rowIndex) => rowIndex !== index))}>Kaldır</Button></div></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Kontrol adı"><Input value={row.label} onChange={(event) => changeRow(index, { label: event.target.value })} maxLength={120} required /></Field>
          <Field label="Kontrol planı"><Select value={row.planId || 'none'} onValueChange={(value) => changeRow(index, { planId: value === 'none' ? '' : value })}><SelectTrigger><SelectValue placeholder="Plan seçin" /></SelectTrigger><SelectContent><SelectItem value="none">Plan seçin</SelectItem>{planOptions(row.kind).map((plan) => <SelectItem key={plan.id} value={plan.id}>{plan.name} · Rev. {plan.revision}</SelectItem>)}</SelectContent></Select></Field>
          {row.kind !== 'final' && <Field label={row.kind === 'first_sample' ? 'İlk üretim operasyonu' : 'Kontrolün bağlandığı operasyon'}><Select value={row.operationId ?? 'none'} disabled={row.kind === 'first_sample'} onValueChange={(value) => changeRow(index, { operationId: value === 'none' ? null : value })}><SelectTrigger><SelectValue placeholder="Operasyon seçin" /></SelectTrigger><SelectContent>{operations.map((operation) => <SelectItem key={operation.id} value={operation.id}>{operation.sequence + 1}. {operation.name}</SelectItem>)}</SelectContent></Select></Field>}
          {row.kind === 'final' && <p className="self-end rounded bg-muted px-3 py-2 text-[11px] text-muted-foreground">Final kontrolü, operasyonlar tamamlanıp ürün paketlendiğinde kalite ekranında yapılır. Kabul edilen miktar maliyetle stoğa alınır.</p>}
        </div>
      </div>)}</div> : <Empty title="Kontrol noktası eklenmedi" detail="Sıra boş kaydedilirse bu iş emri için ek kalite kapısı uygulanmaz." />}
      {(error || serverError) && <p role="alert" className="rounded border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">{error || serverError}</p>}
      <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button><Button type="submit" disabled={pending}>{pending ? 'Kaydediliyor…' : 'Kontrol sırasını kaydet'}</Button></DialogFooter>
    </form> : <div className="py-6 text-center text-sm text-muted-foreground">İş emri bilgisi alınamadı. Listeyi yenileyip tekrar deneyin.</div>}
  </DialogContent></Dialog>;
}

export function InspectionDialog({ open, onOpenChange, workspace, initialWorkOrderId, initialStage, initialHoldId, initialCheckpointId, pending, serverError, onSubmit, workspaceLoading = false, workspaceError = '', onRetryWorkspace }: { open: boolean; onOpenChange: (open: boolean) => void; workspace?: QualityWorkspace; initialWorkOrderId?: string; initialStage?: InspectionStage; initialHoldId?: string; initialCheckpointId?: string; pending: boolean; serverError: string; onSubmit: (data: QualityInspectionInput) => void; workspaceLoading?: boolean; workspaceError?: string; onRetryWorkspace?: () => void }) {
  const allPlans = workspace?.controlPlans ?? [];
  const goodsReceiptsQuery = useGetGoodsReceipts(undefined, { query: { queryKey: getGetGoodsReceiptsQueryKey(), enabled: open } });
  const pendingReceiptItems = useMemo(() => (goodsReceiptsQuery.data ?? []).flatMap((receipt) =>
    receipt.items.filter((item) => item.inspectionStatus === 'pending').map((item) => ({ ...item, receipt })),
  ), [goodsReceiptsQuery.data]);
  const [stage, setStage] = useState<InspectionStage>('incoming');
  const [planId, setPlanId] = useState('');
  const [stockCardId, setStockCardId] = useState('');
  const [goodsReceiptItemId, setGoodsReceiptItemId] = useState('none');
  const [workOrderId, setWorkOrderId] = useState('none');
  const [checkpointId, setCheckpointId] = useState('none');
  const [holdId, setHoldId] = useState('none');
  const [lotNumber, setLotNumber] = useState('');
  const [sourceDocument, setSourceDocument] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [acceptedQuantity, setAcceptedQuantity] = useState('1');
  const [rejectedQuantity, setRejectedQuantity] = useState('0');
  const [sampleSize, setSampleSize] = useState('1');
  const [inspectionDate, setInspectionDate] = useState(new Date().toISOString().slice(0, 10));
  const [sourceWarehouseId, setSourceWarehouseId] = useState('none');
  const [sourceLocationId, setSourceLocationId] = useState('none');
  const [quarantineWarehouseId, setQuarantineWarehouseId] = useState('none');
  const [quarantineLocationId, setQuarantineLocationId] = useState('none');
  const [notes, setNotes] = useState('');
  const [results, setResults] = useState<InspectionResult[]>([]);
  const [error, setError] = useState('');
  const prefillAppliedRef = useRef(false);
  const selectedHold = workspace?.holds.find((hold) => hold.id === holdId && hold.status === 'active');
  const selectedReceiptItem = pendingReceiptItems.find((item) => item.id === goodsReceiptItemId);
  const reinspectionPlanIds = new Set((workspace?.holds ?? []).filter((hold) => hold.status === 'active').map((hold) => workspace?.inspections.find((inspection) => inspection.id === hold.inspectionId)?.planId).filter(Boolean));
  const checkpointPlanIds = new Set((workspace?.qualityCheckpoints ?? []).map((checkpoint) => checkpoint.planId));
  const plans = allPlans.filter((plan) => plan.isActive || reinspectionPlanIds.has(plan.id) || checkpointPlanIds.has(plan.id));
  const stagePlans = plans.filter((plan) =>
    plan.stage === stage &&
    (!plan.stockCardId || !stockCardId || plan.stockCardId === stockCardId),
  );
  const selectedPlan = allPlans.find((plan) => plan.id === planId);
  const selectedWorkOrder = workspace?.workOrders.find((workOrder) => workOrder.id === workOrderId);
  const workOrderCheckpoints = workspace?.qualityCheckpoints.filter((checkpoint) => checkpoint.workOrderId === workOrderId) ?? [];
  const selectedCheckpoint = workOrderCheckpoints.find((checkpoint) => checkpoint.id === checkpointId);
  const selectedCheckpointOperation = workspace?.workOrderOperations.find((operation) => operation.id === selectedCheckpoint?.operationId);
  const selectedPlanCriteria = selectedPlan
    ? criteriaForQualityOperation(selectedPlan.criteria, selectedCheckpointOperation)
    : [];
  const applicableFinalPlans = plans.filter((plan) =>
    plan.stage === 'final' &&
    (!plan.stockCardId || !stockCardId || plan.stockCardId === stockCardId),
  );
  const preReceiptFinalCheck = stage === 'final' && workOrderId !== 'none' &&
    !selectedHold &&
    (selectedCheckpoint?.kind === 'final' || applicableFinalPlans.some((plan) => plan.isActive));
  const quarantineWarehouses = (workspace?.warehouses.filter((warehouse) => warehouse.type === 'quarantine') ?? [])
    .sort((a, b) => a.code.localeCompare(b.code, 'tr'));
  const sourceLocations = workspace?.locations.filter((location) => location.warehouseId === sourceWarehouseId) ?? [];
  const quarantineLocations = workspace?.locations.filter((location) => location.warehouseId === quarantineWarehouseId) ?? [];
  const deferredProcessCheckpoint = Boolean(selectedCheckpoint && selectedCheckpoint.kind !== 'final');
  const setSelectedPlan = (id: string, linkedStockCardId?: string, linkedOperationId?: string | null) => {
    const plan = allPlans.find((item) => item.id === id);
    setPlanId(id);
    if (plan) {
      setStage(plan.stage);
      setStockCardId(plan.stockCardId ?? linkedStockCardId ?? '');
      setSampleSize(String(plan.sampleSize));
      const operation = workspace?.workOrderOperations.find((item) => item.id === (linkedOperationId ?? selectedCheckpoint?.operationId));
      const applicableCriteria = criteriaForQualityOperation(plan.criteria as PlanCriterion[], operation);
      setResults(applicableCriteria.map((criterion) => ({ criterionId: criterion.id, outcome: 'unrecorded', measuredValue: '', notes: '' })));
    }
  };
  useEffect(() => {
    if (!open) return;
    setError('');
    setPlanId('');
    setStockCardId('');
    setGoodsReceiptItemId('none');
    setHoldId('none');
    setStage('incoming');
    setLotNumber('');
    setSourceDocument('');
    setSupplierName('');
    setQuantity('1');
    setAcceptedQuantity('1');
    setRejectedQuantity('0');
    setSampleSize('1');
    setInspectionDate(new Date().toISOString().slice(0, 10));
    setWorkOrderId('none');
    setCheckpointId('none');
    setSourceWarehouseId('none');
    setSourceLocationId('none');
    setQuarantineWarehouseId('none');
    setQuarantineLocationId('none');
    setNotes('');
    setResults([]);
  }, [open]);
  useEffect(() => {
    if (!open) {
      prefillAppliedRef.current = false;
      return;
    }
    if (!initialWorkOrderId || prefillAppliedRef.current) return;
    const workOrder = workspace?.workOrders.find((item) => item.id === initialWorkOrderId);
    if (!workOrder) return;
    prefillAppliedRef.current = true;
    const checkpoint = workspace?.qualityCheckpoints.find((item) => item.id === initialCheckpointId);
    const nextStage = checkpoint
      ? checkpoint.kind === 'final' ? 'final' : 'process'
      : initialStage ?? (workOrder.status === 'completed' ? 'final' : 'process');
    setWorkOrderId(workOrder.id);
    setCheckpointId(checkpoint?.id ?? 'none');
    setStage(nextStage);
    setStockCardId(workOrder.stockCardId ?? '');
    setLotNumber(workOrder.lotNumber ?? '');
    if (checkpoint) {
      const plan = allPlans.find((item) => item.id === checkpoint.planId);
      if (plan) {
        setPlanId(plan.id);
        setSampleSize(String(plan.sampleSize));
        const operation = workspace?.workOrderOperations.find((item) => item.id === checkpoint.operationId);
        const applicableCriteria = criteriaForQualityOperation(plan.criteria as PlanCriterion[], operation);
        setResults(applicableCriteria.map((criterion) => ({
          criterionId: criterion.id,
          outcome: 'unrecorded',
          measuredValue: '',
          notes: '',
        })));
      }
      if (initialHoldId) setHoldId(initialHoldId);
      return;
    }
    const matching = allPlans.filter((plan) =>
      plan.isActive && plan.stage === nextStage &&
      (!plan.stockCardId || !workOrder.stockCardId || plan.stockCardId === workOrder.stockCardId),
    );
    const specific = matching.filter((plan) => plan.stockCardId === workOrder.stockCardId);
    const applicable = specific.length ? specific : matching;
    if (applicable.length === 1) {
      const plan = applicable[0]!;
      setPlanId(plan.id);
      setStage(plan.stage);
      setStockCardId(plan.stockCardId ?? workOrder.stockCardId ?? '');
      setSampleSize(String(plan.sampleSize));
      setResults((plan.criteria as PlanCriterion[]).map((criterion) => ({
        criterionId: criterion.id,
        outcome: 'unrecorded',
        measuredValue: '',
        notes: '',
      })));
    }
    if (initialHoldId) setHoldId(initialHoldId);
  }, [open, initialWorkOrderId, initialStage, initialHoldId, initialCheckpointId, workspace?.workOrders, workspace?.workOrderOperations, workspace?.qualityCheckpoints, allPlans]);
  const chooseReceiptItem = (id: string) => {
    setGoodsReceiptItemId(id);
    setError('');
    if (id === 'none') {
      setSourceWarehouseId('none');
      setQuarantineWarehouseId('none');
      return;
    }
    const item = pendingReceiptItems.find((candidate) => candidate.id === id);
    if (!item) return;
    if (!item.stockCardId) {
      setError("Stokta tutulmayan gider satırı kalite muayenesine yönlendirilemez.");
      return;
    }
    const stockCardId = item.stockCardId;
    setStage('incoming');
    setHoldId('none');
    setWorkOrderId('none');
    setStockCardId(stockCardId);
    setQuantity(String(item.usableQuantity));
    setAcceptedQuantity(String(item.usableQuantity));
    setRejectedQuantity('0');
    setSourceWarehouseId(item.receipt.receivingWarehouseId);
    setSourceLocationId('none');
    const quarantine = quarantineWarehouses.find((warehouse) => warehouse.code === 'DP-KAR') ?? quarantineWarehouses[0];
    setQuarantineWarehouseId(quarantine?.id ?? 'none');
    setQuarantineLocationId('none');
    setSourceDocument(item.receipt.deliveryNoteNumber || item.receipt.receiptNumber);
    setSupplierName(item.receipt.supplierName);
    setLotNumber(item.traceAllocations.find((trace) => trace.disposition === 'usable')?.identifier ?? '');
    const matching = allPlans.filter((plan) =>
      plan.isActive && plan.stage === 'incoming' &&
      (!plan.stockCardId || plan.stockCardId === stockCardId),
    );
    const specific = matching.filter((plan) => plan.stockCardId === stockCardId);
    const applicable = specific.length ? specific : matching;
    if (applicable.length === 1) setSelectedPlan(applicable[0]!.id, stockCardId);
    else {
      setPlanId('');
      setResults([]);
    }
  };
  useEffect(() => {
    if (!selectedHold) return;
    setStockCardId(selectedHold.stockCardId);
    setSourceWarehouseId(selectedHold.quarantineWarehouseId);
    setSourceLocationId(selectedHold.quarantineLocationId ?? 'none');
    setQuarantineWarehouseId(selectedHold.quarantineWarehouseId);
    setQuarantineLocationId(selectedHold.quarantineLocationId ?? 'none');
    setQuantity(String(selectedHold.quantity));
    setAcceptedQuantity(String(selectedHold.quantity));
    setRejectedQuantity('0');
    const originalInspection = workspace?.inspections.find((inspection) => inspection.id === selectedHold.inspectionId);
    if (originalInspection) {
      setWorkOrderId(originalInspection.workOrderId ?? 'none');
      setCheckpointId(originalInspection.checkpointId ?? 'none');
      setSelectedPlan(originalInspection.planId, originalInspection.workOrderId
        ? workspace?.workOrders.find((workOrder) => workOrder.id === originalInspection.workOrderId)?.stockCardId ?? undefined
        : undefined);
    }
  // setSelectedPlan deliberately updates the state values tied to the selected active hold.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdId]);
  const setResult = (criterionId: string, change: Partial<InspectionResult>) => setResults((items) => items.map((item) => item.criterionId === criterionId ? { ...item, ...change } : item));
  const rejected = deferredProcessCheckpoint ? 0 : Number(rejectedQuantity) || 0;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const total = Number(quantity), accepted = Number(acceptedQuantity), rejectQty = Number(rejectedQuantity), sample = Number(sampleSize);
    if (!selectedPlan || !stockCardId) { setError('Etkin kontrol planı ve ürün seçin.'); return; }
    const quantities = [total, accepted, rejectQty];
    if (quantities.some((value) => !Number.isFinite(value)) || total <= 0 || accepted < 0 || rejectQty < 0 ||
      quantities.some((value) => Math.abs(value - Math.round(value * 10_000) / 10_000) > 1e-9) ||
      Math.round((accepted + rejectQty) * 10_000) !== Math.round(total * 10_000)) {
      setError('Toplam, kabul ve ret miktarları geçerli olmalı; kabul + ret toplam miktara tam eşit olmalıdır (en fazla 4 ondalık basamak).'); return;
    }
    if (!Number.isInteger(sample) || sample < 1 || sample > 1_000_000) { setError('Gerçekleşen örneklem 1 ile 1.000.000 arasında tam sayı olmalıdır.'); return; }
    const criteria = selectedPlanCriteria;
    if (selectedCheckpoint && selectedCheckpoint.kind !== 'final' && !criteria.length) {
      setError('Seçilen operasyon aşaması için bu planda eşleşen kontrol maddesi yok.');
      return;
    }
    for (const criterion of criteria) {
      const result = results.find((item) => item.criterionId === criterion.id);
      if (!result || result.outcome === 'unrecorded') { setError(`“${criterion.name}” kriteri için Uygun, Uygunsuz veya Uygulanamaz sonucu seçin.`); return; }
      if (criterion.required && result.outcome === 'not_applicable') { setError(`“${criterion.name}” zorunlu kriterdir; Uygulanamaz seçilemez.`); return; }
      if (criterion.method === 'measurement' && result.measuredValue.trim()) {
        const measured = Number(result.measuredValue.trim().replace(',', '.'));
        if (!Number.isFinite(measured)) { setError(`“${criterion.name}” ölçümü sayısal bir değer olmalıdır.`); return; }
        const outOfLimit = (criterion.lowerLimit !== null && measured < criterion.lowerLimit) ||
          (criterion.upperLimit !== null && measured > criterion.upperLimit);
        if (outOfLimit && result.outcome !== 'fail') { setError(`“${criterion.name}” ölçümü tanımlı limitlerin dışında. Sonucu Uygunsuz seçin ve ret miktarını belirtin.`); return; }
      } else if (criterion.method === 'measurement' && criterion.required && !result.measuredValue.trim()) {
        setError(`“${criterion.name}” zorunlu ölçüm kriteri için ölçüm değeri girin.`); return;
      }
    }
    const anyFailed = results.some((result) => result.outcome === 'fail');
    if ((anyFailed || rejectQty > 0) && rejectQty <= 0) { setError('Uygunsuz kriter varsa ret miktarı sıfırdan büyük olmalıdır.'); return; }
    if (rejectQty > 0 && !deferredProcessCheckpoint && ((!preReceiptFinalCheck && sourceWarehouseId === 'none') || quarantineWarehouseId === 'none')) { setError(preReceiptFinalCheck ? 'Ret miktarı için karantina deposu seçilmelidir.' : 'Ret miktarı için kaynak depo ve karantina deposu seçilmelidir.'); return; }
    if (rejectQty > 0 && !deferredProcessCheckpoint && !quarantineWarehouses.some((warehouse) => warehouse.id === quarantineWarehouseId)) { setError('Hedef depo tipi karantina olmalıdır.'); return; }
    if (rejectQty > 0 && !selectedHold && sourceWarehouseId !== 'none' && sourceWarehouseId === quarantineWarehouseId) { setError('Kaynak depo ile karantina deposu farklı olmalıdır.'); return; }
    if ((preReceiptFinalCheck || selectedCheckpoint?.kind === 'final') && (!selectedWorkOrder || selectedWorkOrder.status !== 'completed')) { setError('Final kalite kontrolü için tamamlanmış bir iş emri seçin.'); return; }
    if (preReceiptFinalCheck && sourceWarehouseId === 'none') { setError('Kabul edilen mamulün otomatik stok girişi için normal hedef depoyu ve rafı seçin.'); return; }
    if (preReceiptFinalCheck && sourceWarehouseId !== 'none' && ['quarantine', 'scrap'].includes(workspace?.warehouses.find((warehouse) => warehouse.id === sourceWarehouseId)?.type ?? '')) { setError('Kabul edilen mamulün hedefi karantina veya hurda deposu olamaz.'); return; }
    onSubmit({
      planId: selectedPlan.id, stage: selectedPlan.stage, stockCardId, workOrderId: workOrderId === 'none' ? null : workOrderId, checkpointId: checkpointId === 'none' ? null : checkpointId, goodsReceiptItemId: goodsReceiptItemId === 'none' ? null : goodsReceiptItemId,
      reinspectionOfId: selectedHold?.inspectionId ?? null, lotNumber: lotNumber.trim() || null, sourceDocument: sourceDocument.trim() || null,
      supplierName: supplierName.trim() || null, quantity: total, acceptedQuantity: accepted, rejectedQuantity: rejectQty, sampleSize: sample,
      inspectionDate, results: results.map((result) => ({ criterionId: result.criterionId, outcome: result.outcome as 'pass' | 'fail' | 'not_applicable', measuredValue: result.measuredValue || null, notes: result.notes || null })),
      sourceWarehouseId: sourceWarehouseId === 'none' ? null : sourceWarehouseId, sourceLocationId: sourceLocationId === 'none' ? null : sourceLocationId,
      quarantineWarehouseId: (rejectQty > 0 && !deferredProcessCheckpoint) || goodsReceiptItemId !== 'none' ? quarantineWarehouseId : null,
      quarantineLocationId: goodsReceiptItemId !== 'none' ? null : rejectQty && quarantineLocationId !== 'none' ? quarantineLocationId : null,
      notes: notes.trim() || null,
    });
  };
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-4xl"><DialogHeader><DialogTitle>Muayene sonucu kaydet</DialogTitle><DialogDescription>{deferredProcessCheckpoint ? 'Plan ve ölçüm sonuçlarını kaydedin. Uygunsuz proses sonucu bağlı operasyonu ve sonraki adımları durdurur; üretimdeki miktar depo hareketi oluşturmadan bekler.' : 'Plan, lot ve örnek ölçümlerini kaydedin. Başarısız kriter veya ret miktarı kaydı başarısız yapar.'}</DialogDescription></DialogHeader>
    {workspaceLoading ? <div className="space-y-3 py-4"><Skeleton className="h-10 w-full" /><Skeleton className="h-28 w-full" /><Skeleton className="h-28 w-full" /></div> : workspaceError ? <div role="alert" className="space-y-3 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800"><p>{workspaceError}</p>{onRetryWorkspace ? <Button type="button" variant="outline" onClick={onRetryWorkspace}>Yeniden dene</Button> : null}</div> : plans.length ? <form onSubmit={submit} className="space-y-5">
      <div className="rounded-md border border-primary/20 bg-primary/5 px-3 py-2.5 text-xs leading-5 text-muted-foreground"><b className="text-foreground">Kaydetme kontrolleri:</b> Her kriterin sonucu seçilmelidir. Ölçüm değerleri sayısal olmalı ve tanımlı alt/üst limitlerle uyumlu olmalıdır. Kabul + ret miktarı toplam miktara eşit olmalıdır; ret varsa miktar karantinada kullanıma kapatılır.{preReceiptFinalCheck ? ' Final onayı kaydedildiğinde, maliyet hazırsa kabul edilen üretim seçilen depoya otomatik aktarılır. Ret varsa karantina çözülene kadar stok girişi bekler.' : selectedHold ? ' Yeniden kontrolde kabul edilen miktar tüm tutmalar çözüldüğünde ve maliyet hazırsa stoğa aktarılır.' : ''}</div>
      {stage === 'incoming' && <Field label="Mal kabul kaydı"><Select value={goodsReceiptItemId} onValueChange={chooseReceiptItem}><SelectTrigger data-testid="select-incoming-goods-receipt"><SelectValue placeholder="Genel giriş kontrolü veya bekleyen mal kabul seçin" /></SelectTrigger><SelectContent><SelectItem value="none">Genel giriş kontrolü</SelectItem>{pendingReceiptItems.map((item) => <SelectItem key={item.id} value={item.id}>{item.receipt.receiptNumber} · {item.stockCode} · {fmt(item.usableQuantity)} {item.mainUnit}</SelectItem>)}</SelectContent></Select></Field>}
      {goodsReceiptItemId !== 'none' && selectedReceiptItem && <div className="rounded-md border border-cyan-200 bg-cyan-50 px-3 py-2 text-xs text-cyan-950 dark:border-cyan-900 dark:bg-cyan-950/30 dark:text-cyan-100" data-testid="incoming-receipt-summary">Mal kabul {selectedReceiptItem.receipt.receiptNumber} · {selectedReceiptItem.receipt.supplierName} · kullanılabilir {fmt(selectedReceiptItem.usableQuantity)} {selectedReceiptItem.mainUnit}; hasarlı miktar bu muayeneye dahil değildir.</div>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Field label="Muayene türü"><Select value={stage} disabled={checkpointId !== 'none'} onValueChange={(value) => { setHoldId('none'); setCheckpointId('none'); setReinspectionPlan(); setGoodsReceiptItemId('none'); setStage(value as InspectionStage); setPlanId(''); setResults([]); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="incoming">Giriş kontrolü</SelectItem><SelectItem value="process">Proses kontrolü</SelectItem><SelectItem value="final">Final kontrolü</SelectItem></SelectContent></Select></Field>
        <Field label="Kontrol planı"><Select value={planId || 'none'} onValueChange={(value) => setSelectedPlan(value)}><SelectTrigger><SelectValue placeholder="Plan seçin" /></SelectTrigger><SelectContent>{stagePlans.map((plan) => <SelectItem key={plan.id} value={plan.id}>{plan.name} · {STAGE_LABELS[plan.stage]} · Rev {plan.revision}</SelectItem>)}</SelectContent></Select></Field>
        <Field label="Ürün"><Select value={stockCardId || 'none'} disabled={goodsReceiptItemId !== 'none'} onValueChange={setStockCardId}><SelectTrigger><SelectValue placeholder="Ürün seçin" /></SelectTrigger><SelectContent>{(workspace?.stockCards ?? []).map((card) => <SelectItem key={card.id} value={card.id}>{card.code} · {card.name}</SelectItem>)}</SelectContent></Select></Field>
        <Field label="Yeniden muayene / aktif bekletme"><Select value={holdId} onValueChange={(value) => { setHoldId(value); if (value === 'none') setReinspectionPlan(); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">İlk muayene</SelectItem>{(workspace?.holds ?? []).filter((hold) => hold.status === 'active').map((hold) => <SelectItem key={hold.id} value={hold.id}>{hold.inspectionNumber} · {hold.stockCode} · {fmt(hold.quantity)}</SelectItem>)}</SelectContent></Select></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Field label="Lot / seri"><Input value={lotNumber} onChange={(event) => setLotNumber(event.target.value)} maxLength={80} placeholder="Lot numarası" /></Field><Field label="Kaynak belge"><Input value={sourceDocument} onChange={(event) => setSourceDocument(event.target.value)} maxLength={120} placeholder="İrsaliye / belge no" /></Field><Field label="Tedarikçi"><Input value={supplierName} onChange={(event) => setSupplierName(event.target.value)} maxLength={120} placeholder="Giriş kontrolü için" /></Field><Field label="İş emri"><Select value={workOrderId} onValueChange={(value) => { setWorkOrderId(value); setCheckpointId('none'); const order = workspace?.workOrders.find((item) => item.id === value); if (!order) return; setStage('final'); if (order.stockCardId) { setStockCardId(order.stockCardId); const options = plans.filter((plan) => plan.stage === 'final' && (plan.stockCardId === order.stockCardId || plan.stockCardId === null)); const specific = options.filter((plan) => plan.stockCardId === order.stockCardId); const applicable = specific.length ? specific : options; if (applicable.length === 1) setSelectedPlan(applicable[0]!.id, order.stockCardId); } }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">İş emri yok</SelectItem>{(workspace?.workOrders ?? []).map((workOrder) => <SelectItem key={workOrder.id} value={workOrder.id}>{workOrder.workOrderNumber} · {workOrder.productName}</SelectItem>)}</SelectContent></Select></Field>
        <Field label="Kontrol tarihi"><Input type="date" value={inspectionDate} onChange={(event) => setInspectionDate(event.target.value)} required /></Field><Field label="Toplam miktar"><Input type="number" min="0.001" step="any" value={quantity} onChange={(event) => setQuantity(event.target.value)} required /></Field><Field label="Kabul miktarı"><Input type="number" min="0" step="any" value={acceptedQuantity} onChange={(event) => setAcceptedQuantity(event.target.value)} required /></Field><Field label="Ret miktarı"><Input type="number" min="0" step="any" value={rejectedQuantity} onChange={(event) => setRejectedQuantity(event.target.value)} required /></Field>
      </div>
       {workOrderId !== 'none' && workOrderCheckpoints.length > 0 && <Field label="İş emri kontrol noktası"><Select value={checkpointId} onValueChange={(value) => { setCheckpointId(value); const checkpoint = workOrderCheckpoints.find((item) => item.id === value); if (!checkpoint) return; setStage(checkpoint.kind === 'final' ? 'final' : 'process'); setSelectedPlan(checkpoint.planId, selectedWorkOrder?.stockCardId ?? undefined, checkpoint.operationId); }}><SelectTrigger><SelectValue placeholder="Kontrol noktası seçin" /></SelectTrigger><SelectContent><SelectItem value="none">Bağımsız muayene</SelectItem>{workOrderCheckpoints.map((checkpoint) => <SelectItem key={checkpoint.id} value={checkpoint.id}>{checkpoint.sequence}. {checkpoint.label}</SelectItem>)}</SelectContent></Select></Field>}
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Kaynak depo"><Select value={sourceWarehouseId} disabled={goodsReceiptItemId !== 'none'} onValueChange={(value) => { setSourceWarehouseId(value); setSourceLocationId('none'); }}><SelectTrigger><SelectValue placeholder="Kaynak depo seçin" /></SelectTrigger><SelectContent><SelectItem value="none">Depo seçin</SelectItem>{(workspace?.warehouses ?? []).filter((warehouse) => warehouse.type !== 'scrap').map((warehouse) => <SelectItem key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}{warehouse.type === 'quarantine' ? ' (Karantina)' : ''}</SelectItem>)}</SelectContent></Select></Field><Field label="Kaynak raf / konum"><Select value={sourceLocationId} disabled={goodsReceiptItemId !== 'none'} onValueChange={setSourceLocationId}><SelectTrigger><SelectValue placeholder="Konum belirtilmedi" /></SelectTrigger><SelectContent><SelectItem value="none">Konum belirtilmedi</SelectItem>{sourceLocations.map((location) => <SelectItem key={location.id} value={location.id}>{location.code} · {location.name}</SelectItem>)}</SelectContent></Select></Field></div>
      {rejected > 0 && <div className="space-y-3 rounded-lg border border-rose-300 bg-rose-50/70 p-4 dark:border-rose-900 dark:bg-rose-950/25"><div className="flex items-start gap-2 text-rose-900 dark:text-rose-200"><ShieldAlert className="mt-0.5 size-4 shrink-0" /><div><p className="text-xs font-bold">Ret miktarı karantinada bloke edilecek</p><p className="mt-1 text-[11px] leading-5">{preReceiptFinalCheck ? `İş emri stoğa alınırken ${fmt(rejected)} miktar seçilen karantina deposuna kaydedilecek.` : `Kaydettiğinizde ${fmt(rejected)} miktar seçilen kaynak depodan karantina deposuna taşınır.`} Karantina stokları olağan stok çıkışı ve sevkiyatta kullanılamaz. Bu kayıt için uygun konumu seçin.</p></div></div><div className="grid gap-3 sm:grid-cols-2"><Field label="Karantina deposu"><Select value={quarantineWarehouseId} onValueChange={(value) => { setQuarantineWarehouseId(value); setQuarantineLocationId('none'); }}><SelectTrigger><SelectValue placeholder="Karantina deposu" /></SelectTrigger><SelectContent><SelectItem value="none">Depo seçin</SelectItem>{quarantineWarehouses.map((warehouse) => <SelectItem key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</SelectItem>)}</SelectContent></Select></Field><Field label="Karantina rafı / konumu"><Select value={quarantineLocationId} onValueChange={setQuarantineLocationId}><SelectTrigger><SelectValue placeholder="Konum seçin" /></SelectTrigger><SelectContent><SelectItem value="none">Konum belirtilmedi</SelectItem>{quarantineLocations.map((location) => <SelectItem key={location.id} value={location.id}>{location.code} · {location.name}</SelectItem>)}</SelectContent></Select></Field></div>{!quarantineWarehouses.length && <p className="text-[11px] font-semibold text-destructive">Karantina tipi depo tanımlı değil; ret miktarı kaydı yapılamaz.</p>}</div>}
      <div className="flex flex-wrap items-end justify-between gap-2 border-t border-border pt-4"><div><p className="text-sm font-semibold">Örneklem sonuçları</p><p className="text-[11px] text-muted-foreground">Plan örneklemi: {selectedPlan?.sampleSize ?? '—'} · Numune sayısı</p></div><Field label="Gerçekleşen örneklem"><Input className="w-36" type="number" min={1} value={sampleSize} onChange={(event) => setSampleSize(event.target.value)} /></Field></div>
      {selectedPlanCriteria.length ? <div className="space-y-2">{selectedPlanCriteria.map((criterion) => { const result = results.find((item) => item.criterionId === criterion.id) ?? { criterionId: criterion.id, outcome: 'unrecorded' as const, measuredValue: '', notes: '' }; return <div key={criterion.id} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[1.1fr_150px_1fr] sm:items-center"><div><p className="text-xs font-semibold">{criterion.name}{criterion.required && <span className="ml-1 text-destructive">*</span>}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{METHOD_LABELS[criterion.method]}{criterion.unit ? ` · ${criterion.unit}` : ''}{criterion.targetValue ? ` · hedef ${criterion.targetValue}` : ''}{criterion.lowerLimit !== null || criterion.upperLimit !== null ? ` · ${criterion.lowerLimit ?? '—'}–${criterion.upperLimit ?? '—'}` : ''}</p></div><Select value={result.outcome === 'unrecorded' ? '' : result.outcome} onValueChange={(value) => setResult(criterion.id, { outcome: value as InspectionResult['outcome'] })}><SelectTrigger aria-label={`${criterion.name} kontrol sonucu`}><SelectValue placeholder="Sonuç seçin" /></SelectTrigger><SelectContent><SelectItem value="pass">Uygun</SelectItem><SelectItem value="fail">Uygunsuz</SelectItem><SelectItem value="not_applicable">Uygulanamaz</SelectItem></SelectContent></Select><Input type={criterion.method === 'measurement' ? 'number' : 'text'} step={criterion.method === 'measurement' ? 'any' : undefined} placeholder={criterion.method === 'measurement' ? `Ölçüm${criterion.unit ? ` (${criterion.unit})` : ''}` : 'Kontrol kanıtı / not'} value={result.measuredValue} onChange={(event) => setResult(criterion.id, { measuredValue: event.target.value })} /></div>; })}</div> : <p className="rounded border border-dashed border-border p-4 text-center text-xs text-muted-foreground">{selectedCheckpointOperation ? `${selectedCheckpointOperation.sequence + 1}. ${selectedCheckpointOperation.name} aşaması için bu planda eşleşen kontrol maddesi yok.` : 'Kriterleri yüklemek için önce kontrol planı seçin.'}</p>}
      <Field label="Muayene notu"><Textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={2000} rows={2} placeholder="Ek açıklama, sapma veya izlenebilirlik notu" /></Field>
      {(error || serverError) && <p role="alert" className="rounded border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">{error || serverError}</p>}
      <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button><Button type="submit" disabled={pending || (rejected > 0 && !deferredProcessCheckpoint && !quarantineWarehouses.length)}>{pending ? 'Kaydediliyor…' : 'Kontrolü kaydet'}</Button></DialogFooter>
    </form> : <div className="space-y-4"><Empty title="Etkin kontrol planı yok" detail="Muayene kaydetmek için önce kontrol planı oluşturup etkinleştirin." /><Button variant="outline" onClick={() => onOpenChange(false)}>Kapat</Button></div>}
  </DialogContent></Dialog>;
  function setReinspectionPlan() {
    setStockCardId('');
    setQuantity('1');
    setAcceptedQuantity('1');
    setRejectedQuantity('0');
    setSourceWarehouseId('none');
    setSourceLocationId('none');
    setQuarantineWarehouseId('none');
    setQuarantineLocationId('none');
  }
}

function NonconformityDialog({ item, onOpenChange, employees, pending, serverError, onSubmit }: { item: QualityNonconformity | null; onOpenChange: (open: boolean) => void; employees: QualityWorkspace['employees']; pending: boolean; serverError: string; onSubmit: (id: string, data: QualityNonconformityUpdate) => void }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState<'minor' | 'major' | 'critical'>('major');
  const [status, setStatus] = useState<'open' | 'in_progress' | 'effectiveness' | 'closed'>('open');
  const [rootCause, setRootCause] = useState('');
  const [immediateCorrection, setImmediateCorrection] = useState('');
  const [correctiveAction, setCorrectiveAction] = useState('');
  const [preventiveAction, setPreventiveAction] = useState('');
  const [responsibleEmployeeId, setResponsibleEmployeeId] = useState('none');
  const [dueDate, setDueDate] = useState('');
  const [closureNotes, setClosureNotes] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!item) return;
    setTitle(item.title); setDescription(item.description); setSeverity(item.severity); setStatus(item.status);
    setRootCause(item.rootCause ?? ''); setImmediateCorrection(item.immediateCorrection ?? ''); setCorrectiveAction(item.correctiveAction ?? '');
    setPreventiveAction(item.preventiveAction ?? ''); setResponsibleEmployeeId(item.responsibleEmployeeId ?? 'none'); setDueDate(item.dueDate ?? ''); setClosureNotes(item.closureNotes ?? ''); setError('');
  }, [item]);
  const needsClosure = status === 'closed';
  const missingClosure = [rootCause, immediateCorrection, correctiveAction, closureNotes].some((value) => !value.trim());
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (needsClosure && missingClosure) { setError('Kapatmak için kök neden, anlık düzeltme, düzeltici faaliyet ve kapanış notu doldurulmalıdır.'); return; }
    if (!item) return;
    onSubmit(item.id, { title: title.trim(), description: description.trim(), severity, status, rootCause: rootCause.trim() || null, immediateCorrection: immediateCorrection.trim() || null, correctiveAction: correctiveAction.trim() || null, preventiveAction: preventiveAction.trim() || null, responsibleEmployeeId: responsibleEmployeeId === 'none' ? null : responsibleEmployeeId, dueDate: dueDate || null, closureNotes: closureNotes.trim() || null });
  };
  return <Dialog open={!!item} onOpenChange={onOpenChange}><DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl"><DialogHeader><DialogTitle>DÖF kaydını düzenle</DialogTitle><DialogDescription>{item ? `${item.code} · Muayene ${item.inspectionNumber}` : ''}</DialogDescription></DialogHeader>{item && <form onSubmit={submit} className="space-y-4"><div className="grid gap-3 sm:grid-cols-2"><Field label="Uygunsuzluk başlığı"><Input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} required /></Field><Field label="Önem derecesi"><Select value={severity} onValueChange={(value) => setSeverity(value as typeof severity)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="minor">Minör</SelectItem><SelectItem value="major">Majör</SelectItem><SelectItem value="critical">Kritik</SelectItem></SelectContent></Select></Field><Field label="Durum"><Select value={status} onValueChange={(value) => setStatus(value as typeof status)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="open">Açık</SelectItem><SelectItem value="in_progress">İşlemde</SelectItem><SelectItem value="effectiveness">Etkinlik kontrolü</SelectItem><SelectItem value="closed">Kapalı</SelectItem></SelectContent></Select></Field><Field label="Sorumlu çalışan"><Select value={responsibleEmployeeId} onValueChange={setResponsibleEmployeeId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Atanmadı</SelectItem>{employees.map((employee) => <SelectItem key={employee.id} value={employee.id}>{employee.name}</SelectItem>)}</SelectContent></Select></Field><Field label="Termin tarihi"><Input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></Field><Field label="Uygunsuzluk açıklaması" className="sm:col-span-2"><Textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} rows={2} required /></Field></div>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Kök neden"><Textarea value={rootCause} onChange={(event) => setRootCause(event.target.value)} rows={2} maxLength={2000} /></Field><Field label="Anlık düzeltme"><Textarea value={immediateCorrection} onChange={(event) => setImmediateCorrection(event.target.value)} rows={2} maxLength={2000} /></Field><Field label="Düzeltici faaliyet"><Textarea value={correctiveAction} onChange={(event) => setCorrectiveAction(event.target.value)} rows={2} maxLength={2000} /></Field><Field label="Önleyici faaliyet"><Textarea value={preventiveAction} onChange={(event) => setPreventiveAction(event.target.value)} rows={2} maxLength={2000} /></Field><Field label="Kapanış notu" className="sm:col-span-2"><Textarea value={closureNotes} onChange={(event) => setClosureNotes(event.target.value)} rows={2} maxLength={2000} /></Field></div>
      {needsClosure && <div className={`rounded-md border p-3 text-xs ${missingClosure ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200' : 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'}`}><b>Kapanış kontrolü:</b> Kök neden, anlık düzeltme, düzeltici faaliyet ve kapanış notu zorunludur.{missingClosure ? ' Eksik alanları tamamlamadan kayıt kapanmaz.' : ' Gerekli alanlar tamamlandı.'}</div>}
      {(error || serverError) && <p role="alert" className="text-xs text-destructive">{error || serverError}</p>}<DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button><Button type="submit" disabled={pending}>{pending ? 'Kaydediliyor…' : 'DÖF’ü kaydet'}</Button></DialogFooter></form>}</DialogContent></Dialog>;
}

function ScrapDialog({ holdId, warehouses, locations, pending, serverError, onOpenChange, onSubmit }: { holdId: string | null; warehouses: QualityWorkspace['warehouses']; locations: QualityWorkspace['locations']; pending: boolean; serverError: string; onOpenChange: (open: boolean) => void; onSubmit: (id: string, data: { scrapWarehouseId: string; scrapLocationId: string | null; reason: string }) => void }) {
  const [warehouseId, setWarehouseId] = useState('');
  const [locationId, setLocationId] = useState('none');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { if (holdId) { setWarehouseId(warehouses[0]?.id ?? ''); setLocationId('none'); setReason(''); setError(''); } }, [holdId, warehouses]);
  const availableLocations = locations.filter((location) => location.warehouseId === warehouseId);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!warehouseId || !reason.trim()) { setError('Hurda deposu ve gerekçe zorunludur.'); return; }
    if (!holdId) return;
    onSubmit(holdId, { scrapWarehouseId: warehouseId, scrapLocationId: locationId === 'none' ? null : locationId, reason: reason.trim() });
  };
  return <Dialog open={!!holdId} onOpenChange={onOpenChange}><DialogContent className="sm:max-w-lg"><DialogHeader><DialogTitle>Karantina miktarını hurdaya ayır</DialogTitle><DialogDescription>Bu işlem bloke miktarı hurda deposuna aktarır ve geri alınamaz. Yalnızca yönetici yetkisiyle tamamlanabilir.</DialogDescription></DialogHeader><form onSubmit={submit} className="space-y-4"><Field label="Hurda deposu"><Select value={warehouseId || 'none'} onValueChange={(value) => { setWarehouseId(value); setLocationId('none'); }}><SelectTrigger><SelectValue placeholder="Hurda deposu seçin" /></SelectTrigger><SelectContent><SelectItem value="none">Depo seçin</SelectItem>{warehouses.map((warehouse) => <SelectItem key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</SelectItem>)}</SelectContent></Select></Field><Field label="Hurda rafı / konumu"><Select value={locationId} onValueChange={setLocationId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Konum belirtilmedi</SelectItem>{availableLocations.map((location) => <SelectItem key={location.id} value={location.id}>{location.code} · {location.name}</SelectItem>)}</SelectContent></Select></Field><Field label="Hurdaya ayırma gerekçesi"><Textarea value={reason} onChange={(event) => setReason(event.target.value)} required maxLength={500} rows={3} placeholder="Neden yeniden kullanılamaz?" /></Field><p className="rounded border border-amber-300 bg-amber-50 p-2.5 text-[11px] leading-5 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">Yetki hatası (403) alırsanız kayıt değişmez. İşlemin yönetici tarafından tamamlanması gerekir.</p>{(error || serverError) && <p role="alert" className="rounded border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">{error || serverError}</p>}<DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button><Button type="submit" variant="destructive" disabled={pending || warehouses.length === 0}>{pending ? 'İşleniyor…' : 'Hurdaya aktar'}</Button></DialogFooter></form></DialogContent></Dialog>;
}
