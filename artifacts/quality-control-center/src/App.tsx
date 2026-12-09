import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { ClerkProvider, useAuth, useClerk } from '@clerk/react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import {
  Activity, AlertCircle, AlertTriangle, ArrowRight, BarChart3, CheckCircle2,
  ChevronRight, ClipboardCheck, ClipboardList, Factory, FileSearch, Gauge,
  LogOut, Menu, PackageSearch, Pencil, Printer, RefreshCw, Search, ShieldCheck, X,
} from 'lucide-react';
import {
  getGetQualityWorkspaceQueryKey, useGetQualityWorkspace, useUpdateQualityControlPlan,
} from '@workspace/api-client-react';
import type { QualityControlPlan, QualityControlPlanUpdate, QualityWorkspace } from '@workspace/api-client-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { ControlPlanEditor, PrintableControlPlan } from '@/components/control-plan-editor';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Link, Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import { QuickAccessPanel } from '@/components/quick-access-panel';
import { SupportContactEdgeMenu } from '../../uretim-yonetimi/src/components/support-contact-edge-menu';
import { supportWhatsappUrl } from '../../uretim-yonetimi/src/components/support-contact-config';
import { useBoundOrganizationContext, WorkspaceContextBar } from '@/components/workspace-context';
import {
  DashboardPreferencesButton,
  DashboardSortableSection,
  useDashboardPreferences,
} from '../../uretim-yonetimi/src/components/dashboard-layout-preferences';

const OverviewTrendChart = lazy(() => import('@/components/quality-charts').then((module) => ({ default: module.OverviewTrendChart })));
const MonthlyReportChart = lazy(() => import('@/components/quality-charts').then((module) => ({ default: module.MonthlyReportChart })));
const DefectReportChart = lazy(() => import('@/components/quality-charts').then((module) => ({ default: module.DefectReportChart })));
const MeasurementReportChart = lazy(() => import('@/components/quality-charts').then((module) => ({ default: module.MeasurementReportChart })));

const queryClient = new QueryClient();
const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

const navigation = [
  { href: '/', label: 'Genel Bakış', icon: Gauge },
  { href: '/plans', label: 'Kontrol planları', icon: ClipboardCheck },
  { href: '/inspections', label: 'Muayene kayıtları', icon: FileSearch },
  { href: '/issues', label: 'Uygunsuzluklar & bekletmeler', icon: AlertTriangle },
  { href: '/reports', label: 'Analiz ve raporlar', icon: BarChart3 },
];
const stages: Record<string, string> = { incoming: 'Giriş', process: 'Proses', final: 'Final' };
const outcomes: Record<string, string> = { passed: 'Kabul', failed: 'Ret', open: 'Açık', in_progress: 'İşlemde', effectiveness: 'Etkinlik kontrolü', closed: 'Kapalı', active: 'Bekletiliyor', released: 'Serbest', scrapped: 'Hurda' };
const severityLabel: Record<string, string> = { minor: 'Düşük', major: 'Majör', critical: 'Kritik' };
const colors = ['#258b78', '#398ca5', '#d49a42', '#c96358', '#8875a5'];
const qualityDashboardPanels = [
  { id: 'quality-metrics', label: 'Kalite özet kartları', group: 'Kalite panelleri' },
  { id: 'inspection-trend', label: 'Muayene eğilimi', group: 'Kalite panelleri' },
  { id: 'criterion-defects', label: 'Kriter bazında kusurlar', group: 'Kalite panelleri' },
  { id: 'recent-inspections', label: 'Son muayeneler', group: 'Kalite panelleri' },
  { id: 'control-points', label: 'Kontrol noktaları', group: 'Kalite panelleri' },
] as const;
const qualityDashboardStorageKey = (userId: string) => `quality-dashboard-widgets:v1:${userId}`;

function ChartLoading({ height }: { height: number }) {
  return <div className="qc-skeleton rounded-md" style={{ height }} role="status" aria-label="Grafik yükleniyor" />;
}

function SessionIdleLogoutGuard() {
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;

    const activityKey = 'fvys:last-session-activity:v1';
    const idleLimitMs = 3 * 60 * 1000;
    const redirectUrl = `${window.location.origin}${basePath || ''}/`;
    let lastActivityAt = Date.now();
    let lastPersistAt = 0;
    let timer: number | undefined;
    let signingOut = false;

    const persistActivity = (timestamp: number) => {
      lastActivityAt = Math.max(lastActivityAt, timestamp);
      if (timestamp - lastPersistAt >= 1000) {
        try {
          localStorage.setItem(activityKey, String(timestamp));
          lastPersistAt = timestamp;
        } catch {
          // The local timer still works when browser storage is unavailable.
        }
      }
      scheduleLogout();
    };

    const logout = () => {
      if (signingOut) return;
      signingOut = true;
      void signOut({ redirectUrl }).catch(() => {
        signingOut = false;
        lastActivityAt = Date.now() - idleLimitMs + 15_000;
        scheduleLogout();
      });
    };

    function scheduleLogout() {
      if (timer !== undefined) window.clearTimeout(timer);
      const remaining = idleLimitMs - (Date.now() - lastActivityAt);
      if (remaining <= 0) {
        logout();
        return;
      }
      timer = window.setTimeout(scheduleLogout, remaining);
    }

    const onActivity = () => {
      if (!signingOut) persistActivity(Date.now());
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== activityKey || !event.newValue) return;
      const timestamp = Number(event.newValue);
      if (Number.isFinite(timestamp) && timestamp > 0) {
        lastActivityAt = Math.max(lastActivityAt, timestamp);
        scheduleLogout();
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') scheduleLogout();
    };

    persistActivity(lastActivityAt);
    for (const eventName of ['pointerdown', 'keydown', 'input', 'scroll', 'touchstart', 'wheel']) {
      document.addEventListener(eventName, onActivity, { passive: true });
    }
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      for (const eventName of ['pointerdown', 'keydown', 'input', 'scroll', 'touchstart', 'wheel']) {
        document.removeEventListener(eventName, onActivity);
      }
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isLoaded, isSignedIn, signOut]);

  return null;
}

function format(value: number, decimals = 2) {
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: decimals }).format(value);
}
function date(value?: string | null, time = false) {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat('tr-TR', time
    ? { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: 'short', year: 'numeric' }).format(parsed);
}
function month(value: string) {
  const parsed = new Date(`${value}-01T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat('tr-TR', { month: 'short', year: '2-digit' }).format(parsed);
}
function statusOf(error: unknown) {
  if (!error || typeof error !== 'object') return undefined;
  const source = error as { status?: number; response?: { status?: number } };
  return source.status ?? source.response?.status;
}
function titleForPath(path: string) {
  return navigation.find((item) => item.href === path)?.label ?? 'Kalite kontrol';
}
function LinkToQuality({ className = '', children }: { className?: string; children: ReactNode }) {
  return <a className={`qc-operation-link ${className}`} href="/quality" data-testid="link-manufacturing-quality">{children}</a>;
}

function Panel({ title, eyebrow, action, children, className = '' }: {
  title: string; eyebrow?: string; action?: ReactNode; children: ReactNode; className?: string;
}) {
  return <section className={`qc-panel ${className}`}>
    <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
      <div>{eyebrow && <div className="mb-1 text-[9px] font-bold uppercase tracking-[.17em] text-primary">{eyebrow}</div>}
        <h2 className="qc-display text-[15px] font-semibold">{title}</h2></div>{action}</div>
    {children}
  </section>;
}
function EmptyState({ title, detail, icon: Icon = ClipboardList }: { title: string; detail: string; icon?: typeof ClipboardList }) {
  return <div className="px-5 py-10 text-center">
    <span className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground"><Icon size={18} /></span>
    <h3 className="text-sm font-semibold">{title}</h3><p className="mx-auto mt-1 max-w-md text-xs leading-5 text-muted-foreground">{detail}</p>
  </div>;
}
function LoadingPage() {
  return <div aria-label="Kalite verileri yükleniyor" data-testid="state-loading" className="qc-enter space-y-5">
    <div className="h-24 rounded-lg qc-skeleton" />
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((key) => <div className="h-28 qc-skeleton" key={key} />)}</div>
    <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]"><div className="h-72 qc-skeleton" /><div className="h-72 qc-skeleton" /></div>
    <div className="h-64 qc-skeleton" />
  </div>;
}
function ErrorState({ code, retry }: { code?: number; retry: () => void }) {
  const heading = code === 401 ? 'Oturum açmanız gerekiyor' : code === 403 ? 'Bu alana erişim izniniz yok' : 'Kalite verisi alınamadı';
  const description = code === 401
    ? 'Bu portal üretim uygulamasındaki oturumunuzu kullanır. Ana uygulama ve kalite merkezini aynı alan adından açın; şirket alan adı ile replit.app adresleri arasında oturum paylaşılmaz.'
    : code === 403 ? 'Kalite görünümü için gerekli şirket, şube veya kalite görüntüleme yetkisi bulunamadı.'
      : 'Sunucuya erişirken bir sorun oluştu. Bağlantınızı kontrol edip yeniden deneyin.';
  return <div className="qc-auth-screen">
    <section className="qc-auth-card text-center" role="alert" data-testid={code === 401 ? 'state-signed-out' : code === 403 ? 'state-access-denied' : 'state-error'}>
      <span className={`qc-auth-mark mx-auto ${code === 403 ? 'bg-amber-100 text-amber-800' : 'bg-destructive/10 text-destructive'}`}>
        {code === 403 ? <ShieldCheck size={22} /> : code === 401 ? <AlertCircle size={22} /> : <AlertTriangle size={22} />}
      </span>
      <p className="qc-eyebrow">Kalite kontrol merkezi · erişim durumu</p>
      <h1>{heading}</h1><p>{description}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {code === 401 ? <a className="qc-button primary" href="/">Ana uygulamaya git <ArrowRight size={14} /></a> :
          code === 403 ? <a className="qc-button" href="/">Ana uygulamaya dön</a> :
            <button className="qc-button primary" onClick={retry} data-testid="button-retry"><RefreshCw size={14} /> Yeniden dene</button>}
      </div>
    </section>
  </div>;
}
function Badge({ status }: { status: string }) {
  const positive = ['passed', 'closed', 'released'].includes(status);
  const negative = ['failed', 'active', 'critical'].includes(status);
  const label = outcomes[status] ?? severityLabel[status] ?? status;
  return <span className={`qc-badge ${positive ? 'positive' : negative ? 'negative' : 'pending'}`}><i />{label}</span>;
}
function Metric({ label, value, note, icon: Icon, tone = 'teal' }: { label: string; value: string; note: string; icon: typeof Gauge; tone?: string }) {
  return <article className={`qc-metric ${tone}`}><div className="flex items-center justify-between"><span className="qc-metric-label">{label}</span><span className="qc-metric-icon"><Icon size={16} /></span></div>
    <div className="qc-display mt-3 text-[29px] font-semibold leading-none tracking-tight tabular-nums">{value}</div><p className="mt-2 text-[10px] text-muted-foreground">{note}</p>
  </article>;
}
function PageHeading({ title, description, eyebrow = 'Kalite güvence / çalışma alanı', children }: { title: string; description: string; eyebrow?: string; children?: ReactNode }) {
  return <div className="mb-5 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
    <div><div className="mb-2 flex items-center gap-2 text-[9px] font-bold uppercase tracking-[.19em] text-primary"><span className="flex size-5 items-center justify-center rounded bg-accent"><Activity size={12} /></span>{eyebrow}</div>
      <h1 className="qc-display text-[27px] font-semibold tracking-tight sm:text-[32px]">{title}</h1><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-sm">{description}</p></div>
    <div className="flex shrink-0 items-center gap-2">{children}</div>
  </div>;
}

function Overview({ data }: { data: QualityWorkspace }) {
  const [period, setPeriod] = useState(12);
  const dashboardPreferences = useDashboardPreferences({
    storageKey: qualityDashboardStorageKey,
    widgets: qualityDashboardPanels,
    sections: qualityDashboardPanels,
  });
  const visibleDashboardPanels = dashboardPreferences.visibleIds;
  const trend = data.reports.monthlyTrend.slice(-period).map((row) => ({ ...row, monthLabel: month(row.month) }));
  const inspections = data.inspections.slice(0, 7);
  const activePlans = data.controlPlans.filter((plan) => plan.isActive);
  const defects = data.reports.defectsByCriterion.slice(0, 5);
  return <div className="qc-enter">
    <PageHeading title="Kalite Kontrol Merkezi" eyebrow="Üretim sistemi / kalite güvencesi" description="Girişten prosese ve final kontrole kadar kalite kararları, sapmalar ve lot izlenebilirliği tek görünümde.">
      <DashboardPreferencesButton widgets={qualityDashboardPanels} sections={qualityDashboardPanels}
        enabledIds={dashboardPreferences.enabledIds} orderIds={dashboardPreferences.orderIds}
        ready={dashboardPreferences.ready} storageWarning={dashboardPreferences.storageWarning}
        onSave={dashboardPreferences.save} />
      <LinkToQuality><Factory size={14} /> Kayıtları yönet <ArrowRight size={14} /></LinkToQuality>
    </PageHeading>
    <div className="mb-4 flex items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3.5 py-2.5 text-[11px] text-foreground/80">
      <ShieldCheck size={15} className="shrink-0 text-primary" /><span>Yetkili kullanıcılar kontrol planlarını bu merkezden düzenleyip yazdırabilir. Muayene ve DÖF kayıtları burada görüntülenir.</span>
      <a href="/quality" className="ml-auto shrink-0 font-semibold text-primary hover:underline">Kayıt uygulamasına git →</a>
    </div>
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2" data-testid="quality-sortable-panels">
    {visibleDashboardPanels.has('quality-metrics') && <DashboardSortableSection id="quality-metrics" label="Kalite özet kartları" orderIds={dashboardPreferences.orderIds} ready={dashboardPreferences.ready} onMove={dashboardPreferences.move} className="xl:col-span-2"><section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Kalite özeti">
      <Metric label="Bu ay muayene" value={format(data.summary.inspectionsThisMonth, 0)} note="Özet API değeri" icon={ClipboardCheck} />
      <Metric label="Kabul oranı" value={`${format(data.summary.passRate)}%`} note="Özet API değeri · kabul oranı" icon={CheckCircle2} tone="green" />
      <Metric label="Açık uygunsuzluk" value={format(data.summary.openNonconformities, 0)} note="Kapatılmayı bekleyen kayıtlar" icon={AlertTriangle} tone="amber" />
      <Metric label="Bloke miktar" value={format(data.summary.activeHeldQuantity)} note="Aktif bekletmelerdeki miktar" icon={PackageSearch} tone="rose" />
    </section></DashboardSortableSection>}
    {visibleDashboardPanels.has('inspection-trend') && <DashboardSortableSection id="inspection-trend" label="Muayene eğilimi" orderIds={dashboardPreferences.orderIds} ready={dashboardPreferences.ready} onMove={dashboardPreferences.move}><Panel title="Muayene eğilimi" eyebrow="Aylık kalite görünümü" action={<select className="qc-select" value={period} onChange={(event) => setPeriod(Number(event.target.value))} aria-label="Trend dönemini seç"><option value={6}>Son 6 ay</option><option value={12}>Son 12 ay</option><option value={24}>Tüm dönem</option></select>}>
        {trend.length ? <div className="h-[250px] px-2 pb-2 pt-4 sm:px-4" data-testid="chart-monthly-trend"><Suspense fallback={<ChartLoading height={230} />}><OverviewTrendChart data={trend} /></Suspense></div> : <EmptyState title="Trend verisi yok" detail="API raporları henüz aylık muayene serisi döndürmedi." icon={Activity} />}
        {trend.length > 0 && <div className="flex items-center gap-4 px-5 pb-4 text-[10px] text-muted-foreground"><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-[#398ca5]" />Kontrol edilen</span><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-[#258b78]" />Kabul</span><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-[#c96358]" />Ret</span></div>}
      </Panel></DashboardSortableSection>}
    {visibleDashboardPanels.has('criterion-defects') && <DashboardSortableSection id="criterion-defects" label="Kriter bazında kusurlar" orderIds={dashboardPreferences.orderIds} ready={dashboardPreferences.ready} onMove={dashboardPreferences.move}><Panel title="Kriter bazında kusurlar" eyebrow="Raporlardan gelen başarısızlıklar">
        {defects.length ? <div className="space-y-4 px-5 py-5" data-testid="chart-defects">
          {defects.map((item, index) => {
            const max = Math.max(...defects.map((row) => row.failures), 1);
            return <div key={item.criterionName}><div className="mb-1.5 flex items-center justify-between gap-3 text-[11px]"><span className="min-w-0 truncate font-medium">{item.criterionName}</span><span className="qc-mono text-[10px] text-muted-foreground">{format(item.failures, 0)}</span></div>
              <div className="h-2 overflow-hidden rounded-sm bg-muted"><div className="h-full rounded-sm" style={{ width: `${Math.max(3, item.failures / max * 100)}%`, backgroundColor: colors[index % colors.length] }} /></div></div>;
          })}
          <p className="border-t border-border pt-3 text-[10px] text-muted-foreground">Başarısız sonuç sayısı · kriter adı API raporundan</p>
        </div> : <EmptyState title="Kusur dağılımı yok" detail="Kriter bazında başarısızlık raporu bulunmuyor." icon={BarChart3} />}
      </Panel></DashboardSortableSection>}
    {visibleDashboardPanels.has('recent-inspections') && <DashboardSortableSection id="recent-inspections" label="Son muayeneler" orderIds={dashboardPreferences.orderIds} ready={dashboardPreferences.ready} onMove={dashboardPreferences.move}><Panel title="Son muayeneler" eyebrow="İzlenebilir kayıt defteri" action={<Link href="/inspections" className="qc-text-link">Tüm kayıtlar <ChevronRight size={13} /></Link>}>
        {inspections.length ? <div className="qc-table-wrap"><table className="qc-table" data-testid="table-recent-inspections"><thead><tr><th>Muayene / ürün</th><th>Aşama</th><th>Miktar</th><th>Karar</th><th>Tarih</th></tr></thead>
          <tbody>{inspections.map((item) => <tr key={item.id}><td><strong className="qc-mono text-[10px] text-primary">{item.inspectionNumber}</strong><span className="mt-1 block max-w-[240px] truncate text-[11px] text-muted-foreground">{data.stockCards.find((stock) => stock.id === item.stockCardId)?.name ?? item.stockCardId}{item.lotNumber ? ` · Lot ${item.lotNumber}` : ''}</span></td>
            <td>{stages[item.stage] ?? item.stage}</td><td className="tabular-nums">{format(item.quantity)}</td><td><Badge status={item.status} /></td><td className="whitespace-nowrap text-muted-foreground">{date(item.inspectionDate)}</td></tr>)}</tbody></table></div> :
          <EmptyState title="Henüz muayene kaydı yok" detail="Giriş, proses veya final muayenesi kaydedildiğinde burada görünür." />}
      </Panel></DashboardSortableSection>}
    {visibleDashboardPanels.has('control-points') && <DashboardSortableSection id="control-points" label="Kontrol noktaları" orderIds={dashboardPreferences.orderIds} ready={dashboardPreferences.ready} onMove={dashboardPreferences.move}><Panel title="Kontrol noktaları" eyebrow="Etkin kontrol planları" action={<Link href="/plans" className="qc-text-link">Planlar <ChevronRight size={13} /></Link>}>
        {activePlans.length ? <div className="divide-y divide-border">{activePlans.slice(0, 6).map((plan) => <PlanRow key={plan.id} plan={plan} />)}</div> :
          <EmptyState title="Etkin plan yok" detail="Kontrol planları oluşturulup etkinleştirildiğinde kalite kapıları burada listelenir." />}
      </Panel></DashboardSortableSection>}
    </div>
  </div>;
}
function PlanRow({ plan }: { plan: QualityControlPlan }) {
  return <div className="flex items-center justify-between gap-3 px-4 py-3">
    <div className="min-w-0"><p className="truncate text-xs font-semibold">{plan.name}</p><p className="mt-1 text-[10px] text-muted-foreground">{stages[plan.stage] ?? plan.stage} <span className="mx-1">·</span> Rev. {plan.revision} <span className="mx-1">·</span>{plan.criteria.length} kriter</p></div>
    <span className="qc-mini-chip qc-mono">n={format(plan.sampleSize, 0)}</span>
  </div>;
}
function ControlPlans({ data }: { data: QualityWorkspace }) {
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('all');
  const [editingPlan, setEditingPlan] = useState<QualityControlPlan | null>(null);
  const [saveError, setSaveError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [printPlanId, setPrintPlanId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const updatePlan = useUpdateQualityControlPlan();
  const visible = data.controlPlans.filter((plan) => (stage === 'all' || plan.stage === stage) && `${plan.name} ${plan.revision} ${data.stockCards.find((stock) => stock.id === plan.stockCardId)?.name ?? ''}`.toLocaleLowerCase('tr-TR').includes(search.toLocaleLowerCase('tr-TR')));
  useEffect(() => {
    if (!printPlanId) return;
    document.body.classList.add('qc-print-plan');
    const finishPrint = () => {
      document.body.classList.remove('qc-print-plan');
      setPrintPlanId(null);
    };
    window.addEventListener('afterprint', finishPrint);
    const timer = window.setTimeout(() => window.print(), 80);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('afterprint', finishPrint);
      document.body.classList.remove('qc-print-plan');
    };
  }, [printPlanId]);
  const save = (id: string, dataToSave: QualityControlPlanUpdate) => {
    setSaveError('');
    updatePlan.mutate({ id, data: dataToSave }, {
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: getGetQualityWorkspaceQueryKey() });
        setEditingPlan(null);
        setSavedNotice('Kontrol planı güncellendi.');
      },
      onError: (error) => setSaveError(error instanceof Error ? error.message : 'Kontrol planı kaydedilemedi.'),
    });
  };
  return <div className="qc-enter">
    <PageHeading title="Kontrol planları" description="Gerekli düzenleme yetkiniz varsa planı aynı ekranda güncelleyin; ayrıntılı evrak çıktısını yazdırın." />
    {savedNotice && <div role="status" className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800"><CheckCircle2 size={15} />{savedNotice}<button className="ml-auto text-[10px] underline" onClick={() => setSavedNotice('')}>Kapat</button></div>}
    <Panel title="Plan kayıtları" eyebrow={`${visible.length} / ${data.controlPlans.length} plan`}>
      <Toolbar search={search} onSearch={setSearch} placeholder="Plan veya ürün ara" stage={stage} onStage={setStage} />
      {visible.length ? <div className="divide-y divide-border">
        {visible.map((plan) => <article className="px-4 py-4 sm:px-5" key={plan.id} data-testid={`plan-${plan.id}`} data-print-target={printPlanId === plan.id ? 'true' : undefined}>
          <div className="qc-screen-sheet">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">{plan.name}</h3><span className={`qc-state ${plan.isActive ? 'is-active' : 'is-inactive'}`}><i />{plan.isActive ? 'Etkin' : 'Pasif'}</span></div>
              <p className="mt-1 text-[11px] text-muted-foreground">{data.stockCards.find((item) => item.id === plan.stockCardId)?.name ?? (plan.stockCardId ? 'Ürün adı bulunamadı' : 'Tüm ürünler')} <span className="mx-1">·</span>{stages[plan.stage] ?? plan.stage} kontrolü <span className="mx-1">·</span>Revizyon {plan.revision}</p></div>
            <div className="flex shrink-0 flex-wrap items-center gap-2"><span className="qc-mini-chip"><b>{format(plan.sampleSize, 0)}</b> numune</span><span className="qc-mini-chip"><b>{plan.criteria.length}</b> kriter</span>
              <button className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-[10px] font-semibold transition hover:bg-muted" onClick={() => { setSaveError(''); setEditingPlan(plan); }} data-testid={`button-edit-plan-${plan.id}`}><Pencil size={13} /> Düzenle</button>
              <button className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-[10px] font-semibold transition hover:bg-muted" onClick={() => setPrintPlanId(plan.id)} data-testid={`button-print-plan-${plan.id}`}><Printer size={13} /> Yazdır</button>
            </div>
          </div>
          {plan.criteria.length ? <div className="mt-3 overflow-x-auto rounded-md border border-border"><table className="qc-table min-w-[620px]"><thead><tr><th>Ölçüm kriteri</th><th>Metot</th><th>Hedef</th><th>Alt limit</th><th>Üst limit</th><th>Gerekli</th></tr></thead><tbody>{plan.criteria.map((criterion, index) => <tr key={`${criterion.name}-${index}`}>
            <td className="font-medium">{criterion.name}</td><td className="capitalize">{criterion.method}</td><td>{criterion.targetValue || '—'}{criterion.unit ? ` ${criterion.unit}` : ''}</td><td>{criterion.lowerLimit ?? '—'}{criterion.lowerLimit != null && criterion.unit ? ` ${criterion.unit}` : ''}</td><td>{criterion.upperLimit ?? '—'}{criterion.upperLimit != null && criterion.unit ? ` ${criterion.unit}` : ''}</td><td>{criterion.required ? 'Evet' : 'İsteğe bağlı'}</td>
          </tr>)}</tbody></table></div> : <p className="mt-3 text-xs text-muted-foreground">Bu plan için kriter girilmemiş.</p>}
          <div className="mt-3 flex flex-wrap gap-2"><span className="qc-mini-chip">Örneklem: {format(plan.sampleSize, 0)}</span><span className="qc-mini-chip">Sıklık: {plan.criteria.map((criterion) => criterion.sampleFrequency).filter(Boolean).join(', ') || 'Belirtilmedi'}</span></div>
          </div>
          <PrintableControlPlan plan={plan} stockName={data.stockCards.find((item) => item.id === plan.stockCardId)?.name ?? (plan.stockCardId ? 'Ürün adı bulunamadı' : 'Tüm ürünler')} />
        </article>)}
      </div> : <EmptyState title={search || stage !== 'all' ? 'Eşleşen plan bulunamadı' : 'Kontrol planı bulunmuyor'} detail={search || stage !== 'all' ? 'Arama terimini veya aşama filtresini değiştirin.' : 'Yeni planlar üretim uygulamasında oluşturulur; mevcut planlar bu ekrandan düzenlenebilir.'} icon={ClipboardCheck} />}
    </Panel>
    <ControlPlanEditor plan={editingPlan} stockCards={data.stockCards} open={Boolean(editingPlan)} pending={updatePlan.isPending} serverError={saveError} onOpenChange={(open) => { if (!open && !updatePlan.isPending) setEditingPlan(null); }} onSave={save} />
  </div>;
}
function Toolbar({ search, onSearch, placeholder, stage, onStage }: { search: string; onSearch: (value: string) => void; placeholder: string; stage: string; onStage: (value: string) => void }) {
  return <div className="grid gap-2 border-b border-border p-3 sm:grid-cols-[1fr_190px] sm:p-4">
    <label className="qc-search"><Search size={14} /><input value={search} onChange={(event) => onSearch(event.target.value)} placeholder={placeholder} aria-label={placeholder} /></label>
    <label className="sr-only" htmlFor={`stage-filter-${placeholder}`}>Aşama filtresi</label>
    <select id={`stage-filter-${placeholder}`} value={stage} className="qc-select w-full" onChange={(event) => onStage(event.target.value)}><option value="all">Tüm aşamalar</option><option value="incoming">Giriş muayenesi</option><option value="process">Proses muayenesi</option><option value="final">Final muayenesi</option></select>
  </div>;
}
function Inspections({ data }: { data: QualityWorkspace }) {
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('all');
  const filtered = data.inspections.filter((item) => {
    const product = data.stockCards.find((stock) => stock.id === item.stockCardId)?.name ?? '';
    const matchesText = `${item.inspectionNumber} ${item.lotNumber ?? ''} ${item.supplierName ?? ''} ${item.sourceDocument ?? ''} ${product}`.toLocaleLowerCase('tr-TR').includes(search.toLocaleLowerCase('tr-TR'));
    return matchesText && (stage === 'all' || item.stage === stage);
  });
  return <div className="qc-enter">
    <PageHeading title="Muayene kayıtları" description="Son 250 muayene kaydı · tedarikçi, lot, kaynak belge ve ölçüm sonuçlarıyla izlenebilirlik.">
      <LinkToQuality><Factory size={14} /> Muayene kaydet <ArrowRight size={14} /></LinkToQuality>
    </PageHeading>
    <Panel title="Muayene defteri" eyebrow={`${filtered.length} sonuç`}><Toolbar search={search} onSearch={setSearch} placeholder="Kontrol no, lot, ürün veya tedarikçi ara" stage={stage} onStage={setStage} />
      {filtered.length ? <div className="qc-table-wrap"><table className="qc-table min-w-[950px]" data-testid="table-inspections">
        <thead><tr><th>Muayene / kontrol planı</th><th>Ürün / lot</th><th>Aşama</th><th>Tedarikçi / kaynak</th><th>Miktar · kabul · ret</th><th>Karar</th><th>Ölçüm sonuçları</th><th>Tarih</th></tr></thead>
        <tbody>{filtered.map((item) => {
          const plan = data.controlPlans.find((candidate) => candidate.id === item.planId);
          const product = data.stockCards.find((stock) => stock.id === item.stockCardId);
          return <tr key={item.id} data-testid={`inspection-${item.id}`}>
            <td><strong className="qc-mono text-[10px] text-primary">{item.inspectionNumber}</strong><span className="mt-1 block text-[10px] text-muted-foreground">{plan?.name ?? 'Plan bulunamadı'} · Rev. {plan?.revision ?? '—'}</span>{item.reinspectionOfId && <span className="mt-1 block text-[9px] font-semibold text-amber-700">Yeniden muayene</span>}</td>
            <td><strong className="font-medium">{product?.name ?? item.stockCardId}</strong><span className="mt-1 block text-[10px] text-muted-foreground">{product?.code ?? '—'}{item.lotNumber ? ` · Lot ${item.lotNumber}` : ' · Lot yok'}</span></td>
            <td>{stages[item.stage] ?? item.stage}</td><td>{item.supplierName || '—'}<span className="mt-1 block text-[10px] text-muted-foreground">{item.sourceDocument || 'Belge yok'}</span></td>
            <td className="whitespace-nowrap tabular-nums">{format(item.quantity)}<span className="block text-[10px] text-muted-foreground">{format(item.acceptedQuantity)} kabul · {format(item.rejectedQuantity)} ret</span></td>
            <td><Badge status={item.status} /></td><td className="max-w-[240px]">{item.results.length ? <ul className="space-y-1">{item.results.slice(0, 4).map((result) => { const criterionLabel = 'criterionName' in result && typeof result.criterionName === 'string' ? result.criterionName : result.criterionId; return <li key={result.criterionId} className={`truncate text-[10px] ${result.outcome === 'fail' ? 'font-semibold text-destructive' : 'text-muted-foreground'}`} title={`${criterionLabel}: ${result.measuredValue ?? outcomes[result.outcome] ?? result.outcome}`}>{criterionLabel}: {result.measuredValue || outcomes[result.outcome] || result.outcome}</li>; })}</ul> : '—'}</td>
            <td className="whitespace-nowrap">{date(item.inspectionDate)}</td>
          </tr>;
        })}</tbody></table></div> : <EmptyState title={search || stage !== 'all' ? 'Eşleşen muayene yok' : 'Muayene kaydı bulunmuyor'} detail={search || stage !== 'all' ? 'Filtreleri değiştirip yeniden deneyin.' : 'Muayene kayıtları üretim uygulamasındaki kalite alanından eklenir.'} icon={FileSearch} />}
      <div className="border-t border-border px-4 py-2.5 text-[10px] text-muted-foreground">Gösterilen kayıtlar API’nin son 250 muayenesiyle sınırlıdır.</div>
    </Panel>
  </div>;
}
function Issues({ data }: { data: QualityWorkspace }) {
  const [query, setQuery] = useState('');
  const [issueStatus, setIssueStatus] = useState('open');
  const activeHolds = data.holds.filter((hold) => hold.status === 'active');
  const issues = data.nonconformities.filter((item) => (issueStatus === 'all' || (issueStatus === 'open' ? item.status !== 'closed' : item.status === issueStatus)) &&
    `${item.code} ${item.title} ${item.inspectionNumber} ${item.description}`.toLocaleLowerCase('tr-TR').includes(query.toLocaleLowerCase('tr-TR')));
  const employeeName = (id: string | null) => data.employees.find((employee) => employee.id === id)?.name ?? 'Atanmamış';
  return <div className="qc-enter">
    <PageHeading title="Uygunsuzluklar & bekletmeler" description="Açık DÖF/CAPA kayıtları ve aktif karantina bekletmeleri. Tüm kayıtlar görüntülenebilir; düzenleme üretim uygulamasında yapılır.">
      <LinkToQuality><Factory size={14} /> Kayıtları yönet <ArrowRight size={14} /></LinkToQuality>
    </PageHeading>
    <section className="mb-4 grid gap-3 sm:grid-cols-2">
      <div className="qc-issue-card"><span className="qc-issue-icon alert"><AlertTriangle size={17} /></span><div><div className="text-[9px] font-bold uppercase tracking-[.16em] text-muted-foreground">Açık uygunsuzluklar</div><strong className="qc-display mt-1 block text-2xl">{format(data.summary.openNonconformities, 0)}</strong><p className="mt-1 text-[10px] text-muted-foreground">Özet API değeri · son 300 kayıt listesi</p></div></div>
      <div className="qc-issue-card"><span className="qc-issue-icon hold"><PackageSearch size={17} /></span><div><div className="text-[9px] font-bold uppercase tracking-[.16em] text-muted-foreground">Aktif kalite bekletmesi</div><strong className="qc-display mt-1 block text-2xl">{format(activeHolds.length, 0)} <small className="text-sm font-medium">/ {format(data.summary.activeHeldQuantity)} adet</small></strong><p className="mt-1 text-[10px] text-muted-foreground">Aktif hold kayıtları · özet bloke miktar</p></div></div>
    </section>
    <div className="mb-4 grid gap-4">
      <Panel title="Uygunsuzluk ve DÖF takibi" eyebrow="Son 300 kayıt">
        <div className="grid gap-2 border-b border-border p-3 sm:grid-cols-[1fr_190px] sm:p-4">
          <label className="qc-search"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Kod, başlık veya muayene ara" aria-label="Uygunsuzluk ara" /></label>
          <select aria-label="Uygunsuzluk durumu" className="qc-select" value={issueStatus} onChange={(event) => setIssueStatus(event.target.value)}><option value="open">Açık ve devam eden</option><option value="all">Tüm durumlar</option><option value="in_progress">İşlemde</option><option value="effectiveness">Etkinlik kontrolü</option><option value="closed">Kapalı</option></select>
        </div>
        {issues.length ? <div className="divide-y divide-border">{issues.map((issue) => <article className="px-4 py-4 sm:px-5" key={issue.id} data-testid={`issue-${issue.id}`}>
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start"><div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><span className="qc-mono text-[10px] font-bold text-primary">{issue.code}</span><Badge status={issue.severity} /><Badge status={issue.status} /></div>
            <h3 className="mt-2 text-sm font-semibold">{issue.title}</h3><p className="mt-1 max-w-3xl text-xs leading-5 text-muted-foreground">{issue.description}</p>
          </div><div className="shrink-0 text-left text-[10px] text-muted-foreground sm:text-right"><span className="block">Muayene <b className="qc-mono text-foreground">{issue.inspectionNumber}</b></span><span className="mt-1 block">Sorumlu: {employeeName(issue.responsibleEmployeeId)}</span><span className="mt-1 block">Hedef: {date(issue.dueDate)}</span></div></div>
          {(issue.rootCause || issue.immediateCorrection || issue.correctiveAction || issue.preventiveAction) && <div className="mt-3 grid gap-2 rounded-md bg-muted/50 p-3 sm:grid-cols-2">
            {issue.rootCause && <IssueField label="Kök neden" value={issue.rootCause} />}
            {issue.immediateCorrection && <IssueField label="Anlık düzeltme" value={issue.immediateCorrection} />}
            {issue.correctiveAction && <IssueField label="Düzeltici faaliyet" value={issue.correctiveAction} />}
            {issue.preventiveAction && <IssueField label="Önleyici faaliyet" value={issue.preventiveAction} />}
          </div>}
        </article>)}</div> : <EmptyState title={query || issueStatus !== 'all' ? 'Eşleşen uygunsuzluk yok' : 'Uygunsuzluk kaydı yok'} detail="Arama ve durum filtrelerini değiştirebilir veya üretim uygulamasında kalite kayıtlarını açabilirsiniz." icon={AlertTriangle} />}
      </Panel>
      <Panel title="Aktif karantina bekletmeleri" eyebrow="Stok izlenebilirliği">
        {activeHolds.length ? <div className="qc-table-wrap"><table className="qc-table min-w-[700px]" data-testid="table-active-holds"><thead><tr><th>Ürün / stok kodu</th><th>Muayene</th><th>Kaynak</th><th>Karantina konumu</th><th>Bloke miktar</th><th>Bekletildi</th></tr></thead>
          <tbody>{activeHolds.map((hold) => <tr key={hold.id}><td><strong>{hold.stockName}</strong><span className="mt-1 block text-[10px] text-muted-foreground">{hold.stockCode}</span></td><td className="qc-mono text-primary">{hold.inspectionNumber}</td>
            <td>{hold.sourceWarehouseName}<span className="mt-1 block text-[10px] text-muted-foreground">{hold.sourceLocationName || 'Konum belirtilmemiş'}</span></td>
            <td>{hold.quarantineWarehouseName}<span className="mt-1 block text-[10px] text-muted-foreground">{hold.quarantineLocationName || 'Konum belirtilmemiş'}</span></td>
            <td className="font-semibold tabular-nums">{format(hold.quantity)}</td><td>{date(hold.createdAt)}</td></tr>)}</tbody></table></div> :
          <EmptyState title="Aktif bekletme yok" detail="Şu anda API tarafından aktif kalite bekletmesi döndürülmedi." icon={PackageSearch} />}
        <div className="border-t border-border px-4 py-2.5 text-[10px] text-muted-foreground">API kapsamı: aktif bekletmeler ve en son 100 çözümlenmiş kayıt.</div>
      </Panel>
    </div>
  </div>;
}
function IssueField({ label, value }: { label: string; value: string }) {
  return <div><div className="text-[9px] font-bold uppercase tracking-[.13em] text-muted-foreground">{label}</div><p className="mt-1 text-[11px] leading-4">{value}</p></div>;
}
function Reports({ data }: { data: QualityWorkspace }) {
  const series = data.reports.measurementSeries;
  const [seriesId, setSeriesId] = useState(series[0]?.criterionId ?? '');
  const selected = series.find((item) => item.criterionId === seriesId) ?? series[0];
  const hasMeasurementPoints = Boolean(selected?.points.length);
  return <div className="qc-enter">
    <PageHeading title="Analiz ve raporlar" description="Kalite eğilimi, tedarikçi reddi, başarısız kriterler ve gerçek ölçüm serileri. Yalnızca API’de bulunan rapor alanları gösterilir.">
      <LinkToQuality><Factory size={14} /> Kalite kayıtlarına git <ArrowRight size={14} /></LinkToQuality>
    </PageHeading>
    <div className="mb-4 grid gap-4 xl:grid-cols-2">
      <Panel title="Aylık muayene eğilimi" eyebrow="Kontrol edilen / kabul / ret">
        {data.reports.monthlyTrend.length ? <div className="h-[280px] px-3 py-4" data-testid="report-trend-chart"><Suspense fallback={<ChartLoading height={250} />}><MonthlyReportChart data={data.reports.monthlyTrend} /></Suspense></div> : <EmptyState title="Aylık rapor yok" detail="Aylık muayene trendi API tarafından sağlanmadı." icon={Activity} />}
      </Panel>
      <Panel title="Tedarikçi performansı" eyebrow="Gerçekleşen muayene ve ret oranı">
        {data.reports.supplierPerformance.length ? <div className="qc-table-wrap"><table className="qc-table min-w-[560px]" data-testid="table-suppliers"><thead><tr><th>Tedarikçi</th><th>Muayene</th><th>Kontrol miktarı</th><th>Ret miktarı</th><th>Ret oranı</th></tr></thead>
          <tbody>{data.reports.supplierPerformance.map((item) => <tr key={item.supplierName}><td className="font-semibold">{item.supplierName}</td><td>{format(item.inspections, 0)}</td><td>{format(item.checkedQuantity)}</td><td className={item.rejectedQuantity ? 'font-semibold text-destructive' : ''}>{format(item.rejectedQuantity)}</td>
            <td><span className={`qc-rate ${item.rejectionRate > 0 ? 'has-reject' : ''}`}>{format(item.rejectionRate)}%</span></td></tr>)}</tbody></table></div> :
          <EmptyState title="Tedarikçi verisi yok" detail="Kaydedilmiş tedarikçi muayeneleri bulunmuyor." icon={Factory} />}
      </Panel>
      <Panel title="Kriter bazında ret dağılımı" eyebrow="Başarısızlık sayıları">
        {data.reports.defectsByCriterion.length ? <div className="h-[270px] px-3 py-4" data-testid="report-defects-chart"><Suspense fallback={<ChartLoading height={240} />}><DefectReportChart data={data.reports.defectsByCriterion} /></Suspense></div> : <EmptyState title="Kriter dağılımı yok" detail="Kriter başına başarısızlık raporu henüz oluşturulmadı." icon={BarChart3} />}
      </Panel>
      <Panel title="Ölçüm analizi" eyebrow="Kriter ölçüm serileri" action={series.length > 0 ? <select className="qc-select max-w-[190px]" value={selected?.criterionId ?? ''} aria-label="Ölçüm kriteri" onChange={(event) => setSeriesId(event.target.value)}>{series.map((item) => <option key={item.criterionId} value={item.criterionId}>{item.criterionName}</option>)}</select> : null}>
        {selected && hasMeasurementPoints ? <>
          <div className="flex flex-wrap gap-2 px-4 pt-3 text-[10px]"><span className="qc-mini-chip">{selected.criterionName}{selected.unit ? ` · ${selected.unit}` : ''}</span><span className="qc-mini-chip">Alt limit: {selected.lowerLimit ?? '—'}</span><span className="qc-mini-chip">Üst limit: {selected.upperLimit ?? '—'}</span></div>
          <div className="h-[228px] px-3 py-4" data-testid="report-measurement-chart"><Suspense fallback={<ChartLoading height={200} />}><MeasurementReportChart series={selected} /></Suspense></div>
        </> : <EmptyState title="Ölçüm serisi yok" detail="Rapor API’si ölçüm noktası içermediği için analiz çizgisi gösterilemiyor." icon={Activity} />}
      </Panel>
    </div>
    <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/45 px-4 py-3 text-[10px] leading-5 text-muted-foreground"><AlertCircle size={14} className="mt-0.5 shrink-0" />Bu sürüm yalnızca API’nin sağladığı değerleri raporlar. Cp/Cpk, FPY, PPM veya uygunluk iddiaları hesaplanmaz.</div>
  </div>;
}

function Workspace() {
  const [location] = useLocation();
  const { ready: contextReady } = useBoundOrganizationContext();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const query = useGetQualityWorkspace({ query: { queryKey: getGetQualityWorkspaceQueryKey(), enabled: isLoaded && Boolean(isSignedIn) && contextReady, retry: false, refetchOnWindowFocus: true } });
  if (!isLoaded) return <div className="qc-auth-screen" data-testid="state-auth-loading"><div className="qc-auth-card"><div className="qc-auth-mark"><ShieldCheck size={18} /></div><p className="qc-eyebrow">Kalite Kontrol Merkezi</p><h1>Oturum doğrulanıyor</h1><div className="qc-skeleton mt-5 h-2 w-full" /></div></div>;
  if (!isSignedIn) return <ErrorState code={401} retry={() => undefined} />;

  const signOutNow = async () => {
    setSigningOut(true); setSignOutError('');
    try { await signOut({ redirectUrl: '/' }); } catch { setSigningOut(false); setSignOutError('Oturum kapatılamadı. Lütfen tekrar deneyin.'); }
  };
  const currentLabel = titleForPath(location);
  const data = query.data as QualityWorkspace | undefined;
  return <div className="qc-shell">
    <aside className={`qc-sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
      <div className="qc-brand"><span className="qc-brand-symbol"><ShieldCheck size={19} strokeWidth={2.2} /></span><div><strong>Kalite Kontrol</strong><small>Yönetim merkezi</small></div><button className="qc-mobile-close" onClick={() => setMobileOpen(false)} aria-label="Menüyü kapat"><X size={17} /></button></div>
      <div className="qc-scope"><span className="qc-scope-kicker">GÜVENLİ ALAN</span><div><i />Yetkili çalışma alanı</div><small>Şirket ve şube kapsamlı</small></div>
      <div className="qc-sidebar-label">KALİTE YÖNETİMİ</div>
      <nav className="qc-nav" aria-label="Kalite yönetimi gezinme">{navigation.map(({ href, label, icon: Icon }) =>
        <Link key={href} href={href} className={location === href ? 'active' : ''} onClick={() => setMobileOpen(false)} data-testid={`link-nav-${href === '/' ? 'overview' : href.slice(1)}`}>
          <Icon size={16} strokeWidth={1.8} /><span>{label}</span>{location === href && <ChevronRight size={14} className="qc-nav-caret" />}
        </Link>)}</nav>
      <div className="qc-sidebar-note"><div className="qc-sidebar-note-icon"><ClipboardCheck size={15} /></div><strong>Kalite kapıları</strong><p>Giriş · Proses · Final<br />Planlı örnekleme ve karar takibi</p><a href="/quality">Kayıt uygulamasını aç <ArrowRight size={12} /></a></div>
       <div className="qc-sidebar-footer"><span className="qc-avatar">QC</span><div><strong>Yetkili oturum</strong><small>Kalite çalışma alanı</small></div><button title="Oturumu kapat" aria-label="Oturumu kapat" className="qc-signout-icon" onClick={() => void signOutNow()} disabled={signingOut}><LogOut size={15} /></button></div>
    </aside>
    {mobileOpen && <button className="qc-scrim" aria-label="Menüyü kapat" onClick={() => setMobileOpen(false)} />}
    <main className="qc-main">
      <header className="qc-topbar"><button className="qc-menu-button" aria-label="Menüyü aç" onClick={() => setMobileOpen(true)}><Menu size={18} /></button>
        <div className="qc-crumb"><span>Kalite güvence</span><ChevronRight size={13} /><strong>{currentLabel}</strong></div>
        <div className="qc-top-actions"><span className="qc-readonly-pill"><ShieldCheck size={13} />{location === '/plans' ? 'Kontrol planları' : 'Salt okunur'}</span>
          <button className="qc-icon-button" aria-label="Verileri yenile" title="Verileri yenile" onClick={() => void query.refetch()} disabled={query.isFetching}><RefreshCw size={14} className={query.isFetching ? 'qc-rotate' : ''} /></button>
          <LinkToQuality className="qc-top-cta"><Factory size={13} /> Üretim uygulaması</LinkToQuality>
          <button className="qc-signout" onClick={() => void signOutNow()} disabled={signingOut}><LogOut size={13} />{signingOut ? 'Kapatılıyor' : 'Çıkış'}</button>
        </div><WorkspaceContextBar />
      </header>
      {signOutError && <div className="mx-4 mt-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive" role="alert">{signOutError}</div>}
      <div className="qc-page"><div className="qc-workspace-grid">
        <div className="qc-route-content">
        {query.isLoading || !contextReady ? <LoadingPage /> : query.isError || !data ? <ErrorState code={statusOf(query.error)} retry={() => void query.refetch()} /> : <Switch>
          <Route path="/">{() => <Overview data={data} />}</Route>
          <Route path="/plans">{() => <ControlPlans data={data} />}</Route>
          <Route path="/inspections">{() => <Inspections data={data} />}</Route>
          <Route path="/issues">{() => <Issues data={data} />}</Route>
          <Route path="/reports">{() => <Reports data={data} />}</Route>
          <Route>{() => <div className="rounded-lg border border-border bg-card px-6 py-12 text-center"><h1 className="qc-display text-xl font-semibold">Sayfa bulunamadı</h1><Link href="/" className="mt-3 inline-block text-sm font-semibold text-primary">Genel bakışa dön</Link></div>}</Route>
        </Switch>}
        </div><QuickAccessPanel /></div>
        <footer className="qc-footer"><span><span className="qc-live-dot" /> Canlı kalite çalışma alanı</span><span>Kaynak: Yetkilendirilmiş kalite API’si <i />Plan düzenleme yetkiye bağlı · diğer kayıtlar görüntülenebilir</span></footer>
      </div>
    </main>
  </div>;
}
function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}
function App() {
  if (!clerkPublishableKey) return <div className="qc-auth-screen"><div className="qc-auth-card"><span className="qc-auth-mark"><AlertCircle size={18} /></span><p className="qc-eyebrow">Kalite Kontrol Merkezi</p><h1>Oturum yapılandırması kullanılamıyor</h1><p>Bu portal mevcut üretim uygulaması oturumuyla çalışır. Yapılandırma erişimi için sistem yöneticinizle iletişime geçin.</p><a className="qc-button primary mt-5" href="/">Ana uygulamaya dön</a></div></div>;
  return <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <ClerkProvider publishableKey={clerkPublishableKey} proxyUrl={clerkProxyUrl}>
        <WouterRouter base={basePath}><SessionIdleLogoutGuard /><RoutedErrorBoundary><Workspace /></RoutedErrorBoundary></WouterRouter>
      </ClerkProvider>
      <SupportContactEdgeMenu whatsappUrl={supportWhatsappUrl} edge="right" />
      <Toaster />
    </TooltipProvider>
  </QueryClientProvider>;
}

export default App;
