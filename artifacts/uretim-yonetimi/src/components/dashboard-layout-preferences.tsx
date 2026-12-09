import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useUser } from '@clerk/react';
import { ArrowDown, ArrowUp, GripVertical, Settings2 } from 'lucide-react';

export type DashboardPreferenceItem = {
  id: string;
  label: string;
  group?: string;
};

type StoredPreferences = {
  enabledIds: string[];
  orderIds: string[];
};

type UseDashboardPreferencesOptions = {
  storageKey: (userId: string) => string;
  widgets: readonly DashboardPreferenceItem[];
  sections: readonly DashboardPreferenceItem[];
};

function normalizeEnabledIds(value: unknown, validIds: ReadonlySet<string>, fallback: readonly string[]) {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return [...fallback];
  return [...new Set(value.filter((item): item is string => validIds.has(item)))];
}

function normalizeOrderIds(value: unknown, validIds: ReadonlySet<string>, fallback: readonly string[]) {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return [...fallback];
  const normalized = [...new Set(value.filter((item): item is string => validIds.has(item)))];
  return [...normalized, ...fallback.filter((id) => !normalized.includes(id))];
}

function reordered(ids: readonly string[], sourceId: string, targetId: string) {
  if (sourceId === targetId || !ids.includes(sourceId) || !ids.includes(targetId)) return [...ids];
  const next = [...ids];
  const [source] = next.splice(next.indexOf(sourceId), 1);
  next.splice(next.indexOf(targetId), 0, source);
  return next;
}

export function useDashboardPreferences({ storageKey, widgets, sections }: UseDashboardPreferencesOptions) {
  const { isLoaded, user } = useUser();
  const userId = user?.id ?? null;
  const defaultEnabled = useMemo(() => widgets.map((widget) => widget.id), [widgets]);
  const defaultOrder = useMemo(() => sections.map((section) => section.id), [sections]);
  const validWidgetIds = useMemo(() => new Set(defaultEnabled), [defaultEnabled]);
  const validSectionIds = useMemo(() => new Set(defaultOrder), [defaultOrder]);
  const [enabledIds, setEnabledIds] = useState<string[]>(defaultEnabled);
  const [orderIds, setOrderIds] = useState<string[]>(defaultOrder);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState(false);

  useEffect(() => {
    if (!isLoaded) return;
    if (!userId) {
      setEnabledIds(defaultEnabled);
      setOrderIds(defaultOrder);
      setLoadedFor(null);
      setStorageWarning(false);
      return;
    }

    let nextEnabled = [...defaultEnabled];
    let nextOrder = [...defaultOrder];
    let failed = false;
    try {
      const raw = localStorage.getItem(storageKey(userId));
      if (raw !== null) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          // Keep existing production dashboard visibility preferences.
          nextEnabled = normalizeEnabledIds(parsed, validWidgetIds, defaultEnabled);
        } else if (parsed && typeof parsed === 'object') {
          const stored = parsed as Partial<StoredPreferences>;
          nextEnabled = normalizeEnabledIds(stored.enabledIds, validWidgetIds, defaultEnabled);
          nextOrder = normalizeOrderIds(stored.orderIds, validSectionIds, defaultOrder);
        } else {
          failed = true;
        }
      }
    } catch {
      failed = true;
    }

    setEnabledIds(nextEnabled);
    setOrderIds(nextOrder);
    setLoadedFor(userId);
    setStorageWarning(failed);
  }, [defaultEnabled, defaultOrder, isLoaded, storageKey, userId, validSectionIds, validWidgetIds]);

  const ready = isLoaded && Boolean(userId) && loadedFor === userId;
  const visibleIds = useMemo(
    () => new Set(ready ? enabledIds : defaultEnabled),
    [defaultEnabled, enabledIds, ready],
  );

  const persist = (nextEnabled: string[], nextOrder: string[]) => {
    if (!userId) return;
    try {
      localStorage.setItem(storageKey(userId), JSON.stringify({
        enabledIds: normalizeEnabledIds(nextEnabled, validWidgetIds, defaultEnabled),
        orderIds: normalizeOrderIds(nextOrder, validSectionIds, defaultOrder),
      } satisfies StoredPreferences));
      setStorageWarning(false);
    } catch {
      setStorageWarning(true);
    }
  };

  const save = (nextEnabled: string[], nextOrder: string[]) => {
    const normalizedEnabled = normalizeEnabledIds(nextEnabled, validWidgetIds, defaultEnabled);
    const normalizedOrder = normalizeOrderIds(nextOrder, validSectionIds, defaultOrder);
    setEnabledIds(normalizedEnabled);
    setOrderIds(normalizedOrder);
    persist(normalizedEnabled, normalizedOrder);
  };

  const move = (sourceId: string, targetId: string) => {
    const nextOrder = reordered(orderIds, sourceId, targetId);
    if (nextOrder.every((id, index) => id === orderIds[index])) return;
    setOrderIds(nextOrder);
    persist(enabledIds, nextOrder);
  };

  return { userId, ready, enabledIds, visibleIds, orderIds, save, move, storageWarning };
}

export function DashboardPreferencesButton({
  widgets,
  sections,
  enabledIds,
  orderIds,
  ready,
  storageWarning,
  onSave,
}: {
  widgets: readonly DashboardPreferenceItem[];
  sections: readonly DashboardPreferenceItem[];
  enabledIds: string[];
  orderIds: string[];
  ready: boolean;
  storageWarning: boolean;
  onSave: (enabledIds: string[], orderIds: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draftEnabled, setDraftEnabled] = useState<string[]>(enabledIds);
  const [draftOrder, setDraftOrder] = useState<string[]>(orderIds);
  const sectionById = useMemo(() => new Map(sections.map((section) => [section.id, section])), [sections]);
  const allowedIds = useMemo(() => new Set(widgets.map((widget) => widget.id)), [widgets]);
  const groups = [...new Set(widgets.map((widget) => widget.group ?? 'Paneller'))];

  useEffect(() => {
    if (!open) return;
    setDraftEnabled(enabledIds);
    setDraftOrder(orderIds);
  }, [enabledIds, open, orderIds]);

  const moveDraft = (sourceId: string, targetId: string) => {
    setDraftOrder((current) => reordered(current, sourceId, targetId));
  };

  const reset = () => {
    setDraftEnabled((current) => [
      ...new Set([...current.filter((id) => !allowedIds.has(id)), ...allowedIds]),
    ]);
    setDraftOrder(sections.map((section) => section.id));
  };

  return <>
    <button
      type="button"
      className="inline-flex h-8 items-center gap-2 rounded-md border border-border bg-card px-3 text-[10px] font-semibold text-foreground transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
      disabled={!ready}
      onClick={() => setOpen(true)}
      data-testid="button-dashboard-widget-settings"
    >
      <Settings2 className="size-3.5" /> Görünümü düzenle
    </button>
    {open ? <div
      className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/45 p-3 sm:p-5"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="dashboard-preferences-title"
        className="max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-xl border border-border bg-card p-4 text-card-foreground shadow-2xl sm:p-5"
        onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}
        data-testid="dialog-dashboard-widget-settings"
      >
        <header className="mb-4">
          <h2 id="dashboard-preferences-title" className="text-base font-semibold">Ana sayfa görünümü</h2>
          <p className="mt-1 text-xs text-muted-foreground">Panelleri sürükleyerek veya ok düğmeleriyle sıralayın; istemediklerinizi gizleyin. Tercihler bu tarayıcıda hesabınıza göre saklanır.</p>
        </header>
        <fieldset className="mb-5">
          <legend className="mb-2 text-xs font-semibold">Panel sırası</legend>
          <div className="space-y-1.5">
            {draftOrder.map((id, index) => {
              const section = sectionById.get(id);
              if (!section) return null;
              return <div
                key={id}
                className="flex min-h-10 items-center gap-2 rounded-lg border border-border bg-background px-2"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const sourceId = event.dataTransfer.getData('text/plain');
                  if (sourceId) moveDraft(sourceId, id);
                }}
                data-testid={`dashboard-order-row-${id}`}
              >
                <button
                  type="button"
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.setData('text/plain', id);
                    event.dataTransfer.effectAllowed = 'move';
                  }}
                  aria-label={`${section.label} sırasını sürükleyerek değiştir`}
                  className="grid size-8 shrink-0 cursor-grab place-items-center rounded text-muted-foreground hover:bg-accent active:cursor-grabbing"
                  data-testid={`dashboard-order-handle-${id}`}
                ><GripVertical className="size-4" /></button>
                <span className="min-w-0 flex-1 text-xs font-medium">{section.label}</span>
                <button type="button" onClick={() => index > 0 && moveDraft(id, draftOrder[index - 1]!)} disabled={index === 0}
                  aria-label={`${section.label} yukarı taşı`} className="grid size-8 place-items-center rounded border border-border text-muted-foreground hover:bg-accent disabled:opacity-40" data-testid={`dashboard-order-up-${id}`}><ArrowUp className="size-3.5" /></button>
                <button type="button" onClick={() => index < draftOrder.length - 1 && moveDraft(id, draftOrder[index + 1]!)} disabled={index === draftOrder.length - 1}
                  aria-label={`${section.label} aşağı taşı`} className="grid size-8 place-items-center rounded border border-border text-muted-foreground hover:bg-accent disabled:opacity-40" data-testid={`dashboard-order-down-${id}`}><ArrowDown className="size-3.5" /></button>
              </div>;
            })}
          </div>
        </fieldset>
        {groups.map((group) => <fieldset key={group} className="mb-4">
          <legend className="mb-2 text-xs font-semibold">{group}</legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {widgets.filter((widget) => (widget.group ?? 'Paneller') === group).map((widget) => <label key={widget.id}
              className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2 hover:bg-accent/40"
              data-testid={`dashboard-widget-option-${widget.id}`}
            >
              <input type="checkbox" checked={draftEnabled.includes(widget.id)}
                onChange={(event) => setDraftEnabled((current) => event.target.checked
                  ? [...new Set([...current, widget.id])]
                  : current.filter((item) => item !== widget.id))}
                className="size-4 accent-primary" data-testid={`toggle-dashboard-widget-${widget.id}`} />
              <span className="text-xs font-medium">{widget.label}</span>
            </label>)}
          </div>
        </fieldset>)}
        {storageWarning ? <p role="status" className="mb-3 text-xs text-amber-700" data-testid="dashboard-widget-storage-warning">Tercihler bu tarayıcıda kaydedilemedi.</p> : null}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <button type="button" onClick={reset} className="h-9 rounded-md px-3 text-xs font-medium text-muted-foreground hover:bg-accent" data-testid="button-dashboard-widgets-reset">Varsayılana dön</button>
          <div className="flex gap-2">
            <button type="button" onClick={() => setOpen(false)} className="h-9 rounded-md border border-border px-3 text-xs font-medium hover:bg-accent" data-testid="button-dashboard-widgets-cancel">Vazgeç</button>
            <button type="button" onClick={() => { onSave(draftEnabled, draftOrder); setOpen(false); }}
              className="h-9 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90" data-testid="button-dashboard-widgets-save">Kaydet</button>
          </div>
        </footer>
      </section>
    </div> : null}
  </>;
}

export function DashboardSortableSection({
  id,
  label,
  orderIds,
  ready,
  onMove,
  className = '',
  children,
}: {
  id: string;
  label: string;
  orderIds: string[];
  ready: boolean;
  onMove: (sourceId: string, targetId: string) => void;
  className?: string;
  children: ReactNode;
}) {
  const index = orderIds.indexOf(id);
  const moveTo = (targetIndex: number) => {
    if (targetIndex < 0 || targetIndex >= orderIds.length || index < 0) return;
    onMove(id, orderIds[targetIndex]!);
  };
  return <div
    className={`min-w-0 ${className}`}
    style={{ order: index < 0 ? orderIds.length : index }}
    onDragOver={(event) => { if (ready) event.preventDefault(); }}
    onDrop={(event) => {
      if (!ready) return;
      event.preventDefault();
      const sourceId = event.dataTransfer.getData('text/plain');
      if (sourceId) onMove(sourceId, id);
    }}
    data-dashboard-section={id}
  >
    <div className="mb-1 flex h-6 items-center justify-end gap-1">
      <span className="sr-only">{label} paneli</span>
      <button type="button" draggable={ready} disabled={!ready}
        onDragStart={(event) => {
          event.dataTransfer.setData('text/plain', id);
          event.dataTransfer.effectAllowed = 'move';
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp') { event.preventDefault(); moveTo(index - 1); }
          if (event.key === 'ArrowDown') { event.preventDefault(); moveTo(index + 1); }
        }}
        aria-label={`${label} panelini sürükleyerek taşı`}
        title="Sürükleyerek taşı"
        className="grid size-6 cursor-grab place-items-center rounded text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-40"
        data-testid={`dashboard-panel-handle-${id}`}
      ><GripVertical className="size-4" /></button>
      <button type="button" onClick={() => moveTo(index - 1)} disabled={!ready || index <= 0}
        aria-label={`${label} yukarı taşı`} title="Yukarı taşı"
        className="grid size-6 place-items-center rounded text-muted-foreground transition hover:bg-accent hover:text-foreground disabled:opacity-30"
        data-testid={`dashboard-panel-up-${id}`}><ArrowUp className="size-3.5" /></button>
      <button type="button" onClick={() => moveTo(index + 1)} disabled={!ready || index < 0 || index === orderIds.length - 1}
        aria-label={`${label} aşağı taşı`} title="Aşağı taşı"
        className="grid size-6 place-items-center rounded text-muted-foreground transition hover:bg-accent hover:text-foreground disabled:opacity-30"
        data-testid={`dashboard-panel-down-${id}`}><ArrowDown className="size-3.5" /></button>
    </div>
    {children}
  </div>;
}
