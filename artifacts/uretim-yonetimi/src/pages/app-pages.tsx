import { useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentType, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowUpRight, Barcode, Building2, CalendarClock, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, ClipboardList, Clock3, Coins, Factory, Filter, Hash, Image, Layers3, Mail, Moon, PackageOpen, Pencil, PlugZap, Plus, RefreshCw, Ruler, ScrollText, Search, Settings2, SlidersHorizontal, Sun, Tags, Trash2, TrendingUp, Truck, UsersRound, Workflow, X } from 'lucide-react';
import {
  getGetActivitiesQueryKey, getGetDashboardSummaryQueryKey, getGetOrderQueryKey, getGetOrdersQueryKey, getGetQualityWorkspaceQueryKey, getGetReportsQueryKey, getGetStockBalancesQueryKey, getGetStockMovementsQueryKey, getGetStockWarehouseSettingsQueryKey, getGetWarehouseStockLocationsQueryKey, getGetWorkOrderCostBreakdownQueryKey, getGetWorkOrderExecutionQueryKey, getGetWorkOrderQueryKey, getGetWorkOrdersQueryKey, getGetTestDataResetPreviewQueryKey,
  useCreateOrder, useCreateQualityControlPlan, useCreateQualityInspection, useCreateWorkOrder, useCreateWorkOrderStockReceipt, useDeleteOrder, useDeleteWorkOrder, useGetActivities, useGetCompanyBranding, useGetDashboardSummary, useGetEmployees, useGetOrder, useGetOrders, useGetQualityWorkspace, useGetStockBalances, useGetStockCards, useGetStockWarehouseSettings, useGetWarehouses, useGetWarehouseStockLocations, useGetWorkOrder, useGetWorkOrderCostBreakdown, useGetWorkOrderExecution, useGetWorkOrders, useGetTestDataResetPreview, useReplaceWorkOrderQualityCheckpoints, useResetTestData, useSeedProductionTestData, useTransitionWorkOrderStatus, useUpdateOrder, useUpdateWorkOrder, useUpdateWorkOrderOperation,
  type QualityWorkspace, type TestDataResetInput, type TestDataResetPreview, type TestDataResetResult, type TestDataSeedResult, type WorkOrderQualityCheckpointInput,
  useGetAccounts, useGetBranches, useGetCompanies, useGetOperationDefinitions, useGetProductionConfiguration, useGetProductionStockOptions, useGetRecipes, useGetWorkCenters,
  type OrderInput, type OrderPriority, type OrderStatus, type WorkOrder, type WorkOrderExecution, type WorkOrderInput, type WorkOrderStatus, type WorkOrderUpdate,
} from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { useSignedInOrganizationContext } from '@/lib/use-signed-in-organization-context';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/status';
import { cn } from '@/lib/utils';
import { IntegrationsSettings } from '@/pages/integrations-settings';
import { WorkOrderCartons } from '@/pages/work-order-cartons';
import { WorkOrderCostingPanel } from '@/components/work-order-costing-panel';
import { criteriaForQualityOperation } from '@/lib/quality-operation-criteria';
import { CheckpointDialog, InspectionDialog, PlanDialog } from './quality-page';
import { DocumentNumberSettingsPanel } from '@/pages/document-number-settings';
import { ExchangeRatesSettingsPanel } from '@/pages/exchange-rates-settings';
import { CompanyBrandingSettingsPanel } from '@/pages/company-branding-settings';
import { ShipmentSettingsPanel } from '@/components/shipment-settings-panel';
import StockUnitsManager from '@/pages/stock-units-manager';
import { UsersPermissionsPanel } from '@/pages/users-permissions-panel';
import { CartonLabelSettingsPanel } from '@/pages/carton-label-settings';
import { HourlyWageInfoPanel } from '@/components/hourly-wage-info-panel';
import { AutopilotSettingsPanel, EmailSettingsPanel } from './mail-settings-panels';
import { canEmployeeAccessMenu } from '@/lib/employee-menu-permissions';
import { DatabaseSettingsPanel } from '@/components/database-settings-panel';
import { OperationHistoryPanel } from '@/components/operation-history-panel';
import { useAppTheme } from '@/components/theme-provider';
import { selectedProductionBranchId } from '@/lib/database-environment';
import { DashboardSortableSection, DashboardWidgetPreferencesButton, dashboardWidgets, useDashboardWidgetPreferences } from '@/components/dashboard-widget-preferences';

export function LoadingBlock({ rows = 4 }: { rows?: number }) {
  return <div className="space-y-2.5" data-testid="loading-state">{Array.from({ length: rows }).map((_, i) => <div key={i} className="skeleton h-12 rounded-md" />)}</div>;
}
export function ErrorBlock({ onRetry }: { onRetry: () => void }) {
  return <div className="grid min-h-44 place-items-center rounded-md border border-red-200 bg-red-50/60 p-6 text-center" data-testid="error-state"><CircleAlert className="mb-2 size-6 text-red-600" /><p className="text-sm font-semibold text-red-900">Veriler alınamadı</p><p className="mt-1 text-xs text-red-700">Sunucu bağlantısını kontrol edip tekrar deneyin.</p><Button onClick={onRetry} variant="outline" className="mt-3 h-8 border-red-200 text-xs text-red-700" data-testid="button-retry"><RefreshCw className="size-3.5" /> Tekrar dene</Button></div>;
}
export function EmptyBlock({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return <div className="grid min-h-44 place-items-center rounded-md border border-dashed border-border bg-card p-7 text-center" data-testid="empty-state"><PackageOpen className="mb-2 size-7 text-slate-400" /><p className="text-sm font-semibold">{title}</p><p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{detail}</p>{action ? <div className="mt-3">{action}</div> : null}</div>;
}
function money(value: number) {
  return `${new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} TL`;
}
function PageHeader({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <div className="mb-4 flex flex-col justify-between gap-3 md:flex-row md:items-end"><div><div className="flex items-center gap-2"><p className="text-sm font-bold text-[#18324c]">{title}</p><span className="text-[10px] text-muted-foreground">{description}</span></div><p className="mt-0.5 text-[10px] font-medium text-slate-400">{eyebrow}</p></div>{action}</div>;
}
function Panel({ children, className, ...props }: { children: ReactNode; className?: string; 'data-testid'?: string }) { return <section className={cn('legacy-panel', className)} {...props}>{children}</section>; }
function date(value?: string | null, options?: Intl.DateTimeFormatOptions) { return value ? new Intl.DateTimeFormat('tr-TR', options ?? { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(value)) : '—'; }
function shortDate(value?: string | null) { return date(value, { day: '2-digit', month: '2-digit', year: 'numeric' }); }
function dayOrdinal(value: string) { const [year, month, day] = value.slice(0, 10).split("-").map(Number); return Date.UTC(year, month - 1, day); }
function errorText(error: unknown) { return error instanceof Error ? error.message : 'İşlem sırasında bir hata oluştu.'; }
function PrimaryButton({ children, ...props }: ComponentProps<typeof Button>) { return <Button {...props} className={cn('h-8 rounded-md bg-[#237ca8] px-3 text-xs shadow-sm hover:bg-[#1b678d]', props.className)}>{children}</Button>; }
function PageBanner({ title, kicker, description, action, teal = false }: { title: string; kicker: string; description: string; action?: ReactNode; teal?: boolean }) {
  return <div className={cn('mb-3 flex min-h-[82px] items-center justify-between gap-4 overflow-hidden rounded-xl px-4 py-3 text-white shadow-sm md:px-5', teal ? 'legacy-banner-teal' : 'legacy-banner')}><div><p className="text-[9px] font-bold uppercase tracking-[.18em] text-cyan-100">{kicker}</p><h1 className="mt-1 text-xl font-bold tracking-tight">{title}</h1><p className="mt-1 text-[11px] text-white/75">{description}</p></div>{action}</div>;
}

const dashboardWorkspaces = [
  {
    key: 'main',
    href: '/',
    number: '01',
    eyebrow: 'ÜRETİM YÖNETİMİ',
    title: 'Ana Panel',
    description: 'Sipariş, planlama, stok ve iş emirleri.',
    action: 'Ana panele geç',
    icon: Factory,
    accent: '#73c9e7',
  },
  {
    key: 'accounting',
    href: '/accounting/',
    number: '02',
    eyebrow: 'FİNANS & MUHASEBE',
    title: 'Muhasebe',
    description: 'Faturalar, hesaplar ve finansal kayıtlar.',
    action: 'Muhasebeye geç',
    icon: ScrollText,
    accent: '#72d3b4',
  },
  {
    key: 'quality',
    href: '/quality-control-center/',
    number: '03',
    eyebrow: 'KALİTE GÜVENCESİ',
    title: 'Kalite Kontrol',
    description: 'Kontroller, numuneler ve kalite onayları.',
    action: 'Kalite alanına geç',
    icon: ClipboardList,
    accent: '#c3a8f2',
  },
  {
    key: 'barcode',
    href: '/barkod-yonetimi/',
    number: '04',
    eyebrow: 'STOK & BARKOD',
    title: 'Barkod Yönetimi',
    description: 'Barkod okutma, etiket basımı ve stok sayımı.',
    action: 'Barkod paneline geç',
    icon: Barcode,
    accent: '#f3c86a',
  },
];

function DashboardWorkspaceLinks() {
  return <section
    aria-labelledby="dashboard-workspaces-heading"
    className="relative isolate overflow-hidden rounded-2xl border border-[#234057] bg-[linear-gradient(125deg,#091625_0%,#12253a_62%,#102f46_100%)] p-4 text-white shadow-lg sm:p-5"
    data-testid="panel-dashboard-workspaces"
  >
    <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full border border-white/[.06]" />
    <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 left-1/3 size-64 rounded-full border border-white/[.05]" />
    <div className="relative">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-cyan-200/80">BAĞLANTILI ÇALIŞMA ALANLARI</p>
          <h2 id="dashboard-workspaces-heading" className="mt-1 text-lg font-semibold tracking-tight text-white sm:text-xl">İhtiyacınız olan alana geçin</h2>
          <p className="mt-1 text-[11px] text-slate-300">Üretim, muhasebe, kalite ve barkod süreçlerine tek oturumdan erişin.</p>
        </div>
        <span className="hidden items-center gap-2 rounded-full border border-emerald-200/15 bg-emerald-200/[.06] px-3 py-1.5 text-[10px] font-medium text-emerald-100/85 sm:inline-flex">
          <span className="size-1.5 rounded-full bg-emerald-300" />
          Oturum açık
        </span>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {dashboardWorkspaces.map((workspace) => {
          const Icon = workspace.icon;
          return <a
            key={workspace.key}
            href={workspace.href}
            aria-label={`${workspace.title}: ${workspace.action}`}
            className="group relative flex min-h-[154px] flex-col overflow-hidden rounded-xl border border-white/10 bg-white/[.045] p-4 text-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-white/[.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b1a2b]"
            data-testid={`workspace-link-${workspace.key}`}
          >
            <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[2px] opacity-80" style={{ backgroundColor: workspace.accent }} />
            <div className="flex items-center justify-between gap-3">
              <span className="grid size-10 place-items-center rounded-xl border border-white/10 bg-white/[.06]" style={{ color: workspace.accent }}>
                <Icon className="size-5" strokeWidth={1.8} />
              </span>
              <span className="flex items-center gap-2 font-mono text-[9px] tracking-[.14em] text-slate-400">
                {workspace.number} · {workspace.eyebrow}
                <ArrowUpRight className="size-4 text-slate-400 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-white" />
              </span>
            </div>
            <h3 className="mt-3 text-base font-semibold tracking-tight text-white">{workspace.title}</h3>
            <p className="mt-1 text-[11px] leading-5 text-slate-300">{workspace.description}</p>
            <span className="mt-auto flex items-center justify-between pt-3 text-[10px] font-semibold text-slate-200">
              {workspace.action}
              <span aria-hidden="true" className="text-base" style={{ color: workspace.accent }}>→</span>
            </span>
          </a>;
        })}
      </div>
    </div>
  </section>;
}

export function DashboardPage({ showCommercial = true, showPlanning = true, showStock = true, showWorkOrders = true }: { showCommercial?: boolean; showPlanning?: boolean; showStock?: boolean; showWorkOrders?: boolean }) {
  const { isDark, toggleTheme } = useAppTheme();
  const widgetPreferences = useDashboardWidgetPreferences();
  const availableWidgets = useMemo(() => dashboardWidgets.filter((widget) =>
    widget.area === 'commercial' ? showCommercial : widget.area === 'stock' ? showStock : showWorkOrders,
  ), [showCommercial, showStock, showWorkOrders]);
  const visibleWidgets = widgetPreferences.visibleIds;
  const organization = useSignedInOrganizationContext();
  const summary = useGetDashboardSummary();
  const activities = useGetActivities({ limit: 8 }, { query: { enabled: showCommercial || showWorkOrders, queryKey: getGetActivitiesQueryKey({ limit: 8 }) } });
  const orders = useGetOrders(undefined, { query: { enabled: showCommercial, queryKey: getGetOrdersQueryKey() } });
  const workOrders = useGetWorkOrders(undefined, { query: { enabled: showWorkOrders, queryKey: getGetWorkOrdersQueryKey() } });
  const stockBalances = useGetStockBalances(undefined, { query: { enabled: showStock, queryKey: getGetStockBalancesQueryKey() } });
  const production = summary.data?.weeklyProduction ?? [];
  const max = Math.max(...production.map((item) => Math.max(item.planned, item.produced)), 1);
  const now = new Date();
  const todayOrdinal = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const overdueOrders = showCommercial
    ? (orders.data ?? [])
        .filter((order) => !["shipped", "cancelled"].includes(order.status) && dayOrdinal(order.dueDate) < todayOrdinal)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .slice(0, 4)
    : [];
  const activeWorkOrders = showWorkOrders
    ? (workOrders.data ?? [])
        .filter((workOrder) => ["planned", "in_progress", "paused"].includes(workOrder.status))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .slice(0, 5)
    : [];
  const criticalBalances = showStock
    ? (stockBalances.data ?? []).filter((balance) => balance.minimumQuantity > 0 && balance.quantity <= balance.minimumQuantity)
    : [];
  const visibleActivities = (activities.data ?? []).filter((item) =>
    item.entityType === "order" ? showCommercial : showWorkOrders,
  );
  const totalPlanned = production.reduce((total, item) => total + item.planned, 0);
  const totalProduced = production.reduce((total, item) => total + item.produced, 0);
  const number = (value: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format(value);
  const quantity = (value: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 4 }).format(value);
  const tiles = [
    ...(showCommercial ? [
      { id: "active-orders", label: "Aktif sipariş", value: summary.data?.activeOrders ?? 0, caption: "Takipteki siparişler", color: "#176f72", href: "/orders", icon: <ClipboardList className="size-4" /> },
      { id: "overdue-orders-count", label: "Geciken sipariş", value: summary.data?.overdueOrders ?? 0, caption: "Termin tarihi geçmiş", color: "#b45434", href: "/orders", icon: <CircleAlert className="size-4" /> },
    ] : []),
    ...(showWorkOrders ? [
      { id: "active-work-orders", label: "Açık iş emri", value: summary.data?.activeWorkOrders ?? 0, caption: "Üretim akışında", color: "#9a6b21", href: "/work-orders", icon: <Factory className="size-4" /> },
      { id: "completed-month", label: "Bu ay tamamlanan", value: summary.data?.completedThisMonth ?? 0, caption: "Tamamlanan iş emirleri", color: "#34785c", href: "/work-orders", icon: <CheckCircle2 className="size-4" /> },
    ] : []),
  ].filter((tile) => visibleWidgets.has(tile.id));
  return <div className="animate-rise grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_220px]">
    <div className="min-w-0 space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-sm sm:px-5">
      <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground"><Factory className="size-5" /></span><div><p className="text-sm font-bold tracking-tight text-foreground">Üretim Yönetimi</p><p className="text-[10px] text-muted-foreground">Üretim çalışma alanı</p></div></div>
      <div className="flex flex-wrap items-center gap-2"><span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-2 text-[11px] font-medium text-muted-foreground"><CalendarClock className="size-3.5 text-primary" />{new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "long", year: "numeric" }).format(new Date())}</span><button type="button" onClick={toggleTheme} className="grid size-9 place-items-center rounded-lg border border-border bg-card text-foreground transition hover:bg-accent" aria-label={isDark ? "Açık temaya geç" : "Koyu temaya geç"} title={isDark ? "Açık tema" : "Koyu tema"} data-testid="button-toggle-theme">{isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}</button><Link href={showCommercial ? "/orders" : showWorkOrders ? "/work-orders" : showPlanning ? "/planning" : "/dashboard"} className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3.5 text-[11px] font-semibold text-primary-foreground transition hover:opacity-90" data-testid="link-dashboard-orders"><ClipboardList className="size-3.5" />{showCommercial ? "Siparişleri incele" : showWorkOrders ? "İş emirlerini incele" : showPlanning ? "Planlamayı aç" : "Dashboard"}<ArrowUpRight className="size-3.5" /></Link></div>
    </header>
    <DashboardWorkspaceLinks />
    <section className="flex flex-wrap items-end justify-between gap-3 px-1"><div><p className="eyebrow">OPERASYON ÖZETİ</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Günün üretim görünümü</h1><p className="mt-1 text-xs text-muted-foreground">Sipariş, üretim planı ve mevcut stok için tek bakış.</p></div><div className="flex items-center gap-3">{showPlanning || showWorkOrders ? <Link href={showPlanning ? "/planning" : "/work-orders"} className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary" data-testid="link-dashboard-planning">{showPlanning ? "Planlamayı aç" : "İş emirlerini aç"} <ArrowUpRight className="size-3.5" /></Link> : null}<DashboardWidgetPreferencesButton enabledIds={widgetPreferences.enabledIds} orderIds={widgetPreferences.orderIds} allowedWidgets={availableWidgets} ready={widgetPreferences.ready} storageWarning={widgetPreferences.storageWarning} onSave={widgetPreferences.save} /></div></section>
    <div className="grid grid-cols-1 items-start gap-x-4 gap-y-3 xl:grid-cols-2" data-testid="dashboard-sortable-panels">
    {summary.isLoading ? <DashboardSortableSection id="summary-metrics" label="Operasyon özeti" orderIds={widgetPreferences.orderIds} ready={widgetPreferences.ready} onMove={widgetPreferences.move} className="xl:col-span-2"><LoadingBlock rows={2} /></DashboardSortableSection> : summary.isError ? <DashboardSortableSection id="summary-metrics" label="Operasyon özeti" orderIds={widgetPreferences.orderIds} ready={widgetPreferences.ready} onMove={widgetPreferences.move} className="xl:col-span-2"><ErrorBlock onRetry={() => void summary.refetch()} /></DashboardSortableSection> : tiles.length ? <DashboardSortableSection id="summary-metrics" label="Operasyon özeti" orderIds={widgetPreferences.orderIds} ready={widgetPreferences.ready} onMove={widgetPreferences.move} className="xl:col-span-2"><section className={cn("grid gap-3", tiles.length === 4 ? "sm:grid-cols-2 xl:grid-cols-4" : tiles.length === 3 ? "sm:grid-cols-2 xl:grid-cols-3" : "sm:grid-cols-2")} aria-label="Operasyon göstergeleri">
      {tiles.map((tile) => <Link href={tile.href} key={tile.label} className="group relative overflow-hidden rounded-xl border border-border bg-card p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-primary/50" data-testid={`card-stat-${tile.label}`}><span className="absolute -bottom-7 -right-6 size-20 rounded-full bg-muted" /><div className="relative flex items-center justify-between gap-2"><p className="text-[11px] font-semibold text-muted-foreground">{tile.label}</p><span style={{ color: tile.color }}>{tile.icon}</span></div><p className="relative mt-3 font-serif text-3xl font-semibold tracking-tight" style={{ color: tile.color }}>{tile.value}</p><div className="relative mt-2 flex items-center justify-between"><p className="text-[10px] text-muted-foreground">{tile.caption}</p><ArrowUpRight className="size-3.5 text-muted-foreground opacity-0 transition group-hover:opacity-100" /></div></Link>)}
    </section></DashboardSortableSection> : null}
    {showCommercial && visibleWidgets.has('overdue-orders') ? <DashboardSortableSection id="overdue-orders" label="Öncelikli takip" orderIds={widgetPreferences.orderIds} ready={widgetPreferences.ready} onMove={widgetPreferences.move} className="xl:col-span-2"><Panel className="overflow-hidden border-[#efd4c6]"><div className="grid md:grid-cols-[220px_minmax(0,1fr)]"><div className="flex flex-col justify-center border-b border-[#f3dfd4] bg-gradient-to-br from-[#fff1e9] to-[#fffaf6] p-4 md:border-b-0 md:border-r"><p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#9c5b43]">Öncelikli takip</p><h2 className="mt-1 text-lg font-semibold leading-tight text-[#172f3b]">Geciken siparişler</h2><p className="mt-1 text-[10px] text-[#9c5b43]">{summary.data?.overdueOrders ?? 0} sipariş termin tarihini geçti</p></div><div className="grid sm:grid-cols-2">
      {orders.isLoading ? <div className="p-4"><LoadingBlock rows={2} /></div> : orders.isError ? <div className="p-4"><ErrorBlock onRetry={() => void orders.refetch()} /></div> : overdueOrders.length ? overdueOrders.map((order, index) => {
        const lateDays = Math.max(1, Math.floor((todayOrdinal - dayOrdinal(order.dueDate)) / 86400000));
        return <Link href={`/orders/${order.id}`} key={order.id} className={cn("flex min-w-0 flex-col justify-center gap-2 p-4 transition hover:bg-[#fffaf6]", index > 0 && "border-t border-[#e0e7e2] sm:border-l sm:border-t-0")} data-testid={`dashboard-overdue-order-${order.id}`}><div className="flex items-center justify-between gap-2"><span className="truncate text-[11px] font-bold text-[#213b42]">{order.orderNumber}</span><span className="shrink-0 rounded-full bg-[#ffebe2] px-2 py-1 text-[9px] font-bold text-[#9c452e]">{lateDays} gün gecikme</span></div><div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground"><span className="truncate">{order.customerName} · {order.productName}</span><span className="shrink-0">{date(order.dueDate, { day: "2-digit", month: "short" })}</span></div></Link>;
      }) : <div className="flex items-center gap-2 p-4 text-xs font-medium text-emerald-800 sm:col-span-2"><CheckCircle2 className="size-4 shrink-0" />Geciken sipariş bulunmuyor.</div>}
    </div></div></Panel></DashboardSortableSection> : null}
    {showStock && visibleWidgets.has('stock-alerts') ? <DashboardSortableSection id="stock-alerts" label="Minimum seviyedeki stoklar" orderIds={widgetPreferences.orderIds} ready={widgetPreferences.ready} onMove={widgetPreferences.move} className="xl:col-span-2"><Panel className="overflow-hidden" data-testid="panel-dashboard-stock"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#edf0eb] px-4 py-3.5"><div><div className="flex items-center gap-2"><h2 className="text-sm font-semibold tracking-tight text-[#172f3b]">Minimum seviyedeki stoklar</h2>{!stockBalances.isLoading && !stockBalances.isError ? <span className="rounded-full bg-[#fff0e8] px-2 py-0.5 text-[9px] font-bold text-[#9c5b43]" data-testid="text-stock-alert-count">{criticalBalances.length}</span> : null}</div><p className="mt-1 text-[10px] text-muted-foreground">Gerçek depo bakiyesi · minimumu sıfırdan büyük ve bakiye eşiğe eşit / altında</p></div><Link href="/stock" className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary" data-testid="link-dashboard-stock">Stokları aç <ArrowUpRight className="size-3" /></Link></div>
      {stockBalances.isLoading ? <div className="p-4"><LoadingBlock rows={3} /></div> : stockBalances.isError ? <div className="p-4"><ErrorBlock onRetry={() => void stockBalances.refetch()} /></div> : criticalBalances.length ? <div className="divide-y divide-[#edf0eb]">
        {criticalBalances.slice(0, 6).map((balance) => <div key={`${balance.stockCardId}:${balance.warehouseId}`} className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(120px,.8fr)_minmax(120px,.8fr)_auto] sm:items-center" data-testid={`row-stock-alert-${balance.stockCardId}-${balance.warehouseId}`}><div className="min-w-0"><p className="truncate text-[11px] font-semibold text-[#213b42]">{balance.stockName}</p><p className="mt-0.5 text-[9px] text-muted-foreground">{balance.stockCode} · {balance.warehouseName}</p></div><p className="text-[10px] text-muted-foreground">Bakiye <strong className="ml-1 font-semibold text-[#213b42]">{quantity(balance.quantity)} {balance.mainUnit}</strong></p><p className="text-[10px] text-muted-foreground">Minimum <strong className="ml-1 font-semibold text-[#213b42]">{quantity(balance.minimumQuantity)} {balance.mainUnit}</strong></p><span className="w-fit rounded-full bg-[#fff0e8] px-2 py-1 text-[9px] font-bold text-[#9c452e]">{balance.quantity < balance.minimumQuantity ? "Minimumun altında" : "Minimum seviyesinde"}</span></div>)}
        {criticalBalances.length > 6 ? <div className="border-t border-[#edf0eb] px-4 py-2 text-[10px] text-muted-foreground">İlk 6 kayıt gösteriliyor · toplam {criticalBalances.length} kritik bakiye</div> : null}
      </div> : <div className="flex items-center gap-2 p-4 text-xs font-medium text-emerald-800" data-testid="empty-stock-alerts"><CheckCircle2 className="size-4 shrink-0" />Minimum miktarı tanımlı stoklarda kritik bakiye yok.</div>}
    </Panel></DashboardSortableSection> : null}
    {showWorkOrders && visibleWidgets.has('weekly-production') ? <DashboardSortableSection id="weekly-production" label="Haftalık üretim" orderIds={widgetPreferences.orderIds} ready={widgetPreferences.ready} onMove={widgetPreferences.move}><Panel className="h-full overflow-hidden"><div className="flex items-center justify-between border-b border-[#edf0eb] px-4 py-3.5"><div><h2 className="text-sm font-semibold tracking-tight text-[#172f3b]">Haftalık üretim</h2><p className="mt-1 text-[10px] text-muted-foreground">Planlanan ve üretilen adet karşılaştırması</p></div><TrendingUp className="size-4 text-[#187b70]" /></div><div className="p-4">
        {summary.isLoading ? <Skeleton className="h-48 w-full" /> : production.length === 0 ? <EmptyBlock title="Üretim verisi yok" detail="İş emirleri oluşturulduğunda haftalık plan ve ilerleme görünümü burada oluşur." /> : <>
          <p className="mb-3 text-[10px] text-muted-foreground">Tamamlanan miktar, iş emirlerindeki ilerleme yüzdesinden tahmin edilir; gerçekleşen üretim kaydı değildir.</p>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><p className="font-serif text-2xl font-semibold tracking-tight text-[#172f3b]">{number(totalProduced)}<span className="ml-1 text-xs font-medium text-muted-foreground">tahmini / {number(totalPlanned)} planlanan adet</span></p><p className="flex items-center gap-1 text-[10px] text-[#95543f]"><TrendingUp className="size-3.5" />{number(Math.max(0, totalPlanned - totalProduced))} adet tahmini fark</p></div>
          <div className="flex h-40 items-end gap-2 border-b border-[#e0e7e2] bg-[repeating-linear-gradient(to_bottom,transparent_0,transparent_38px,#edf1ed_39px)] sm:gap-3" role="img" aria-label={`Haftalık iş emri ilerleme tahmini: ${number(totalProduced)} adet tahmini tamamlanmış, ${number(totalPlanned)} adet planlanmış`} data-testid="chart-weekly-production">
            {production.map((item) => <div key={item.day} className="flex h-full flex-1 flex-col items-center justify-end gap-2"><div className="flex h-[calc(100%-22px)] w-full items-end justify-center gap-1"><span className="w-2/5 max-w-6 rounded-t bg-[#d8e3dd] transition-[height] duration-300" style={{ height: `${item.planned / max * 100}%` }} title={`Planlanan ${item.planned}`} /><span className="w-2/5 max-w-6 rounded-t bg-[#218c7b] transition-[height] duration-300" style={{ height: `${item.produced / max * 100}%` }} title={`İlerleme yüzdesinden tahmini ${item.produced}`} /></div><span className="pb-2 text-[9px] text-muted-foreground">{item.day}</span></div>)}
          </div><div className="mt-3 flex gap-4 text-[10px] text-muted-foreground"><span className="flex items-center gap-1.5"><i className="size-2 rounded-sm bg-[#d8e3dd]" /> Planlanan</span><span className="flex items-center gap-1.5"><i className="size-2 rounded-sm bg-[#218c7b]" /> İlerlemeye göre tahmini tamamlanan</span></div>
        </>}
      </div></Panel></DashboardSortableSection> : null}
      {showWorkOrders && visibleWidgets.has('recent-activity') ? <DashboardSortableSection id="recent-activity" label="Son hareketler" orderIds={widgetPreferences.orderIds} ready={widgetPreferences.ready} onMove={widgetPreferences.move}><Panel className="h-full overflow-hidden"><div className="flex items-center justify-between border-b border-[#edf0eb] px-4 py-3.5"><div><h2 className="text-sm font-semibold tracking-tight text-[#172f3b]">Son hareketler</h2><p className="mt-1 text-[10px] text-muted-foreground">Erişim kapsamındaki sipariş ve iş emri akışı</p></div><Clock3 className="size-4 text-[#62817c]" /></div>
        {activities.isLoading ? <div className="p-4"><LoadingBlock rows={4} /></div> : activities.isError ? <div className="p-4"><ErrorBlock onRetry={() => void activities.refetch()} /></div> : visibleActivities.length ? <div className="divide-y divide-[#edf0eb] px-4">{visibleActivities.map((item) => <div className="grid grid-cols-[28px_minmax(0,1fr)_auto] gap-2.5 py-3" key={item.id} data-testid={`activity-${item.id}`}><span className="grid size-7 place-items-center rounded-lg bg-[#e1f1eb] text-[#187b70]">{item.entityType === "order" ? <ClipboardList className="size-3.5" /> : <Factory className="size-3.5" />}</span><div className="min-w-0"><p className="truncate text-[11px] font-semibold">{item.title}</p><p className="mt-0.5 truncate text-[10px] text-muted-foreground">{item.details}</p></div><time className="pt-0.5 text-[9px] text-muted-foreground">{date(item.occurredAt, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</time></div>)}</div> : <div className="p-4"><EmptyBlock title="Akış boş" detail="Yeni sipariş ve iş emri hareketleri burada listelenecek." /></div>}
      </Panel></DashboardSortableSection> : null}
    {showWorkOrders && visibleWidgets.has('open-work-orders') ? <DashboardSortableSection id="open-work-orders" label="Açık iş emirleri" orderIds={widgetPreferences.orderIds} ready={widgetPreferences.ready} onMove={widgetPreferences.move} className="xl:col-span-2"><Panel className="overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#edf0eb] px-4 py-3.5"><div><h2 className="text-sm font-semibold tracking-tight text-[#172f3b]">Açık iş emirleri</h2><p className="mt-1 text-[10px] text-muted-foreground">İş emri durumu ve atanmış istasyon · fiziksel makine durumu değildir</p></div><Link href="/work-orders" className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary" data-testid="link-dashboard-work-orders">Tüm iş emirleri <ArrowUpRight className="size-3" /></Link></div>
      {workOrders.isLoading ? <div className="p-4"><LoadingBlock rows={3} /></div> : workOrders.isError ? <div className="p-4"><ErrorBlock onRetry={() => void workOrders.refetch()} /></div> : activeWorkOrders.length ? <div className="grid gap-px bg-[#edf0eb] sm:grid-cols-2 xl:grid-cols-3">{activeWorkOrders.map((workOrder) => {
        const statusLabel = workOrder.status === "in_progress" ? "Üretimde" : workOrder.status === "paused" ? "Duraklatıldı" : "Planlandı";
        const statusClass = workOrder.status === "in_progress" ? "bg-[#e1f1eb] text-[#187b70]" : workOrder.status === "paused" ? "bg-[#fff0e8] text-[#a34b34]" : "bg-[#eef2f0] text-[#526865]";
        return <Link href={`/work-orders/${workOrder.id}`} key={workOrder.id} className="bg-card p-3.5 transition hover:bg-[#fbfcf9]" data-testid={`dashboard-work-order-${workOrder.id}`}><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-[10px] font-bold text-[#536a67]">{workOrder.workOrderNumber}</p><p className="mt-1 truncate text-xs font-semibold">{workOrder.productName}</p></div><span className={cn("shrink-0 rounded-full px-2 py-1 text-[9px] font-semibold", statusClass)}>{statusLabel}</span></div><div className="mt-2 flex justify-between gap-2 text-[10px] text-muted-foreground"><span className="truncate">{workOrder.station || "İstasyon atanmamış"}</span><span className="shrink-0">{number(workOrder.progress)}%</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#e7ece8]"><div className="h-full rounded-full bg-[#218c7b] transition-[width]" style={{ width: `${Math.min(100, Math.max(0, workOrder.progress))}%` }} /></div></Link>;
      })}</div> : <div className="p-4"><EmptyBlock title="Açık iş emri yok" detail="Yeni üretim işleri açıldığında güncel durumları burada görünür." /></div>}
    </Panel></DashboardSortableSection> : null}
    </div>
    <Panel className="flex flex-wrap items-start gap-3 border-dashed bg-[#f8faf7] p-3.5" data-testid="panel-dashboard-measurement-scope"><CircleAlert className="mt-0.5 size-4 shrink-0 text-[#8c7a4a]" /><div><p className="text-[11px] font-semibold text-[#344d4c]">Ölçüm kapsamı</p><p className="mt-1 text-[10px] leading-5 text-muted-foreground">Bu özet sipariş, iş emri, haftalık plan/üretim ve yetkiniz varsa stok bakiyesi verilerini kullanır. OEE, duruş nedenleri, fire oranı, bakım takvimi ve vardiya karşılaştırması sistemde ölçülmediğinden burada gösterilmez.</p></div></Panel>
    </div>
  </div>;
}

type OrderFormValue = { orderNumber: string; branchId: string; customerName: string; customerAccountId: string; stockCardId: string; productName: string; quantity: string; dueDate: string; priority: OrderPriority; notes: string; status?: OrderStatus };
const emptyOrder: OrderFormValue = { orderNumber: '', branchId: '', customerName: '', customerAccountId: '', stockCardId: '', productName: '', quantity: '1', dueDate: '', priority: 'normal', notes: '' };
function OrderForm({ initial, onSubmit, pending, serverError }: { initial?: Partial<OrderFormValue>; onSubmit: (value: OrderFormValue) => void; pending: boolean; serverError?: string }) {
  const accounts = useGetAccounts({ type: 'customer' });
  const stockCards = useGetStockCards();
  const branches = useGetBranches();
  const context = useSignedInOrganizationContext();
  const customers = accounts.data?.filter((account) => account.active && account.type === 'customer') ?? [];
  const eligibleStockCards = stockCards.data?.filter((card) => !card.trackingMode || card.trackingMode === 'none') ?? [];
  const [value, setValue] = useState<OrderFormValue>({
    ...emptyOrder,
    ...initial,
    branchId: initial ? initial.branchId ?? '' : selectedProductionBranchId() ?? '',
  });
  const set = (key: keyof OrderFormValue, next: string) => setValue((current) => ({ ...current, [key]: next }));
  useEffect(() => {
    if (initial || !context.data || context.data.isOwner) return;
    setValue((current) => ({ ...current, branchId: context.data!.branchId ?? '' }));
  }, [context.data, initial]);
  const activeBranches = branches.data?.filter((branch) => branch.status === 'active') ?? [];
  return <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); onSubmit(value); }} data-testid="form-order">
    <div className="grid gap-3 sm:grid-cols-2">
      {initial ? <label><span className="control-label">Sipariş no</span><Input required value={value.orderNumber} onChange={(e) => set('orderNumber', e.target.value)} placeholder="20261001-0001" data-testid="input-order-number" /></label> : <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-[10px] leading-5 text-sky-900">Sipariş numarası kayıt sırasında otomatik atanır.</p>}
      <label><span className="control-label">Termin tarihi</span><Input required type="date" value={value.dueDate.slice(0, 10)} onChange={(e) => set('dueDate', e.target.value)} data-testid="input-order-due-date" /></label>
    </div>
    <label>
      <span className="control-label">Şube <span className="text-red-600">*</span></span>
      <select
        required
        disabled={Boolean(initial) || branches.isLoading || (Boolean(context.data) && !context.data?.isOwner)}
        className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs disabled:opacity-70"
        value={value.branchId}
        onChange={(event) => set('branchId', event.target.value)}
        data-testid="select-order-branch"
      >
        <option value="">Siparişin şubesini seçin</option>
        {value.branchId && !branches.data?.some((branch) => branch.id === value.branchId) ? <option value={value.branchId}>Mevcut şube</option> : null}
        {activeBranches.map((branch) => <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>)}
      </select>
      {branches.isLoading ? <span className="mt-1 block text-[10px] text-muted-foreground">Şubeler yükleniyor…</span> : null}
      {branches.isError ? <span className="mt-1 block text-[10px] text-red-700" role="alert">Şube listesi alınamadı. Sipariş kaydedilemez. <button type="button" className="font-semibold underline" onClick={() => void branches.refetch()}>Tekrar dene</button></span> : null}
      {!branches.isLoading && !branches.isError && activeBranches.length === 0 ? <span className="mt-1 block text-[10px] text-red-700" role="alert">Sipariş oluşturmak için önce aktif bir şube tanımlayın.</span> : null}
      {initial ? <span className="mt-1 block text-[10px] text-muted-foreground">Kayıtlı siparişlerin şube kapsamı düzenleme sırasında değiştirilemez.</span> : null}
    </label>
    <div className="grid gap-3 sm:grid-cols-2">
      <label>
        <span className="control-label">Cari hesap</span>
        <select
          className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
          value={value.customerAccountId}
          onChange={(event) => {
            const accountId = event.target.value;
            const account = customers.find((item) => item.id === accountId);
            setValue((current) => ({
              ...current,
              customerAccountId: accountId,
              customerName: account?.name ?? current.customerName,
            }));
          }}
          data-testid="select-order-customer-account"
        >
          <option value="">Cari hesaba bağlamadan devam et</option>
          {accounts.data?.find((account) => account.id === value.customerAccountId && !account.active) ? <option value={value.customerAccountId} disabled>{accounts.data.find((account) => account.id === value.customerAccountId)?.name} · Pasif hesap</option> : null}
          {customers.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
        </select>
        {accounts.isLoading ? <span className="mt-1 block text-[10px] text-muted-foreground">Cari hesaplar yükleniyor…</span> : null}
        {accounts.isError ? <span className="mt-1 block text-[10px] text-red-700" role="alert" data-testid="text-order-accounts-error">Cari hesaplar alınamadı. Siparişinizi serbest müşteri adıyla kaydedebilir veya <button type="button" className="font-semibold underline" onClick={() => void accounts.refetch()} data-testid="button-retry-order-accounts">tekrar deneyebilirsiniz</button>.</span> : null}
        {!accounts.isLoading && !accounts.isError && customers.length === 0 ? <Link href="/accounts" className="mt-1 block text-[10px] font-semibold text-primary underline">Önce bir müşteri cari hesabı oluşturun</Link> : null}
      </label>
      <label><span className="control-label">Müşteri adı</span><Input required value={value.customerName} disabled={Boolean(value.customerAccountId)} onChange={(e) => set('customerName', e.target.value)} placeholder="Müşteri adı" data-testid="input-order-customer" /></label>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label><span className="control-label">Ürün</span><Input required value={value.productName} onChange={(e) => set('productName', e.target.value)} placeholder="Ürün adı" data-testid="input-order-product" /></label>
      <label><span className="control-label">Miktar</span><Input required min="1" type="number" value={value.quantity} onChange={(e) => set('quantity', e.target.value)} data-testid="input-order-quantity" /></label>
    </div>
    <label><span className="control-label">Ürün stok kartı <span className="font-normal normal-case tracking-normal">(opsiyonel)</span></span><select className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" value={value.stockCardId} onChange={(event) => set('stockCardId', event.target.value)} data-testid="select-order-stock-card"><option value="">Stok kartı bağlantısı olmadan devam et</option>{value.stockCardId && !eligibleStockCards.some((card) => card.id === value.stockCardId) ? <option value={value.stockCardId} disabled>Mevcut bağlantı · lot/seri takibi nedeniyle düzenlenemez</option> : null}{eligibleStockCards.map((card) => <option key={card.id} value={card.id}>{card.code} · {card.name} · {card.mainUnit}</option>)}</select><span className="mt-1 block text-[10px] text-muted-foreground">Sevkiyatla stok çıkışı yapılacaksa ürünü stok kartına bağlayın. Lot ve seri takibi olan kartlar kullanılamaz.</span>{stockCards.isError ? <span className="mt-1 block text-[10px] text-red-700" role="alert">Stok kartları yüklenemedi. Bağlantısız sipariş kaydedebilirsiniz.</span> : null}</label>
    <label><span className="control-label">Öncelik</span><select className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" value={value.priority} onChange={(e) => set('priority', e.target.value as OrderPriority)} data-testid="select-order-priority"><option value="low">Düşük</option><option value="normal">Normal</option><option value="high">Yüksek</option><option value="urgent">Acil</option></select></label>
    <label><span className="control-label">Notlar</span><Textarea value={value.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Üretim ekibi için kısa not..." data-testid="input-order-notes" /></label>
    {serverError ? <p className="text-xs text-red-600" role="alert" data-testid="text-form-error">{serverError}</p> : null}
    <DialogFooter><PrimaryButton type="submit" disabled={pending || !value.customerName.trim() || !value.branchId || branches.isLoading || branches.isError || activeBranches.length === 0} data-testid="button-save-order">{pending ? 'Kaydediliyor...' : 'Siparişi kaydet'}</PrimaryButton></DialogFooter>
  </form>;
}

export function OrdersPage() {
  const [search, setSearch] = useState(''); const [status, setStatus] = useState('all'); const [dialog, setDialog] = useState(false); const [, setLocation] = useLocation(); const queryClient = useQueryClient();
  const params = useMemo(() => ({ search: search || undefined, status: status === 'all' ? undefined : status as OrderStatus }), [search, status]); const orders = useGetOrders(params); const branches = useGetBranches(); const create = useCreateOrder();
  const branchNameById = new Map((branches.data ?? []).map((branch) => [branch.id, `${branch.code} · ${branch.name}`]));
  const save = (value: OrderFormValue) => { const body: OrderInput = { customerName: value.customerName, branchId: value.branchId, customerAccountId: value.customerAccountId || null, stockCardId: value.stockCardId || null, productName: value.productName, quantity: Number(value.quantity), dueDate: value.dueDate, priority: value.priority, notes: value.notes || null }; create.mutate({ data: body }, { onSuccess: (order) => { void queryClient.invalidateQueries({ queryKey: getGetOrdersQueryKey(params) }); void queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() }); void queryClient.invalidateQueries({ queryKey: getGetActivitiesQueryKey() }); setDialog(false); setLocation(`/orders/${order.id}`); } }); };
  return <div className="animate-rise">
    <PageHeader eyebrow="Müşteri siparişleri ve termin takibi" title="Siparişler" description="Müşteri siparişleri" />
    <PageBanner kicker="Sipariş merkezi" title="Talebi yönetin. Akışı görün." description="Cari, termin, kalem ve tutar tek merkezde." action={<PrimaryButton onClick={() => setDialog(true)} data-testid="button-banner-create-order"><Plus className="size-3.5" /> Yeni sipariş</PrimaryButton>} />
    <Panel>
      <div className="flex flex-wrap gap-2 border-b border-border p-2.5">
        <div className="relative min-w-[220px] flex-1"><Search className="absolute left-2.5 top-2 size-3.5 text-muted-foreground" /><Input className="legacy-input pl-8" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Sipariş no, cari veya ürün ara" data-testid="input-search-orders" /></div>
        <div className="relative"><Filter className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground" /><select className="legacy-input min-w-36 pl-8 pr-6" value={status} onChange={(e) => setStatus(e.target.value)} data-testid="select-filter-order-status"><option value="all">Tüm siparişler</option><option value="new">Yeni</option><option value="planned">Planlandı</option><option value="in_progress">Üretimde</option><option value="ready">Hazır</option><option value="shipped">Sevk edildi</option><option value="cancelled">İptal</option></select></div>
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-border px-2.5 py-2 text-[10px]" aria-label="Sipariş durumuna göre filtrele">
        {[
          { value: 'all', label: 'Tüm siparişler' },
          { value: 'new', label: 'Yeni' },
          { value: 'planned', label: 'Planlandı' },
          { value: 'in_progress', label: 'Üretimde' },
          { value: 'ready', label: 'Hazır' },
          { value: 'shipped', label: 'Sevk edildi' },
          { value: 'cancelled', label: 'İptal' },
        ].map((filter) => <button
          key={filter.value}
          type="button"
          onClick={() => setStatus(filter.value)}
          aria-pressed={status === filter.value}
          data-testid={`button-filter-orders-${filter.value}`}
          className={`shrink-0 rounded-full px-2.5 py-1 font-semibold transition ${status === filter.value ? 'bg-[#237ca8] text-white' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
        >{filter.label}</button>)}
      </div>
      {orders.isLoading ? <div className="p-3"><LoadingBlock /></div> : orders.isError ? <div className="p-3"><ErrorBlock onRetry={() => void orders.refetch()} /></div> : orders.data?.length ? <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-left text-xs">
          <thead className="legacy-table-head"><tr><th className="px-3 py-2.5">Sipariş</th><th className="px-3 py-2.5">Şube</th><th className="px-3 py-2.5">Müşteri</th><th className="px-3 py-2.5">Ürün</th><th className="px-3 py-2.5">Termin</th><th className="px-3 py-2.5">Durum</th><th className="px-3 py-2.5">Öncelik</th><th /></tr></thead>
          <tbody className="divide-y divide-border">{orders.data.map((order) => <tr key={order.id} className="group hover:bg-sky-50/35" data-testid={`row-order-${order.id}`}>
            <td className="px-3 py-3"><Link href={`/orders/${order.id}`} className="font-bold text-primary hover:underline" data-testid={`link-order-${order.id}`}>{order.orderNumber}</Link><p className="mt-0.5 text-[9px] text-muted-foreground">Güncelleme {shortDate(order.updatedAt)}</p></td>
            <td className="px-3 py-3 font-medium">{branchNameById.get(order.branchId ?? '') ?? 'Şube atanmamış'}</td><td className="px-3 py-3 font-medium">{order.customerName}</td><td className="px-3 py-3"><p className="font-medium">{order.productName}</p><p className="mt-0.5 text-[9px] text-muted-foreground">{order.quantity.toLocaleString('tr-TR')} toplam · {order.shippedQuantity.toLocaleString('tr-TR')} sevk · {order.remainingQuantity.toLocaleString('tr-TR')} kalan</p></td><td className="whitespace-nowrap px-3 py-3">{shortDate(order.dueDate)}</td><td className="px-3 py-3"><StatusPill value={order.status} /></td><td className="px-3 py-3"><StatusPill value={order.priority} kind="priority" /></td><td className="px-3 py-3 text-right"><Link href={`/orders/${order.id}`} className="inline-grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted" data-testid={`button-view-order-${order.id}`}><ArrowUpRight className="size-3.5" /></Link></td>
          </tr>)}</tbody>
        </table>
      </div> : <div className="p-3"><EmptyBlock title="Sipariş bulunamadı" detail={search ? 'Arama kriterinizi değiştirip tekrar deneyin.' : 'İlk siparişinizi oluşturarak üretim akışını başlatın.'} action={!search ? <PrimaryButton onClick={() => setDialog(true)} data-testid="button-empty-create-order"><Plus className="size-3.5" /> Sipariş oluştur</PrimaryButton> : undefined} /></div>}
    </Panel>
    <Dialog open={dialog} onOpenChange={setDialog}><DialogContent><DialogHeader><DialogTitle>Yeni sipariş</DialogTitle><DialogDescription>Müşteri talebini üretim planına ekleyin.</DialogDescription></DialogHeader><OrderForm key={dialog ? 'order-create-open' : 'order-create-closed'} onSubmit={save} pending={create.isPending} serverError={create.error ? errorText(create.error) : undefined} /></DialogContent></Dialog>
  </div>;
}

export function OrderDetailPage() {
  const { id = '' } = useParams<{ id: string }>(); const [, setLocation] = useLocation(); const client = useQueryClient(); const [editing, setEditing] = useState(false);
  const query = useGetOrder(id, { query: { queryKey: getGetOrderQueryKey(id), enabled: Boolean(id) } }); const update = useUpdateOrder(); const remove = useDeleteOrder();
  const stockCardsForOrder = useGetStockCards(); const branches = useGetBranches();
  const branchNameById = new Map((branches.data ?? []).map((branch) => [branch.id, `${branch.code} · ${branch.name}`]));
  if (query.isLoading) return <LoadingBlock rows={5} />; if (query.isError || !query.data) return <ErrorBlock onRetry={() => void query.refetch()} />;
  const order = query.data; const initial: OrderFormValue = { orderNumber: order.orderNumber, branchId: order.branchId ?? '', customerName: order.customerName, customerAccountId: order.customerAccountId ?? '', stockCardId: order.stockCardId ?? '', productName: order.productName, quantity: String(order.quantity), dueDate: order.dueDate, priority: order.priority, notes: order.notes ?? '', status: order.status };
  const refresh = () => { void client.invalidateQueries({ queryKey: getGetOrderQueryKey(id) }); void client.invalidateQueries({ queryKey: getGetOrdersQueryKey() }); void client.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() }); void client.invalidateQueries({ queryKey: getGetActivitiesQueryKey() }); };
  const save = (value: OrderFormValue) => update.mutate({ id, data: { orderNumber: value.orderNumber, customerName: value.customerName, customerAccountId: value.customerAccountId || null, stockCardId: value.stockCardId || null, productName: value.productName, quantity: Number(value.quantity), dueDate: value.dueDate, priority: value.priority, notes: value.notes || null } }, { onSuccess: () => { refresh(); setEditing(false); } });
  const changeStatus = (next: OrderStatus) => {
    if (next === 'shipped' && order.remainingQuantity > 0) {
      window.alert('Sipariş, kalan miktarın tamamı sevk edilmeden sevk edildi durumuna alınamaz.');
      return;
    }
    update.mutate({ id, data: { status: next } }, { onSuccess: refresh });
  };
  const destroy = () => { if (window.confirm(`${order.orderNumber} siparişini silmek istediğinize emin misiniz?`)) remove.mutate({ id }, { onSuccess: () => { refresh(); setLocation('/orders'); } }); };
   return <div className="animate-rise"><button onClick={() => setLocation('/orders')} className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground" data-testid="button-back-orders"><ArrowLeft className="size-3.5" /> Siparişlere dön</button><PageHeader eyebrow={order.orderNumber} title={order.productName} description={`${order.customerName} · ${order.quantity.toLocaleString('tr-TR')} adet`} action={<div className="flex gap-2"><Button variant="outline" className="h-8 text-xs" onClick={() => setEditing(true)} data-testid="button-edit-order"><Pencil className="size-3.5" /> Düzenle</Button><Button variant="outline" className="h-8 border-red-200 text-xs text-red-700" onClick={destroy} data-testid="button-delete-order"><Trash2 className="size-3.5" /></Button></div>} /><Panel><div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4"><div><p className="control-label">Sipariş durumu</p><StatusPill value={order.status} /></div><select className="h-8 rounded-md border border-input bg-background px-3 text-xs" value={order.status} onChange={(e) => changeStatus(e.target.value as OrderStatus)} data-testid="select-update-order-status"><option value="new">Yeni</option><option value="planned">Planlandı</option><option value="in_progress">Üretimde</option><option value="ready">Hazır</option><option value="shipped">Sevk edildi</option><option value="cancelled">İptal</option></select></div><div className="grid gap-4 p-4 sm:grid-cols-3">{[['Şube', branchNameById.get(order.branchId ?? '') ?? 'Şube atanmamış'], ['Müşteri', order.customerName], ['Ürün', order.productName], ['Miktar', `${order.quantity.toLocaleString('tr-TR')} adet`], ['Sevk edilen', `${order.shippedQuantity.toLocaleString('tr-TR')} adet`], ['Kalan', `${order.remainingQuantity.toLocaleString('tr-TR')} adet`], ['Termin', date(order.dueDate)], ['Öncelik', order.priority], ['Oluşturulma', date(order.createdAt)]].map(([label, value]) => <div key={label as string}><p className="control-label">{label}</p>{label === 'Öncelik' ? <StatusPill value={value as string} kind="priority" /> : <p className="text-xs font-medium">{value}</p>}</div>)}</div>{order.stockCardId ? <div className="border-t border-border px-4 py-3 text-xs"><span className="text-muted-foreground">Stok kartı bağlantısı:</span> <span className="font-semibold">{stockCardsForOrder.data?.find((card) => card.id === order.stockCardId)?.code ?? order.stockCardId} · {stockCardsForOrder.data?.find((card) => card.id === order.stockCardId)?.name ?? ''}</span></div> : <div className="border-t border-border bg-amber-50/60 px-4 py-3 text-[10px] text-amber-900">Bu eski sipariş henüz stok kartına bağlı değil. Düzenle bölümünden bağlantı ekleyebilir veya ilk sevkiyat sırasında eşleştirebilirsiniz.</div>}{order.notes ? <div className="border-t border-border bg-muted/30 p-4"><p className="control-label">Notlar</p><p className="whitespace-pre-wrap text-xs leading-5">{order.notes}</p></div> : null}</Panel><Panel className="mt-3"><div className="flex items-center gap-2 border-b border-border p-4"><CalendarClock className="size-4 text-sky-600" /><div><p className="text-xs font-semibold">İş emri bağlantısı</p><p className="mt-0.5 text-[10px] text-muted-foreground">Bu siparişten üretim planına iş emri ekleyin.</p></div><Link href="/work-orders" className="ml-auto text-xs font-semibold text-primary" data-testid="link-order-work-orders">İş emirlerine git</Link></div></Panel><Dialog open={editing} onOpenChange={setEditing}><DialogContent><DialogHeader><DialogTitle>Siparişi düzenle</DialogTitle><DialogDescription>{order.orderNumber} bilgilerini güncelleyin.</DialogDescription></DialogHeader><OrderForm initial={initial} onSubmit={save} pending={update.isPending} serverError={update.error ? errorText(update.error) : undefined} /></DialogContent></Dialog></div>;
}

type WorkFormValue = { workOrderNumber: string; orderId: string; productName: string; quantity: string; plannedStart: string; dueDate: string; station: string; stockCardId: string; recipeId: string; companyId: string; branchId: string; workCenterId: string; operatorEmployeeId: string };
const emptyWork: WorkFormValue = { workOrderNumber: '', orderId: '', productName: '', quantity: '1', plannedStart: '', dueDate: '', station: '', stockCardId: '', recipeId: '', companyId: '', branchId: '', workCenterId: '', operatorEmployeeId: '' };
const stationLabel = (station: { code: string; name: string }) => `${station.code} · ${station.name}`;
function WorkOrderForm({ initial, onSubmit, pending, serverError }: { initial?: Partial<WorkFormValue>; onSubmit: (value: WorkFormValue) => void; pending: boolean; serverError?: string }) {
  const orders = useGetOrders();
  const stockCards = useGetProductionStockOptions();
  const recipes = useGetRecipes();
  const productionConfiguration = useGetProductionConfiguration();
  const context = useSignedInOrganizationContext();
  const companies = useGetCompanies();
  const branches = useGetBranches();
  const workCenters = useGetWorkCenters();
  const employees = useGetEmployees();
  const isEditing = Boolean(initial);
  const [value, setValue] = useState<WorkFormValue>(() => ({
    ...emptyWork,
    ...initial,
    branchId: initial?.branchId ?? selectedProductionBranchId() ?? '',
  }));
  const [manualStation, setManualStation] = useState(false);
  const stations = useMemo(
    () => (productionConfiguration.data?.stations ?? []).filter((station) => station.active),
    [productionConfiguration.data?.stations],
  );
  const matchingStation = stations.find((station) =>
    [stationLabel(station), station.name, station.code].includes(value.station),
  );
  const stationSelection = manualStation
    ? '__manual__'
    : matchingStation?.id ?? (value.station ? '__current__' : '');
  const set = (key: keyof WorkFormValue, next: string) => setValue((current) => ({ ...current, [key]: next }));
  useEffect(() => {
    if (isEditing || value.station || stations.length !== 1) return;
    setValue((current) => current.station ? current : { ...current, station: stationLabel(stations[0]) });
  }, [isEditing, value.station, stations]);
  const matchedRecipes = recipes.data?.filter((recipe) => recipe.stockCardId === value.stockCardId) ?? [];
  const employeeScope = context.data && !context.data.isOwner ? context.data : null;
  const companyId = employeeScope?.company?.id ?? value.companyId;
  const branchId = employeeScope?.branchId ?? value.branchId;
  const linkedOrder = orders.data?.find((order) => order.id === value.orderId);
  return <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); onSubmit({ ...value, companyId, branchId }); }}>
    <div className="grid gap-3 sm:grid-cols-2"><label><span className="control-label">İş emri no</span><Input required value={value.workOrderNumber} onChange={(e) => set('workOrderNumber', e.target.value)} placeholder="IE-2026-0031" data-testid="input-work-order-number" /></label><label><span className="control-label">İstasyon</span><select className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" value={stationSelection} onChange={(event) => {
      const selected = event.target.value;
      if (selected === '__manual__') { setManualStation(true); return; }
      setManualStation(false);
      if (selected === '__current__') return;
      const station = stations.find((item) => item.id === selected);
      set('station', station ? stationLabel(station) : '');
    }} data-testid="input-work-station"><option value="">İstasyon seçin</option>{stations.map((station) => <option key={station.id} value={station.id}>{stationLabel(station)}</option>)}{value.station && !matchingStation && !manualStation ? <option value="__current__">{value.station} · mevcut kayıt</option> : null}<option value="__manual__">Elle gir</option></select>{manualStation || (!productionConfiguration.isLoading && !stations.length) ? <Input className="mt-1.5" value={value.station} onChange={(e) => set('station', e.target.value)} placeholder="İstasyon bilgisi" data-testid="input-work-station-manual" /> : null}{productionConfiguration.isLoading ? <span className="mt-1 block text-[10px] text-muted-foreground">Tanımlı istasyonlar yükleniyor…</span> : productionConfiguration.isError ? <span className="mt-1 flex items-center gap-1 text-[10px] text-amber-700" role="alert">İstasyon listesi alınamadı. Manuel giriş yapabilir veya <button type="button" className="underline" onClick={() => void productionConfiguration.refetch()} data-testid="button-retry-work-stations">yeniden deneyebilirsiniz</button>.</span> : !stations.length ? <span className="mt-1 block text-[10px] text-muted-foreground">Aktif istasyon bulunamadı; bilgiyi elle girebilirsiniz.</span> : stations.length > 1 && !value.station ? <span className="mt-1 block text-[10px] text-muted-foreground">Aktif istasyonlar tanımlardan yüklendi; uygun olanı seçin.</span> : null}</label></div>
      <div className="grid gap-3 sm:grid-cols-3">
       <label><span className="control-label">Firma <span className="font-normal normal-case tracking-normal">(opsiyonel)</span></span><select disabled={!!employeeScope} className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" value={companyId} onChange={(event) => {
         const companyId = event.target.value;
         setValue((current) => {
           const validBranch = branches.data?.some((branch) => branch.id === current.branchId && branch.companyId === companyId);
           const validCenter = workCenters.data?.some((center) => center.id === current.workCenterId && center.companyId === companyId);
           return { ...current, companyId, branchId: validBranch ? current.branchId : '', workCenterId: validCenter ? current.workCenterId : '' };
         });
       }} data-testid="select-work-company"><option value="">Firmaya bağlamadan devam et</option>{companyId && !companies.data?.some((company) => company.id === companyId) ? <option value={companyId}>Mevcut firma bağlantısı</option> : null}{companies.data?.map((company) => <option key={company.id} value={company.id}>{company.code} · {company.name}</option>)}</select></label>
        <label><span className="control-label">Şube <span className="font-normal normal-case tracking-normal">(opsiyonel)</span></span><select disabled={!!employeeScope || Boolean(linkedOrder?.branchId)} className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" value={branchId} onChange={(event) => set('branchId', event.target.value)} data-testid="select-work-branch"><option value="">Şube seçmeden devam et</option>{branchId && !branches.data?.some((branch) => branch.id === branchId) ? <option value={branchId}>Mevcut şube bağlantısı</option> : null}{branches.data?.filter((branch) => (branch.companyId === companyId && (branch.status === 'active' || branch.id === branchId)) || branch.id === branchId).map((branch) => <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}{branch.status === 'inactive' ? ' · Pasif' : ''}</option>)}</select>{linkedOrder?.branchId ? <span className="mt-1 block text-[10px] text-muted-foreground">Siparişin şubesi iş emrine aktarılır.</span> : null}</label>
       <label><span className="control-label">İş merkezi <span className="font-normal normal-case tracking-normal">(opsiyonel)</span></span><select className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" value={value.workCenterId} onChange={(event) => set('workCenterId', event.target.value)} data-testid="select-work-center"><option value="">İş merkezi seçmeden devam et</option>{value.workCenterId && !workCenters.data?.some((center) => center.id === value.workCenterId) ? <option value={value.workCenterId}>Mevcut iş merkezi bağlantısı</option> : null}{workCenters.data?.filter((center) => center.companyId === companyId || center.id === value.workCenterId).map((center) => <option key={center.id} value={center.id}>{center.code} · {center.name}</option>)}</select></label>
     </div>
     <label><span className="control-label">Operatör <span className="font-normal normal-case tracking-normal">(isteğe bağlı; daha sonra da atanabilir)</span></span><select className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" value={value.operatorEmployeeId} onChange={(event) => set('operatorEmployeeId', event.target.value)} data-testid="select-work-operator"><option value="">Operatör atamadan devam et</option>{value.operatorEmployeeId && !employees.data?.some((employee) => employee.id === value.operatorEmployeeId) ? <option value={value.operatorEmployeeId}>Mevcut operatör ataması</option> : null}{employees.data?.filter((employee) => employee.role === 'operator' && employee.status === 'active' && (!companyId || employee.companyId === companyId) && (!branchId || employee.branchId === null || employee.branchId === branchId)).map((employee) => <option key={employee.id} value={employee.id}>{employee.employeeCode} · {employee.name} {employee.surname}</option>)}</select>{employees.isError ? <span role="alert" className="mt-1 block text-[10px] text-red-700">Operatör listesi yüklenemedi. Atama yapmadan devam edebilirsiniz.</span> : null}</label>
     {stockCards.isError ? <div role="alert" className="flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800" data-testid="text-work-stock-error">Stok kartları yüklenemedi.<Button type="button" variant="outline" onClick={() => void stockCards.refetch()} className="h-7 text-xs" data-testid="button-retry-work-stock">Tekrar dene</Button></div> : null}
     {!stockCards.isLoading && !stockCards.isError && !stockCards.data?.length ? <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">{employeeScope ? 'İş emri için erişiminiz olan mamul stok kartı bulunamadı. Firma yöneticinizden stok kartı erişiminizi kontrol etmesini isteyin.' : <>Önce stok kartı oluşturun: <Link href="/stock" className="font-semibold underline" data-testid="link-work-create-stock">Stok kartlarına git</Link></>}</p> : null}
    <div className="grid gap-3 sm:grid-cols-2">
      <label><span className="control-label">Mamul stok kartı</span><select required={!isEditing} className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" value={value.stockCardId} onChange={(event) => {
        const id = event.target.value;
        const card = stockCards.data?.find((item) => item.id === id);
        setValue((current) => ({ ...current, stockCardId: id, productName: card?.name ?? '', recipeId: '' }));
      }} data-testid="select-work-stock-card"><option value="">{isEditing && !initial?.stockCardId ? 'Eski iş emri · stok kartı bağlantısız' : 'Stok kartı seçin'}</option>{stockCards.data?.map((card) => <option key={card.id} value={card.id}>{card.code} · {card.name}</option>)}</select></label>
      <label><span className="control-label">Ürün</span><Input required value={value.productName} onChange={(e) => setValue((current) => ({ ...current, productName: e.target.value, ...(e.target.value !== stockCards.data?.find((card) => card.id === current.stockCardId)?.name ? { stockCardId: '', recipeId: '' } : {}) }))} placeholder="Ürün adı" data-testid="input-work-product" /></label>
      <label><span className="control-label">Miktar</span><Input required min="1" type="number" value={value.quantity} onChange={(e) => set('quantity', e.target.value)} data-testid="input-work-quantity" /></label>
    </div>
    {value.stockCardId ? <label><span className="control-label">Reçete <span className="font-normal normal-case tracking-normal">(opsiyonel)</span></span><select className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" value={value.recipeId} onChange={(e) => set('recipeId', e.target.value)} data-testid="select-work-recipe"><option value="">Reçetesiz</option>{matchedRecipes.map((recipe) => <option key={recipe.id} value={recipe.id}>{recipe.code} · {recipe.name}</option>)}</select>{recipes.isError ? <span className="mt-1 flex items-center gap-2 text-[10px] text-red-700" role="alert">Reçeteler yüklenemedi.<button type="button" className="underline" onClick={() => void recipes.refetch()} data-testid="button-retry-work-recipes">Tekrar dene</button></span> : null}{!recipes.isError && !matchedRecipes.length ? <span className="mt-1 block text-[10px] text-muted-foreground">Bu mamul için eşleşen reçete yok.</span> : null}</label> : null}
    <div className="grid gap-3 sm:grid-cols-2"><label><span className="control-label">Planlanan başlangıç</span><Input required type="date" value={value.plannedStart.slice(0, 10)} onChange={(e) => set('plannedStart', e.target.value)} data-testid="input-work-start" /></label><label><span className="control-label">Termin tarihi</span><Input required type="date" value={value.dueDate.slice(0, 10)} onChange={(e) => set('dueDate', e.target.value)} data-testid="input-work-due-date" /></label></div>
     <label><span className="control-label">Sipariş bağlantısı <span className="font-normal normal-case tracking-normal">(opsiyonel)</span></span><select className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" value={value.orderId} onChange={(e) => {
       const orderId = e.target.value;
       const order = orders.data?.find((item) => item.id === orderId);
       const orderBranch = order?.branchId ? branches.data?.find((item) => item.id === order.branchId) : null;
       setValue((current) => ({ ...current, orderId, ...(order?.branchId ? { branchId: order.branchId, ...(orderBranch ? { companyId: orderBranch.companyId } : {}) } : {}) }));
     }} data-testid="input-work-order-id"><option value="">Siparişsiz</option>{orders.data?.map((order) => <option key={order.id} value={order.id}>{order.orderNumber} · {order.customerName}{order.branchId ? ` · ${branches.data?.find((branch) => branch.id === order.branchId)?.code ?? 'Şubeli'}` : ''}</option>)}</select></label>
    {serverError ? <p className="text-xs text-red-600">{serverError}</p> : null}<DialogFooter><PrimaryButton type="submit" disabled={pending} data-testid="button-save-work-order">{pending ? 'Kaydediliyor...' : 'İş emrini kaydet'}</PrimaryButton></DialogFooter>
  </form>;
}

export function WorkOrdersPage() {
  const [search, setSearch] = useState(''); const [status, setStatus] = useState('all'); const [dialog, setDialog] = useState(false); const [, setLocation] = useLocation(); const client = useQueryClient();
  const quickCreateHandled = useRef(false);
  const context = useSignedInOrganizationContext();
  const canPlan = Boolean(context.data && (context.data.isOwner || canEmployeeAccessMenu(context.data.role, context.data.employee?.menuPermissions, 'workOrders', 'edit')));
  useEffect(() => {
    if (!canPlan || quickCreateHandled.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('quick') !== 'new-work-order') return;
    quickCreateHandled.current = true;
    params.delete('quick');
    const searchParams = params.toString();
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${searchParams ? `?${searchParams}` : ''}${window.location.hash}`,
    );
    setDialog(true);
  }, [canPlan, setLocation]);
  const params = useMemo(() => ({ search: search || undefined, status: status === 'all' ? undefined : status as WorkOrderStatus }), [search, status]); const query = useGetWorkOrders(params); const create = useCreateWorkOrder();
   const save = (value: WorkFormValue) => { const body: WorkOrderInput = { workOrderNumber: value.workOrderNumber, orderId: value.orderId || null, stockCardId: value.stockCardId, recipeId: value.recipeId || null, productName: value.productName, quantity: Number(value.quantity), plannedStart: value.plannedStart, dueDate: value.dueDate, station: value.station || null, companyId: value.companyId || null, branchId: value.branchId || null, workCenterId: value.workCenterId || null, operatorEmployeeId: value.operatorEmployeeId || null }; create.mutate({ data: body }, { onSuccess: (work) => { void client.invalidateQueries({ queryKey: getGetWorkOrdersQueryKey(params) }); void client.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() }); void client.invalidateQueries({ queryKey: getGetActivitiesQueryKey() }); setDialog(false); setLocation(`/work-orders/${work.id}`); } }); };
   return <div className="animate-rise">
     <PageHeader eyebrow="Durum, tarih ve ürün ağacına göre üretim takibi" title="İş Emirleri" description="Üretim yürütme" />
     <PageBanner
       teal
       kicker="Üretim akışı"
       title="İş emirlerini tek bakışta yönetin."
       description="Gerçek üretim ve fire kayıtları iş emri ayrıntısında; bu listedeki miktarlar ilerleme oranına göre tahmindir."
       action={canPlan ? <PrimaryButton onClick={() => setDialog(true)} data-testid="button-banner-create-work-order"><Plus className="size-3.5" /> Yeni iş emri</PrimaryButton> : null}
     />
     <Panel>
       <div className="flex flex-wrap items-center gap-2 border-b border-border p-2.5">
         <SlidersHorizontal className="size-3.5 text-emerald-700" />
         <span className="text-[10px] font-bold text-emerald-800">Aktif filtreler</span>
         <span className="rounded-full border border-border px-2 py-1 text-[9px] text-muted-foreground">Hepsi</span>
         <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[9px] text-emerald-700">Başladı</span>
         <span className="rounded-full border border-border px-2 py-1 text-[9px] text-muted-foreground">Tamamlandı</span>
         <span className="rounded-full border border-red-200 bg-red-50 px-2 py-1 text-[9px] text-red-700">İptal</span>
       </div>
       <div className="flex flex-col gap-2 border-b border-border p-2.5 md:flex-row">
         <div className="relative flex-1">
           <Search className="absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
           <Input className="legacy-input pl-8" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="İş emri no, mamul veya bileşen kodu" data-testid="input-search-work-orders" />
         </div>
         <select className="legacy-input min-w-36 px-2.5" value={status} onChange={(e) => setStatus(e.target.value)} data-testid="select-filter-work-status">
           <option value="all">Tüm durumlar</option><option value="planned">Planlandı</option><option value="in_progress">Üretimde</option><option value="paused">Beklemede</option><option value="completed">Tamamlandı</option><option value="cancelled">İptal</option>
         </select>
       </div>
       {query.isLoading ? <div className="p-3"><LoadingBlock /></div> : query.isError ? <div className="p-3"><ErrorBlock onRetry={() => void query.refetch()} /></div> : query.data?.length ? (
         <div className="overflow-x-auto">
           <table className="w-full min-w-[820px] text-left text-xs">
             <thead className="legacy-table-head"><tr>
               <th className="px-3 py-2.5">İş emri no</th><th className="px-3 py-2.5">Ürün</th><th className="px-3 py-2.5">Planlanan</th><th className="px-3 py-2.5">Tahmini üretim</th><th className="px-3 py-2.5">Tahmini kalan</th><th className="px-3 py-2.5">Durum</th><th />
             </tr></thead>
             <tbody className="divide-y divide-border">
               {query.data.map((work) => {
                 const estimatedProducedQuantity = Math.round(work.quantity * work.progress / 100);
                 const estimatedRemainingQuantity = Math.max(0, work.quantity - estimatedProducedQuantity);
                 return <tr key={work.id} className="hover:bg-emerald-50/25" data-testid={`row-work-order-${work.id}`}>
                   <td className="border-l-2 border-emerald-400 px-3 py-3"><Link href={`/work-orders/${work.id}`} className="font-bold text-primary hover:underline" data-testid={`link-work-order-${work.id}`}>{work.workOrderNumber}</Link><p className="mt-0.5 text-[9px] text-muted-foreground">{work.orderNumber ?? 'Siparişsiz'}</p></td>
                   <td className="px-3 py-3"><p className="font-semibold">{work.productName}</p><p className="mt-0.5 text-[9px] text-muted-foreground">{work.station ?? 'İstasyon atanmadı'}</p></td>
                   <td className="px-3 py-3 font-semibold">{work.quantity.toLocaleString('tr-TR')} <span className="text-[9px] font-normal text-muted-foreground">ADET</span></td>
                   <td className="px-3 py-3" data-testid={`text-work-order-produced-${work.id}`}>{estimatedProducedQuantity.toLocaleString('tr-TR')}</td>
                   <td className="px-3 py-3" data-testid={`text-work-order-remaining-${work.id}`}>{estimatedRemainingQuantity.toLocaleString('tr-TR')}</td>
                   <td className="px-3 py-3"><StatusPill value={work.status} kind="work" /></td>
                   <td className="px-3 py-3 text-right"><Link href={`/work-orders/${work.id}`} className="inline-grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted" data-testid={`button-view-work-order-${work.id}`}><ArrowUpRight className="size-3.5" /></Link></td>
                 </tr>;
               })}
             </tbody>
           </table>
         </div>
       ) : <div className="p-3"><EmptyBlock title="İş emri bulunamadı" detail="İş emirleri listelendiğinde burada görünür." action={canPlan ? <PrimaryButton onClick={() => setDialog(true)} data-testid="button-empty-create-work-order"><Plus className="size-3.5" /> İş emri oluştur</PrimaryButton> : undefined} /></div>}
     </Panel>
     {canPlan ? <Dialog open={dialog} onOpenChange={setDialog}><DialogContent><DialogHeader><DialogTitle>Yeni iş emri</DialogTitle><DialogDescription>Üretim hattına yeni bir görev planlayın.</DialogDescription></DialogHeader><WorkOrderForm onSubmit={save} pending={create.isPending} serverError={create.error ? errorText(create.error) : undefined} /></DialogContent></Dialog> : null}
   </div>;
}

export function WorkOrderDetailPage() {
  const { id = '' } = useParams<{ id: string }>(); const [, setLocation] = useLocation(); const client = useQueryClient(); const [editing, setEditing] = useState(false); const [checkpointSetupOpen, setCheckpointSetupOpen] = useState(false); const [qualityStageDialogOperationId, setQualityStageDialogOperationId] = useState<string | null>(null); const [qualityPlanCreateOperationId, setQualityPlanCreateOperationId] = useState<string | null>(null); const [inspectionQueue, setInspectionQueue] = useState<string[]>([]); const [transitionAfterQuality, setTransitionAfterQuality] = useState<{ operationId: string; status: 'in_progress' | 'skipped' } | null>(null); const [qualityActionNotice, setQualityActionNotice] = useState(''); const query = useGetWorkOrder(id, { query: { queryKey: getGetWorkOrderQueryKey(id), enabled: Boolean(id) } }); const execution = useGetWorkOrderExecution(id, { query: { queryKey: getGetWorkOrderExecutionQueryKey(id), enabled: Boolean(id) } }); const update = useUpdateWorkOrder(); const updateOperation = useUpdateWorkOrderOperation(); const createQualityPlan = useCreateQualityControlPlan(); const createQualityInspection = useCreateQualityInspection(); const replaceQualityCheckpoints = useReplaceWorkOrderQualityCheckpoints(); const remove = useDeleteWorkOrder();
  const transitionStatus = useTransitionWorkOrderStatus();
  const context = useSignedInOrganizationContext();
  const canPlan = Boolean(context.data && (context.data.isOwner || canEmployeeAccessMenu(context.data.role, context.data.employee?.menuPermissions, 'workOrders', 'edit')));
  const canExecute = Boolean(context.data && (context.data.isOwner || canEmployeeAccessMenu(context.data.role, context.data.employee?.menuPermissions, 'operations', 'edit')));
  const canViewQuality = Boolean(context.data && (context.data.isOwner || canEmployeeAccessMenu(context.data.role, context.data.employee?.menuPermissions, 'quality', 'view')));
  const canEditQuality = Boolean(context.data && (context.data.isOwner || canEmployeeAccessMenu(context.data.role, context.data.employee?.menuPermissions, 'quality', 'edit')));
  const canConfigureWorkOrderQuality = canPlan && canExecute && canEditQuality;
  const qualityWorkspace = useGetQualityWorkspace({ query: { queryKey: getGetQualityWorkspaceQueryKey(), enabled: canViewQuality, staleTime: 30_000 } });
  const companies = useGetCompanies(); const branches = useGetBranches(); const workCenters = useGetWorkCenters(); const operationDefinitions = useGetOperationDefinitions(); const employees = useGetEmployees();
  if (query.isLoading) return <LoadingBlock rows={5} />; if (query.isError || !query.data) return <ErrorBlock onRetry={() => void query.refetch()} />;
    const work = query.data; const initial: WorkFormValue = { workOrderNumber: work.workOrderNumber, orderId: work.orderId ?? '', productName: work.productName, quantity: String(work.quantity), plannedStart: work.plannedStart, dueDate: work.dueDate, station: work.station ?? '', stockCardId: work.stockCardId ?? '', recipeId: work.recipeId ?? '', companyId: work.companyId ?? '', branchId: work.branchId ?? '', workCenterId: work.workCenterId ?? '', operatorEmployeeId: work.operatorEmployeeId ?? '' };
    const workOrderOperations = execution.data?.operations ?? [];
    const planStageOperations = workOrderOperations.filter((operation) => !isQualityControlOperation(operation));
    const planCreationContext = work.stockCardId && planStageOperations.length
      ? {
          workOrderNumber: work.workOrderNumber,
          stockCardId: work.stockCardId,
          initialOperationId: defaultQualityStageOperationId(qualityPlanCreateOperationId, workOrderOperations),
          operations: planStageOperations.map(({ id, name, sequence }) => ({ id, name, sequence })),
        }
      : undefined;
   const refresh = () => { void client.invalidateQueries({ queryKey: getGetWorkOrderQueryKey(id) }); void client.invalidateQueries({ queryKey: getGetWorkOrderExecutionQueryKey(id) }); void client.invalidateQueries({ queryKey: getGetWorkOrdersQueryKey() }); void client.invalidateQueries({ queryKey: getGetQualityWorkspaceQueryKey() }); void client.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() }); void client.invalidateQueries({ queryKey: getGetActivitiesQueryKey() }); void client.invalidateQueries({ queryKey: getGetStockBalancesQueryKey() }); void client.invalidateQueries({ queryKey: getGetStockMovementsQueryKey() }); void client.invalidateQueries({ queryKey: getGetReportsQueryKey() }); };
  const save = (value: WorkFormValue) => {
     const data: WorkOrderUpdate = { workOrderNumber: value.workOrderNumber, orderId: value.orderId || null, stockCardId: value.stockCardId || null, recipeId: value.recipeId || null, productName: value.productName, quantity: Number(value.quantity), plannedStart: value.plannedStart, dueDate: value.dueDate, station: value.station || null, companyId: value.companyId || null, branchId: value.branchId || null, workCenterId: value.workCenterId || null, operatorEmployeeId: value.operatorEmployeeId || null };
    update.mutate({ id, data }, { onSuccess: () => { refresh(); setEditing(false); } });
  };
  const setOperationAssociation = (operationId: string, field: 'workCenterId' | 'operationDefinitionId', value: string) => updateOperation.mutate({ id, operationId, data: { [field]: value || null } }, { onSuccess: refresh });
   const checkpointBlockers = (operationId: string, status: 'in_progress' | 'skipped') => {
     const operations = execution.data?.operations ?? [];
     const operation = operations.find((item) => item.id === operationId);
     if (!operation) return [];
     const precedingOperationIds = new Set(operations.filter((item) => item.sequence < operation.sequence).map((item) => item.id));
     return (execution.data?.qualityCheckpoints ?? []).filter((checkpoint) =>
       checkpoint.status !== 'passed' && (
         (checkpoint.kind === 'first_sample' && checkpoint.operationId === operationId) ||
         (checkpoint.kind === 'process' && (
           precedingOperationIds.has(checkpoint.operationId ?? '') ||
           (status === 'skipped' && checkpoint.operationId === operationId)
         ))
       ),
     );
   };
   const openInspectionQueue = (checkpointIds: string[], afterTransition?: { operationId: string; status: 'in_progress' | 'skipped' }) => {
     if (!checkpointIds.length) return;
     if (!canEditQuality) {
       setQualityActionNotice('Bu adım için kalite onayı gerekiyor. Kalite Kontrol yetkilisi kontrolü kaydetmeden operasyon ilerleyemez.');
       return;
     }
     if (qualityWorkspace.isError) {
       setQualityActionNotice('Kalite planları yüklenemedi. Yenileyip tekrar deneyin.');
       void qualityWorkspace.refetch();
       return;
     }
     createQualityInspection.reset();
     setQualityActionNotice('');
     setTransitionAfterQuality(afterTransition ?? null);
     setInspectionQueue(checkpointIds);
   };
   const transitionOperation = (operationId: string, status: 'in_progress' | 'completed' | 'skipped') => {
     setQualityActionNotice('');
     if (status === 'completed') {
       const pendingProcessChecks = (execution.data?.qualityCheckpoints ?? []).filter((checkpoint) =>
         checkpoint.kind === 'process' && checkpoint.operationId === operationId && checkpoint.status !== 'passed',
       );
       updateOperation.mutate({ id, operationId, data: { status } }, { onSuccess: () => {
         refresh();
         if (pendingProcessChecks.length) openInspectionQueue(pendingProcessChecks.map((checkpoint) => checkpoint.id));
       } });
       return;
     }
     if (status === 'skipped' && (execution.data?.qualityCheckpoints ?? []).some((checkpoint) =>
       checkpoint.kind === 'process' && checkpoint.operationId === operationId && checkpoint.status !== 'passed',
     )) {
       setQualityActionNotice('Bu operasyona bağlı proses kontrolü var. Önce operasyonu tamamlayıp kontrolü kaydedin; kalite kontrolü bekleyen operasyon atlanamaz.');
       return;
     }
     const blockers = checkpointBlockers(operationId, status);
     if (blockers.length) {
       openInspectionQueue(blockers.map((checkpoint) => checkpoint.id), { operationId, status });
       return;
     }
     updateOperation.mutate({ id, operationId, data: { status } }, { onSuccess: refresh });
   };
  const progress = (next: number) => {
    const status = next === 100 ? 'completed' : next > 0 && (work.status === 'planned' || work.status === 'paused') ? 'in_progress' : undefined;
    update.mutate({ id, data: { progress: next, ...(status ? { status } : {}) } }, { onSuccess: refresh });
  };
  const changeStatus = (next: WorkOrderStatus) => transitionStatus.mutate({ id, data: { status: next } }, { onSuccess: refresh });
  const destroy = () => { if (window.confirm(`${work.workOrderNumber} iş emrini silmek istediğinize emin misiniz?`)) remove.mutate({ id }, { onSuccess: () => { refresh(); setLocation('/work-orders'); } }); };
  const handleQualityInspectionSaved = (result: { inspection: { status: string } }) => {
    refresh();
    const remaining = inspectionQueue.slice(1);
    if (result.inspection.status === 'passed' && remaining.length) {
      setQualityActionNotice('');
      setInspectionQueue(remaining);
      return;
    }
    setInspectionQueue([]);
    const followUp = transitionAfterQuality;
    setTransitionAfterQuality(null);
    if (result.inspection.status === 'passed' && followUp) {
      updateOperation.mutate({ id, operationId: followUp.operationId, data: { status: followUp.status } }, { onSuccess: () => {
        refresh();
        setQualityActionNotice('Kalite kontrolü uygun bulundu; operasyon adımı ilerletildi.');
      } });
      return;
    }
    setQualityActionNotice(result.inspection.status === 'passed'
      ? 'Kalite kontrolü uygun bulundu.'
      : 'Kalite kontrolü uygunsuz. Operasyon ilerlemedi; düzeltme ve yeniden kontrol tamamlanana kadar iş emri bu adımda bekler.');
  };
  const saveQualityCheckpointSchedule = (workOrderId: string, checkpoints: WorkOrderQualityCheckpointInput[]) => {
    replaceQualityCheckpoints.mutate({ id: workOrderId, data: { checkpoints } }, { onSuccess: () => {
      refresh();
      setCheckpointSetupOpen(false);
      setQualityActionNotice('Kalite kontrol sırası iş emrine kaydedildi.');
    } });
  };
  const addStageQualityCheckpoint = (operationId: string, planId: string, label: string) => {
    const existingCheckpoints = execution.data?.qualityCheckpoints ?? [];
    const existing = existingCheckpoints.find((checkpoint) =>
      checkpoint.kind === 'process' && checkpoint.operationId === operationId && checkpoint.planId === planId,
    );
    if (existing) {
      setQualityStageDialogOperationId(null);
      if (existing.status === 'passed') {
        setQualityActionNotice('Bu aşama için seçilen kontrol planı zaten onaylanmış.');
      } else if (execution.data?.operations.find((operation) => operation.id === operationId)?.status === 'completed') {
        openInspectionQueue([existing.id]);
      } else {
        setQualityActionNotice('Bu kontrol planı seçilen aşamanın kontrol sırasına zaten bağlı.');
      }
      return;
    }

    const scheduled = existingCheckpoints
      .slice()
      .sort((left, right) => left.sequence - right.sequence)
      .map(({ kind, planId: existingPlanId, operationId: existingOperationId, label: existingLabel }) => ({
        kind,
        planId: existingPlanId,
        operationId: existingOperationId,
        label: existingLabel,
      }));
    const newCheckpoint: WorkOrderQualityCheckpointInput = { kind: 'process', planId, operationId, label };
    const finalIndex = scheduled.findIndex((checkpoint) => checkpoint.kind === 'final');
    const nextSchedule = finalIndex < 0
      ? [...scheduled, newCheckpoint]
      : [...scheduled.slice(0, finalIndex), newCheckpoint, ...scheduled.slice(finalIndex)];
    replaceQualityCheckpoints.mutate({ id, data: { checkpoints: nextSchedule } }, { onSuccess: async () => {
      setQualityStageDialogOperationId(null);
      refresh();
      const [updatedExecution] = await Promise.all([execution.refetch(), qualityWorkspace.refetch()]);
      const savedCheckpoint = updatedExecution.data?.qualityCheckpoints.find((checkpoint) =>
        checkpoint.kind === 'process' && checkpoint.operationId === operationId && checkpoint.planId === planId,
      );
      const savedOperation = updatedExecution.data?.operations.find((operation) => operation.id === operationId);
      if (savedCheckpoint && savedOperation?.status === 'completed') {
        openInspectionQueue([savedCheckpoint.id]);
      } else {
        setQualityActionNotice('Seçilen kalite planı bu aşamanın kontrol sırasına eklendi. Operasyon tamamlandığında kontrol kaydı açılacaktır.');
      }
    }, onError: () => {
      setQualityStageDialogOperationId(operationId);
    } });
  };
  return <div className="animate-rise"><button onClick={() => setLocation('/work-orders')} className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground" data-testid="button-back-work-orders"><ArrowLeft className="size-3.5" /> İş emirlerine dön</button><PageHeader eyebrow={work.workOrderNumber} title={work.productName} description={`${work.quantity.toLocaleString('tr-TR')} adet · ${work.station ?? 'İstasyon atanmadı'}`} action={canPlan ? <div className="flex gap-2"><Button variant="outline" className="h-8 text-xs" onClick={() => setEditing(true)} data-testid="button-edit-work-order"><Pencil className="size-3.5" /> Düzenle</Button><Button variant="outline" className="h-8 border-red-200 text-xs text-red-700" onClick={destroy} data-testid="button-delete-work-order"><Trash2 className="size-3.5" /> Sil</Button></div> : null} />
     {update.error || transitionStatus.error ? <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800" data-testid="text-work-order-action-error">{errorText(update.error || transitionStatus.error)}</p> : null}
     {qualityActionNotice ? <p role="status" className="mb-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950" data-testid="text-work-order-quality-notice">{qualityActionNotice}</p> : null}
       <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
         <Panel>
           <div className="border-b border-border p-4">
             <div className="flex items-start justify-between gap-4">
               <div><p className="control-label">Üretim ilerlemesi</p><p className="mt-1 text-3xl font-bold text-[#18324c]">%{work.progress}</p></div>
               {canExecute && work.status !== 'completed' && work.status !== 'cancelled' ? <select className="h-8 rounded-md border border-input bg-background px-2.5 text-xs" value={work.status} onChange={(e) => changeStatus(e.target.value as WorkOrderStatus)} data-testid="select-update-work-order-status"><option value="planned">Planlandı</option><option value="in_progress">Üretimde</option><option value="paused">Beklemede</option><option value="completed">Tamamlandı</option><option value="cancelled">İptal</option></select> : null}
             </div>
             <div className="mt-4 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-sky-500 transition-all" style={{ width: `${work.progress}%` }} /></div>
           </div>
           <div className="grid gap-4 p-4 sm:grid-cols-3">{[['İş emri', work.workOrderNumber], ['Sipariş', work.orderNumber ?? 'Bağlantısız'], ['İstasyon', work.station ?? 'Atanmadı'], ['Operatör', employees.data?.find((employee) => employee.id === work.operatorEmployeeId)?.name ? `${employees.data.find((employee) => employee.id === work.operatorEmployeeId)?.name} ${employees.data.find((employee) => employee.id === work.operatorEmployeeId)?.surname}` : 'Atanmadı'], ['Firma', companies.data?.find((item) => item.id === work.companyId)?.name ?? (work.companyId ? 'Firma bağlantısı mevcut' : 'Bağlantısız')], ['Şube', branches.data?.find((item) => item.id === work.branchId)?.name ?? (work.branchId ? 'Şube bağlantısı mevcut' : 'Bağlantısız')], ['İş merkezi', workCenters.data?.find((item) => item.id === work.workCenterId)?.name ?? (work.workCenterId ? 'İş merkezi bağlantısı mevcut' : 'Bağlantısız')], ['Planlanan başlangıç', date(work.plannedStart)], ['Termin', date(work.dueDate)], ['Son güncelleme', date(work.updatedAt)]].map(([label, value]) => <div key={label as string}><p className="control-label">{label}</p><p className="text-xs font-medium">{value}</p></div>)}</div>
         </Panel>
         {canExecute && work.status !== 'completed' && work.status !== 'cancelled' ? <Panel>
           <div className="border-b border-border p-4"><p className="control-label">Operatör aksiyonu</p><h2 className="mt-1 text-sm font-bold">{execution.data?.operations.length ? 'Operasyonları güncelle' : 'İlerlemeyi güncelle'}</h2><p className="mt-1 text-[10px] text-muted-foreground">{execution.data?.operations.length ? 'Her operasyon adımının durumunu kaydedin.' : 'Kayıt, iş emrinin durumunu otomatik olarak günceller.'}</p></div>
           {execution.data?.operations.length === 0 ? <div className="space-y-1.5 p-4">{[0, 25, 50, 75, 100].map((value) => <button key={value} onClick={() => progress(value)} disabled={update.isPending || (value === 100 && work.status !== 'in_progress')} className={`flex w-full items-center justify-between rounded-md border px-3 py-2.5 text-xs transition hover:border-sky-300 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-50 ${work.progress === value ? 'border-sky-400 bg-sky-50 font-semibold text-sky-800' : 'border-border'}`} data-testid={`button-progress-${value}`}><span>%{value} tamamlandı</span>{work.progress === value ? <CheckCircle2 className="size-3.5 text-sky-600" /> : <ChevronDown className="size-3.5 rotate-[-90deg] text-muted-foreground" />}</button>)}</div> : execution.data?.operations.length ? <p className="p-4 text-xs text-muted-foreground">Durum ve ilerleme, aşağıdaki operasyon adımlarından güncellenir.</p> : <p className="p-4 text-xs text-muted-foreground">Operasyon verisi yükleniyor; ilerleme kontrolleri henüz kullanılamıyor.</p>}
         </Panel> : null}
       </div>
     {execution.data?.operations.length ? <Panel className="mt-3"><div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4"><div><p className="text-xs font-bold">Operasyon bağlantıları ve kalite kontrolleri</p><p className="mt-1 text-[10px] text-muted-foreground">Ürünün etkin kalite planındaki kriterler iş emri adımlarında görünür. Kontrol sırası, hangi adımda onay gerektiğini belirler.</p></div>{canPlan && canExecute && canEditQuality ? <Button type="button" variant="outline" className="h-8 text-[10px]" disabled={!qualityWorkspace.data || replaceQualityCheckpoints.isPending} onClick={() => { setQualityActionNotice(''); setCheckpointSetupOpen(true); }} data-testid="button-configure-work-order-quality-checkpoints"><ClipboardList className="size-3.5" /> Kontrol sırasını düzenle</Button> : null}</div><div className="divide-y divide-border">{execution.data.operations.map((operation, index) => {
       const center = workCenters.data?.find((item) => item.id === operation.workCenterId);
       const definition = operationDefinitions.data?.find((item) => item.id === operation.operationDefinitionId);
         return <div key={operation.id} className="grid gap-3 px-4 py-3 sm:grid-cols-[1.2fr_1fr_1fr_auto]">
           <div>
             <p className="text-xs font-semibold">{index + 1}. {operation.name}</p>
             <p className="mt-1 text-[10px] text-muted-foreground">{operation.station || 'İstasyon belirtilmedi'}{operation.notes ? ` · ${operation.notes}` : ''}</p>
             {center || definition ? <p className="mt-1 text-[10px] text-sky-700">{center ? `${center.code} · ${center.name}` : ''}{center && definition ? ' · ' : ''}{definition ? `${definition.code} · ${definition.name}` : ''}</p> : null}
             <p className="mt-1 text-[10px] font-medium text-muted-foreground">Durum: {operation.status === 'pending' ? 'Bekliyor' : operation.status === 'in_progress' ? 'Devam ediyor' : operation.status === 'completed' ? 'Tamamlandı' : 'Atlandı'}</p>
           </div>
            <label><span className="control-label">İş merkezi</span><select className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" value={operation.workCenterId ?? ''} disabled={!canExecute || updateOperation.isPending} onChange={(event) => setOperationAssociation(operation.id, 'workCenterId', event.target.value)} data-testid={`select-work-operation-center-${index}`}><option value="">Bağlantısız</option>{operation.workCenterId && !workCenters.data?.some((item) => item.id === operation.workCenterId) ? <option value={operation.workCenterId}>Mevcut bağlantı</option> : null}{workCenters.data?.filter((item) => item.companyId === work.companyId || item.id === operation.workCenterId).map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label>
            <label><span className="control-label">Operasyon tanımı</span><select className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" value={operation.operationDefinitionId ?? ''} disabled={!canExecute || updateOperation.isPending} onChange={(event) => setOperationAssociation(operation.id, 'operationDefinitionId', event.target.value)} data-testid={`select-work-operation-definition-${index}`}><option value="">Bağlantısız</option>{operation.operationDefinitionId && !operationDefinitions.data?.some((item) => item.id === operation.operationDefinitionId) ? <option value={operation.operationDefinitionId}>Mevcut bağlantı</option> : null}{operationDefinitions.data?.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label>
           {canExecute && work.status === 'in_progress' ? <div className="flex flex-wrap items-end gap-1">
             {operation.status === 'pending' ? <>
               <Button type="button" className="h-8 text-[10px]" disabled={updateOperation.isPending} onClick={() => transitionOperation(operation.id, 'in_progress')} data-testid={`button-start-operation-${index}`}>Başlat</Button>
               <Button type="button" variant="outline" className="h-8 text-[10px]" disabled={updateOperation.isPending} onClick={() => transitionOperation(operation.id, 'skipped')} data-testid={`button-skip-operation-${index}`}>Atla</Button>
             </> : null}
             {operation.status === 'in_progress' ? <>
               <Button type="button" className="h-8 text-[10px]" disabled={updateOperation.isPending} onClick={() => transitionOperation(operation.id, 'completed')} data-testid={`button-complete-operation-${index}`}>Tamamla</Button>
               <Button type="button" variant="outline" className="h-8 text-[10px]" disabled={updateOperation.isPending} onClick={() => transitionOperation(operation.id, 'skipped')} data-testid={`button-skip-operation-${index}`}>Atla</Button>
             </> : null}
           </div> : null}
           <WorkOrderOperationQualityPanel
             workOrder={work}
             operation={operation}
             operationNumber={index + 1}
             checkpoints={execution.data?.qualityCheckpoints ?? []}
             workspace={qualityWorkspace.data}
             canViewQuality={canViewQuality}
             canEditQuality={canEditQuality}
             canConfigureCheckpoints={canPlan && canExecute && canEditQuality}
             loading={qualityWorkspace.isLoading && !qualityWorkspace.data}
             error={qualityWorkspace.isError}
             onRetry={() => void qualityWorkspace.refetch()}
              onConfigure={(operationId) => { setQualityActionNotice(''); setQualityStageDialogOperationId(operationId); }}
              onCreatePlan={(operationId) => setQualityPlanCreateOperationId(operationId)}
             onInspect={(checkpointId) => openInspectionQueue([checkpointId])}
           />
         </div>;
     })}</div>{updateOperation.error ? <p role="alert" className="border-t border-red-200 bg-red-50 p-3 text-xs text-red-800">{errorText(updateOperation.error)}</p> : null}</Panel> : null}
      <WorkOrderCostingPanel work={work} execution={execution.data} isOwner={context.data?.isOwner === true} canExecute={canExecute} />
     {context.data?.isOwner && work.status === 'completed' ? <ProductionStockReceiptPanel work={work} execution={execution.data} executionLoading={execution.isLoading} executionError={execution.isError ? execution.error : null} onRetryExecution={() => void execution.refetch()} onSuccess={refresh} /> : null}
     <WorkOrderCartons work={work} />
     {canPlan ? <Dialog open={editing} onOpenChange={setEditing}><DialogContent><DialogHeader><DialogTitle>İş emrini düzenle</DialogTitle><DialogDescription>{work.workOrderNumber} bilgilerini güncelleyin.</DialogDescription></DialogHeader><WorkOrderForm initial={initial} onSubmit={save} pending={update.isPending} serverError={update.error ? errorText(update.error) : undefined} /></DialogContent></Dialog> : null}
      {canConfigureWorkOrderQuality ? <WorkOrderQualityStageDialog
        open={Boolean(qualityStageDialogOperationId)}
        onOpenChange={(open) => { if (!open) setQualityStageDialogOperationId(null); }}
        entryOperationId={qualityStageDialogOperationId}
        workOrder={work}
        operations={execution.data?.operations ?? []}
        checkpoints={execution.data?.qualityCheckpoints ?? []}
        workspace={qualityWorkspace.data}
        workspaceLoading={qualityWorkspace.isLoading && !qualityWorkspace.data}
        workspaceError={qualityWorkspace.isError}
        onRetryWorkspace={() => void qualityWorkspace.refetch()}
        canEdit={canEditQuality}
        canCreatePlan={canEditQuality && Boolean(work.stockCardId)}
        pending={replaceQualityCheckpoints.isPending}
        serverError={replaceQualityCheckpoints.error ? errorText(replaceQualityCheckpoints.error) : ''}
        onAddCheckpoint={addStageQualityCheckpoint}
        onCreatePlan={(operationId) => { setQualityStageDialogOperationId(null); setQualityPlanCreateOperationId(operationId); }}
        onInspect={(checkpointId) => { setQualityStageDialogOperationId(null); openInspectionQueue([checkpointId]); }}
      /> : null}
      {canConfigureWorkOrderQuality && planCreationContext ? <PlanDialog
        open={Boolean(qualityPlanCreateOperationId)}
        onOpenChange={(open) => { if (!open) setQualityPlanCreateOperationId(null); }}
        pending={createQualityPlan.isPending}
        stockCards={qualityWorkspace.data?.stockCards ?? []}
        serverError={createQualityPlan.error ? errorText(createQualityPlan.error) : ''}
        workOrderContext={planCreationContext}
        onSubmit={(data) => {
          const firstCriterion = data.criteria[0];
          const selectedOperation = planStageOperations.find((operation) =>
            operation.name === firstCriterion?.processName &&
            String(operation.sequence + 1) === firstCriterion?.processNumber,
          );
          createQualityPlan.mutate({ data }, { onSuccess: (plan) => {
            setQualityPlanCreateOperationId(null);
            refresh();
            if (selectedOperation) {
              addStageQualityCheckpoint(selectedOperation.id, plan.id, `${selectedOperation.name} · ${plan.name}`);
            } else if (qualityPlanCreateOperationId) {
              setQualityActionNotice('Plan kaydedildi; iş emrindeki aşama eşlemesi bulunamadığı için kontrol sırasına eklenmedi.');
              setQualityStageDialogOperationId(qualityPlanCreateOperationId);
            }
          } });
        }}
      /> : null}
     {canPlan && canExecute && canEditQuality ? <CheckpointDialog open={checkpointSetupOpen} onOpenChange={setCheckpointSetupOpen} workOrder={qualityWorkspace.data?.workOrders.find((item) => item.id === id) ?? null} workspace={qualityWorkspace.data} pending={replaceQualityCheckpoints.isPending} serverError={replaceQualityCheckpoints.error ? errorText(replaceQualityCheckpoints.error) : ''} onSubmit={saveQualityCheckpointSchedule} /> : null}
     <InspectionDialog key={inspectionQueue[0] ?? 'closed-work-order-inspection'} open={inspectionQueue.length > 0} onOpenChange={(open) => { if (!open) { setInspectionQueue([]); setTransitionAfterQuality(null); } }} workspace={qualityWorkspace.data} initialWorkOrderId={id} initialStage="process" initialCheckpointId={inspectionQueue[0]} pending={createQualityInspection.isPending} serverError={createQualityInspection.error ? errorText(createQualityInspection.error) : ''} onSubmit={(data) => createQualityInspection.mutate({ data }, { onSuccess: handleQualityInspectionSaved })} workspaceLoading={qualityWorkspace.isLoading && !qualityWorkspace.data} workspaceError={qualityWorkspace.isError ? 'Kalite kontrol planları yüklenemedi.' : ''} onRetryWorkspace={() => void qualityWorkspace.refetch()} />
   </div>;
}

function isQualityControlOperation(operation: WorkOrderExecution['operations'][number]) {
  const label = `${operation.name} ${operation.station ?? ''}`.toLocaleLowerCase('tr-TR');
  return label.includes('kalite') || label.includes('quality');
}

function defaultQualityStageOperationId(
  entryOperationId: string | null,
  operations: WorkOrderExecution['operations'],
) {
  const stages = operations.filter((operation) => !isQualityControlOperation(operation));
  const candidates = stages.length ? stages : operations;
  const entry = operations.find((operation) => operation.id === entryOperationId);
  if (!entry) return candidates[0]?.id ?? '';
  if (!isQualityControlOperation(entry)) return entry.id;

  const previousStages = candidates
    .filter((operation) => operation.sequence < entry.sequence)
    .sort((left, right) => left.sequence - right.sequence);
  const activePrevious = previousStages.filter((operation) => operation.status === 'in_progress');
  if (activePrevious.length) return activePrevious[activePrevious.length - 1]!.id;
  const completedPrevious = previousStages.filter((operation) => operation.status === 'completed');
  if (completedPrevious.length) return completedPrevious[completedPrevious.length - 1]!.id;
  return previousStages.at(-1)?.id ?? candidates[0]?.id ?? entry.id;
}

function WorkOrderQualityStageDialog({
  open,
  onOpenChange,
  entryOperationId,
  workOrder,
  operations,
  checkpoints,
  workspace,
  workspaceLoading,
  workspaceError,
  onRetryWorkspace,
  canEdit,
  canCreatePlan,
  pending,
  serverError,
  onAddCheckpoint,
  onCreatePlan,
  onInspect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entryOperationId: string | null;
  workOrder: WorkOrder;
  operations: WorkOrderExecution['operations'];
  checkpoints: WorkOrderExecution['qualityCheckpoints'];
  workspace?: QualityWorkspace;
  workspaceLoading: boolean;
  workspaceError: boolean;
  onRetryWorkspace: () => void;
  canEdit: boolean;
  canCreatePlan: boolean;
  pending: boolean;
  serverError: string;
  onAddCheckpoint: (operationId: string, planId: string, label: string) => void;
  onCreatePlan: (operationId: string) => void;
  onInspect: (checkpointId: string) => void;
}) {
  const [stageOperationId, setStageOperationId] = useState('');
  const stages = operations.filter((operation) => !isQualityControlOperation(operation));
  const stageOptions = stages.length ? stages : operations;
  const selectedStage = stageOptions.find((operation) => operation.id === stageOperationId);

  useEffect(() => {
    if (open) setStageOperationId(defaultQualityStageOperationId(entryOperationId, operations));
  }, [open, entryOperationId, operations]);

  const plans = (workspace?.controlPlans ?? []).filter((plan) =>
    plan.isActive &&
    plan.stage === 'process' &&
    (!plan.stockCardId || plan.stockCardId === workOrder.stockCardId) &&
    selectedStage &&
    criteriaForQualityOperation(plan.criteria, selectedStage).length > 0,
  );
  const statusLabel = (status: string) => status === 'passed'
    ? 'Onaylandı'
    : status === 'failed' ? 'Uygunsuz · yeniden kontrol gerekli' : 'Kontrol bekliyor';

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Aşamaya ait kalite planı</DialogTitle>
        <DialogDescription>
          {workOrder.workOrderNumber} için operasyon aşamasını seçin. Yalnızca bu aşamaya eşleşen aktif plan ve kontrol maddeleri gösterilir.
        </DialogDescription>
      </DialogHeader>
      {operations.length ? <div className="space-y-4">
        <label className="block">
          <span className="control-label">Kontrol edilecek üretim aşaması</span>
          <select
            className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={selectedStage?.id ?? ''}
            onChange={(event) => setStageOperationId(event.target.value)}
            data-testid="select-work-order-quality-stage"
          >
            {stageOptions.map((operation) => <option key={operation.id} value={operation.id}>
              {operation.sequence + 1}. {operation.name} · {operation.status === 'completed' ? 'Tamamlandı' : operation.status === 'in_progress' ? 'Devam ediyor' : operation.status === 'skipped' ? 'Atlandı' : 'Bekliyor'}
            </option>)}
          </select>
        </label>
        {selectedStage?.status === 'skipped' ? <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Bu aşama atlanmış. Kalite kontrolünü bağlamadan önce iş emri operasyon durumunu doğrulayın.</p> : null}
        {workspaceLoading ? <div className="space-y-2"><Skeleton className="h-16 w-full" /><Skeleton className="h-24 w-full" /></div>
          : workspaceError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"><span>Kalite planları yüklenemedi.</span><Button type="button" variant="outline" size="sm" onClick={onRetryWorkspace}>Yeniden dene</Button></div>
          : workspace ? plans.length ? <div className="space-y-3">
          {plans.map((plan) => {
            const criteria = criteriaForQualityOperation(plan.criteria, selectedStage);
            const existing = checkpoints.find((checkpoint) =>
              checkpoint.kind === 'process' &&
              checkpoint.operationId === selectedStage?.id &&
              checkpoint.planId === plan.id,
            );
            const canInspect = Boolean(
              existing &&
              existing.status !== 'passed' &&
              selectedStage?.status === 'completed' &&
              canEdit,
            );
            return <section key={plan.id} className="rounded-lg border border-border bg-background p-3" data-testid={`quality-stage-plan-${plan.id}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">{plan.name}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">Proses kontrolü · Rev. {plan.revision} · {criteria.length} kontrol maddesi</p>
                </div>
                {existing ? <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${existing.status === 'passed' ? 'bg-emerald-100 text-emerald-800' : existing.status === 'failed' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900'}`}>{statusLabel(existing.status)}</span> : null}
              </div>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {criteria.map((criterion) => <li key={criterion.id} className="rounded-md border border-border/70 px-2.5 py-2">
                  <p className="text-xs font-medium">{criterion.name}{criterion.required ? <span className="ml-1 text-destructive">*</span> : null}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {criterion.method.replaceAll('_', ' ')}
                    {criterion.targetValue ? ` · Hedef: ${criterion.targetValue}` : ''}
                    {criterion.lowerLimit !== null ? ` · Alt: ${criterion.lowerLimit}` : ''}
                    {criterion.upperLimit !== null ? ` · Üst: ${criterion.upperLimit}` : ''}
                    {criterion.unit ? ` · ${criterion.unit}` : ''}
                  </p>
                </li>)}
              </ul>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10px] text-muted-foreground">
                  {existing
                    ? existing.status === 'passed'
                      ? 'Bu aşamanın kalite onayı tamamlandı.'
                      : selectedStage?.status === 'completed'
                        ? 'Onay verilene kadar sonraki operasyon başlatılamaz.'
                        : 'Kontrol formu, bu operasyon tamamlandıktan sonra açılır.'
                    : selectedStage?.status === 'completed'
                      ? 'Kontrol kaydı tamamlandığında sonraki operasyon için onay durumu güncellenir.'
                      : 'Plan aşamaya bağlanır; kontrol, operasyon tamamlandıktan sonra kaydedilir.'}
                </p>
                {existing
                  ? canInspect ? <Button type="button" size="sm" onClick={() => onInspect(existing.id)}>{existing.status === 'failed' ? 'Yeniden kontrol kaydet' : 'Kontrolü kaydet'}</Button> : null
                  : canEdit ? <Button type="button" size="sm" disabled={pending || !selectedStage} onClick={() => selectedStage && onAddCheckpoint(selectedStage.id, plan.id, `${selectedStage.name} · ${plan.name}`)}>Bu aşamaya ekle</Button>
                    : <span className="text-[10px] text-muted-foreground">Planı bağlamak için kalite düzenleme yetkisi gerekir.</span>}
              </div>
            </section>;
          })}
        </div> : <div className="space-y-3 rounded-md border border-dashed border-border p-4 text-center">
          <p className="text-xs text-muted-foreground">{selectedStage ? `${selectedStage.name} aşaması için etkin ve eşleşen proses kontrol planı bulunmuyor.` : 'Kontrol edilecek bir üretim aşaması seçin.'}</p>
          {selectedStage && canCreatePlan ? <Button type="button" size="sm" onClick={() => onCreatePlan(selectedStage.id)}><Plus className="size-4" />Bu aşamaya proses kontrol planı ekle</Button> : null}
          {selectedStage && !canCreatePlan ? <p className="text-[10px] text-amber-800">{workOrder.stockCardId ? 'Plan oluşturmak için kalite düzenleme yetkisi gerekir.' : 'Önce iş emrini bir stok kartına bağlayın.'}</p> : null}
        </div> : <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <p>Kalite planları henüz yüklenmedi.</p>
          <p>İş emrinden çıkmadan yeniden deneyebilir veya kalite çalışma alanının yüklenmesini bekleyebilirsiniz.</p>
        </div>}
        {serverError ? <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">{serverError}</p> : null}
      </div> : <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">Bu iş emrinde üretim operasyonu tanımlı değil.</p>}
    </DialogContent>
  </Dialog>;
}

function WorkOrderOperationQualityPanel({
  workOrder,
  operation,
  operationNumber,
  checkpoints,
  workspace,
  canViewQuality,
  canEditQuality,
  canConfigureCheckpoints,
  loading,
  error,
  onRetry,
  onConfigure,
  onCreatePlan,
  onInspect,
}: {
  workOrder: WorkOrder;
  operation: WorkOrderExecution['operations'][number];
  operationNumber: number;
  checkpoints: WorkOrderExecution['qualityCheckpoints'];
  workspace?: QualityWorkspace;
  canViewQuality: boolean;
  canEditQuality: boolean;
  canConfigureCheckpoints: boolean;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onConfigure: (operationId: string) => void;
  onCreatePlan: (operationId: string) => void;
  onInspect: (checkpointId: string) => void;
}) {
  const operationCheckpoints = checkpoints.filter((checkpoint) => checkpoint.operationId === operation.id && checkpoint.kind !== 'final');
  const activeProcessPlans = (workspace?.controlPlans ?? []).filter((plan) =>
    plan.isActive &&
    plan.stage === 'process' &&
    (!plan.stockCardId || plan.stockCardId === workOrder.stockCardId) &&
    criteriaForQualityOperation(plan.criteria, operation).length > 0,
  );
  const statusLabel = (status: string) => status === 'passed' ? 'Onaylandı' : status === 'failed' ? 'Uygunsuz' : 'Kontrol bekliyor';
  const formatCriterion = (criterion: QualityWorkspace['controlPlans'][number]['criteria'][number]) => {
    const targets = [
      criterion.targetValue ? `Hedef: ${criterion.targetValue}` : '',
      criterion.lowerLimit !== null ? `Alt sınır: ${criterion.lowerLimit}` : '',
      criterion.upperLimit !== null ? `Üst sınır: ${criterion.upperLimit}` : '',
      criterion.unit ? `Birim: ${criterion.unit}` : '',
    ].filter(Boolean);
    return targets.length ? targets.join(' · ') : `${criterion.method.replaceAll('_', ' ')} kontrolü`;
  };
  const renderCriteria = (criteria: QualityWorkspace['controlPlans'][number]['criteria']) => criteria.length
    ? <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">{criteria.map((criterion) => <li key={criterion.id} className="rounded-md border border-border/70 bg-background px-2.5 py-2"><p className="text-[10px] font-semibold">{criterion.name}{criterion.required ? <span className="ml-1 text-rose-600">*</span> : null}</p><p className="mt-0.5 text-[9px] text-muted-foreground">{formatCriterion(criterion)}</p></li>)}</ul>
    : <p className="mt-2 text-[10px] text-muted-foreground">Bu planda kontrol kriteri tanımlanmamış.</p>;

  return <section className="sm:col-span-4 rounded-lg border border-sky-100 bg-sky-50/50 p-3" data-testid={`work-order-quality-controls-${operation.id}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2"><ClipboardList className="size-3.5 text-sky-700" /><p className="text-[10px] font-bold text-slate-800">Bu operasyonun kalite kontrolü</p></div>
       {canConfigureCheckpoints ? operationCheckpoints.length === 0 && activeProcessPlans.length === 0
         ? <div className="flex flex-wrap justify-end gap-2">
           <Button type="button" variant="outline" className="h-7 text-[9px]" onClick={() => onConfigure(operation.id)}>Aşama planlarını görüntüle</Button>
           <Button type="button" className="h-7 text-[9px]" disabled={!workOrder.stockCardId} onClick={() => onCreatePlan(operation.id)}><Plus className="size-3.5" />Proses kontrol planı ekle</Button>
         </div>
          : <Button type="button" variant="outline" className="h-7 text-[9px]" onClick={() => onConfigure(operation.id)}>{operationCheckpoints.length === 0 && activeProcessPlans.length > 0 ? 'Kontrol sırasına bağla' : 'Aşama kalite planları'}</Button>
         : null}
    </div>
    {!canViewQuality ? <p className="mt-2 text-[10px] text-muted-foreground">Kontrol kriterlerini görüntülemek için Kalite Kontrol görüntüleme yetkisi gerekir.</p>
      : loading ? <div className="mt-3 space-y-2"><Skeleton className="h-5 w-48" /><Skeleton className="h-12 w-full" /></div>
        : error ? <div role="alert" className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-rose-700"><span>Kalite kontrol planları yüklenemedi.</span><Button type="button" variant="outline" className="h-7 text-[9px]" onClick={onRetry}>Yeniden dene</Button></div>
          : operationCheckpoints.length ? <div className="mt-2 space-y-2">
            {operationCheckpoints.map((checkpoint) => {
              const plan = workspace?.controlPlans.find((candidate) => candidate.id === checkpoint.planId);
              const canInspectNow = checkpoint.status !== 'passed' && (
                (checkpoint.kind === 'first_sample' && operation.status === 'pending') ||
                (checkpoint.kind === 'process' && operation.status === 'completed')
              );
              const checkpointDescription = checkpoint.kind === 'first_sample'
                ? 'İlk numune onayı operasyon başlatılmadan önce tamamlanır.'
                : 'Proses kontrolü bu operasyon tamamlandıktan sonra, sonraki adıma geçmeden önce tamamlanır.';
              return <div key={checkpoint.id} className="rounded-md border border-border bg-background p-3" data-testid={`quality-checkpoint-${checkpoint.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div><p className="text-[10px] font-semibold">{checkpoint.label || plan?.name || 'Kalite kontrolü'}</p><p className="mt-0.5 text-[9px] text-muted-foreground">{plan?.name ?? 'Kontrol planı bulunamadı'} · {checkpointDescription}</p></div>
                  <span className={`rounded-full px-2 py-1 text-[9px] font-semibold ${checkpoint.status === 'passed' ? 'bg-emerald-100 text-emerald-800' : checkpoint.status === 'failed' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900'}`}>{statusLabel(checkpoint.status)}</span>
                </div>
                {plan ? renderCriteria(criteriaForQualityOperation(plan.criteria, operation)) : <p className="mt-2 text-[10px] text-rose-700">Bağlı kontrol planı bulunamadı; kalite sırasını düzenleyin.</p>}
                {checkpoint.latestInspectionNumber ? <p className="mt-2 text-[9px] text-muted-foreground">Son muayene: {checkpoint.latestInspectionNumber}</p> : null}
                {canInspectNow && canEditQuality ? <Button type="button" className="mt-2 h-8 text-[10px]" onClick={() => onInspect(checkpoint.id)}>{checkpoint.status === 'failed' ? 'Yeniden kontrol kaydet' : 'Kontrolü kaydet'}</Button> : null}
                {canInspectNow && !canEditQuality ? <p className="mt-2 text-[10px] text-amber-800">Kontrolü kaydetmek için Kalite Kontrol düzenleme yetkisi gerekir.</p> : null}
                {!canInspectNow && checkpoint.status !== 'passed' ? <p className="mt-2 text-[9px] text-muted-foreground">{checkpoint.kind === 'process' ? 'Kontrol, operasyon tamamlandıktan sonra açılır.' : 'İlk numune kontrolü bu operasyon başlatılmadan önce tamamlanmalıdır.'}</p> : null}
              </div>;
            })}
          </div>
            : activeProcessPlans.length ? <div className="mt-2 space-y-2">
              <p className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-[10px] text-amber-950">Etkin plan ürün için hazır, ancak bu iş emrinin kontrol sırasına eklenmemiş. Eklenene kadar kalite onayı sonraki operasyonları durdurmaz.</p>
              {activeProcessPlans.map((plan) => <div key={plan.id} className="rounded-md border border-border bg-background p-3"><p className="text-[10px] font-semibold">{plan.name} <span className="font-normal text-muted-foreground">· Rev. {plan.revision}</span></p>{renderCriteria(criteriaForQualityOperation(plan.criteria, operation))}</div>)}
              {canConfigureCheckpoints ? <p className="text-[9px] text-muted-foreground">Bağlamak için yukarıdaki “Kontrol sırasına bağla” düğmesini kullanın.</p> : <p className="text-[9px] text-muted-foreground">Kontrol sırasını tanımlamak için iş emri planlama ve kalite düzenleme yetkisi gerekir.</p>}
            </div>
              : <div className="mt-2"><p className="text-[10px] text-muted-foreground">Bu aşama için etkin proses kontrol planı yok.</p></div>}
  </section>;
}

function ProductionStockReceiptPanel({
  work,
  execution,
  executionLoading,
  executionError,
  onRetryExecution,
  onSuccess,
}: {
  work: WorkOrder;
  execution?: WorkOrderExecution;
  executionLoading: boolean;
  executionError: unknown | null;
  onRetryExecution: () => void;
  onSuccess: () => void;
}) {
  const warehouses = useGetWarehouses();
  const stockCards = useGetStockCards();
  const createReceipt = useCreateWorkOrderStockReceipt();
  const [warehouseId, setWarehouseId] = useState('');
  const [locationId, setLocationId] = useState('');
  const warehouseOptions = warehouses.data ?? [];
  const productionWarehouseOptions = warehouseOptions.filter((warehouse) =>
    warehouse.type === 'normal' || warehouse.type === 'consignment',
  );
  const selectedWarehouseId = productionWarehouseOptions.some((warehouse) => warehouse.id === warehouseId)
    ? warehouseId
    : productionWarehouseOptions[0]?.id ?? '';
  const shelfLocations = useGetWarehouseStockLocations(selectedWarehouseId, {
    query: {
      queryKey: getGetWarehouseStockLocationsQueryKey(selectedWarehouseId),
      enabled: Boolean(selectedWarehouseId),
      refetchOnMount: 'always',
    },
  });
  const warehouseSettings = useGetStockWarehouseSettings(work.stockCardId ?? '', {
    query: {
      queryKey: getGetStockWarehouseSettingsQueryKey(work.stockCardId ?? ''),
      enabled: Boolean(work.stockCardId && selectedWarehouseId),
      refetchOnMount: 'always',
    },
  });
  const preferredLocationId = warehouseSettings.data?.find((setting) => setting.warehouseId === selectedWarehouseId)?.defaultLocationId ?? '';
  const unit = stockCards.data?.find((card) => card.id === work.stockCardId)?.mainUnit ?? '';
  const receipt = execution?.productionReceipt;
  const cost = useGetWorkOrderCostBreakdown(work.id, {
    query: {
      queryKey: getGetWorkOrderCostBreakdownQueryKey(work.id),
      enabled: !receipt,
    },
  });
  const receiptWarehouseType = warehouseOptions.find((warehouse) => warehouse.id === receipt?.warehouseId)?.type;
  const awaitingFinalQuality = Boolean(
    execution?.qualityGateRequired &&
    execution.qualityGateStatus === 'pending' &&
    !execution.productionReceiptRecorded,
  );
  const awaitingQualityResolution = (execution?.qualityHeldQuantity ?? 0) > 0;
  const calculatedOutput = cost.data?.outputQuantity ?? 0;
  const costReady = cost.data?.status === 'ready' && cost.data.unitCost !== null && calculatedOutput > 0;
  useEffect(() => {
    if (receipt || !work.stockCardId || !selectedWarehouseId || warehouseSettings.isLoading || shelfLocations.isLoading) return;
    const preferredIsActive = preferredLocationId && shelfLocations.data?.some(
      (location) => location.id === preferredLocationId && location.isActive === 'active',
    );
    setLocationId(preferredIsActive ? preferredLocationId : '');
  }, [
    receipt, work.stockCardId, selectedWarehouseId, preferredLocationId,
    warehouseSettings.isLoading, shelfLocations.data, shelfLocations.isLoading,
  ]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!selectedWarehouseId || !costReady || awaitingFinalQuality || awaitingQualityResolution || createReceipt.isPending) return;
    createReceipt.mutate(
      { id: work.id, data: { warehouseId: selectedWarehouseId, locationId: locationId || null } },
      { onSuccess },
    );
  };

  return <Panel className="mt-3">
    <div className="border-b border-border p-4">
      <p className="control-label">Üretim stoğu</p>
      <h2 className="mt-1 text-sm font-bold">Tamamlanan üretimi depoya al</h2>
      <p className="mt-1 text-[10px] text-muted-foreground">Stoğa giriş miktarı kalite onaylı üretimden; FIFO birim maliyeti gerçek malzeme, işçilik ve genel üretim giderlerinden hesaplanır.</p>
    </div>
    {receipt ? <div className="flex flex-wrap items-center justify-between gap-3 p-4" data-testid="production-stock-receipt-summary">
      <div>
        {receiptWarehouseType === 'quarantine'
          ? <p className="text-xs font-semibold text-amber-800">Üretim miktarı karantinaya alındı; normal stoğa açılmadı</p>
          : execution?.qualityGateRequired && execution.qualityGateStatus === 'pending'
            ? <p className="text-xs font-semibold text-red-800">Bu stok girişi için Final kalite onayı eksik</p>
            : (execution?.qualityHeldQuantity ?? 0) > 0
              ? <p className="text-xs font-semibold text-amber-800">Karantina çözülmeden sevke hazır değil</p>
              : execution?.qualityGateRequired && execution.qualityGateStatus === 'passed'
                ? <p className="text-xs font-semibold text-emerald-800">Sevk edilebilir — Final kalite onaylandı ve mamul stoğa alındı</p>
                : <p className="text-xs font-semibold text-emerald-800">Üretim stoğa alındı</p>}
        <p className="mt-1 text-xs">{receipt.quantity.toLocaleString('tr-TR')} {unit} · {receipt.warehouseName} · {receipt.locationCode ? `${receipt.locationCode} · ` : ''}{receipt.locationName}</p>
        {execution?.qualityHeldQuantity ? <p className="mt-1 text-xs font-semibold text-amber-800">{execution.qualityHeldQuantity.toLocaleString('tr-TR')} {unit} kalite karantinasında; kullanılamaz ve sevk edilemez.</p> : null}
        {execution?.qualityGateRequired && execution.qualityGateStatus === 'pending' && execution.productionReceiptRecorded
          ? <p className="mt-1 text-xs text-red-800">Bu kayıt kalite kapısı devreye alınmadan önce oluşturulmuş olabilir. Stoğu kullanmadan önce Kalite bölümünde kontrol edip mevcut bakiyeyi ayrıca değerlendirin.</p>
          : null}
      </div>
      <p className="text-[10px] text-muted-foreground">Bu iş emri için üretim stok hareketi kaydedildi.</p>
    </div> : <div className="space-y-3 p-4">
      {executionError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800"><span>Üretim koli bilgileri yüklenemedi.</span><Button type="button" variant="outline" className="h-7 text-xs" onClick={onRetryExecution}>Tekrar dene</Button></div> : null}
      {executionLoading ? <p className="text-xs text-muted-foreground">Paketlenen miktar yükleniyor…</p> : null}
      {!executionLoading && !executionError && !work.stockCardId ? <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Bu iş emri mamul stok kartına bağlı olmadığı için stoğa alınamaz.</p> : null}
      {!executionLoading && !executionError && work.stockCardId && execution?.packedQuantity === 0 ? <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Önce üretilen miktarları aktif koli kayıtlarıyla kaydedin.</p> : null}
      {awaitingFinalQuality || awaitingQualityResolution ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
        <div><p className="font-semibold">{awaitingQualityResolution ? "Kalite karantinası çözülmeli" : "Final kalite kontrolü gerekli"}</p><p className="mt-1">Red miktarı yeniden kontrol veya kesin fire kararı gelene kadar mamul maliyeti ve stok aktarımına dahil edilmez.</p></div>
        <Link href="/quality" className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground">Kalite kontrolünü aç</Link>
      </div> : null}
      {execution?.packedQuantity ? <>
        <div className="rounded-md bg-muted/40 px-3 py-2 text-xs">
          <span className="font-semibold">Kalite onaylı stoğa girecek miktar:</span> {calculatedOutput.toLocaleString('tr-TR')} {unit} · {execution.cartonCount} aktif koli
          {execution.remainingQuantity > 0 ? <p className="mt-1 text-[10px] text-amber-800">Paketlenmeyen veya kesin fire olarak kaydedilen miktar stoğa alınmaz.</p> : null}
        </div>
        {cost.isError ? <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">Üretim maliyeti hesaplanamadı. Bağlantı ve maliyet ayarlarını kontrol edin.</div> : null}
        {cost.data ? <div className="grid gap-2 rounded-md border border-sky-200 bg-sky-50/60 p-3 text-xs sm:grid-cols-4">
          <div><span className="block text-[10px] text-muted-foreground">Direkt malzeme</span><strong>{money(cost.data.directMaterials)}</strong></div>
          <div><span className="block text-[10px] text-muted-foreground">Direkt işçilik</span><strong>{money(cost.data.directLabor)}</strong></div>
          <div><span className="block text-[10px] text-muted-foreground">Genel üretim gideri</span><strong>{money(cost.data.generalOverhead)}</strong></div>
          <div><span className="block text-[10px] text-muted-foreground">Toplam maliyet</span><strong>{money(cost.data.totalCost)}</strong></div>
          {cost.data.status === 'ready' && cost.data.unitCost !== null ? <p className="sm:col-span-4 border-t border-sky-200 pt-2 font-semibold">Hesaplanan birim maliyet: {money(cost.data.unitCost)} / {unit}</p> : null}
          {cost.data.missingPrerequisites.length ? <ul className="sm:col-span-4 list-disc space-y-1 pl-4 text-[10px] text-amber-900">{cost.data.missingPrerequisites.map((item) => <li key={item}>{item}</li>)}</ul> : null}
        </div> : null}
        {warehouses.isError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800"><span>Depolar yüklenemedi.</span><Button type="button" variant="outline" className="h-7 text-xs" onClick={() => void warehouses.refetch()}>Tekrar dene</Button></div> : null}
        {shelfLocations.isError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800"><span>Raflar yüklenemedi.</span><Button type="button" variant="outline" className="h-7 text-xs" onClick={() => void shelfLocations.refetch()}>Tekrar dene</Button></div> : null}
        {warehouseSettings.isError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800"><span>Stok kartının varsayılan raf ayarı yüklenemedi.</span><Button type="button" variant="outline" className="h-7 text-xs" onClick={() => void warehouseSettings.refetch()}>Tekrar dene</Button></div> : null}
        {!warehouses.isLoading && !warehouses.isError && productionWarehouseOptions.length === 0 ? <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Üretim girişi için normal veya emanet depo tanımlayın; karantina/hurda depoları kabul edilen mamul hedefi olamaz. <Link href="/stock" className="font-semibold underline">Depo ayarlarını aç</Link>.</p> : null}
        {productionWarehouseOptions.length > 0 && !awaitingFinalQuality && !awaitingQualityResolution ? <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto]" onSubmit={submit}>
          <label><span className="control-label">Hedef depo</span><select required value={selectedWarehouseId} onChange={(event) => { setWarehouseId(event.target.value); setLocationId(''); }} disabled={warehouses.isLoading || createReceipt.isPending} className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" data-testid="select-production-stock-warehouse">{productionWarehouseOptions.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}</select></label>
          <label><span className="control-label">Hedef raf</span><select value={locationId} onChange={(event) => setLocationId(event.target.value)} disabled={shelfLocations.isLoading || warehouseSettings.isLoading || createReceipt.isPending} className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" data-testid="select-production-stock-location">
            <option value="">{shelfLocations.isLoading ? 'Raflar yükleniyor…' : 'Rafı belirlenmemiş'}</option>
            {(shelfLocations.data ?? []).filter((location) => location.isActive === 'active').map((location) => <option key={location.id} value={location.id}>{location.code} · {location.name}</option>)}
          </select>{preferredLocationId ? <span className="mt-1 block text-[10px] text-muted-foreground">Stok kartının varsayılan rafı seçildi; isterseniz değiştirebilirsiniz.</span> : null}</label>
          <div className="flex items-end"><Button type="submit" disabled={createReceipt.isPending || warehouses.isLoading || warehouses.isError || !selectedWarehouseId || !costReady || cost.isLoading} className="h-9 w-full text-xs sm:w-auto" data-testid="button-create-production-stock-receipt">{createReceipt.isPending ? 'Kaydediliyor…' : 'Üretimi stoğa al'}</Button></div>
        </form> : null}
        {createReceipt.error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">{errorText(createReceipt.error)}</p> : null}
        <p className="text-[10px] text-muted-foreground">Üretim birim maliyetini operatör girmez. Bu işlem hesaplanan maliyetle bir kez stoğa aktarılır; kalite karantinası çözülmeden aktarım yapılamaz.</p>
      </> : null}
    </div>}
  </Panel>;
}
export function ComingSoonPage({ title, icon: Icon, description }: { title: string; icon: ComponentType<{ className?: string }>; description: string }) {
  return <div className="animate-rise"><PageHeader eyebrow="Üretim modülü" title={title} description={description} /><div className="grid min-h-[calc(100dvh-170px)] place-items-center"><div className="max-w-md text-center"><div className="mx-auto grid size-14 place-items-center rounded-xl bg-sky-100 text-sky-700"><Icon className="size-7" /></div><h1 className="mt-5 text-2xl font-bold text-[#18324c]">{title}</h1><p className="mt-3 text-sm leading-6 text-muted-foreground">{description}</p><Badge variant="secondary" className="mt-5 border border-sky-200 bg-sky-50 text-sky-800">Yakında</Badge><p className="mt-4 text-xs text-muted-foreground">Bu modül için API bağlantısı bulunmuyor. Bu alanda sahte kayıt veya metrik gösterilmiyor.</p><div className="mt-6 flex justify-center gap-2"><Link href="/dashboard" className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground" data-testid="link-coming-dashboard">Dashboard</Link><Link href="/orders" className="inline-flex h-8 items-center rounded-md border border-input px-3 text-xs font-semibold hover:bg-muted" data-testid="link-coming-orders">Siparişlere git</Link></div></div></div></div>;
}

const settingsGroups = [
  {
    title: 'VERİ VE ORTAM',
    items: [
      { title: 'Veri Tabanı', description: 'Test / Canlı ortam seçimi', icon: Settings2 },
    ],
  },
  {
    title: 'FİRMA',
    items: [
      { title: 'Firma Markası', description: 'Uygulama adı ve logo', icon: Image },
      { title: 'Kullanıcılar ve Yetkiler', description: 'Çalışan menüleri ve rol yetkileri', icon: UsersRound },
      { title: 'Firma Bilgileri', description: 'Firma profili ve temel bilgiler', icon: Building2 },
    ],
  },
  {
    title: 'FİNANS',
    items: [
      { title: 'Ücretler', description: 'Saatlik ücret hesaplama formülleri', icon: Coins },
      { title: 'Döviz Takibi', description: 'TCMB günlük gösterge kurları', icon: TrendingUp },
    ],
  },
  {
    title: 'OPERASYON',
    items: [
      { title: 'Sabit Tanımlar', description: 'Operasyonel temel listeler', icon: Layers3 },
      { title: 'Ölçü Birimleri', description: 'Stok kartlarında kullanılan birimler', icon: Ruler },
      { title: 'Sevk Parametreleri', description: 'Sevkiyat akışının kuralları', icon: Truck },
      { title: 'Belge Numaraları', description: 'Belge serileri ve numara düzeni', icon: Hash },
      { title: 'Etiket Dizaynı', description: 'Etiket çıktısı ve kalibrasyon', icon: Tags },
    ],
  },
  {
    title: 'BAĞLANTILAR',
    items: [
      { title: 'E-posta', description: 'Bildirim ve gönderim ayarları', icon: Mail },
      { title: 'Entegrasyon', description: 'Harici sistem bağlantıları', icon: PlugZap },
      { title: 'Otopilot', description: 'Otomatik iş akışı tercihleri', icon: Workflow },
    ],
  },
  {
    title: 'KAYITLAR',
    items: [
      { title: 'İşlem Geçmişi', description: 'Değişikliklerin izlenebilir kaydı', icon: ScrollText },
    ],
  },
];

function CompanyInformationSettings() {
  const companies = useGetCompanies();
  const context = useSignedInOrganizationContext();
  const company = companies.data?.[0];

  return <section className="max-w-3xl space-y-3" data-testid="panel-company-information">
    <div className="rounded-lg border border-border bg-white p-4">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sky-50 text-sky-700"><Building2 className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-[#18324c]">Firma Bilgileri</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Bu çalışma alanına bağlı gerçek firma kaydı.</p>
        </div>
        {context.data?.isOwner ? <Link href="/organization" className="inline-flex h-8 shrink-0 items-center rounded-md border border-border px-3 text-xs font-semibold text-[#26747a] hover:bg-slate-50" data-testid="link-manage-company-information">Firma kaydını yönet</Link> : null}
      </div>
      {companies.isLoading ? <div className="mt-4 h-16 animate-pulse rounded-md bg-slate-100" aria-label="Firma bilgileri yükleniyor" data-testid="status-company-information-loading" /> :
        companies.isError ? <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800" role="alert" data-testid="error-company-information"><span>Firma bilgileri alınamadı.</span><button type="button" onClick={() => void companies.refetch()} className="font-semibold underline" data-testid="button-retry-company-information">Tekrar dene</button></div> :
          company ? <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-md bg-slate-50 p-3"><dt className="control-label">FİRMA ADI</dt><dd className="mt-1 break-words text-sm font-semibold text-[#294950]" data-testid="text-company-information-name">{company.name}</dd></div>
            <div className="rounded-md bg-slate-50 p-3"><dt className="control-label">FİRMA KODU</dt><dd className="mt-1 font-mono text-sm font-semibold text-[#294950]" data-testid="text-company-information-code">{company.code}</dd></div>
            <div className="rounded-md bg-slate-50 p-3"><dt className="control-label">VERGİ NUMARASI</dt><dd className="mt-1 break-words text-sm font-medium text-[#294950]" data-testid="text-company-information-tax-number">{company.taxNumber || 'Belirtilmemiş'}</dd></div>
            <div className="rounded-md bg-slate-50 p-3"><dt className="control-label">VERGİ DAİRESİ</dt><dd className="mt-1 break-words text-sm font-medium text-[#294950]" data-testid="text-company-information-tax-office">{company.taxOffice || 'Belirtilmemiş'}</dd></div>
            <div className="rounded-md bg-slate-50 p-3"><dt className="control-label">TİCARET SİCİL NUMARASI</dt><dd className="mt-1 break-words text-sm font-medium text-[#294950]" data-testid="text-company-information-trade-registry">{company.tradeRegistryNumber || 'Belirtilmemiş'}</dd></div>
            <div className="rounded-md bg-slate-50 p-3"><dt className="control-label">TELEFON</dt><dd className="mt-1 break-words text-sm font-medium text-[#294950]" data-testid="text-company-information-phone">{company.phone || 'Belirtilmemiş'}</dd></div>
            <div className="rounded-md bg-slate-50 p-3"><dt className="control-label">E-POSTA</dt><dd className="mt-1 break-words text-sm font-medium text-[#294950]" data-testid="text-company-information-email">{company.email || 'Belirtilmemiş'}</dd></div>
            <div className="rounded-md bg-slate-50 p-3 sm:col-span-2"><dt className="control-label">ADRES</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm font-medium text-[#294950]" data-testid="text-company-information-address">{company.address || 'Belirtilmemiş'}</dd></div>
          </dl> : <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900" data-testid="state-company-information-empty">Bu hesap için henüz firma kaydı bulunmuyor. Firma kaydı oluşturmak için Organizasyon bölümünü kullanın.</div>}
      <p className="mt-3 text-[10px] leading-4 text-muted-foreground">Vergi, adres ve iletişim bilgilerini firma sahibi Organizasyon bölümündeki firma kaydından düzenleyebilir.</p>
    </div>
  </section>;
}

function FixedDefinitionsSettings({ onSelectSection }: { onSelectSection: (section: string) => void }) {
  const entries = [
    { title: "Üretim Tanımları", description: "İş merkezleri, vardiyalar ve operasyon tanımları.", href: "/definitions", testId: "link-fixed-definitions-production" },
    { title: "Stok / Depo", description: "Stok kartları, depo ve ürün ambalaj bilgileri.", href: "/stock", testId: "link-fixed-definitions-stock" },
  ];
  const settings = [
    { title: "Ölçü Birimleri", description: "Stok kartlarında kullanılan birimler.", section: "Ölçü Birimleri", testId: "button-fixed-definitions-units" },
    { title: "Sevk Parametreleri", description: "Koli sevkiyatında kullanılan şirket ayarları.", section: "Sevk Parametreleri", testId: "button-fixed-definitions-shipping" },
  ];

  return <section className="max-w-4xl space-y-3" data-testid="panel-fixed-definitions">
    <div className="rounded-lg border border-border bg-white p-4">
      <h2 className="text-sm font-bold text-[#18324c]">Sabit Tanımlar</h2>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">Bu başlık tek bir kayıt tablosu değildir. Tanımlar, kullanıldıkları modülde yönetilir; aynı veriyi ikinci kez oluşturmamak için buradan ilgili ekrana geçin.</p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {entries.map((entry) => <Link key={entry.title} href={entry.href} className="rounded-md border border-border p-3 transition hover:border-sky-300 hover:bg-sky-50/40" data-testid={entry.testId}>
          <strong className="block text-xs text-[#294950]">{entry.title} <span aria-hidden="true">→</span></strong><span className="mt-1 block text-[10px] leading-4 text-muted-foreground">{entry.description}</span>
        </Link>)}
        {settings.map((entry) => <button key={entry.section} type="button" onClick={() => onSelectSection(entry.section)} className="rounded-md border border-border p-3 text-left transition hover:border-sky-300 hover:bg-sky-50/40" data-testid={entry.testId}>
          <strong className="block text-xs text-[#294950]">{entry.title} <span aria-hidden="true">→</span></strong><span className="mt-1 block text-[10px] leading-4 text-muted-foreground">{entry.description}</span>
        </button>)}
      </div>
    </div>
  </section>;
}

function SettingsSectionContent({ section, onSelectSection }: { section: string; onSelectSection: (section: string) => void }) {
  if (section === 'İşlem Geçmişi') return <OperationHistoryPanel />;
  if (section === 'Veri Tabanı') return <DatabaseSettingsPanel />;
  if (section === 'Ücretler') return <HourlyWageInfoPanel />;
  if (section === 'Firma Markası') return <CompanyBrandingSettingsPanel />;
  if (section === 'Firma Bilgileri') return <CompanyInformationSettings />;
  if (section === 'Sabit Tanımlar') return <FixedDefinitionsSettings onSelectSection={onSelectSection} />;
  if (section === 'Döviz Takibi') return <ExchangeRatesSettingsPanel />;
  if (section === 'Belge Numaraları') return <DocumentNumberSettingsPanel />;
  if (section === 'Sevk Parametreleri') return <ShipmentSettingsPanel />;
  if (section === 'Entegrasyon') return <IntegrationsSettings />;
  if (section === 'E-posta') return <EmailSettingsPanel />;
  if (section === 'Ölçü Birimleri') return <StockUnitsManager />;
  if (section === 'Kullanıcılar ve Yetkiler') return <UsersPermissionsPanel />;
  if (section === 'Etiket Dizaynı') return <div className="max-w-4xl space-y-3">
    <CartonLabelSettingsPanel />
    <Panel>
      <div className="border-b border-border p-4">
        <p className="text-xs font-bold">Yazdırma kalibrasyonu</p>
        <p className="mt-1 text-[10px] text-muted-foreground">Etiket çıktısını bu cihazın yazdırma ölçüsüne göre ayarlayın.</p>
      </div>
      <div className="p-4"><CalibrationPanel /></div>
    </Panel>
  </div>;
  if (section === 'Otopilot') return <AutopilotSettingsPanel />;

  return <Panel className="max-w-3xl">
    <div className="flex items-start gap-3 p-5">
      <Settings2 className="mt-0.5 size-5 text-slate-400" />
      <div>
        <p className="text-sm font-bold">{section}</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">Bu ayar için backend veri sözleşmesi henüz bulunmuyor. Uygulama sahte değer veya kayıt göstermiyor.</p>
        <Badge variant="secondary" className="mt-3 border border-amber-200 bg-amber-50 text-[9px] text-amber-800">Kullanılamıyor</Badge>
      </div>
    </div>
  </Panel>;
}

function savedPrintSetting(name: 'scale' | 'width' | 'height', fallback: string) {
  const key = `production-print-${name}`;
  const currentValue = localStorage.getItem(key);
  if (currentValue !== null) return currentValue;
  const suffix = `print-${name}`;
  const previousKey = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
    .find((storageKey) => storageKey?.endsWith(suffix));
  if (!previousKey) return fallback;
  const previousValue = localStorage.getItem(previousKey);
  if (previousValue !== null) localStorage.setItem(key, previousValue);
  localStorage.removeItem(previousKey);
  return previousValue ?? fallback;
}

function CalibrationPanel() {
  const [scale, setScale] = useState(() => savedPrintSetting('scale', '100'));
  const [width, setWidth] = useState(() => savedPrintSetting('width', '50'));
  const [height, setHeight] = useState(() => savedPrintSetting('height', '50'));
  const [saved, setSaved] = useState(false);
  const save = () => { localStorage.setItem('production-print-scale', scale); localStorage.setItem('production-print-width', width); localStorage.setItem('production-print-height', height); setSaved(true); window.setTimeout(() => setSaved(false), 1800); };
  const reset = () => { setScale('100'); setWidth('50'); setHeight('50'); localStorage.removeItem('production-print-scale'); localStorage.removeItem('production-print-width'); localStorage.removeItem('production-print-height'); };
  return <div className="space-y-3"><div className="rounded-md border border-sky-200 bg-sky-50/70 p-3 text-xs leading-5 text-sky-900">Bu kalibrasyon yalnızca bu cihazın tarayıcısında saklanır. Sunucuya, kullanıcı hesabına veya iş kayıtlarına gönderilmez.</div><div className="grid gap-3 md:grid-cols-[1fr_1fr_1fr_auto_auto]"><label><span className="control-label">Ölçek (%)</span><Input type="number" min="50" max="150" value={scale} onChange={(e) => setScale(e.target.value)} data-testid="input-print-scale" /></label><label><span className="control-label">Ölçülen A (mm)</span><Input type="number" value={width} onChange={(e) => setWidth(e.target.value)} data-testid="input-print-width" /></label><label><span className="control-label">Ölçülen B (mm)</span><Input type="number" value={height} onChange={(e) => setHeight(e.target.value)} data-testid="input-print-height" /></label><PrimaryButton className="self-end" onClick={save} data-testid="button-save-print-calibration">Kaydet</PrimaryButton><Button variant="outline" className="self-end text-xs" onClick={reset} data-testid="button-reset-print-calibration">Sıfırla</Button></div>{saved ? <p className="text-xs font-semibold text-emerald-700" data-testid="text-print-calibration-saved">Cihaz ayarı kaydedildi.</p> : null}<p className="text-[10px] leading-5 text-muted-foreground">Tarayıcı yazdırma penceresinde gerçek kağıt ölçüsüne göre test etiketi alın ve gerekirse ölçeği yeniden ayarlayın.</p></div>;
}

const resetCountLabels: Record<string, string> = {
  orders: "Sipariş",
  workOrders: "İş emri",
  workOrderStatusEvents: "İş emri durum kaydı",
  workOrderOperations: "İş emri operasyon kaydı",
  workOrderCartons: "Koli etiketi",
  activities: "Hareket kaydı",
  invoices: "Fatura",
  invoiceLines: "Fatura satırı",
  accountTransactions: "Cari hareket",
  shipments: "Sevkiyat",
  shipmentItems: "Sevkiyat satırı",
  stockCards: "Stok kartı",
  stockMovements: "Stok hareketi",
  stockCostLayers: "Stok maliyet katmanı",
  stockCostAllocations: "Maliyet dağıtımı",
  stockCounts: "Stok sayımı",
  stockCountItems: "Stok sayım satırı",
  stockCostInitializations: "Açılış maliyeti kaydı",
  stockWarehouseSettings: "Stok-depo ayarı",
  recipes: "Stok reçetesi",
  recipeComponents: "Stok reçetesi bileşeni",
  recipeOperations: "Stok reçetesi operasyonu",
  mrpRecipes: "MRP reçetesi",
  mrpComponents: "MRP bileşeni",
  mrpOperations: "MRP operasyonu",
  inventoryBalances: "MRP stok bakiyesi",
  mrpRuns: "MRP çalıştırma kaydı",
  operationDefinitions: "Operasyon tanımı",
};

function TestDataResetPanel() {
  const queryClient = useQueryClient();
  const [preview, setPreview] = useState<TestDataResetPreview | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [seedConfirmation, setSeedConfirmation] = useState("");
  const [result, setResult] = useState<TestDataResetResult | null>(null);
  const [seedResult, setSeedResult] = useState<TestDataSeedResult | null>(null);
  const [pending, setPending] = useState<"preview" | "reset" | "seed" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const previewQuery = useGetTestDataResetPreview({
    query: {
      enabled: false,
      retry: false,
      queryKey: getGetTestDataResetPreviewQueryKey(),
    },
  });
  const resetMutation = useResetTestData();
  const seedMutation = useSeedProductionTestData();
  const requiredPhrase = preview?.environment === "production"
    ? "ÜRETİMİ TEMİZLE"
    : "TEST VERİSİYLE SIFIRLA";

  const loadPreview = async () => {
    setPending("preview");
    setError(null);
    setResult(null);
    setSeedResult(null);
    setConfirmation("");
    setSeedConfirmation("");
    try {
      const response = await previewQuery.refetch();
      if (response.error) throw response.error;
      if (!response.data) throw new Error("Önizleme yanıtı boş geldi.");
      setPreview(response.data);
    } catch (cause) {
      setPreview(null);
      setError(errorText(cause));
    } finally {
      setPending(null);
    }
  };

  const runReset = async () => {
    if (!preview) return;
    setPending("reset");
    setError(null);
    setSeedResult(null);
    try {
      const data: TestDataResetInput = { token: preview.token, confirmation };
      const resetResult = await resetMutation.mutateAsync({ data });
      setResult(resetResult);
      setPreview(null);
      setConfirmation("");
      await queryClient.invalidateQueries();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setPending(null);
    }
  };

  const runProductionSeed = async () => {
    if (seedConfirmation !== "TEST VERİSİNİ EKLE") return;
    setPending("seed");
    setError(null);
    setResult(null);
    try {
      const imported = await seedMutation.mutateAsync({
        data: { confirmation: "TEST VERİSİNİ EKLE" },
      });
      setSeedResult(imported);
      setSeedConfirmation("");
      await queryClient.invalidateQueries();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setPending(null);
    }
  };

  const counts = preview
    ? Object.entries(preview.deleteCounts).filter(([, value]) => value > 0)
    : [];

  return (
    <section
      className="mb-4 rounded-xl border border-amber-300 bg-white p-4 shadow-sm sm:p-5"
      aria-labelledby="test-data-reset-heading"
      data-testid="panel-test-data-reset"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-800">
          <CircleAlert className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="test-data-reset-heading" className="text-sm font-bold text-[#18324c]">
            Test verisi işlemleri
          </h2>
          <p className="mt-1 max-w-4xl text-xs leading-5 text-slate-600">
            Yalnızca oturum açmış şirket sahibinin iş ve stok kayıtları etkilenir. Şirket, kullanıcılar,
            cariler, depolar, üretim altyapısı ve Gmail bağlantısı korunur. Önce kayıt sayıları gösterilir;
            sıfırlama ayrı bir onay gerektirir.
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => void loadPreview()}
          disabled={pending !== null}
          data-testid="button-preview-test-data-reset"
        >
          {pending === "preview" ? "Önizleme hazırlanıyor…" : "Sıfırlama önizlemesi"}
        </Button>
        {preview ? (
          <span
            className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
              preview.environment === "production"
                ? "bg-red-100 text-red-800"
                : "bg-sky-100 text-sky-800"
            }`}
            data-testid="badge-reset-environment"
          >
            {preview.environment === "production"
              ? "Üretim · ekleme ve sıfırlama ayrı işlemler"
              : "Geliştirme · test paketi yüklenecek"}
          </span>
        ) : null}
      </div>

      {preview ? (
        <div className="mt-4 space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:p-4">
          <div>
            <h3 className="text-xs font-bold text-slate-900">Silinecek kayıtlar</h3>
            <p className="mt-1 text-[11px] leading-5 text-slate-600">{preview.warning}</p>
            {counts.length ? (
              <ul className="mt-2 grid gap-x-5 gap-y-1 text-[11px] sm:grid-cols-2 lg:grid-cols-3">
                {counts.map(([key, value]) => (
                  <li key={key} className="flex justify-between gap-3 border-b border-slate-200 py-1">
                    <span className="text-slate-700">{resetCountLabels[key] ?? key}</span>
                    <span className="font-semibold tabular-nums text-slate-950">{value}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-[11px] text-slate-600">
                Bu şirkete ait silinecek iş kaydı bulunmuyor.
              </p>
            )}
          </div>

          {preview.seedCounts ? (
            <div className="rounded-md border border-sky-200 bg-sky-50 p-3">
              <h3 className="text-xs font-bold text-sky-950">Geliştirme veritabanına eklenecek</h3>
              <p className="mt-1 text-[11px] leading-5 text-sky-900">
                1.200 stok kartı (1.000 mamul, 100 yarı mamul, 100 ilk madde ve malzeme), 1.100 stok
                reçetesi, 1.100 MRP reçetesi ve bunların bileşen/operasyon satırları; 8 operasyon tanımı.
                MRP için eksik test istasyonları eklenir; mevcut istasyonlar ve iş merkezleri değiştirilmez.
                Test stok bakiyesi oluşturulmaz.
              </p>
              {!preview.seedAvailable ? (
                <p className="mt-2 text-[11px] font-semibold text-red-700" role="alert">
                  Önce şirket kurulumunu tamamlayın; test verisi yüklenemez.
                </p>
              ) : null}
            </div>
          ) : (
            <div className="rounded-md border border-sky-200 bg-sky-50 p-3">
              <h3 className="text-xs font-bold text-sky-950">Test paketini üretim veritabanına ekle</h3>
              <p className="mt-1 text-[11px] leading-5 text-sky-900">
                Bu işlem kayıt silmez veya mevcut kayıtların üzerine yazmaz. 1.200 stok kartı (1.000 mamul,
                100 yarı mamul, 100 ilk madde ve malzeme), 1.100 stok reçetesi, 1.100 MRP reçetesi,
                bileşen/operasyon satırları ve 8 operasyon tanımı pakete dahildir; aynı kod ve ada sahip
                mevcut operasyonlar yeniden kullanılır. Mevcut istasyonlar ve iş merkezleri korunur;
                yalnızca eksik test istasyonları eklenir. Stok bakiyesi, sipariş,
                iş emri, sevkiyat veya fatura oluşturulmaz. Aynı test kodları varsa işlem tamamen durur.
              </p>
              <div className="mt-3 grid gap-2 sm:max-w-xl">
                <label htmlFor="test-data-production-seed-confirmation" className="text-[11px] font-semibold text-sky-950">
                  Yalnızca eklemek için <span className="font-mono">TEST VERİSİNİ EKLE</span> yazın
                </label>
                <Input
                  id="test-data-production-seed-confirmation"
                  value={seedConfirmation}
                  onChange={(event) => setSeedConfirmation(event.target.value)}
                  autoComplete="off"
                  placeholder="TEST VERİSİNİ EKLE"
                  data-testid="input-test-data-production-seed-confirmation"
                />
                <Button
                  type="button"
                  onClick={() => void runProductionSeed()}
                  disabled={pending !== null || seedConfirmation !== "TEST VERİSİNİ EKLE"}
                  data-testid="button-seed-production-test-data"
                >
                  {pending === "seed" ? "Test paketi ekleniyor…" : "Test paketini üretime ekle"}
                </Button>
              </div>
            </div>
          )}

          <div>
            <h3 className="text-xs font-bold text-slate-900">Korunacaklar</h3>
            <ul className="mt-1 grid gap-x-5 gap-y-1 text-[11px] text-slate-600 sm:grid-cols-2">
              {preview.preserved.map((item) => <li key={item}>• {item}</li>)}
            </ul>
          </div>

          <div className="grid gap-2 sm:max-w-xl">
            <label htmlFor="test-data-reset-confirmation" className="text-[11px] font-semibold text-slate-800">
              Devam etmek için <span className="font-mono">{requiredPhrase}</span> yazın
            </label>
            <Input
              id="test-data-reset-confirmation"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              autoComplete="off"
              placeholder={requiredPhrase}
              data-testid="input-test-data-reset-confirmation"
            />
            <Button
              type="button"
              variant="destructive"
              onClick={() => void runReset()}
              disabled={
                pending !== null ||
                confirmation !== requiredPhrase ||
                (preview.environment === "development" && !preview.seedAvailable)
              }
              data-testid="button-confirm-test-data-reset"
            >
              {pending === "reset"
                ? "İşlem sürüyor…"
                : preview.environment === "production"
                  ? "Üretim kayıtlarını temizle"
                  : "Geliştirmeyi sıfırla ve test verisini yükle"}
            </Button>
            <p className="text-[10px] leading-4 text-slate-500">
              Önizleme 5 dakika geçerlidir. Önizlemeden sonra kayıtlar değişirse işlem reddedilir ve yeni
              önizleme gerekir.
            </p>
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert" data-testid="text-test-data-reset-error">
          {error}
        </p>
      ) : null}
      {result ? (
        <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 p-3" role="status" data-testid="status-test-data-reset">
          <p className="text-xs font-semibold text-emerald-900">{result.message}</p>
          {result.created ? (
            <p className="mt-1 text-[10px] text-emerald-800">
              Eklenen: 1.200 stok kartı · 1.100 stok reçetesi · 1.100 MRP reçetesi · 8 operasyon tanımı.
            </p>
          ) : null}
          {result.deleted.stockMovements ? (
            <p className="mt-1 text-[10px] text-emerald-800">
              {result.deleted.stockMovements} stok hareketi silindi; başlangıç stok bakiyesi sıfırlandı.
            </p>
          ) : null}
        </div>
      ) : null}
      {seedResult ? (
        <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 p-3" role="status" data-testid="status-test-data-production-seed">
          <p className="text-xs font-semibold text-emerald-900">{seedResult.message}</p>
          <p className="mt-1 text-[10px] text-emerald-800">
            Paket kapsamı: 1.200 stok kartı · 1.100 stok reçetesi · 1.100 MRP reçetesi · 8 operasyon tanımı.
          </p>
        </div>
      ) : null}
    </section>
  );
}

export function SettingsPage() {
  const [location] = useLocation();
  const [activeSection, setActiveSection] = useState<string | null>(() => {
    const requestedSection = new URLSearchParams(window.location.search).get('section');
    return settingsGroups.some((group) => group.items.some((item) => item.title === requestedSection))
      ? requestedSection
      : null;
  });
  const branding = useGetCompanyBranding();
  const organizationContext = useSignedInOrganizationContext();
  const settingsCount = settingsGroups.reduce((total, group) => total + group.items.length, 0);
  useEffect(() => {
    const openSection = (event: Event) => {
      const section = (event as CustomEvent<string>).detail;
      if (settingsGroups.some((group) => group.items.some((item) => item.title === section))) {
        setActiveSection(section);
      }
    };
    const requestedSection = new URLSearchParams(window.location.search).get('section');
    if (requestedSection && settingsGroups.some((group) => group.items.some((item) => item.title === requestedSection))) {
      setActiveSection(requestedSection);
    }
    window.addEventListener('production:open-settings-section', openSection);
    return () => window.removeEventListener('production:open-settings-section', openSection);
  }, [location]);

  return <div className="animate-rise">
     <PageHeader eyebrow="Firma, finans, operasyon ve sistem" title="Ayarlar" description={`${settingsCount} bölüm · uygulama tercihleri`} />
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d6e2e8] bg-gradient-to-r from-[#142d45] to-[#1f6684] px-4 py-4 text-white shadow-sm md:px-5">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-white/15 bg-white/10"><Settings2 className="size-4" /></span>
        <div>
          <p className="text-sm font-bold">Ayarlar merkezi</p>
          <p className="mt-1 text-[10px] leading-5 text-white/75">İhtiyacınız olan bölümü seçin. Her ayar kendi penceresinde açılır.</p>
        </div>
      </div>
       <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[10px] font-semibold">{settingsCount} ayar bölümü</span>
    </div>
    {organizationContext.data?.isOwner ? <TestDataResetPanel /> : null}
    <div className="space-y-4">
      {settingsGroups.map((group) => (
        <section key={group.title} aria-labelledby={`settings-group-${group.title}`} className="rounded-xl border border-[#d7e1e7] bg-[#f7f9fa] p-3 sm:p-4">
          <div className="mb-2.5 flex items-center gap-2 px-1">
            <span className="h-4 w-1 rounded-full bg-[#237ca8]" aria-hidden="true" />
            <h2 id={`settings-group-${group.title}`} className="text-[10px] font-bold uppercase tracking-[.14em] text-[#486174]">{group.title}</h2>
            <span className="ml-auto text-[9px] text-slate-400">{group.items.length} bölüm</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {group.items.map((item) => {
              const Icon = item.icon;
              const sectionKey = item.title.toLocaleLowerCase('tr-TR').replace(/\s+/g, '-');
              return <button
                key={item.title}
                type="button"
                aria-haspopup="dialog"
                onClick={() => setActiveSection(item.title)}
                className="group flex min-h-[82px] w-full items-center gap-3 rounded-lg border border-[#dbe4e9] bg-white px-3 py-3 text-left shadow-[0_1px_3px_hsl(215_39%_20%_/_0.035)] transition hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-[0_6px_15px_hsl(215_39%_20%_/_0.08)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2"
                data-testid={`card-settings-${sectionKey}`}
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-md bg-[#eaf3f7] text-[#237ca8] transition group-hover:bg-[#d9edf5]"><Icon className="size-4" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-bold text-[#18324c]">{item.title}</span>
                  <span className="mt-1 block text-[9px] leading-4 text-muted-foreground">{item.description}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-sky-700" />
              </button>;
            })}
          </div>
        </section>
      ))}
    </div>
    <Dialog open={Boolean(activeSection)} onOpenChange={(open) => { if (!open) setActiveSection(null); }}>
      {activeSection ? <DialogContent className="max-h-[90dvh] max-w-4xl overflow-hidden p-0" data-testid={`dialog-settings-${activeSection.toLocaleLowerCase('tr-TR').replace(/\s+/g, '-')}`}>
        <div className="flex items-center justify-between gap-4 border-b border-[#d8e2e9] bg-[#10233D] px-5 py-4 text-white">
          <DialogHeader>
            <p className="text-[9px] font-bold uppercase tracking-[.16em] text-sky-300">Ayarlar bölümü</p>
            <DialogTitle className="mt-1 text-base font-semibold text-white">{activeSection}</DialogTitle>
            <DialogDescription className="sr-only">Seçili ayar bölümünün içeriği.</DialogDescription>
          </DialogHeader>
           <span className="hidden max-w-48 truncate rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[9px] text-slate-200 sm:inline-flex">{branding.data?.displayName ?? 'Üretim Yönetimi'}</span>
        </div>
        <div className="max-h-[calc(90dvh-100px)] overflow-y-auto bg-[#f6f8fa] p-4 sm:p-5">
          <SettingsSectionContent section={activeSection} onSelectSection={setActiveSection} />
        </div>
      </DialogContent> : null}
    </Dialog>
  </div>;
}
