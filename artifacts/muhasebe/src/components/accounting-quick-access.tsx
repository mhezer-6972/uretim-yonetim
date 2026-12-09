import { useEffect, useMemo, useRef, useState } from 'react';
import { useUser } from '@clerk/react';
import { Link } from 'wouter';
import {
  ArrowUpRight,
  BookOpen,
  Building2,
  CheckCircle2,
  FileCheck2,
  FilePlus2,
  FileText,
  Landmark,
  LayoutDashboard,
  Plus,
  Settings2,
  Truck,
  UsersRound,
  WalletCards,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { getGetProjectAdminSettingsQueryKey, useGetProjectAdminSettings } from '@workspace/api-client-react';

type QuickAction = {
  key: string;
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
  tone: string;
};

const quickActionCatalog: QuickAction[] = [
  { key: 'overview', title: 'Genel bakış', description: 'Finansal görünümü aç', href: '/', icon: LayoutDashboard, tone: 'bg-slate-100 text-slate-700' },
  { key: 'sales-invoices', title: 'Satış faturaları', description: 'Satış faturalarını görüntüle', href: '/sales-invoices', icon: FilePlus2, tone: 'bg-sky-50 text-sky-700' },
  { key: 'purchase-invoices', title: 'Alış faturaları', description: 'Alış faturalarını görüntüle', href: '/purchase-invoices', icon: FileText, tone: 'bg-emerald-50 text-emerald-700' },
  { key: 'sales-delivery-notes', title: 'Satış irsaliyeleri', description: 'Satış sevkiyat kayıtlarını aç', href: '/sales-delivery-notes', icon: Truck, tone: 'bg-cyan-50 text-cyan-700' },
  { key: 'purchase-delivery-notes', title: 'Alış irsaliyeleri', description: 'Tedarikçi irsaliyelerini aç', href: '/purchase-delivery-notes', icon: Truck, tone: 'bg-amber-50 text-amber-700' },
  { key: 'partners', title: 'Müşteri / tedarikçi', description: 'Cari hesapları görüntüle', href: '/partners', icon: UsersRound, tone: 'bg-indigo-50 text-indigo-700' },
  { key: 'chart-of-accounts', title: 'Hesap planı', description: 'Muhasebe hesaplarını aç', href: '/chart-of-accounts', icon: BookOpen, tone: 'bg-violet-50 text-violet-700' },
  { key: 'cash-bank', title: 'Kasa / banka ve tanımlar', description: 'Hesap ve merkez tanımları', href: '/organization', icon: Landmark, tone: 'bg-orange-50 text-orange-700' },
  { key: 'vouchers', title: 'Muhasebe fişleri', description: 'Fiş kayıtlarını görüntüle', href: '/vouchers', icon: WalletCards, tone: 'bg-teal-50 text-teal-700' },
  { key: 'posting-rules', title: 'Muhasebe kuralları', description: 'Fiş eşleştirme kurallarını aç', href: '/posting-rules', icon: Building2, tone: 'bg-rose-50 text-rose-700' },
  { key: 'electronic-documents', title: 'E-belge taslakları', description: 'E-belge taslaklarını görüntüle', href: '/electronic-documents', icon: FileCheck2, tone: 'bg-blue-50 text-blue-700' },
];

const adminKeyByQuickAction: Record<string, string> = {
  overview: 'accounting-home',
  'sales-invoices': 'accounting-sales-invoices',
  'purchase-invoices': 'accounting-purchase-invoices',
  'sales-delivery-notes': 'accounting-sales-delivery-notes',
  'purchase-delivery-notes': 'accounting-purchase-delivery-notes',
  'electronic-documents': 'accounting-electronic-documents',
  partners: 'accounting-partners',
  'chart-of-accounts': 'accounting-chart-of-accounts',
  'cash-bank': 'accounting-cash-bank',
  'posting-rules': 'accounting-posting-rules',
  vouchers: 'accounting-vouchers',
};

const defaultKeys = ['sales-invoices', 'purchase-invoices', 'partners', 'vouchers', 'cash-bank'];
const storageKey = (userId: string) => `accounting-quick-access:v1:${userId}`;

function isTargetWithin(container: Element | null, target: EventTarget | null): boolean {
  return Boolean(container && target instanceof Node && container.contains(target));
}

export function AccountingQuickAccess() {
  const { isLoaded, user } = useUser();
  const projectSettings = useGetProjectAdminSettings({ query: { queryKey: getGetProjectAdminSettingsQueryKey(), enabled: isLoaded && Boolean(user), retry: false, staleTime: 60_000 } });
  const [settings, setSettings] = useState<{ ownerId: string | null; keys: string[] }>({ ownerId: null, keys: [] });
  const [editing, setEditing] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pointerActivation = useRef(false);
  const pointerType = useRef<PointerEvent['pointerType']>('mouse');
  const suppressNextFocusOpen = useRef(false);
  const userId = user?.id ?? null;

  const hidden = new Set<string>(projectSettings.data?.hiddenQuickAccessKeys ?? []);
  const availableActions = quickActionCatalog.filter((action) => !hidden.has(adminKeyByQuickAction[action.key]));
  const ready = isLoaded && Boolean(userId) && settings.ownerId === userId;
  const selectedActions = useMemo(
    () => settings.keys
      .map((key) => availableActions.find((action) => action.key === key))
      .filter((action): action is QuickAction => Boolean(action)),
    [availableActions, settings.keys],
  );

  useEffect(() => {
    if (!isLoaded) return;
    if (!userId) {
      setSettings({ ownerId: null, keys: [] });
      setStorageWarning(false);
      return;
    }

    let keys = defaultKeys;
    let failedToRead = false;
    try {
      const raw = window.localStorage.getItem(storageKey(userId));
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
  }, [isLoaded, userId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        suppressNextFocusOpen.current = true;
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!isTargetWithin(menuRef.current, event.target)) setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  const toggleAction = (key: string) => {
    if (!userId) return;
    const nextKeys = settings.keys.includes(key)
      ? settings.keys.filter((current) => current !== key)
      : [...settings.keys, key];
    setSettings({ ownerId: userId, keys: nextKeys });
    try {
      window.localStorage.setItem(storageKey(userId), JSON.stringify(nextKeys));
      setStorageWarning(false);
    } catch {
      setStorageWarning(true);
    }
  };

  return <>
    <aside
      ref={menuRef}
      className="fixed right-0 top-[calc(50%-130px)] z-40 flex -translate-y-1/2 items-center max-[520px]:bottom-[calc(max(18px,env(safe-area-inset-bottom))+120px)] max-[520px]:top-auto max-[520px]:translate-y-0"
      aria-label="Muhasebe hızlı erişim menüsü"
      data-testid="panel-accounting-quick-access"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setOpen(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse' && !isTargetWithin(event.currentTarget, event.relatedTarget)) setOpen(false);
      }}
      onBlur={(event) => {
        if (!isTargetWithin(event.currentTarget, event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={open ? 'Hızlı erişim menüsünü kapat' : 'Hızlı erişim menüsünü aç'}
        aria-expanded={open}
        aria-controls="accounting-quick-access-flyout"
        onPointerDown={(event) => {
          pointerActivation.current = true;
          pointerType.current = event.pointerType;
        }}
        onFocus={() => {
          if (suppressNextFocusOpen.current) {
            suppressNextFocusOpen.current = false;
            return;
          }
          if (!pointerActivation.current) setOpen(true);
        }}
        onClick={(event) => {
          const activatedByPointer = pointerActivation.current;
          pointerActivation.current = false;
          if (!activatedByPointer || event.detail === 0 || pointerType.current === 'mouse') {
            setOpen(true);
          } else {
            setOpen((current) => !current);
          }
        }}
        className={cn(
          'group flex min-h-[118px] w-[42px] flex-col items-center justify-center gap-2 rounded-l-xl border border-r-0 border-border bg-card/95 text-[#33485b] shadow-lg shadow-[#26384a]/15 backdrop-blur transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          open && 'bg-card',
        )}
        data-testid="button-open-accounting-quick-access"
      >
        <span className="h-5 w-[2px] rounded-full bg-[#c89b5a] transition group-hover:h-7" />
        <span className="[writing-mode:vertical-rl] rotate-180 text-[9px] font-bold uppercase tracking-[.17em]">Hızlı erişim</span>
        <span className="text-[10px] font-semibold tabular-nums">{ready ? selectedActions.length.toString().padStart(2, '0') : '—'}</span>
      </button>
      <div
        id="accounting-quick-access-flyout"
        role="region"
        aria-labelledby="accounting-quick-access-title"
        aria-hidden={!open}
        className={cn(
          'absolute right-full top-1/2 mr-0 w-[min(332px,calc(100vw-52px))] -translate-y-1/2 origin-right transition-[opacity,transform,visibility] duration-150',
          open ? 'visible translate-x-0 opacity-100' : 'invisible translate-x-2 opacity-0',
        )}
      >
        <div className="max-h-[86dvh] overflow-y-auto rounded-l-xl border border-r-0 border-border bg-card shadow-2xl shadow-[#26384a]/20">
          <header className="sticky top-0 z-10 flex items-start justify-between gap-2 border-b border-border bg-card/95 px-3.5 py-3 backdrop-blur">
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-[.16em] text-[#997344]">Hızlı erişim</p>
              <h2 id="accounting-quick-access-title" className="mt-1 text-sm font-semibold tracking-tight text-foreground">Sık kullanılanlar</h2>
            </div>
            <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0" onClick={() => setEditing(true)} disabled={!ready} aria-label="Hızlı erişimi özelleştir" title="Hızlı erişimi özelleştir" data-testid="button-customize-accounting-quick-access-top">
              <Settings2 className="size-4" />
            </Button>
          </header>
          <div className="grid gap-2 p-2.5">
            {!ready
              ? <div className="space-y-2" aria-label="Hızlı erişimler yükleniyor"><Skeleton className="h-[54px] w-full" /><Skeleton className="h-[54px] w-full" /><Skeleton className="h-[54px] w-full" /></div>
              : selectedActions.length
                ? selectedActions.map((action) => {
                  const Icon = action.icon;
                  return <Link key={action.key} href={action.href} onClick={() => setOpen(false)} className="group flex min-h-[54px] items-center gap-2.5 rounded-xl border border-border/80 bg-background px-2.5 py-2 transition hover:-translate-y-0.5 hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-label={`${action.title}: ${action.description}`} data-testid={`accounting-quick-access-${action.key}`}>
                    <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg', action.tone)}><Icon className="size-4" /></span>
                    <span className="min-w-0 flex-1"><span className="block text-[11px] font-semibold leading-4 text-foreground">{action.title}</span><span className="mt-0.5 block text-[9px] leading-3 text-muted-foreground">{action.description}</span></span>
                    <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
                  </Link>;
                })
                : <div className="rounded-xl border border-dashed border-border px-3 py-6 text-center"><p className="text-xs font-semibold text-foreground">Henüz kısayol eklenmedi</p><p className="mt-1 text-[10px] leading-4 text-muted-foreground">İşlemleri özelleştirme ekranından ekleyin.</p></div>}
            {storageWarning && <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-[10px] leading-4 text-amber-900" role="status">Tercihler bu tarayıcıya kaydedilemedi. Tarayıcı depolama iznini kontrol edin.</p>}
            <Button type="button" variant="outline" className="h-8 w-full justify-center gap-2 text-[10px] font-semibold" onClick={() => setEditing(true)} disabled={!ready} data-testid="button-customize-accounting-quick-access-bottom">
              <Settings2 className="size-3.5" />Menüyü özelleştir
            </Button>
          </div>
        </div>
      </div>
    </aside>

    <Dialog open={editing} onOpenChange={setEditing}>
      <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-xl" data-testid="dialog-customize-accounting-quick-access">
        <DialogHeader>
          <DialogTitle>Hızlı erişimi özelleştir</DialogTitle>
          <DialogDescription>Muhasebe panelinde görmek istediğiniz işlemleri ekleyin veya kaldırın. Tercihleriniz bu tarayıcıda hesabınıza özel saklanır.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {availableActions.map((action) => {
            const Icon = action.icon;
            const selected = settings.keys.includes(action.key);
            return <button key={action.key} type="button" onClick={() => toggleAction(action.key)} aria-pressed={selected} className={cn('flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary', selected ? 'border-primary/35 bg-primary/[.04]' : 'border-border bg-background hover:bg-accent/40')} data-testid={`toggle-accounting-quick-access-${action.key}`}>
              <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', action.tone)}><Icon className="size-4" /></span>
              <span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-foreground">{action.title}</span><span className="mt-0.5 block text-[10px] text-muted-foreground">{action.description}</span></span>
              <span className={cn('inline-flex h-7 min-w-[78px] items-center justify-center gap-1 rounded-md px-2 text-[10px] font-semibold', selected ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground')}>{selected ? <><CheckCircle2 className="size-3.5" /> Eklendi</> : <><Plus className="size-3.5" /> Ekle</>}</span>
            </button>;
          })}
        </div>
        <p className="text-[10px] leading-4 text-muted-foreground">Tercihleriniz başka cihazlara eşitlenmez.</p>
        <DialogFooter><Button type="button" onClick={() => setEditing(false)} data-testid="button-close-accounting-quick-access-settings">Tamam</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
