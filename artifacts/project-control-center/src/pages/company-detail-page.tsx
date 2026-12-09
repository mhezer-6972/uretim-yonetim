import { useState } from 'react';
import {
  Activity, ArrowLeft, Building2, CheckCircle2, CircleAlert, Clock3,
  Database, Layers3, Mail, MapPin, RefreshCw, Shield, Users,
} from 'lucide-react';
import {
  getGetProjectAdminBackupsQueryKey,
  getGetProjectAdminCompanyDetailsQueryKey,
  useGetProjectAdminBackups,
  useGetProjectAdminCompanyDetails,
} from '@workspace/api-client-react';
import type { ProjectAdminCompanyDetails } from '@workspace/api-client-react';

type Environment = 'test' | 'live';
type Props = { environment: Environment; companyId: string; onBack: () => void };
type Tab = 'overview' | 'users' | 'locations' | 'integrations' | 'activity';

const tabs: Array<{ key: Tab; label: string; icon: typeof Building2 }> = [
  { key: 'overview', label: 'Genel Bakış', icon: Activity },
  { key: 'users', label: 'Kullanıcılar', icon: Users },
  { key: 'locations', label: 'Şubeler ve Depolar', icon: Layers3 },
  { key: 'integrations', label: 'Entegrasyonlar', icon: Mail },
  { key: 'activity', label: 'Denetim Kaydı', icon: Shield },
];

const roleLabels: Record<string, string> = {
  admin: 'Yönetici',
  planner: 'Planlamacı',
  operator: 'Operatör',
  viewer: 'Görüntüleyici',
};
const menuLabels: Record<string, string> = {
  dashboard: 'Genel bakış', orders: 'Siparişler', planning: 'Planlama', workOrders: 'İş emirleri',
  operations: 'Operasyonlar', quality: 'Kalite', shipments: 'Sevkiyatlar', recipes: 'Reçeteler',
  mrpRecipes: 'MRP reçeteleri', definitions: 'Tanımlar', accounts: 'Cari hesaplar',
  stock: 'Stok', invoices: 'Faturalar', organization: 'Organizasyon', reports: 'Raporlar',
  settings: 'Ayarlar',
};
const dataLabels: Record<keyof ProjectAdminCompanyDetails['dataAvailability'], string> = {
  companyTaxDetails: 'Şirket vergi bilgileri',
  branchContactDetails: 'Şube adres ve iletişim bilgileri',
  loginIpHistory: 'Oturum açma IP geçmişi',
  deviceAssignments: 'Cihaz atamaları',
  perCompanyDatabaseSize: 'Şirkete özel veritabanı boyutu',
  companyBackupHistory: 'Şirkete özel yedekleme geçmişi',
  externalApiKeys: 'Harici API anahtarları',
};

function dateTime(value: string | null | undefined): string {
  if (!value) return 'Kayıt yok';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Tarih bilgisi yok' :
    new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function bytes(value: number | null): string {
  if (value === null) return 'Boyut bilgisi alınmadı';
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  return `${(value / 1024 ** 3).toFixed(2)} GB`;
}

function Status({ active, children }: { active: boolean; children: string }) {
  return <span className={`pc-status-chip ${active ? '' : 'warn'}`}><i className="pc-status-dot" />{children}</span>;
}

function Empty({ title, children }: { title: string; children: string }) {
  return <div className="pc-empty" data-testid="state-company-detail-empty"><div><strong>{title}</strong>{children}</div></div>;
}

function MetricTile({ label, value, note, testId }: { label: string; value: string | number; note: string; testId: string }) {
  return <div className="pc-metric" data-testid={testId}>
    <div className="pc-metric-head">{label}</div>
    <div className="pc-metric-value">{value}</div>
    <div className="pc-metric-note">{note}</div>
  </div>;
}

function Permissions({ permissions }: { permissions: ProjectAdminCompanyDetails['employees'][number]['permissions'] }) {
  const entries = Object.entries(permissions).filter(([, value]) => value !== null && value !== undefined && value !== false);
  if (!entries.length) return <span className="pc-inline-note">Menü izni kaydı yok</span>;
  return <div className="pc-company-detail-permissions">
    {entries.map(([key, value]) => {
      const flags = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
      const allowed = Object.entries(flags).filter(([, enabled]) => enabled === true).map(([flag]) =>
        flag === 'view' ? 'Görüntüleme' : flag === 'edit' ? 'Düzenleme' : flag);
      const label = menuLabels[key] ?? key;
      return <span className="pc-pill" key={key} data-testid={`permission-${key}`}>
        {label}{allowed.length ? ` · ${allowed.join(', ')}` : typeof value === 'boolean' ? (value ? ' · Açık' : '') : ''}
      </span>;
    })}
  </div>;
}

function Overview({ data }: { data: ProjectAdminCompanyDetails }) {
  const availability = Object.entries(data.dataAvailability) as Array<[keyof ProjectAdminCompanyDetails['dataAvailability'], boolean]>;
  const backups = useGetProjectAdminBackups({ query: {
    queryKey: getGetProjectAdminBackupsQueryKey(),
    retry: false,
    refetchOnWindowFocus: true,
  } });
  const latestBackup = backups.data?.backups
    .filter((backup) => backup.environment === data.environment)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
  return <>
    <div className="pc-metrics" aria-label="Şirket özeti">
      <MetricTile label="Etkin çalışan" value={data.metrics.activeEmployees} note="Erişimi etkin kullanıcılar" testId="metric-company-active-employees" />
      <MetricTile label="Etkin olmayan" value={data.metrics.inactiveEmployees} note="Erişimi kapalı kullanıcılar" testId="metric-company-inactive-employees" />
      <MetricTile label="Şube / depo" value={`${data.metrics.branches} / ${data.metrics.warehouses}`} note="Şirket kapsamındaki kayıtlar" testId="metric-company-locations" />
      <MetricTile label="Bugünkü işlemler" value={data.metrics.operationsToday} note="İşlem geçmişine kaydedilen istekler" testId="metric-company-operations" />
      <MetricTile label="Bugün açılan iş emirleri" value={data.metrics.workOrdersToday} note="Şirket kaydına bağlı, bugün oluşturulanlar" testId="metric-company-work-orders-today" />
      <MetricTile label="Bugünkü stok hareketleri" value={data.metrics.stockMovementsToday} note="Şubelerin depolarındaki hareketler" testId="metric-company-stock-movements-today" />
    </div>
    <div className="pc-grid">
      <section className="pc-card" data-testid="card-company-identity">
        <div className="pc-card-head"><div><div className="pc-card-title">Şirket kimliği ve iletişim</div><div className="pc-card-sub">Seçili {data.environment === 'live' ? 'Canlı' : 'Test'} ortamındaki şirket kaydı</div></div></div>
        <div className="pc-status-body">
          <div className="pc-submetrics">
            <div className="pc-submetric"><span>Şirket adı</span><strong data-testid="company-detail-name">{data.company.name}</strong></div>
            <div className="pc-submetric"><span>Şirket kodu</span><strong data-testid="company-detail-code">{data.company.code}</strong></div>
            <div className="pc-submetric"><span>Vergi numarası</span><strong data-testid="company-detail-tax-number">{data.company.taxNumber || 'Belirtilmemiş'}</strong></div>
            <div className="pc-submetric"><span>Vergi dairesi</span><strong data-testid="company-detail-tax-office">{data.company.taxOffice || 'Belirtilmemiş'}</strong></div>
            <div className="pc-submetric"><span>Ticaret sicil no</span><strong data-testid="company-detail-trade-registry">{data.company.tradeRegistryNumber || 'Belirtilmemiş'}</strong></div>
            <div className="pc-submetric"><span>Telefon</span><strong data-testid="company-detail-phone">{data.company.phone || 'Belirtilmemiş'}</strong></div>
            <div className="pc-submetric"><span>E-posta</span><strong data-testid="company-detail-email">{data.company.email || 'Belirtilmemiş'}</strong></div>
          </div>
          <div className="pc-inline-note" data-testid="company-detail-address"><strong>Adres:</strong> {data.company.address || 'Belirtilmemiş'}</div>
        </div>
      </section>
      <section className="pc-card" data-testid="card-company-runtime">
        <div className="pc-card-head"><div><div className="pc-card-title">Ortam sağlığı</div><div className="pc-card-sub">Seçili ortamın doğrulanmış çalışma durumu</div></div>
          <Status active={data.runtime.apiResponding}>{data.runtime.apiResponding ? 'API yanıt veriyor' : 'API yanıt vermiyor'}</Status>
        </div>
        <div className="pc-status-body">
          <div className="pc-submetrics">
            <div className="pc-submetric"><span>API gecikmesi</span><strong>{data.runtime.latencyMs} ms</strong></div>
            <div className="pc-submetric"><span>Veritabanı boyutu</span><strong>{bytes(data.runtime.databaseSizeBytes)}</strong></div>
          </div>
          <div className="pc-observability-note" role="note" data-testid="note-shared-database-size">
            <Database size={15} />
            <span>Veritabanı boyutu şirket özelinde değildir; {data.environment === 'live' ? 'Canlı' : 'Test'} ortamındaki şirketlerin paylaştığı veritabanına aittir.</span>
          </div>
          <div className="pc-inline-note">Veri zamanı: {dateTime(data.generatedAt)}</div>
        </div>
      </section>
      <section className="pc-card">
        <div className="pc-card-head"><div><div className="pc-card-title">Veri kapsamı</div><div className="pc-card-sub">Sistemde tutulma durumu API yanıtına göre listelenir.</div></div></div>
        <div className="pc-list" data-testid="list-company-data-availability">
          {availability.map(([key, available]) => <div className="pc-row" key={key} data-testid={`availability-${key}`}>
            <div className="pc-row-main"><strong>{dataLabels[key]}</strong>
              <small>{available ? 'Bu ortamda kullanılabilir' : 'Bu ortamda desteklenmiyor'}</small></div>
            {available ? <CheckCircle2 size={16} aria-label="Mevcut" /> : <CircleAlert size={16} aria-label="Kayıt yok" />}
          </div>)}
        </div>
      </section>
      <section className="pc-card" data-testid="card-company-environment-backup">
        <div className="pc-card-head"><div><div className="pc-card-title">Ortam yedeklemesi</div><div className="pc-card-sub">Yalnızca seçili ortamın gerçek yedek kaydı</div></div>
          <Status active={!backups.isLoading && !backups.isError && Boolean(latestBackup)}>{backups.isLoading ? 'Yükleniyor' : latestBackup ? 'Yedek kaydı var' : backups.isError ? 'Durum alınamadı' : 'Kayıt yok'}</Status>
        </div>
        <div className="pc-status-body">
          {backups.isLoading ? <div className="pc-inline-note">Yedek bilgisi yükleniyor…</div> :
            backups.isError ? <div className="pc-inline-note">Ortam yedeği listesine erişilemedi.</div> :
              latestBackup ? <div className="pc-submetrics">
                <div className="pc-submetric"><span>Son yedek</span><strong>{dateTime(latestBackup.createdAt)}</strong></div>
                <div className="pc-submetric"><span>Dosya boyutu</span><strong>{bytes(latestBackup.sizeBytes)}</strong></div>
                <div className="pc-submetric"><span>Tür</span><strong>{latestBackup.trigger === 'scheduled' ? 'Otomatik' : 'Elle oluşturuldu'}</strong></div>
                <div className="pc-submetric"><span>Takvim</span><strong>{backups.data?.automated ? backups.data.scheduleTimes.join(' · ') : 'Otomatik plan yok'}</strong></div>
              </div> : <div className="pc-inline-note">Bu ortam için listelenebilen yedek bulunamadı.</div>}
          <div className="pc-observability-note" role="note" data-testid="note-shared-environment-backup">
            <Database size={15} /><span>Yedek şirket bazında değil, seçili ortamın ortak PostgreSQL veritabanının tamamı içindir.</span>
          </div>
        </div>
      </section>
    </div>
  </>;
}

function UsersTab({ data }: { data: ProjectAdminCompanyDetails }) {
  const [filter, setFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const employees = data.employees.filter((employee) => filter === 'all' || employee.status === filter);
  return <section className="pc-card">
    <div className="pc-card-head"><div><div className="pc-card-title">Şirket kullanıcıları</div><div className="pc-card-sub">Durum, rol, menü izinleri ve erişim geçmişi</div></div>
      <span className="pc-pill" data-testid="text-company-user-count">{employees.length} kullanıcı</span></div>
    <div className="pc-toolbar" role="group" aria-label="Kullanıcı durumu filtresi" data-testid="filter-company-users">
      {(['all', 'active', 'inactive'] as const).map((value) => <button key={value} className={`pc-button ${filter === value ? 'primary' : ''}`} type="button"
        onClick={() => setFilter(value)} aria-pressed={filter === value} data-testid={`button-user-filter-${value}`}>
        {value === 'all' ? 'Tümü' : value === 'active' ? 'Etkin' : 'Etkin değil'}
      </button>)}
    </div>
    {!employees.length ? <Empty title={data.employees.length ? 'Bu durumda kullanıcı yok' : 'Kullanıcı kaydı yok'}>Seçili şirket için sunucu kullanıcı kaydı döndürmedi.</Empty> :
      <div className="pc-company-detail-user-list">
        {employees.map((employee) => <article className="pc-company-detail-user" key={employee.id} data-testid={`card-company-user-${employee.id}`}>
          <div className="pc-company-detail-user-heading">
            <div className="pc-row-main"><strong>{employee.name} {employee.surname}</strong>
              <small>{employee.employeeCode} · {employee.email || 'E-posta kaydı yok'} · {employee.branchName || 'Şube atanmamış'}</small></div>
            <Status active={employee.status === 'active'}>{employee.status === 'active' ? 'Etkin' : 'Etkin değil'}</Status>
          </div>
          <div className="pc-company-detail-user-meta">
            <span><Shield size={13} /> {roleLabels[employee.role] ?? employee.role}</span>
            <span><Clock3 size={13} /> Oluşturulma: {dateTime(employee.createdAt)}</span>
            {employee.status === 'inactive' ? <span><Clock3 size={13} /> Devre dışı: {dateTime(employee.deactivatedAt)}</span> : null}
          </div>
          {employee.status === 'inactive' ? <p className="pc-company-detail-reason" data-testid={`text-deactivation-reason-${employee.id}`}>
            <strong>Devre dışı bırakma nedeni:</strong> {employee.deactivationReason || 'Neden kaydı yok'}
          </p> : null}
          <div className="pc-company-detail-permission-area"><span className="pc-inline-note">Menü izinleri</span><Permissions permissions={employee.permissions} /></div>
        </article>)}
      </div>}
  </section>;
}

function LocationsTab({ data }: { data: ProjectAdminCompanyDetails }) {
  if (!data.branches.length && !data.responsibilityCenters.length) return <div className="pc-card"><Empty title="Şube veya masraf merkezi kaydı yok">Sunucu bu şirket için konum kaydı döndürmedi.</Empty></div>;
  return <>
    {data.branches.length ? <section className="pc-card">
      <div className="pc-card-head"><div><div className="pc-card-title">Şubeler, depolar ve lokasyonlar</div><div className="pc-card-sub">Konum hiyerarşisi şirket kaydındaki yapıyı izler.</div></div></div>
      <div className="pc-company-detail-branches">
        {data.branches.map((branch) => <article className="pc-company-detail-branch" key={branch.id} data-testid={`branch-${branch.id}`}>
          <div className="pc-company-detail-branch-head"><div><Building2 size={16} /><div><strong>{branch.name}</strong><small>{branch.code}</small></div></div>
            <Status active={branch.status === 'active'}>{branch.status === 'active' ? 'Etkin şube' : 'Etkin değil'}</Status>
          </div>
          <div className="pc-inline-note" data-testid={`branch-contact-${branch.id}`}>
            {[
              branch.contactName,
              branch.address,
              branch.phone,
              branch.email,
            ].filter(Boolean).join(' · ') || 'Şube adres ve iletişim bilgisi girilmemiş.'}
          </div>
          {!branch.warehouses.length ? <div className="pc-inline-note">Bu şubede depo kaydı yok.</div> :
            branch.warehouses.map((warehouse) => <div className="pc-company-detail-warehouse" key={warehouse.id} data-testid={`warehouse-${warehouse.id}`}>
              <div className="pc-company-detail-warehouse-head"><div><Layers3 size={14} /><strong>{warehouse.name}</strong><span className="pc-pill">{warehouse.code} · {warehouse.type}</span></div>
                {warehouse.address ? <span className="pc-inline-note"><MapPin size={12} /> {warehouse.address}</span> : null}</div>
              {!warehouse.locations.length ? <div className="pc-inline-note">Lokasyon kaydı yok.</div> :
                <div className="pc-company-detail-location-list">{warehouse.locations.map((location) => <div className="pc-company-detail-location" key={location.id} data-testid={`location-${location.id}`}>
                  <span><MapPin size={12} />{location.name} <small>{location.code}</small></span><Status active={location.status === 'active'}>{location.status === 'active' ? 'Etkin' : 'Etkin değil'}</Status>
                </div>)}</div>}
            </div>)}
        </article>)}
      </div>
    </section> : null}
    <section className="pc-card pc-company-detail-centers">
      <div className="pc-card-head"><div><div className="pc-card-title">Sorumluluk merkezleri</div><div className="pc-card-sub">Muhasebe ve operasyon kapsamı</div></div></div>
      {data.responsibilityCenters.length ? <div className="pc-table-wrap"><table className="pc-table" data-testid="table-responsibility-centers">
        <thead><tr><th>Kod</th><th>Merkez</th><th>Şube</th><th>Durum</th></tr></thead>
        <tbody>{data.responsibilityCenters.map((center) => <tr key={center.id} data-testid={`row-responsibility-center-${center.id}`}>
          <td>{center.code}</td><td>{center.name}</td><td>{center.branchName || 'Şube belirtilmemiş'}</td><td><Status active={center.active}>{center.active ? 'Etkin' : 'Etkin değil'}</Status></td>
        </tr>)}</tbody>
      </table></div> : <Empty title="Sorumluluk merkezi yok">Sunucu bu şirket için merkez kaydı döndürmedi.</Empty>}
    </section>
  </>;
}

function IntegrationsTab({ data }: { data: ProjectAdminCompanyDetails }) {
  const mail = data.mail;
  const statusLabel: Record<typeof mail.status, string> = {
    connected: 'Bağlı', authorization_needed: 'Yetkilendirme gerekli', incomplete: 'Kurulum eksik',
    disabled: 'Devre dışı', not_configured: 'Yapılandırılmadı',
  };
  return <section className="pc-card" data-testid="card-company-mail">
    <div className="pc-card-head"><div><div className="pc-card-title">Posta bağlantısı</div><div className="pc-card-sub">Bağlantı metaverisi gösterilir; kimlik bilgileri hiçbir zaman görüntülenmez.</div></div>
      <Status active={mail.status === 'connected'}>{statusLabel[mail.status]}</Status></div>
    <div className="pc-company-detail-mail-grid">
      <div><span>Durum</span><strong>{mail.enabled ? 'Etkin' : 'Devre dışı'}</strong></div>
      <div><span>Sağlayıcı</span><strong>{mail.provider ? mail.provider.toLocaleUpperCase('tr-TR') : 'Belirtilmemiş'}</strong></div>
      <div><span>Bağlı adres</span><strong>{mail.connectedAddress || 'Kayıt yok'}</strong></div>
      <div><span>Gönderen adresi</span><strong>{mail.senderAddress || 'Kayıt yok'}</strong></div>
      <div><span>Sunucu</span><strong>{mail.host || 'Kayıt yok'}</strong></div>
      <div><span>Son güncelleme</span><strong>{dateTime(mail.updatedAt)}</strong></div>
      <div><span>Bildirim adresi</span><strong>{mail.notificationEmail || 'Tanımlı değil'}</strong></div>
      <div><span>Gelen kutusu kontrol aralığı</span><strong>{mail.pollIntervalMinutes} dakika</strong></div>
      <div><span>Son gelen kutusu kontrolü</span><strong>{dateTime(mail.lastMailPollAt)}</strong></div>
      <div><span>Otomatik iş emri oluşturma</span><strong>{mail.autopilotEnabled ? 'Etkin' : 'Devre dışı'}</strong></div>
      <div><span>İş emri bildirimi</span><strong>{mail.notifyOnAutomaticWorkOrder ? 'Etkin' : 'Devre dışı'}</strong></div>
    </div>
    <div className="pc-observability-note" role="note" data-testid="note-mail-credentials-hidden">
      <Shield size={15} /><span>{mail.credentialsHidden ? 'Posta kimlik bilgileri gizlidir ve bu ekranda sunulmaz.' : 'Kimlik bilgileri bu ekranda hiçbir koşulda gösterilmez.'}</span>
    </div>
  </section>;
}

function ActivityTab({ data }: { data: ProjectAdminCompanyDetails }) {
  const [filter, setFilter] = useState<'all' | 'errors'>('all');
  const entries = data.activity.filter((entry) => filter === 'all' || entry.statusCode >= 400);
  if (!data.activity.length) return <div className="pc-card"><Empty title="Denetim kaydı yok">Bu şirket için gösterilecek etkinlik kaydı bulunmuyor.</Empty></div>;
  return <section className="pc-card">
    <div className="pc-card-head"><div><div className="pc-card-title">Şirket etkinliği</div><div className="pc-card-sub">İşlem metaverileri; hassas işlem içerikleri burada gösterilmez.</div></div>
      <span className="pc-pill">{entries.length} kayıt</span></div>
    <div className="pc-toolbar" role="group" aria-label="Şirket etkinliği filtresi" data-testid="filter-company-activity">
      <button type="button" className={`pc-button ${filter === 'all' ? 'primary' : ''}`} onClick={() => setFilter('all')} aria-pressed={filter === 'all'} data-testid="button-company-activity-all">Tüm işlemler</button>
      <button type="button" className={`pc-button ${filter === 'errors' ? 'primary' : ''}`} onClick={() => setFilter('errors')} aria-pressed={filter === 'errors'} data-testid="button-company-activity-errors">Hatalı yanıtlar</button>
    </div>
    {!entries.length ? <Empty title="Hatalı yanıt kaydı yok">Seçili kayıt aralığında 400 ve üzeri yanıt kodu bulunan bir işlem görünmüyor.</Empty> :
    <div className="pc-table-wrap"><table className="pc-table" data-testid="table-company-activity">
      <thead><tr><th>Zaman</th><th>İşlemi yapan</th><th>Modül / işlem</th><th>İstek</th><th>Yanıt</th><th>Süre</th><th>Ayrıntı</th></tr></thead>
      <tbody>{entries.map((entry) => <tr key={entry.id} data-testid={`row-company-activity-${entry.id}`}>
        <td>{dateTime(entry.occurredAt)}</td><td><strong>{entry.actorName}</strong><div className="pc-inline-note">{roleLabels[entry.actorRole] ?? entry.actorRole}</div></td>
        <td>{entry.module}<div className="pc-inline-note">{entry.action}</div></td>
        <td><code>{entry.method} {entry.path}</code>{entry.recordId ? <div className="pc-inline-note">Kayıt: {entry.recordId}</div> : null}</td>
        <td>{entry.statusCode}</td><td>{entry.durationMs} ms</td><td className="pc-company-detail-activity-details">{entry.details || 'Ayrıntı yok'}</td>
      </tr>)}</tbody>
    </table></div>}
  </section>;
}

export default function CompanyDetailPage({ environment, companyId, onBack }: Props) {
  const [tab, setTab] = useState<Tab>('overview');
  const query = useGetProjectAdminCompanyDetails({ environment, companyId }, {
    query: {
      enabled: Boolean(companyId),
      queryKey: getGetProjectAdminCompanyDetailsQueryKey({ environment, companyId }),
      retry: false,
    },
  });
  const data = query.data;

  return <section className="pc-company-detail" data-testid="page-company-detail">
    <div className="pc-company-detail-topline">
      <button type="button" className="pc-button" onClick={onBack} data-testid="button-company-detail-back"><ArrowLeft size={14} /> Şirketlere dön</button>
      {data ? <span className={`pc-env ${environment === 'test' ? 'test' : ''}`} data-testid="status-company-environment"><i />{environment === 'live' ? 'Canlı ortam' : 'Test ortamı'}</span> : null}
    </div>
    {query.isLoading ? <><div className="pc-heading"><div><div className="pc-eyebrow">Şirket ayrıntısı</div><h1>Şirket yükleniyor</h1><p>Doğrulanmış şirket verisi bekleniyor.</p></div></div><div className="pc-card" data-testid="state-company-detail-loading"><div className="pc-skeleton" /><div className="pc-skeleton" /><div className="pc-skeleton" /></div></> :
      query.isError || !data ? <div className="pc-card">
        <div className="pc-error" role="alert" data-testid="state-company-detail-error"><CircleAlert size={23} /><p>Şirket ayrıntıları alınamadı. Erişimi ve ortam bağlantısını kontrol edip yeniden deneyin.</p>
          <button className="pc-button" onClick={() => void query.refetch()} disabled={query.isFetching} data-testid="button-company-detail-retry"><RefreshCw size={13} />{query.isFetching ? 'Yeniden deneniyor' : 'Yeniden dene'}</button>
        </div>
      </div> : <>
        <div className="pc-heading">
          <div><div className="pc-eyebrow">Şirket kaydı · {data.company.code}</div><h1 data-testid="text-company-detail-name">{data.company.name}</h1>
            <p>Oluşturulma {dateTime(data.company.createdAt)} · Son veri zamanı {dateTime(data.generatedAt)}</p></div>
        </div>
        <div className="pc-company-detail-tabs" role="tablist" aria-label="Şirket ayrıntı bölümleri" data-testid="tabs-company-detail">
          {tabs.map(({ key, label, icon: Icon }) => <button key={key} type="button" role="tab" aria-selected={tab === key}
            className={`pc-button ${tab === key ? 'primary' : ''}`} onClick={() => setTab(key)} data-testid={`tab-company-${key}`}>
            <Icon size={14} />{label}
          </button>)}
        </div>
        <div className="pc-company-detail-content" data-testid={`panel-company-${tab}`} role="tabpanel">
          {tab === 'overview' ? <Overview data={data} /> :
            tab === 'users' ? <UsersTab data={data} /> :
              tab === 'locations' ? <LocationsTab data={data} /> :
                tab === 'integrations' ? <IntegrationsTab data={data} /> : <ActivityTab data={data} />}
        </div>
        <footer className="pc-footer"><span><Activity size={13} /> Veri zamanı: {dateTime(data.generatedAt)}</span><span>{data.company.code} · {environment === 'live' ? 'Canlı' : 'Test'}</span></footer>
      </>}
  </section>;
}
