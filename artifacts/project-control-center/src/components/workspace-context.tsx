import { useEffect, useLayoutEffect, useState } from "react";
import { useUser } from "@clerk/react";
import { Building2, Check, ChevronDown, Database, MapPin } from "lucide-react";
import { getGetBranchesQueryKey, getGetBranchQueryKey, getGetDatabaseSettingsQueryKey, getGetOrganizationContextQueryKey, useGetBranches, useGetBranch, useGetDatabaseSettings, useGetOrganizationContext, usePrepareTestWorkspace } from "@workspace/api-client-react";
import { bindDatabaseEnvironmentToUser, clearProductionBranchContext, selectedDatabaseEnvironment, selectedProductionBranchId, switchDatabaseEnvironment, switchProductionBranch, type DatabaseEnvironment } from "@/lib/database-environment";

export function useBoundOrganizationContext() {
  const { isLoaded, isSignedIn, user } = useUser();
  const [boundId, setBoundId] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!isLoaded || !user?.id) { setBoundId(null); return; }
    bindDatabaseEnvironmentToUser(user.id);
    setBoundId(user.id);
  }, [isLoaded, user?.id]);
  const context = useGetOrganizationContext({ query: { queryKey: getGetOrganizationContextQueryKey(), enabled: isLoaded && Boolean(isSignedIn) && boundId === user?.id, retry: false, refetchOnMount: "always" } });
  return { context, ready: boundId === user?.id && Boolean(user?.id) };
}

function testUnavailable(status?: string) {
  return ({ missing_connection: "Test şeması tanımlı değil.", same_database: "Test ve Canlı veritabanı durumları doğrulanamadı.", schema_mismatch: "Test şeması eksik veya Canlı ile uyumlu değil.", connection_failed: "Replit PostgreSQL içinde Test şemasına erişilemedi." } as Record<string, string>)[status ?? ""] ?? "Test veritabanı kullanılamıyor.";
}

export function WorkspaceContextBar() {
  const { context, ready } = useBoundOrganizationContext();
  const [menu, setMenu] = useState<"environment" | "company" | "branch" | null>(null);
  const [switchError, setSwitchError] = useState("");
  const settings = useGetDatabaseSettings({ query: { queryKey: getGetDatabaseSettingsQueryKey(), enabled: ready, retry: false, staleTime: 30_000 } });
  const prepare = usePrepareTestWorkspace();
  const owner = Boolean(context.data?.isOwner);
  const branchList = useGetBranches({ query: { queryKey: getGetBranchesQueryKey(), enabled: ready && owner, retry: false, staleTime: 60_000 } });
  const assignedId = context.data?.branchId ?? "";
  const assignedBranch = useGetBranch(assignedId, { query: { queryKey: getGetBranchQueryKey(assignedId), enabled: ready && Boolean(assignedId) && !owner, retry: false } });
  const environment = selectedDatabaseEnvironment() ?? settings.data?.activeEnvironment ?? settings.data?.defaultEnvironment ?? (import.meta.env.DEV ? "test" : "live");
  const chosenBranchId = owner ? selectedProductionBranchId() : null;
  const chosenBranch = branchList.data?.find((branch) => branch.id === chosenBranchId && branch.status === "active");
  const [calendarYear] = useState(() => String(new Date().getFullYear()));
  const companyName = context.data?.company?.name ?? (context.isLoading ? "Yükleniyor…" : "Firma bilgisi yok");
  const branchName = !context.data ? (context.isLoading ? "Yükleniyor…" : "Firma kapsamı yok") : owner
    ? chosenBranchId ? chosenBranch ? `${chosenBranch.code} · ${chosenBranch.name}` : branchList.isError ? "Şube bilgisi alınamadı" : "Şube doğrulanıyor…" : "Tüm şubeler"
    : assignedId ? assignedBranch.data ? `${assignedBranch.data.code} · ${assignedBranch.data.name}` : "Atanmış şube" : "Firma geneli";
  useEffect(() => {
    if (!owner || !chosenBranchId || !branchList.isSuccess) return;
    if (!branchList.data.some((branch) => branch.id === chosenBranchId && branch.status === "active")) {
      clearProductionBranchContext();
      window.location.assign(import.meta.env.BASE_URL);
    }
  }, [owner, chosenBranchId, branchList.data, branchList.isSuccess]);
  const chooseEnvironment = async (next: DatabaseEnvironment) => {
    setSwitchError("");
    if (next === environment || !settings.data) return;
    try {
      if (next === "test" && !settings.data.testWorkspaceReady) await prepare.mutateAsync();
      switchDatabaseEnvironment(next);
    } catch (error) { setSwitchError(error instanceof Error ? error.message : "Veritabanı ortamı değiştirilemedi."); }
  };
  const chooseBranch = (id: string | null) => {
    setSwitchError("");
    try { switchProductionBranch(id); } catch (error) { setSwitchError(error instanceof Error ? error.message : "Şube kapsamı değiştirilemedi."); }
  };
  const items = [
    { id: "environment", label: "Veri tabanı", value: settings.isLoading ? "Yükleniyor…" : environment === "test" ? "Test" : "Canlı", icon: Database },
    { id: "company", label: "Firma", value: companyName, icon: Building2 },
    { id: "branch", label: "Şube", value: branchName, icon: MapPin },
    { id: "year", label: "Mali yıl", value: calendarYear, icon: null },
  ] as const;
  return <div className="pc-contextbar" data-testid="header-workspace-context">
    {items.map(({ id, label, value, icon: Icon }) => {
      const clickable = id === "environment" || (id === "branch" && owner);
      const content = <>{Icon ? <Icon size={12} /> : null}<span className="pc-context-label">{label}</span><strong title={value}>{value}</strong>{clickable ? <ChevronDown size={12} /> : null}</>;
      return <div className="pc-context-wrap" key={id}>
        {clickable ? <button type="button" className={`pc-context-chip ${id === "environment" ? `is-${environment}` : ""}`} onClick={() => { setSwitchError(""); setMenu(menu === id ? null : id as typeof menu); }} aria-expanded={menu === id} data-testid={`header-context-${id}`} disabled={id === "environment" && (settings.isLoading || settings.isError || !settings.data)}>{content}</button>
          : <div className="pc-context-chip" data-testid={`header-context-${id}`} aria-label={`${label}: ${value}`}>{content}</div>}
        {menu === id ? <div className="pc-context-menu" role="menu" data-testid={`menu-context-${id}`}>
          {id === "environment" ? <>
            <strong>Veritabanı ortamı</strong>
            <button role="menuitem" disabled={!settings.data?.testAvailable || !(settings.data?.testWorkspaceReady || settings.data?.canInitializeTest) || prepare.isPending || environment === "test"} onClick={() => void chooseEnvironment("test")} data-testid="option-database-test"><Database size={14} /> Test {environment === "test" ? <Check size={14} /> : null}</button>
            <button role="menuitem" disabled={!settings.data?.liveAvailable || environment === "live" || prepare.isPending} onClick={() => void chooseEnvironment("live")} data-testid="option-database-live"><Database size={14} /> Canlı {environment === "live" ? <Check size={14} /> : null}</button>
            {settings.data && !settings.data.testAvailable ? <p role="status">{testUnavailable(settings.data.testDiagnostic.status)}</p> : null}
            {settings.isError ? <p role="alert">Veritabanı durumu alınamadı.</p> : null}
          </> : <>
            <strong>Şube kapsamı</strong>
            <button role="menuitem" onClick={() => chooseBranch(null)} data-testid="option-branch-all">{!chosenBranchId ? <Check size={14} /> : null}Tüm şubeler</button>
            {branchList.isLoading ? <p>Şubeler yükleniyor…</p> : null}
            {branchList.isError ? <p role="alert">Şube listesi alınamadı.</p> : null}
            {branchList.data?.filter((branch) => branch.status === "active").map((branch) => <button role="menuitem" key={branch.id} onClick={() => chooseBranch(branch.id)} data-testid={`option-branch-${branch.code}`}>{chosenBranchId === branch.id ? <Check size={14} /> : null}{branch.code} · {branch.name}</button>)}
            {branchList.data && !branchList.data.some((branch) => branch.status === "active") ? <p>Aktif şube bulunmuyor.</p> : null}
          </>}
          {prepare.isPending ? <p role="status">Test çalışma alanı hazırlanıyor…</p> : null}
          {switchError ? <p role="alert" data-testid="status-context-error">{switchError}</p> : null}
          <button className="pc-context-dismiss" onClick={() => setMenu(null)}>Kapat</button>
        </div> : null}
      </div>;
    })}
  </div>;
}
