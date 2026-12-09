import { useMemo, useState } from 'react';
import { ArrowUpRight, Box, CalendarDays, Check, CircleAlert, Clock3, Factory, Layers3, PackageCheck, Search, Workflow } from 'lucide-react';
import { Link } from 'wouter';
import {
  getGetWorkCentersQueryKey,
  getGetQualityWorkspaceQueryKey,
  getGetWorkOrderExecutionQueryKey,
  getGetWorkOrdersQueryKey,
  useGetQualityWorkspace,
  useGetWorkOrderExecution,
  useGetWorkOrders,
  useGetWorkCenters,
  type QualityWorkspace,
  type WorkOrder,
  type WorkOrderOperation,
  type WorkOrderStatus,
  type WorkCenter,
} from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { canEmployeeAccessMenu } from '@/lib/employee-menu-permissions';
import { useSignedInOrganizationContext } from '@/lib/use-signed-in-organization-context';

const workStatusLabels: Record<WorkOrderStatus, string> = {
  planned: 'Planlandı',
  in_progress: 'Üretimde',
  paused: 'Duraklatıldı',
  completed: 'Tamamlandı',
  cancelled: 'İptal edildi',
};

const operationStatusLabels: Record<WorkOrderOperation['status'], string> = {
  pending: 'Bekliyor',
  in_progress: 'Devam ediyor',
  completed: 'Tamamlandı',
  skipped: 'Atlandı',
};

function formatDate(value?: string | null, withTime = false) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('tr-TR', withTime
    ? { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}

function formatQuantity(value: number) {
  return value.toLocaleString('tr-TR');
}

function StatusBadge({ status, workOrderId }: { status: WorkOrderStatus; workOrderId: string }) {
  const styles: Record<WorkOrderStatus, string> = {
    planned: 'border-slate-200 bg-slate-100 text-slate-700',
    in_progress: 'border-sky-200 bg-sky-50 text-sky-800',
    paused: 'border-amber-200 bg-amber-50 text-amber-800',
    completed: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    cancelled: 'border-rose-200 bg-rose-50 text-rose-800',
  };
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${styles[status]}`} data-testid={`status-work-order-${workOrderId}`}>{workStatusLabels[status]}</span>;
}

function OperationBadge({ status, operationId }: { status: WorkOrderOperation['status']; operationId: string }) {
  const styles: Record<WorkOrderOperation['status'], string> = {
    pending: 'bg-slate-100 text-slate-600',
    in_progress: 'bg-sky-100 text-sky-800',
    completed: 'bg-emerald-100 text-emerald-800',
    skipped: 'bg-amber-100 text-amber-800',
  };
  return <span className={`inline-flex items-center rounded-full px-2 py-1 text-[10px] font-semibold ${styles[status]}`} data-testid={`status-operation-${operationId}`}>{operationStatusLabels[status]}</span>;
}

function WorkOrderCard({ work, selected, onSelect }: { work: WorkOrder; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full border-b border-border px-3.5 py-3 text-left transition-colors hover:bg-sky-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${selected ? 'bg-sky-50 shadow-[inset_3px_0_0_#187ca4]' : 'bg-card'}`}
      data-testid={`button-select-work-order-${work.id}`}
      aria-pressed={selected}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-[11px] font-bold tracking-wide text-primary" data-testid={`text-work-order-number-${work.id}`}>{work.workOrderNumber}</p>
          <p className="mt-1 truncate text-xs font-semibold text-[#18324c]">{work.productName}</p>
        </div>
        <StatusBadge status={work.status} workOrderId={work.id} />
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span className="truncate">{work.stockCode || 'Stok kodu yok'}{work.orderNumber ? ` · ${work.orderNumber}` : ''}</span>
        <span className="shrink-0 font-mono">{formatQuantity(work.quantity)} adet</span>
      </div>
      <div className="mt-2.5 flex items-center gap-2">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-[#2486a9] transition-[width]" style={{ width: `${Math.max(0, Math.min(100, work.progress))}%` }} /></div>
        <span className="w-8 text-right font-mono text-[9px] text-muted-foreground">{work.progress}%</span>
      </div>
    </button>
  );
}

function OperationRow({ operation, last, onShowDetails }: { operation: WorkOrderOperation; last: boolean; onShowDetails: () => void }) {
  const isComplete = operation.status === 'completed' || operation.status === 'skipped';
  return (
    <div className="relative grid grid-cols-[34px_1fr] gap-3" data-testid={`row-operation-${operation.id}`}>
      <div className="relative flex justify-center">
        {!last ? <span className="absolute bottom-[-18px] top-7 w-px bg-border" /> : null}
        <span className={`z-[1] grid size-7 place-items-center rounded-full border text-[10px] font-bold ${operation.status === 'in_progress' ? 'border-sky-300 bg-sky-100 text-sky-800' : isComplete ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-card text-slate-500'}`}>
          {operation.status === 'completed' ? <Check className="size-3.5" /> : String(operation.sequence + 1).padStart(2, '0')}
        </span>
      </div>
      <div className="min-w-0 rounded-lg border border-border bg-card p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#18324c]">{operation.name}</p>
            <p className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground"><Factory className="size-3" />{operation.station || 'İstasyon belirtilmemiş'}</p>
          </div>
          <OperationBadge status={operation.status} operationId={operation.id} />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border/70 pt-2.5 sm:grid-cols-4">
          <button type="button" onClick={onShowDetails} className="-m-1 rounded-md p-1 text-left transition hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-label={`${operation.name}: atanmış iş merkezi ve kontrol ayrıntılarını aç`} data-testid={`button-operation-planned-details-${operation.id}`}><p className="text-[9px] uppercase tracking-wider text-primary">Planlanan · Ayrıntı</p><p className="mt-0.5 text-[10px] font-semibold text-[#18324c]">{formatQuantity(operation.plannedMinutes)} dk</p></button>
          <div><p className="text-[9px] uppercase tracking-wider text-muted-foreground">Başlangıç</p><p className="mt-0.5 text-[10px] font-medium">{formatDate(operation.startedAt, true)}</p></div>
          <div><p className="text-[9px] uppercase tracking-wider text-muted-foreground">Bitiş</p><p className="mt-0.5 text-[10px] font-medium">{formatDate(operation.finishedAt, true)}</p></div>
          <div><p className="text-[9px] uppercase tracking-wider text-muted-foreground">Sıra</p><p className="mt-0.5 font-mono text-[10px] font-semibold">{String(operation.sequence + 1).padStart(2, '0')}</p></div>
        </div>
        {operation.notes ? <p className="mt-2 border-t border-border/70 pt-2 text-[10px] leading-4 text-muted-foreground">{operation.notes}</p> : null}
      </div>
    </div>
  );
}

const inspectionStatusLabels: Record<string, string> = {
  passed: 'Uygun',
  failed: 'Uygunsuz',
  pass: 'Uygun',
  fail: 'Uygunsuz',
  not_applicable: 'Uygulanamaz',
};

function normalizeSearchText(value: string) {
  return value.trim().toLocaleLowerCase('tr-TR');
}

function OperationDetailsDialog({
  open,
  onOpenChange,
  workOrder,
  operation,
  workCenters,
  workCentersLoading,
  workCentersError,
  onRetryWorkCenters,
  workspace,
  workspaceLoading,
  workspaceError,
  onRetryWorkspace,
  canViewQuality,
  canEditQuality,
  lastOperation,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workOrder: WorkOrder;
  operation: WorkOrderOperation;
  workCenters: WorkCenter[];
  workCentersLoading: boolean;
  workCentersError: boolean;
  onRetryWorkCenters: () => void;
  workspace?: QualityWorkspace;
  workspaceLoading: boolean;
  workspaceError: boolean;
  onRetryWorkspace: () => void;
  canViewQuality: boolean;
  canEditQuality: boolean;
  lastOperation: boolean;
}) {
  const workCenter = workCenters.find((item) => item.id === operation.workCenterId);
  const qualityStage = workOrder.status === 'completed' && lastOperation ? 'final' : 'process';
  const phaseLabel = qualityStage === 'final'
    ? 'Final kontrol'
    : operation.sequence === 0 && operation.status === 'pending'
      ? 'İlk numune / proses kontrolü'
      : 'Ara proses kontrolü';
  const applicablePlans = (workspace?.controlPlans ?? []).filter((plan) =>
    plan.isActive &&
    plan.stage === qualityStage &&
    (!plan.stockCardId || plan.stockCardId === workOrder.stockCardId),
  );
  const operationTerms = normalizeSearchText(`${operation.name} ${operation.station ?? ''} ${operation.sequence + 1}`);
  const relevantPlans = applicablePlans.map((plan) => ({
    plan,
    criteria: plan.criteria.filter((criterion) => {
      const processName = criterion.processName?.trim();
      const processNumber = criterion.processNumber?.trim();
      if (!processName && !processNumber) return true;
      const matchesName = !processName ||
        operationTerms.includes(normalizeSearchText(processName)) ||
        normalizeSearchText(processName).includes(normalizeSearchText(operation.name));
      const sequence = String(operation.sequence + 1);
      const matchesNumber = !processNumber ||
        processNumber === sequence ||
        processNumber === sequence.padStart(2, '0');
      return matchesName && matchesNumber;
    }),
  })).filter(({ criteria }) => criteria.length > 0);
  const relatedInspections = (workspace?.inspections ?? [])
    .filter((inspection) => inspection.workOrderId === workOrder.id && inspection.stage === qualityStage)
    .sort((left, right) => right.inspectionDate.localeCompare(left.inspectionDate));
  const firstSample = operation.sequence === 0 && operation.status === 'pending';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl" data-testid={`dialog-operation-details-${operation.id}`}>
        <DialogHeader>
          <DialogTitle>{operation.name} · İş merkezi ve kontroller</DialogTitle>
          <DialogDescription>{workOrder.workOrderNumber} · Adım {operation.sequence + 1} · {phaseLabel}</DialogDescription>
        </DialogHeader>

        <section className="space-y-2 rounded-lg border border-border p-3.5" data-testid="operation-detail-work-centers">
          <div className="flex items-center justify-between gap-2">
            <div><h3 className="text-xs font-bold text-[#18324c]">Atanmış iş merkezi</h3><p className="mt-0.5 text-[10px] text-muted-foreground">İş emri operasyonundaki atama</p></div>
            <Factory className="size-4 text-primary" />
          </div>
          {workCentersLoading ? <Skeleton className="h-12 w-full" />
            : workCentersError ? <div className="flex items-center justify-between gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11px] text-rose-900" role="alert"><span>İş merkezi listesi yüklenemedi.</span><Button variant="outline" className="h-7 text-[10px]" onClick={onRetryWorkCenters}>Yeniden dene</Button></div>
            : workCenter ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-sky-100 bg-sky-50/60 px-3 py-2.5">
              <div><p className="text-xs font-semibold text-[#18324c]">{workCenter.code} · {workCenter.name}</p><p className="mt-0.5 text-[10px] text-muted-foreground">Kapasite: {formatQuantity(workCenter.capacity)} {workCenter.capacityUnit}</p></div>
              <OperationBadge status={operation.status} operationId={`details-${operation.id}`} />
            </div>
            : <div className="rounded-md border border-dashed border-border px-3 py-4 text-center"><p className="text-xs font-semibold text-[#18324c]">{operation.workCenterId ? 'Atanmış iş merkezi bulunamadı' : 'Bu adıma iş merkezi atanmamış'}</p><p className="mt-1 text-[10px] text-muted-foreground">Atama iş emri operasyon bağlantılarından yapılmalıdır.</p><Link href={`/work-orders/${workOrder.id}`} className="mt-2 inline-flex text-[10px] font-semibold text-primary underline underline-offset-2">İş emrini aç</Link></div>}
        </section>

        <section className="space-y-3 rounded-lg border border-border p-3.5" data-testid="operation-detail-quality-controls">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h3 className="text-xs font-bold text-[#18324c]">Gerekli kalite kontrolleri</h3><p className="mt-0.5 text-[10px] text-muted-foreground">{phaseLabel} · {qualityStage === 'final' ? 'Final planı' : 'Proses planı'}</p></div>
            {canViewQuality ? <Link href={canEditQuality ? `/quality?workOrderId=${encodeURIComponent(workOrder.id)}&stage=${qualityStage}` : '/quality'} className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-[10px] font-semibold text-primary-foreground transition hover:opacity-90" data-testid="link-open-quality-control">{canEditQuality ? 'Kontrolü kalite modülünde kaydet' : 'Kalite kayıtlarını aç'}</Link> : null}
          </div>

          {!canViewQuality
            ? <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] leading-5 text-amber-900" role="status">Kalite planları ve ölçüm kayıtları için Kalite menü görüntüleme yetkisi gerekir. Kontroller kalite modülünde kaydedilir.</p>
            : workspaceLoading ? <div className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
              : workspaceError ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11px] text-rose-900" role="alert"><span>Kalite planları yüklenemedi.</span><Button variant="outline" className="h-7 text-[10px]" onClick={onRetryWorkspace}>Yeniden dene</Button></div>
                : relevantPlans.length ? <div className="space-y-2">
                  {relevantPlans.map(({ plan, criteria }) => {
                    const latest = relatedInspections.find((inspection) => inspection.planId === plan.id);
                    return <div key={plan.id} className="overflow-hidden rounded-md border border-border">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-3 py-2"><div><p className="text-[11px] font-semibold text-[#18324c]">{plan.name}</p><p className="text-[9px] text-muted-foreground">Rev {plan.revision} · {criteria.length} kriter · Numune {plan.sampleSize}</p></div>{latest ? <span className={`rounded-full px-2 py-1 text-[9px] font-bold ${latest.status === 'passed' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>{inspectionStatusLabels[latest.status] ?? latest.status} · {formatDate(latest.inspectionDate)}</span> : <span className="rounded-full bg-amber-100 px-2 py-1 text-[9px] font-semibold text-amber-900">Kontrol bekliyor</span>}</div>
                      <ul className="divide-y divide-border/70">
                        {criteria.map((criterion) => {
                          const result = latest?.results.find((item) => item.criterionId === criterion.id);
                          const resultLabel = result ? inspectionStatusLabels[result.outcome] ?? result.outcome : 'Henüz kaydedilmedi';
                          return <li key={criterion.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[10px]" data-testid={`quality-criterion-${criterion.id}`}>
                            <span className="min-w-0 font-medium text-[#18324c]">{criterion.processNumber ? `${criterion.processNumber} · ` : ''}{criterion.name}{criterion.required ? <span className="ml-1 text-rose-700">*</span> : null}</span>
                            <span className="shrink-0 text-muted-foreground">{result?.measuredValue ? `Ölçüm ${result.measuredValue}${criterion.unit ? ` ${criterion.unit}` : ''} · ` : ''}{resultLabel}</span>
                          </li>;
                        })}
                      </ul>
                    </div>;
                  })}
                  <p className="text-[9px] leading-4 text-muted-foreground">Kontrol kayıtları iş emri ve aşama düzeyinde tutulur. Kontrol planında operasyon adı/sırası belirtilmiş kriterler bu adımla eşleştirilir.</p>
                </div>
                : <div className="rounded-md border border-dashed border-border px-3 py-4 text-center"><p className="text-xs font-semibold text-[#18324c]">Bu aşama için eşleşen etkin kontrol planı yok</p><p className="mt-1 text-[10px] text-muted-foreground">Plan, ürün ve proses adı/sırası eşleşmesi kontrol edilir. Kalite modülünden uygun planı etkinleştirin.</p></div>}

          {canViewQuality && relatedInspections.length > 0 && <div className="rounded-md bg-muted/30 px-3 py-2 text-[10px] text-muted-foreground" data-testid="text-related-inspection-summary">
            Son {firstSample ? 'proses' : qualityStage === 'final' ? 'final' : 'proses'} kontrolü: {relatedInspections[0]!.inspectionNumber} · {relatedInspections[0]!.inspectedBy} · {formatDate(relatedInspections[0]!.inspectionDate)}
          </div>}
        </section>
      </DialogContent>
    </Dialog>
  );
}

export default function OperationsPage() {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [detailOperationId, setDetailOperationId] = useState('');
  const params = useMemo(() => ({ search: search.trim() || undefined }), [search]);
  const workOrders = useGetWorkOrders(params, {
    query: { queryKey: getGetWorkOrdersQueryKey(params) },
  });
  const organization = useSignedInOrganizationContext();
  const selectedWorkOrder = workOrders.data?.find((work) => work.id === selectedId);
  const execution = useGetWorkOrderExecution(selectedId, {
    query: {
      queryKey: getGetWorkOrderExecutionQueryKey(selectedId),
      enabled: Boolean(selectedId),
    },
  });

  const operationList = useMemo(
    () => [...(execution.data?.operations ?? [])].sort((a, b) => a.sequence - b.sequence),
    [execution.data?.operations],
  );
  const cartons = execution.data?.cartons ?? [];
  const detailsOperation = operationList.find((operation) => operation.id === detailOperationId);
  const detailsOpen = Boolean(selectedWorkOrder && detailsOperation);
  const employee = organization.data?.employee;
  const canViewQuality = Boolean(organization.data?.isOwner || (
    employee && canEmployeeAccessMenu(employee.role, employee.menuPermissions, 'quality', 'view')
  ));
  const canEditQuality = Boolean(organization.data?.isOwner || (
    employee && canEmployeeAccessMenu(employee.role, employee.menuPermissions, 'quality', 'edit')
  ));
  const workCenters = useGetWorkCenters({
    query: { queryKey: getGetWorkCentersQueryKey(), enabled: detailsOpen, staleTime: 60_000 },
  });
  const qualityWorkspace = useGetQualityWorkspace({
    query: {
      queryKey: getGetQualityWorkspaceQueryKey(),
      enabled: detailsOpen && canViewQuality,
      staleTime: 30_000,
      refetchOnWindowFocus: true,
    },
  });

  return (
    <div className="animate-rise space-y-3" data-testid="page-operations">
      <header className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
        <div>
          <p className="eyebrow">Üretim kaydı · Parti izlenebilirliği</p>
          <h1 className="mt-1 font-serif text-xl font-semibold tracking-tight text-[#18324c]">Operasyon izleme</h1>
          <p className="mt-1 max-w-2xl text-[11px] leading-5 text-muted-foreground">İş emrinden sıralı operasyonlara ve paketlenen kolilere kadar üretim geçmişini inceleyin.</p>
        </div>
        <div className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-[10px] text-muted-foreground shadow-sm">
          <Workflow className="size-4 text-primary" />
          <span>Salt okunur üretim kaydı</span>
        </div>
      </header>

      <div className="grid items-start gap-3 xl:grid-cols-[330px_minmax(0,1fr)]">
        <section className="legacy-panel overflow-hidden" aria-label="İş emri seçimi">
          <div className="border-b border-border p-3.5">
            <div className="flex items-center justify-between">
              <div><h2 className="text-xs font-bold text-[#18324c]">İş emirleri</h2><p className="mt-0.5 text-[10px] text-muted-foreground">İzlenecek parti kaydını seçin</p></div>
              <span className="rounded-md bg-muted px-2 py-1 font-mono text-[10px] text-muted-foreground" data-testid="text-work-order-count">{workOrders.data?.length ?? '—'}</span>
            </div>
            <label className="relative mt-3 block">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
              <Input
                className="legacy-input h-9 pl-8 text-xs"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="İş emri, stok, ürün veya sipariş ara"
                aria-label="İş emri, stok kodu, ürün adı veya sipariş ara"
                data-testid="input-search-operations-work-orders"
              />
            </label>
          </div>
          {workOrders.isLoading ? <div className="space-y-2 p-3" data-testid="loading-work-orders">{[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-[90px] w-full" />)}</div>
            : workOrders.isError ? <div className="m-3 rounded-lg border border-rose-200 bg-rose-50/70 p-4 text-center" data-testid="error-work-orders"><CircleAlert className="mx-auto size-5 text-rose-700" /><p className="mt-2 text-xs font-semibold text-rose-900">İş emirleri alınamadı</p><p className="mt-1 text-[10px] text-rose-800">Bağlantıyı kontrol edip yeniden deneyin.</p><Button variant="outline" className="mt-3 h-8 text-[10px]" onClick={() => void workOrders.refetch()} data-testid="button-retry-work-orders">Tekrar dene</Button></div>
              : workOrders.data?.length ? <div className="max-h-[calc(100dvh-260px)] overflow-y-auto" data-testid="list-work-orders">{workOrders.data.map((work) => <WorkOrderCard key={work.id} work={work} selected={work.id === selectedId} onSelect={() => setSelectedId(work.id)} />)}</div>
                : <div className="grid min-h-48 place-items-center px-5 py-8 text-center" data-testid="empty-work-orders"><div><div className="mx-auto grid size-10 place-items-center rounded-full bg-slate-100 text-slate-500"><Search className="size-4" /></div><p className="mt-3 text-xs font-semibold text-[#18324c]">{search.trim() ? 'Eşleşen iş emri yok' : 'İş emri bulunamadı'}</p><p className="mt-1 text-[10px] leading-4 text-muted-foreground">{search.trim() ? 'Arama terimini değiştirerek tekrar deneyin.' : 'Üretim kayıtları burada görünecek.'}</p></div></div>}
        </section>

        <div className="min-w-0 space-y-3">
          {!selectedWorkOrder ? <section className="legacy-panel grid min-h-[310px] place-items-center p-6 text-center" data-testid="empty-selected-work-order">
            <div className="max-w-sm">
              <div className="mx-auto grid size-12 place-items-center rounded-xl border border-sky-100 bg-sky-50 text-primary"><Layers3 className="size-5" /></div>
              <p className="mt-4 text-sm font-semibold text-[#18324c]">Bir üretim kaydı seçin</p>
              <p className="mt-1.5 text-xs leading-5 text-muted-foreground">Seçtiğiniz iş emrinin ürün, operasyon ve koli geçmişi burada sıralı biçimde görüntülenir.</p>
            </div>
          </section> : <>
            <section className="legacy-panel overflow-hidden" data-testid={`panel-work-order-summary-${selectedWorkOrder.id}`}>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-[11px] font-bold tracking-wide text-primary" data-testid={`text-selected-work-order-number-${selectedWorkOrder.id}`}>{selectedWorkOrder.workOrderNumber}</span><StatusBadge status={selectedWorkOrder.status} workOrderId={`selected-${selectedWorkOrder.id}`} /></div>
                  <h2 className="mt-1.5 text-base font-bold tracking-tight text-[#18324c]" data-testid={`text-selected-product-${selectedWorkOrder.id}`}>{selectedWorkOrder.productName}</h2>
                  <p className="mt-1 text-[10px] text-muted-foreground">{selectedWorkOrder.stockCode ? `Stok kodu ${selectedWorkOrder.stockCode}` : 'Stok kodu belirtilmemiş'}{selectedWorkOrder.orderNumber ? ` · Sipariş ${selectedWorkOrder.orderNumber}` : ''}</p>
                </div>
                <Link href={`/work-orders/${selectedWorkOrder.id}`} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-[10px] font-semibold text-[#18324c] transition hover:border-primary/40 hover:bg-sky-50" data-testid={`link-work-order-detail-${selectedWorkOrder.id}`}>
                  İş emrini aç <ArrowUpRight className="size-3.5" />
                </Link>
              </div>
              <div className="grid gap-3 px-4 py-3.5 sm:grid-cols-2 lg:grid-cols-4">
                <div className="flex items-start gap-2.5"><div className="grid size-8 shrink-0 place-items-center rounded-md bg-slate-100 text-slate-600"><PackageCheck className="size-4" /></div><div><p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">Üretim miktarı</p><p className="mt-1 text-sm font-bold text-[#18324c]" data-testid={`text-work-order-quantity-${selectedWorkOrder.id}`}>{formatQuantity(selectedWorkOrder.quantity)} <span className="text-[10px] font-medium text-muted-foreground">adet</span></p></div></div>
                <div className="flex items-start gap-2.5"><div className="grid size-8 shrink-0 place-items-center rounded-md bg-sky-50 text-sky-700"><Layers3 className="size-4" /></div><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">İlerleme</p><p className="font-mono text-[10px] font-bold text-[#18324c]" data-testid={`text-work-order-progress-${selectedWorkOrder.id}`}>{selectedWorkOrder.progress}%</p></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-[#2486a9]" style={{ width: `${Math.max(0, Math.min(100, selectedWorkOrder.progress))}%` }} /></div></div></div>
                <div className="flex items-start gap-2.5"><div className="grid size-8 shrink-0 place-items-center rounded-md bg-amber-50 text-amber-700"><Factory className="size-4" /></div><div><p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">Üretim istasyonu</p><p className="mt-1 text-xs font-semibold text-[#18324c]">{selectedWorkOrder.station || 'Belirtilmemiş'}</p></div></div>
                <div className="flex items-start gap-2.5"><div className="grid size-8 shrink-0 place-items-center rounded-md bg-slate-100 text-slate-600"><CalendarDays className="size-4" /></div><div><p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">Planlanan / termin</p><p className="mt-1 text-[10px] font-semibold text-[#18324c]">{formatDate(selectedWorkOrder.plannedStart)} <span className="font-normal text-muted-foreground">/</span> {formatDate(selectedWorkOrder.dueDate)}</p></div></div>
              </div>
            </section>

            {execution.isLoading ? <section className="legacy-panel space-y-3 p-4" data-testid="loading-execution"><Skeleton className="h-5 w-40" /><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></section>
              : execution.isError ? <section className="legacy-panel flex flex-col items-center p-8 text-center" data-testid="error-execution"><CircleAlert className="size-6 text-rose-700" /><p className="mt-2 text-xs font-semibold text-rose-900">Üretim geçmişi alınamadı</p><p className="mt-1 text-[10px] text-muted-foreground">Operasyon ve koli bilgileri yüklenirken bir sorun oluştu.</p><Button variant="outline" className="mt-3 h-8 text-[10px]" onClick={() => void execution.refetch()} data-testid="button-retry-execution">Tekrar dene</Button></section>
                : execution.data ? <>
                  <section className="legacy-panel overflow-hidden" data-testid="panel-operations">
                    <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
                      <div className="flex items-center gap-2.5"><div className="grid size-8 place-items-center rounded-md bg-sky-50 text-sky-700"><Workflow className="size-4" /></div><div><h3 className="text-xs font-bold text-[#18324c]">Operasyon akışı</h3><p className="mt-0.5 text-[10px] text-muted-foreground">İş emrindeki sıralı üretim adımları</p></div></div>
                      <span className="font-mono text-[10px] text-muted-foreground" data-testid="text-operation-count">{operationList.length} adım</span>
                    </div>
                    {operationList.length ? <div className="space-y-4 p-4">{operationList.map((operation, index) => <OperationRow key={operation.id} operation={operation} last={index === operationList.length - 1} onShowDetails={() => setDetailOperationId(operation.id)} />)}</div>
                      : <div className="grid min-h-28 place-items-center p-5 text-center" data-testid="empty-operations"><div><Clock3 className="mx-auto size-5 text-slate-400" /><p className="mt-2 text-xs font-semibold text-[#18324c]">Operasyon kaydı yok</p><p className="mt-1 text-[10px] text-muted-foreground">Bu iş emri için sıralı operasyon tanımlanmamış.</p></div></div>}
                  </section>

                  <section className="legacy-panel overflow-hidden" data-testid="panel-cartons">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
                      <div className="flex items-center gap-2.5"><div className="grid size-8 place-items-center rounded-md bg-emerald-50 text-emerald-700"><Box className="size-4" /></div><div><h3 className="text-xs font-bold text-[#18324c]">Paketleme / koliler</h3><p className="mt-0.5 text-[10px] text-muted-foreground">Bu partide oluşturulan koli kayıtları</p></div></div>
                      <div className="flex gap-3 text-[10px]"><span className="text-muted-foreground"><strong className="font-mono text-[#18324c]" data-testid="text-carton-count">{execution.data.cartonCount}</strong> koli</span><span className="text-muted-foreground"><strong className="font-mono text-[#18324c]" data-testid="text-packed-quantity">{formatQuantity(execution.data.packedQuantity)}</strong> paketlendi</span><span className="text-muted-foreground"><strong className="font-mono text-[#18324c]" data-testid="text-remaining-quantity">{formatQuantity(execution.data.remainingQuantity)}</strong> kalan</span></div>
                    </div>
                    {cartons.length ? <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-left text-xs">
                      <thead className="legacy-table-head"><tr><th className="px-4 py-2.5">Koli no</th><th className="px-4 py-2.5">Miktar</th><th className="px-4 py-2.5">Oluşturulma</th></tr></thead>
                      <tbody className="divide-y divide-border">{cartons.map((carton) => <tr key={carton.id} className="hover:bg-slate-50/70" data-testid={`row-carton-${carton.id}`}><td className="px-4 py-3"><span className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold text-[#18324c]"><Box className="size-3.5 text-emerald-700" />{carton.cartonNumber}</span></td><td className="px-4 py-3 font-semibold">{formatQuantity(carton.quantity)} adet</td><td className="px-4 py-3 text-[10px] text-muted-foreground">{formatDate(carton.createdAt, true)}</td></tr>)}</tbody>
                    </table></div> : <div className="grid min-h-28 place-items-center p-5 text-center" data-testid="empty-cartons"><div><Box className="mx-auto size-5 text-slate-400" /><p className="mt-2 text-xs font-semibold text-[#18324c]">Koli kaydı yok</p><p className="mt-1 text-[10px] text-muted-foreground">Bu iş emri için henüz koli oluşturulmamış.</p></div></div>}
                  </section>
                </> : null}
          </>}
        </div>
      </div>
      {selectedWorkOrder && detailsOperation ? <OperationDetailsDialog
        open={detailsOpen}
        onOpenChange={(open) => { if (!open) setDetailOperationId(''); }}
        workOrder={selectedWorkOrder}
        operation={detailsOperation}
        workCenters={workCenters.data ?? []}
        workCentersLoading={workCenters.isLoading}
        workCentersError={workCenters.isError}
        onRetryWorkCenters={() => void workCenters.refetch()}
        workspace={qualityWorkspace.data}
        workspaceLoading={qualityWorkspace.isLoading}
        workspaceError={qualityWorkspace.isError}
        onRetryWorkspace={() => void qualityWorkspace.refetch()}
        canViewQuality={canViewQuality}
        canEditQuality={canEditQuality}
        lastOperation={detailsOperation.id === operationList[operationList.length - 1]?.id}
      /> : null}
    </div>
  );
}