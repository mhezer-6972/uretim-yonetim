import { useEffect, useMemo, useState } from "react";
import { useUser } from "@clerk/react";
import { AlertTriangle, ArrowUpRight, CalendarClock, Check, CheckCircle2, ClipboardList, Factory, FileBarChart, FileCheck2, PackageOpen, Plus, Settings2, ShieldCheck, TrendingUp, Truck, Workflow, X } from "lucide-react";
import { useBoundOrganizationContext } from "@/components/workspace-context";
import { getGetProjectAdminSettingsQueryKey, useGetProjectAdminSettings } from "@workspace/api-client-react";
import { QuickAccessEdgeMenu } from "../../../uretim-yonetimi/src/components/quick-access-edge-menu";

type Menu = "workOrders" | "quality" | "stock" | "operations" | "planning" | "orders" | "shipments" | "reports";
type Action = { key: string; title: string; description: string; href: string; menu: Menu; action: "view" | "edit"; icon: typeof Factory; tone: string; adminKey?: string };
const catalog: Action[] = [
  { key: "new-work-order", title: "Yeni iş emri oluştur", description: "Üretim planına yeni iş ekle", href: "/work-orders?quick=new-work-order", menu: "workOrders", action: "edit", icon: Factory, tone: "sky" },
  { key: "work-orders", title: "İş emirleri", description: "Açık üretim işlerini görüntüle", href: "/work-orders", menu: "workOrders", action: "view", icon: ClipboardList, tone: "slate" },
  { key: "quality", title: "Kalite kontrol girişi", description: "Kontrol kaydı oluştur", href: "/quality?quick=inspection", menu: "quality", action: "edit", icon: CheckCircle2, tone: "violet" },
  { key: "stock", title: "Stok durumu sorgula", description: "Stok ve depo bakiyeleri", href: "/stock", menu: "stock", action: "view", icon: PackageOpen, tone: "amber" },
  { key: "operations", title: "Operasyon izleme", description: "Üretim adımlarını takip et", href: "/operations", menu: "operations", action: "view", icon: Workflow, tone: "cyan" },
  { key: "planning", title: "Üretim planı", description: "Planlanan işleri görüntüle", href: "/planning", menu: "planning", action: "view", icon: CalendarClock, tone: "green" },
  { key: "orders", title: "Müşteri siparişleri", description: "Siparişleri incele", href: "/orders", menu: "orders", action: "view", icon: ClipboardList, tone: "indigo" },
  { key: "shipments", title: "Sevkiyat takibi", description: "Hazırlanan sevkleri aç", href: "/shipments", menu: "shipments", action: "view", icon: Truck, tone: "orange" },
  { key: "reports", title: "Raporlar", description: "Üretim ve stok raporları", href: "/reports", menu: "reports", action: "view", icon: TrendingUp, tone: "teal" },
  { key: "quality-home", adminKey: "quality-home", title: "Kalite kontrol merkezi", description: "Kalite yönetim merkezini aç", href: "/quality-control-center/", menu: "quality", action: "view", icon: ShieldCheck, tone: "violet" },
  { key: "quality-plans", adminKey: "quality-plans", title: "Kontrol planları", description: "Kalite kontrol planlarını görüntüle", href: "/quality-control-center/plans", menu: "quality", action: "view", icon: ClipboardList, tone: "violet" },
  { key: "quality-inspections", adminKey: "quality-inspections", title: "Muayene kayıtları", description: "Kalite muayenelerini görüntüle", href: "/quality-control-center/inspections", menu: "quality", action: "view", icon: FileCheck2, tone: "violet" },
  { key: "quality-issues", adminKey: "quality-issues", title: "Uygunsuzluklar ve bekletmeler", description: "Kalite sorunlarını ve karantinayı aç", href: "/quality-control-center/issues", menu: "quality", action: "view", icon: AlertTriangle, tone: "violet" },
  { key: "quality-reports", adminKey: "quality-reports", title: "Kalite raporları", description: "Kalite analizlerini görüntüle", href: "/quality-control-center/reports", menu: "quality", action: "view", icon: FileBarChart, tone: "violet" },
];
const defaults = ["new-work-order", "quality", "stock", "operations", "reports", "planning", "work-orders", "orders", "shipments"];
const storageKey = (id: string) => `dashboard-quick-access:v1:${id}`;
const allowedForEmployee = (role: string, permissions: Record<string, { view?: boolean; edit?: boolean }> | null | undefined, menu: Menu, action: "view" | "edit") => {
  const allMenus = ["dashboard", "orders", "planning", "workOrders", "operations", "quality", "shipments", "recipes", "mrpRecipes", "definitions", "accounts", "stock", "invoices", "organization", "reports", "accounting", "settings"];
  if (permissions && allMenus.every((key) => typeof permissions[key]?.view === "boolean" && typeof permissions[key]?.edit === "boolean")) {
    return Boolean(permissions[menu]?.view && (action === "view" || permissions[menu]?.edit));
  }
  const baseline: Record<string, string[]> = {
    admin: ["workOrders:view", "workOrders:edit", "quality:view", "quality:edit", "stock:view", "stock:edit", "operations:view", "operations:edit", "planning:view", "planning:edit", "orders:view", "orders:edit", "shipments:view", "shipments:edit", "reports:view", "reports:edit"],
    planner: ["workOrders:view", "workOrders:edit", "stock:view", "planning:view", "planning:edit", "operations:view"],
    operator: ["workOrders:view", "stock:view", "operations:view", "operations:edit"],
    viewer: ["workOrders:view", "stock:view", "operations:view"],
  };
  const base = (baseline[role] ?? baseline.viewer).includes(`${menu}:${action}`);
  const override = permissions?.[menu]?.[action];
  if (base) return override !== false && !(action === "edit" && permissions?.[menu]?.view === false);
  return ["quality", "shipments"].includes(menu) && override === true && (action !== "edit" || permissions?.[menu]?.view === true);
};
export function QuickAccessPanel() {
  const { user, isLoaded } = useUser();
  const { context } = useBoundOrganizationContext();
  const projectSettings = useGetProjectAdminSettings({ query: { queryKey: getGetProjectAdminSettingsQueryKey(), enabled: isLoaded && Boolean(user), retry: false, staleTime: 60_000 } });
  const userId = user?.id ?? null;
  const [keys, setKeys] = useState<string[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [warning, setWarning] = useState(false);
  const actions = useMemo(() => {
    const ctx = context.data;
    if (!ctx?.company) return [];
    const hidden = new Set<string>(projectSettings.data?.hiddenQuickAccessKeys ?? []);
    return catalog.filter((action) => (!action.adminKey || !hidden.has(action.adminKey)) && (ctx.isOwner || allowedForEmployee(ctx.employee?.role ?? "viewer", ctx.employee?.menuPermissions as Record<string, { view?: boolean; edit?: boolean }> | null, action.menu, action.action)));
  }, [context.data, projectSettings.data]);
  const ready = isLoaded && Boolean(userId) && loadedFor === userId && !context.isPending;
  useEffect(() => {
    if (!isLoaded || context.isPending) return;
    if (!userId) { setLoadedFor(null); setKeys([]); return; }
    let next = defaults.filter((key) => actions.some((action) => action.key === key)).slice(0, 5);
    let failed = false;
    try {
      const raw = localStorage.getItem(storageKey(userId));
      if (raw !== null) { const parsed: unknown = JSON.parse(raw); if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string")) next = parsed.filter((key) => catalog.some((action) => action.key === key)); else failed = true; }
    } catch { failed = true; }
    setKeys(next); setLoadedFor(userId); setWarning(failed);
  }, [actions, context.isPending, isLoaded, userId]);
  const save = (key: string) => {
    if (!userId) return;
    const next = keys.includes(key) ? keys.filter((item) => item !== key) : [...keys, key];
    setKeys(next);
    try { localStorage.setItem(storageKey(userId), JSON.stringify(next)); setWarning(false); } catch { setWarning(true); }
  };
  const visible = keys.map((key) => actions.find((item) => item.key === key)).filter((item): item is Action => Boolean(item));
  useEffect(() => {
    if (!editing) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setEditing(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [editing]);
  return <>
    <QuickAccessEdgeMenu ready={ready} actionCount={visible.length} onCustomize={() => setEditing(true)} testId="panel-quick-access">
      {!ready ? <div className="qc-quick-loading" role="status" aria-label="Hızlı erişimler yükleniyor"><i /><i /><i /></div> : visible.length ? visible.map((action) => { const Icon = action.icon; return <a key={action.key} href={action.href} className="qc-quick-action" aria-label={`${action.title}: ${action.description}`} data-testid={`quick-access-${action.key}`}><span className={`qc-quick-icon ${action.tone}`}><Icon size={15} /></span><span><strong>{action.title}</strong><small>{action.description}</small></span><ArrowUpRight size={14} /></a>; }) : <div className="qc-quick-empty"><strong>Henüz kısayol eklenmedi</strong><span>İşlemleri özelleştirme ekranından ekleyin.</span></div>}
      {warning ? <p role="status" className="qc-quick-warning">Tercihler bu tarayıcıya kaydedilemedi.</p> : null}
      <button className="qc-quick-customize" onClick={() => setEditing(true)} disabled={!ready} data-testid="button-customize-quick-access-bottom"><Settings2 size={13} />Menüyü özelleştir</button>
    </QuickAccessEdgeMenu>
    {editing ? <div className="qc-quick-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditing(false); }}>
      <section className="qc-quick-dialog" role="dialog" aria-modal="true" aria-labelledby="qc-quick-dialog-title" data-testid="dialog-customize-quick-access">
        <header><div><span>Tercihler</span><h2 id="qc-quick-dialog-title">Hızlı erişimi özelleştir</h2><p>Panelde görmek istediğiniz işlemleri ekleyin veya kaldırın.</p></div><button onClick={() => setEditing(false)} aria-label="Kapat"><X size={17} /></button></header>
        <div className="qc-quick-options">{actions.map((action) => { const Icon = action.icon; const selected = keys.includes(action.key); return <button key={action.key} type="button" onClick={() => save(action.key)} aria-pressed={selected} data-testid={`toggle-quick-access-${action.key}`}><span className={`qc-quick-icon ${action.tone}`}><Icon size={16} /></span><span><strong>{action.title}</strong><small>{action.description}</small></span><i>{selected ? <><Check size={13} /> Eklendi</> : <><Plus size={13} /> Ekle</>}</i></button>; })}</div>
        <footer><span>Yalnızca erişim izniniz olan işlemler listelenir. Tercihler hesabınıza özel bu tarayıcıda saklanır.</span><button className="qc-button" onClick={() => setEditing(false)} data-testid="button-close-quick-access-settings">Tamam</button></footer>
      </section>
    </div> : null}
  </>;
}
