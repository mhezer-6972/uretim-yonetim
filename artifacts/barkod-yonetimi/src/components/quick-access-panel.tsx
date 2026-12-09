import { useEffect, useMemo, useState } from 'react';
import { useUser } from '@clerk/react';
import type { OrganizationContext } from '@workspace/api-client-react';
import { ArrowUpRight, Check, ClipboardCheck, FileClock, Package, Plus, Printer, ScanLine, Settings2, X, type LucideIcon } from 'lucide-react';
import { QuickAccessEdgeMenu } from '../../../uretim-yonetimi/src/components/quick-access-edge-menu';
import { canAccessStock } from '@/lib/stock-permissions';

type QuickAction = {
  key: string;
  title: string;
  description: string;
  href: string;
  permission: 'view' | 'edit';
  icon: LucideIcon;
};

const catalog: QuickAction[] = [
  { key: 'scanner', title: 'Barkod okut', description: 'Stok kartını ve bakiyeyi bul', href: '/scanner', permission: 'view', icon: ScanLine },
  { key: 'stock-cards', title: 'Stok kartları', description: 'Barkodları görüntüle ve düzenle', href: '/stock-cards', permission: 'view', icon: Package },
  { key: 'labels', title: 'Etiket basımı', description: 'Kayıtlı barkodları yazdır', href: '/labels', permission: 'view', icon: Printer },
  { key: 'count', title: 'Stok sayımı', description: 'Depo sayımını başlat', href: '/count', permission: 'edit', icon: ClipboardCheck },
  { key: 'movements', title: 'Hareket geçmişi', description: 'Stok giriş ve çıkışlarını incele', href: '/movements', permission: 'view', icon: FileClock },
];

const defaults = ['scanner', 'labels', 'count', 'movements', 'stock-cards'];
const storageKey = (userId: string) => `barcode-quick-access:v1:${userId}`;

export function QuickAccessPanel({
  context,
  basePath,
}: {
  context: OrganizationContext | undefined;
  basePath: string;
}) {
  const { user, isLoaded } = useUser();
  const userId = user?.id ?? null;
  const [keys, setKeys] = useState<string[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [warning, setWarning] = useState(false);

  const actions = useMemo(
    () => catalog.filter((action) => canAccessStock(context, action.permission)),
    [context],
  );
  const ready = isLoaded && Boolean(userId) && loadedFor === userId && Boolean(context);

  useEffect(() => {
    if (!isLoaded || !context) return;
    if (!userId) {
      setLoadedFor(null);
      setKeys([]);
      return;
    }

    let next = defaults.filter((key) => actions.some((action) => action.key === key)).slice(0, 5);
    let failed = false;
    try {
      const raw = localStorage.getItem(storageKey(userId));
      if (raw !== null) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
          next = parsed.filter((key) => actions.some((action) => action.key === key));
        } else {
          failed = true;
        }
      }
    } catch {
      failed = true;
    }
    setKeys(next);
    setLoadedFor(userId);
    setWarning(failed);
  }, [actions, context, isLoaded, userId]);

  const save = (key: string) => {
    if (!userId) return;
    const next = keys.includes(key) ? keys.filter((item) => item !== key) : [...keys, key];
    setKeys(next);
    try {
      localStorage.setItem(storageKey(userId), JSON.stringify(next));
      setWarning(false);
    } catch {
      setWarning(true);
    }
  };

  useEffect(() => {
    if (!editing) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setEditing(false);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [editing]);

  const visible = keys
    .map((key) => actions.find((action) => action.key === key))
    .filter((action): action is QuickAction => Boolean(action));

  if (!context || !canAccessStock(context, 'view')) return null;

  return <>
    <QuickAccessEdgeMenu
      ready={ready}
      actionCount={visible.length}
      onCustomize={() => setEditing(true)}
      testId="barcode-quick-access"
    >
      {!ready ? <div className="p-4 text-xs text-muted-foreground" role="status" data-testid="status-quick-access-loading">Kısayollar yükleniyor…</div> :
        visible.length ? visible.map((action) => {
          const Icon = action.icon;
          return <a
            key={action.key}
            href={`${basePath}${action.href}`}
            className="mx-2 my-1 flex min-h-[58px] items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-left transition hover:border-primary/40 hover:bg-muted/50"
            aria-label={`${action.title}: ${action.description}`}
            data-testid={`quick-access-${action.key}`}
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><Icon size={15} /></span>
            <span className="min-w-0 flex-1"><strong className="block truncate text-xs">{action.title}</strong><small className="mt-0.5 block text-[10px] text-muted-foreground">{action.description}</small></span>
            <ArrowUpRight size={14} className="shrink-0 text-muted-foreground" />
          </a>;
        }) : <div className="px-4 py-5 text-center text-xs text-muted-foreground" data-testid="status-quick-access-empty"><strong className="block text-foreground">Kısayol seçilmedi</strong><span className="mt-1 block">Menüyü özelleştirerek işlem ekleyin.</span></div>}
      {warning && <p className="mx-3 my-1 text-[10px] text-amber-800" role="status" data-testid="status-quick-access-storage-warning">Tercihler bu tarayıcıya kaydedilemedi.</p>}
      <button
        type="button"
        className="mx-2 mb-2 flex min-h-9 w-[calc(100%-1rem)] items-center justify-center gap-2 rounded-md border border-border bg-background text-xs font-semibold hover:bg-muted"
        onClick={() => setEditing(true)}
        disabled={!ready}
        data-testid="button-customize-quick-access-bottom"
      >
        <Settings2 size={13} /> Menüyü özelleştir
      </button>
    </QuickAccessEdgeMenu>
    {editing && <div
      className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/45 p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget) setEditing(false); }}
      data-testid="dialog-backdrop-quick-access"
    >
      <section className="max-h-[85dvh] w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="barcode-quick-access-title" data-testid="dialog-customize-quick-access">
        <header className="flex items-start justify-between gap-4 border-b border-border p-5">
          <div><p className="mono text-[10px] font-bold uppercase tracking-[.16em] text-primary">Tercihler</p><h2 id="barcode-quick-access-title" className="mt-1 text-lg font-extrabold">Hızlı erişimi özelleştir</h2><p className="mt-1 text-xs text-muted-foreground">Bu panelde görmek istediğiniz barkod işlemlerini seçin.</p></div>
          <button type="button" className="grid size-9 place-items-center rounded-md border border-border hover:bg-muted" onClick={() => setEditing(false)} aria-label="Kapat" data-testid="button-close-quick-access-dialog"><X size={16} /></button>
        </header>
        <div className="max-h-[55dvh] space-y-2 overflow-auto p-4">
          {actions.map((action) => {
            const Icon = action.icon;
            const selected = keys.includes(action.key);
            return <button
              key={action.key}
              type="button"
              onClick={() => save(action.key)}
              aria-pressed={selected}
              className="flex min-h-[62px] w-full items-center gap-3 rounded-lg border border-border px-3 py-2 text-left hover:bg-muted/50"
              data-testid={`toggle-quick-access-${action.key}`}
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><Icon size={16} /></span>
              <span className="min-w-0 flex-1"><strong className="block text-sm">{action.title}</strong><small className="mt-0.5 block text-xs text-muted-foreground">{action.description}</small></span>
              <span className="flex items-center gap-1 text-xs font-semibold text-primary">{selected ? <><Check size={13} /> Eklendi</> : <><Plus size={13} /> Ekle</>}</span>
            </button>;
          })}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4">
          <p className="max-w-sm text-[11px] leading-5 text-muted-foreground">Yalnızca erişim izniniz olan işlemler görünür. Tercihler hesabınıza özel bu tarayıcıda saklanır.</p>
          <button type="button" className="rounded-md bg-primary px-4 py-2 text-xs font-bold text-primary-foreground" onClick={() => setEditing(false)} data-testid="button-save-quick-access">Tamam</button>
        </footer>
      </section>
    </div>}
  </>;
}
