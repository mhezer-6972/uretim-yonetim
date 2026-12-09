import { useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useUser } from '@clerk/react';
import { Activity, ArrowRight, BookOpen, Boxes, Building2, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, ClipboardList, Factory, FileBarChart, FileText, LayoutDashboard, MapPin, Menu, PackageCheck, Settings2, ShieldCheck, Truck, UsersRound, Workflow } from 'lucide-react';
import { Brand, Monogram } from '@/components/brand';
import { getGetBranchQueryKey, getGetBranchesQueryKey, getGetMailAuthorizationAlertQueryKey, getGetProjectAdminSettingsQueryKey, useGetBranch, useGetBranches, useGetCompanyBranding, useGetMailAuthorizationAlert, useGetProjectAdminSettings } from '@workspace/api-client-react';
import { getClerkUserNameParts } from '@/lib/clerk-user';
import { rememberCompanyDisplayName } from '@/lib/company-branding-logo-cache';
import { canEmployeeAccessMenu } from '@/lib/employee-menu-permissions';
import { useSignedInOrganizationContext } from '@/lib/use-signed-in-organization-context';
import { UserAccountMenu } from '@/components/user-account-menu';
import { DatabaseEnvironmentBadge } from '@/components/database-environment-badge';
import { QuickAccessPanel } from '@/components/quick-access-panel';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { clearProductionBranchContext, selectedProductionBranchId, switchProductionBranch } from '@/lib/database-environment';
import type { EmployeeMenuAction, EmployeeMenuKey } from '@/lib/employee-menu-permissions';

type NavigationLink = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  menu: EmployeeMenuKey;
  action?: EmployeeMenuAction;
  external?: boolean;
  highlight?: boolean;
};

type NavigationGroup = { title: string; items: NavigationLink[] };
type NavigationModule = {
  id: string;
  title: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  groups: NavigationGroup[];
};

function HeaderContextItem({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="flex w-fit max-w-full min-w-0 items-center gap-1.5 rounded-md border border-border/80 bg-background/70 px-2 py-1" data-testid={`header-context-${label.toLocaleLowerCase('tr-TR').replaceAll(' ', '-')}`}>
      <Icon className="size-3 shrink-0 text-primary" />
      <span className="shrink-0 text-[8px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className="max-w-[150px] truncate text-[10px] font-semibold text-foreground" title={value}>{value}</span>
    </div>
  );
}

function HeaderContextDropdown({
  label,
  value,
  icon: Icon,
  children,
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex w-fit max-w-full min-w-0 items-center gap-1.5 rounded-md border border-border/80 bg-background/70 px-2 py-1 text-left hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-testid={`header-context-${label.toLocaleLowerCase('tr-TR').replaceAll(' ', '-')}`}
          aria-label={`${label}: ${value}`}
        >
          <Icon className="size-3 shrink-0 text-primary" />
          <span className="shrink-0 text-[8px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
          <span className="max-w-[150px] truncate text-[10px] font-semibold text-foreground" title={value}>{value}</span>
          <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-1rem)]">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const dashboardNavigation: NavigationLink = {
  href: '/dashboard',
  label: 'Gösterge paneli',
  icon: LayoutDashboard,
  menu: 'dashboard',
};

const navigationModules: NavigationModule[] = [
  {
    id: 'stock',
    title: 'Stok Yönetimi',
    icon: Boxes,
    groups: [
      { title: 'Kartlar ve reçeteler', items: [
        { href: '/stock', label: 'Stok kartları', icon: Boxes, menu: 'stock' },
        { href: '/recipes', label: 'Ürün reçeteleri', icon: PackageCheck, menu: 'recipes' },
        { href: '/mrp-recipes', label: 'MRP reçeteleri', icon: PackageCheck, menu: 'mrpRecipes' },
      ] },
      { title: 'Evraklar ve hareketler', items: [
        { href: '/stock?view=movements', label: 'Stok hareketleri', icon: Workflow, menu: 'stock', action: 'edit' },
      ] },
      { title: 'Sayım işleri', items: [
        { href: '/stock?view=counts', label: 'Stok sayımı', icon: ClipboardList, menu: 'stock', action: 'edit' },
      ] },
      { title: 'Depo ve raf tanımları', items: [
        { href: '/stock?view=warehouses', label: 'Depolar', icon: Boxes, menu: 'stock' },
        { href: '/stock?view=locations', label: 'Raflar ve lokasyonlar', icon: Building2, menu: 'stock', action: 'edit' },
      ] },
      { title: 'Fiyat ve barkod', items: [
        { href: '/stock?view=prices', label: 'Fiyat listeleri', icon: FileText, menu: 'stock' },
        { href: '/stock?view=barcodes', label: 'Barkod etiketleri', icon: PackageCheck, menu: 'stock' },
      ] },
    ],
  },
  {
    id: 'purchasing',
    title: 'Satınalma Yönetimi',
    icon: PackageCheck,
    groups: [{ title: 'Tedarik ve mal kabul', items: [
      { href: '/receiving', label: 'Satın alma siparişleri ve mal kabul', icon: PackageCheck, menu: 'stock' },
    ] }],
  },
  {
    id: 'sales',
    title: 'Satış Yönetimi',
    icon: ClipboardList,
    groups: [{ title: 'Satış akışı', items: [
      { href: '/orders', label: 'Müşteri siparişleri', icon: ClipboardList, menu: 'orders' },
      { href: '/shipments', label: 'Sevkiyat', icon: Truck, menu: 'shipments' },
      { href: '/invoices', label: 'Satış faturaları', icon: FileText, menu: 'invoices' },
    ] }],
  },
  {
    id: 'finance',
    title: 'Finans Yönetimi',
    icon: BookOpen,
    groups: [
      { title: 'Cari hesaplar', items: [
        { href: '/accounts', label: 'Müşteri ve tedarikçiler', icon: UsersRound, menu: 'accounts' },
      ] },
      { title: 'Muhasebe', items: [
        { href: '/accounting/', label: 'Muhasebe paneli', icon: BookOpen, menu: 'accounting', external: true },
      ] },
    ],
  },
  {
    id: 'production',
    title: 'Üretim Yönetimi',
    icon: Factory,
    groups: [
      { title: 'Stok yönetimi', items: [
        { href: '/stock', label: 'Ürün tanıtımı', icon: PackageCheck, menu: 'stock', highlight: false },
        { href: '/recipes', label: 'Reçeteler', icon: PackageCheck, menu: 'recipes', highlight: false },
        { href: '/mrp-recipes', label: 'MRP reçeteleri', icon: PackageCheck, menu: 'mrpRecipes', highlight: false },
      ] },
      { title: 'İşyeri tanıtımı', items: [
        { href: '/definitions', label: 'İşyeri ve üretim tanımları', icon: Settings2, menu: 'definitions' },
      ] },
      { title: 'Planlama ve izleme', items: [
        { href: '/planning', label: 'Üretim ve malzeme planlama', icon: CalendarDays, menu: 'planning' },
        { href: '/work-orders', label: 'İş emirleri', icon: Factory, menu: 'workOrders' },
        { href: '/operations', label: 'Operasyon / üretim föyü takibi', icon: Workflow, menu: 'operations' },
      ] },
      { title: 'Kalite kontrol', items: [
        { href: '/quality-dashboard', label: 'Kalite özeti', icon: Activity, menu: 'quality' },
        { href: '/quality', label: 'Kalite operasyonları', icon: ShieldCheck, menu: 'quality' },
      ] },
    ],
  },
  {
    id: 'decision-support',
    title: 'Karar Destek Sistemi',
    icon: FileBarChart,
    groups: [{ title: 'Raporlar ve analizler', items: [
      { href: '/reports', label: 'Yönetim raporları', icon: FileBarChart, menu: 'reports' },
    ] }],
  },
  {
    id: 'system',
    title: 'Sistem',
    icon: Settings2,
    groups: [
      { title: 'İşyeri yönetimi', items: [
        { href: '/organization', label: 'Organizasyon', icon: Building2, menu: 'organization' },
      ] },
      { title: 'Tercihler', items: [
        { href: '/settings', label: 'Ayarlar', icon: Settings2, menu: 'settings' },
      ] },
    ],
  },
];

function normalizedPath(path: string) {
  const withoutTrailingSlash = path.replace(/\/+$/, '');
  return withoutTrailingSlash || '/';
}

const stockNavigationViews = new Set(['cards', 'movements', 'prices', 'barcodes', 'warehouses', 'counts', 'locations']);

function stockViewFromUrl() {
  const view = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('view');
  return view && stockNavigationViews.has(view) ? view : 'cards';
}

function isNavigationLinkActive(href: string, location: string, currentStockView: string) {
  const [targetPath, targetQuery = ''] = href.split('?');
  const currentPath = normalizedPath(location.split('?')[0] ?? '/');
  const normalizedTarget = normalizedPath(targetPath);
  if (currentPath !== normalizedTarget && !currentPath.startsWith(`${normalizedTarget}/`)) return false;

  const targetView = new URLSearchParams(targetQuery).get('view');
  if (normalizedTarget === '/stock') {
    return targetView ? currentStockView === targetView : currentStockView === 'cards';
  }
  return true;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [currentStockView, setCurrentStockView] = useState(stockViewFromUrl);
  const [location] = useLocation();
  const isDashboard = normalizedPath(location.split('?')[0] ?? '/') === '/dashboard';
  const { user } = useUser();
  const organization = useSignedInOrganizationContext();
  const branding = useGetCompanyBranding();
  const brandName = branding.data?.displayName || 'Üretim Yönetimi';
  const isOwner = Boolean(organization.data?.isOwner);
  const branchId = organization.data?.branchId ?? '';
  const branch = useGetBranch(branchId, {
    query: {
      queryKey: getGetBranchQueryKey(branchId),
      enabled: Boolean(branchId),
      staleTime: 60_000,
      refetchOnWindowFocus: true,
    },
  });
  const branches = useGetBranches({
    query: {
      queryKey: getGetBranchesQueryKey(),
      enabled: isOwner,
      staleTime: 60_000,
      refetchOnWindowFocus: true,
    },
  });
  const selectedBranchId = isOwner ? selectedProductionBranchId() : null;
  const selectedBranch = branches.data?.find((item) => item.id === selectedBranchId && item.status === 'active');
  const [branchSwitchError, setBranchSwitchError] = useState('');
  useEffect(() => {
    if (!organization.data?.isOwner || !selectedBranchId || !branches.isSuccess) return;
    if (!branches.data.some((item) => item.id === selectedBranchId && item.status === 'active')) {
      clearProductionBranchContext();
      window.location.assign(`${import.meta.env.BASE_URL}dashboard`);
    }
  }, [branches.data, branches.isSuccess, organization.data?.isOwner, selectedBranchId]);
  const companyContext = organization.data?.company?.name
    ?? (organization.isLoading ? 'Yükleniyor…' : 'Firma bilgisi yok');
  const branchContext = !organization.data
    ? 'Yükleniyor…'
    : organization.data.isOwner
      ? selectedBranchId
        ? selectedBranch
          ? `${selectedBranch.code} · ${selectedBranch.name}`
          : branches.isError
            ? 'Şube bilgisi alınamadı'
            : 'Şube doğrulanıyor…'
        : 'Tüm şubeler'
      : branchId
      ? branch.data
        ? `${branch.data.code} · ${branch.data.name}`
        : branch.isError
          ? 'Şube bilgisi alınamadı'
          : 'Yükleniyor…'
      : organization.data.isOwner
        ? 'Tüm şubeler'
        : 'Firma geneli';
  const fiscalYear = String(new Date().getFullYear());
  const employee = organization.data?.employee;
  const projectAdminSettings = useGetProjectAdminSettings({
    query: {
      queryKey: getGetProjectAdminSettingsQueryKey(),
      enabled: Boolean(user),
      retry: false,
      staleTime: 60_000,
      refetchOnWindowFocus: true,
    },
  });
  const hiddenMenus = new Set(projectAdminSettings.data?.hiddenMenus ?? []);
  const navigationOrder = projectAdminSettings.data?.navigationOrder
    ?? [dashboardNavigation.menu, ...navigationModules.flatMap((module) => module.groups.flatMap((group) => group.items.map((item) => item.menu)))];
  const navigationIndex = new Map(navigationOrder.map((menu, index) => [menu, index]));
  const iconRegistry = {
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
  const configuredModules = navigationModules
    .map((module) => ({
      ...module,
      groups: module.groups
        .map((group) => ({
          ...group,
          items: group.items
            .filter((item) => !hiddenMenus.has(item.menu))
            .sort((left, right) => (navigationIndex.get(left.menu) ?? 999) - (navigationIndex.get(right.menu) ?? 999)),
        }))
        .filter((group) => group.items.length > 0)
        .sort((left, right) => {
          const leftIndex = Math.min(...left.items.map((item) => navigationIndex.get(item.menu) ?? 999));
          const rightIndex = Math.min(...right.items.map((item) => navigationIndex.get(item.menu) ?? 999));
          return leftIndex - rightIndex;
        }),
    }))
    .filter((module) => module.groups.length > 0);
  const isCompanyAdmin = Boolean(
    organization.data?.isOwner || employee?.role === 'admin',
  );
  const gmailAuthorizationAlert = useGetMailAuthorizationAlert({
    query: {
      queryKey: getGetMailAuthorizationAlertQueryKey(),
      enabled: isCompanyAdmin,
      refetchInterval: 15_000,
      refetchOnWindowFocus: true,
      retry: false,
    },
  });
  const visibleModules: NavigationModule[] = organization.data?.isOwner
    ? configuredModules
    : employee
      ? configuredModules
          .map((module) => ({
            ...module,
            groups: module.groups
              .map((group) => ({
                ...group,
                items: group.items.filter((item) =>
                  canEmployeeAccessMenu(employee.role, employee.menuPermissions, item.menu, item.action ?? 'view'),
                ),
              }))
              .filter((group) => group.items.length > 0),
          }))
          .filter((module) => module.groups.length > 0)
      : hiddenMenus.has('organization')
        ? []
        : [{
            id: 'workspace',
            title: 'Çalışma alanı',
            icon: Building2,
            groups: [{ title: 'İşyeri yönetimi', items: [{ href: '/organization', label: 'Organizasyon', icon: Building2, menu: 'organization' }] }],
          }];
  const showDashboardNavigation = !hiddenMenus.has('dashboard') && (
    organization.data?.isOwner === true ||
    Boolean(employee && canEmployeeAccessMenu(employee.role, employee.menuPermissions, 'dashboard', 'view'))
  );
  const userEmail = user?.primaryEmailAddress?.emailAddress;
  const { firstName, lastName } = getClerkUserNameParts(user);
  const userInitials = [firstName[0], lastName[0]].filter(Boolean).join('').toLocaleUpperCase()
    || userEmail?.[0]?.toLocaleUpperCase()
    || '?';
  const userRole = organization.data?.isOwner ? 'Şirket sahibi'
    : employee?.role === 'admin' ? 'Yönetici'
    : employee?.role === 'operator' ? 'Operatör'
    : employee?.role || 'Kullanıcı';
  useEffect(() => {
    const previousTitle = document.title;
    document.title = brandName;
    return () => { document.title = previousTitle; };
  }, [brandName]);
  useEffect(() => {
    if (branding.data?.displayName === undefined) return;
    rememberCompanyDisplayName(
      branding.data.displayName === 'Üretim Yönetimi' ? null : branding.data.displayName,
    );
  }, [branding.data?.displayName]);
  const activeModule = visibleModules.find((module) =>
    module.groups.some((group) => group.items.some((item) => item.highlight !== false && isNavigationLinkActive(item.href, location, currentStockView))),
  );
  const activeGroup = activeModule?.groups.find((group) =>
    group.items.some((item) => item.highlight !== false && isNavigationLinkActive(item.href, location, currentStockView)),
  );
  const activeGroupKey = activeModule && activeGroup ? `${activeModule.id}:${activeGroup.title}` : undefined;
  const [expandedModules, setExpandedModules] = useState(() => new Set<string>());
  const [expandedGroups, setExpandedGroups] = useState(() => new Set<string>());
  useEffect(() => {
    const updateStockView = (event: Event) => {
      const requestedView = (event as CustomEvent<string>).detail;
      if (stockNavigationViews.has(requestedView)) setCurrentStockView(requestedView);
    };
    window.addEventListener('production:stock-tab-change', updateStockView);
    return () => window.removeEventListener('production:stock-tab-change', updateStockView);
  }, []);
  useEffect(() => {
    if (activeModule) {
      setExpandedModules((current) => new Set(current).add(activeModule.id));
    }
    if (activeGroupKey) {
      setExpandedGroups((current) => new Set(current).add(activeGroupKey));
    }
  }, [activeGroupKey, activeModule?.id]);
  const toggleModule = (moduleId: string) => {
    if (collapsed) {
      setCollapsed(false);
      setExpandedModules((current) => new Set(current).add(moduleId));
      return;
    }
    setExpandedModules((current) => {
      const next = new Set(current);
      if (next.has(moduleId)) next.delete(moduleId);
      else next.add(moduleId);
      return next;
    });
  };
  const toggleGroup = (groupKey: string) => {
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };
  const compact = projectAdminSettings.data?.density === 'compact';
  const contentWidth = projectAdminSettings.data?.contentWidth === 'standard' ? 'max-w-[1280px]' : 'max-w-[1800px]';
  const mainPadding = compact ? 'p-2 md:p-3' : 'p-3 md:p-5';
  const mainLayout = isDashboard
    ? `mx-auto ${contentWidth} ${mainPadding}`
    : `w-full max-w-none ${mainPadding} xl:pr-[2cm]`;
  const links = (items: NavigationLink[]) => items.map(({ href, label, icon: OriginalIcon, menu, external, highlight }) => {
    const iconName = menu ? projectAdminSettings.data?.iconOverrides[menu] : undefined;
    const Icon = iconName ? iconRegistry[iconName as keyof typeof iconRegistry] ?? OriginalIcon : OriginalIcon;
    const isActive = highlight !== false && isNavigationLinkActive(href, location, currentStockView);
    const className = `group flex items-center gap-2.5 rounded-md px-2.5 ${compact ? 'py-1.5' : 'py-2'} text-[11px] transition ${isActive ? 'bg-[#2986b9] font-bold text-white shadow-[inset_3px_0_0_hsl(180_65%_65%)]' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`;
    const content = <>
      <Icon className="size-[15px] shrink-0" strokeWidth={1.8} /><span className={collapsed ? 'sr-only' : ''}>{label}</span>
    </>;
    const handleNavigation = () => {
      setOpen(false);
      const [path, query = ''] = href.split('?');
      if (normalizedPath(path) === '/stock') {
        const requestedView = new URLSearchParams(query).get('view') ?? 'cards';
        window.dispatchEvent(new CustomEvent('production:stock-tab-change', { detail: requestedView }));
      }
    };
    return (
      external
        ? <a key={`${href}-${label}`} href={href} onClick={handleNavigation} className={className} data-testid={`link-nav-${label}`}>{content}</a>
        : <Link key={`${href}-${label}`} href={href} onClick={handleNavigation} className={className} data-testid={`link-nav-${label}`}>{content}</Link>
  );});
  return (
    <div className="min-h-[100dvh] bg-background">
      <aside className={`fixed inset-y-0 left-0 z-40 flex flex-col bg-sidebar transition-all duration-200 ${collapsed ? 'w-[68px]' : 'w-[220px]'} ${open ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}`}>
        <div className="flex h-[64px] items-center border-b border-sidebar-border px-4"><Brand light brandName={brandName} logoUrl={branding.data?.logoUrl} compact={collapsed} /></div>
        <div className="flex-1 overflow-y-auto px-2.5 py-5">
          {organization.isPending ? <div className="space-y-3 px-2.5" data-testid="status-navigation-loading"><div className="skeleton h-7 rounded-md opacity-20" /><div className="skeleton h-7 rounded-md opacity-20" /></div> : showDashboardNavigation || visibleModules.length ? <>
            {showDashboardNavigation ? <nav className="mb-2" data-testid="navigation-primary">
              {links([dashboardNavigation])}
            </nav> : null}
            {visibleModules.map((module) => {
            const ModuleIcon = module.icon;
            const moduleExpanded = expandedModules.has(module.id);
            return <section key={module.id} className="mb-2" data-testid={`navigation-module-${module.id}`}>
              <button
                type="button"
                onClick={() => toggleModule(module.id)}
                aria-expanded={moduleExpanded}
                aria-controls={`navigation-module-content-${module.id}`}
                title={collapsed ? module.title : undefined}
                className={`flex w-full items-center gap-2.5 rounded-md px-2.5 ${compact ? 'py-1.5' : 'py-2'} text-left text-[11px] font-semibold transition ${activeModule?.id === module.id ? 'bg-sidebar-accent/70 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`}
                data-testid={`button-navigation-module-${module.id}`}
              >
                <ModuleIcon className="size-[15px] shrink-0" strokeWidth={1.8} />
                <span className={collapsed ? 'sr-only' : 'min-w-0 flex-1 truncate'}>{module.title}</span>
                {!collapsed ? <ChevronDown className={`ml-auto size-3.5 shrink-0 transition-transform ${moduleExpanded ? '' : '-rotate-90'}`} /> : null}
              </button>
              {moduleExpanded && !collapsed ? <div id={`navigation-module-content-${module.id}`} className="ml-[10px] mt-1 border-l border-slate-700/80 pl-2">
                {module.groups.map((group) => {
                  const groupKey = `${module.id}:${group.title}`;
                  const groupExpanded = expandedGroups.has(groupKey);
                  return <div key={groupKey} className="mb-1">
                    <button
                      type="button"
                      onClick={() => toggleGroup(groupKey)}
                      aria-expanded={groupExpanded}
                      aria-controls={`navigation-group-content-${module.id}-${module.groups.indexOf(group)}`}
                      className="flex w-full items-center gap-1.5 rounded px-1.5 py-1.5 text-left text-[9px] font-bold uppercase tracking-[.11em] text-slate-400 transition hover:bg-slate-800/70 hover:text-slate-200"
                      data-testid={`button-navigation-group-${module.id}-${module.groups.indexOf(group)}`}
                    >
                      <ChevronRight className={`size-3 shrink-0 transition-transform ${groupExpanded ? 'rotate-90' : ''}`} />
                      <span className="min-w-0 truncate">{group.title}</span>
                    </button>
                    {groupExpanded ? <nav id={`navigation-group-content-${module.id}-${module.groups.indexOf(group)}`} className="ml-2 border-l border-slate-700/50 pl-2">{links(group.items)}</nav> : null}
                  </div>;
                })}
              </div> : null}
            </section>;
            })}
          </> : <p className="px-3 text-[11px] leading-5 text-slate-400">Henüz bir menü erişiminiz yok.</p>}
        </div>
        <div className={`border-t border-sidebar-border p-3 ${collapsed ? 'items-center' : ''}`}>
          <UserAccountMenu collapsed={collapsed} companyName={brandName} role={userRole} />
        </div>
        <button onClick={() => setCollapsed(!collapsed)} className="absolute -right-3 top-[74px] hidden size-6 place-items-center rounded-full border border-slate-700 bg-sidebar text-slate-300 shadow md:grid" data-testid="button-collapse-sidebar">{collapsed ? <ChevronRight className="size-3" /> : <ChevronLeft className="size-3" />}</button>
      </aside>
      {open ? <button className="fixed inset-0 z-30 bg-slate-950/40 md:hidden" onClick={() => setOpen(false)} aria-label="Menüyü kapat" data-testid="button-close-mobile-menu" /> : null}
      <div className={`${collapsed ? 'md:pl-[68px]' : 'md:pl-[220px]'} transition-all`}>
        <header className="sticky top-0 z-20 border-b border-border bg-card/95 px-3 py-2 backdrop-blur-md md:px-6">
          <div className="flex min-h-8 items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <button onClick={() => setOpen(true)} className="grid size-8 shrink-0 place-items-center rounded-md border border-border md:hidden" data-testid="button-open-mobile-menu"><Menu className="size-4" /></button>
              <div className="hidden min-w-0 truncate text-[11px] text-muted-foreground sm:block"><span className="font-semibold text-foreground">{brandName}</span><span className="mx-2 text-slate-300">/</span>{location === '/dashboard' ? 'Dashboard' : location.slice(1).replaceAll('-', ' ')}</div>
            </div>
            <div className="flex shrink-0 items-center gap-3"><span className="hidden items-center gap-2 text-xs text-muted-foreground lg:flex"><span className="size-2 rounded-full bg-emerald-500" /> Sistemler çalışıyor</span><div className="hidden h-5 w-px bg-border lg:block" /><Monogram name={userInitials} /></div>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-end gap-1.5 border-t border-border/70 pt-1.5 sm:gap-2" data-testid="header-workspace-context">
            <DatabaseEnvironmentBadge />
            <HeaderContextDropdown label="Firma" value={companyContext} icon={Building2}>
              <DropdownMenuLabel>Firma</DropdownMenuLabel>
              {organization.data?.company ? (
                <DropdownMenuItem disabled>
                  <Check className="size-3.5" />
                  <span className="truncate">{organization.data.company.name}</span>
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem disabled>Firma kaydı bulunamadı</DropdownMenuItem>
              )}
              <p className="px-2 py-1.5 text-[10px] leading-4 text-muted-foreground">Bu hesap tek bir firmaya bağlıdır. Firma değişikliği bu menüden yapılamaz.</p>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild><Link href="/organization">Firma ve şube bilgilerine git</Link></DropdownMenuItem>
            </HeaderContextDropdown>
            <HeaderContextDropdown label="Şube" value={branchContext} icon={MapPin}>
              <DropdownMenuLabel>{isOwner ? 'Şube kapsamı' : 'Atanmış şube'}</DropdownMenuLabel>
              {isOwner ? (
                <>
                  <DropdownMenuItem
                    onSelect={() => {
                      setBranchSwitchError('');
                      if (selectedBranchId !== null) {
                        try { switchProductionBranch(null); }
                        catch (error) { setBranchSwitchError(error instanceof Error ? error.message : 'Şube kapsamı değiştirilemedi.'); }
                      }
                    }}
                    data-testid="option-branch-all"
                  >
                    {!selectedBranchId ? <Check className="size-3.5" /> : <span className="size-3.5" />}
                    Tüm şubeler
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {branches.isLoading ? <DropdownMenuItem disabled>Şubeler yükleniyor…</DropdownMenuItem> : null}
                  {branches.isError ? <DropdownMenuItem disabled>Şube listesi alınamadı</DropdownMenuItem> : null}
                  {branches.data?.filter((item) => item.status === 'active').map((item) => (
                    <DropdownMenuItem
                      key={item.id}
                      onSelect={() => {
                        setBranchSwitchError('');
                        if (selectedBranchId !== item.id) {
                          try { switchProductionBranch(item.id); }
                          catch (error) { setBranchSwitchError(error instanceof Error ? error.message : 'Şube kapsamı değiştirilemedi.'); }
                        }
                      }}
                      data-testid={`option-branch-${item.code}`}
                    >
                      {selectedBranchId === item.id ? <Check className="size-3.5" /> : <span className="size-3.5" />}
                      <span className="truncate">{item.code} · {item.name}</span>
                    </DropdownMenuItem>
                  ))}
                  {branches.data?.length === 0 ? <DropdownMenuItem disabled>Aktif şube bulunmuyor</DropdownMenuItem> : null}
                </>
              ) : (
                <>
                  <DropdownMenuItem disabled>
                    <Check className="size-3.5" />
                    <span className="truncate">{branchContext}</span>
                  </DropdownMenuItem>
                  <p className="px-2 py-1.5 text-[10px] leading-4 text-muted-foreground">Çalışan erişimi yönetici tarafından atanmış şubeyle sınırlıdır.</p>
                </>
              )}
              {branchSwitchError ? <p role="alert" className="px-2 py-1.5 text-[10px] text-destructive">{branchSwitchError}</p> : null}
            </HeaderContextDropdown>
            <HeaderContextItem label="Mali yıl · takvim" value={fiscalYear} icon={CalendarDays} />
          </div>
        </header>
        {gmailAuthorizationAlert.data?.reauthorizationRequired ? <div className="border-b border-amber-200 bg-amber-50 px-4 py-3 md:px-6" role="alert" data-testid="alert-gmail-reauthorization">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-700" />
              <div>
                <p className="text-xs font-semibold text-amber-950">Gmail yetkisi yenilenmeli</p>
                <p className="mt-0.5 text-[11px] leading-4 text-amber-900">Sipariş e-postalarının içe aktarımı durdu. Devam etmesi için şirket Gmail hesabını yeniden yetkilendirin.</p>
              </div>
            </div>
            <Link
              href="/settings?section=E-posta"
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent('production:open-settings-section', { detail: 'E-posta' }),
                );
              }}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-amber-300 bg-white px-3 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
              data-testid="link-gmail-reauthorization-settings"
            >
              Gmail ayarlarını aç <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </div> : null}
        <main className={mainLayout}>{children}</main>
        <QuickAccessPanel />
      </div>
    </div>
  );
}
