import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ClerkProvider, SignIn, useAuth, useClerk } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import {
  Activity, ArrowDownLeft, ArrowUpRight, BookOpen, Boxes, Building2, CalendarDays, Check, ChevronDown,
  CircleAlert, ClipboardList, Factory, FileBarChart, FileCheck2, FilePlus2, FileText, Landmark, Layers3,
  LayoutDashboard, Menu, PackageCheck, PanelLeftClose, PanelLeftOpen, Pencil, Plus, RefreshCw, Search, Settings2, ShieldCheck, SlidersHorizontal,
  Trash2, Truck, UsersRound, WalletCards, Workflow, X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Link, Redirect, Route, Router as WouterRouter, Switch, useLocation } from 'wouter';
import {
  getGetAccountingWorkspaceQueryKey, useCreateAccountingCashAccount, useCreateAccountingChartAccount,
  useCreateAccountingElectronicDocument, useCreateAccountingPostingRule, useCreateAccountingReferenceCatalog,
  getGetProjectAdminSettingsQueryKey, useCreateAccountingResponsibilityCenter, useCreateAccountingVoucher,
  useDeleteAccountingCashAccount, useDeleteAccountingReferenceCatalog, useDeleteAccountingResponsibilityCenter,
  useGetAccountingWorkspace, useGetProjectAdminSettings,
  usePostAccountingVoucher, useUpdateAccountingCashAccount, useUpdateAccountingChartAccount,
  useUpdateAccountingPostingRule, useUpdateAccountingReferenceCatalog, useUpdateAccountingResponsibilityCenter,
} from '@workspace/api-client-react';
import type {
  AccountingCashAccountInput, AccountingChartAccount, AccountingChartAccountInput, AccountingWorkspace,
  AccountingChartAccountUpdate, AccountingElectronicDocumentInput, AccountingPostingRuleInput,
  AccountingReferenceCatalogInput, AccountingResponsibilityCenterInput, AccountingVoucherInput, ProjectAdminSettings,
  AccountingCashAccountUpdate, AccountingReferenceCatalogUpdate, AccountingResponsibilityCenterUpdate,
} from '@workspace/api-client-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { FinancialOverview } from '@/components/financial-overview';
import { WorkspaceContext } from '@/components/workspace-context';
import { AccountingQuickAccess } from '@/components/accounting-quick-access';
import { SupportContactEdgeMenu } from '../../uretim-yonetimi/src/components/support-contact-edge-menu';
import { supportWhatsappUrl } from '../../uretim-yonetimi/src/components/support-contact-config';
import { PartnersPage } from '@/pages/partners';
import { SalesInvoicesPage } from '@/pages/sales-invoices';
import {
  PurchaseDeliveryNotesPage,
  PurchaseInvoiceReferencesPage,
  SalesDeliveryNotesPage,
} from '@/pages/document-registers';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  sourceTypeLabel,
  useAccountingSourceReferences,
} from '@/lib/accounting-source-references';
import NotFound from '@/pages/not-found';
import { displayedDatabaseEnvironment } from '../../uretim-yonetimi/src/lib/database-environment';

const queryClient = new QueryClient();
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const clerkPubKey = publishableKeyFromHost(window.location.hostname, import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const clerkAppearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: { logoPlacement: 'inside' as const, logoLinkUrl: basePath || '/', logoImageUrl: `${window.location.origin}${basePath}/logo.svg` },
  variables: { colorPrimary: '#087EAF', colorForeground: '#172A42', colorMutedForeground: '#61728A', colorDanger: '#B8322A', colorBackground: '#FFFDF8', colorInput: '#F5F8FB', colorInputForeground: '#172A42', colorNeutral: '#D8E2EC', fontFamily: 'DM Sans', borderRadius: '0.7rem' },
  elements: { card: '!shadow-none !border-0 !bg-transparent', headerTitle: 'font-semibold text-[#24384b]', headerSubtitle: 'text-slate-500', formFieldLabel: 'text-[#24384b] font-semibold', footerActionLink: 'text-[#087EAF] font-semibold', formButtonPrimary: 'bg-[#087EAF] hover:bg-[#076C95] text-white' },
};
function navigateClerk(path: string, replace = false) {
  const next = basePath && path.startsWith(basePath) ? path.slice(basePath.length) || '/' : path;
  window.history[replace ? 'replaceState' : 'pushState']({}, '', `${basePath}${next === '/' ? '/' : next}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
}
type AccountingMenuKey = ProjectAdminSettings['accountingNavigationOrder'][number];
type AccountingNavigationItem = { key: AccountingMenuKey; path: string; label: string; icon: LucideIcon; external?: boolean };
type AccountingNavigationGroup = { label: string; items: AccountingNavigationItem[] };

const navGroups: AccountingNavigationGroup[] = [
  { label: 'Özet', items: [{ key: 'accountingOverview', path: '/', label: 'Genel bakış', icon: LayoutDashboard }] },
  { label: 'Satışlar', items: [
    { key: 'accountingSalesInvoices', path: '/sales-invoices', label: 'Satış faturaları', icon: FilePlus2 },
    { key: 'accountingSalesDeliveryNotes', path: '/sales-delivery-notes', label: 'Satış irsaliyeleri', icon: Truck },
    { key: 'accountingElectronicDocuments', path: '/electronic-documents', label: 'E-belge taslakları', icon: FileCheck2 },
  ] },
  { label: 'Alışlar', items: [
    { key: 'accountingPurchaseInvoices', path: '/purchase-invoices', label: 'Alış faturaları', icon: FileText },
    { key: 'accountingPurchaseDeliveryNotes', path: '/purchase-delivery-notes', label: 'Alış irsaliyeleri', icon: Truck },
    { key: 'accountingGoodsReceipts', path: '/receiving', label: 'Mal kabul', icon: Building2, external: true },
  ] },
  { label: 'Cari Hesaplar', items: [
    { key: 'accountingPartners', path: '/partners', label: 'Müşteri / tedarikçi', icon: Building2 },
  ] },
  { label: 'Hesaplar', items: [
    { key: 'accountingChartOfAccounts', path: '/chart-of-accounts', label: 'Hesap planı', icon: BookOpen },
    { key: 'accountingCashBank', path: '/organization', label: 'Kasa / banka ve tanımlar', icon: Landmark },
  ] },
  { label: 'Muhasebe', items: [
    { key: 'accountingPostingRules', path: '/posting-rules', label: 'Muhasebe kuralları', icon: SlidersHorizontal },
    { key: 'accountingVouchers', path: '/vouchers', label: 'Fişler', icon: ClipboardList },
  ] },
];
const navItems = navGroups.flatMap((group) => group.items);
const defaultAccountingNavigationOrder = navItems.map((item) => item.key);
type OrganizationRecord =
  | AccountingWorkspace['responsibilityCenters'][number]
  | AccountingWorkspace['cashAccounts'][number]
  | AccountingWorkspace['referenceCatalogs'][number];
type OrganizationRecordKind = 'center' | 'cash' | 'catalog';
type DeleteTarget = { kind: OrganizationRecordKind; id: string; label: string };
type AccountingDialogState = {
  kind: string;
  record?: AccountingChartAccount | OrganizationRecord;
  rule?: AccountingWorkspace['postingRules'][number];
  deletion?: DeleteTarget;
};
const accountingIconRegistry: Record<string, LucideIcon> = {
  LayoutDashboard,
  ClipboardList,
  CalendarDays,
  Factory,
  Workflow,
  ShieldCheck,
  Truck,
  PackageCheck,
  Settings2,
  UsersRound,
  Boxes,
  FileText,
  Building2,
  FileBarChart,
  BookOpen,
};

function ErrorBoundaryRoute({ children }: { children: ReactNode }) {
  const [path] = useLocation();
  return <ErrorBoundary resetKey={path}>{children}</ErrorBoundary>;
}

function isTargetWithin(container: Element | null, target: EventTarget | null): boolean {
  return Boolean(container && target instanceof Node && container.contains(target));
}

function SignInScreen() {
  return <div className="grid min-h-[100dvh] place-items-center bg-[#f4f0e8] p-5">
    <div className="w-full max-w-[460px] rounded-2xl border border-[#dfd8ca] bg-[#fffdf8] p-7 shadow-xl shadow-[#222f3a]/10">
      <div className="mb-7 flex items-center gap-3"><div className="grid size-10 place-items-center rounded-lg bg-[#24384b] text-[#e4b875]"><BookOpen size={19} /></div><div><p className="font-display text-lg font-extrabold text-[#24384b]">FVYS <span className="text-[#bd8844]">/</span> Muhasebe</p><p className="text-xs text-muted-foreground">Finansal kayıt çalışma alanı</p></div></div>
      <SignIn routing="hash" />
    </div>
  </div>;
}

function AuthGate({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <div className="grid min-h-[100dvh] place-items-center bg-background"><div className="w-52 space-y-3"><div className="h-7 animate-pulse rounded bg-muted" /><div className="h-4 animate-pulse rounded bg-muted" /></div></div>;
  if (!isSignedIn) return <Redirect to="/sign-in" />;
  return <>{children}</>;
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

function AppFrame() {
  const environment = displayedDatabaseEnvironment();
  const liveMode = environment === 'live';
  // Live manual records and balanced manual vouchers are approved; automation stays separately guarded.
  const readOnly = false;
  const [mobileMenu, setMobileMenu] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(() => {
    try { return window.localStorage.getItem('accounting-nav-collapsed') === 'true'; }
    catch { return false; }
  });
  const [navFlyout, setNavFlyout] = useState<string | null>(null);
  const [navFlyoutTop, setNavFlyoutTop] = useState(12);
  const sidebarRef = useRef<HTMLElement>(null);
  const flyoutTriggerRef = useRef<HTMLButtonElement>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);
  const [path] = useLocation();
  const interfaceSettings = useGetProjectAdminSettings({
    query: {
      queryKey: getGetProjectAdminSettingsQueryKey(),
      retry: false,
      staleTime: 60_000,
      refetchOnWindowFocus: true,
    },
  });
  const workspaceQuery = useGetAccountingWorkspace({ query: { enabled: true, queryKey: getGetAccountingWorkspaceQueryKey() } });
  const workspace = workspaceQuery.data as AccountingWorkspace | undefined;
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: getGetAccountingWorkspaceQueryKey() });
  const [dialog, setDialog] = useState<AccountingDialogState | null>(null);
  const [mutationError, setMutationError] = useState('');
  const openDialog = (next: AccountingDialogState) => {
    setDialog(next);
  };
  const createAccount = useCreateAccountingChartAccount();
  const updateAccount = useUpdateAccountingChartAccount();
  const createCenter = useCreateAccountingResponsibilityCenter();
  const updateCenter = useUpdateAccountingResponsibilityCenter();
  const deleteCenter = useDeleteAccountingResponsibilityCenter();
  const createCash = useCreateAccountingCashAccount();
  const updateCash = useUpdateAccountingCashAccount();
  const deleteCash = useDeleteAccountingCashAccount();
  const createRule = useCreateAccountingPostingRule();
  const updateRule = useUpdateAccountingPostingRule();
  const createVoucher = useCreateAccountingVoucher();
  const postVoucher = usePostAccountingVoucher();
  const createDocument = useCreateAccountingElectronicDocument();
  const createCatalog = useCreateAccountingReferenceCatalog();
  const updateCatalog = useUpdateAccountingReferenceCatalog();
  const deleteCatalog = useDeleteAccountingReferenceCatalog();
  const anyPending = createAccount.isPending || updateAccount.isPending ||
    createCenter.isPending || updateCenter.isPending || deleteCenter.isPending ||
    createCash.isPending || updateCash.isPending || deleteCash.isPending ||
    createRule.isPending || updateRule.isPending || createVoucher.isPending ||
    postVoucher.isPending || createDocument.isPending || createCatalog.isPending ||
    updateCatalog.isPending || deleteCatalog.isPending;
  const busy = (mutation: { isPending: boolean }) => mutation.isPending;
  const act = async (operation: () => Promise<unknown>) => {
    setMutationError('');
    try { await operation(); await refresh(); setDialog(null); }
    catch (reason) {
      const apiError = reason as { message?: string; data?: { error?: string } };
      setMutationError(apiError.data?.error ?? apiError.message ?? 'Kayıt tamamlanamadı. Alanları kontrol edip tekrar deneyin.');
    }
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? '').trim();
    const checked = (key: string) => form.get(key) === 'on';
    const current = dialog?.record;
    if (dialog?.kind === 'delete' && dialog.deletion) {
      const { kind, id } = dialog.deletion;
      const remove = kind === 'center'
        ? () => deleteCenter.mutateAsync({ id })
        : kind === 'cash'
          ? () => deleteCash.mutateAsync({ id })
          : () => deleteCatalog.mutateAsync({ id });
      void act(remove);
      return;
    }
    if (dialog?.kind === 'account') {
      const account = current as AccountingChartAccount | undefined;
      const data: AccountingChartAccountInput = { code: text('code'), name: text('name'), accountClass: text('accountClass') as AccountingChartAccountInput['accountClass'], parentId: text('parentId') || null, active: checked('active'), isControlAccount: checked('isControlAccount') };
      void act(() => account ? updateAccount.mutateAsync({ id: account.id, data: data as AccountingChartAccountUpdate }) : createAccount.mutateAsync({ data }));
    } else if (dialog?.kind === 'center') {
      const center = current as AccountingWorkspace['responsibilityCenters'][number] | undefined;
      const data: AccountingResponsibilityCenterInput = { code: text('code'), name: text('name'), branchId: center?.branchId ?? null };
      void act(() => center
        ? updateCenter.mutateAsync({ id: center.id, data: { ...data, active: checked('active') } as AccountingResponsibilityCenterUpdate })
        : createCenter.mutateAsync({ data }));
    } else if (dialog?.kind === 'cash') {
      const cashAccount = current as AccountingWorkspace['cashAccounts'][number] | undefined;
      const data: AccountingCashAccountInput = { accountType: text('accountType') as AccountingCashAccountInput['accountType'], code: text('code'), name: text('name'), bankName: text('bankName') || null, iban: text('iban') || null, currencyCode: text('currencyCode').toUpperCase(), chartAccountId: text('chartAccountId') || null };
      void act(() => cashAccount
        ? updateCash.mutateAsync({ id: cashAccount.id, data: { ...data, active: checked('active') } as AccountingCashAccountUpdate })
        : createCash.mutateAsync({ data }));
    } else if (dialog?.kind === 'rule') {
      const receivableId = text('receivableAccount');
      const salesId = text('salesAccount');
      const vatId = text('vatAccount');
      if (!receivableId || !salesId || !vatId) {
        setMutationError('Borç, satış geliri ve KDV hesaplarının üçünü de seçin.');
        return;
      }
      if (new Set([receivableId, salesId, vatId]).size !== 3) {
        setMutationError('Borç, satış ve KDV satırları için birbirinden farklı hesaplar seçin.');
        return;
      }
      const data: AccountingPostingRuleInput = {
        eventType: 'sales_invoice_issued',
        name: text('ruleName') || 'Yurtiçi satış faturası',
        autoPost: environment === 'live' ? false : checked('autoPost'),
        lines: [
          { chartAccountId: receivableId, direction: 'debit', amountBasis: 'invoice_gross', description: 'Müşteriden tahsil edilecek toplam tutar (KDV dahil)' },
          { chartAccountId: salesId, direction: 'credit', amountBasis: 'invoice_net', description: 'Yurtiçi ürün ve hizmet satış geliri (KDV hariç)' },
          { chartAccountId: vatId, direction: 'credit', amountBasis: 'invoice_tax', description: 'Faturada hesaplanan KDV' },
        ],
      };
      void act(() => dialog.rule
        ? updateRule.mutateAsync({ id: dialog.rule.id, data })
        : createRule.mutateAsync({ data }));
    } else if (dialog?.kind === 'voucher') {
      const data: AccountingVoucherInput = { voucherDate: text('voucherDate'), description: text('description'), currencyCode: text('currencyCode').toUpperCase(), lines: [1, 2].map((n) => ({ chartAccountId: text(`account${n}`), responsibilityCenterId: null, businessPartnerId: null, stockCardId: null, description: text(`lineDescription${n}`) || text('description'), debit: Number(text(`debit${n}`) || 0), credit: Number(text(`credit${n}`) || 0) })) };
      void act(() => createVoucher.mutateAsync({ data }));
    } else if (dialog?.kind === 'document') {
      const sourceType = text('sourceType') as AccountingElectronicDocumentInput['sourceType'];
      const data: AccountingElectronicDocumentInput = { sourceType, sourceId: text('sourceId'), documentType: sourceType === 'invoice' ? 'e_invoice' : 'e_dispatch' };
      void act(() => createDocument.mutateAsync({ data }));
    } else if (dialog?.kind === 'catalog') {
      const catalog = current as AccountingWorkspace['referenceCatalogs'][number] | undefined;
      const data: AccountingReferenceCatalogInput = {
        category: text('category') as AccountingReferenceCatalogInput['category'],
        code: text('code'),
        name: text('name'),
        description: text('description') || null,
        parentId: text('parentId') || null,
        active: checked('active'),
      };
      void act(() => catalog
        ? updateCatalog.mutateAsync({ id: catalog.id, data: data as AccountingReferenceCatalogUpdate })
        : createCatalog.mutateAsync({ data }));
    }
  };
  const doPost = (id: string) => {
    void act(() => postVoucher.mutateAsync({ id }));
  };
  const activeTitle = navItems.find((item) => item.path === path)?.label ?? 'Genel bakış';
  const titleMap: Record<string, string> = { '/': 'Finansal görünüm', '/partners': 'Müşteri ve tedarikçi', '/sales-invoices': 'Satış faturaları', '/sales-delivery-notes': 'Satış irsaliyeleri', '/purchase-invoices': 'Alış faturaları', '/purchase-delivery-notes': 'Alış irsaliyeleri', '/chart-of-accounts': 'Hesap planı', '/posting-rules': 'Muhasebe kuralları', '/vouchers': 'Muhasebe fişleri', '/organization': 'Tanımlar ve kapsam', '/electronic-documents': 'E-belge taslakları' };
  const title = titleMap[path] ?? activeTitle;
  const configuredNavGroups = useMemo(() => {
    const hiddenMenus = new Set(interfaceSettings.data?.hiddenAccountingMenus ?? []);
    const order = interfaceSettings.data?.accountingNavigationOrder ?? defaultAccountingNavigationOrder;
    const orderIndex = new Map<AccountingMenuKey, number>(order.map((key, index) => [key, index]));
    return navGroups
      .map((group) => ({
        ...group,
        items: group.items
          .filter((item) => !hiddenMenus.has(item.key))
          .sort((left, right) => (orderIndex.get(left.key) ?? 999) - (orderIndex.get(right.key) ?? 999)),
      }))
      .filter((group) => group.items.length > 0)
      .sort((left, right) =>
        Math.min(...left.items.map((item) => orderIndex.get(item.key) ?? 999)) -
        Math.min(...right.items.map((item) => orderIndex.get(item.key) ?? 999)),
      );
  }, [interfaceSettings.data]);

  const toggleRail = () => {
    setRailCollapsed((current) => {
      const next = !current;
      try { window.localStorage.setItem('accounting-nav-collapsed', String(next)); } catch { /* storage is optional */ }
      if (!next) setNavFlyout(null);
      return next;
    });
  };
  useEffect(() => {
    if (!railCollapsed || !navFlyout) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNavFlyout(null);
        flyoutTriggerRef.current?.focus();
      }
    };
    const outside = (event: MouseEvent) => {
      if (!isTargetWithin(sidebarRef.current, event.target)) setNavFlyout(null);
    };
    document.addEventListener('keydown', escape);
    document.addEventListener('mousedown', outside);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('mousedown', outside);
    };
  }, [railCollapsed, navFlyout]);
  const collapsedNav = railCollapsed && !mobileMenu;
  const openFlyout = (label: string, trigger: HTMLElement | null, itemCount: number) => {
    setNavFlyout(label);
    const sidebarTop = sidebarRef.current?.getBoundingClientRect().top ?? 0;
    const triggerTop = trigger?.getBoundingClientRect().top ?? sidebarTop + 16;
    const flyoutHeight = 44 + itemCount * 36;
    const top = triggerTop - sidebarTop;
    setNavFlyoutTop(Math.max(8, Math.min(top, window.innerHeight - flyoutHeight - 8)));
  };

  return <div className="min-h-[100dvh] bg-background text-foreground">
    <aside ref={sidebarRef} onMouseLeave={(event) => {
      if (collapsedNav && !isTargetWithin(flyoutRef.current, event.relatedTarget)) setNavFlyout(null);
    }} className={`${mobileMenu ? 'translate-x-0' : '-translate-x-full'} fixed inset-y-0 left-0 z-40 flex ${collapsedNav ? 'w-[76px]' : 'w-[264px]'} flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width,transform] duration-200 md:translate-x-0`}>
      <div className={`flex h-[82px] shrink-0 items-center border-b border-sidebar-border ${collapsedNav ? 'justify-center px-2' : 'gap-3 px-6'}`}>
        <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#e2b779] text-[#26384a]"><BookOpen size={19} /></div>
        {!collapsedNav && <div className="min-w-0"><div className="font-display text-[15px] font-extrabold tracking-tight text-white">FVYS <span className="text-[#e2b779]">/</span> Muhasebe</div><div className="mt-0.5 text-[10px] uppercase tracking-[.16em] text-slate-400">Accounting workspace</div></div>}
      </div>
      <nav aria-label="Muhasebe gezinme" className={`min-h-0 flex-1 overflow-y-auto pt-5 ${collapsedNav ? 'px-2' : 'space-y-4 px-3'}`}>
        {configuredNavGroups.map((group) => {
          const GroupIcon = group.items[0]?.icon ?? LayoutDashboard;
          const active = group.items.some((item) => path === item.path || (item.path !== '/' && path.startsWith(`${item.path}/`)));
          const groupOpen = navFlyout === group.label;
          return <div key={group.label} className={`relative ${collapsedNav ? 'mb-2' : ''}`} onMouseEnter={(event) => collapsedNav && openFlyout(group.label, event.currentTarget.querySelector('button'), group.items.length)} onBlur={(event) => {
            if (collapsedNav && !isTargetWithin(flyoutRef.current, event.relatedTarget)) setNavFlyout(null);
          }}>
            {collapsedNav
              ? <button ref={groupOpen ? flyoutTriggerRef : undefined} type="button" aria-label={`${group.label} menüsü`} aria-haspopup="true" aria-expanded={groupOpen} aria-controls={`nav-flyout-${group.label}`} onFocus={(event) => { flyoutTriggerRef.current = event.currentTarget; openFlyout(group.label, event.currentTarget, group.items.length); }} onClick={(event) => {
                if (event.detail === 0) {
                  setNavFlyout(group.label);
                  return;
                }
                setNavFlyout((open) => open === group.label ? null : group.label);
              }} title={group.label} className={`grid size-11 w-full place-items-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e2b779] ${active || groupOpen ? 'bg-sidebar-accent text-white' : 'text-slate-300 hover:bg-sidebar-accent/70 hover:text-white'}`} data-testid={`nav-group-${group.label.toLocaleLowerCase('tr-TR').replace(/\s+/g, '-')}`}><GroupIcon size={18} className={active ? 'text-[#e4b875]' : ''} /></button>
              : <p className="px-3 pb-2 text-[9px] font-bold uppercase tracking-[.18em] text-slate-500">{group.label}</p>}
            {!collapsedNav && <div className="space-y-1">{group.items.map((item) => {
              const iconName = interfaceSettings.data?.iconOverrides[item.key];
              const MenuIcon = iconName ? accountingIconRegistry[iconName] ?? item.icon : item.icon;
              const current = path === item.path || (item.path !== '/' && path.startsWith(`${item.path}/`));
              const className = `group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] font-medium transition-colors ${current ? 'bg-sidebar-accent text-white' : 'text-slate-300 hover:bg-sidebar-accent/70 hover:text-white'}`;
              const content = <><MenuIcon size={17} className={current ? 'text-[#e4b875]' : 'text-slate-400 group-hover:text-[#e4b875]'} /><span>{item.label}</span>{current && <span className="ml-auto h-5 w-[2px] rounded bg-[#e4b875]" />}</>;
              return item.external
                ? <a key={item.path} href={item.path} target="_top" rel="noreferrer" onClick={() => setMobileMenu(false)} className={className} data-testid={`nav-${item.label.toLocaleLowerCase('tr-TR').replace(/\s+/g, '-')}`}>{content}</a>
                : <Link key={item.path} href={item.path} onClick={() => setMobileMenu(false)} className={className} data-testid={`nav-${item.label.toLocaleLowerCase('tr-TR').replace(/\s+/g, '-')}`}>{content}</Link>;
            })}</div>}
          </div>;
        })}
      </nav>
      {collapsedNav && navFlyout && <div ref={flyoutRef} id={`nav-flyout-${navFlyout}`} role="group" aria-label={`${navFlyout} bağlantıları`} onBlur={(event) => {
        const nextFocus = event.relatedTarget;
        if (nextFocus !== flyoutTriggerRef.current && !isTargetWithin(flyoutRef.current, nextFocus)) setNavFlyout(null);
      }} onMouseLeave={(event) => {
        if (!isTargetWithin(sidebarRef.current, event.relatedTarget)) setNavFlyout(null);
      }} className="absolute left-full z-50 w-56 rounded-lg border border-[#34465a] bg-[#1d3044] p-2 shadow-xl shadow-[#152638]/25" style={{ top: navFlyoutTop }}>
        <p className="px-2 pb-1.5 pt-1 text-[9px] font-bold uppercase tracking-[.15em] text-slate-400">{navFlyout}</p>
        {configuredNavGroups.find((group) => group.label === navFlyout)?.items.map((item) => {
          const Icon = interfaceSettings.data?.iconOverrides[item.key]
            ? accountingIconRegistry[interfaceSettings.data.iconOverrides[item.key]] ?? item.icon : item.icon;
          const current = path === item.path || (item.path !== '/' && path.startsWith(`${item.path}/`));
          const className = `flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors ${current ? 'bg-sidebar-accent text-white' : 'text-slate-300 hover:bg-sidebar-accent/70 hover:text-white'}`;
          const content = <><Icon size={15} className={current ? 'text-[#e4b875]' : 'text-slate-400'} /><span>{item.label}</span>{current && <span className="ml-auto size-1.5 rounded-full bg-[#e4b875]" />}</>;
          return item.external
            ? <a key={item.path} href={item.path} target="_top" rel="noreferrer" onClick={() => { setMobileMenu(false); setNavFlyout(null); }} className={className} data-testid={`nav-${item.label.toLocaleLowerCase('tr-TR').replace(/\s+/g, '-')}`}>{content}</a>
            : <Link key={item.path} href={item.path} onClick={() => { setMobileMenu(false); setNavFlyout(null); }} className={className} data-testid={`nav-${item.label.toLocaleLowerCase('tr-TR').replace(/\s+/g, '-')}`}>{content}</Link>;
        })}
      </div>}
      <button type="button" onClick={toggleRail} aria-label={collapsedNav ? 'Gezinme menüsünü genişlet' : 'Gezinme menüsünü daralt'} aria-expanded={!collapsedNav} className={`mx-3 mb-3 hidden h-9 shrink-0 items-center rounded-md text-slate-300 transition hover:bg-sidebar-accent hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e2b779] md:flex ${collapsedNav ? 'justify-center' : 'gap-2 px-2'}`} data-testid="toggle-accounting-nav">
        {collapsedNav ? <PanelLeftOpen size={16} /> : <><PanelLeftClose size={16} /><span className="text-[10px] font-medium">Menüyü daralt</span></>}
      </button>
      <div className={`mx-3 border-t border-sidebar-border py-4 ${collapsedNav ? 'px-1' : 'mx-5 py-5'}`}>
        <div className={`flex items-center ${collapsedNav ? 'justify-center' : 'justify-between'} text-xs`} title="FVYS kayıtları bağlantısı">
          {!collapsedNav && <span className="text-slate-400">Bağlantı</span>}<span className="flex items-center gap-1.5 text-emerald-300"><span className="size-1.5 rounded-full bg-emerald-400" />{collapsedNav ? <span className="sr-only">FVYS kayıtları</span> : 'FVYS kayıtları'}</span>
        </div>
        {!collapsedNav && <p className="mt-2 text-[10px] leading-5 text-slate-500">Operasyon verisi tek kaynaktan okunur; muhasebe fişleri ayrı kayıttır.</p>}
      </div>
    </aside>
    {mobileMenu && <button aria-label="Menüyü kapat" onClick={() => setMobileMenu(false)} className="fixed inset-0 z-30 bg-[#152638]/35 md:hidden" />}
    <div className={railCollapsed ? 'md:pl-[76px]' : 'md:pl-[264px]'}>
       <header className="sticky top-0 z-20 border-b border-border/80 bg-background/95 px-4 py-2.5 backdrop-blur md:px-8">
         <div className="flex flex-wrap items-center justify-between gap-2">
           <div className="flex items-center gap-3"><button onClick={() => setMobileMenu(true)} className="grid size-9 place-items-center rounded-md border border-border md:hidden" aria-label="Menüyü aç"><Menu size={17} /></button><div><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-muted-foreground">FVYS / MUHASEBE</p><h1 className="font-display text-[17px] font-bold leading-tight">{title}</h1></div></div>
           <div className="hidden items-center gap-2 sm:flex"><div className="grid size-8 place-items-center rounded-full bg-[#e9e1d3] text-xs font-bold text-[#33485b]">M</div><span className="text-xs font-semibold text-foreground">Muhasebe</span></div>
         </div>
         <div className="mt-2 border-t border-border/70 pt-2">
           <WorkspaceContext />
         </div>
      </header>
       <main className="w-full p-4 pr-12 md:px-8 md:py-8 md:pr-16">
         <div className="mx-auto grid w-full max-w-[1740px] items-start">
          <section className="min-w-0">
            {workspaceQuery.isLoading ? <Loading /> :
              workspaceQuery.isError ? <ErrorState retry={() => void workspaceQuery.refetch()} /> :
              !workspace ? <EmptyState title="Çalışma alanı bulunamadı" detail="Muhasebe çalışma alanı API yanıtı içermiyor." /> :
              <div className="rise-in">
                {liveMode && <LiveAccountingScopeNotice />}
                {path === '/' && <FinancialOverview workspace={workspace} readOnly={readOnly} onCreateVoucher={() => openDialog({ kind: 'voucher' })} onCreateDocument={() => openDialog({ kind: 'document' })} />}
                {path === '/partners' && <PartnersPage />}
                {path === '/sales-invoices' && <SalesInvoicesPage />}
                {path === '/sales-delivery-notes' && <SalesDeliveryNotesPage />}
                {path === '/purchase-invoices' && <PurchaseInvoiceReferencesPage />}
                {path === '/purchase-delivery-notes' && <PurchaseDeliveryNotesPage />}
                {path === '/chart-of-accounts' && <ChartAccounts workspace={workspace} open={(record) => openDialog({ kind: 'account', record })} readOnly={readOnly} />}
                {path === '/posting-rules' && <PostingRules workspace={workspace} open={() => openDialog({ kind: 'rule' })} edit={(rule) => openDialog({ kind: 'rule', rule })} readOnly={readOnly} />}
                {path === '/vouchers' && <Vouchers workspace={workspace} open={() => openDialog({ kind: 'voucher' })} post={doPost} postPending={busy(postVoucher)} readOnly={readOnly} />}
                {path === '/organization' && <Organization
                  workspace={workspace}
                  open={(kind, record) => openDialog({ kind, record })}
                  onDelete={(deletion) => openDialog({ kind: 'delete', deletion })}
                  readOnly={readOnly}
                />}
                {path === '/electronic-documents' && <ElectronicDocuments workspace={workspace} open={() => openDialog({ kind: 'document' })} readOnly={readOnly} />}
              </div>}
          </section>
        </div>
        <AccountingQuickAccess />
      </main>
      <footer className="px-4 pb-6 md:px-8"><div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4 text-[10px] text-muted-foreground"><span>FVYS Muhasebe çalışma alanı</span><span>Kaynaklar: operasyon kayıtları · Defter: {workspace?.activeEnvironment === 'test' ? 'Test' : environment}</span></div></footer>
    </div>
    {dialog && workspace && <Modal
      title={dialogTitle(dialog)}
      close={() => { setDialog(null); setMutationError(''); }}
      onSubmit={submit}
      pending={anyPending}
      error={mutationError}
      kind={dialog.kind}
      workspace={workspace}
      environment={environment}
      record={dialog.record}
      rule={dialog.rule}
      deletion={dialog.deletion}
    />}
  </div>;
}

function LiveAccountingScopeNotice() {
  return <section role="status" className="mb-5 flex items-start gap-3 rounded-xl border border-[#d9c49e] bg-[#f2e7d5] p-4"><ShieldCheck size={18} className="mt-0.5 shrink-0 text-[#8c6735]" /><div><p className="text-xs font-bold text-[#604a2b]">Canlı muhasebe · Manuel işlemler açık</p><p className="mt-1 text-xs leading-5 text-[#625847]">Hesap ve tanım ekleyebilir, taslak fiş oluşturup dengeli fişleri manuel kaydedebilirsiniz. Otomatik fiş kesinleştirme kapalıdır; e-belgeler yerel taslak olarak kalır ve GİB’e gönderilmez.</p></div></section>;
}

function Loading() {
  return <div role="status" className="space-y-6"><div className="h-7 w-56 animate-pulse rounded bg-muted" /><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((item) => <div key={item} className="h-28 animate-pulse rounded-xl border border-border bg-card" />)}</div><div className="h-72 animate-pulse rounded-xl border border-border bg-card" /></div>;
}
function ErrorState({ retry }: { retry: () => void }) {
  return <div className="rounded-xl border border-[#e8c7b6] bg-[#fbf1eb] p-7"><CircleAlert className="text-[#a44c30]" size={22} /><h2 className="mt-3 font-display text-lg font-bold">Muhasebe alanı yüklenemedi</h2><p className="mt-1 text-sm text-muted-foreground">Bağlantıyı ve erişim yetkinizi kontrol edin.</p><button onClick={retry} className="mt-4 inline-flex items-center gap-2 rounded-md bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground"><RefreshCw size={14} />Yeniden dene</button></div>;
}
function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="grid min-h-60 place-items-center rounded-xl border border-dashed border-border bg-card/60 p-8 text-center"><div><Layers3 size={22} className="mx-auto text-[#a08a6b]" /><h3 className="mt-3 font-display font-bold">{title}</h3><p className="mt-1 text-sm text-muted-foreground">{detail}</p></div></div>;
}
function Metric({ label, value, note, tone = 'gold' }: { label: string; value: number | string; note: string; tone?: string }) {
  const classes: Record<string, string> = { gold: 'bg-[#f1e5d0] text-[#84612f]', green: 'bg-[#dfeadf] text-[#4e7050]', blue: 'bg-[#dfe7eb] text-[#405e70]', rust: 'bg-[#f3e1d9] text-[#985741]' };
  return <article className="relative overflow-hidden rounded-xl border border-border bg-card p-5"><div className={`mb-5 grid size-9 place-items-center rounded-lg ${classes[tone]}`}><Activity size={17} /></div><p className="font-mono-ui text-3xl font-medium tracking-tight">{value}</p><p className="mt-1 text-[12px] font-semibold">{label}</p><p className="mt-1 text-[10px] text-muted-foreground">{note}</p><span className="absolute -right-5 -top-8 size-24 rounded-full border border-border/70" /></article>;
}
function PageHeading({ eyebrow, title, detail, action }: { eyebrow: string; title: string; detail: string; action?: ReactNode }) {
  return <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-[10px] font-bold uppercase tracking-[.17em] text-[#997344]">{eyebrow}</p><h2 className="mt-1 font-display text-[26px] font-extrabold tracking-[-.03em]">{title}</h2><p className="mt-1 max-w-2xl text-sm text-muted-foreground">{detail}</p></div>{action}</div>;
}
function ActionButton({ children, onClick, outline = false, disabled = false }: { children: ReactNode; onClick: () => void; outline?: boolean; disabled?: boolean }) {
  return <button disabled={disabled} onClick={onClick} className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-md px-3.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${outline ? 'border border-border bg-card hover:bg-muted' : 'bg-primary text-primary-foreground hover:bg-[#30475b]'}`}>{children}</button>;
}
function Section({ title, description, children, action }: { title: string; description?: string; children: ReactNode; action?: ReactNode }) {
  return <section className="overflow-hidden rounded-xl border border-border bg-card"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4"><div><h3 className="font-display text-sm font-bold">{title}</h3>{description && <p className="mt-1 text-[11px] text-muted-foreground">{description}</p>}</div>{action}</div>{children}</section>;
}
function ChartAccounts({ workspace, open, readOnly }: { workspace: AccountingWorkspace; open: (record?: AccountingChartAccount) => void; readOnly: boolean }) {
  const [search, setSearch] = useState('');
  const accounts = useMemo(() => workspace.chartAccounts.filter((item) => `${item.code} ${item.name} ${item.accountClass}`.toLowerCase().includes(search.toLowerCase())), [workspace.chartAccounts, search]);
  return <><PageHeading eyebrow="Defter yapısı" title="Hesap planı" detail="Ana ve yardımcı hesapları görüntüleyin; kontrol hesaplarını operasyon kayıtlarıyla eşleştirin." action={readOnly ? undefined : <ActionButton onClick={() => open()}><Plus size={14} />Yeni hesap</ActionButton>} />
    <Section title="Hesaplar" description={`${accounts.length} sonuç · Hesap sınıfına göre düzenlenebilir`}><div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3"><label className="flex h-9 w-full max-w-sm items-center gap-2 rounded-md border border-border bg-background px-3"><Search size={14} className="text-muted-foreground" /><input aria-label="Hesap ara" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Kod veya hesap adı ara" className="w-full bg-transparent text-xs outline-none" /></label><span className="text-[10px] text-muted-foreground">Aktif {workspace.summary.activeAccountCount} / {workspace.summary.accountCount}</span></div>
      {accounts.length ? <div className="overflow-x-auto"><table className="w-full min-w-[710px] text-left"><thead><tr className="bg-[#f5f1e9] text-[10px] uppercase tracking-wider text-muted-foreground"><th className="px-5 py-3 font-semibold">Hesap kodu</th><th className="px-3 py-3 font-semibold">Hesap adı</th><th className="px-3 py-3 font-semibold">Sınıf</th><th className="px-3 py-3 font-semibold">Nitelik</th><th className="px-3 py-3 font-semibold">Durum</th>{!readOnly && <th className="px-5 py-3 text-right font-semibold">Düzenle</th>}</tr></thead><tbody className="divide-y divide-border">{accounts.map((account) => <tr key={account.id} className="text-xs hover:bg-muted/40"><td className="px-5 py-3 font-mono-ui font-medium">{account.code}</td><td className="px-3 py-3 font-semibold">{account.name}</td><td className="px-3 py-3">{classLabel(account.accountClass)}</td><td className="px-3 py-3">{account.isControlAccount ? <span className="text-[#896433]">Kontrol hesabı</span> : 'Detay hesabı'}</td><td className="px-3 py-3"><Status value={account.active ? 'active' : 'inactive'} /></td>{!readOnly && <td className="px-5 py-3 text-right"><button onClick={() => open(account)} className="rounded px-2.5 py-1.5 text-[10px] font-semibold text-[#465f70] hover:bg-muted">Düzenle</button></td>}</tr>)}</tbody></table></div> : <EmptyState title={workspace.chartAccounts.length ? 'Eşleşme bulunamadı' : 'Hesap planı boş'} detail={workspace.chartAccounts.length ? 'Arama terimini değiştirin.' : 'İlk hesap kaydını ekleyerek planı oluşturmaya başlayın.'} />}</Section>
  </>;
}
function PostingRules({ workspace, open, edit, readOnly }: { workspace: AccountingWorkspace; open: () => void; edit: (rule: AccountingWorkspace['postingRules'][number]) => void; readOnly: boolean }) {
  const hasSalesInvoiceRule = workspace.postingRules.some((rule) => rule.eventType === 'sales_invoice_issued');
  const salesInvoiceRule = workspace.postingRules.find((rule) => rule.eventType === 'sales_invoice_issued');
  return <><PageHeading eyebrow="Otomatik muhasebeleştirme" title="Muhasebe kuralları" detail="Muhasebe kodlarını bilmeniz gerekmez. Hazır satış şablonunu ve fişe nasıl yansıdığını inceleyin." action={hasSalesInvoiceRule && salesInvoiceRule ? <ActionButton outline disabled={readOnly} onClick={() => edit(salesInvoiceRule)}><Settings2 size={14} />Kuralı düzenle</ActionButton> : <ActionButton onClick={open}><Plus size={14} />{readOnly ? 'Canlı satış kuralı oluştur' : 'Hazır şablonu kur'}</ActionButton>} /><div className="mb-5 grid gap-4 md:grid-cols-[1fr_1fr]"><section className="rounded-xl border border-[#d9c49e] bg-[#f2e7d5] p-5"><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#8c6735]">Hazır şablon</p><h3 className="mt-2 font-display text-lg font-bold">Yurtiçi satış faturası</h3><p className="mt-1 text-xs leading-5 text-[#625847]">Sistem, müşteri alacağını, satış gelirini ve KDV’yi faturadan otomatik ayırır. Başlangıç eşleşmesi 120 / 600 / 391 hesaplarıdır; düzenleme ekranından aktif hesapları seçebilirsiniz.</p>{hasSalesInvoiceRule && <p className="mt-2 rounded-md bg-[#fffaf0] px-3 py-2 text-[10px] font-semibold text-[#775d35]">Bu olay için tek kural vardır; mevcut kuralı düzenleyebilir, ikinci kural oluşturamazsınız.</p>}</section><div className="rounded-xl border border-border bg-card p-5"><p className="text-[10px] font-bold uppercase tracking-[.15em] text-muted-foreground">Güvenli kayıt</p><p className="mt-2 font-display text-lg font-bold">Önce eşleşmeyi ve dengeyi kontrol eder</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{readOnly ? 'Canlıda yalnızca standart 120 / 600 / 391 eşleşmesi kaydedilebilir; otomatik kesinleştirme kapalıdır.' : 'Eksik hesap veya dengesiz fiş varsa kayıt güvenli biçimde engellenir.'}</p></div></div>
    <SalesInvoiceSamplePreview workspace={workspace} rule={salesInvoiceRule} />
    <Section title="Kural listesi" description={`${workspace.postingRules.length} etkin veya devre dışı kural`}><div className="divide-y divide-border">{workspace.postingRules.map((rule) => <article key={rule.id} className="p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex flex-wrap items-center gap-2"><h4 className="text-sm font-bold">{rule.name}</h4><Status value={rule.active ? 'active' : 'inactive'} />{rule.autoPost && <span className="rounded-full bg-[#e7ebdf] px-2 py-1 text-[9px] font-bold text-[#56705a]">Otomatik kayıt</span>}</div><p className="mt-1 text-[10px] text-muted-foreground">{postingEventLabel(rule.eventType)} · {rule.lines.length} muhasebe satırı</p></div><span className="text-[10px] text-muted-foreground">FVYS kaynağına bağlı</span></div><div className="mt-4 grid gap-2 md:grid-cols-2">{rule.lines.map((line) => <div key={line.id} className="flex items-center justify-between gap-4 rounded-lg border border-border bg-background px-3.5 py-3 text-xs"><div><span className="font-semibold">{line.chartAccountCode}</span><span className="ml-2 text-muted-foreground">{line.chartAccountName}</span><p className="mt-1 text-[10px] text-muted-foreground">{line.description}</p></div><div className={`flex items-center gap-1 text-[10px] font-bold ${line.direction === 'debit' ? 'text-[#536f57]' : 'text-[#98633c]'}`}>{line.direction === 'debit' ? <ArrowDownLeft size={13} /> : <ArrowUpRight size={13} />}{line.direction === 'debit' ? 'Borç' : 'Alacak'} · {basisLabel(line.amountBasis)}</div></div>)}</div></article>)}{workspace.postingRules.length === 0 && <div className="p-5"><EmptyState title="Henüz kural yok" detail="İlk otomatik kayıt kuralını ekleyin. Kural, kaynak olaylarını silmez veya değiştirmez." /></div>}</div></Section>
  </>;
}
function SalesInvoiceSamplePreview({ workspace, rule }: { workspace: AccountingWorkspace; rule?: AccountingWorkspace['postingRules'][number] }) {
  const [netText, setNetText] = useState('10000');
  const [vatRate, setVatRate] = useState('20');
  const previewLabelClass = 'block text-[11px] font-semibold text-foreground';
  const previewInputClass = 'mt-1.5 h-10 w-full rounded-md border border-border bg-background px-3 text-xs outline-none focus:border-[#ae8855] focus:ring-2 focus:ring-[#d8bc8e]/30';
  const net = Number(netText.replace(',', '.'));
  const rate = Number(vatRate);
  const valid = Number.isFinite(net) && net > 0 && Number.isFinite(rate) && rate >= 0 && rate <= 100;
  const tax = valid ? Math.round(net * rate) / 100 : 0;
  const gross = valid ? net + tax : 0;
  const templateAccounts = new Map(workspace.chartAccounts.map((account) => [account.code, account]));
  const lines = rule?.lines ?? [
    { id: 'template-120', chartAccountCode: '120', chartAccountName: templateAccounts.get('120')?.name ?? 'Alıcılar', direction: 'debit', amountBasis: 'invoice_gross', description: 'Müşteriden tahsil edilecek toplam tutar (KDV dahil)' },
    { id: 'template-600', chartAccountCode: '600', chartAccountName: templateAccounts.get('600')?.name ?? 'Yurtiçi Satışlar', direction: 'credit', amountBasis: 'invoice_net', description: 'Satış geliri (KDV hariç)' },
    { id: 'template-391', chartAccountCode: '391', chartAccountName: templateAccounts.get('391')?.name ?? 'Hesaplanan KDV', direction: 'credit', amountBasis: 'invoice_tax', description: 'Faturada hesaplanan KDV' },
  ];
  const amountFor = (basis: string) => basis === 'invoice_gross' ? gross : basis === 'invoice_tax' ? tax : net;
  const amountLines = lines.map((line) => ({ ...line, amount: amountFor(line.amountBasis) }));
  const debit = amountLines.filter((line) => line.direction === 'debit').reduce((sum, line) => sum + line.amount, 0);
  const credit = amountLines.filter((line) => line.direction === 'credit').reduce((sum, line) => sum + line.amount, 0);
  const balanced = valid && Math.abs(debit - credit) < 0.005;
  const standardCodes = new Set(['120:debit:invoice_gross', '600:credit:invoice_net', '391:credit:invoice_tax']);
  const matchesTemplate = amountLines.length === 3 && amountLines.every((line) => standardCodes.has(`${line.chartAccountCode}:${line.direction}:${line.amountBasis}`));
  const activeMapping = lines.every((line) => workspace.chartAccounts.some((account) => account.code === line.chartAccountCode && account.active));

  return <section className="mb-5 overflow-hidden rounded-xl border border-border bg-card">
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
      <div><h3 className="font-display text-sm font-bold">Örnek fiş önizlemesi</h3><p className="mt-1 text-[11px] text-muted-foreground">{rule ? 'Aşağıdaki tutarlar kayıtlı kuralın örnek faturaya uygulanmış halidir.' : 'Henüz kayıt yok; bu, önerilen satış şablonunun örnek görüntüsüdür.'}</p></div>
      <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${matchesTemplate ? 'bg-[#e5eddf] text-[#4d6d50]' : 'bg-[#f5ead8] text-[#876431]'}`}>{matchesTemplate ? 'Standart 120 / 600 / 391 şablonu' : rule ? 'Özel eşleşme · kontrol edin' : 'Önerilen örnek'}</span>
    </div>
    <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
      <div className="space-y-3">
        <label className={previewLabelClass}>Örnek net tutar<input type="number" min="0.01" step="0.01" value={netText} onChange={(event) => setNetText(event.target.value)} className={previewInputClass} aria-label="Örnek net fatura tutarı" /></label>
        <label className={previewLabelClass}>Örnek KDV oranı<select value={vatRate} onChange={(event) => setVatRate(event.target.value)} className={previewInputClass} aria-label="Örnek KDV oranı"><option value="0">0%</option><option value="1">1%</option><option value="10">10%</option><option value="20">20%</option></select></label>
        <div className="rounded-lg bg-[#f3f0e9] px-3.5 py-3 text-xs leading-5"><span className="text-muted-foreground">Fatura toplamı</span><strong className="float-right font-mono-ui">{money(gross, 'TRY')}</strong><p className="clear-both pt-1 text-[10px] text-muted-foreground">Net {money(net || 0, 'TRY')} + KDV {money(tax, 'TRY')}</p></div>
      </div>
      <div className="overflow-hidden rounded-lg border border-border">
        <div className="grid grid-cols-[minmax(0,1fr)_78px_110px] gap-2 bg-[#f5f1e9] px-3 py-2 text-[9px] font-bold uppercase tracking-wider text-muted-foreground"><span>Hesap ve anlamı</span><span>Yön</span><span className="text-right">Tutar</span></div>
        {amountLines.map((line) => <div key={line.id} className="grid grid-cols-[minmax(0,1fr)_78px_110px] items-center gap-2 border-t border-border px-3 py-3 text-xs">
          <div className="min-w-0"><p className="truncate font-semibold">{line.chartAccountName}</p><p className="mt-0.5 text-[10px] leading-4 text-muted-foreground">{line.chartAccountCode} · {line.description}</p></div>
          <span className={`w-fit rounded px-2 py-1 text-[9px] font-bold ${line.direction === 'debit' ? 'bg-[#e5eddf] text-[#4d6d50]' : 'bg-[#f5ead8] text-[#876431]'}`}>{line.direction === 'debit' ? 'Borç' : 'Alacak'}</span>
          <span className="text-right font-mono-ui text-[11px] tabular-nums">{money(line.amount, 'TRY')}</span>
        </div>)}
        <div className={`flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-3 text-[10px] font-bold ${balanced ? 'bg-[#edf3eb] text-[#4d6d50]' : 'bg-[#f8e8e5] text-[#9a4a34]'}`}><span>{balanced ? 'Fiş dengeli' : 'Borç ve alacak eşit değil'}</span><span>Borç {money(debit, 'TRY')} · Alacak {money(credit, 'TRY')}</span></div>
      </div>
    </div>
    {!activeMapping && <p role="alert" className="mx-5 mb-5 rounded-md border border-[#e5bca9] bg-[#fbefea] px-3 py-2 text-[10px] text-[#9f432c]">Kayıtlı eşleşmede pasif veya hesap planında bulunmayan hesap var. Otomatik muhasebeleştirme yapılmamalı.</p>}
    {rule && !matchesTemplate && <p className="mx-5 mb-5 rounded-md border border-[#d9c49e] bg-[#f7f0e3] px-3 py-2 text-[10px] leading-5 text-[#775d35]">Mevcut kural standart 120 / 600 / 391 eşleşmesiyle aynı değil. Bu örnek yalnızca kayıtlı kuralın ne ürettiğini gösterir; değişiklik öncesi mali müşavirinizle doğrulayın.</p>}
    {!rule && <p className="px-5 pb-5 text-[10px] leading-5 text-muted-foreground">Bu örnek kaydedilmiş bir kural değildir. Gerçek fiş, kaynak faturadaki tutarlar kullanılarak oluşturulur.</p>}
  </section>;
}
function Vouchers({ workspace, open, post, postPending, readOnly }: { workspace: AccountingWorkspace; open: () => void; post: (id: string) => void; postPending: boolean; readOnly: boolean }) {
  const queryParameters = new URLSearchParams(window.location.search);
  const selectedVoucherId = queryParameters.get('voucherId');
  const requestedStatus = queryParameters.get('status');
  const [filter, setFilter] = useState(() => ['draft', 'posted', 'reversed'].includes(requestedStatus ?? '') ? requestedStatus! : 'all');
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => selectedVoucherId ? { [selectedVoucherId]: true } : {});
  const rows = workspace.vouchers.filter((item) => filter === 'all' || item.status === filter);
  const { resolve: resolveSourceReference } = useAccountingSourceReferences(workspace);
  useEffect(() => {
    if (!selectedVoucherId) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(`voucher-${selectedVoucherId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedVoucherId, rows.length]);
  return (
    <>
      <PageHeading eyebrow="Yevmiye defteri" title="Muhasebe fişleri" detail="Taslak fişleri kontrol edin; borç ve alacak eşitliği sağlanan taslakları kayda alın." action={readOnly ? undefined : <ActionButton onClick={open}><Plus size={14} />Taslak fiş oluştur</ActionButton>} />
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Metric label="Taslak" value={workspace.summary.draftVoucherCount} note="Henüz kesinleşmedi" tone="gold" />
        <Metric label="Kaydedildi" value={workspace.summary.postedVoucherCount} note="Defterde izlenebilir" tone="green" />
        <Metric label="Eşleştirme bekliyor" value={workspace.summary.needsMappingCount} note="Kaynak veya hesap bağlantısı" tone="rust" />
      </div>
      <section role="note" className="mb-5 flex items-start gap-2 rounded-lg border border-[#d7dfd2] bg-[#f0f4ec] p-3 text-[10px] leading-5 text-[#506451]">
        <ShieldCheck size={15} className="mt-0.5 shrink-0" />
        <span>Kaynak bağlantılı fişler evrak numarası ve varsa ETTN ile izlenir. Bu ekranda fiş silme işlemi sunulmaz; kaynak ve kayıt geçmişi korunur.</span>
      </section>
      <Section title="Fiş kayıtları" description={`${rows.length} kayıt`} action={<select value={filter} onChange={(event) => setFilter(event.target.value)} className="h-8 rounded-md border border-border bg-background px-2 text-[10px]"><option value="all">Tüm durumlar</option><option value="draft">Taslak</option><option value="posted">Kaydedildi</option><option value="reversed">Ters kayıt</option></select>}>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left">
              <thead><tr className="bg-[#f5f1e9] text-[10px] uppercase tracking-wider text-muted-foreground"><th className="px-5 py-3 font-semibold">Fiş</th><th className="px-3 py-3 font-semibold">Tarih / kaynak</th><th className="px-3 py-3 font-semibold">Açıklama</th><th className="px-3 py-3 text-right font-semibold">Borç</th><th className="px-3 py-3 text-right font-semibold">Alacak</th><th className="px-3 py-3 font-semibold">Satırlar</th><th className="px-3 py-3 font-semibold">Durum</th><th className="px-5 py-3 text-right font-semibold">İşlem</th></tr></thead>
              <tbody className="divide-y divide-border">
                {rows.map((voucher) => {
                  const balanced = Math.abs(Number(voucher.debitTotal) - Number(voucher.creditTotal)) < 0.005;
                  const lines = workspace.voucherLines.filter((line) => line.voucherId === voucher.id);
                  const isExpanded = Boolean(expanded[voucher.id]);
                  const reference = resolveSourceReference(voucher.sourceType, voucher.sourceId);
                  return (
                    <Fragment key={voucher.id}>
                      <tr id={`voucher-${voucher.id}`} className={`text-xs ${selectedVoucherId === voucher.id ? 'bg-[#f6f1e4] ring-1 ring-inset ring-[#c9b487]' : 'hover:bg-muted/30'}`}>
                        <td className="px-5 py-3"><span className="font-mono-ui font-semibold">{voucher.voucherNumber}</span><p className="mt-1 text-[10px] text-muted-foreground">{voucher.voucherType}</p></td>
                        <td className="px-3 py-3">
                          <span>{formatDate(voucher.voucherDate)}</span>
                          {reference && (
                            <div className="mt-1 space-y-1">
                              {reference.href ? (
                                <a href={reference.href} target="_top" rel="noreferrer" className="block text-[10px] font-semibold text-[#456876] hover:underline" title={`${reference.linkLabel} ekranını aç`}>
                                  {reference.displayType} · {reference.numberKind === 'document' ? 'Belge No' : 'Kayıt ID'}: {reference.displayNumber}
                                </a>
                              ) : (
                                <p className="text-[10px] text-muted-foreground">{reference.displayType} · Kayıt ID: {reference.displayNumber}</p>
                              )}
                              {reference.orderNumber && <p className="text-[9px] text-muted-foreground">Bağlı sipariş: <span className="font-mono-ui">{reference.orderNumber}</span></p>}
                              {reference.ettn && <p className="text-[9px] text-muted-foreground" title={`ETTN: ${reference.ettn}`}>ETTN: <span className="font-mono-ui">{reference.ettn.slice(0, 8)}…{reference.ettn.slice(-4)}</span></p>}
                            </div>
                          )}
                          {!reference && <p className="mt-1 text-[10px] text-muted-foreground">{voucher.sourceType ? `${sourceTypeLabel(voucher.sourceType)} · Kayıt ID: ${voucher.sourceId ?? '—'}` : 'Manuel kayıt'}</p>}
                        </td>
                        <td className="max-w-[220px] truncate px-3 py-3">{voucher.description}<p className="mt-1 text-[10px] text-muted-foreground">{voucher.lineCount} satır · {voucher.currencyCode}</p></td>
                        <td className="px-3 py-3 text-right font-mono-ui">{money(voucher.debitTotal, voucher.currencyCode)}</td>
                        <td className="px-3 py-3 text-right font-mono-ui">{money(voucher.creditTotal, voucher.currencyCode)}</td>
                        <td className="px-3 py-3"><button onClick={() => setExpanded((current) => ({ ...current, [voucher.id]: !current[voucher.id] }))} className="rounded-md border border-border px-2.5 py-1.5 text-[10px] font-semibold hover:bg-muted">{isExpanded ? 'Gizle' : 'İncele'} ({lines.length})</button></td>
                        <td className="px-3 py-3"><Status value={voucher.status} /></td>
                        <td className="px-5 py-3 text-right">{!readOnly && voucher.status === 'draft' && <button disabled={!balanced || postPending} onClick={() => post(voucher.id)} className="rounded-md bg-[#e5ecdf] px-2.5 py-1.5 text-[10px] font-bold text-[#4e6b50] hover:bg-[#d8e4d2] disabled:cursor-not-allowed disabled:opacity-40" title={!balanced ? 'Fiş dengelenmeden kaydedilemez' : 'Deftere kaydet'}>Kaydet</button>}</td>
                      </tr>
                      {isExpanded && <tr><td colSpan={8} className="bg-muted/20 px-5 py-4">{lines.length ? <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left"><thead><tr className="text-[9px] uppercase tracking-wider text-muted-foreground"><th className="pb-2">Hesap</th><th className="pb-2">Satır açıklaması</th><th className="pb-2 text-right">Borç</th><th className="pb-2 text-right">Alacak</th></tr></thead><tbody className="divide-y divide-border">{lines.map((line) => <tr key={line.id} className="text-[11px]"><td className="py-2 pr-4"><span className="font-mono-ui font-semibold">{line.chartAccountCode}</span><span className="ml-2 text-muted-foreground">{line.chartAccountName}</span></td><td className="py-2 pr-4">{line.description}</td><td className="py-2 text-right font-mono-ui">{money(line.debit, voucher.currencyCode)}</td><td className="py-2 text-right font-mono-ui">{money(line.credit, voucher.currencyCode)}</td></tr>)}</tbody></table></div> : <p className="text-xs text-muted-foreground">Bu fişin satırları henüz yüklenemedi.</p>}</td></tr>}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title="Bu filtrede fiş yok" detail="Fişler gerçek çalışma alanı verisinden listelenir." />}
      </Section>
    </>
  );
}
function Organization({
  workspace,
  open,
  onDelete,
  readOnly,
}: {
  workspace: AccountingWorkspace;
  open: (kind: OrganizationRecordKind, record?: OrganizationRecord) => void;
  onDelete: (target: DeleteTarget) => void;
  readOnly: boolean;
}) {
  const categories: Record<string, string> = {
    manufacturer: 'Üretici',
    stock_reyon: 'Stok reyonu',
    stock_sector: 'Stok sektörü',
    business_partner_group: 'Cari grup',
  };
  const recordActions = (kind: OrganizationRecordKind, id: string, label: string, record: OrganizationRecord) => readOnly
    ? null
    : <div className="flex shrink-0 items-center gap-1">
      <button type="button" onClick={() => open(kind, record)} aria-label={`${label} kaydını düzenle`} title="Düzenle" data-testid={`button-edit-${kind}-${id}`} className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-border px-2 text-[10px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"><Pencil size={13} /><span>Düzenle</span></button>
      <button type="button" onClick={() => onDelete({ kind, id, label })} aria-label={`${label} kaydını sil`} title="Sil" data-testid={`button-delete-${kind}-${id}`} className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-border px-2 text-[10px] font-semibold text-muted-foreground hover:border-[#e3c7bb] hover:bg-[#fbefea] hover:text-[#9f432c]"><Trash2 size={13} /><span>Sil</span></button>
    </div>;

  return <>
    <PageHeading eyebrow="Muhasebe yapılandırması" title="Tanımlar ve kapsam" detail="Sorumluluk merkezlerini, banka/kasa hesaplarını ve referans kataloglarını tek yerden düzenleyin." />
    <div className="grid gap-5 xl:grid-cols-2">
      <Section title="Sorumluluk merkezleri" description="Şube kapsamına bağlı maliyet merkezi tanımları" action={readOnly ? undefined : <ActionButton outline onClick={() => open('center')}><Plus size={13} />Merkez ekle</ActionButton>}>
        {workspace.responsibilityCenters.length
          ? <div className="divide-y divide-border">{workspace.responsibilityCenters.map((item) => <div key={item.id} data-testid={`row-center-${item.id}`} className="flex items-center justify-between gap-3 px-5 py-3"><div className="min-w-0"><p className="text-xs font-semibold">{item.name}</p><p className="mt-1 font-mono-ui text-[10px] text-muted-foreground">{item.code}{item.branchName ? ` · ${item.branchName}` : ''}</p></div><div className="flex items-center gap-2"><Status value={item.active ? 'active' : 'inactive'} />{recordActions('center', item.id, item.name, item)}</div></div>)}</div>
          : <EmptyState title="Merkez tanımı yok" detail="Kayıt eklediğinizde burada görünecek." />}
      </Section>
      <Section title="Banka ve kasa hesapları" description="Defter hesabı bağlantısıyla birlikte" action={readOnly ? undefined : <ActionButton outline onClick={() => open('cash')}><Plus size={13} />Hesap ekle</ActionButton>}>
        {workspace.cashAccounts.length
          ? <div className="divide-y divide-border">{workspace.cashAccounts.map((item) => <div key={item.id} data-testid={`row-cash-${item.id}`} className="flex items-center justify-between gap-3 px-5 py-3"><div className="flex min-w-0 items-center gap-3"><div className="grid size-8 shrink-0 place-items-center rounded-md bg-[#e9e4d9] text-[#5e6c65]">{item.accountType === 'bank' ? <Landmark size={15} /> : <WalletCards size={15} />}</div><div className="min-w-0"><p className="text-xs font-semibold">{item.name}</p><p className="mt-1 text-[10px] text-muted-foreground">{item.code} · {item.currencyCode}{item.chartAccountCode ? ` · ${item.chartAccountCode}` : ''}</p></div></div><div className="flex items-center gap-2"><Status value={item.active ? 'active' : 'inactive'} />{recordActions('cash', item.id, item.name, item)}</div></div>)}</div>
          : <EmptyState title="Banka veya kasa hesabı yok" detail="Defter hesabı bağlantısını yeni hesap formunda seçebilirsiniz." />}
      </Section>
    </div>
    <div className="mt-5">
      <Section title="Referans katalogları" description="Muhasebe bağlamında kullanılan kategori kodları" action={readOnly ? undefined : <ActionButton outline onClick={() => open('catalog')}><Plus size={13} />Katalog kaydı</ActionButton>}>
        {workspace.referenceCatalogs.length
          ? <div className="grid divide-y divide-border sm:grid-cols-2 sm:divide-y-0">{workspace.referenceCatalogs.map((item, index) => {
            const parent = item.parentId ? workspace.referenceCatalogs.find((candidate) => candidate.id === item.parentId) : undefined;
            return <div key={item.id} data-testid={`row-catalog-${item.id}`} className={`flex items-center justify-between gap-3 px-5 py-3 ${index > 0 ? 'sm:border-l sm:border-border' : ''} ${index > 1 ? 'sm:border-t sm:border-border' : ''}`}>
              <div className="min-w-0"><p className="text-xs font-semibold">{item.name}</p><p className="mt-1 text-[10px] text-muted-foreground">{categories[item.category] ?? item.category} · <span className="font-mono-ui">{item.code}</span>{parent ? ` · Üst grup: ${parent.name}` : ''}</p>{item.description && <p className="mt-1 line-clamp-2 text-[10px] text-muted-foreground">{item.description}</p>}</div>
              <div className="flex items-center gap-2"><Status value={item.active ? 'active' : 'inactive'} />{recordActions('catalog', item.id, item.name, item)}</div>
            </div>;
          })}</div>
          : <EmptyState title="Referans kaydı yok" detail="Üretici, stok reyonu, stok sektörü ve cari grup katalogları." />}
      </Section>
    </div>
  </>;
}
function ElectronicDocuments({ workspace, open, readOnly }: { workspace: AccountingWorkspace; open: () => void; readOnly: boolean }) {
  const { resolve: resolveSourceReference, queryErrors } = useAccountingSourceReferences(workspace);

  return (
    <>
      <PageHeading eyebrow="E-belge hazırlığı" title="E-belge taslakları" detail="Mevcut FVYS faturası veya sevkiyatına bağlı yerel e-belge taslağı hazırlayın." action={readOnly ? undefined : <ActionButton onClick={open}><Plus size={14} />Mevcut kayıttan oluştur</ActionButton>} />
      <section className="mb-5 flex flex-col gap-4 rounded-xl border border-[#d9c49e] bg-[#f2e7d5] p-5 sm:flex-row sm:items-start">
        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#e7d4b7] text-[#785c35]"><CircleAlert size={18} /></div>
        <div><p className="text-xs font-bold text-[#604a2b]">E-belge iletimi kullanılamıyor</p><p className="mt-1 text-xs leading-5 text-[#625847]">Bu ekrandan oluşturulan e-Fatura ve e-İrsaliye kayıtları yalnızca yerel taslaktır. GİB'e gönderilmez. Bir e-belge sağlayıcısı tanımlandığında iletim özellikleri etkinleştirilebilir.</p></div>
        <span className="shrink-0 rounded-full border border-[#d0b78f] px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-[#7e6035]">Gönderim kapalı</span>
      </section>
      {queryErrors.map((message) => <p key={message} role="status" className="mb-3 rounded-md border border-[#ead7bf] bg-[#fbf4e9] px-4 py-2 text-[10px] text-[#795c35]">{message} Kaynak kimliği korunur.</p>)}
      <Section title="Yerel e-belge kuyruğu" description={`${workspace.electronicDocuments.length} yerel kayıt · sağlayıcı durumu API'den alınır`}>
        <div className="overflow-x-auto">
          {workspace.electronicDocuments.length ? (
            <table className="w-full min-w-[800px] text-left">
              <thead><tr className="bg-[#f5f1e9] text-[10px] uppercase tracking-wider text-muted-foreground"><th className="px-5 py-3 font-semibold">Kaynak belge</th><th className="px-3 py-3 font-semibold">Belge tipi</th><th className="px-3 py-3 font-semibold">Durum</th><th className="px-3 py-3 font-semibold">Sağlayıcı</th><th className="px-3 py-3 font-semibold">ETTN / GİB UUID</th><th className="px-5 py-3 text-right font-semibold">Oluşturma</th></tr></thead>
              <tbody className="divide-y divide-border">
                {workspace.electronicDocuments.map((doc) => {
                  const reference = resolveSourceReference(doc.sourceType, doc.sourceId);
                  return (
                    <tr key={doc.id} className="text-xs">
                      <td className="px-5 py-3">
                        {reference?.href ? (
                          <a href={reference.href} target="_top" rel="noreferrer" className="font-semibold text-[#456876] hover:underline" title={`${reference.linkLabel} ekranını aç`}>
                            {reference.displayType} · {reference.numberKind === 'document' ? 'Belge No' : 'Kayıt ID'}: {reference.displayNumber}
                          </a>
                        ) : (
                          <span className="font-mono-ui">{reference?.displayType ?? sourceTypeLabel(doc.sourceType)} · Kayıt ID: {reference?.displayNumber ?? doc.sourceId}</span>
                        )}
                        {reference?.orderNumber && <p className="mt-1 text-[10px] text-muted-foreground">Bağlı sipariş: <span className="font-mono-ui">{reference.orderNumber}</span></p>}
                        <p className="mt-1 text-[10px] text-muted-foreground">{doc.direction === 'outbound' ? 'Giden' : 'Gelen'} · Kaynak bağlantısı kayıtlı</p>
                      </td>
                      <td className="px-3 py-3">{doc.documentType === 'e_invoice' ? 'e-Fatura' : 'e-İrsaliye'}</td>
                      <td className="px-3 py-3"><Status value={doc.status} /></td>
                      <td className="px-3 py-3">{doc.provider}</td>
                      <td className="max-w-[220px] break-all px-3 py-3 font-mono-ui text-[10px]" title={doc.gibUuid ?? undefined}>{doc.gibUuid ?? 'Henüz atanmadı'}</td>
                      <td className="px-5 py-3 text-right text-muted-foreground">{formatDate(doc.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : <EmptyState title="E-belge taslağı yok" detail="Fatura veya sevkiyat kaydından taslak oluşturabilirsiniz. Bu işlem kaynağı değiştirmez." />}
        </div>
      </Section>
    </>
  );
}

function SalesInvoiceRuleTemplateForm({ workspace, liveMode, rule }: { workspace: AccountingWorkspace; liveMode: boolean; rule?: AccountingWorkspace['postingRules'][number] }) {
  const [netText, setNetText] = useState('10000');
  const [vatRate, setVatRate] = useState('20');
  const inputClass = 'mt-1.5 h-10 w-full rounded-md border border-border bg-background px-3 text-xs outline-none focus:border-[#ae8855] focus:ring-2 focus:ring-[#d8bc8e]/30';
  const accounts = workspace.chartAccounts.filter((account) => account.active);
  const accountByCode = new Map(accounts.map((account) => [account.code, account]));
  const requiredAccounts = [
    { field: 'receivableAccount', basis: 'invoice_gross', direction: 'debit', code: '120', role: 'Alıcılar', meaning: 'Fatura toplamı (KDV dahil)' },
    { field: 'salesAccount', basis: 'invoice_net', direction: 'credit', code: '600', role: 'Yurtiçi Satışlar', meaning: 'Satış geliri (KDV hariç)' },
    { field: 'vatAccount', basis: 'invoice_tax', direction: 'credit', code: '391', role: 'Hesaplanan KDV', meaning: 'Faturada hesaplanan vergi' },
  ];
  type RuleAccountField = 'receivableAccount' | 'salesAccount' | 'vatAccount';
  const initialAccount = (basis: string, code: string) => {
    const savedId = rule?.lines.find((line) => line.amountBasis === basis)?.chartAccountId;
    return (savedId && accounts.some((account) => account.id === savedId) ? savedId : accountByCode.get(code)?.id) ?? '';
  };
  const [selectedAccounts, setSelectedAccounts] = useState<Record<RuleAccountField, string>>({
    receivableAccount: initialAccount('invoice_gross', '120'),
    salesAccount: initialAccount('invoice_net', '600'),
    vatAccount: initialAccount('invoice_tax', '391'),
  });
  const missingAccounts = rule ? [] : requiredAccounts.filter((item) => !accountByCode.get(item.code));
  const selectedAccount = (field: RuleAccountField) => accounts.find((account) => account.id === selectedAccounts[field]);
  const selectedIds = Object.values(selectedAccounts).filter(Boolean);
  const duplicateAccountSelection = selectedIds.length === 3 && new Set(selectedIds).size < 3;
  const net = Number(netText.replace(',', '.'));
  const rate = Number(vatRate);
  const validAmounts = Number.isFinite(net) && net > 0 && Number.isFinite(rate) && rate >= 0 && rate <= 100;
  const tax = validAmounts ? Math.round(net * rate) / 100 : 0;
  const gross = validAmounts ? net + tax : 0;
  const formatted = (value: number) => money(value, 'TRY');

  return <>
    <section className="rounded-lg border border-[#d9c49e] bg-[#f7f0e3] p-4">
      <p className="text-[10px] font-bold uppercase tracking-[.13em] text-[#876431]">{rule ? 'Mevcut kural' : 'Hazır şablon'}</p>
      <h3 className="mt-1 font-display text-base font-bold">Yurtiçi satış faturası</h3>
      <p className="mt-1 text-[11px] leading-5 text-[#625847]">KDV dahil alacak, KDV hariç satış geliri ve hesaplanan KDV ayrı satırlarda kalır. Başlangıç eşleşmesi 120 / 600 / 391’dir; yalnızca etkin hesaplar seçilebilir.</p>
    </section>
    <label className="block text-[11px] font-semibold text-foreground">Kural adı
      <input required maxLength={180} name="ruleName" defaultValue={rule?.name ?? 'Yurtiçi satış faturası'} className={inputClass} />
    </label>
    <div className="grid gap-3 sm:grid-cols-3">
      {requiredAccounts.map((item) => {
        const field = item.field as RuleAccountField;
        return <label key={field} className="block text-[11px] font-semibold text-foreground">{item.role} · {item.code}
          <select required name={field} value={selectedAccounts[field]} onChange={(event) => setSelectedAccounts((current) => ({ ...current, [field]: event.target.value }))} className={inputClass}>
            <option value="">Hesap seçin</option>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}
          </select>
          <span className="mt-1 block text-[9px] font-normal text-muted-foreground">{item.meaning}</span>
        </label>;
      })}
    </div>
    {duplicateAccountSelection && <p role="alert" className="rounded-md border border-[#e5bca9] bg-[#fbefea] px-3 py-2 text-[10px] text-[#9f432c]">Alıcı, satış ve KDV için birbirinden farklı hesaplar seçin.</p>}
    <div className="grid gap-3 sm:grid-cols-[1fr_150px]">
      <label className="block text-[11px] font-semibold text-foreground">Örnek net fatura tutarı
        <input type="number" min="0.01" step="0.01" value={netText} onChange={(event) => setNetText(event.target.value)} className={inputClass} aria-label="Örnek net fatura tutarı" />
      </label>
      <label className="block text-[11px] font-semibold text-foreground">Örnek KDV oranı
        <select value={vatRate} onChange={(event) => setVatRate(event.target.value)} className={inputClass} aria-label="Örnek KDV oranı">
          <option value="0">0%</option><option value="1">1%</option><option value="10">10%</option><option value="20">20%</option>
        </select>
      </label>
    </div>
    <section className="overflow-hidden rounded-lg border border-border">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#f5f1e9] px-3.5 py-3">
        <div><p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Fiş önizlemesi</p><p className="mt-1 text-[10px] text-muted-foreground">Bu tutarlar yalnızca örnektir; gerçek fiş faturadaki tutarlardan hesaplanır.</p></div>
        <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${validAmounts ? 'bg-[#e5eddf] text-[#4d6d50]' : 'bg-[#f8e8e5] text-[#9a4a34]'}`}>{validAmounts ? `Toplam ${formatted(gross)}` : 'Geçerli bir tutar girin'}</span>
      </div>
      <div className="divide-y divide-border">
        {requiredAccounts.map((item, index) => {
          const amount = index === 0 ? gross : index === 1 ? net : tax;
          const direction = index === 0 ? 'Borç' : 'Alacak';
          const account = selectedAccount(item.field as RuleAccountField);
          return <div key={item.field} className="grid grid-cols-[minmax(0,1fr)_54px_100px] items-center gap-2 px-3.5 py-3 text-xs">
            <div className="min-w-0"><p className="truncate font-semibold">{item.role}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{account ? `${account.code} · ${account.name}` : `${item.code} · ${item.meaning}`}</p></div>
            <span className={`w-fit rounded px-2 py-1 text-[9px] font-bold ${direction === 'Borç' ? 'bg-[#e5eddf] text-[#4d6d50]' : 'bg-[#f5ead8] text-[#876431]'}`}>{direction}</span>
            <span className="text-right font-mono-ui text-[10px] tabular-nums">{formatted(amount)}</span>
          </div>;
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-[#edf3eb] px-3.5 py-3 text-[10px] font-bold text-[#4d6d50]">
        <span>Fiş dengeli · Borç ve alacak eşit</span><span>{formatted(gross)} = {formatted(net)} + {formatted(tax)}</span>
      </div>
    </section>
    <details className="rounded-lg border border-border bg-background px-3.5 py-3">
      <summary className="cursor-pointer text-[11px] font-semibold">Hesap kodları neden kullanılıyor?</summary>
      <p className="mt-2 text-[10px] leading-5 text-muted-foreground">120 müşteri alacağını, 600 yurtiçi satış gelirini, 391 hesaplanan KDV’yi izler. Canlı ortamda bu standart hesap kodları korunur. Şirketinize özel hesap planı için mali müşavirinizle doğrulayın.</p>
    </details>
    {missingAccounts.length > 0 && <p role="alert" className="rounded-md border border-[#e5bca9] bg-[#fbefea] px-3 py-2 text-[10px] leading-5 text-[#9f432c]">Yeni şablon için hesap planında şu etkin hesaplar eksik: {missingAccounts.map((item) => `${item.code} ${item.role}`).join(', ')}. Önce hesap planınızı tamamlayın.</p>}
    {liveMode
      ? <><input type="hidden" name="autoPost" value="off" /><p className="rounded-md border border-[#d9c49e] bg-[#f7f0e3] px-3 py-2 text-[10px] leading-5 text-[#775d35]">Canlı güvenliği: otomatik kesinleştirme kapalıdır. Kural kaydı geçmiş faturaları yeniden işlemez.</p></>
      : <><CheckField name="autoPost" label="Dengeli ve eşleşen fişleri otomatik kesinleştir" checked={rule?.autoPost ?? true} /><p className="-mt-2 text-[10px] leading-4 text-muted-foreground">Yalnızca aktif hesaplarla dengeli fiş oluşursa uygulanır. Kural değişikliği geçmiş faturaları veya fişleri yeniden işlemez.</p></>}
  </>;
}

function Modal({ title, close, onSubmit, pending, error, kind, workspace, environment, record, rule, deletion }: { title: string; close: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; pending: boolean; error: string; kind: string; workspace: AccountingWorkspace; environment: string; record?: AccountingChartAccount | OrganizationRecord; rule?: AccountingWorkspace['postingRules'][number]; deletion?: DeleteTarget }) {
  const inputClass = 'mt-1.5 h-10 w-full rounded-md border border-border bg-background px-3 text-xs outline-none focus:border-[#ae8855] focus:ring-2 focus:ring-[#d8bc8e]/30';
  const labelClass = 'block text-[11px] font-semibold text-foreground';
  const accounts = workspace.chartAccounts.filter((item) => item.active);
  const hasSalesTemplateAccounts = ['120', '600', '391'].every((code) => accounts.some((account) => account.code === code));
  const canSubmitRule = accounts.length >= 3 && (environment !== 'live' || hasSalesTemplateAccounts);
  const account = kind === 'account' ? record as AccountingChartAccount | undefined : undefined;
  const center = kind === 'center' ? record as AccountingWorkspace['responsibilityCenters'][number] | undefined : undefined;
  const cashAccount = kind === 'cash' ? record as AccountingWorkspace['cashAccounts'][number] | undefined : undefined;
  const catalog = kind === 'catalog' ? record as AccountingWorkspace['referenceCatalogs'][number] | undefined : undefined;
  const [catalogCategory, setCatalogCategory] = useState<AccountingReferenceCatalogInput['category']>(catalog?.category ?? 'manufacturer');
  const [catalogParentId, setCatalogParentId] = useState(catalog?.parentId ?? '');
  const excludedCatalogParentIds = new Set<string>();
  if (catalog) {
    const descendants = [catalog.id];
    excludedCatalogParentIds.add(catalog.id);
    while (descendants.length) {
      const parentId = descendants.pop();
      if (!parentId) continue;
      for (const child of workspace.referenceCatalogs) {
        if (child.parentId === parentId && !excludedCatalogParentIds.has(child.id)) {
          excludedCatalogParentIds.add(child.id);
          descendants.push(child.id);
        }
      }
    }
  }
  const catalogParentOptions = workspace.referenceCatalogs.filter((item) =>
    item.category === 'business_partner_group' &&
    !excludedCatalogParentIds.has(item.id),
  );
  return <div className="fixed inset-0 z-50 grid place-items-center bg-[#142333]/45 p-4" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><div className="max-h-[92dvh] w-full max-w-[620px] overflow-y-auto rounded-xl border border-border bg-card shadow-2xl"><div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-card px-5 py-4"><div><p className="text-[9px] font-bold uppercase tracking-[.15em] text-[#997344]">FVYS · Muhasebe</p><h2 id="dialog-title" className="mt-1 font-display text-lg font-extrabold">{title}</h2></div><button onClick={close} className="grid size-8 place-items-center rounded-md hover:bg-muted" aria-label="Pencereyi kapat"><X size={17} /></button></div>
    <form onSubmit={onSubmit} className="space-y-4 p-5">
      {kind === 'account' && <><div className="grid gap-4 sm:grid-cols-2"><label className={labelClass}>Hesap kodu<input required maxLength={40} name="code" defaultValue={account?.code} className={inputClass} /></label><label className={labelClass}>Hesap adı<input required maxLength={180} name="name" defaultValue={account?.name} className={inputClass} /></label></div><div className="grid gap-4 sm:grid-cols-2"><label className={labelClass}>Hesap sınıfı<select name="accountClass" defaultValue={account?.accountClass ?? 'asset'} className={inputClass}><option value="asset">Varlık</option><option value="liability">Yükümlülük</option><option value="equity">Özkaynak</option><option value="revenue">Gelir</option><option value="expense">Gider</option></select></label><label className={labelClass}>Üst hesap<select name="parentId" defaultValue={account?.parentId ?? ''} className={inputClass}><option value="">Üst hesap yok</option>{accounts.filter((item) => item.id !== account?.id).map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label></div><div className="flex gap-5"><CheckField name="active" label="Aktif" checked={account?.active ?? true} /><CheckField name="isControlAccount" label="Kontrol hesabı" checked={account?.isControlAccount ?? false} /></div></>}
      {kind === 'center' && <div className="grid gap-4 sm:grid-cols-2"><label className={labelClass}>Merkez kodu<input required name="code" maxLength={40} defaultValue={center?.code} className={inputClass} data-testid="input-center-code" /></label><label className={labelClass}>Merkez adı<input required name="name" maxLength={180} defaultValue={center?.name} className={inputClass} data-testid="input-center-name" /></label>{center && <div className="sm:col-span-2"><CheckField name="active" label="Aktif" checked={center.active} /></div>}<p className="sm:col-span-2 text-[10px] leading-5 text-muted-foreground">{center ? 'Şube bağlantısı korunur. Kullanılan merkez silinemez; isterseniz pasifleştirebilirsiniz.' : 'Yeni merkez, şirket geneli sorumluluk merkezi olarak kaydedilir.'}</p></div>}
      {kind === 'cash' && <><div className="grid gap-4 sm:grid-cols-2"><label className={labelClass}>Hesap tipi<select name="accountType" defaultValue={cashAccount?.accountType ?? 'bank'} className={inputClass}><option value="bank">Banka</option><option value="cash">Kasa</option></select></label><label className={labelClass}>Kod<input required name="code" maxLength={40} defaultValue={cashAccount?.code} className={inputClass} /></label></div><label className={labelClass}>Hesap adı<input required name="name" maxLength={180} defaultValue={cashAccount?.name} className={inputClass} /></label><div className="grid gap-4 sm:grid-cols-2"><label className={labelClass}>Banka adı<input name="bankName" maxLength={160} defaultValue={cashAccount?.bankName ?? ''} className={inputClass} /></label><label className={labelClass}>IBAN<input name="iban" maxLength={40} defaultValue={cashAccount?.iban ?? ''} className={inputClass} /></label></div><div className="grid gap-4 sm:grid-cols-2"><label className={labelClass}>Para birimi<input required minLength={3} maxLength={3} name="currencyCode" defaultValue={cashAccount?.currencyCode ?? 'TRY'} className={inputClass} /></label><label className={labelClass}>Defter hesabı<select name="chartAccountId" defaultValue={cashAccount?.chartAccountId ?? ''} className={inputClass}><option value="">Bağlantı seçilmedi</option>{accounts.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label></div>{cashAccount && <CheckField name="active" label="Aktif" checked={cashAccount.active} />}</>}
       {kind === 'rule' && <SalesInvoiceRuleTemplateForm workspace={workspace} liveMode={environment === 'live'} rule={rule} />}
      {kind === 'voucher' && <><div className="grid gap-4 sm:grid-cols-3"><label className={labelClass}>Fiş tarihi<input required type="date" name="voucherDate" defaultValue={new Date().toISOString().slice(0, 10)} className={inputClass} /></label><label className={labelClass}>Para birimi<input required minLength={3} maxLength={3} name="currencyCode" defaultValue="TRY" className={inputClass} /></label><label className={`${labelClass} sm:col-span-1`}>Açıklama<input required name="description" maxLength={1000} className={inputClass} /></label></div><div className="grid gap-3 sm:grid-cols-2">{[1, 2].map((n) => <div key={n} className="rounded-lg border border-border bg-background p-3"><p className="mb-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Yevmiye satırı {n}</p><label className={labelClass}>Hesap<select required name={`account${n}`} className={inputClass}><option value="">Hesap seçin</option>{accounts.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select></label><label className={`${labelClass} mt-3`}>Satır açıklaması<input name={`lineDescription${n}`} className={inputClass} /></label><div className="mt-3 grid grid-cols-2 gap-2"><label className={labelClass}>Borç<input type="number" min="0" step="0.01" name={`debit${n}`} defaultValue={n === 1 ? '' : '0'} className={inputClass} /></label><label className={labelClass}>Alacak<input type="number" min="0" step="0.01" name={`credit${n}`} defaultValue={n === 2 ? '' : '0'} className={inputClass} /></label></div></div>)}</div><p className="text-[10px] leading-5 text-muted-foreground">Taslak kaydedilebilir; yalnızca borç ve alacak toplamları eşit olan taslaklar deftere aktarılabilir.</p></>}
      {kind === 'document' && <><div className="rounded-lg border border-[#dfcba8] bg-[#f4ead9] p-3 text-[11px] leading-5 text-[#655640]">Yerel taslak oluşturulur. Bu işlem e-belgeyi GİB'e iletmez; harici gönderim sağlayıcısı henüz etkin değil.</div><label className={labelClass}>Kaynak tipi<select name="sourceType" className={inputClass}><option value="invoice">FVYS faturası → e-Fatura</option><option value="shipment">FVYS sevkiyatı → e-İrsaliye</option></select></label><label className={labelClass}>Mevcut kaynak kayıt kimliği<input required name="sourceId" className={inputClass} placeholder="FVYS kayıt kimliği" /></label><p className="text-[10px] text-muted-foreground">Kaynak kimliğini mevcut fatura veya sevkiyat kaydından alın. Operasyon kaydı burada tekrar oluşturulmaz.</p></>}
      {kind === 'catalog' && <>
        <label className={labelClass}>Kategori<select name="category" value={catalogCategory} onChange={(event) => {
          const nextCategory = event.target.value as AccountingReferenceCatalogInput['category'];
          setCatalogCategory(nextCategory);
          if (nextCategory !== 'business_partner_group') setCatalogParentId('');
        }} className={inputClass}><option value="manufacturer">Üretici</option><option value="stock_reyon">Stok reyonu</option><option value="stock_sector">Stok sektörü</option><option value="business_partner_group">Cari grup</option></select></label>
        <div className="grid gap-4 sm:grid-cols-2"><label className={labelClass}>Referans kodu<input required name="code" maxLength={40} defaultValue={catalog?.code} className={inputClass} data-testid="input-catalog-code" /></label><label className={labelClass}>Referans adı<input required name="name" maxLength={180} defaultValue={catalog?.name} className={inputClass} data-testid="input-catalog-name" /></label></div>
        <label className={labelClass}>Açıklama<textarea name="description" maxLength={1000} defaultValue={catalog?.description ?? ''} rows={3} className={`${inputClass} h-auto min-h-20 resize-y py-2`} data-testid="input-catalog-description" /></label>
        <CheckField name="active" label="Aktif" checked={catalog?.active ?? true} />
        <label className={labelClass}>Üst grup (isteğe bağlı)<select name="parentId" value={catalogParentId} onChange={(event) => setCatalogParentId(event.target.value)} disabled={catalogCategory !== 'business_partner_group'} className={`${inputClass} disabled:cursor-not-allowed disabled:opacity-60`} data-testid="select-catalog-parent">
          <option value="">Üst grup yok</option>
          {catalogParentOptions.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}{item.active ? '' : ' (Pasif)'}</option>)}
        </select>
        <p className="text-[10px] leading-5 text-muted-foreground">{catalogCategory !== 'business_partner_group' ? 'Üst grup yalnızca cari gruplarında kullanılabilir.' : 'Kayıt kendisini veya kendi alt gruplarından birini üst grup olarak seçemez.'}</p></label>
      </>}
      {kind === 'delete' && deletion && <div className="space-y-3"><div className="rounded-lg border border-[#e5bca9] bg-[#fbefea] p-4"><p className="text-sm font-bold text-[#873a2d]">{deletion.label}</p><p className="mt-1 text-xs leading-5 text-[#795046]">Bu tanım silinecek. Bağlı muhasebe veya operasyon kaydı varsa sistem silmeyi reddeder; mevcut kayıt geçmişi korunur.</p></div><p className="text-xs text-muted-foreground">Sorumluluk merkezini kullanıldığı kayıtlardan dolayı silemezseniz, düzenleyip pasifleştirebilirsiniz.</p></div>}
      {error && <p role="alert" className="rounded-md border border-[#e5bca9] bg-[#fbefea] px-3 py-2 text-xs text-[#9f432c]">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-border pt-4"><button type="button" onClick={close} className="rounded-md border border-border px-3.5 py-2 text-xs font-semibold hover:bg-muted" data-testid="button-cancel-master-dialog">Vazgeç</button><button disabled={pending || (kind === 'rule' && !canSubmitRule)} type="submit" data-testid={kind === 'delete' ? 'button-confirm-delete-master' : 'button-save-master'} className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${kind === 'delete' ? 'bg-[#a94231] hover:bg-[#8d3528]' : 'bg-primary text-primary-foreground'}`}>{pending && <RefreshCw size={13} className="animate-spin" />}{pending ? 'İşleniyor…' : kind === 'delete' ? 'Kaydı sil' : kind === 'rule' ? rule ? 'Değişiklikleri kaydet' : 'Şablonu oluştur' : record ? 'Değişiklikleri kaydet' : 'Oluştur'}</button></div>
    </form>
  </div></div>;
}
function CheckField({ name, label, checked }: { name: string; label: string; checked: boolean }) {
  return <label className="inline-flex items-center gap-2 text-xs"><input name={name} type="checkbox" defaultChecked={checked} className="size-4 accent-[#31495c]" />{label}</label>;
}
function Status({ value }: { value: string }) {
  const translations: Record<string, string> = { draft: 'Taslak', posted: 'Kaydedildi', reversed: 'Ters kayıt', active: 'Aktif', inactive: 'Pasif', needs_mapping: 'Eşleştirme gerekli', error: 'Hata', ready: 'Hazır', queued: 'Kuyrukta', sent: 'İletildi', accepted: 'Kabul', rejected: 'Reddedildi', provider_unavailable: 'Sağlayıcı yok' };
  const tone = ['posted', 'active', 'accepted', 'ready'].includes(value) ? 'bg-[#e5eddf] text-[#4d6d50]' : ['error', 'rejected', 'provider_unavailable'].includes(value) ? 'bg-[#f5e4dd] text-[#9a4a34]' : ['needs_mapping'].includes(value) ? 'bg-[#f5ead8] text-[#876431]' : 'bg-[#e9e9e3] text-[#62665f]';
  return <span className={`inline-flex rounded-full px-2 py-1 text-[9px] font-bold ${tone}`}>{translations[value] ?? value}</span>;
}
function modalTitle(kind: string, editing = false) {
  const titles: Record<string, [string, string]> = {
    account: ['Hesap ekle', 'Hesap kaydını düzenle'],
    center: ['Sorumluluk merkezi ekle', 'Sorumluluk merkezini düzenle'],
    cash: ['Banka / kasa hesabı ekle', 'Banka / kasa hesabını düzenle'],
    catalog: ['Referans kaydı ekle', 'Referans kaydını düzenle'],
    rule: ['Yurtiçi satış faturası şablonu', 'Yurtiçi satış kuralını düzenle'],
    voucher: ['Taslak fiş oluştur', 'Taslak fişi düzenle'],
    document: ['E-belge taslağı oluştur', 'E-belge taslağını düzenle'],
  };
  return titles[kind]?.[editing ? 1 : 0] ?? 'Yeni kayıt';
}
function dialogTitle(dialog: AccountingDialogState) {
  if (dialog.deletion) {
    const labels: Record<OrganizationRecordKind, string> = { center: 'Sorumluluk merkezi', cash: 'Banka / kasa hesabı', catalog: 'Referans kaydı' };
    return `${labels[dialog.deletion.kind]} sil`;
  }
  if (dialog.rule) return modalTitle('rule', true);
  return modalTitle(dialog.kind, Boolean(dialog.record));
}
function classLabel(value: string) { return ({ asset: 'Varlık', liability: 'Yükümlülük', equity: 'Özkaynak', revenue: 'Gelir', expense: 'Gider' } as Record<string, string>)[value] ?? value; }
function basisLabel(value: string) { return ({ invoice_gross: 'Fatura toplamı (KDV dahil)', invoice_net: 'Net satış (KDV hariç)', invoice_tax: 'KDV tutarı' } as Record<string, string>)[value] ?? value; }
function postingEventLabel(value: string) { return ({ sales_invoice_issued: 'Yurtiçi satış faturası düzenlenince' } as Record<string, string>)[value] ?? value; }
function formatDate(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('tr-TR'); }
function money(value: number, currency: string) { return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: currency || 'TRY', maximumFractionDigits: 2 }).format(Number(value) || 0); }

function Router() {
  return <ErrorBoundaryRoute><Switch>
    <Route path="/sign-in" component={SignInScreen} />
    <Route path="/" component={() => <AuthGate><AppFrame /></AuthGate>} />
    <Route path="/chart-of-accounts" component={() => <AuthGate><AppFrame /></AuthGate>} />
    <Route path="/posting-rules" component={() => <AuthGate><AppFrame /></AuthGate>} />
    <Route path="/vouchers" component={() => <AuthGate><AppFrame /></AuthGate>} />
    <Route path="/organization" component={() => <AuthGate><AppFrame /></AuthGate>} />
    <Route path="/electronic-documents" component={() => <AuthGate><AppFrame /></AuthGate>} />
    <Route path="/partners" component={() => <AuthGate><AppFrame /></AuthGate>} />
    <Route path="/sales-invoices" component={() => <AuthGate><AppFrame /></AuthGate>} />
    <Route path="/sales-delivery-notes" component={() => <AuthGate><AppFrame /></AuthGate>} />
    <Route path="/purchase-invoices" component={() => <AuthGate><AppFrame /></AuthGate>} />
    <Route path="/purchase-delivery-notes" component={() => <AuthGate><AppFrame /></AuthGate>} />
    <Route component={NotFound} />
  </Switch></ErrorBoundaryRoute>;
}

function App() {
  if (!clerkPubKey) return <div className="grid min-h-[100dvh] place-items-center bg-background p-6 text-center"><div><p className="font-display text-xl font-bold">Giriş yapılandırması gerekli</p><p className="mt-2 text-sm text-muted-foreground">FVYS Muhasebe, mevcut Clerk yapılandırması olmadan açılamaz.</p></div></div>;
  return <QueryClientProvider client={queryClient}><TooltipProvider><WouterRouter base={basePath}><ClerkProvider publishableKey={clerkPubKey} proxyUrl={clerkProxyUrl} appearance={clerkAppearance} signInUrl={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-in`} routerPush={(to) => navigateClerk(to)} routerReplace={(to) => navigateClerk(to, true)}><SessionIdleLogoutGuard /><Router /></ClerkProvider></WouterRouter><SupportContactEdgeMenu whatsappUrl={supportWhatsappUrl} edge="right" /><Toaster /></TooltipProvider></QueryClientProvider>;
}

export default App;
