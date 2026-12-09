import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import {
  Activity, ArrowDownRight, ArrowUpRight, BookOpen, Check, ChevronRight,
  CircleAlert, FileCheck2, FileText, Layers3, Search, ShieldCheck, X, Users, ReceiptText, Landmark,
} from 'lucide-react';
import type { AccountingWorkspace } from '@workspace/api-client-react';
import {
  sourceTypeLabel,
  useAccountingSourceReferences,
  type AccountingSourceReference,
} from '@/lib/accounting-source-references';
import {
  DashboardPreferencesButton,
  DashboardSortableSection,
  useDashboardPreferences,
} from '../../../uretim-yonetimi/src/components/dashboard-layout-preferences';
import { FinanceDashboard } from '@/components/finance-dashboard';

type Props = {
  workspace: AccountingWorkspace;
  readOnly: boolean;
  onCreateVoucher: () => void;
  onCreateDocument: () => void;
};

type SourceDetails = {
  sourceType: string;
  sourceId: string;
  eventType?: string;
  voucherId?: string | null;
  reference?: AccountingSourceReference | null;
};

const accountingDashboardPanels = [
  { id: 'finance-pulse', label: 'Finansal görünüm', group: 'Muhasebe panelleri' },
  { id: 'quick-access', label: 'Hızlı erişim', group: 'Muhasebe panelleri' },
  { id: 'period-summary', label: 'Dönem özeti', group: 'Muhasebe panelleri' },
  { id: 'operational-records', label: 'Operasyon kayıtları', group: 'Muhasebe panelleri' },
  { id: 'recent-vouchers', label: 'Son fiş hareketleri', group: 'Muhasebe panelleri' },
  { id: 'source-events', label: 'Son kaynak olayları', group: 'Muhasebe panelleri' },
  { id: 'source-integrity', label: 'Kaynak bütünlüğü', group: 'Muhasebe panelleri' },
  { id: 'electronic-documents', label: 'E-belge bağlantısı', group: 'Muhasebe panelleri' },
] as const;
const accountingDashboardStorageKey = (userId: string) => `accounting-dashboard-widgets:v1:${userId}`;
const financePanelMigrationKey = (userId: string) => `${accountingDashboardStorageKey(userId)}:finance-pulse-v1`;

const statusLabels: Record<string, string> = {
  draft: 'Taslak',
  posted: 'Kaydedildi',
  reversed: 'Ters kayıt',
  active: 'Aktif',
  inactive: 'Pasif',
  needs_mapping: 'Eşleştirme gerekli',
  error: 'Hata',
  ready: 'Hazır',
  queued: 'Kuyrukta',
  sent: 'İletildi',
  accepted: 'Kabul',
  rejected: 'Reddedildi',
  provider_unavailable: 'Sağlayıcı yok',
};

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString('tr-TR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function formatMoney(value: number, currencyCode: string) {
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: currencyCode,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${value.toLocaleString('tr-TR')} ${currencyCode}`;
  }
}

function StatusPill({ value }: { value: string }) {
  const tone = ['posted', 'active', 'accepted', 'ready'].includes(value)
    ? 'bg-[#e8f0e5] text-[#4f6e52]'
    : ['error', 'rejected', 'provider_unavailable'].includes(value)
      ? 'bg-[#f6e7df] text-[#9d553b]'
      : value === 'needs_mapping'
        ? 'bg-[#f5eddc] text-[#8a683a]'
        : 'bg-[#eeefeb] text-[#687575]';

  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-1 text-[9px] font-bold ${tone}`}>
      {statusLabels[value] ?? value}
    </span>
  );
}

function SourceAction({
  target,
  details,
  onUnknown,
  className,
  children,
  testId,
}: {
  target: AccountingSourceReference | null;
  details: SourceDetails;
  onUnknown: (details: SourceDetails) => void;
  className: string;
  children: ReactNode;
  testId?: string;
}) {
  if (target) {
    return (
      <a
        href={target.href ?? undefined}
        target="_top"
        rel="noreferrer"
        className={className}
        data-testid={testId}
        title={`${target.linkLabel} ekranını aç`}
      >
        {children}
      </a>
    );
  }

  return (
    <button
      type="button"
      className={className}
      data-testid={testId}
      onClick={() => onUnknown(details)}
      title="Kaynak ayrıntılarını görüntüle"
    >
      {children}
    </button>
  );
}

function SourceReferenceLabels({
  reference,
  sourceType,
  sourceId,
}: {
  reference: AccountingSourceReference | null;
  sourceType: string | null;
  sourceId: string | null;
}) {
  if (!sourceType || !sourceId) return <span>{sourceTypeLabel(sourceType)}</span>;
  const number = reference?.displayNumber ?? sourceId;
  const numberLabel = reference?.numberKind === 'document' ? 'Belge No' : 'Kayıt ID';
  const shortEttn = reference?.ettn
    ? `${reference.ettn.slice(0, 8)}…${reference.ettn.slice(-4)}`
    : null;

  return (
    <>
      <span>{reference?.displayType ?? sourceTypeLabel(sourceType)}</span>
      <span className="font-mono-ui" title={`${numberLabel}: ${number}`}>{numberLabel}: {number}</span>
      {reference?.orderNumber && <span>Sipariş: {reference.orderNumber}</span>}
      {reference?.ettn && <span className="font-mono-ui" title={`ETTN: ${reference.ettn}`} aria-label={`ETTN ${reference.ettn}`}>ETTN: {shortEttn}</span>}
    </>
  );
}

function PanelHeader({
  title,
  detail,
  trailing,
}: {
  title: string;
  detail: string;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex min-h-[60px] items-center justify-between gap-3 border-b border-[#ebe8df] px-4 py-3">
      <div>
        <h3 className="font-display text-[13px] font-extrabold text-[#33495a]">{title}</h3>
        <p className="mt-1 text-[10px] text-muted-foreground">{detail}</p>
      </div>
      {trailing}
    </div>
  );
}

export function FinancialOverview({ workspace, readOnly, onCreateVoucher, onCreateDocument }: Props) {
  const dashboardPreferences = useDashboardPreferences({
    storageKey: accountingDashboardStorageKey,
    widgets: accountingDashboardPanels,
    sections: accountingDashboardPanels,
  });
  const visibleDashboardPanels = dashboardPreferences.visibleIds;
  useEffect(() => {
    if (!dashboardPreferences.ready || !dashboardPreferences.userId) return;
    const userId = dashboardPreferences.userId;
    try {
      if (window.localStorage.getItem(financePanelMigrationKey(userId))) return;
      const raw = window.localStorage.getItem(accountingDashboardStorageKey(userId));
      if (raw) {
        const stored: unknown = JSON.parse(raw);
        const enabled = Array.isArray(stored)
          ? stored
          : stored && typeof stored === 'object' && 'enabledIds' in stored
            ? (stored as { enabledIds?: unknown }).enabledIds
            : null;
        if (Array.isArray(enabled) && !enabled.includes('finance-pulse')) {
          dashboardPreferences.save([...dashboardPreferences.enabledIds, 'finance-pulse'], dashboardPreferences.orderIds);
        }
      }
      window.localStorage.setItem(financePanelMigrationKey(userId), 'done');
    } catch {
      // The dashboard still renders with the existing preferences; storage is optional.
    }
  }, [dashboardPreferences.ready, dashboardPreferences.userId, dashboardPreferences.enabledIds, dashboardPreferences.orderIds, dashboardPreferences.save]);
  const counts = workspace.sourceCounts;
  const sourceCounts: Array<[string, number]> = [
    ['Cari kartlar', counts.customersAndSuppliers],
    ['Stok kartları', counts.stockCards],
    ['Satın alma siparişi', counts.purchaseOrders],
    ['Mal kabul', counts.goodsReceipts],
    ['İş emirleri', counts.workOrders],
    ['Sevkiyat', counts.shipments],
    ['Faturalar', counts.invoices],
    ['Şubeler', counts.branches],
    ['Depolar', counts.warehouses],
    ['Çalışanlar', counts.employees],
    ['Kur bilgisi', counts.exchangeRates],
    ['Sayım kayıtları', counts.stockCounts],
  ];
  const { resolve: resolveSourceReference, queryErrors } = useAccountingSourceReferences(workspace);
  const voucherById = useMemo(
    () => new Map(workspace.vouchers.map((voucher) => [voucher.id, voucher])),
    [workspace.vouchers],
  );
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sourceDetails, setSourceDetails] = useState<SourceDetails | null>(null);
  const visibleVouchers = useMemo(() => {
    const normalized = search.trim().toLocaleLowerCase('tr-TR');
    return workspace.vouchers.filter((voucher) => {
      const matchesStatus = statusFilter === 'all' || voucher.status === statusFilter;
      const searchable = [
        voucher.voucherNumber,
        voucher.description,
        voucher.sourceType ?? '',
        voucher.sourceId ?? '',
      ].join(' ').toLocaleLowerCase('tr-TR');
      return matchesStatus && (!normalized || searchable.includes(normalized));
    }).slice(0, 5);
  }, [search, statusFilter, workspace.vouchers]);

  const openUnknownSource = (details: SourceDetails) => setSourceDetails(details);

  return (
    <div className="space-y-5">
      <div className="mb-1 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#8a6a43]">FVYS / Muhasebe merkezi</p>
          <h2 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-[#273b4c]">Finansal görünüm</h2>
          <p className="mt-1 text-xs text-muted-foreground">Yevmiye kayıtlarını üretim ve ticari kaynaklarıyla birlikte izleyin.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DashboardPreferencesButton
            widgets={accountingDashboardPanels}
            sections={accountingDashboardPanels}
            enabledIds={dashboardPreferences.enabledIds}
            orderIds={dashboardPreferences.orderIds}
            ready={dashboardPreferences.ready}
            storageWarning={dashboardPreferences.storageWarning}
            onSave={dashboardPreferences.save}
          />
          <div className="rounded-lg border border-border bg-card px-3 py-2">
            <span className="block text-[9px] font-semibold text-muted-foreground">Son güncelleme</span>
            <span className="mt-0.5 block text-[11px] font-bold text-foreground">{formatDateTime(workspace.generatedAt)}</span>
          </div>
          {!readOnly && (
            <>
              <button type="button" onClick={onCreateVoucher} className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-[11px] font-semibold text-foreground transition hover:bg-muted" data-testid="create-draft-voucher">
                <FileText size={14} />Taslak fiş
              </button>
              <button type="button" onClick={onCreateDocument} className="inline-flex h-9 items-center gap-2 rounded-md bg-[#26384a] px-3 text-[11px] font-semibold text-white transition hover:bg-[#334d63]" data-testid="create-e-document">
                <FileCheck2 size={14} />E-belge taslağı
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2" data-testid="accounting-sortable-panels">
      {visibleDashboardPanels.has('finance-pulse') && <DashboardSortableSection id="finance-pulse" label="Finansal görünüm" orderIds={dashboardPreferences.orderIds} ready={dashboardPreferences.ready} onMove={dashboardPreferences.move} className="xl:col-span-2"><FinanceDashboard /></DashboardSortableSection>}
      {visibleDashboardPanels.has('quick-access') && <DashboardSortableSection id="quick-access" label="Hızlı erişim" orderIds={dashboardPreferences.orderIds} ready={dashboardPreferences.ready} onMove={dashboardPreferences.move} className="xl:col-span-2"><section aria-label="Muhasebe modülleri" className="rounded-xl border border-[#d8d8ce] bg-[#eceee8] p-3">
        <div className="mb-3 flex items-center justify-between gap-2 px-1"><div><p className="text-[12px] font-extrabold text-[#354a5a]">Hızlı erişim</p><p className="mt-0.5 text-[9px] text-muted-foreground">Günlük kayıt inceleme alanları</p></div><span className="text-[9px] font-semibold text-[#66786c]">Kaynak kayıt tek yerde</span></div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
          <Link href="/partners" className="group flex min-h-[66px] items-center gap-2 rounded-lg border border-[#d5ded4] bg-[#f8faf5] px-2.5 py-2 transition hover:-translate-y-0.5 hover:border-[#aec1ae] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#728a78]" data-testid="shortcut-partners">
            <span className="grid size-7 shrink-0 place-items-center rounded-md bg-[#e4ede2] text-[#54715c]"><Users size={14} /></span><span className="min-w-0 flex-1"><strong className="block text-[10px] leading-tight text-[#354a5a]">Cari dizini</strong><small className="mt-1 hidden text-[8px] leading-3 text-muted-foreground 2xl:block">Müşteri ve tedarikçi bakiyeleri</small></span><ChevronRight size={12} className="hidden shrink-0 text-[#819187] transition-transform group-hover:translate-x-0.5 2xl:block" />
          </Link>
          <Link href="/sales-invoices" className="group flex min-h-[66px] items-center gap-2 rounded-lg border border-[#d7dfe1] bg-[#f7faf9] px-2.5 py-2 transition hover:-translate-y-0.5 hover:border-[#aec2c5] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#728a78]" data-testid="shortcut-sales-invoices">
            <span className="grid size-7 shrink-0 place-items-center rounded-md bg-[#e3ecec] text-[#4f7177]"><ReceiptText size={14} /></span><span className="min-w-0 flex-1"><strong className="block text-[10px] leading-tight text-[#354a5a]">Satış faturaları</strong><small className="mt-1 hidden text-[8px] leading-3 text-muted-foreground 2xl:block">FVYS kaynak belgeleri</small></span><ChevronRight size={12} className="hidden shrink-0 text-[#819187] transition-transform group-hover:translate-x-0.5 2xl:block" />
          </Link>
          <Link href="/vouchers?status=draft" className="group flex min-h-[66px] items-center gap-2 rounded-lg border border-[#e1dacb] bg-[#fbf8f1] px-2.5 py-2 transition hover:-translate-y-0.5 hover:border-[#cbb993] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#728a78]" data-testid="shortcut-vouchers">
            <span className="grid size-7 shrink-0 place-items-center rounded-md bg-[#f0e8d8] text-[#8b6b39]"><FileText size={14} /></span><span className="min-w-0 flex-1"><strong className="block text-[10px] leading-tight text-[#354a5a]">Muhasebe fişleri</strong><small className="mt-1 hidden text-[8px] leading-3 text-muted-foreground 2xl:block">{workspace.summary.draftVoucherCount} taslak kayıt</small></span><ChevronRight size={12} className="hidden shrink-0 text-[#819187] transition-transform group-hover:translate-x-0.5 2xl:block" />
          </Link>
          <Link href="/electronic-documents" className="group flex min-h-[66px] items-center gap-2 rounded-lg border border-[#e5d9c7] bg-[#fbf6ed] px-2.5 py-2 transition hover:-translate-y-0.5 hover:border-[#d0b890] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#728a78]" data-testid="shortcut-electronic-documents">
            <span className="grid size-7 shrink-0 place-items-center rounded-md bg-[#f2e8d7] text-[#8b6b3e]"><FileCheck2 size={14} /></span><span className="min-w-0 flex-1"><strong className="block text-[10px] leading-tight text-[#354a5a]">E-belge taslakları</strong><small className="mt-1 hidden text-[8px] leading-3 text-muted-foreground 2xl:block">Yerel kuyruk · iletim kapalı</small></span><ChevronRight size={12} className="hidden shrink-0 text-[#819187] transition-transform group-hover:translate-x-0.5 2xl:block" />
          </Link>
          <Link href="/chart-of-accounts" className="group flex min-h-[66px] items-center gap-2 rounded-lg border border-[#d8dedc] bg-[#f8f9f6] px-2.5 py-2 transition hover:-translate-y-0.5 hover:border-[#b7c3bf] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#728a78]" data-testid="shortcut-chart-of-accounts">
            <span className="grid size-7 shrink-0 place-items-center rounded-md bg-[#e8ece7] text-[#5a726c]"><BookOpen size={14} /></span><span className="min-w-0 flex-1"><strong className="block text-[10px] leading-tight text-[#354a5a]">Hesap planı</strong><small className="mt-1 hidden text-[8px] leading-3 text-muted-foreground 2xl:block">Defter hesap ve eşlemeleri</small></span><ChevronRight size={12} className="hidden shrink-0 text-[#819187] transition-transform group-hover:translate-x-0.5 2xl:block" />
          </Link>
          <Link href="/organization" className="group flex min-h-[66px] items-center gap-2 rounded-lg border border-[#d8dfe0] bg-[#f6f9f8] px-2.5 py-2 transition hover:-translate-y-0.5 hover:border-[#b6c4c5] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#728a78]" data-testid="shortcut-organization">
            <span className="grid size-7 shrink-0 place-items-center rounded-md bg-[#e7eeee] text-[#577179]"><Landmark size={14} /></span><span className="min-w-0 flex-1"><strong className="block text-[10px] leading-tight text-[#354a5a]">Banka, kasa ve tanımlar</strong><small className="mt-1 hidden text-[8px] leading-3 text-muted-foreground 2xl:block">Muhasebe kapsamı</small></span><ChevronRight size={12} className="hidden shrink-0 text-[#819187] transition-transform group-hover:translate-x-0.5 2xl:block" />
          </Link>
        </div>
      </section></DashboardSortableSection>}

      {visibleDashboardPanels.has('period-summary') && <DashboardSortableSection id="period-summary" label="Dönem özeti" orderIds={dashboardPreferences.orderIds} ready={dashboardPreferences.ready} onMove={dashboardPreferences.move} className="xl:col-span-2"><section className="rounded-xl border border-[#d8d8ce] bg-[#f3f3ec] p-3 shadow-sm" aria-label="Muhasebe dönemi özeti">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-md border border-[#e1dccb] bg-[#fffdf7] text-[#8a7149]"><Activity size={14} /></span>
            <div><p className="text-[12px] font-extrabold text-[#354a5a]">Dönem özeti</p><p className="text-[9px] text-muted-foreground">Hesap planı ve fiş durumu</p></div>
          </div>
          <span className="text-[9px] text-muted-foreground">FVYS çalışma alanı · {readOnly ? 'Canlı görüntüleme' : 'Test verisi'}</span>
        </div>
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1.3fr)_minmax(275px,1fr)]">
          <div className="grid gap-3 sm:grid-cols-2">
            <Link href="/chart-of-accounts" className="group flex min-h-[112px] flex-col justify-between rounded-lg border border-[#dfded4] bg-[#fffefa] p-3.5 shadow-sm transition hover:-translate-y-0.5 hover:border-[#bbc7be] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#728a78]" data-testid="summary-chart-of-accounts">
              <span className="flex items-center justify-between gap-2">
                <span className="grid size-7 place-items-center rounded-md bg-[#e9eee6] text-[#55736c]"><BookOpen size={16} /></span>
                <span className="inline-flex items-center gap-1 text-[9px] font-bold text-[#78867e] group-hover:text-[#496c64]">Hesap planını aç <ArrowUpRight size={12} /></span>
              </span>
              <span className="mt-2 font-mono-ui text-[26px] leading-none text-[#2d4250]">{workspace.summary.activeAccountCount}<small className="ml-1 text-[12px] text-[#8c999a]">/ {workspace.summary.accountCount}</small></span>
              <span><strong className="block text-[11px] text-[#354a5a]">Hesap planı</strong><small className="text-[9px] text-muted-foreground">Kayıtlı hesabın aktifi</small></span>
            </Link>
            <Link href="/vouchers?status=draft" className="group flex min-h-[112px] flex-col justify-between rounded-lg border border-[#d7e0df] bg-gradient-to-br from-[#fffefa] to-[#eaf0ed] p-3.5 shadow-sm transition hover:-translate-y-0.5 hover:border-[#b9cbc5] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#728a78]" data-testid="summary-draft-vouchers">
              <span className="flex items-center justify-between gap-2">
                <span className="grid size-7 place-items-center rounded-md bg-[#e2ecea] text-[#50716e]"><FileText size={16} /></span>
                <span className="inline-flex items-center gap-1 text-[9px] font-bold text-[#78867e] group-hover:text-[#496c64]">Taslakları incele <ArrowUpRight size={12} /></span>
              </span>
              <span className="mt-2 font-mono-ui text-[26px] leading-none text-[#2d4250]">{workspace.summary.draftVoucherCount}</span>
              <span><strong className="block text-[11px] text-[#354a5a]">Taslak fiş</strong><small className="text-[9px] text-muted-foreground">Dengesi kontrol edilebilir</small></span>
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#e1dfd7] bg-[#fffefa] p-3.5">
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-[#e5ede2] text-[#55765f]"><Check size={15} /></span>
              <span><strong className="block font-mono-ui text-[17px] text-[#354a5a]">{workspace.summary.postedVoucherCount}</strong><small className="text-[9px] text-muted-foreground">Kesinleşen fiş</small></span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-[#f2e9d8] text-[#9b7040]"><CircleAlert size={15} /></span>
              <span><strong className="block font-mono-ui text-[17px] text-[#354a5a]">{workspace.summary.needsMappingCount}</strong><small className="text-[9px] text-muted-foreground">Eşleştirme bekleyen</small></span>
            </div>
            <div className="col-span-2 border-t border-[#e7e4dc] pt-2 text-[9px] text-muted-foreground">
              <strong className="mr-1 font-mono-ui text-[#536e6a]">{workspace.summary.pendingElectronicDocumentCount}</strong> e-belge taslağı
            </div>
          </div>
        </div>
      </section></DashboardSortableSection>}

      {visibleDashboardPanels.has('operational-records') && <DashboardSortableSection id="operational-records" label="Operasyon kayıtları" orderIds={dashboardPreferences.orderIds} ready={dashboardPreferences.ready} onMove={dashboardPreferences.move}><section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          <PanelHeader title="Operasyon kayıtları" detail={`Kaynak envanteri · ${formatDateTime(workspace.generatedAt)}`} trailing={<span className="rounded-md bg-muted px-2 py-1 text-[9px] font-bold text-muted-foreground">{sourceCounts.length} kaynak türü</span>} />
          <div className="grid grid-cols-2 px-3 sm:grid-cols-3">
            {sourceCounts.map(([label, value]) => (
              <div className="flex items-center justify-between gap-2 border-b border-[#eeece5] px-2.5 py-3" key={label}>
                <span className="text-[10px] text-[#68777b]">{label}</span>
                <strong className="font-mono-ui text-[12px] text-[#354a5a]">{value}</strong>
              </div>
            ))}
          </div>
          <div className="flex items-start gap-2 border-t border-[#ebe8df] px-4 py-3 text-[9px] leading-4 text-muted-foreground">
            <Layers3 size={14} className="mt-0.5 shrink-0 text-[#59766e]" />
            <span>Operasyon kayıtları kendi modüllerinde tutulur; burada yalnızca finansal izleri gösterilir.</span>
          </div>
        </section></DashboardSortableSection>}

      {visibleDashboardPanels.has('recent-vouchers') && <DashboardSortableSection id="recent-vouchers" label="Son fiş hareketleri" orderIds={dashboardPreferences.orderIds} ready={dashboardPreferences.ready} onMove={dashboardPreferences.move}><section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          <PanelHeader title="Son fiş hareketleri" detail="Kaynak kaydı ve yevmiye bağlantısı" trailing={<span className="inline-flex items-center gap-1.5 text-[9px] font-semibold text-[#5f7f69]"><span className="size-1.5 rounded-full bg-[#78a381]" />Canlı kayıtlar</span>} />
          <div className="flex flex-wrap items-center gap-2 border-b border-[#ebe8df] px-3 py-2.5">
            <label className="flex h-8 min-w-[170px] flex-1 items-center gap-2 rounded-md border border-border bg-background px-2.5">
              <Search size={13} className="shrink-0 text-muted-foreground" />
              <input aria-label="Fiş hareketlerinde ara" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Fiş, açıklama veya kaynak ara" className="min-w-0 flex-1 bg-transparent text-[10px] outline-none" data-testid="voucher-search" />
              {search && <button type="button" aria-label="Aramayı temizle" onClick={() => setSearch('')} className="text-muted-foreground hover:text-foreground"><X size={13} /></button>}
            </label>
            <select aria-label="Fiş durumuna göre filtrele" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="h-8 rounded-md border border-border bg-background px-2 text-[10px]" data-testid="voucher-status-filter">
              <option value="all">Tüm durumlar</option>
              <option value="posted">Kaydedildi</option>
              <option value="draft">Taslak</option>
              <option value="reversed">Ters kayıt</option>
            </select>
          </div>
          {queryErrors.map((message) => (
            <p key={message} role="status" className="border-b border-[#ead7bf] bg-[#fbf4e9] px-4 py-2 text-[10px] text-[#795c35]">
              {message} Kaynak kimliği korunur; varsa ilişkili kayıt numarası görüntülenemez.
            </p>
          ))}
          <div className="divide-y divide-[#ebe8df]">
            {visibleVouchers.map((voucher) => {
              const reference = resolveSourceReference(voucher.sourceType, voucher.sourceId);
              const target = reference?.href ? reference : null;
              const event = workspace.postingEvents.find((item) => item.voucherId === voucher.id);
              const eventReference = event ? resolveSourceReference(event.sourceType, event.sourceId) : null;
              const eventTarget = eventReference?.href ? eventReference : null;
              const details = {
                sourceType: voucher.sourceType ?? 'Manuel kayıt',
                sourceId: voucher.sourceId ?? '—',
                eventType: event?.eventType,
                voucherId: voucher.id,
                reference,
              };
              return (
                <article className="flex items-start justify-between gap-3 px-4 py-3 transition hover:bg-[#faf9f4]" key={voucher.id} data-testid={`voucher-row-${voucher.id}`}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/vouchers?voucherId=${encodeURIComponent(voucher.id)}`} className="inline-flex items-center gap-1 font-mono-ui text-[12px] font-semibold text-[#38546a] hover:text-[#087eaf] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#728a78]" data-testid={`voucher-link-${voucher.id}`}>
                        {voucher.voucherNumber}<ArrowUpRight size={11} />
                      </Link>
                      <StatusPill value={voucher.status} />
                    </div>
                    {voucher.sourceType && voucher.sourceId ? (
                      <SourceAction target={target} details={details} onUnknown={openUnknownSource} className="mt-1 inline-flex max-w-full items-center gap-1 text-left text-[11px] font-medium text-[#4b5d68] hover:text-[#087eaf] hover:underline" testId={`voucher-description-source-${voucher.id}`}>
                        <span className="truncate">{voucher.description}</span><ArrowUpRight size={10} className="shrink-0" />
                      </SourceAction>
                    ) : <p className="mt-1 truncate text-[11px] font-medium text-[#4b5d68]">{voucher.description}</p>}
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[9px] text-muted-foreground">
                      {voucher.sourceType && voucher.sourceId ? (
                        <SourceAction target={target} details={details} onUnknown={openUnknownSource} className="inline-flex items-center gap-1 hover:text-[#087eaf] hover:underline" testId={`invoice-source-link-${voucher.id}`}>
                          <SourceReferenceLabels reference={reference} sourceType={voucher.sourceType} sourceId={voucher.sourceId} /><ArrowUpRight size={9} />
                        </SourceAction>
                      ) : <span>{sourceTypeLabel(voucher.sourceType)}</span>}
                      <span>·</span><span>{formatDate(voucher.voucherDate)}</span>
                    </div>
                    {event && (
                      <SourceAction
                        target={eventTarget}
                        details={{ sourceType: event.sourceType, sourceId: event.sourceId, eventType: event.eventType, voucherId: voucher.id, reference: eventReference }}
                        onUnknown={openUnknownSource}
                        className="mt-1 inline-flex items-center gap-1 text-[9px] font-medium text-[#607e69] hover:underline"
                        testId={`event-order-link-${event.id}`}
                      >
                        <span className="size-1.5 rounded-full bg-[#81a78a]" />{event.eventType}<ArrowUpRight size={9} />
                      </SourceAction>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="flex items-center justify-end gap-1 text-[8px] text-muted-foreground"><ArrowDownRight size={10} />Borç / Alacak</span>
                    <strong className="mt-1 block font-mono-ui text-[11px] text-[#354a5a]">{formatMoney(Number(voucher.debitTotal), voucher.currencyCode)}</strong>
                    <small className="text-[8px] text-muted-foreground">{voucher.lineCount} satır · {voucher.voucherType}</small>
                  </div>
                </article>
              );
            })}
            {visibleVouchers.length === 0 && (
              <div className="grid min-h-[150px] place-items-center px-4 py-8 text-center" data-testid="voucher-empty-state">
                <div><Search size={18} className="mx-auto text-muted-foreground" /><strong className="mt-2 block text-[11px]">Eşleşen fiş bulunamadı</strong><span className="mt-1 block text-[9px] text-muted-foreground">Arama veya durum filtresini değiştirin.</span></div>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-[#ebe8df] px-4 py-2.5 text-[9px] text-muted-foreground">
            <span>{visibleVouchers.length} / {workspace.vouchers.length} fiş gösteriliyor</span>
            <Link href="/vouchers" className="inline-flex items-center gap-1 font-semibold text-[#55746d] hover:underline" data-testid="all-vouchers-link">Tüm fişler <ChevronRight size={12} /></Link>
          </div>
        </section></DashboardSortableSection>}

      {visibleDashboardPanels.has('source-events') && <DashboardSortableSection id="source-events" label="Son kaynak olayları" orderIds={dashboardPreferences.orderIds} ready={dashboardPreferences.ready} onMove={dashboardPreferences.move}><section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          <PanelHeader title="Son kaynak olayları" detail="Kaynak olay → yevmiye fişi ilişkisi" trailing={<span className="rounded-md bg-muted px-2 py-1 text-[9px] font-bold text-muted-foreground">Son {workspace.postingEvents.length} olay</span>} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left" data-testid="posting-events-table">
              <thead><tr className="border-b border-[#ebe8df] text-[8px] uppercase tracking-wider text-muted-foreground"><th className="px-4 py-2.5 font-bold">Kaynak / olay</th><th className="px-2 py-2.5 font-bold">Durum</th><th className="px-2 py-2.5 font-bold">Fiş</th><th className="px-4 py-2.5 text-right font-bold">Tarih</th></tr></thead>
              <tbody className="divide-y divide-[#eeece5]">
                {workspace.postingEvents.slice(0, 6).map((event) => {
                  const reference = resolveSourceReference(event.sourceType, event.sourceId);
                  const target = reference?.href ? reference : null;
                  const voucher = event.voucherId ? voucherById.get(event.voucherId) : undefined;
                  const details = { sourceType: event.sourceType, sourceId: event.sourceId, eventType: event.eventType, voucherId: event.voucherId, reference };
                  return (
                    <tr key={event.id} className="text-[10px] hover:bg-[#faf9f4]" data-testid={`posting-event-${event.id}`}>
                      <td className="px-4 py-2.5">
                        <SourceAction target={target} details={details} onUnknown={openUnknownSource} className="inline-flex items-center gap-1 font-semibold text-[#425869] hover:text-[#087eaf] hover:underline" testId={`posting-source-link-${event.id}`}>
                          <SourceReferenceLabels reference={reference} sourceType={event.sourceType} sourceId={event.sourceId} /><ArrowUpRight size={9} />
                        </SourceAction>
                        <SourceAction target={target} details={details} onUnknown={openUnknownSource} className="mt-1 flex items-center gap-1 text-left text-[9px] text-muted-foreground hover:text-[#087eaf] hover:underline" testId={`posting-event-link-${event.id}`}>
                          {event.eventType}<ArrowUpRight size={9} />
                        </SourceAction>
                      </td>
                      <td className="px-2 py-2.5"><StatusPill value={event.status} /></td>
                      <td className="px-2 py-2.5">
                        {event.voucherId ? (
                          <Link href={`/vouchers?voucherId=${encodeURIComponent(event.voucherId)}`} className="inline-flex items-center gap-1 font-mono-ui font-semibold text-[#38546a] hover:text-[#087eaf] hover:underline" data-testid={`posting-voucher-link-${event.id}`}>
                            {voucher?.voucherNumber ?? event.voucherId}<ArrowUpRight size={9} />
                          </Link>
                        ) : <span className="font-mono-ui text-muted-foreground">—</span>}
                      </td>
                      <td className="px-4 py-2.5 text-right text-muted-foreground"><span>{formatDate(event.createdAt)}</span><small className="mt-0.5 block text-[8px]">{new Date(event.createdAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</small></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {workspace.postingEvents.length === 0 && <div className="px-4 py-8"><div className="text-center"><Layers3 size={18} className="mx-auto text-muted-foreground" /><strong className="mt-2 block text-[11px]">Kaynak olayı bulunmuyor</strong><span className="mt-1 block text-[9px] text-muted-foreground">Olay kayıtları oluştukça burada görünür.</span></div></div>}
          </div>
        </section></DashboardSortableSection>}

      {visibleDashboardPanels.has('source-integrity') && <DashboardSortableSection id="source-integrity" label="Kaynak bütünlüğü" orderIds={dashboardPreferences.orderIds} ready={dashboardPreferences.ready} onMove={dashboardPreferences.move}><section className="rounded-xl border border-[#dfd2b8] bg-[#f2ead9] p-4">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-[9px] font-bold uppercase tracking-[.14em] text-[#75572e]"><ShieldCheck size={15} />Kaynak bütünlüğü</span>
              <span className="inline-flex items-center gap-1.5 text-[8px] font-semibold text-[#5e8064]"><span className="size-1.5 rounded-full bg-[#78a381]" />İzlenebilir</span>
            </div>
            <h3 className="mt-3 font-display text-[16px] font-extrabold leading-snug text-[#283c4e]">Aynı operasyon, tek finansal iz.</h3>
            <p className="mt-1.5 text-[10px] leading-5 text-[#625847]">Satın alma, stok ve üretim kayıtları operasyon modüllerinde kalır. Muhasebe kaynak ilişkisini ve yevmiye izini tutar.</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#dfd1b7] pt-3 text-[8px] font-semibold text-[#796d56]"><span>Operasyon kaydı</span><ChevronRight size={11} /><span>Kaynak olayı</span><ChevronRight size={11} /><span>Fiş</span></div>
          </section></DashboardSortableSection>}
      {visibleDashboardPanels.has('electronic-documents') && <DashboardSortableSection id="electronic-documents" label="E-belge bağlantısı" orderIds={dashboardPreferences.orderIds} ready={dashboardPreferences.ready} onMove={dashboardPreferences.move}><section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
            <PanelHeader title="E-belge bağlantısı" detail="e-Fatura ve e-İrsaliye" trailing={<span className="grid size-7 place-items-center rounded-md bg-[#f2e9d8] text-[#9b7040]"><CircleAlert size={14} /></span>} />
            <div className="p-4">
              <StatusPill value="provider_unavailable" />
              <p className="mt-2 text-[10px] leading-5 text-muted-foreground">e-Fatura ve e-İrsaliye kayıtları yerel taslaktır. GİB'e iletilmez; sağlayıcı bağlantısı yapılandırıldığında gönderim açılır.</p>
              <div className="mt-3 flex items-center justify-between border-t border-[#ebe8df] pt-2.5 text-[9px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5"><FileText size={12} />{workspace.summary.pendingElectronicDocumentCount} taslak belge</span>
                <span>Yerel kayıt</span>
              </div>
            </div>
          </section></DashboardSortableSection>}
      </div>

      {sourceDetails && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#162536]/35 p-4" role="presentation" onClick={() => setSourceDetails(null)}>
          <section role="dialog" aria-modal="true" aria-labelledby="source-details-title" className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-2xl" onClick={(event) => event.stopPropagation()} data-testid="source-details-dialog">
            <div className="flex items-start justify-between gap-3">
              <div><p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#8a6a43]">Kaynak kaydı</p><h3 id="source-details-title" className="mt-1 font-display text-lg font-extrabold text-[#273b4c]">Bağlantı ayrıntıları</h3></div>
              <button type="button" aria-label="Pencereyi kapat" onClick={() => setSourceDetails(null)} className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted"><X size={16} /></button>
            </div>
            <dl className="mt-4 grid gap-3 rounded-lg border border-border bg-background p-3 text-[11px]">
              <div><dt className="text-[9px] text-muted-foreground">Kaynak türü</dt><dd className="mt-1 font-semibold">{sourceTypeLabel(sourceDetails.sourceType)}</dd></div>
              <div><dt className="text-[9px] text-muted-foreground">Kaynak kimliği</dt><dd className="mt-1 break-all font-mono-ui">{sourceDetails.sourceId}</dd></div>
              {sourceDetails.eventType && <div><dt className="text-[9px] text-muted-foreground">Olay</dt><dd className="mt-1 font-semibold">{sourceDetails.eventType}</dd></div>}
              {sourceDetails.reference?.ettn && <div><dt className="text-[9px] text-muted-foreground">ETTN</dt><dd className="mt-1 break-all font-mono-ui">{sourceDetails.reference.ettn}</dd></div>}
              {sourceDetails.reference?.orderNumber && <div><dt className="text-[9px] text-muted-foreground">Bağlı sipariş</dt><dd className="mt-1 font-mono-ui">{sourceDetails.reference.orderNumber}</dd></div>}
            </dl>
            <p className="mt-3 text-[10px] leading-5 text-muted-foreground">Bu kaynak türü için doğrudan FVYS ekran bağlantısı henüz tanımlı değil.</p>
            {sourceDetails.voucherId && <Link href={`/vouchers?voucherId=${encodeURIComponent(sourceDetails.voucherId)}`} onClick={() => setSourceDetails(null)} className="mt-4 inline-flex h-9 items-center gap-2 rounded-md bg-[#26384a] px-3 text-[10px] font-semibold text-white hover:bg-[#334d63]">İlgili fişi aç <ArrowUpRight size={12} /></Link>}
          </section>
        </div>
      )}
    </div>
  );
}
