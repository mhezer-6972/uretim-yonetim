import { type DragEvent, type FormEvent, type ReactNode, useEffect, useMemo, useState } from 'react';
import { ClerkProvider, useAuth, useClerk } from '@clerk/react';
import { QueryClient, QueryClientProvider, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import {
  Activity, ArrowDown, ArrowRight, ArrowUp, BookOpen, Boxes, Building2, Check, ChevronDown,
  CircleAlert, Cloud, Command, Database, Download, Gauge, Globe2, GripVertical, Layers3, LogOut,
  LockKeyhole, Mail, Menu, RefreshCw, ShieldCheck, Signal, SlidersHorizontal,
  Users, X,
} from 'lucide-react';
import {
  downloadProjectAdminBackup,
  getGetProjectAdminBackupsQueryKey,
  getGetProjectAdminAccessQueryKey,
  getGetProjectAdminOverviewQueryKey,
  getGetProjectAdminSettingsQueryKey,
  useAddProjectAdmin,
  useCreateProjectAdminBackup,
  useGetProjectAdminAccess,
  useGetProjectAdminBackups,
  useGetProjectAdminOverview,
  useGetProjectAdminSettings,
  useRemoveProjectAdmin,
  useUpdateProjectAdminSettings,
} from '@workspace/api-client-react';
import type { ProjectAdminAccess, ProjectAdminOverview, ProjectAdminSettings } from '@workspace/api-client-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import InventoryReportPage from '@/pages/inventory-report-page';
import UserAccessPage from '@/pages/user-access-page';
import CompanyDetailPage from '@/pages/company-detail-page';
import { QuickAccessAvailabilitySettings } from '@/components/quick-access-availability-settings';
import { Link, Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import { QuickAccessPanel } from '@/components/quick-access-panel';
import { useBoundOrganizationContext, WorkspaceContextBar } from '@/components/workspace-context';

const queryClient = new QueryClient();
const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
type OverviewQuery = UseQueryResult<ProjectAdminOverview, unknown>;
type AccessQuery = UseQueryResult<ProjectAdminAccess, unknown>;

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

function moveMenuKey<T extends string>(items: readonly T[], source: string, target: T): T[] {
  const next = [...items];
  const sourceIndex = next.indexOf(source as T);
  const targetIndex = next.indexOf(target);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return next;
  const [moved] = next.splice(sourceIndex, 1);
  next.splice(targetIndex, 0, moved);
  return next;
}

const navItems = [
  { href: '/', label: 'Genel Bakış', icon: Gauge },
  { href: '/companies', label: 'Şirketler', icon: Building2 },
  { href: '/inventory', label: 'Stok ve Sayım', icon: Boxes },
  { href: '/environments', label: 'Ortamlar', icon: Layers3 },
  { href: '/integrations', label: 'Entegrasyonlar', icon: Boxes },
  { href: '/backups', label: 'Yedeklemeler', icon: Database },
  { href: '/admins', label: 'Proje yöneticileri', icon: Users },
  { href: '/users', label: 'FVYS kullanıcıları', icon: Users },
  { href: '/interface', label: 'Arayüz ayarları', icon: SlidersHorizontal },
];

const menuLabels: Record<string, string> = {
  dashboard: 'Genel bakış', orders: 'Siparişler', planning: 'Planlama', workOrders: 'İş emirleri',
  operations: 'Operasyonlar', quality: 'Kalite', shipments: 'Sevkiyatlar', recipes: 'Reçeteler',
  mrpRecipes: 'MRP reçeteleri', definitions: 'Tanımlar', accounts: 'Cari hesaplar',
  stock: 'Stok', invoices: 'Faturalar', accounting: 'Muhasebe paneli', organization: 'Organizasyon', reports: 'Raporlar',
  settings: 'Ayarlar',
};
const iconChoices = [
  'LayoutDashboard', 'ClipboardList', 'CalendarDays', 'Factory', 'Workflow', 'ShieldCheck',
  'Truck', 'PackageCheck', 'Settings2', 'UsersRound', 'Boxes', 'FileText', 'Building2', 'FileBarChart',
] as const;
const iconNames: Record<string, string> = {
  LayoutDashboard: 'Gösterge paneli', ClipboardList: 'Liste', CalendarDays: 'Takvim',
  Factory: 'Fabrika', Workflow: 'Akış', ShieldCheck: 'Güvenlik', Truck: 'Sevkiyat',
  PackageCheck: 'Paket', Settings2: 'Ayarlar', UsersRound: 'Kullanıcılar', Boxes: 'Kutular',
  FileText: 'Belge', Building2: 'Şirket', FileBarChart: 'Rapor',
};
type AccountingMenuKey = ProjectAdminSettings['accountingNavigationOrder'][number];
const accountingMenuGroups: Array<{ label: string; items: Array<{ key: AccountingMenuKey; label: string }> }> = [
  { label: 'Özet', items: [{ key: 'accountingOverview', label: 'Genel bakış' }] },
  { label: 'Satışlar', items: [
    { key: 'accountingSalesInvoices', label: 'Satış faturaları' },
    { key: 'accountingElectronicDocuments', label: 'E-belge taslakları' },
  ] },
  { label: 'Alışlar', items: [{ key: 'accountingGoodsReceipts', label: 'Mal kabul' }] },
  { label: 'Cari Hesaplar', items: [{ key: 'accountingPartners', label: 'Müşteri / tedarikçi' }] },
  { label: 'Hesaplar', items: [
    { key: 'accountingChartOfAccounts', label: 'Hesap planı' },
    { key: 'accountingCashBank', label: 'Kasa / banka ve tanımlar' },
  ] },
  { label: 'Muhasebe', items: [
    { key: 'accountingPostingRules', label: 'Muhasebe kuralları' },
    { key: 'accountingVouchers', label: 'Fişler' },
  ] },
];

function dateTime(value: string | Date | null | undefined): string {
  if (!value) return 'Kayıt yok';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tarih bilgisi yok';
  return new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function dateOnly(value: string | null | undefined): string {
  if (!value) return 'Kayıt yok';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Tarih bilgisi yok' : new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium' }).format(date);
}

function initials(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((part) => part[0]).join('').toLocaleUpperCase('tr-TR') || '—';
}

function errorStatus(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = (error as { status?: unknown }).status;
    return typeof status === 'number' ? status : undefined;
  }
  return undefined;
}

function ErrorState({ message, retry, testId = 'state-error' }: { message: string; retry: () => void; testId?: string }) {
  return <div className="pc-error" role="alert" data-testid={testId}>
    <CircleAlert size={22} aria-hidden="true" />
    <p>{message}</p>
    <button className="pc-button" onClick={retry} data-testid="button-retry"><RefreshCw size={13} /> Yeniden dene</button>
  </div>;
}

function LoadingRows({ count = 4 }: { count?: number }) {
  return <div aria-label="Veriler yükleniyor" data-testid="state-loading">
    {Array.from({ length: count }, (_, index) => <div className="pc-skeleton" key={index} />)}
  </div>;
}

function PageHeading({ eyebrow = 'Proje kontrol düzlemi', title, description, children }: {
  eyebrow?: string; title: string; description: string; children?: ReactNode;
}) {
  return <div className="pc-heading">
    <div><div className="pc-eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>
    {children ? <div className="pc-heading-actions">{children}</div> : null}
  </div>;
}

function Metric({ icon: Icon, label, value, note, testId }: {
  icon: typeof Building2; label: string; value: string; note: string; testId: string;
}) {
  return <div className="pc-metric" data-testid={testId}>
    <div className="pc-metric-head"><span className="pc-metric-icon"><Icon size={16} /></span>{label}</div>
    <div className="pc-metric-value">{value}</div>
    <div className="pc-metric-note">{note}</div>
  </div>;
}

function EnvironmentStatus({ env }: { env: ProjectAdminOverview['environments'][number] }) {
  return <div className={`pc-card pc-environment-card ${env.environment === 'live' ? 'pc-environment-live' : ''}`} data-environment-available={env.available ? 'true' : 'false'} data-testid={`environment-card-${env.environment}`}>
    <div className="pc-card-head">
      <div><div className="pc-card-title">{env.environment === 'live' ? 'Canlı ortam' : 'Test ortamı'}</div>
        <div className="pc-card-sub">{env.available ? 'Veritabanı erişimi ve ortam özeti doğrulandı' : 'Veritabanı veya gerekli şema doğrulanamadı'}</div></div>
      <span className={`pc-status-chip ${env.available ? '' : 'warn'} ${env.environment === 'live' && env.available ? 'pc-status-live' : ''}`} data-testid={`status-environment-${env.environment}`}>
        {env.available ? 'Erişilebilir' : 'Erişilemiyor'}
      </span>
    </div>
    {!env.available ? <div className="pc-empty"><div><strong>Ortam verisi alınamadı</strong>{env.unavailableReason || 'Sunucu bu ortam için bir açıklama döndürmedi.'}</div></div> :
      <div className="pc-status-body">
        <div className="pc-environment-metrics">
          <div className="pc-submetric"><span>Şirket</span><strong>{env.companyCount}</strong></div>
          <div className="pc-submetric"><span>Kiracı</span><strong>{env.tenantCount}</strong></div>
          <div className="pc-submetric"><span>Şube</span><strong>{env.branchCount}</strong></div>
          <div className="pc-submetric"><span>Etkin çalışan</span><strong>{env.activeEmployeeCount}</strong></div>
          <div className="pc-submetric"><span>Etkin olmayan çalışan</span><strong>{env.inactiveEmployeeCount}</strong></div>
          <div className="pc-submetric"><span>İşlem · son 24 saat</span><strong>{env.recentOperationCount}</strong></div>
        </div>
        <div className="pc-environment-details">
          <div><span><Activity size={13} /> Son kayıtlı işlem</span><strong>{dateTime(env.lastOperationAt)}</strong></div>
          <div><span><Mail size={13} /> Posta hesabı durumu</span><strong>{env.connectedMailCount} kayıtlı bağlantı · {env.authorizationNeededMailCount} yeniden yetkilendirme gerekli</strong></div>
        </div>
      </div>}
  </div>;
}

function CompaniesPage({ overview }: { overview: OverviewQuery }) {
  const [filter, setFilter] = useState<'all' | 'test' | 'live'>('all');
  const [search, setSearch] = useState('');
  const companies = useMemo(() => {
    const all = overview.data?.companies ?? [];
    const query = search.trim().toLocaleLowerCase('tr-TR');
    return all.filter((company) => (filter === 'all' || company.environment === filter) &&
      (!query || `${company.name} ${company.code}`.toLocaleLowerCase('tr-TR').includes(query)));
  }, [filter, overview.data?.companies, search]);
  return <section>
    <PageHeading title="Şirketler" description="Ortamlar arasında güvenli şirket ve bağlantı özetleri." />
    <div className="pc-card">
      <div className="pc-card-head"><div><div className="pc-card-title">Şirket kayıtları</div>
        <div className="pc-card-sub">Kayıtlar sunucudan dönen doğrulanmış özetlerdir.</div></div>
        {overview.data ? <span className="pc-pill">{companies.length} sonuç</span> : null}</div>
      <div className="pc-toolbar">
        <label className="pc-search"><Building2 size={14} /><input aria-label="Şirket ara" placeholder="Ad veya şirket kodu ara" value={search}
          onChange={(event) => setSearch(event.target.value)} data-testid="input-company-search" /></label>
        <select aria-label="Ortam filtresi" className="pc-select" value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)} data-testid="select-company-environment">
          <option value="all">Tüm ortamlar</option><option value="test">Test</option><option value="live">Canlı</option>
        </select>
      </div>
      {overview.isLoading ? <LoadingRows /> : overview.isError ? <ErrorState message="Şirket verileri yüklenemedi." retry={() => void overview.refetch()} /> :
        companies.length ? <div className="pc-table-wrap"><table className="pc-table" data-testid="table-companies">
          <thead><tr><th>Şirket</th><th>Ortam</th><th>Şube</th><th>Etkin çalışan</th><th>Etkin değil</th><th>Posta kutusu</th><th>Son etkinlik</th></tr></thead>
          <tbody>{companies.map((company) => <tr key={company.id} data-testid={`row-company-${company.id}`}>
            <td><Link className="pc-company-detail-link" href={`/companies/${company.environment}/${company.id}`} data-testid={`link-company-details-${company.id}`}><strong>{company.name}</strong><div className="pc-inline-note">{company.code} · oluşturulma {dateOnly(company.createdAt)}</div></Link></td>
            <td><span className={`pc-env ${company.environment === 'test' ? 'test' : ''}`}><i />{company.environment === 'live' ? 'Canlı' : 'Test'}</span></td>
            <td>{company.branchCount}</td><td>{company.activeEmployeeCount}</td><td>{company.inactiveEmployeeCount}</td>
            <td><MailStatus status={company.mailStatus} /></td><td>{dateTime(company.lastActivityAt)}</td>
          </tr>)}</tbody></table></div> :
          <div className="pc-empty" data-testid="state-companies-empty"><div><strong>{overview.data?.companies.length ? 'Eşleşen şirket yok' : 'Henüz şirket kaydı yok'}</strong>
            {overview.data?.companies.length ? 'Arama veya ortam filtresini değiştirin.' : 'Sunucu şu anda listelenecek bir şirket döndürmedi.'}</div></div>}
    </div>
  </section>;
}

function MailStatus({ status }: { status: ProjectAdminOverview['companies'][number]['mailStatus'] }) {
  const view = {
    connected: { label: 'Bağlı', tone: '' },
    authorization_needed: { label: 'Yetkilendirme gerekli', tone: 'warn' },
    incomplete: { label: 'Kurulum eksik', tone: 'warn' },
    disabled: { label: 'Devre dışı', tone: 'neutral' },
    not_configured: { label: 'Yapılandırılmadı', tone: 'neutral' },
  }[status];
  return <span className={`pc-status-chip ${view.tone}`} data-testid={`status-mail-${status}`}>{view.label}</span>;
}

function OverviewPage({ overview, access }: {
  overview: OverviewQuery;
  access: ProjectAdminAccess;
}) {
  if (overview.isLoading) return <><PageHeading title="Genel Bakış" description="Proje ortamlarının ve erişimlerin güncel durumu." /><div className="pc-metrics">{[0, 1, 2, 3].map((n) => <div className="pc-skeleton" key={n} />)}</div><div className="pc-card"><LoadingRows /></div></>;
  if (overview.isError || !overview.data) return <><PageHeading title="Genel Bakış" description="Proje ortamlarının ve erişimlerin güncel durumu." /><div className="pc-card"><ErrorState message="Proje özeti alınamadı. Sunucuya yeniden bağlanıp tekrar deneyin." retry={() => void overview.refetch()} /></div></>;
  const data = overview.data;
  const companyCount = data.companies.length;
  const adminCount = access.admins.length;
  const availableCount = data.environments.filter((env) => env.available).length;
  const mailboxCount = data.environments.reduce((total, env) => total + env.connectedMailCount, 0);
  return <>
    <PageHeading eyebrow="Sistem operasyonları" title="Proje Kontrol Merkezi" description="Ortamları, şirket kayıtlarını ve proje düzeyindeki erişimleri güvenli biçimde izleyin.">
      <a href="/quality-control-center/" className="pc-button primary" data-testid="link-quality-control-center">
        <ShieldCheck size={14} /> Kalite Kontrol Paneli <ArrowRight size={13} />
      </a>
      <a href="/accounting/" className="pc-button" data-testid="link-accounting-workspace">
        <BookOpen size={14} /> FVYS / Muhasebe <ArrowRight size={13} />
      </a>
      <span className="pc-pill" data-testid="text-generated-at"><Activity size={13} /> Güncellendi {dateTime(data.generatedAt)}</span>
    </PageHeading>
    <div className="pc-banner">
      <span className="pc-banner-icon"><LockKeyhole size={17} /></span>
      <div className="pc-banner-copy"><strong>Proje erişimleri sunucu yetkileriyle korunur</strong>
        <span>Şirket verisi yalnızca özetlenir; posta kutusu kimlik bilgileri ve işlem içerikleri gösterilmez.</span></div>
      <div className="pc-banner-status"><i className="pc-status-dot" />{availableCount} / {data.environments.length} ortam erişilebilir</div>
    </div>
    <section className="pc-metrics" aria-label="Proje özeti">
      <Metric icon={Building2} label="Kayıtlı şirket" value={String(companyCount)} note="Sunucudan dönen şirket sayısı" testId="metric-companies" />
      <Metric icon={Users} label="Proje yöneticisi" value={String(adminCount)} note="Proje düzeyinde yetkili kullanıcı" testId="metric-admins" />
      <Metric icon={Signal} label="Erişilebilir ortam" value={`${availableCount} / ${data.environments.length}`} note={`Etkin ortam: ${data.activeEnvironment === 'live' ? 'Canlı' : 'Test'}`} testId="metric-environments" />
      <Metric icon={Mail} label="Bağlı posta kutusu" value={String(mailboxCount)} note="Yalnızca bağlantı durumu özeti" testId="metric-mailboxes" />
    </section>
    <div className="pc-grid">
      <section className="pc-card">
        <div className="pc-card-head"><div><div className="pc-card-title">Şirket ortamları</div><div className="pc-card-sub">Gerçek şirket kayıtları ve çevre bilgisi</div></div><Link className="pc-inline-link" href="/companies" data-testid="link-all-companies">Tüm şirketler <ArrowRight size={13} /></Link></div>
        {companyCount ? <div className="pc-company-list">{data.companies.slice(0, 6).map((company) => <div className="pc-company" key={company.id} data-testid={`row-overview-company-${company.id}`}>
          <div className="pc-company-name"><span className="pc-company-avatar">{initials(company.name)}</span><div><strong>{company.name}</strong><small>{company.code}</small></div></div>
          <span className={`pc-env ${company.environment === 'test' ? 'test' : ''}`}><i />{company.environment === 'live' ? 'Canlı' : 'Test'}</span>
          <div className="pc-users">{company.activeEmployeeCount} etkin çalışan<small>{company.branchCount} şube</small></div>
          <div className="pc-company-last"><MailStatus status={company.mailStatus} /></div>
        </div>)}</div> : <div className="pc-empty" data-testid="state-overview-companies-empty"><div><strong>Şirket kaydı yok</strong>Sunucu şu anda şirket döndürmedi.</div></div>}
      </section>
      <div className="pc-side-stack">
        <section className="pc-card"><div className="pc-card-head"><div><div className="pc-card-title">Ortam durumu</div><div className="pc-card-sub">Erişilebilirlik sunucu yanıtına göre gösterilir.</div></div><Link href="/environments" className="pc-inline-link" data-testid="link-environments">Ayrıntılar <ArrowRight size={13} /></Link></div>
          <div className="pc-status-body">{data.environments.map((env) => <div className="pc-status-row" key={env.environment} data-testid={`summary-environment-${env.environment}`}>
            <div className="pc-status-left"><span className={`pc-env-logo ${env.environment === 'live' ? 'prod' : ''}`}>{env.environment === 'live' ? <Cloud size={14} /> : <Globe2 size={14} />}</span><div><strong>{env.environment === 'live' ? 'Canlı ortam' : 'Test ortamı'}</strong><small>{env.companyCount} şirket · {env.branchCount} şube</small></div></div>
            <span className={`pc-state ${env.available ? '' : 'offline'}`}>{env.available ? 'Erişilebilir' : 'Kullanılamıyor'}</span>
          </div>)}</div>
        </section>
        <section className="pc-card"><div className="pc-card-head"><div><div className="pc-card-title">Yedekleme durumu</div><div className="pc-card-sub">Servis entegrasyon bilgisi</div></div><Link href="/backups" className="pc-inline-link" data-testid="link-backups">Ayrıntılar <ArrowRight size={13} /></Link></div>
          <div className="pc-status-body"><div className="pc-callout"><Database size={17} /><div><strong>{data.backup.status === 'ready' ? 'Yedekleme hazır' : data.backup.status === 'partial' ? 'Kısmi yedekleme kapsamı' : 'Yedekleme kullanılamıyor'}</strong><p>{data.backup.message}</p></div></div></div>
        </section>
      </div>
    </div>
    <footer className="pc-footer"><span><Activity size={13} /> Özet oluşturulma: {dateTime(data.generatedAt)}</span><span>Proje yönetimi · {data.activeEnvironment === 'live' ? 'Canlı' : 'Test'} etkin</span></footer>
  </>;
}

function EnvironmentsPage({ overview }: { overview: OverviewQuery }) {
  const environments = overview.data?.environments ?? [];
  const availableEnvironments = environments.filter((environment) => environment.available);
  const recentOperationCount = availableEnvironments.reduce((total, environment) => total + environment.recentOperationCount, 0);
  const authorizationNeededCount = availableEnvironments.reduce((total, environment) => total + environment.authorizationNeededMailCount, 0);
  const connectedMailCount = availableEnvironments.reduce((total, environment) => total + environment.connectedMailCount, 0);
  return <section>
    <PageHeading title="Ortamlar" description="Test ve Canlı veritabanı erişimini, operasyon özetini ve posta bağlantı durumunu izleyin.">
      <div className="pc-environment-page-actions">
        {overview.data ? <span className="pc-inline-note">Son kontrol: {dateTime(overview.data.generatedAt)}</span> : null}
        <button className="pc-button" type="button" onClick={() => void overview.refetch()} disabled={overview.isFetching} data-testid="button-refresh-environments">
          <RefreshCw size={13} className={overview.isFetching ? 'pc-spin' : ''} /> {overview.isFetching ? 'Kontrol ediliyor' : 'Şimdi kontrol et'}
        </button>
      </div>
    </PageHeading>
    {overview.isLoading ? <div className="pc-grid"><div className="pc-card"><LoadingRows /></div><div className="pc-card"><LoadingRows /></div></div> :
      overview.isError || !overview.data ? <div className="pc-card"><ErrorState message="Ortam durumu alınamadı." retry={() => void overview.refetch()} /></div> :
        <><div className="pc-banner"><span className="pc-banner-icon"><Globe2 size={17} /></span><div className="pc-banner-copy"><strong>Etkin uygulama ortamı: {overview.data.activeEnvironment === 'live' ? 'Canlı' : 'Test'}</strong><span>Bu sayfa ortam seçimini veya veritabanı bağlantılarını değiştirmez; yalnızca sunucunun doğrulayabildiği durumu gösterir.</span></div><div className="pc-banner-status"><i className="pc-status-dot" />{availableEnvironments.length} / {environments.length} erişilebilir</div></div>
          <div className="pc-environment-summary-grid" aria-label="Ortam operasyon özeti">
            <Metric icon={Database} label="Veritabanı erişimi" value={`${availableEnvironments.length} / ${environments.length}`} note="Bağlantı ve gerekli şema kontrolü" testId="metric-environment-database-access" />
            <Metric icon={Activity} label="Son 24 saat işlemi" value={String(recentOperationCount)} note="Erişilebilir ortamlardaki kayıtlı işlemler" testId="metric-environment-recent-operations" />
            <Metric icon={Mail} label="Posta bağlantı kaydı" value={`${connectedMailCount} kayıtlı`} note={`${authorizationNeededCount} posta kutusu yeniden yetki bekliyor`} testId="metric-environment-mail-status" />
          </div>
          <div className="pc-observability-note" role="note">
            <CircleAlert size={15} />
            <span>CPU/RAM, veritabanı boyutu ve bağlantı havuzu, oturum ve başarısız girişler, kuyruk/hata günlükleri, SSL ve dağıtım sürümü için bu uygulamaya bağlı doğrulanmış bir izleme kaynağı yok; bu değerler burada tahmin edilerek gösterilmez.</span>
          </div>
          <div className="pc-grid pc-environment-grid">{overview.data.environments.map((env) => <EnvironmentStatus key={env.environment} env={env} />)}</div>
          {!overview.data.environments.length ? <div className="pc-card pc-empty" data-testid="state-environments-empty">Sunucu ortam kaydı döndürmedi.</div> : null}
          <div className="pc-environment-shortcuts">
            <Link href="/integrations" className="pc-inline-link" data-testid="link-environment-integrations">Entegrasyon ayrıntıları <ArrowRight size={13} /></Link>
            <Link href="/backups" className="pc-inline-link" data-testid="link-environment-backups">Yedekleme durumu <ArrowRight size={13} /></Link>
          </div>
          <div className="pc-inline-note">Veri zamanı: {dateTime(overview.data.generatedAt)} · Bu özet ortam erişimi, kayıt sayıları, son 24 saat işlemleri ve posta bağlantı durumunu kapsar.</div></>}
  </section>;
}

function IntegrationsPage({ overview }: { overview: OverviewQuery }) {
  return <section>
    <PageHeading title="Entegrasyonlar" description="Posta kutularının yalnızca bağlantı durumu; gizli kimlik bilgileri ve posta içeriği gösterilmez." />
    {overview.isLoading ? <div className="pc-card"><LoadingRows /></div> : overview.isError || !overview.data ?
      <div className="pc-card"><ErrorState message="Entegrasyon özetleri yüklenemedi." retry={() => void overview.refetch()} /></div> :
      <div className="pc-card">
        <div className="pc-card-head"><div><div className="pc-card-title">Posta kutusu durumu</div><div className="pc-card-sub">Sağlayıcı ve güvenli bağlantı durumu şirket bazında listelenir.</div></div></div>
        {overview.data.companies.length ? <div className="pc-table-wrap"><table className="pc-table" data-testid="table-integrations">
          <thead><tr><th>Şirket</th><th>Ortam</th><th>Sağlayıcı</th><th>Durum</th></tr></thead>
          <tbody>{overview.data.companies.map((company) => <tr key={company.id} data-testid={`row-integration-${company.id}`}>
            <td>{company.name}<div className="pc-inline-note">{company.code}</div></td>
            <td>{company.environment === 'live' ? 'Canlı' : 'Test'}</td>
            <td>{company.mailProvider ? company.mailProvider.toLocaleUpperCase('tr-TR') : 'Belirtilmemiş'}</td>
            <td><MailStatus status={company.mailStatus} /></td>
          </tr>)}</tbody></table></div> :
          <div className="pc-empty" data-testid="state-integrations-empty"><div><strong>Entegrasyon kaydı yok</strong>Sunucu şu anda şirket veya posta durumu özeti döndürmedi.</div></div>}
        <div className="pc-inline-note" style={{ padding: '0 17px 15px' }}>Bu görünüm posta içeriğine, erişim anahtarlarına veya kimlik bilgilerine erişmez.</div>
      </div>}
  </section>;
}

function formatBytes(value: number): string {
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function BackupsPage() {
  const client = useQueryClient();
  const backups = useGetProjectAdminBackups({
    query: {
      queryKey: getGetProjectAdminBackupsQueryKey(),
      retry: false,
      refetchOnWindowFocus: true,
    },
  });
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const createBackup = useCreateProjectAdminBackup({
    mutation: {
      onSuccess: async (backup) => {
        setActionError('');
        setNotice(`Yedek hazır: ${backup.filename}`);
        await Promise.all([
          client.invalidateQueries({ queryKey: getGetProjectAdminBackupsQueryKey() }),
          client.invalidateQueries({ queryKey: getGetProjectAdminOverviewQueryKey() }),
        ]);
      },
      onError: () => {
        setNotice('');
        setActionError('Yedek oluşturulamadı. Sunucu ve özel bulut depolama durumunu kontrol edin.');
      },
    },
  });

  const download = async (id: string, filename: string) => {
    setDownloadingId(id);
    setActionError('');
    try {
      const file = await downloadProjectAdminBackup(id, { responseType: 'blob' });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setActionError('Yedek indirilemedi. Yetkinizi ve bağlantınızı kontrol edip tekrar deneyin.');
    } finally {
      setDownloadingId(null);
    }
  };

  return <section>
    <PageHeading title="Yedeklemeler" description="Canlı PostgreSQL veritabanı yedeklerini Replit’in özel bulut depolamasında yönetin." />
    {backups.isLoading ? <div className="pc-card"><LoadingRows count={3} /></div> : backups.isError || !backups.data ?
      <div className="pc-card"><ErrorState message="Yedekleme bilgileri yüklenemedi." retry={() => void backups.refetch()} /></div> :
      <div className="pc-card">
        <div className="pc-card-head"><div><div className="pc-card-title">Bulut yedekleri</div><div className="pc-card-sub">Oluşturulan dosyalara yalnızca proje yöneticileri erişebilir.</div></div>
          <button className="pc-button primary" onClick={() => { setNotice(''); setActionError(''); createBackup.mutate(); }}
            disabled={createBackup.isPending} data-testid="button-create-backup">
            <Database size={14} />{createBackup.isPending ? 'Yedek alınıyor…' : 'Yedek Al'}
          </button></div>
        <div className="pc-settings-section">
          <div className="pc-callout"><Cloud size={19} /><div><strong>PostgreSQL · Canlı veritabanı</strong><p>Yedekler parolasız indirilir; özel bulut depolaması aktarımda ve depolamada koruma sağlar.</p></div></div>
          <div className="pc-callout" style={{ marginTop: 10 }}>
            <RefreshCw size={18} /><div><strong>Günlük zamanlama: {backups.data.scheduleTimes.join(' ve ')} · {backups.data.scheduleTimeZone}</strong>
              <p>{backups.data.message}</p></div>
          </div>
          <div className="pc-callout" style={{ marginTop: 10 }}>
            <Database size={18} /><div><strong>Microsoft SQL Server</strong>
              <p>{backups.data.sqlServerConfigured ? 'Bağlantı yapılandırıldı.' : 'Bağlantı yapılandırılmadı; bu nedenle SQL Server yedeği alınmıyor.'}</p></div>
            <span className={`pc-status-chip ${backups.data.sqlServerConfigured ? '' : 'warn'}`}>
              {backups.data.sqlServerConfigured ? 'Bağlı' : 'Yapılandırılmadı'}
            </span>
          </div>
          {notice ? <div role="status" className="pc-inline-note" data-testid="status-backup-created">{notice}</div> : null}
          {actionError ? <div role="alert" className="pc-inline-note" data-testid="status-backup-error" style={{ color: '#a44b45' }}>{actionError}</div> : null}
        </div>
        {backups.data.backups.length ? <div className="pc-table-wrap">
          <table className="pc-table" data-testid="table-backups">
            <thead><tr><th>Oluşturulma</th><th>Veritabanı</th><th>Ortam</th><th>Tür</th><th>Boyut</th><th>İşlem</th></tr></thead>
            <tbody>{backups.data.backups.map((backup) => <tr key={backup.id} data-testid={`row-backup-${backup.id}`}>
              <td>{dateTime(backup.createdAt)}</td>
              <td>PostgreSQL</td>
              <td>{backup.environment === 'live' ? 'Canlı' : 'Test'}</td>
              <td>{backup.trigger === 'scheduled' ? 'Otomatik' : 'Elle'}</td>
              <td>{formatBytes(backup.sizeBytes)}</td>
              <td><button className="pc-button" onClick={() => void download(backup.id, backup.filename)}
                disabled={downloadingId !== null} aria-label={`${backup.filename} yedeğini indir`}
                data-testid={`button-download-backup-${backup.id}`}>
                <Download size={13} />{downloadingId === backup.id ? 'İndiriliyor…' : 'İndir'}
              </button></td>
            </tr>)}</tbody>
          </table>
        </div> : <div className="pc-empty" data-testid="state-backups-empty">
          <div><strong>Henüz bulut yedeği yok</strong>İlk yedeği oluşturmak için “Yedek Al” düğmesini kullanın.</div>
        </div>}
        <div className="pc-inline-note" style={{ padding: '0 17px 16px' }}>
          Yedekler otomatik silinmez; saklama süresi belirlenmediği için depolama kullanımı zamanla artabilir.
        </div>
      </div>}
  </section>;
}

function AdminsPage({ access }: { access: ProjectAdminAccess }) {
  const client = useQueryClient();
  const addAdmin = useAddProjectAdmin();
  const removeAdmin = useRemoveProjectAdmin();
  const [email, setEmail] = useState('');
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [formError, setFormError] = useState('');
  const isRoot = access.isRootAdmin;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = email.trim();
    if (!normalized) { setFormError('E-posta adresi gerekli.'); return; }
    setFormError('');
    addAdmin.mutate({ data: { email: normalized } }, {
      onSuccess: (result) => {
        client.setQueryData(getGetProjectAdminAccessQueryKey(), result);
        setEmail('');
        setNotice('Proje yöneticisi erişimi güncellendi.');
      },
      onError: () => setFormError('Erişim verilemedi. Hesabı ve sunucu yetkisini kontrol edip tekrar deneyin.'),
    });
  };
  const revoke = (userId: string) => {
    removeAdmin.mutate({ params: { userId } }, {
      onSuccess: (result) => {
        client.setQueryData(getGetProjectAdminAccessQueryKey(), result);
        setPendingRemoval(null);
        setNotice('Proje yöneticisi erişimi kaldırıldı.');
      },
      onError: () => setFormError('Erişim kaldırılamadı. Sunucu yetkisini kontrol edip tekrar deneyin.'),
    });
  };
  return <section>
    <PageHeading title="Proje yöneticileri" description="Proje kapsamındaki yönetici erişimlerini görüntüleyin ve yetkiliyseniz düzenleyin." />
    {!isRoot ? <div className="pc-banner"><span className="pc-banner-icon"><ShieldCheck size={17} /></span><div className="pc-banner-copy"><strong>Salt görüntüleme erişimi</strong>
      <span>Yönetici erişimi verme veya kaldırma işlemi yalnızca kök yönetici tarafından yapılabilir. Yetkilendirme sunucuda da doğrulanır.</span></div></div> : null}
    {notice ? <div className="pc-callout" role="status" data-testid="status-admin-result" style={{ marginBottom: 14 }}><Check size={15} /><div><strong>{notice}</strong></div></div> : null}
    <div className="pc-grid">
      <div className="pc-card">
        <div className="pc-card-head"><div><div className="pc-card-title">Erişimi olan hesaplar</div><div className="pc-card-sub">Liste ve kimlik bilgileri canlı erişim API'sinden gelir.</div></div>
          <span className="pc-pill" data-testid="text-admin-count">{access.admins.length} yönetici</span></div>
        {access.admins.length ? <div className="pc-list">{access.admins.map((admin) => <div className="pc-row" key={admin.userId} data-testid={`row-admin-${admin.userId}`}>
          <div className="pc-status-left"><span className="pc-avatar">{initials(admin.name || admin.email)}</span><div className="pc-row-main"><strong>{admin.name || admin.email}</strong><small>{admin.email}</small></div></div>
          {isRoot ? pendingRemoval === admin.userId ?
            <div className="pc-confirm"><span>Erişim kaldırılsın mı?</span><button className="pc-button danger" disabled={removeAdmin.isPending} onClick={() => revoke(admin.userId)} data-testid={`button-confirm-revoke-${admin.userId}`}>Onayla</button>
              <button className="pc-icon-btn" aria-label="İptal" onClick={() => setPendingRemoval(null)} data-testid={`button-cancel-revoke-${admin.userId}`}><X size={13} /></button></div> :
            <button className="pc-button danger" onClick={() => { setFormError(''); setPendingRemoval(admin.userId); }} data-testid={`button-revoke-admin-${admin.userId}`}>Erişimi kaldır</button> : null}
        </div>)}</div> : <div className="pc-empty" data-testid="state-admins-empty"><div><strong>Yönetici kaydı bulunamadı</strong>API şu anda yönetici hesabı döndürmedi.</div></div>}
      </div>
      <div className="pc-card">
        <div className="pc-card-head"><div><div className="pc-card-title">Yeni yönetici erişimi</div><div className="pc-card-sub">Mevcut doğrulanmış hesaba proje erişimi verir.</div></div></div>
        <div className="pc-settings-section">
          {isRoot ? <form className="pc-form" onSubmit={submit} data-testid="form-add-admin">
            <input className="pc-input" type="email" required maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)}
              aria-label="Yönetici e-posta adresi" placeholder="hesap@ornek.com" data-testid="input-admin-email" />
            <button className="pc-button primary" type="submit" disabled={addAdmin.isPending} data-testid="button-add-admin">{addAdmin.isPending ? 'Ekleniyor…' : 'Erişim ver'}</button>
          </form> : <div className="pc-empty" style={{ minHeight: 75 }}><div><strong>İşlem kapalı</strong>Kök yönetici değilsiniz; erişim değişikliği sunucu tarafından reddedilir.</div></div>}
          {formError ? <p className="pc-inline-note" role="alert" data-testid="text-admin-error">{formError}</p> : null}
          <p className="pc-inline-note">Bu işlem kullanıcı hesabı oluşturmaz. Yalnızca sunucunun kabul ettiği mevcut hesabı yetkilendirir.</p>
        </div>
        <div className="pc-settings-section"><h3>Kök yönetici</h3><p data-testid="text-root-admin">{access.rootEmail || 'Sunucu kök yönetici e-postasını paylaşmadı.'}</p></div>
      </div>
    </div>
  </section>;
}

function InterfacePage() {
  const client = useQueryClient();
  const settings = useGetProjectAdminSettings({ query: { queryKey: getGetProjectAdminSettingsQueryKey() } });
  const updateSettings = useUpdateProjectAdminSettings();
  const [draft, setDraft] = useState<ProjectAdminSettings | null>(null);
  const [draggedMenu, setDraggedMenu] = useState<{ scope: 'production' | 'accounting'; key: string } | null>(null);
  const [savedMessage, setSavedMessage] = useState('');
  const [saveError, setSaveError] = useState('');
  useEffect(() => { if (settings.data) setDraft(settings.data); }, [settings.data]);
  const updateDraft = (updater: (current: ProjectAdminSettings) => ProjectAdminSettings) => {
    setDraft((current) => current ? updater(current) : current);
    setSavedMessage('');
    setSaveError('');
  };
  const save = () => {
    if (!draft) return;
    updateSettings.mutate({ data: draft }, {
      onSuccess: (data) => {
        client.setQueryData(getGetProjectAdminSettingsQueryKey(), data);
        setDraft(data);
        setSavedMessage('Arayüz ayarları kaydedildi.');
        setSaveError('');
      },
      onError: () => setSaveError('Ayarlar kaydedilemedi. Yetkinizi ve bağlantınızı kontrol edin.'),
    });
  };
  const move = (index: number, direction: -1 | 1) => updateDraft((current) => {
    const next = [...current.navigationOrder];
    const target = index + direction;
    if (target < 0 || target >= next.length) return current;
    [next[index], next[target]] = [next[target], next[index]];
    return { ...current, navigationOrder: next };
  });
  const moveAccountingMenu = (menu: AccountingMenuKey, direction: -1 | 1) => updateDraft((current) => {
    const next = [...current.accountingNavigationOrder];
    const index = next.indexOf(menu);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= next.length) return current;
    [next[index], next[target]] = [next[target], next[index]];
    return { ...current, accountingNavigationOrder: next };
  });
  const onMenuDragStart = (scope: 'production' | 'accounting', key: string, event: DragEvent<HTMLButtonElement>) => {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', key);
    setDraggedMenu({ scope, key });
  };
  const onMenuDrop = (scope: 'production' | 'accounting', target: string, event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const source = draggedMenu?.key ?? event.dataTransfer.getData('text/plain');
    if (!source || draggedMenu?.scope !== scope) {
      setDraggedMenu(null);
      return;
    }
    updateDraft((current) => scope === 'production'
      ? { ...current, navigationOrder: moveMenuKey(current.navigationOrder, source, target as ProjectAdminSettings['navigationOrder'][number]) }
      : { ...current, accountingNavigationOrder: moveMenuKey(current.accountingNavigationOrder, source, target as AccountingMenuKey) });
    setDraggedMenu(null);
  };
  const accountingOrder = draft?.accountingNavigationOrder ?? [];
  const accountingOrderIndex = new Map(accountingOrder.map((menu, index) => [menu, index]));
  const configuredAccountingGroups = accountingMenuGroups
    .map((group) => ({
      ...group,
      items: group.items
        .filter((item) => accountingOrderIndex.has(item.key))
        .sort((left, right) => (accountingOrderIndex.get(left.key) ?? 999) - (accountingOrderIndex.get(right.key) ?? 999)),
    }))
    .filter((group) => group.items.length > 0)
    .sort((left, right) =>
      Math.min(...left.items.map((item) => accountingOrderIndex.get(item.key) ?? 999)) -
      Math.min(...right.items.map((item) => accountingOrderIndex.get(item.key) ?? 999)),
    );
  return <section>
    <PageHeading title="Arayüz ayarları" description="Üretim ve Muhasebe uygulamalarında ortak kullanılacak menü düzeni ve görünüm tercihleri." />
    {settings.isLoading ? <div className="pc-grid"><div className="pc-card"><LoadingRows /></div><div className="pc-card"><LoadingRows /></div></div> :
      settings.isError ? <div className="pc-card"><ErrorState message="Proje arayüz ayarları alınamadı." retry={() => void settings.refetch()} /></div> :
        !draft ? <div className="pc-card pc-empty" data-testid="state-settings-empty">Sunucu ayar kaydı döndürmedi.</div> :
          <div className="pc-settings-layout">
            <div className="pc-card">
              <div className="pc-card-head"><div><div className="pc-card-title">Menü düzeni</div><div className="pc-card-sub">Sıralama, görünürlük ve menü simgeleri uygulama bazında yönetilir.</div></div></div>
              <div className="pc-settings-section"><h3>Üretim uygulaması</h3><p>Sıralamak için tutma simgesini sürükleyin; isterseniz oklarla da taşıyabilirsiniz. Bu sıra ana FVYS gezinmesinde uygulanır.</p>
                {draft.navigationOrder.map((menu, index) => <div
                  className={`pc-menu-setting ${draggedMenu?.scope === 'production' && draggedMenu.key === menu ? 'is-dragging' : ''}`}
                  key={menu} data-testid={`setting-menu-${menu}`}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => onMenuDrop('production', menu, event)}
                >
                  <div className="pc-order-buttons">
                    <button type="button" className="pc-icon-btn pc-drag-handle" draggable
                      onDragStart={(event) => onMenuDragStart('production', menu, event)}
                      onDragEnd={() => setDraggedMenu(null)}
                      aria-label={`${menuLabels[menu] || menu} öğesini sürükle`}
                      title="Sürükleyerek sırala" data-testid={`button-menu-drag-${menu}`}><GripVertical size={13} /></button>
                    <button className="pc-icon-btn" disabled={index === 0} aria-label={`${menuLabels[menu] || menu} yukarı taşı`} onClick={() => move(index, -1)} data-testid={`button-menu-up-${menu}`}><ArrowUp size={13} /></button>
                    <button className="pc-icon-btn" disabled={index === draft.navigationOrder.length - 1} aria-label={`${menuLabels[menu] || menu} aşağı taşı`} onClick={() => move(index, 1)} data-testid={`button-menu-down-${menu}`}><ArrowDown size={13} /></button>
                  </div>
                  <span className="pc-menu-title">{menuLabels[menu] || menu}</span>
                  <select className="pc-select" aria-label={`${menuLabels[menu] || menu} simgesi`} value={draft.iconOverrides[menu] || ''} onChange={(event) => updateDraft((current) => ({
                    ...current, iconOverrides: { ...current.iconOverrides, [menu]: event.target.value as ProjectAdminSettings['iconOverrides'][string] },
                  }))} data-testid={`select-menu-icon-${menu}`}>
                    <option value="">Varsayılan simge</option>{iconChoices.map((icon) => <option value={icon} key={icon}>{iconNames[icon]}</option>)}
                  </select>
                  <label className="pc-switch"><input type="checkbox" checked={!draft.hiddenMenus.includes(menu)} onChange={(event) => updateDraft((current) => ({
                    ...current, hiddenMenus: event.target.checked ? current.hiddenMenus.filter((item) => item !== menu) : [...current.hiddenMenus, menu],
                  }))} data-testid={`toggle-menu-visible-${menu}`} /> Görünür</label>
                </div>)}
                {!draft.navigationOrder.length ? <div className="pc-empty" data-testid="state-navigation-empty">Sunucu menü sırası döndürmedi.</div> : null}
              </div>
              <div className="pc-settings-section"><h3>FVYS / Muhasebe paneli</h3><p>Alt menüleri sürükleme tutamacıyla sıralayın; oklar yedek sıralama yöntemi olarak korunur. Görünürlük ve simge ayarları da aynı şekilde çalışır.</p>
                {configuredAccountingGroups.map((group) => <div className="pc-menu-group" key={group.label}>
                  <h4 className="pc-menu-group-heading">{group.label}</h4>
                  {group.items.map(({ key: menu, label }) => {
                    const index = accountingOrder.indexOf(menu);
                    return <div className={`pc-menu-setting ${draggedMenu?.scope === 'accounting' && draggedMenu.key === menu ? 'is-dragging' : ''}`}
                      key={menu} data-testid={`setting-menu-${menu}`}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={(event) => onMenuDrop('accounting', menu, event)}>
                      <div className="pc-order-buttons">
                        <button type="button" className="pc-icon-btn pc-drag-handle" draggable
                          onDragStart={(event) => onMenuDragStart('accounting', menu, event)}
                          onDragEnd={() => setDraggedMenu(null)}
                          aria-label={`${label} öğesini sürükle`}
                          title="Sürükleyerek sırala" data-testid={`button-menu-drag-${menu}`}><GripVertical size={13} /></button>
                        <button className="pc-icon-btn" disabled={index === 0} aria-label={`${label} yukarı taşı`} onClick={() => moveAccountingMenu(menu, -1)} data-testid={`button-menu-up-${menu}`}><ArrowUp size={13} /></button>
                        <button className="pc-icon-btn" disabled={index === accountingOrder.length - 1} aria-label={`${label} aşağı taşı`} onClick={() => moveAccountingMenu(menu, 1)} data-testid={`button-menu-down-${menu}`}><ArrowDown size={13} /></button>
                      </div>
                      <span className="pc-menu-title">{label}</span>
                      <select className="pc-select" aria-label={`${label} simgesi`} value={draft.iconOverrides[menu] || ''} onChange={(event) => updateDraft((current) => ({
                        ...current, iconOverrides: { ...current.iconOverrides, [menu]: event.target.value as ProjectAdminSettings['iconOverrides'][string] },
                      }))} data-testid={`select-menu-icon-${menu}`}>
                        <option value="">Varsayılan simge</option>{iconChoices.map((icon) => <option value={icon} key={icon}>{iconNames[icon]}</option>)}
                      </select>
                      <label className="pc-switch"><input type="checkbox" checked={!draft.hiddenAccountingMenus.includes(menu)} onChange={(event) => updateDraft((current) => ({
                        ...current, hiddenAccountingMenus: event.target.checked ? current.hiddenAccountingMenus.filter((item) => item !== menu) : [...current.hiddenAccountingMenus, menu],
                      }))} data-testid={`toggle-menu-visible-${menu}`} /> Görünür</label>
                    </div>;
                  })}
                </div>)}
                {!accountingOrder.length ? <div className="pc-empty" data-testid="state-accounting-navigation-empty">Muhasebe menü sırası döndürmedi.</div> : null}
              </div>
              <div className="pc-settings-section">
                <QuickAccessAvailabilitySettings
                  hiddenKeys={draft.hiddenQuickAccessKeys}
                  onChange={(hiddenQuickAccessKeys) => updateDraft((current) => ({ ...current, hiddenQuickAccessKeys }))}
                />
              </div>
            </div>
            <div className="pc-card">
              <div className="pc-card-head"><div><div className="pc-card-title">Görünüm yoğunluğu</div><div className="pc-card-sub">Proje genelinde içerik genişliği ve aralık tercihi.</div></div></div>
              <div className="pc-settings-section pc-settings-options">
                <div className="pc-field"><label>Yoğunluk</label><div className="pc-segment" role="group" aria-label="Yoğunluk">
                  <button type="button" className={draft.density === 'comfortable' ? 'selected' : ''} onClick={() => updateDraft((current) => ({ ...current, density: 'comfortable' }))} data-testid="button-density-comfortable">Rahat</button>
                  <button type="button" className={draft.density === 'compact' ? 'selected' : ''} onClick={() => updateDraft((current) => ({ ...current, density: 'compact' }))} data-testid="button-density-compact">Kompakt</button>
                </div></div>
                <div className="pc-field"><label>İçerik genişliği</label><div className="pc-segment" role="group" aria-label="İçerik genişliği">
                  <button type="button" className={draft.contentWidth === 'standard' ? 'selected' : ''} onClick={() => updateDraft((current) => ({ ...current, contentWidth: 'standard' }))} data-testid="button-width-standard">Standart</button>
                  <button type="button" className={draft.contentWidth === 'wide' ? 'selected' : ''} onClick={() => updateDraft((current) => ({ ...current, contentWidth: 'wide' }))} data-testid="button-width-wide">Geniş</button>
                </div></div>
                <button className="pc-button primary" onClick={save} disabled={updateSettings.isPending} data-testid="button-save-interface">{updateSettings.isPending ? 'Kaydediliyor…' : 'Ayarları kaydet'} <Check size={14} /></button>
                {savedMessage ? <div role="status" className="pc-inline-note" data-testid="status-settings-saved">{savedMessage}</div> : null}
                {saveError ? <div role="alert" className="pc-inline-note" data-testid="status-settings-error">{saveError}</div> : null}
              </div>
              <div className="pc-settings-section"><div className="pc-callout"><ShieldCheck size={17} /><div><strong>Paylaşılan proje ayarı</strong><p>Kaydedilen tercihler proje genelinde kullanılır; sunucu erişim kuralları değişmez.</p></div></div></div>
            </div>
          </div>}
  </section>;
}

function AccessScreen({ mode, retry }: { mode: 'signed-out' | 'denied' | 'error'; retry: () => void }) {
  const signedOut = mode === 'signed-out';
  const error = mode === 'error';
  return <div className="pc-auth-screen"><div className="pc-auth-card">
    <span className="pc-mark"><Command size={18} /></span>
    <div className="pc-eyebrow">Proje Kontrol Merkezi</div>
    <h1>{signedOut ? 'Oturum açmanız gerekiyor' : error ? 'Erişim durumu alınamadı' : 'Bu alana erişim izniniz yok'}</h1>
    <p>{signedOut ? 'Yönetim panelini açmak için önce ana uygulamada oturum açın. Bu merkez ayrı bir yönetim alanıdır.' :
      error ? 'Kimlik doğrulama yanıtı şu anda alınamıyor. Bağlantınızı kontrol edip yeniden deneyin.' :
        'Bu merkez yalnızca proje yöneticileri içindir. Erişim yetkisi sunucu tarafından belirlenir; şirket yöneticiliği tek başına yeterli değildir.'}</p>
    {error ? <div className="pc-auth-links"><button className="pc-button primary" onClick={retry} data-testid="button-retry-access"><RefreshCw size={14} /> Yeniden dene</button>
      <a className="pc-button" href="/project-control-center/" data-testid="link-return-control-center">Kontrol merkezine dön</a></div> :
      <div className="pc-auth-links"><a href="/" className="pc-button primary" data-testid="link-main-app-sign-in">Ana uygulamaya git ve oturum aç <ArrowRight size={14} /></a>
        <a href="/project-control-center/" className="pc-button" data-testid="link-return-control-center">Kontrol merkezine dön</a></div>}
  </div></div>;
}

function Workspace() {
  const [location, setLocation] = useLocation();
  const { ready: contextReady } = useBoundOrganizationContext();
  const [mobileNav, setMobileNav] = useState(false);
  const { signOut } = useClerk();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const access = useGetProjectAdminAccess({
    query: {
      queryKey: getGetProjectAdminAccessQueryKey(),
      enabled: contextReady,
      retry: false,
      refetchOnWindowFocus: true,
    },
  });
  const isAdmin = Boolean(access.data?.isProjectAdmin);
  const overview = useGetProjectAdminOverview({
    query: { queryKey: getGetProjectAdminOverviewQueryKey(), enabled: isAdmin, refetchOnWindowFocus: true },
  });
  const status = errorStatus(access.error);
  if (!contextReady || access.isLoading) return <div className="pc-auth-screen"><div className="pc-auth-card" aria-label="Erişim doğrulanıyor" data-testid="state-access-loading">
    <span className="pc-mark"><ShieldCheck size={17} /></span><h1>Erişim doğrulanıyor</h1><div className="pc-skeleton" /></div></div>;
  if (access.isError) return <AccessScreen mode={status === 401 ? 'signed-out' : status === 403 ? 'denied' : 'error'} retry={() => void access.refetch()} />;
  if (!access.data?.isProjectAdmin) return <AccessScreen mode="denied" retry={() => void access.refetch()} />;

  const currentLabel = location.startsWith('/companies/') ? 'Şirket Detayı' : navItems.find((item) => item.href === location)?.label ?? 'Genel Bakış';
  const visibleNavItems = navItems.filter((item) =>
    item.href !== '/users' || access.data!.isRootAdmin,
  );
  const handleSignOut = async () => {
    setSigningOut(true);
    setSignOutError('');
    try {
      await signOut({ redirectUrl: '/' });
    } catch {
      setSigningOut(false);
      setSignOutError('Oturum kapatılamadı. Lütfen tekrar deneyin.');
    }
  };
  return <div className="pc-shell">
    <aside className={`pc-sidebar ${mobileNav ? 'open' : ''}`}>
      <div className="pc-brand"><span className="pc-mark"><Command size={18} strokeWidth={2.5} /></span><div><div className="pc-brand-name">Proje Kontrol Merkezi</div><div className="pc-brand-sub">Güvenli yönetim alanı</div></div></div>
      <div className="pc-workspace"><div className="pc-workspace-label">Proje alanı</div><div className="pc-workspace-row"><span><i className="pc-dot" />Kontrol düzlemi</span><ChevronDown size={14} /></div></div>
      <div className="pc-nav-label">Yönetim</div>
      <nav className="pc-nav" aria-label="Ana gezinme">{visibleNavItems.map(({ href, label, icon: Icon }) =>
        <Link key={href} href={href} className={location === href ? 'active' : ''} onClick={() => setMobileNav(false)} data-testid={`link-nav-${href === '/' ? 'overview' : href.slice(1)}`}>
          <Icon size={16} strokeWidth={1.8} />{label}</Link>)}</nav>
      <div className="pc-sidebar-foot"><div className="pc-admin"><span className="pc-avatar">PK</span><div><strong>Proje yöneticisi</strong><small>{access.data.isRootAdmin ? 'Kök yönetici yetkisi' : 'Yönetici erişimi'}</small></div></div></div>
    </aside>
    <main className="pc-main">
      <header className="pc-topbar"><button className="pc-mobile-menu" aria-label={mobileNav ? 'Menüyü kapat' : 'Menüyü aç'} onClick={() => setMobileNav(!mobileNav)} data-testid="button-mobile-menu">{mobileNav ? <X size={16} /> : <Menu size={16} />}</button>
        <div className="pc-crumb">Proje yönetimi <span style={{ padding: '0 7px', color: '#cad4d1' }}>/</span><strong>{currentLabel}</strong></div>
        <div className="pc-top-actions"><span className="pc-pill"><ShieldCheck size={13} /> Yetkili oturum</span>
          <button className="pc-button" onClick={() => void handleSignOut()} disabled={signingOut} data-testid="button-sign-out">
            <LogOut size={14} />{signingOut ? 'Kapatılıyor…' : 'Oturumu kapat'}
          </button></div><WorkspaceContextBar /></header>
      {signOutError ? <div className="pc-inline-note" role="alert" style={{ padding: '8px 24px 0' }}>{signOutError}</div> : null}
      <div className="pc-page"><div className="pc-workspace-grid">
        <div className="pc-route-content">
        <Switch>
          <Route path="/">{() => <OverviewPage overview={overview} access={access.data!} />}</Route>
          <Route path="/companies">{() => <CompaniesPage overview={overview} />}</Route>
          <Route path="/companies/:environment/:companyId">{(params) => <CompanyDetailPage
            environment={params.environment === 'live' ? 'live' : 'test'}
            companyId={params.companyId}
            onBack={() => setLocation('/companies')}
          />}</Route>
          <Route path="/inventory" component={InventoryReportPage} />
          <Route path="/environments">{() => <EnvironmentsPage overview={overview} />}</Route>
          <Route path="/integrations">{() => <IntegrationsPage overview={overview} />}</Route>
          <Route path="/backups">{() => <BackupsPage />}</Route>
          <Route path="/admins">{() => <AdminsPage access={access.data!} />}</Route>
          <Route path="/users">{() => access.data!.isRootAdmin ? <UserAccessPage /> : <div className="pc-inline-note" role="alert" data-testid="state-user-access-denied">FVYS çalışan erişimlerini yalnızca kök yönetici yönetebilir.</div>}</Route>
          <Route path="/interface" component={InterfacePage} />
          <Route component={NotFound} />
        </Switch>
        </div><QuickAccessPanel /></div>
      </div>
    </main>
  </div>;
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  if (!clerkPublishableKey) throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY');
  return <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <ClerkProvider publishableKey={clerkPublishableKey} proxyUrl={clerkProxyUrl}>
        <WouterRouter base={basePath}>
          <SessionIdleLogoutGuard />
          <RoutedErrorBoundary><Workspace /></RoutedErrorBoundary>
        </WouterRouter>
      </ClerkProvider>
      <Toaster />
    </TooltipProvider>
  </QueryClientProvider>;
}

export default App;
