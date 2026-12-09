import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  CircleAlert,
  GripVertical,
  KeyRound,
  LayoutDashboard,
  LoaderCircle,
  LockKeyhole,
  Mail,
  Plus,
  RotateCcw,
  Save,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UsersRound,
} from 'lucide-react';
import {
  Building2,
  Boxes,
  CalendarDays,
  ClipboardList,
  Factory,
  FileBarChart,
  FileText,
  PackageCheck,
  Settings2,
  Truck,
  Workflow,
} from 'lucide-react';
import {
  getGetProjectAdminAccessQueryKey,
  getGetProjectAdminSettingsQueryKey,
  useAddProjectAdmin,
  useGetProjectAdminAccess,
  useGetProjectAdminSettings,
  useRemoveProjectAdmin,
  useUpdateProjectAdminSettings,
} from '@workspace/api-client-react';
import type { ProjectAdminSettings } from '@workspace/api-client-react';

const navigationItems = [
  { key: 'dashboard', label: 'Gösterge paneli', group: 'Üst kısayol', icon: LayoutDashboard },
  { key: 'stock', label: 'Stok, depo ve mal kabul', group: 'Stok / Satınalma', icon: Boxes },
  { key: 'recipes', label: 'Ürün reçeteleri', group: 'Stok Yönetimi', icon: PackageCheck },
  { key: 'mrpRecipes', label: 'MRP reçeteleri', group: 'Stok Yönetimi', icon: PackageCheck },
  { key: 'orders', label: 'Müşteri siparişleri', group: 'Satış Yönetimi', icon: ClipboardList },
  { key: 'shipments', label: 'Sevkiyat', group: 'Satış Yönetimi', icon: Truck },
  { key: 'invoices', label: 'Satış faturaları', group: 'Satış Yönetimi', icon: FileText },
  { key: 'planning', label: 'Üretim ve malzeme planlama', group: 'Üretim Yönetimi', icon: CalendarDays },
  { key: 'workOrders', label: 'İş emirleri', group: 'Üretim Yönetimi', icon: Factory },
  { key: 'operations', label: 'Operasyon / föy takibi', group: 'Üretim Yönetimi', icon: Workflow },
  { key: 'quality', label: 'Kalite kontrol', group: 'Üretim Yönetimi', icon: ShieldCheck },
  { key: 'definitions', label: 'İşyeri ve üretim tanımları', group: 'Üretim Yönetimi', icon: Settings2 },
  { key: 'accounts', label: 'Müşteri ve tedarikçiler', group: 'Finans Yönetimi', icon: UsersRound },
  { key: 'accounting', label: 'Muhasebe paneli', group: 'Finans Yönetimi', icon: BookOpen },
  { key: 'organization', label: 'Organizasyon', group: 'Sistem', icon: Building2 },
  { key: 'reports', label: 'Yönetim raporları', group: 'Karar Destek Sistemi', icon: FileBarChart },
  { key: 'settings', label: 'Ayarlar', group: 'Sistem', icon: Settings2 },
] as const;

const iconChoices = [
  ['LayoutDashboard', 'Dashboard', LayoutDashboard],
  ['ClipboardList', 'Liste', ClipboardList],
  ['CalendarDays', 'Takvim', CalendarDays],
  ['Factory', 'Fabrika', Factory],
  ['Workflow', 'Akış', Workflow],
  ['ShieldCheck', 'Kalkan', ShieldCheck],
  ['Truck', 'Sevkiyat', Truck],
  ['PackageCheck', 'Paket', PackageCheck],
  ['Settings2', 'Ayarlar', Settings2],
  ['UsersRound', 'Kullanıcılar', UsersRound],
  ['Boxes', 'Kutular', Boxes],
  ['FileText', 'Belge', FileText],
  ['Building2', 'Bina', Building2],
  ['FileBarChart', 'Rapor', FileBarChart],
  ['BookOpen', 'Muhasebe', BookOpen],
] as const;

type NavigationKey = ProjectAdminSettings['navigationOrder'][number];

const defaultSettings: ProjectAdminSettings = {
  navigationOrder: navigationItems.map((item) => item.key) as NavigationKey[],
  hiddenMenus: [],
  accountingNavigationOrder: [
    'accountingOverview',
    'accountingSalesInvoices',
    'accountingSalesDeliveryNotes',
    'accountingElectronicDocuments',
    'accountingPurchaseInvoices',
    'accountingPurchaseDeliveryNotes',
    'accountingGoodsReceipts',
    'accountingPartners',
    'accountingChartOfAccounts',
    'accountingCashBank',
    'accountingPostingRules',
    'accountingVouchers',
  ],
  hiddenAccountingMenus: [],
  hiddenQuickAccessKeys: [],
  iconOverrides: {},
  density: 'comfortable',
  contentWidth: 'standard',
};

const inputClass =
  'h-10 w-full rounded-lg border border-[#d5e0e8] bg-[#f8fafb] px-3 text-sm text-[#183147] outline-none transition focus:border-[#1682a5] focus:ring-2 focus:ring-[#1682a5]/15';

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function ProjectAdminPage() {
  const queryClient = useQueryClient();
  const accessQuery = useGetProjectAdminAccess({
    query: { queryKey: getGetProjectAdminAccessQueryKey(), retry: false },
  });
  const isProjectAdmin = Boolean(accessQuery.data?.isProjectAdmin);
  const isRootAdmin = Boolean(accessQuery.data?.isRootAdmin);
  const settingsQuery = useGetProjectAdminSettings({
    query: {
      queryKey: getGetProjectAdminSettingsQueryKey(),
      enabled: isProjectAdmin,
      retry: false,
    },
  });
  const addAdmin = useAddProjectAdmin();
  const removeAdmin = useRemoveProjectAdmin();
  const updateSettings = useUpdateProjectAdminSettings();
  const [settings, setSettings] = useState<ProjectAdminSettings>(defaultSettings);
  const [email, setEmail] = useState('');
  const [adminError, setAdminError] = useState('');
  const [settingsFeedback, setSettingsFeedback] = useState('');
  const [settingsError, setSettingsError] = useState('');
  const access = accessQuery.data;

  useEffect(() => {
    if (settingsQuery.data) {
      setSettings({
        ...settingsQuery.data,
        navigationOrder: [
          'dashboard',
          ...settingsQuery.data.navigationOrder.filter((key) => key !== 'dashboard'),
        ],
        hiddenMenus: [...settingsQuery.data.hiddenMenus],
        iconOverrides: { ...settingsQuery.data.iconOverrides },
      });
    }
  }, [settingsQuery.data]);

  const orderedItems = useMemo(
    () =>
      settings.navigationOrder
        .map((key) => navigationItems.find((item) => item.key === key))
        .filter((item): item is (typeof navigationItems)[number] => Boolean(item)),
    [settings.navigationOrder],
  );

  const invalidateAccess = () =>
    queryClient.invalidateQueries({ queryKey: getGetProjectAdminAccessQueryKey() });

  const submitAdmin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isRootAdmin) return;
    setAdminError('');
    try {
      await addAdmin.mutateAsync({ data: { email: email.trim() } });
      setEmail('');
      await invalidateAccess();
    } catch (error) {
      setAdminError(errorMessage(error, 'Yönetici erişimi verilemedi. E-posta adresini kontrol edin.'));
    }
  };

  const revokeAdmin = async (userId: string, name: string) => {
    if (!isRootAdmin || !window.confirm(`${name} için proje yöneticisi erişimi kaldırılsın mı?`)) return;
    setAdminError('');
    try {
      await removeAdmin.mutateAsync({ params: { userId } });
      await invalidateAccess();
    } catch (error) {
      setAdminError(errorMessage(error, 'Yönetici erişimi kaldırılamadı. Lütfen yeniden deneyin.'));
    }
  };

  const moveItem = (key: NavigationKey, direction: -1 | 1) => {
    if (key === 'dashboard') return;
    setSettings((current) => {
      const order = [
        'dashboard' as NavigationKey,
        ...current.navigationOrder.filter((item) => item !== 'dashboard'),
      ];
      const index = order.indexOf(key);
      const nextIndex = index + direction;
      if (index <= 1 && direction < 0 || index < 0 || nextIndex >= order.length) return current;
      [order[index], order[nextIndex]] = [order[nextIndex], order[index]];
      return { ...current, navigationOrder: order };
    });
    setSettingsFeedback('');
  };

  const toggleHidden = (key: NavigationKey) => {
    setSettings((current) => ({
      ...current,
      hiddenMenus: current.hiddenMenus.includes(key)
        ? current.hiddenMenus.filter((item) => item !== key)
        : [...current.hiddenMenus, key],
    }));
    setSettingsFeedback('');
  };

  const setIconOverride = (key: NavigationKey, value: string) => {
    setSettings((current) => {
      const overrides = { ...current.iconOverrides };
      if (value === 'default') delete overrides[key];
      else overrides[key] = value as ProjectAdminSettings['iconOverrides'][string];
      return { ...current, iconOverrides: overrides };
    });
    setSettingsFeedback('');
  };

  const saveSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSettingsError('');
    setSettingsFeedback('');
    try {
      const saved = await updateSettings.mutateAsync({ data: settings });
      setSettings(saved);
      await queryClient.invalidateQueries({ queryKey: getGetProjectAdminSettingsQueryKey() });
      setSettingsFeedback('Arayüz tercihleri kaydedildi.');
    } catch (error) {
      setSettingsError(errorMessage(error, 'Ayarlar kaydedilemedi. Değişiklikleriniz korunuyor.'));
    }
  };

  const resetSettings = () => {
    if (settingsQuery.data) {
      setSettings({
        ...settingsQuery.data,
        navigationOrder: [...settingsQuery.data.navigationOrder],
        hiddenMenus: [...settingsQuery.data.hiddenMenus],
        iconOverrides: { ...settingsQuery.data.iconOverrides },
      });
    }
    setSettingsFeedback('');
    setSettingsError('');
  };

  if (accessQuery.isLoading) {
    return (
      <div className="mx-auto max-w-6xl space-y-5 animate-pulse" data-testid="status-project-admin-loading">
        <div className="h-7 w-48 rounded bg-slate-200" />
        <div className="h-28 rounded-xl bg-slate-100" />
        <div className="h-72 rounded-xl bg-slate-100" />
      </div>
    );
  }

  if (accessQuery.isError) {
    return (
      <section className="mx-auto max-w-3xl rounded-xl border border-amber-200 bg-amber-50 p-6" data-testid="status-project-admin-access-error">
        <div className="flex gap-3">
          <CircleAlert className="mt-0.5 size-5 text-amber-700" />
          <div>
            <h1 className="font-semibold text-amber-950">Erişim bilgileri yüklenemedi</h1>
            <p className="mt-1 text-sm text-amber-900">{errorMessage(accessQuery.error, 'Bağlantıyı kontrol edip yeniden deneyin.')}</p>
            <button type="button" onClick={() => void accessQuery.refetch()} className="mt-4 rounded-md border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-100" data-testid="button-retry-project-admin-access">Yeniden dene</button>
          </div>
        </div>
      </section>
    );
  }

  if (!access) {
    return (
      <div className="mx-auto max-w-6xl space-y-5 animate-pulse" data-testid="status-project-admin-loading">
        <div className="h-7 w-48 rounded bg-slate-200" />
        <div className="h-28 rounded-xl bg-slate-100" />
        <div className="h-72 rounded-xl bg-slate-100" />
      </div>
    );
  }

  if (!isProjectAdmin) {
    return (
      <section className="mx-auto max-w-3xl overflow-hidden rounded-xl border border-[#d7e1e8] bg-[#fbfcfc] shadow-sm" data-testid="status-project-admin-forbidden">
        <div className="border-b border-[#e2e9ed] bg-[#eff5f7] px-6 py-5">
          <div className="flex size-10 items-center justify-center rounded-lg border border-[#d5e2e7] bg-white text-[#446778]"><LockKeyhole className="size-5" /></div>
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-[#183147]">Proje yönetimi</h1>
          <p className="mt-1 text-sm text-[#637786]">Bu alan yalnızca proje yöneticilerine açıktır.</p>
        </div>
        <div className="flex items-start gap-3 p-6 text-sm leading-6 text-[#536979]">
          <Shield className="mt-0.5 size-4 shrink-0 text-[#1682a5]" />
          <p>Şirket ayarlarından ayrı olan bu kontrol alanına erişim için proje yöneticisi yetkisi gerekir. Erişiminiz olduğunu düşünüyorsanız sistem yöneticinizle görüşün.</p>
        </div>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 pb-10">
      <header className="relative overflow-hidden rounded-xl border border-[#d8e2e8] bg-[#f7fafb]">
        <div className="absolute inset-y-0 right-0 hidden w-[34%] border-l border-[#e4ecef] bg-[linear-gradient(135deg,transparent_0%,#edf4f5_100%)] md:block" />
        <div className="relative flex flex-col gap-5 px-5 py-6 md:flex-row md:items-end md:justify-between md:px-8 md:py-7">
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded-md border border-[#d0e1e6] bg-white px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-[.15em] text-[#54727e]">
              <ShieldCheck className="size-3.5 text-[#1682a5]" /> Ürün kontrol alanı
            </div>
            <h1 className="text-2xl font-semibold tracking-[-.035em] text-[#183147] md:text-[30px]">Proje yönetimi</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#657987]">Yöneticilerin erişimini ve uygulamanın ortak arayüz tercihlerini buradan yönetin.</p>
          </div>
          <div className="flex items-center gap-2 self-start rounded-lg border border-[#dce6e9] bg-white px-3 py-2 text-xs font-medium text-[#52707d] md:self-auto">
            <span className="size-2 rounded-full bg-[#168c73]" /> Erişim doğrulandı
          </div>
        </div>
      </header>

      <section className="overflow-hidden rounded-xl border border-[#d9e2e8] bg-white shadow-[0_2px_8px_rgba(22,45,64,.035)]" aria-labelledby="admin-access-heading">
        <div className="flex flex-col gap-3 border-b border-[#e7edf0] px-5 py-4 sm:flex-row sm:items-center sm:justify-between md:px-6">
          <div className="flex items-start gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#eaf3f5] text-[#1b7189]"><UsersRound className="size-[18px]" /></div>
            <div>
              <h2 id="admin-access-heading" className="text-base font-semibold text-[#20384b]">Proje yöneticileri</h2>
              <p className="mt-1 text-xs text-[#70818c]">Bu yetki şirket üyeliğinden bağımsız olarak ürün genelinde geçerlidir.</p>
            </div>
          </div>
          <span className="w-fit rounded-md border border-[#e1e8eb] bg-[#f7f9fa] px-2.5 py-1 text-xs font-medium text-[#5c707d]" data-testid="text-project-admin-count">
            {access.admins.length} yönetici
          </span>
        </div>

        {isRootAdmin ? (
          <form onSubmit={submitAdmin} className="grid gap-3 border-b border-[#e7edf0] bg-[#fbfcfc] p-4 sm:grid-cols-[1fr_auto] md:px-6">
            <label className="min-w-0">
              <span className="mb-1.5 block text-xs font-semibold text-[#415968]">Doğrulanmış hesap e-postası</span>
              <span className="relative block">
                <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#91a2ac]" />
                <input type="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="ad.soyad@firma.com" className={`${inputClass} pl-9`} data-testid="input-project-admin-email" />
              </span>
              <span className="mt-1.5 block text-[11px] text-[#80909a]">E-posta mevcut ve doğrulanmış bir hesaba ait olmalıdır.</span>
            </label>
            <button type="submit" disabled={addAdmin.isPending || !email.trim()} className="inline-flex h-10 items-center justify-center gap-2 self-end rounded-lg bg-[#176c83] px-4 text-sm font-semibold text-white transition hover:bg-[#125a70] disabled:cursor-not-allowed disabled:opacity-55" data-testid="button-add-project-admin">
              {addAdmin.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />}
              Yönetici ekle
            </button>
          </form>
        ) : (
          <div className="flex items-center gap-2 border-b border-[#e7edf0] bg-[#fbfcfc] px-5 py-3 text-xs text-[#748590] md:px-6" data-testid="text-admin-access-readonly">
            <KeyRound className="size-3.5" /> Yönetici erişimi yalnızca kök yönetici tarafından değiştirilebilir.
          </div>
        )}

        {adminError ? <p role="alert" className="mx-5 mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 md:mx-6" data-testid="text-project-admin-access-error">{adminError}</p> : null}

        <div className="divide-y divide-[#edf1f3]">
          {access.rootEmail ? (
            <div className="flex items-center gap-3 px-5 py-3.5 md:px-6" data-testid="row-root-admin">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#e9eff0] text-xs font-bold text-[#3e626d]">
                {access.rootEmail.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#294253]">Kök yönetici</p>
                <p className="truncate text-xs text-[#758791]" data-testid="text-root-admin-email">{access.rootEmail}</p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d5e6e2] bg-[#f1f8f6] px-2.5 py-1 text-[10px] font-semibold text-[#337567]"><ShieldCheck className="size-3" /> Değiştirilemez</span>
            </div>
          ) : null}
          {access.admins.length === 0 ? (
            <div className="px-5 py-8 text-center md:px-6" data-testid="status-project-admin-empty">
              <div className="mx-auto grid size-10 place-items-center rounded-full bg-[#f0f4f5] text-[#81939c]"><UsersRound className="size-5" /></div>
              <p className="mt-3 text-sm font-semibold text-[#405866]">Ek proje yöneticisi yok</p>
              <p className="mt-1 text-xs text-[#84939b]">Yeni bir yönetici eklendiğinde burada görünür.</p>
            </div>
          ) : access.admins.map((admin) => (
            <div key={admin.userId} className="flex items-center gap-3 px-5 py-3.5 md:px-6" data-testid={`row-project-admin-${admin.userId}`}>
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#edf3f5] text-xs font-bold text-[#476879]" data-testid={`text-project-admin-avatar-${admin.userId}`}>
                {(admin.name || admin.email).slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[#294253]" data-testid={`text-project-admin-name-${admin.userId}`}>{admin.name || 'İsimsiz kullanıcı'}</p>
                <p className="truncate text-xs text-[#758791]" data-testid={`text-project-admin-email-${admin.userId}`}>{admin.email}</p>
              </div>
              <span className="hidden rounded-full border border-[#e1e8eb] px-2.5 py-1 text-[10px] font-medium text-[#74858f] sm:inline-flex">Proje yöneticisi</span>
              {isRootAdmin ? (
                <button type="button" onClick={() => void revokeAdmin(admin.userId, admin.name || admin.email)} disabled={removeAdmin.isPending} aria-label={`${admin.name || admin.email} erişimini kaldır`} className="grid size-9 shrink-0 place-items-center rounded-md text-[#9a6b69] transition hover:bg-[#fbefee] hover:text-[#a23e39] disabled:opacity-50" data-testid={`button-remove-project-admin-${admin.userId}`}><Trash2 className="size-4" /></button>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      <form onSubmit={saveSettings} className="space-y-4" data-testid="form-project-admin-settings">
        <section className="overflow-hidden rounded-xl border border-[#d9e2e8] bg-white shadow-[0_2px_8px_rgba(22,45,64,.035)]" aria-labelledby="interface-settings-heading">
          <div className="flex flex-col gap-3 border-b border-[#e7edf0] px-5 py-4 sm:flex-row sm:items-center sm:justify-between md:px-6">
            <div className="flex items-start gap-3">
              <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#eaf3f5] text-[#1b7189]"><SlidersHorizontal className="size-[18px]" /></div>
              <div>
                <h2 id="interface-settings-heading" className="text-base font-semibold text-[#20384b]">Arayüz ayarları</h2>
                <p className="mt-1 text-xs text-[#70818c]">Uygulamanın ortak gezinme ve çalışma alanı görünümünü düzenleyin.</p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#81919a]"><LockKeyhole className="size-3.5" /> Tüm proje yöneticileri düzenleyebilir</span>
          </div>

          {settingsQuery.isLoading ? (
            <div className="space-y-3 p-5 md:p-6" data-testid="status-project-admin-settings-loading">
              <div className="skeleton h-12 rounded-lg" /><div className="skeleton h-12 rounded-lg" /><div className="skeleton h-12 rounded-lg" />
            </div>
          ) : settingsQuery.isError ? (
            <div className="m-5 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 md:m-6" role="alert" data-testid="status-project-admin-settings-error">
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-700" />
              <div className="flex-1">
                <p className="text-sm font-semibold text-amber-950">Arayüz tercihleri alınamadı</p>
                <p className="mt-1 text-xs leading-5 text-amber-900">{errorMessage(settingsQuery.error, 'Ayarları yeniden yükleyin.')}</p>
              </div>
              <button type="button" onClick={() => void settingsQuery.refetch()} className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100" data-testid="button-retry-project-admin-settings">Yeniden dene</button>
            </div>
          ) : (
            <>
              <div className="grid gap-6 p-5 md:grid-cols-[minmax(0,1fr)_300px] md:p-6">
                <div className="min-w-0">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[#344e5d]">Gezinme menüsü</h3>
                      <p className="mt-1 text-xs text-[#80909a]">Erişimleri ve menü sırasını düzenleyin. Gösterge paneli sabit olarak en üstte görünür.</p>
                    </div>
                    <span className="hidden text-[10px] font-semibold uppercase tracking-[.12em] text-[#98a5ad] sm:block">Sürükleme sırası</span>
                  </div>
                  <div className="overflow-hidden rounded-lg border border-[#e2e9ec]">
                    {orderedItems.map((item, index) => {
                      const Icon = item.icon;
                      const hidden = settings.hiddenMenus.includes(item.key);
                      return (
                        <div key={item.key} className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-[#edf1f3] px-3 py-2.5 last:border-0 sm:grid-cols-[auto_minmax(0,1fr)_minmax(130px,170px)_auto] ${hidden ? 'bg-[#fafbfb]' : 'bg-white'}`} data-testid={`row-navigation-${item.key}`}>
                          <div className="flex items-center gap-2">
                            <GripVertical className="hidden size-3.5 text-[#b4c0c6] sm:block" />
                            <span className="w-5 text-center font-mono text-[10px] text-[#9aa8af]">{String(index + 1).padStart(2, '0')}</span>
                            <span className={`grid size-8 place-items-center rounded-md ${hidden ? 'bg-[#f0f2f3] text-[#a2adb2]' : 'bg-[#eef5f6] text-[#477282]'}`}><Icon className="size-4" /></span>
                          </div>
                          <div className="min-w-0">
                            <p className={`truncate text-xs font-semibold ${hidden ? 'text-[#89969d]' : 'text-[#3b5362]'}`}>{item.label}</p>
                            <p className="mt-0.5 text-[10px] text-[#99a5ab]">{item.group}{hidden ? ' · gizli' : ''}</p>
                          </div>
                          <label className="col-span-2 flex items-center justify-between gap-2 sm:col-span-1">
                            <span className="sr-only">{item.label} simgesi</span>
                            <span className="text-[10px] text-[#8a999f] sm:hidden">Simge</span>
                            <span className="relative min-w-0 flex-1 sm:flex-none">
                              <select value={settings.iconOverrides[item.key] || 'default'} onChange={(event) => setIconOverride(item.key, event.target.value)} aria-label={`${item.label} simgesi`} className="h-8 w-full appearance-none rounded-md border border-[#e2e8eb] bg-[#fcfdfd] pl-2.5 pr-7 text-[11px] text-[#576d79] outline-none focus:border-[#1682a5]" data-testid={`select-icon-${item.key}`}>
                                <option value="default">Varsayılan simge</option>
                                {iconChoices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                              </select>
                              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 size-3 -translate-y-1/2 text-[#91a0a7]" />
                            </span>
                          </label>
                          <div className="flex items-center justify-end gap-1">
                            <button type="button" onClick={() => moveItem(item.key, -1)} disabled={item.key === 'dashboard' || index <= 1} aria-label={`${item.label} yukarı taşı`} className="grid size-7 place-items-center rounded border border-[#e3e9eb] text-[#70828c] hover:bg-[#f1f6f7] disabled:cursor-not-allowed disabled:opacity-35" data-testid={`button-move-up-${item.key}`}><ArrowUp className="size-3.5" /></button>
                            <button type="button" onClick={() => moveItem(item.key, 1)} disabled={item.key === 'dashboard' || index === orderedItems.length - 1} aria-label={`${item.label} aşağı taşı`} className="grid size-7 place-items-center rounded border border-[#e3e9eb] text-[#70828c] hover:bg-[#f1f6f7] disabled:cursor-not-allowed disabled:opacity-35" data-testid={`button-move-down-${item.key}`}><ArrowDown className="size-3.5" /></button>
                            <button type="button" role="switch" aria-checked={!hidden} aria-label={`${item.label} menü görünürlüğü`} onClick={() => toggleHidden(item.key)} className={`ml-1 h-5 w-9 rounded-full border border-transparent p-0.5 transition-colors ${hidden ? 'bg-[#c7d0d4]' : 'bg-[#398776]'}`} data-testid={`switch-menu-${item.key}`}>
                              <span className={`block size-3.5 rounded-full bg-white shadow-sm transition-transform ${hidden ? 'translate-x-0' : 'translate-x-4'}`} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-2 text-[10px] leading-4 text-[#96a2a8]">Gizli menüler gezinme çubuğunda gösterilmez. Değişiklikler kaydettiğinizde tüm kullanıcılar için uygulanır.</p>
                </div>

                <aside className="space-y-4">
                  <div className="rounded-lg border border-[#e2e9ec] bg-[#fbfcfc] p-4">
                    <p className="text-xs font-semibold text-[#405967]">Ekran yoğunluğu</p>
                    <p className="mt-1 text-[11px] leading-4 text-[#84939b]">Tablo ve liste satırlarının aralığı.</p>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {([
                        ['comfortable', 'Rahat', 'Daha ferah satırlar'],
                        ['compact', 'Sıkı', 'Daha çok içerik'],
                      ] as const).map(([value, title, description]) => (
                        <button key={value} type="button" onClick={() => { setSettings((current) => ({ ...current, density: value })); setSettingsFeedback(''); }} aria-pressed={settings.density === value} className={`rounded-lg border p-3 text-left transition ${settings.density === value ? 'border-[#388b88] bg-[#f0f8f6] ring-1 ring-[#388b88]/20' : 'border-[#e2e9ec] bg-white hover:bg-[#f7f9fa]'}`} data-testid={`button-density-${value}`}>
                          <span className="flex items-center justify-between text-xs font-semibold text-[#3d5664]">{title}{settings.density === value ? <Check className="size-3.5 text-[#388b78]" /> : null}</span>
                          <span className="mt-1 block text-[10px] text-[#87959c]">{description}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#e2e9ec] bg-[#fbfcfc] p-4">
                    <p className="text-xs font-semibold text-[#405967]">İçerik genişliği</p>
                    <p className="mt-1 text-[11px] leading-4 text-[#84939b]">Sayfa içeriği için ortak çalışma alanı.</p>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {([
                        ['standard', 'Standart', 'Dengeli görünüm'],
                        ['wide', 'Geniş', 'Ekstra çalışma alanı'],
                      ] as const).map(([value, title, description]) => (
                        <button key={value} type="button" onClick={() => { setSettings((current) => ({ ...current, contentWidth: value })); setSettingsFeedback(''); }} aria-pressed={settings.contentWidth === value} className={`rounded-lg border p-3 text-left transition ${settings.contentWidth === value ? 'border-[#388b88] bg-[#f0f8f6] ring-1 ring-[#388b88]/20' : 'border-[#e2e9ec] bg-white hover:bg-[#f7f9fa]'}`} data-testid={`button-width-${value}`}>
                          <span className="flex items-center justify-between text-xs font-semibold text-[#3d5664]">{title}{settings.contentWidth === value ? <Check className="size-3.5 text-[#388b78]" /> : null}</span>
                          <span className="mt-1 block text-[10px] text-[#87959c]">{description}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#dce7e9] bg-[#f2f7f7] p-4">
                    <div className="flex items-center gap-2 text-[#4c7078]"><Shield className="size-4" /><span className="text-xs font-semibold">Ortak arayüz tercihleri</span></div>
                    <p className="mt-2 text-[11px] leading-5 text-[#71858b]">Bu değişiklikler tek bir şirkete değil, üretim uygulamasının tamamına uygulanır.</p>
                  </div>
                </aside>
              </div>

              <div className="flex flex-col gap-3 border-t border-[#e7edf0] bg-[#fbfcfc] px-5 py-4 sm:flex-row sm:items-center sm:justify-between md:px-6">
                <div className="min-h-5 text-xs" aria-live="polite">
                  {settingsError ? <span className="text-rose-700" role="alert" data-testid="text-settings-save-error">{settingsError}</span> : null}
                  {settingsFeedback ? <span className="inline-flex items-center gap-1.5 font-medium text-[#347c68]" data-testid="status-settings-saved"><Check className="size-3.5" />{settingsFeedback}</span> : null}
                  {!settingsError && !settingsFeedback ? <span className="text-[#8a999f]">Kaydedilmemiş değişiklikler yalnızca bu ekranda tutulur.</span> : null}
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={resetSettings} disabled={updateSettings.isPending} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#dce5e9] bg-white px-3 text-xs font-semibold text-[#5b707c] hover:bg-[#f5f8f9] disabled:opacity-50" data-testid="button-reset-project-admin-settings"><RotateCcw className="size-3.5" />Geri al</button>
                  <button type="submit" disabled={updateSettings.isPending || settingsQuery.isLoading} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-[#176c83] px-4 text-xs font-semibold text-white hover:bg-[#125a70] disabled:cursor-not-allowed disabled:opacity-55" data-testid="button-save-project-admin-settings">{updateSettings.isPending ? <LoaderCircle className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}{updateSettings.isPending ? 'Kaydediliyor…' : 'Ayarları kaydet'}</button>
                </div>
              </div>
            </>
          )}
        </section>
      </form>
      <div className="flex items-center gap-2 px-1 text-[10px] text-[#91a0a7]"><LockKeyhole className="size-3" /> Bu kontrol alanı şirket ayarlarından ayrıdır.</div>
    </div>
  );
}
