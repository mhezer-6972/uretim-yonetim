import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import {
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  Database,
  LoaderCircle,
  MapPin,
} from 'lucide-react';
import {
  getGetBranchesQueryKey,
  getGetBranchQueryKey,
  getGetDatabaseSettingsQueryKey,
  getGetOrganizationContextQueryKey,
  useGetBranches,
  useGetBranch,
  useGetDatabaseSettings,
  useGetOrganizationContext,
  usePrepareTestWorkspace,
} from '@workspace/api-client-react';
import {
  clearProductionBranchContext,
  displayedDatabaseEnvironment,
  selectedDatabaseEnvironment,
  selectedProductionBranchId,
  type DatabaseEnvironment,
} from '../../../uretim-yonetimi/src/lib/database-environment';

const branchContextStorageKey = 'production:branch-context';

export function WorkspaceContext() {
  const settings = useGetDatabaseSettings({
    query: {
      queryKey: getGetDatabaseSettingsQueryKey(),
      retry: false,
      staleTime: 30_000,
      refetchOnWindowFocus: true,
    },
  });
  const organization = useGetOrganizationContext({
    query: {
      queryKey: getGetOrganizationContextQueryKey(),
      retry: false,
      staleTime: 60_000,
      refetchOnWindowFocus: true,
    },
  });
  const owner = Boolean(organization.data?.isOwner);
  const branches = useGetBranches({
    query: {
      queryKey: getGetBranchesQueryKey(),
      enabled: owner,
      retry: false,
      staleTime: 60_000,
    },
  });
  const assignedBranchId = organization.data?.branchId ?? '';
  const assignedBranch = useGetBranch(assignedBranchId, {
    query: {
      queryKey: getGetBranchQueryKey(assignedBranchId),
      enabled: Boolean(assignedBranchId) && !owner,
      retry: false,
    },
  });
  const prepareTest = usePrepareTestWorkspace();
  const [switchError, setSwitchError] = useState('');
  const [branchId] = useState(() => selectedProductionBranchId());
  const [calendarYear] = useState(() => String(new Date().getFullYear()));
  const environment: DatabaseEnvironment =
    selectedDatabaseEnvironment()
    ?? settings.data?.activeEnvironment
    ?? settings.data?.defaultEnvironment
    ?? displayedDatabaseEnvironment();
  const selectedBranch = branches.data?.find(
    (branch) => branch.id === branchId && branch.status === 'active',
  );
  const companyName = organization.data?.company?.name
    ?? (organization.isLoading ? 'Yükleniyor…' : 'Firma bilgisi yok');
  const branchName = !organization.data
    ? organization.isLoading ? 'Yükleniyor…' : 'Firma kapsamı yok'
    : owner
      ? branchId
        ? selectedBranch
          ? `${selectedBranch.code} · ${selectedBranch.name}`
          : branches.isError ? 'Şube bilgisi alınamadı' : 'Şube doğrulanıyor…'
        : 'Tüm şubeler'
      : assignedBranchId
        ? assignedBranch.data
          ? `${assignedBranch.data.code} · ${assignedBranch.data.name}`
          : 'Atanmış şube'
        : 'Firma geneli';

  useEffect(() => {
    if (!owner || !branchId || !branches.isSuccess) return;
    if (!branches.data.some((branch) => branch.id === branchId && branch.status === 'active')) {
      clearProductionBranchContext();
      window.location.reload();
    }
  }, [branchId, branches.data, branches.isSuccess, owner]);

  async function selectEnvironment(next: DatabaseEnvironment) {
    setSwitchError('');
    if (next === environment || !settings.data) return;
    try {
      if (next === 'test' && !settings.data.testWorkspaceReady) {
        await prepareTest.mutateAsync();
      }
      sessionStorage.setItem('production:database-environment', next);
      sessionStorage.removeItem(branchContextStorageKey);
      window.location.assign(`${import.meta.env.BASE_URL}`);
    } catch (error) {
      setSwitchError(error instanceof Error ? error.message : 'Veritabanı ortamı değiştirilemedi.');
    }
  }

  function selectBranch(next: string | null) {
    setSwitchError('');
    if (next === branchId) return;
    if (next) sessionStorage.setItem(branchContextStorageKey, next);
    else sessionStorage.removeItem(branchContextStorageKey);
    window.location.reload();
  }

  return (
    <div
      className="flex min-w-0 flex-wrap items-center justify-end gap-1.5 sm:gap-2"
      data-testid="header-workspace-context"
    >
      <ContextChip
        label="Veri tabanı"
        value={settings.isLoading ? 'Yükleniyor…' : environment === 'test' ? 'Test' : 'Canlı'}
        icon={Database}
        tone={environment === 'test' ? 'test' : 'live'}
        menu
        disabled={settings.isLoading || settings.isError || !settings.data || prepareTest.isPending}
      >
        <MenuTitle>Veritabanı ortamı</MenuTitle>
        <p className="px-3 pb-2 text-[10px] leading-4 text-muted-foreground">
          Seçim bu sekmedeki muhasebe verilerini değiştirir.
        </p>
        <MenuAction
          disabled={!settings.data?.testAvailable || !(settings.data?.testWorkspaceReady || settings.data?.canInitializeTest) || prepareTest.isPending || environment === 'test'}
          onClick={() => void selectEnvironment('test')}
          data-testid="option-database-test"
        >
          <Database className="text-amber-700" />
          Test
          {prepareTest.isPending ? <LoaderCircle className="ml-auto animate-spin" /> : environment === 'test' ? <Check className="ml-auto text-amber-700" /> : null}
        </MenuAction>
        <MenuAction
          disabled={!settings.data?.liveAvailable || prepareTest.isPending || environment === 'live'}
          onClick={() => void selectEnvironment('live')}
          data-testid="option-database-live"
        >
          <Database className="text-emerald-700" />
          Canlı
          {environment === 'live' ? <Check className="ml-auto text-emerald-700" /> : null}
        </MenuAction>
        {settings.data && !settings.data.testAvailable
          ? <p className="px-2 py-1.5 text-[10px] leading-4 text-amber-800">Test veritabanı şu anda kullanılamıyor.</p>
          : null}
        {settings.isError
          ? <p role="alert" className="px-2 py-1.5 text-[10px] text-red-700">Veritabanı durumu alınamadı.</p>
          : null}
        {switchError ? <p role="alert" className="px-2 py-1.5 text-[10px] text-red-700">{switchError}</p> : null}
      </ContextChip>

      <ContextChip label="Firma" value={companyName} icon={Building2} menu>
        <MenuTitle>Firma</MenuTitle>
        <MenuAction disabled>
          <Check className="text-emerald-700" />
          <span className="truncate">{companyName}</span>
        </MenuAction>
        <p className="px-3 py-1.5 text-[10px] leading-4 text-muted-foreground">
          Firma kimliği sabittir; bu menüden değiştirilemez.
        </p>
      </ContextChip>

      <ContextChip
        label="Şube"
        value={branchName}
        icon={MapPin}
        menu={owner}
        disabled={!owner}
      >
        <MenuTitle>Şube kapsamı</MenuTitle>
        <MenuAction
          disabled={!owner || !organization.data}
          onClick={() => selectBranch(null)}
          data-testid="option-branch-all"
        >
          {!branchId ? <Check /> : <span className="size-4" />}
          Tüm şubeler
        </MenuAction>
        <div className="my-1 h-px bg-border" />
        {branches.isLoading ? <MenuAction disabled>Şubeler yükleniyor…</MenuAction> : null}
        {branches.isError ? <MenuAction disabled>Şube listesi alınamadı</MenuAction> : null}
        {branches.data?.filter((branch) => branch.status === 'active').map((branch) => (
          <MenuAction
            key={branch.id}
            disabled={!owner}
            onClick={() => selectBranch(branch.id)}
            data-testid={`option-branch-${branch.code}`}
          >
            {branchId === branch.id ? <Check /> : <span className="size-4" />}
            <span className="truncate">{branch.code} · {branch.name}</span>
          </MenuAction>
        ))}
        {!owner && organization.data?.employee
          ? <p className="px-3 py-1.5 text-[10px] leading-4 text-muted-foreground">Çalışan erişimi atanmış şubeyle sınırlıdır.</p>
          : null}
      </ContextChip>

      <ContextChip label="Mali yıl · takvim" value={calendarYear} icon={CalendarDays} />
    </div>
  );
}

function ContextChip({
  label,
  value,
  icon: Icon,
  children,
  menu = false,
  disabled = false,
  tone,
}: {
  label: string;
  value: string;
  icon: typeof Database;
  children?: React.ReactNode;
  menu?: boolean;
  disabled?: boolean;
  tone?: 'test' | 'live';
}) {
  const content = (
    <>
      <Icon className="size-3 shrink-0 text-primary" />
      <span className="shrink-0 text-[8px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className="max-w-[112px] truncate text-[10px] font-semibold text-foreground" title={value}>{value}</span>
    </>
  );
  const chipClass = `flex h-8 max-w-full min-w-0 items-center gap-1.5 rounded-md border px-2 ${
    tone === 'test'
      ? 'border-amber-300 bg-amber-50/80'
      : tone === 'live'
        ? 'border-emerald-300 bg-emerald-50/80'
        : 'border-border/80 bg-background/70'
  }`;

  if (!menu) {
    return <div className={chipClass} data-testid={`header-context-${label.toLocaleLowerCase('tr-TR').replaceAll(' ', '-')}`} aria-label={`${label}: ${value}`}>{content}</div>;
  }

  return (
    <details className="group relative" data-testid={`header-context-${label.toLocaleLowerCase('tr-TR').replaceAll(' ', '-')}`}>
      <summary
        aria-label={`${label}: ${value}`}
        aria-disabled={disabled}
        onClick={(event) => { if (disabled) event.preventDefault(); }}
        className={`${chipClass} list-none text-left hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden ${disabled ? 'cursor-default opacity-80' : 'cursor-pointer'}`}
      >
        {content}
        <ChevronDown className="size-3 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="absolute right-0 z-50 mt-2 w-72 max-w-[calc(100vw-1rem)] rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg">
        {children}
      </div>
    </details>
  );
}

function MenuTitle({ children }: { children: ReactNode }) {
  return <p className="px-3 pb-1 pt-2 text-[11px] font-semibold">{children}</p>;
}

function MenuAction({
  children,
  onClick,
  disabled = false,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs outline-none transition-colors hover:bg-muted focus-visible:bg-muted disabled:cursor-default disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0"
      {...props}
    >
      {children}
    </button>
  );
}
