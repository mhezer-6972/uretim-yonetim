import { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { useUser } from '@clerk/react';
import { AlertTriangle, ArrowUpRight, BookOpen, Building2, CalendarClock, CheckCircle2, ClipboardList, Factory, FileBarChart, FileCheck2, FileText, Landmark, PackageCheck, PackageOpen, Plus, Settings2, ShieldCheck, TrendingUp, Truck, Workflow } from 'lucide-react';
import { useSignedInOrganizationContext } from '@/lib/use-signed-in-organization-context';
import { canEmployeeAccessMenu, type EmployeeMenuKey } from '@/lib/employee-menu-permissions';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { getGetProjectAdminSettingsQueryKey, useGetProjectAdminSettings } from '@workspace/api-client-react';
import { QuickAccessEdgeMenu } from '@/components/quick-access-edge-menu';

type QuickAction = {
  key: string;
  title: string;
  description: string;
  href: string;
  menu: EmployeeMenuKey;
  action: 'view' | 'edit';
  icon: typeof Factory;
  tone: string;
  external?: boolean;
  adminKey?: string;
};

const quickActionCatalog: QuickAction[] = [
  { key: 'new-work-order', title: 'Yeni iş emri oluştur', description: 'Üretim planına yeni iş ekle', href: '/work-orders?quick=new-work-order', menu: 'workOrders', action: 'edit', icon: Factory, tone: 'bg-sky-50 text-sky-700' },
  { key: 'work-orders', title: 'İş emirleri', description: 'Açık üretim işlerini görüntüle', href: '/work-orders', menu: 'workOrders', action: 'view', icon: ClipboardList, tone: 'bg-slate-100 text-slate-700' },
  { key: 'quality', title: 'Kalite kontrol girişi', description: 'Kontrol kaydı oluştur', href: '/quality?quick=inspection', menu: 'quality', action: 'edit', icon: CheckCircle2, tone: 'bg-violet-50 text-violet-700' },
  { key: 'stock', title: 'Stok durumu sorgula', description: 'Stok ve depo bakiyeleri', href: '/stock', menu: 'stock', action: 'view', icon: PackageOpen, tone: 'bg-amber-50 text-amber-700' },
  { key: 'operations', title: 'Operasyon izleme', description: 'Üretim adımlarını takip et', href: '/operations', menu: 'operations', action: 'view', icon: Workflow, tone: 'bg-cyan-50 text-cyan-700' },
  { key: 'planning', title: 'Üretim planı', description: 'Planlanan işleri görüntüle', href: '/planning', menu: 'planning', action: 'view', icon: CalendarClock, tone: 'bg-emerald-50 text-emerald-700' },
  { key: 'orders', title: 'Müşteri siparişleri', description: 'Siparişleri incele', href: '/orders', menu: 'orders', action: 'view', icon: ClipboardList, tone: 'bg-indigo-50 text-indigo-700' },
  { key: 'shipments', title: 'Sevkiyat takibi', description: 'Hazırlanan sevkleri aç', href: '/shipments', menu: 'shipments', action: 'view', icon: Truck, tone: 'bg-orange-50 text-orange-700' },
  { key: 'reports', title: 'Raporlar', description: 'Üretim ve stok raporları', href: '/reports', menu: 'reports', action: 'view', icon: TrendingUp, tone: 'bg-teal-50 text-teal-700' },
  { key: 'quality-home', adminKey: 'quality-home', title: 'Kalite kontrol paneli', description: 'Kalite yönetim merkezini aç', href: '/quality-control-center/', menu: 'quality', action: 'view', icon: ShieldCheck, tone: 'bg-violet-50 text-violet-700', external: true },
  { key: 'quality-plans', adminKey: 'quality-plans', title: 'Kontrol planları', description: 'Kalite kontrol planlarını görüntüle', href: '/quality-control-center/plans/', menu: 'quality', action: 'view', icon: ClipboardList, tone: 'bg-violet-50 text-violet-700', external: true },
  { key: 'quality-inspections', adminKey: 'quality-inspections', title: 'Muayene kayıtları', description: 'Kalite muayenelerini görüntüle', href: '/quality-control-center/inspections/', menu: 'quality', action: 'view', icon: FileCheck2, tone: 'bg-violet-50 text-violet-700', external: true },
  { key: 'quality-issues', adminKey: 'quality-issues', title: 'Uygunsuzluklar ve bekletmeler', description: 'Kalite sorunlarını ve karantinayı aç', href: '/quality-control-center/issues/', menu: 'quality', action: 'view', icon: AlertTriangle, tone: 'bg-violet-50 text-violet-700', external: true },
  { key: 'quality-reports', adminKey: 'quality-reports', title: 'Kalite raporları', description: 'Kalite analizlerini görüntüle', href: '/quality-control-center/reports/', menu: 'quality', action: 'view', icon: FileBarChart, tone: 'bg-violet-50 text-violet-700', external: true },
  { key: 'accounting-home', adminKey: 'accounting-home', title: 'FVYS / Muhasebe', description: 'Muhasebe çalışma alanını aç', href: '/accounting/', menu: 'accounting', action: 'view', icon: BookOpen, tone: 'bg-emerald-50 text-emerald-700', external: true },
  { key: 'accounting-sales-invoices', adminKey: 'accounting-sales-invoices', title: 'Satış faturaları', description: 'Muhasebe satış faturalarını aç', href: '/accounting/sales-invoices/', menu: 'accounting', action: 'view', icon: FileText, tone: 'bg-emerald-50 text-emerald-700', external: true },
  { key: 'accounting-sales-delivery-notes', adminKey: 'accounting-sales-delivery-notes', title: 'Satış irsaliyeleri', description: 'Muhasebe satış irsaliyelerini aç', href: '/accounting/sales-delivery-notes/', menu: 'accounting', action: 'view', icon: Truck, tone: 'bg-emerald-50 text-emerald-700', external: true },
  { key: 'accounting-electronic-documents', adminKey: 'accounting-electronic-documents', title: 'E-belge taslakları', description: 'E-belge kayıtlarını görüntüle', href: '/accounting/electronic-documents/', menu: 'accounting', action: 'view', icon: FileCheck2, tone: 'bg-emerald-50 text-emerald-700', external: true },
  { key: 'accounting-purchase-invoices', adminKey: 'accounting-purchase-invoices', title: 'Alış faturaları', description: 'Muhasebe alış faturalarını aç', href: '/accounting/purchase-invoices/', menu: 'accounting', action: 'view', icon: FileText, tone: 'bg-emerald-50 text-emerald-700', external: true },
  { key: 'accounting-purchase-delivery-notes', adminKey: 'accounting-purchase-delivery-notes', title: 'Alış irsaliyeleri', description: 'Muhasebe alış irsaliyelerini aç', href: '/accounting/purchase-delivery-notes/', menu: 'accounting', action: 'view', icon: Truck, tone: 'bg-emerald-50 text-emerald-700', external: true },
  { key: 'accounting-goods-receipts', adminKey: 'accounting-goods-receipts', title: 'Mal kabul', description: 'Gelen mal kabul kayıtlarını aç', href: '/receiving/', menu: 'accounting', action: 'view', icon: PackageCheck, tone: 'bg-emerald-50 text-emerald-700', external: true },
  { key: 'accounting-partners', adminKey: 'accounting-partners', title: 'Müşteri / tedarikçi', description: 'Muhasebe cari hesaplarını aç', href: '/accounting/partners/', menu: 'accounting', action: 'view', icon: Building2, tone: 'bg-emerald-50 text-emerald-700', external: true },
  { key: 'accounting-chart-of-accounts', adminKey: 'accounting-chart-of-accounts', title: 'Hesap planı', description: 'Muhasebe hesap planını aç', href: '/accounting/chart-of-accounts/', menu: 'accounting', action: 'view', icon: BookOpen, tone: 'bg-emerald-50 text-emerald-700', external: true },
  { key: 'accounting-cash-bank', adminKey: 'accounting-cash-bank', title: 'Kasa / banka ve tanımlar', description: 'Muhasebe hesap tanımlarını aç', href: '/accounting/organization/', menu: 'accounting', action: 'view', icon: Landmark, tone: 'bg-emerald-50 text-emerald-700', external: true },
  { key: 'accounting-posting-rules', adminKey: 'accounting-posting-rules', title: 'Muhasebe kuralları', description: 'Fiş eşleştirme kurallarını aç', href: '/accounting/posting-rules/', menu: 'accounting', action: 'view', icon: Settings2, tone: 'bg-emerald-50 text-emerald-700', external: true },
  { key: 'accounting-vouchers', adminKey: 'accounting-vouchers', title: 'Muhasebe fişleri', description: 'Muhasebe fişlerini görüntüle', href: '/accounting/vouchers/', menu: 'accounting', action: 'view', icon: ClipboardList, tone: 'bg-emerald-50 text-emerald-700', external: true },
];

const defaultQuickActionKeys = ['new-work-order', 'quality', 'stock', 'operations', 'reports', 'planning', 'work-orders', 'orders', 'shipments'];
const quickAccessStorageKey = (userId: string) => `dashboard-quick-access:v1:${userId}`;

export function QuickAccessPanel() {
  const { isLoaded, user } = useUser();
  const organization = useSignedInOrganizationContext();
  const projectSettings = useGetProjectAdminSettings({ query: { queryKey: getGetProjectAdminSettingsQueryKey(), enabled: isLoaded && Boolean(user), retry: false, staleTime: 60_000 } });
  const [settings, setSettings] = useState<{ ownerId: string | null; keys: string[] }>({ ownerId: null, keys: [] });
  const [editing, setEditing] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const userId = user?.id ?? null;
  const actions = useMemo(() => {
    const context = organization.data;
    if (!context) return [];
    const hiddenQuickAccessKeys = new Set<string>(projectSettings.data?.hiddenQuickAccessKeys ?? []);
    return quickActionCatalog.filter((item) =>
      (!item.adminKey || !hiddenQuickAccessKeys.has(item.adminKey)) &&
      (context.isOwner || canEmployeeAccessMenu(
        context.employee?.role ?? 'viewer',
        context.employee?.menuPermissions,
        item.menu,
        item.action,
      )),
    );
  }, [organization.data, projectSettings.data]);
  const allowedKeys = actions.map((action) => action.key);
  const defaultKeys = defaultQuickActionKeys.filter((key) => allowedKeys.includes(key)).slice(0, 5);
  const defaultKeysSignature = defaultKeys.join('|');
  const ready = isLoaded && !organization.isPending && Boolean(userId) && settings.ownerId === userId;
  const activeKeys = ready ? settings.keys.filter((key) => allowedKeys.includes(key)) : [];
  const selectedActions = activeKeys
    .map((key) => actions.find((action) => action.key === key))
    .filter((action): action is QuickAction => Boolean(action));

  useEffect(() => {
    if (!isLoaded || organization.isPending) return;
    if (!userId) {
      setSettings({ ownerId: null, keys: [] });
      setStorageWarning(false);
      return;
    }

    let keys = defaultKeys;
    let failedToRead = false;
    try {
      const raw = window.localStorage.getItem(quickAccessStorageKey(userId));
      if (raw !== null) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
          keys = parsed.filter((key) => quickActionCatalog.some((action) => action.key === key));
        } else {
          failedToRead = true;
        }
      }
    } catch {
      failedToRead = true;
    }
    setSettings({ ownerId: userId, keys });
    setStorageWarning(failedToRead);
  }, [defaultKeysSignature, isLoaded, organization.isPending, userId]);

  const saveKeys = (keys: string[]) => {
    if (!userId) return;
    setSettings({ ownerId: userId, keys });
    try {
      window.localStorage.setItem(quickAccessStorageKey(userId), JSON.stringify(keys));
      setStorageWarning(false);
    } catch {
      setStorageWarning(true);
    }
  };

  const toggleAction = (key: string) => {
    const nextKeys = settings.keys.includes(key)
      ? settings.keys.filter((current) => current !== key)
      : [...settings.keys, key];
    saveKeys(nextKeys);
  };

  return <>
    <QuickAccessEdgeMenu
      ready={ready}
      actionCount={selectedActions.length}
      onCustomize={() => setEditing(true)}
      testId="panel-quick-access"
    >
          {!ready ? <div className="space-y-2" aria-label="Hızlı erişimler yükleniyor"><Skeleton className="h-[54px] w-full" /><Skeleton className="h-[54px] w-full" /><Skeleton className="h-[54px] w-full" /></div>
            : selectedActions.length ? selectedActions.map((action) => {
              const Icon = action.icon;
              const content = <>
                <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg', action.tone)}><Icon className="size-4" /></span>
                <span className="min-w-0 flex-1"><span className="block text-[11px] font-semibold leading-4 text-foreground">{action.title}</span><span className="mt-0.5 block text-[9px] leading-3 text-muted-foreground">{action.description}</span></span>
                <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
              </>;
              const className = 'group flex min-h-[54px] items-center gap-2.5 rounded-xl border border-border/80 bg-background px-2.5 py-2 transition hover:-translate-y-0.5 hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
              return action.external
                ? <a key={action.key} href={action.href} className={className} aria-label={`${action.title}: ${action.description}`} data-testid={`quick-access-${action.key}`}>{content}</a>
                : <Link key={action.key} href={action.href} className={className} aria-label={`${action.title}: ${action.description}`} data-testid={`quick-access-${action.key}`}>{content}</Link>;
            }) : <div className="rounded-xl border border-dashed border-border px-3 py-6 text-center"><p className="text-xs font-semibold text-foreground">Henüz kısayol eklenmedi</p><p className="mt-1 text-[10px] leading-4 text-muted-foreground">Kullanmak istediğiniz işlemleri özelleştirme ekranından ekleyin.</p></div>}
          {storageWarning ? <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-[10px] leading-4 text-amber-900" role="status">Tercihler bu tarayıcıya kaydedilemedi. Tarayıcı depolama iznini kontrol edin.</p> : null}
          <Button type="button" variant="outline" className="h-8 w-full justify-center gap-2 text-[10px] font-semibold" onClick={() => setEditing(true)} disabled={!ready} data-testid="button-customize-quick-access-bottom"><Settings2 className="size-3.5" />Menüyü özelleştir</Button>
    </QuickAccessEdgeMenu>

    <Dialog open={editing} onOpenChange={setEditing}>
      <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-xl" data-testid="dialog-customize-quick-access">
        <DialogHeader>
          <DialogTitle>Hızlı erişimi özelleştir</DialogTitle>
          <DialogDescription>Panelde görmek istediğiniz işlemleri ekleyin veya kaldırın. Tercihleriniz bu tarayıcıda hesabınıza özel saklanır.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {actions.map((action) => {
            const Icon = action.icon;
            const selected = settings.keys.includes(action.key);
            return <button key={action.key} type="button" onClick={() => toggleAction(action.key)} aria-pressed={selected} className={cn('flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary', selected ? 'border-primary/35 bg-primary/[.04]' : 'border-border bg-background hover:bg-accent/40')} data-testid={`toggle-quick-access-${action.key}`}>
              <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', action.tone)}><Icon className="size-4" /></span>
              <span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-foreground">{action.title}</span><span className="mt-0.5 block text-[10px] text-muted-foreground">{action.description}</span></span>
              <span className={cn('inline-flex h-7 min-w-[78px] items-center justify-center gap-1 rounded-md px-2 text-[10px] font-semibold', selected ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground')}>{selected ? <><CheckCircle2 className="size-3.5" /> Eklendi</> : <><Plus className="size-3.5" /> Ekle</>}</span>
            </button>;
          })}
        </div>
        <p className="text-[10px] leading-4 text-muted-foreground">Yalnızca erişim izniniz olan işlemler listelenir. Tercihleriniz başka cihazlara eşitlenmez.</p>
        <DialogFooter><Button type="button" onClick={() => setEditing(false)} data-testid="button-close-quick-access-settings">Tamam</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
