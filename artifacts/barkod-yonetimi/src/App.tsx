import { ClerkProvider, SignIn, SignUp, useAuth, useClerk, useUser } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import type { Branch, StockBalance, StockCard, StockCountInput, StockMovement, StockMovementInput, StockMovementTraceInput, Warehouse } from '@workspace/api-client-react';
import {
  getGetStockBalancesQueryKey,
  getGetBranchesQueryKey,
  getGetStockCardsQueryKey, getGetStockCountsQueryKey, getGetStockMovementsQueryKey,
  getGetWarehousesQueryKey, useCreateStockCount, useCreateStockMovement, useGetBranches,
  useGetOrganizationContext, useGetStockBalances, useGetStockCards, useGetStockCounts,
  useGetStockMovements, useGetWarehouses, useUpdateStockCard,
} from '@workspace/api-client-react';
import {
  Activity, ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Barcode, Boxes, Check,
  ChevronDown, CircleAlert, ClipboardCheck, Command, Database, FileClock, LayoutDashboard,
  LoaderCircle, Package, Printer, Radio, RefreshCw, Search, ScanLine, ShieldAlert,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, Redirect, Route, Router as WouterRouter, Switch, useLocation } from 'wouter';
import { barcodeBars } from '@/lib/barcode';
import { matchStockCardByBarcode, normalizeScannerValue } from '@/lib/stock-count-barcode';
import { canAccessStock } from '@/lib/stock-permissions';
import { QuickAccessPanel } from '@/components/quick-access-panel';
import { SupportContactEdgeMenu } from '../../uretim-yonetimi/src/components/support-contact-edge-menu';
import { supportWhatsappUrl } from '../../uretim-yonetimi/src/components/support-contact-config';
import NotFound from '@/pages/not-found';

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 20_000, refetchOnWindowFocus: false } } });
const clerkKey = publishableKeyFromHost(window.location.hostname, import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const nav = [
  { href: '/', label: 'Genel bakış', icon: LayoutDashboard },
  { href: '/scanner', label: 'Barkod okut', icon: ScanLine },
  { href: '/stock-cards', label: 'Stok kartları', icon: Package },
  { href: '/labels', label: 'Etiket basımı', icon: Barcode },
  { href: '/count', label: 'Stok sayımı', icon: ClipboardCheck },
  { href: '/movements', label: 'Hareket geçmişi', icon: FileClock },
];
const panel = 'rounded-xl border border-border bg-card shadow-sm';
const inputClass = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground';
const buttonClass = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50';
const secondaryButton = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-border bg-card px-4 text-sm font-semibold text-foreground transition hover:bg-muted disabled:opacity-50';
const clerkAppearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: {
    logoPlacement: 'inside' as const,
    logoLinkUrl: basePath || '/',
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: '#267d68',
    colorForeground: '#1d3040',
    colorMutedForeground: '#647482',
    colorDanger: '#b8322a',
    colorBackground: '#fffdf8',
    colorInput: '#ffffff',
    colorInputForeground: '#1d3040',
    colorNeutral: '#d8dfdf',
    fontFamily: 'DM Sans',
    borderRadius: '0.6rem',
  },
  elements: {
    rootBox: 'w-full flex justify-center',
    cardBox: 'bg-white rounded-2xl w-[440px] max-w-full overflow-hidden',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle: 'text-slate-900',
    headerSubtitle: 'text-slate-600',
    socialButtonsBlockButtonText: 'text-slate-800',
    formFieldLabel: 'text-slate-700',
    footerActionLink: 'text-emerald-800',
    footerActionText: 'text-slate-600',
    dividerText: 'text-slate-500',
    formButtonPrimary: 'text-white',
    formFieldInput: 'bg-white text-slate-900 border-slate-300',
    alertText: 'text-rose-800',
  },
};

function ErrorMessage({ retry, label = 'Veriler yüklenemedi.' }: { retry: () => void; label?: string }) {
  return <div className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950" role="alert" data-testid="status-data-error">
    <CircleAlert className="mt-0.5 size-4 shrink-0" /><div className="flex-1"><p>{label}</p><button className="mt-2 font-semibold underline" onClick={retry} data-testid="button-retry-load">Yeniden dene</button></div>
  </div>;
}
function LoadingRows() {
  return <div className="space-y-3 p-5" role="status" aria-label="Yükleniyor" data-testid="status-loading"><div className="h-4 w-40 animate-pulse rounded bg-muted" /><div className="h-10 animate-pulse rounded bg-muted" /><div className="h-10 animate-pulse rounded bg-muted" /></div>;
}
function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="grid min-h-44 place-items-center px-5 py-8 text-center" data-testid="status-empty"><div><div className="mx-auto grid size-11 place-items-center rounded-xl bg-secondary text-primary"><Boxes className="size-5" /></div><h3 className="mt-3 text-base font-bold">{title}</h3><p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">{detail}</p></div></div>;
}
function StatusChip({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warning' | 'danger' }) {
  const styles = { neutral: 'bg-muted text-muted-foreground', good: 'bg-emerald-100 text-emerald-800', warning: 'bg-amber-100 text-amber-900', danger: 'bg-rose-100 text-rose-800' };
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold ${styles[tone]}`} data-testid="status-chip">{children}</span>;
}
function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="mono text-[10px] font-semibold uppercase tracking-[.2em] text-primary">{eyebrow}</p><h1 className="mt-2 text-3xl font-extrabold tracking-[-.04em] text-foreground md:text-[2.5rem]">{title}</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{description}</p></div>{action}</div>;
}
function fmtDate(value?: string | null) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}
function qty(value: number, unit = '') {
  return `${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 }).format(value)}${unit ? ` ${unit}` : ''}`;
}
function cardName(card: StockCard | undefined, fallback?: string) {
  return card ? `${card.code} · ${card.name}` : fallback || 'Stok kartı';
}
function BarcodeArt({ value }: { value: string }) {
  try {
    const { bars, width } = barcodeBars(value);
    return <svg className="h-12 w-full" viewBox={`0 0 ${width} 48`} role="img" aria-label={`Code 128 ${value}`} preserveAspectRatio="none">
      <rect width={width} height="48" fill="white" />{bars.map((bar, index) => <rect key={index} x={bar.x} y="0" width={bar.width} height="48" fill="#1d2832" />)}
    </svg>;
  } catch {
    return <div className="grid h-12 place-items-center bg-muted text-xs text-muted-foreground">Code 128 oluşturulamadı</div>;
  }
}
function InventoryShell({ children }: { children: ReactNode }) {
  const [path] = useLocation();
  const query = useQueryClient();
  const context = useGetOrganizationContext();
  const branchesQuery = useGetBranches({ query: { queryKey: getGetBranchesQueryKey(), enabled: context.data?.isOwner === true, retry: false, staleTime: 60_000 } });
  const env = sessionStorage.getItem('production:database-environment') === 'live' ? 'live' : 'test';
  const assigned = context.data?.branchId ?? null;
  const selectedBranch = assigned || sessionStorage.getItem('production:branch-context');
  const branches = branchesQuery.data ?? [];
  const branchTitle = branches.find((branch) => branch.id === selectedBranch)?.name ?? (assigned ? 'Atanmış şube' : 'Tüm şubeler');
  const [switchError, setSwitchError] = useState('');
  useEffect(() => {
    if (!context.data || context.data.isOwner) return;
    const stored = sessionStorage.getItem('production:branch-context');
    const desired = context.data.branchId;
    if (stored !== desired) {
      if (desired) sessionStorage.setItem('production:branch-context', desired);
      else sessionStorage.removeItem('production:branch-context');
      void query.resetQueries();
    }
  }, [context.data, query]);

  const changeBranch = (id: string) => {
    if (!context.data?.isOwner) return;
    sessionStorage.setItem('production:branch-context', id === 'all' ? '' : id);
    void query.resetQueries();
  };
  const changeEnvironment = (next: 'test' | 'live') => {
    try {
      sessionStorage.setItem('production:database-environment', next);
      sessionStorage.removeItem('production:branch-context');
      void query.resetQueries();
    } catch (error) {
      setSwitchError(error instanceof Error ? error.message : 'Ortam değiştirilemedi.');
    }
  };
  const retryContext = () => { void context.refetch(); if (context.data?.isOwner) void branchesQuery.refetch(); };
  return <div className="min-h-[100dvh] bg-background text-foreground">
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col bg-sidebar text-sidebar-foreground lg:flex">
      <Link href="/" className="flex h-[76px] items-center gap-3 border-b border-sidebar-border px-6" data-testid="link-brand-home">
        <div className="grid size-10 place-items-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground"><Barcode className="size-6" /></div>
        <div><span className="block text-[15px] font-extrabold tracking-tight">FVYS</span><span className="block text-[10px] font-bold uppercase tracking-[.18em] text-sidebar-foreground/60">Barkod yönetimi</span></div>
      </Link>
      <div className="px-4 pt-6"><p className="px-3 pb-2 text-[9px] font-bold uppercase tracking-[.22em] text-sidebar-foreground/45">Operasyon</p><nav aria-label="Ana menü" className="space-y-1">
        {nav.map((item, index) => { const Icon = item.icon; const active = path === item.href || (item.href !== '/' && path.startsWith(item.href)); return <Link key={item.href} href={item.href} data-testid={`link-nav-${index}`} className={`flex h-10 items-center gap-3 rounded-md px-3 text-[13px] font-semibold transition ${active ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground'}`}><Icon className={`size-4 ${active ? 'text-sidebar-primary' : ''}`} />{item.label}{active && <span className="ml-auto h-5 w-1 rounded-full bg-sidebar-primary" />}</Link>; })}
      </nav></div>
      <div className="mt-auto p-4"><div className="rounded-lg border border-sidebar-border bg-sidebar-accent/50 p-3"><div className="flex items-center gap-2 text-xs font-bold"><Radio className="size-3.5 text-sidebar-primary" /> Barkod odaklı çalışma</div><p className="mt-2 text-[11px] leading-5 text-sidebar-foreground/60">Fiziksel okuyucu, klavye girişi gibi çalışır. Her okutma mevcut stok kartında aranır.</p></div><div className="mt-4 flex items-center gap-2 px-2 text-[10px] text-sidebar-foreground/45"><Command className="size-3" /> FVYS operasyonları</div></div>
    </aside>
    <div className="lg:pl-[248px]">
      <header className="sticky top-0 z-20 flex min-h-[68px] flex-wrap items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur md:px-8">
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><span className="hidden sm:inline">Stok operasyonları</span><span className="hidden sm:inline">/</span><span className="font-semibold text-foreground">{nav.find((item) => item.href === path)?.label ?? 'FVYS'}</span></div>
        <div className="flex flex-wrap items-center gap-2">
          {context.isLoading || branchesQuery.isLoading ? <div className="h-9 w-36 animate-pulse rounded bg-muted" data-testid="status-context-loading" /> : context.isError || branchesQuery.isError ? <button className={secondaryButton} onClick={retryContext} data-testid="button-retry-context">Şube bilgisi yüklenemedi · yenile</button> : <>
            {context.data?.isOwner ? <label className="flex h-9 items-center gap-2 rounded-md border border-border bg-card px-2.5 text-xs"><WarehouseIcon className="size-3.5 text-primary" /><span className="sr-only">Aktif şube seçimi</span><select aria-label="Aktif şube" value={selectedBranch ?? 'all'} onChange={(event) => changeBranch(event.target.value)} className="max-w-32 bg-transparent font-semibold outline-none" data-testid="select-active-branch"><option value="all">Tüm şubeler</option>{branches.map((branch: Branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select><ChevronDown className="size-3" /></label> : <span className="rounded-md border border-border bg-card px-3 py-2 text-xs font-semibold" data-testid="text-assigned-branch">{branchTitle}</span>}
            <label className={`flex h-9 items-center gap-2 rounded-md border px-2.5 text-[11px] font-bold ${env === 'live' ? 'border-rose-300 bg-rose-50 text-rose-800' : 'border-sky-200 bg-sky-50 text-sky-800'}`}><Database className="size-3.5" /><span>{env === 'live' ? 'Canlı' : 'Test'}</span><span className="h-4 w-px bg-current/20" /><select aria-label="Veritabanı ortamı" value={env} onChange={(event) => changeEnvironment(event.target.value as 'test' | 'live')} className="bg-transparent font-bold outline-none" data-testid="select-database-environment"><option value="test">Test</option><option value="live">Canlı</option></select></label>
          </>}
        </div>
      </header>
      {switchError && <div className="mx-4 mt-3 rounded-md bg-rose-50 p-3 text-sm text-rose-800" role="alert" data-testid="status-switch-error">{switchError}</div>}
      <main className="page-enter mx-auto max-w-[1500px] px-4 py-6 md:px-8 md:py-8">{context.isError ? <section className={`${panel} p-6`}><div className="flex items-center gap-3"><ShieldAlert className="size-5 text-amber-700" /><h2 className="font-bold">Şirket erişimi alınamadı</h2></div><p className="mt-2 text-sm text-muted-foreground">Oturum ve şirket kapsamı doğrulanmadan stok verisi gösterilmez.</p><button className={`${buttonClass} mt-4`} onClick={() => void context.refetch()} data-testid="button-context-retry">Erişimi yeniden dene</button></section> : children}</main>
    </div>
    <QuickAccessPanel context={context.data} basePath={basePath} />
  </div>;
}
function SignInPage() {
  return <main className="grid min-h-[100dvh] place-items-center bg-[hsl(42_35%_96%)] px-4 py-8">
    <section className="w-full max-w-[500px]">
      <Link href="/" className="mb-5 inline-flex items-center gap-3 text-sm font-semibold text-foreground">
        <span className="grid size-10 place-items-center rounded-xl bg-primary text-white"><Barcode className="size-6" /></span>
        <span><span className="block font-extrabold">FVYS</span><span className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">Barkod Yönetimi</span></span>
      </Link>
      <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />
    </section>
  </main>;
}

function SignUpPage() {
  return <main className="grid min-h-[100dvh] place-items-center bg-[hsl(42_35%_96%)] px-4 py-8">
    <section className="w-full max-w-[500px]">
      <Link href="/" className="mb-5 inline-flex items-center gap-3 text-sm font-semibold text-foreground">
        <span className="grid size-10 place-items-center rounded-xl bg-primary text-white"><Barcode className="size-6" /></span>
        <span><span className="block font-extrabold">FVYS</span><span className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">Barkod Yönetimi</span></span>
      </Link>
      <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} />
    </section>
  </main>;
}

function PublicLandingPage() {
  return <main className="grid min-h-[100dvh] place-items-center bg-[hsl(42_35%_96%)] px-4 py-10">
    <section className="w-full max-w-3xl rounded-3xl border border-border bg-card p-8 shadow-sm md:p-12">
      <div className="flex items-center gap-3">
        <span className="grid size-12 place-items-center rounded-xl bg-primary text-white"><Barcode className="size-7" /></span>
        <span><span className="block text-lg font-extrabold">FVYS</span><span className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">Stok ve barkod yönetimi</span></span>
      </div>
      <p className="mt-10 text-xs font-bold uppercase tracking-[.18em] text-primary">Barkod Yönetimi</p>
      <h1 className="mt-3 max-w-2xl text-3xl font-extrabold tracking-tight text-foreground md:text-5xl">Stok hareketlerinizi barkodla yönetin.</h1>
      <p className="mt-4 max-w-2xl text-base leading-7 text-muted-foreground">FVYS stok kartlarıyla bağlantılı barkod okutma, etiket basımı ve depo sayımı işlemlerine şirket hesabınızla güvenli biçimde erişin.</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/sign-in" className={buttonClass}>Giriş yap</Link>
        <Link href="/sign-up" className={secondaryButton}>Hesap oluştur</Link>
      </div>
      <p className="mt-6 text-xs leading-5 text-muted-foreground">Mevcut FVYS hesabınızla giriş yapın. Şirket ve stok verileri yalnızca yetkili oturum açıldıktan sonra yüklenir.</p>
    </section>
  </main>;
}

function WorkspaceRoutes() {
  return <InventoryShell><Switch>
    <Route path="/" component={DashboardPage} />
    <Route path="/scanner" component={ScannerPage} />
    <Route path="/stock-cards" component={StockCardsPage} />
    <Route path="/labels" component={LabelsPage} />
    <Route path="/count" component={CountPage} />
    <Route path="/movements" component={MovementsPage} />
    <Route component={NotFound} />
  </Switch></InventoryShell>;
}

function Routes() {
  const { isLoaded, isSignedIn } = useAuth();
  const [authTimedOut, setAuthTimedOut] = useState(false);
  useEffect(() => {
    if (isLoaded) {
      setAuthTimedOut(false);
      return;
    }
    const timer = window.setTimeout(() => setAuthTimedOut(true), 10_000);
    return () => window.clearTimeout(timer);
  }, [isLoaded]);

  if (!isLoaded) return <div className="grid min-h-[100dvh] place-items-center bg-background px-4" role="status" data-testid="status-auth-loading">
    {authTimedOut
      ? <section className="max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-sm">
          <h1 className="font-bold text-foreground">Oturum servisine bağlanılamadı</h1>
          <p className="mt-2 text-sm text-muted-foreground">Bağlantı gecikti. Sayfayı yenileyip tekrar deneyin.</p>
          <button className={`${buttonClass} mt-4`} onClick={() => window.location.reload()}>Sayfayı yenile</button>
        </section>
      : <div className="w-64 space-y-3"><div className="h-9 animate-pulse rounded bg-muted" /><div className="h-4 animate-pulse rounded bg-muted" /></div>}
  </div>;

  return <Switch>
    <Route path="/sign-in/*?" component={() => isSignedIn ? <Redirect to="/" /> : <SignInPage />} />
    <Route path="/sign-up/*?" component={() => isSignedIn ? <Redirect to="/" /> : <SignUpPage />} />
    <Route path="/" component={() => isSignedIn ? <WorkspaceRoutes /> : <PublicLandingPage />} />
    <Route component={() => isSignedIn ? <WorkspaceRoutes /> : <Redirect to="/" />} />
  </Switch>;
}

function ClerkAppContent() {
  const { isLoaded } = useAuth();
  const { user } = useUser();
  useEffect(() => {
    if (!isLoaded || !user) return;
    const actorKey = 'production:database-actor';
    const previousActor = sessionStorage.getItem(actorKey);
    if (previousActor && previousActor !== user.id) {
      sessionStorage.removeItem('production:database-environment');
      sessionStorage.removeItem('production:branch-context');
    }
    sessionStorage.setItem(actorKey, user.id);
    if (!sessionStorage.getItem('production:database-environment')) {
      sessionStorage.setItem('production:database-environment', import.meta.env.DEV ? 'test' : 'live');
    }
  }, [isLoaded, user]);
  return <><SessionIdleLogoutGuard /><Routes /></>;
}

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
    let nextLogoutAttemptAt = 0;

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
        nextLogoutAttemptAt = Date.now() + idleLimitMs;
        scheduleLogout();
      });
    };

    function scheduleLogout() {
      if (timer !== undefined) window.clearTimeout(timer);
      const remaining = idleLimitMs - (Date.now() - lastActivityAt);
      if (remaining <= 0) {
        const retryDelay = nextLogoutAttemptAt - Date.now();
        if (retryDelay > 0) {
          timer = window.setTimeout(scheduleLogout, retryDelay);
          return;
        }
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

function ClerkAppProvider() {
  const [, setLocation] = useLocation();
  return <ClerkProvider
    publishableKey={clerkKey}
    proxyUrl={clerkProxyUrl}
    appearance={clerkAppearance}
    signInUrl={`${basePath}/sign-in`}
    signUpUrl={`${basePath}/sign-up`}
    localization={{
      signIn: { start: { title: 'Barkod Yönetimi', subtitle: 'FVYS barkod paneli hesabınızla devam edin' } },
      signUp: { start: { title: 'Hesabınızı oluşturun', subtitle: 'FVYS barkod paneline güvenli erişim sağlayın' } },
    }}
    routerPush={(to) => setLocation(stripBase(to))}
    routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
  >
    <ClerkAppContent />
  </ClerkProvider>;
}

function stripBase(path: string) {
  return basePath && path.startsWith(basePath) ? path.slice(basePath.length) || '/' : path;
}

function App() {
  if (!clerkKey) throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY');
  return <QueryClientProvider client={queryClient}>
    <WouterRouter base={basePath}>
      <ClerkAppProvider />
      <SupportContactEdgeMenu whatsappUrl={supportWhatsappUrl} edge="right" />
    </WouterRouter>
  </QueryClientProvider>;
}

function DashboardPage() {
  const cards = useGetStockCards();
  const movements = useGetStockMovements();
  const counts = useGetStockCounts();
  const warehouses = useGetWarehouses();
  const query = useQueryClient();
  const allCards = cards.data ?? [];
  const allMovements = movements.data ?? [];
  const allCounts = counts.data ?? [];
  const linked = allCards.filter((card) => card.barcode?.trim()).length;
  const refresh = () => { void query.invalidateQueries(); };
  const issue = cards.isError || movements.isError || counts.isError || warehouses.isError;
  if (cards.isLoading || movements.isLoading || counts.isLoading || warehouses.isLoading) return <LoadingRows />;
  return <div>
    <PageHeading eyebrow="Stok kontrolü · canlı şirket verisi" title="Barkod operasyon merkezi" description="Stok kartlarını okutun, hareketleri kaydedin ve sayım farklarını tek bir akışta görün." action={<Link href="/scanner" className={buttonClass} data-testid="link-dashboard-scan"><ScanLine className="size-4" /> Barkod okut</Link>} />
    {issue && <ErrorMessage retry={refresh} label="Bazı özet verileri alınamadı. Görünen değerler eksik olabilir." />}
    <section className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Stok özeti">
      {[{ label: 'Stok kartı', value: allCards.length, note: 'Şirket kayıtlarından', icon: Package, accent: 'text-primary' }, { label: 'Barkodu kayıtlı', value: linked, note: `${allCards.length ? Math.round(linked / allCards.length * 100) : 0}% kapsama`, icon: Barcode, accent: 'text-primary' }, { label: 'Barkodu eksik', value: allCards.length - linked, note: 'Manuel giriş bekliyor', icon: CircleAlert, accent: 'text-amber-700' }, { label: 'Depo', value: (warehouses.data ?? []).length, note: 'Erişilebilir depolar', icon: WarehouseIcon, accent: 'text-sky-700' }].map((metric, index) => { const Icon = metric.icon; return <article key={metric.label} className={`${panel} relative overflow-hidden p-4`} data-testid={`metric-summary-${index}`}><div className="flex items-start justify-between"><div><p className="text-xs font-semibold text-muted-foreground">{metric.label}</p><p className="mt-2 text-3xl font-extrabold tracking-tight">{metric.value.toLocaleString('tr-TR')}</p><p className="mt-1 text-[11px] text-muted-foreground">{metric.note}</p></div><div className={`grid size-9 place-items-center rounded-lg bg-secondary ${metric.accent}`}><Icon className="size-4" /></div></div></article>; })}
    </section>
    <section className="mb-6 grid gap-4 xl:grid-cols-[1.15fr_.85fr]">
      <div className={panel}><div className="flex items-center justify-between border-b border-border px-5 py-4"><div><h2 className="font-bold">Son stok hareketleri</h2><p className="mt-1 text-xs text-muted-foreground">API kayıtlarından en yeni hareketler</p></div><Link href="/movements" className="text-xs font-bold text-primary hover:underline" data-testid="link-dashboard-all-movements">Tüm hareketler</Link></div>
        {allMovements.length ? <div className="divide-y divide-border">{[...allMovements].sort((a, b) => new Date(b.movementDate).getTime() - new Date(a.movementDate).getTime()).slice(0, 5).map((movement, index) => { const card = allCards.find((item) => item.id === movement.stockCardId); return <div key={movement.id} className="flex items-center justify-between gap-3 px-5 py-3" data-testid={`row-dashboard-movement-${movement.id}`}><div className="min-w-0"><p className="truncate text-sm font-semibold">{cardName(card, movement.stockCardId)}</p><p className="mt-1 text-[11px] text-muted-foreground">{fmtDate(movement.movementDate)} · {movement.receiptSource === 'manual' ? 'Manuel hareket' : movement.receiptSource ?? 'Stok hareketi'}</p></div><div className="text-right"><p className="mono text-sm font-semibold">{qty(movement.quantity, card?.mainUnit)}</p><MovementBadge movement={movement} /></div></div>; })}</div> : <EmptyState title="Henüz hareket yok" detail="Kaydedilmiş stok girişleri, çıkışları ve transferler burada görünür." />}</div>
      <div className={panel}><div className="flex items-center justify-between border-b border-border px-5 py-4"><div><h2 className="font-bold">Son sayımlar</h2><p className="mt-1 text-xs text-muted-foreground">Depo bazında tamamlanan kayıtlar</p></div><Link href="/count" className="text-xs font-bold text-primary hover:underline" data-testid="link-dashboard-new-count">Sayım başlat</Link></div>
        {allCounts.length ? <div className="divide-y divide-border">{[...allCounts].sort((a, b) => new Date(b.countDate).getTime() - new Date(a.countDate).getTime()).slice(0, 5).map((count) => <div key={count.id} className="flex items-center justify-between gap-3 px-5 py-3" data-testid={`row-dashboard-count-${count.id}`}><div><p className="text-sm font-semibold">{count.warehouseName}</p><p className="mt-1 text-[11px] text-muted-foreground">{fmtDate(count.countDate)}</p></div><StatusChip tone="good">{count.items.length} kalem</StatusChip></div>)}</div> : <EmptyState title="Sayım kaydı yok" detail="Yeni bir sayım başlatarak sistem miktarını sahadaki miktarla karşılaştırın." />}</div>
    </section>
    <section><div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-extrabold">Hızlı işlemler</h2><button className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-primary" onClick={refresh} data-testid="button-refresh-dashboard"><RefreshCw className="size-3.5" /> Verileri yenile</button></div><div className="grid gap-3 sm:grid-cols-3">
      {[{ href: '/scanner', title: 'Stok okut', detail: 'Barkodu ara, bakiyeyi gör veya manuel hareket kaydet.', Icon: ScanLine, number: '01' }, { href: '/labels', title: 'Etiket bas', detail: 'Yalnızca kayıtlı barkodlardan etiket sayfası hazırla.', Icon: Printer, number: '02' }, { href: '/count', title: 'Depo sayımı', detail: 'Okutarak sayım listesi oluştur ve bir kayıtta gönder.', Icon: ClipboardCheck, number: '03' }].map((shortcut) => <Link href={shortcut.href} key={shortcut.href} className={`${panel} group flex items-start gap-4 p-4 transition hover:-translate-y-0.5 hover:border-primary/50`} data-testid={`link-shortcut-${shortcut.number}`}><div className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary text-primary group-hover:bg-primary group-hover:text-primary-foreground"><shortcut.Icon className="size-5" /></div><div className="min-w-0"><div className="mono text-[10px] text-muted-foreground">{shortcut.number}</div><h3 className="mt-1 font-bold">{shortcut.title}</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">{shortcut.detail}</p></div></Link>)}
    </div></section>
  </div>;
}
function MovementBadge({ movement }: { movement: StockMovement }) {
  const type = String(movement.movementType);
  if (type.includes('receipt')) return <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700"><ArrowDownToLine className="size-3" /> Giriş</span>;
  if (type.includes('issue')) return <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-rose-700"><ArrowUpFromLine className="size-3" /> Çıkış</span>;
  return <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-sky-700"><ArrowLeftRight className="size-3" /> Transfer</span>;
}

function ScannerPage() {
  const organizationQuery = useGetOrganizationContext();
  const canEdit = canAccessStock(organizationQuery.data, 'edit');
  const cardsQuery = useGetStockCards();
  const warehousesQuery = useGetWarehouses();
  const balancesQuery = useGetStockBalances();
  const createMovement = useCreateStockMovement();
  const query = useQueryClient();
  const cards = cardsQuery.data ?? [];
  const warehouses = warehousesQuery.data ?? [];
  const balances = balancesQuery.data ?? [];
  const [scanText, setScanText] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<StockCard | null>(null);
  const [movementType, setMovementType] = useState<'receipt' | 'issue' | 'transfer'>('receipt');
  const [warehouseId, setWarehouseId] = useState('');
  const [targetWarehouseId, setTargetWarehouseId] = useState('');
  const [quantityValue, setQuantityValue] = useState('1');
  const [unitCostValue, setUnitCostValue] = useState('');
  const [notes, setNotes] = useState('');
  const [scanFeedback, setScanFeedback] = useState('');
  const [scanError, setScanError] = useState('');
  const [movementFeedback, setMovementFeedback] = useState('');
  const [movementError, setMovementError] = useState('');
  const currentBalances = balances.filter((balance) => balance.stockCardId === selected?.id);
  const selectedWarehouse = warehouseId || warehouses[0]?.id || '';
  const selectCard = (card: StockCard | null) => {
    setSelected(card);
    setUnitCostValue(card ? String(card.purchasePrice ?? '') : '');
    setScanFeedback('');
    setScanError('');
    setMovementFeedback('');
    setMovementError('');
  };
  const resolve = (value: string) => {
    const card = matchStockCardByBarcode(cards, value);
    selectCard(card);
    setScanText('');
    setScanFeedback(card ? `Kart bulundu: ${card.code} · ${card.name}` : '');
    setScanError(card ? '' : 'Kayıtlı barkodla eşleşme yok. Stok kodu yalnızca kartta barkod boşsa aranır.');
  };
  const filteredCards = useMemo(() => {
    const needle = normalizeScannerValue(search);
    return needle ? cards.filter((card) => normalizeScannerValue(`${card.code} ${card.name} ${card.barcode ?? ''}`).includes(needle)) : [];
  }, [cards, search]);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMovementError('');
    setMovementFeedback('');
    if (!canEdit) { setMovementError('Bu hesapta stok hareketi kaydetme izni yok.'); return; }
    if (!selected) { setMovementError('Önce bir stok kartı okutun veya arayın.'); return; }
    if (!selectedWarehouse || !Number.isFinite(Number(quantityValue)) || Number(quantityValue) <= 0) { setMovementError('Depo ve sıfırdan büyük miktar girin.'); return; }
    if (movementType === 'transfer' && (!targetWarehouseId || targetWarehouseId === selectedWarehouse)) { setMovementError('Transfer için farklı bir hedef depo seçin.'); return; }
    const unitCost = Number(unitCostValue);
    if (movementType === 'receipt' && (!unitCostValue.trim() || !Number.isFinite(unitCost) || unitCost < 0)) {
      setMovementError('Manuel stok girişi için geçerli birim maliyet girin.');
      return;
    }
    const input: StockMovementInput = {
      stockCardId: selected.id,
      movementType,
      warehouseId: selectedWarehouse,
      targetWarehouseId: movementType === 'transfer' ? targetWarehouseId : null,
      quantity: Number(quantityValue),
      movementDate: new Date().toISOString(),
      notes: notes.trim() || 'Barkod Yönetimi üzerinden manuel stok hareketi',
      ...(movementType === 'receipt' ? { receiptSource: 'manual', unitCost } : {}),
    };
    try {
      await createMovement.mutateAsync({ data: input });
      setMovementFeedback('Manuel stok hareketi kaydedildi. Bu kayıt fatura veya mali belge değildir.');
      setQuantityValue('1'); setNotes('');
      await Promise.all([query.invalidateQueries({ queryKey: getGetStockMovementsQueryKey() }), query.invalidateQueries({ queryKey: getGetStockBalancesQueryKey() })]);
    } catch (reason) { setMovementError(reason instanceof Error ? reason.message : 'Hareket kaydedilemedi.'); }
  };
  if (cardsQuery.isLoading || warehousesQuery.isLoading || balancesQuery.isLoading) return <LoadingRows />;
  if (cardsQuery.isError || warehousesQuery.isError || balancesQuery.isError) return <ErrorMessage retry={() => { void cardsQuery.refetch(); void warehousesQuery.refetch(); void balancesQuery.refetch(); }} />;
  return <div>
    <PageHeading eyebrow="Canlı okutma · klavye tipi okuyucu" title="Barkod okut" description="Okuyucuyu kullanın ya da barkodu elle girin. Tam eşleşme önce kayıtlı barkodlarda aranır." />
    <div className="grid gap-5 xl:grid-cols-[1fr_390px]">
      <div className="space-y-4">
        <section className={`${panel} overflow-hidden`}><div className="bg-sidebar px-5 py-5 text-sidebar-foreground sm:px-7"><div className="flex items-center gap-2 text-xs font-semibold text-sidebar-primary"><span className="scan-pulse size-2 rounded-full bg-sidebar-primary" /> OKUTMA BEKLENİYOR</div><div className="mt-4 flex items-center gap-3"><ScanLine className="hidden size-8 text-sidebar-primary sm:block" /><h2 className="text-2xl font-extrabold tracking-tight">Barkodu tarayın</h2></div><p className="mt-2 max-w-xl text-sm leading-6 text-sidebar-foreground/65">Fiziksel tarayıcı giriş alanına otomatik yazar. Okutma sonunda Enter gönderir.</p></div>
          <form className="flex flex-col gap-2 p-4 sm:flex-row sm:p-5" onSubmit={(event) => { event.preventDefault(); resolve(scanText); }}><label className="sr-only" htmlFor="scanner-input">Barkod</label><div className="relative flex-1"><Barcode className="absolute left-3 top-3 size-4 text-muted-foreground" /><input id="scanner-input" autoFocus autoComplete="off" value={scanText} onChange={(event) => setScanText(event.target.value)} placeholder="Barkodu okutun veya yazın…" className={`${inputClass} h-12 pl-10 mono text-base`} data-testid="input-scanner-barcode" /></div><button className={`${buttonClass} h-12 px-6`} type="submit" data-testid="button-resolve-barcode"><Search className="size-4" /> Bul</button></form>
          {scanFeedback && <p className="mx-5 mb-4 rounded-md bg-emerald-50 p-3 text-sm font-semibold text-emerald-800" role="status" data-testid="status-scanner-success">{scanFeedback}</p>}
          {scanError && <p className="mx-5 mb-4 rounded-md bg-rose-50 p-3 text-sm text-rose-800" role="alert" data-testid="status-scanner-error">{scanError}</p>}
        </section>
        <section className={`${panel} p-5 sm:p-6`}><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">Seçili stok kartı</p><h2 className="mt-2 text-xl font-extrabold" data-testid="text-scanner-selected-card">{selected ? selected.name : 'Henüz kart seçilmedi'}</h2>{selected && <p className="mono mt-1 text-xs text-muted-foreground">{selected.code} <span className="px-1">/</span> {selected.barcode?.trim() || 'Barkod kaydı yok'} <span className="px-1">/</span> {selected.mainUnit}</p>}</div>{selected && <button type="button" className={secondaryButton} onClick={() => selectCard(null)} data-testid="button-clear-selected-card">Seçimi kaldır</button>}</div>
          {!selected ? <div className="mt-4"><label className="mb-2 block text-xs font-bold" htmlFor="card-search">Stok kartında ara</label><div className="relative"><Search className="absolute left-3 top-3 size-4 text-muted-foreground" /><input id="card-search" value={search} onChange={(event) => setSearch(event.target.value)} className={`${inputClass} pl-9`} placeholder="Kod, ad veya barkod…" data-testid="input-scanner-search" /></div>{search && <div className="mt-2 max-h-56 overflow-auto rounded-lg border border-border">{filteredCards.map((card) => <button key={card.id} className="flex w-full items-center justify-between border-b border-border px-3 py-2.5 text-left last:border-0 hover:bg-muted" onClick={() => { selectCard(card); setSearch(''); }} data-testid={`button-select-scanner-card-${card.id}`}><span className="min-w-0"><span className="block truncate text-sm font-semibold">{card.name}</span><span className="mono text-[10px] text-muted-foreground">{card.code}</span></span><span className="text-xs text-muted-foreground">{card.barcode || 'Barkodsuz'}</span></button>)}</div>}</div> :
            <div className="mt-5 overflow-hidden rounded-lg border border-border"><div className="flex items-center justify-between bg-secondary/60 px-4 py-2.5"><span className="text-xs font-bold">Seçili şubenin depo bakiyeleri</span><span className="mono text-[10px] text-muted-foreground">{currentBalances.length} kayıt</span></div>{currentBalances.length ? currentBalances.map((balance: StockBalance) => <div key={balance.warehouseId} className="flex items-center justify-between border-t border-border px-4 py-3" data-testid={`row-scanner-balance-${balance.warehouseId}`}><span className="text-sm">{balance.warehouseName}</span><span className="mono text-sm font-semibold">{qty(balance.quantity, balance.mainUnit)}</span></div>) : <p className="px-4 py-5 text-sm text-muted-foreground" data-testid="status-no-balance">Bu kart için seçili şubede bakiye kaydı bulunamadı.</p>}</div>}
        </section>
      </div>
      <aside className={`${panel} h-fit p-5 sm:p-6`}><div className="mb-4 flex items-center gap-2"><Activity className="size-4 text-primary" /><h2 className="font-extrabold">Manuel stok hareketi</h2></div><div className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs leading-5 text-amber-950" data-testid="notice-manual-movement">Bu işlem yalnızca stok hareketi oluşturur. Fatura, irsaliye veya mali belge oluşturmaz.</div>
         {!canEdit && <p className="mb-4 rounded-md bg-muted p-3 text-xs leading-5 text-muted-foreground" role="note" data-testid="notice-stock-edit-permission">Bu hesap stok hareketlerini görüntüleyebilir; kayıt eklemek için stok düzenleme izni gerekir.</p>}
         <form className="space-y-4" onSubmit={submit}>
          <fieldset><legend className="mb-2 text-xs font-bold">Hareket türü</legend><div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">{(['receipt', 'issue', 'transfer'] as const).map((type) => <button key={type} type="button" onClick={() => setMovementType(type)} className={`min-h-9 rounded-md text-[11px] font-bold ${movementType === type ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground'}`} data-testid={`button-movement-type-${type}`}>{type === 'receipt' ? 'Giriş' : type === 'issue' ? 'Çıkış' : 'Transfer'}</button>)}</div></fieldset>
           {movementType === 'receipt' && <div className="space-y-3 rounded-md border border-border bg-muted/30 p-3">
             <p className="text-xs font-semibold">Giriş kaynağı: Manuel stok girişi</p>
             <label className="block text-xs font-bold">Birim maliyet<input type="number" min="0" step="any" value={unitCostValue} onChange={(event) => setUnitCostValue(event.target.value)} className={`${inputClass} mono mt-1.5`} data-testid="input-movement-unit-cost" /><span className="mt-1 block text-[10px] font-normal text-muted-foreground">Stok kartındaki alış fiyatı varsayılan gelir. Fatura bağlantılı mal kabul için Mal Kabul ekranını kullanın.</span></label>
           </div>}
          <label className="block text-xs font-bold">Kaynak depo<select value={selectedWarehouse} onChange={(event) => setWarehouseId(event.target.value)} className={`${inputClass} mt-1.5`} data-testid="select-movement-warehouse"><option value="">Depo seçin</option>{warehouses.map((warehouse: Warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}</select></label>
          {movementType === 'transfer' && <label className="block text-xs font-bold">Hedef depo<select value={targetWarehouseId} onChange={(event) => setTargetWarehouseId(event.target.value)} className={`${inputClass} mt-1.5`} data-testid="select-movement-target-warehouse"><option value="">Depo seçin</option>{warehouses.filter((warehouse) => warehouse.id !== selectedWarehouse).map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}</select></label>}
          <label className="block text-xs font-bold">Miktar<input type="number" min="0.0001" step="any" value={quantityValue} onChange={(event) => setQuantityValue(event.target.value)} className={`${inputClass} mono mt-1.5`} data-testid="input-movement-quantity" /></label>
          <label className="block text-xs font-bold">Açıklama <span className="font-normal text-muted-foreground">(isteğe bağlı)</span><textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} className={`${inputClass} mt-1.5 h-auto py-2`} placeholder="Manuel işlem notu" data-testid="input-movement-notes" /></label>
           {movementError && <p className="text-xs text-rose-700" role="alert" data-testid="status-movement-error">{movementError}</p>}{movementFeedback && <p className="text-xs leading-5 text-emerald-800" role="status" data-testid="status-movement-success">{movementFeedback}</p>}
           <button disabled={!canEdit || createMovement.isPending || !selected || !warehouses.length} className={`${buttonClass} w-full`} data-testid="button-submit-movement">{createMovement.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />} Manuel hareket kaydet</button>
        </form>
      </aside>
    </div>
  </div>;
}

function StockCardsPage() {
  const organizationQuery = useGetOrganizationContext();
  const canEdit = canAccessStock(organizationQuery.data, 'edit');
  const [search, setSearch] = useState('');
  const cardsQuery = useGetStockCards({ search: search || undefined });
  const mutation = useUpdateStockCard();
  const query = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [barcodeValue, setBarcodeValue] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const cards = cardsQuery.data ?? [];
  const save = async (card: StockCard) => {
    setError(''); setMessage('');
    try {
      await mutation.mutateAsync({ id: card.id, data: { barcode: barcodeValue.trim() || null } });
      setEditing(null); setMessage(`${card.code} için barkod kaydedildi.`);
      await query.invalidateQueries({ queryKey: getGetStockCardsQueryKey() });
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Barkod kaydedilemedi.'); }
  };
  return <div><PageHeading eyebrow="Mevcut stok kartları" title="Barkod envanteri" description="Kartların tek kayıtlı barkodunu gözden geçirin. Eksik barkodlar yalnızca elle girilir; sistem kod üretmez." action={<span className="rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold" data-testid="text-stock-card-count">{cards.length} sonuç</span>} />
    <section className={`${panel} overflow-hidden`}>
      <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between"><div className="relative w-full sm:max-w-md"><Search className="absolute left-3 top-3 size-4 text-muted-foreground" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${inputClass} pl-9`} placeholder="Kod, ürün adı veya barkod ara…" aria-label="Stok kartı ara" data-testid="input-stock-card-search" /></div><div className="flex gap-2 text-xs"><StatusChip tone="good">{cards.filter((card) => card.barcode?.trim()).length} kayıtlı</StatusChip><StatusChip tone="warning">{cards.filter((card) => !card.barcode?.trim()).length} eksik</StatusChip></div></div>
      {message && <p className="mx-4 mt-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800" role="status" data-testid="status-barcode-save-success">{message}</p>}
      {error && <p className="mx-4 mt-4 rounded-md bg-rose-50 p-3 text-sm text-rose-800" role="alert" data-testid="status-barcode-save-error">{error}</p>}
      {cardsQuery.isLoading ? <LoadingRows /> : cardsQuery.isError ? <div className="p-4"><ErrorMessage retry={() => void cardsQuery.refetch()} /></div> : !cards.length ? <EmptyState title={search ? 'Eşleşen kart yok' : 'Stok kartı yok'} detail="Bu görünüm mevcut şirket stok kartlarını gösterir; burada yeni kart oluşturulmaz." /> :
        <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left"><thead className="bg-muted/60 text-[10px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-5 py-3">Stok kartı</th><th className="px-5 py-3">Barkod</th><th className="px-5 py-3">Birim</th><th className="px-5 py-3">Durum</th><th className="px-5 py-3 text-right">İşlem</th></tr></thead><tbody className="divide-y divide-border">{cards.map((card) => <tr key={card.id} className="hover:bg-secondary/25" data-testid={`row-stock-card-${card.id}`}><td className="px-5 py-3.5"><p className="text-sm font-bold">{card.name}</p><p className="mono mt-1 text-[10px] text-muted-foreground">{card.code}</p></td><td className="px-5 py-3.5">{editing === card.id ? <input autoFocus value={barcodeValue} onChange={(event) => setBarcodeValue(event.target.value)} className={`${inputClass} mono max-w-xs`} aria-label={`${card.name} barkodu`} placeholder="Mevcut barkodu elle girin" data-testid={`input-edit-barcode-${card.id}`} /> : <span className={`mono text-sm ${card.barcode?.trim() ? '' : 'text-amber-800'}`} data-testid={`text-barcode-${card.id}`}>{card.barcode?.trim() || 'Eksik barkod'}</span>}</td><td className="px-5 py-3.5 text-sm">{card.mainUnit}</td><td className="px-5 py-3.5">{card.barcode?.trim() ? <StatusChip tone="good">Kayıtlı</StatusChip> : <StatusChip tone="warning">Eksik</StatusChip>}</td><td className="px-5 py-3.5 text-right">{!canEdit ? <span className="text-xs text-muted-foreground">Görüntüleme</span> : editing === card.id ? <div className="inline-flex gap-2"><button className="text-xs font-bold text-muted-foreground" onClick={() => setEditing(null)} data-testid={`button-cancel-barcode-${card.id}`}>Vazgeç</button><button disabled={mutation.isPending} className="rounded-md bg-primary px-3 py-2 text-xs font-bold text-primary-foreground" onClick={() => void save(card)} data-testid={`button-save-barcode-${card.id}`}>{mutation.isPending ? 'Kaydediliyor…' : 'Kaydet'}</button></div> : <button className={secondaryButton} onClick={() => { setEditing(card.id); setBarcodeValue(card.barcode ?? ''); setError(''); setMessage(''); }} data-testid={`button-edit-barcode-${card.id}`}>{card.barcode?.trim() ? 'Düzenle' : 'Barkod gir'}</button>}</td></tr>)}</tbody></table></div>}
      <div className="border-t border-border px-5 py-3 text-[11px] leading-5 text-muted-foreground" data-testid="note-single-barcode">Her stok kartında tek bir barkod alanı kullanılır. Kayıtlı barkodlar değiştirilmedikçe aynen korunur.</div>
    </section>
  </div>;
}

function LabelsPage() {
  const cardsQuery = useGetStockCards();
  const cards = cardsQuery.data ?? [];
  const available = cards.filter((card) => card.barcode?.trim());
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [printedNotice, setPrintedNotice] = useState('');
  const visible = available.filter((card) => normalizeScannerValue(`${card.code} ${card.name} ${card.barcode}`).includes(normalizeScannerValue(search)));
  const toggle = (id: string) => setSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  const print = () => {
    if (!selected.length) return;
    setPrintedNotice(`${selected.length} mevcut barkod için yazdırma penceresi açıldı.`);
    window.setTimeout(() => window.print(), 80);
  };
  return <div><PageHeading eyebrow="Code 128 · yalnızca kayıtlı değer" title="Etiket basımı" description="Seçilen stok kartlarının mevcut barkodları etiketlenir. Eksik barkod hiçbir zaman otomatik üretilmez." action={<button className={buttonClass} onClick={print} disabled={!selected.length} data-testid="button-print-labels"><Printer className="size-4" /> Etiketleri yazdır <span className="rounded bg-white/20 px-1.5 py-0.5">{selected.length}</span></button>} />
    {printedNotice && <p className="mb-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800 no-print" role="status" data-testid="status-print-notice">{printedNotice}</p>}
    <div className="grid items-start gap-5 xl:grid-cols-[1fr_350px]">
      <section className={`${panel} overflow-hidden no-print`}><div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between"><div className="relative flex-1 sm:max-w-md"><Search className="absolute left-3 top-3 size-4 text-muted-foreground" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${inputClass} pl-9`} placeholder="Barkodlu kartları ara…" data-testid="input-label-search" /></div><div className="flex gap-2"><button className="text-xs font-bold text-primary" onClick={() => setSelected(visible.map((card) => card.id))} data-testid="button-select-visible-labels">Görünenleri seç</button><button className="text-xs font-bold text-muted-foreground" onClick={() => setSelected([])} data-testid="button-clear-label-selection">Temizle</button></div></div>
        {cardsQuery.isLoading ? <LoadingRows /> : cardsQuery.isError ? <div className="p-4"><ErrorMessage retry={() => void cardsQuery.refetch()} /></div> : !available.length ? <EmptyState title="Yazdırılabilir barkod yok" detail={`${cards.length - available.length} stok kartında barkod alanı boş. Barkodu stok kartına manuel ekleyin; burada kod oluşturulmaz.`} /> : <div className="divide-y divide-border">{visible.map((card) => <label key={card.id} className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-muted/50" data-testid={`label-select-row-${card.id}`}><input type="checkbox" checked={selected.includes(card.id)} onChange={() => toggle(card.id)} className="size-4 accent-primary" aria-label={`${card.name} etiketini seç`} data-testid={`checkbox-label-${card.id}`} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{card.name}</p><p className="mono mt-1 text-[10px] text-muted-foreground">{card.code} · {card.mainUnit}</p></div><span className="mono text-xs">{card.barcode}</span></label>)}</div>}
        <div className="border-t border-border p-4 text-xs text-muted-foreground" data-testid="text-missing-label-count">{cards.length - available.length} kartta kayıtlı barkod yok; bu kartlar basıma dahil edilmez.</div>
      </section>
      <aside className={`${panel} p-5 no-print`}><p className="mono text-[10px] font-bold uppercase tracking-[.17em] text-primary">Baskı önizleme</p><h2 className="mt-2 text-lg font-extrabold">Etiket sayfası</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Standart yazdırma penceresi açılır. Kâğıt ve ölçek ayarını yazıcı iletişim kutusunda seçin.</p><div className="mt-5 flex items-center justify-between border-y border-border py-3 text-xs"><span>Seçilen etiketler</span><strong className="mono">{selected.length}</strong></div><div className="mt-4 space-y-2 text-[11px] text-muted-foreground"><p className="flex items-center gap-2"><Check className="size-3 text-primary" /> Code 128</p><p className="flex items-center gap-2"><Check className="size-3 text-primary" /> Mevcut kayıtlı barkod</p><p className="flex items-center gap-2"><Check className="size-3 text-primary" /> Stok kodu, ürün adı ve birim</p></div></aside>
    </div>
    <div className="print-only print-area"><h1 style={{ fontFamily: 'sans-serif', margin: '0 0 16px' }}>FVYS · Stok etiketleri</h1><div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>{cards.filter((card) => selected.includes(card.id) && card.barcode?.trim()).map((card) => <article key={card.id} style={{ border: '1px solid #9aa5ab', padding: '8px', breakInside: 'avoid', fontFamily: 'sans-serif' }}><strong style={{ display: 'block', fontSize: '12px' }}>{card.name}</strong><small>{card.code} · {card.mainUnit}</small><BarcodeArt value={card.barcode!} /><div style={{ textAlign: 'center', fontFamily: 'monospace', fontSize: '11px' }}>{card.barcode}</div></article>)}</div></div>
  </div>;
}

type CountLine = { card: StockCard; counted: string; traceAllocations?: StockMovementTraceInput[] };
function CountPage() {
  const organizationQuery = useGetOrganizationContext();
  const canEdit = canAccessStock(organizationQuery.data, 'edit');
  const cardsQuery = useGetStockCards();
  const warehousesQuery = useGetWarehouses();
  const balancesQuery = useGetStockBalances();
  const countsQuery = useGetStockCounts();
  const createCount = useCreateStockCount();
  const query = useQueryClient();
  const cards = cardsQuery.data ?? [];
  const warehouses = warehousesQuery.data ?? [];
  const balances = balancesQuery.data ?? [];
  const [warehouseId, setWarehouseId] = useState('');
  const [scanText, setScanText] = useState('');
  const [traceCard, setTraceCard] = useState<StockCard | null>(null);
  const [traceIdentifier, setTraceIdentifier] = useState('');
  const [traceQuantity, setTraceQuantity] = useState('1');
  const [lines, setLines] = useState<CountLine[]>([]);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const activeWarehouse = warehouseId || warehouses[0]?.id || '';
  const expectedFor = (stockCardId: string) => balances.find((balance) => balance.stockCardId === stockCardId && balance.warehouseId === activeWarehouse)?.quantity ?? 0;
  const countedFor = (line: CountLine) => line.traceAllocations
    ? line.traceAllocations.reduce((sum, trace) => sum + trace.quantity, 0)
    : Number(line.counted || 0);
  const scan = (value: string) => {
    const card = matchStockCardByBarcode(cards, value);
    setScanText('');
    if (!card) { setError('Barkod eşleşmedi. Boş barkodlu kartlarda yalnızca stok kodu yedek eşleşme olarak aranır.'); return; }
    setError(''); setSuccess('');
    const tracked = card.trackingMode === 'lot' || card.trackingMode === 'serial';
    setLines((current) => current.some((line) => line.card.id === card.id)
      ? current
      : [...current, { card, counted: '0', ...(tracked ? { traceAllocations: [] } : {}) }]);
    if (tracked) {
      setTraceCard(card);
      setTraceIdentifier('');
      setTraceQuantity('1');
    }
  };
  const addTrace = () => {
    if (!traceCard) return;
    const identifier = traceIdentifier.trim();
    const quantity = traceCard.trackingMode === 'serial' ? 1 : Number(traceQuantity);
    if (!identifier || !Number.isFinite(quantity) || quantity <= 0) {
      setError('Lot/seri kimliği ve sıfırdan büyük miktar girin.');
      return;
    }
    const currentLine = lines.find((line) => line.card.id === traceCard.id);
    if (currentLine?.traceAllocations?.some((trace) => trace.identifier === identifier)) {
      setError('Bu lot/seri kimliği sayım listesine zaten eklendi.');
      return;
    }
    setLines((current) => current.map((line) => line.card.id === traceCard.id
      ? { ...line, traceAllocations: [...(line.traceAllocations ?? []), { identifier, quantity }] }
      : line));
    setTraceIdentifier('');
    setTraceQuantity('1');
    setError('');
  };
  const changeCount = (id: string, value: string) => setLines((current) => current.map((line) => line.card.id === id ? { ...line, counted: value } : line));
  const submit = async () => {
    setError(''); setSuccess('');
    if (!canEdit) { setError('Bu hesapta stok sayımı kaydetme izni yok.'); return; }
    if (!activeWarehouse || !lines.length) { setError('Sayım göndermek için depo seçin ve en az bir ürün okutun.'); return; }
    if (lines.some((line) => !Number.isFinite(countedFor(line)) || countedFor(line) < 0)) { setError('Sayım miktarları sıfır veya daha büyük sayı olmalıdır.'); return; }
    const data: StockCountInput = { warehouseId: activeWarehouse, countDate: new Date().toISOString(), notes: notes.trim() || 'Barkod Yönetimi üzerinden sayım', items: lines.map((line) => ({ stockCardId: line.card.id, countedQuantity: countedFor(line), expectedSystemQuantity: expectedFor(line.card.id), ...(line.traceAllocations ? { traceAllocations: line.traceAllocations } : {}) })) };
    try {
      await createCount.mutateAsync({ data });
      setSuccess(`Sayım kaydedildi (${lines.length} ürün).`);
      setLines([]); setNotes('');
      await Promise.all([query.invalidateQueries({ queryKey: getGetStockCountsQueryKey() }), query.invalidateQueries({ queryKey: getGetStockBalancesQueryKey() }), query.invalidateQueries({ queryKey: getGetStockMovementsQueryKey() })]);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Sayım kaydedilemedi.'); }
  };
  if (cardsQuery.isLoading || warehousesQuery.isLoading || balancesQuery.isLoading || countsQuery.isLoading) return <LoadingRows />;
  const hasError = cardsQuery.isError || warehousesQuery.isError || balancesQuery.isError || countsQuery.isError;
  if (hasError) return <ErrorMessage retry={() => { void cardsQuery.refetch(); void warehousesQuery.refetch(); void balancesQuery.refetch(); void countsQuery.refetch(); }} />;
  return <div><PageHeading eyebrow="Depo sayımı" title="Saha sayımı" description="Okutulan kartlar depo bakiyesiyle eşleşir. Tamamlanınca satırlar tek bir stok sayımı kaydında gönderilir." action={<span className="rounded-md border border-border bg-card px-3 py-2 text-xs" data-testid="text-count-history-total">{(countsQuery.data ?? []).length} önceki sayım</span>} />
       <section className={`${panel} mb-5 grid gap-4 p-4 md:grid-cols-[1fr_1.4fr] md:p-5`}><label className="block text-xs font-bold">Sayım deposu<select value={activeWarehouse} onChange={(event) => { setWarehouseId(event.target.value); setLines([]); setTraceCard(null); setSuccess(''); }} className={`${inputClass} mt-1.5`} data-testid="select-count-warehouse"><option value="">Depo seçin</option>{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}</select></label><div><label className="mb-1.5 block text-xs font-bold" htmlFor="count-barcode">Barkod okutun veya stok kodu girin</label><form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); scan(scanText); }}><input id="count-barcode" value={scanText} onChange={(event) => setScanText(event.target.value)} className={`${inputClass} mono flex-1`} placeholder="Okut ve Enter'a bas…" data-testid="input-count-scanner" /><button className={buttonClass} type="submit" data-testid="button-count-add-scan"><ScanLine className="size-4" /> Ekle</button></form></div></section>
     {traceCard && <section className={`${panel} mb-5 border-primary/30 p-4`} data-testid="section-count-trace"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold text-primary">{traceCard.trackingMode === 'serial' ? 'Seri takibi' : 'Lot takibi'}</p><h2 className="mt-1 font-extrabold">{traceCard.name}</h2><p className="mono mt-1 text-[10px] text-muted-foreground">{traceCard.code} · Ürün barkodu bulundu; şimdi lot/seri kimliğini okutun veya yazın.</p></div><button type="button" className={secondaryButton} onClick={() => setTraceCard(null)} data-testid="button-close-trace-entry">Kapat</button></div><div className="mt-4 grid gap-3 sm:grid-cols-[1fr_160px_auto] sm:items-end"><label className="block text-xs font-bold" htmlFor="count-trace-identifier">Lot / seri kimliği<input id="count-trace-identifier" autoFocus value={traceIdentifier} onChange={(event) => setTraceIdentifier(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addTrace(); } }} className={`${inputClass} mono mt-1.5`} placeholder="Barkod okuyucu ile okutun" data-testid="input-count-trace-identifier" /></label>{traceCard.trackingMode === 'lot' ? <label className="block text-xs font-bold">Miktar<input type="number" min="0.0001" step="any" value={traceQuantity} onChange={(event) => setTraceQuantity(event.target.value)} className={`${inputClass} mono mt-1.5`} data-testid="input-count-trace-quantity" /></label> : <div className="rounded-md border border-border bg-muted/40 px-3 py-2.5 text-xs" data-testid="text-serial-count-unit">Seri başına 1 adet</div>}<button type="button" className={buttonClass} onClick={addTrace} data-testid="button-add-count-trace"><Check className="size-4" /> Kimliği ekle</button></div></section>}
    {error && <p className="mb-4 rounded-md bg-rose-50 p-3 text-sm text-rose-800" role="alert" data-testid="status-count-error">{error}</p>}{success && <p className="mb-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800" role="status" data-testid="status-count-success">{success}</p>}
    <section className={`${panel} overflow-hidden`}><div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4"><div><h2 className="font-extrabold">Sayım satırları</h2><p className="mt-1 text-xs text-muted-foreground">Beklenen miktar depo bakiyesinden gelir.</p></div><StatusChip>{lines.length} ürün</StatusChip></div>
       {!lines.length ? <EmptyState title="Sayım satırı bekliyor" detail="Depoyu seçin, barkodu okutun ve sahadaki miktarı girin. Bu ekran örnek sayım verisi içermez." /> : <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left"><thead className="bg-muted/50 text-[10px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-5 py-3">Ürün</th><th className="px-5 py-3 text-right">Beklenen</th><th className="px-5 py-3 text-right">Sayılan</th><th className="px-5 py-3 text-right">Fark</th><th className="px-5 py-3 text-right">İşlem</th></tr></thead><tbody className="divide-y divide-border">{lines.map((line) => { const expected = expectedFor(line.card.id); const counted = countedFor(line); return <tr key={line.card.id} data-testid={`row-count-line-${line.card.id}`}><td className="px-5 py-3"><p className="text-sm font-bold">{line.card.name}</p><p className="mono mt-1 text-[10px] text-muted-foreground">{line.card.code} · {line.card.mainUnit}</p>{line.traceAllocations && <div className="mt-2 flex flex-wrap gap-1">{line.traceAllocations.length ? line.traceAllocations.map((trace) => <span key={trace.identifier} className="rounded bg-muted px-2 py-1 text-[10px]">{trace.identifier} · {qty(trace.quantity)}</span>) : <span className="text-[10px] text-muted-foreground">Henüz lot/seri kimliği eklenmedi</span>}</div>}</td><td className="mono px-5 py-3 text-right text-sm">{qty(expected, line.card.mainUnit)}</td><td className="px-5 py-3 text-right">{line.traceAllocations ? <span className="mono text-sm font-semibold" data-testid={`text-count-quantity-${line.card.id}`}>{qty(counted, line.card.mainUnit)}</span> : <input type="number" min="0" step="any" value={line.counted} onChange={(event) => changeCount(line.card.id, event.target.value)} className={`${inputClass} ml-auto w-28 text-right mono`} aria-label={`${line.card.name} sayılan miktar`} data-testid={`input-count-quantity-${line.card.id}`} />}</td><td className={`mono px-5 py-3 text-right text-sm font-bold ${counted - expected < 0 ? 'text-rose-700' : counted - expected > 0 ? 'text-emerald-700' : ''}`} data-testid={`text-count-variance-${line.card.id}`}>{qty(counted - expected, line.card.mainUnit)}</td><td className="px-5 py-3 text-right"><button className="text-xs font-semibold text-muted-foreground hover:text-destructive" onClick={() => setLines((current) => current.filter((item) => item.card.id !== line.card.id))} data-testid={`button-remove-count-line-${line.card.id}`}>Kaldır</button></td></tr>; })}</tbody></table></div>}
      {lines.length > 0 && <div className="grid gap-4 border-t border-border p-4 md:grid-cols-[1fr_auto] md:items-end md:p-5"><label className="block text-xs font-bold">Sayım notu <span className="font-normal text-muted-foreground">(isteğe bağlı)</span><textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} className={`${inputClass} mt-1.5 h-auto py-2`} placeholder="Sayım hakkında not" data-testid="input-count-notes" /></label><button className={buttonClass} onClick={() => void submit()} disabled={!canEdit || createCount.isPending} data-testid="button-submit-count">{createCount.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <ClipboardCheck className="size-4" />} Sayımı gönder</button></div>}
    </section>
  </div>;
}

function MovementsPage() {
  const [search, setSearch] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const cardsQuery = useGetStockCards();
  const movementsQuery = useGetStockMovements({ warehouseId: warehouseId || undefined });
  const warehousesQuery = useGetWarehouses();
  const movements = movementsQuery.data ?? [];
  const cards = cardsQuery.data ?? [];
  const warehouses = warehousesQuery.data ?? [];
  const needle = normalizeScannerValue(search);
  const visible = [...movements].filter((movement) => {
    const card = cards.find((item) => item.id === movement.stockCardId);
    return !needle || normalizeScannerValue(`${card?.code ?? ''} ${card?.name ?? ''} ${card?.barcode ?? ''} ${movement.notes ?? ''} ${movement.movementType}`).includes(needle);
  }).sort((a, b) => new Date(b.movementDate).getTime() - new Date(a.movementDate).getTime());
  const query = useQueryClient();
  if (cardsQuery.isLoading || movementsQuery.isLoading || warehousesQuery.isLoading) return <LoadingRows />;
  if (cardsQuery.isError || movementsQuery.isError || warehousesQuery.isError) return <ErrorMessage retry={() => { void cardsQuery.refetch(); void movementsQuery.refetch(); void warehousesQuery.refetch(); }} />;
  return <div><PageHeading eyebrow="Stok hareketleri" title="Hareket geçmişi" description="Giriş, çıkış, transfer ve sayım kaynaklı kayıtlar. Manuel hareketler ayrıca işaretlenir." action={<button className={secondaryButton} onClick={() => void query.invalidateQueries({ queryKey: getGetStockMovementsQueryKey() })} data-testid="button-refresh-movements"><RefreshCw className="size-4" /> Yenile</button>} />
    <section className={`${panel} overflow-hidden`}><div className="flex flex-col gap-3 border-b border-border p-4 md:flex-row md:items-center"><div className="relative flex-1"><Search className="absolute left-3 top-3 size-4 text-muted-foreground" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${inputClass} pl-9`} placeholder="Stok kodu, ürün, barkod veya not…" data-testid="input-movement-search" /></div><select value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)} className={`${inputClass} md:w-64`} aria-label="Depoya göre filtrele" data-testid="select-movement-filter-warehouse"><option value="">Tüm depolar</option>{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}</select></div>
      {!visible.length ? <EmptyState title={search || warehouseId ? 'Filtreye uygun hareket yok' : 'Hareket kaydı bulunamadı'} detail={search || warehouseId ? 'Arama ya da depo filtresini değiştirin.' : 'Şirket API’sinde henüz görüntülenecek stok hareketi yok.'} /> : <div className="overflow-x-auto"><table className="w-full min-w-[880px] text-left"><thead className="bg-muted/50 text-[10px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-5 py-3">Tarih / tür</th><th className="px-5 py-3">Stok kartı</th><th className="px-5 py-3">Kaynak depo</th><th className="px-5 py-3">Hedef depo</th><th className="px-5 py-3 text-right">Miktar</th><th className="px-5 py-3">Kaynak</th></tr></thead><tbody className="divide-y divide-border">{visible.map((movement) => { const card = cards.find((item) => item.id === movement.stockCardId); const source = warehouses.find((item) => item.id === movement.warehouseId); const target = warehouses.find((item) => item.id === movement.targetWarehouseId); return <tr key={movement.id} className="hover:bg-muted/25" data-testid={`row-movement-${movement.id}`}><td className="px-5 py-3"><p className="text-xs font-semibold">{fmtDate(movement.movementDate)}</p><MovementBadge movement={movement} /></td><td className="px-5 py-3"><p className="text-sm font-bold">{card?.name ?? movement.stockCardId}</p><p className="mono mt-1 text-[10px] text-muted-foreground">{card?.code ?? 'Stok kartı'}</p></td><td className="px-5 py-3 text-sm">{source?.name ?? movement.warehouseId}</td><td className="px-5 py-3 text-sm">{target?.name ?? (movement.targetWarehouseId ? movement.targetWarehouseId : '—')}</td><td className="mono px-5 py-3 text-right text-sm font-semibold">{qty(movement.quantity, card?.mainUnit)}</td><td className="px-5 py-3">{movement.receiptSource === 'manual' ? <StatusChip tone="warning">Manuel</StatusChip> : <span className="text-xs text-muted-foreground">{movement.receiptSource ?? '—'}</span>}{movement.notes && <p className="mt-1 max-w-48 truncate text-[10px] text-muted-foreground" title={movement.notes}>{movement.notes}</p>}</td></tr>; })}</tbody></table></div>}
      <div className="border-t border-border px-5 py-3 text-[11px] text-muted-foreground" data-testid="text-movement-results">{visible.length} hareket gösteriliyor</div>
    </section>
  </div>;
}

export default App;
