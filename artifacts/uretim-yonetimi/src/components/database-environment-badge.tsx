import { useState } from "react";
import { Check, ChevronDown, Database, LoaderCircle } from "lucide-react";
import { getGetDatabaseSettingsQueryKey, useGetDatabaseSettings, usePrepareTestWorkspace } from "@workspace/api-client-react";
import {
  selectedDatabaseEnvironment,
  switchDatabaseEnvironment,
  type DatabaseEnvironment,
} from "@/lib/database-environment";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function testUnavailableMessage(status?: string) {
  switch (status) {
    case "missing_connection":
      return "Test şeması tanımlı değil.";
    case "same_database":
      return "Test ve Canlı veritabanı durumları doğrulanamadı.";
    case "schema_mismatch":
      return "Test şeması eksik veya Canlı ile uyumlu değil.";
    case "connection_failed":
      return "Replit PostgreSQL içinde Test şemasına erişilemedi.";
    default:
      return "Test veritabanı şu anda kullanılamıyor.";
  }
}

export function DatabaseEnvironmentBadge() {
  const [error, setError] = useState("");
  const query = useGetDatabaseSettings({
    query: {
      queryKey: getGetDatabaseSettingsQueryKey(),
      retry: false,
      staleTime: 30_000,
      refetchOnWindowFocus: true,
    },
  });
  const prepare = usePrepareTestWorkspace();
  const current = selectedDatabaseEnvironment() ?? query.data?.activeEnvironment ?? query.data?.defaultEnvironment;
  const testCanBePrepared = query.data?.testWorkspaceReady || query.data?.canInitializeTest;
  const busy = prepare.isPending;

  async function selectEnvironment(environment: DatabaseEnvironment) {
    setError("");
    if (environment === current) return;
    try {
      if (environment === "test" && !query.data?.testWorkspaceReady) {
        await prepare.mutateAsync();
      }
      switchDatabaseEnvironment(environment);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Veritabanı ortamı değiştirilemedi.");
    }
  }

  const color = current === "test"
    ? "border-amber-300 bg-amber-50 text-amber-900"
    : "border-emerald-300 bg-emerald-50 text-emerald-900";

  return <DropdownMenu onOpenChange={(open) => { if (open) setError(""); }}>
    <DropdownMenuTrigger asChild>
      <button
        type="button"
        disabled={query.isLoading || query.isError || !current}
        aria-label="Veritabanı ortamını seç"
        aria-haspopup="menu"
        className={`flex min-w-0 items-center justify-between gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold transition hover:brightness-[.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-wait disabled:opacity-70 sm:px-3 sm:text-xs ${color}`}
        data-testid="database-environment-badge"
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          <Database className="size-3 shrink-0" />
          <span className="truncate">Veri tabanı · {query.isLoading ? "Yükleniyor…" : current === "test" ? "Test" : "Canlı"}</span>
        </span>
        {busy ? <LoaderCircle className="size-3 shrink-0 animate-spin" /> : <ChevronDown className="size-3 shrink-0" />}
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" className="w-[min(22rem,calc(100vw-2rem))]" data-testid="menu-database-environment">
      <DropdownMenuLabel>Veritabanı ortamı</DropdownMenuLabel>
      <p className="px-2 pb-2 text-[10px] leading-4 text-muted-foreground">Seçim bu sekmedeki uygulama verilerini değiştirir. Güvenli geçiş için seçimden sonra Dashboard açılır.</p>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        disabled={!query.data?.testAvailable || !testCanBePrepared || busy || current === "test"}
        onSelect={(event) => { event.preventDefault(); void selectEnvironment("test"); }}
        data-testid="option-database-test"
      >
        <span className="grid size-7 place-items-center rounded-md bg-amber-100 text-amber-800"><Database className="size-3.5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold">Test</span>
          <span className="block text-[10px] text-muted-foreground">{query.data?.testWorkspaceReady ? "Test verileri" : "İlk kullanımda güvenli çalışma alanı hazırlanır"}</span>
        </span>
        {busy && current !== "test" ? <LoaderCircle className="size-3.5 animate-spin" /> : current === "test" ? <Check className="size-4 text-amber-700" /> : null}
      </DropdownMenuItem>
      <DropdownMenuItem
        disabled={!query.data?.liveAvailable || busy || current === "live"}
        onSelect={(event) => { event.preventDefault(); void selectEnvironment("live"); }}
        data-testid="option-database-live"
      >
        <span className="grid size-7 place-items-center rounded-md bg-emerald-100 text-emerald-800"><Database className="size-3.5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold">Canlı</span>
          <span className="block text-[10px] text-muted-foreground">Gerçek şirket kayıtları</span>
        </span>
        {current === "live" ? <Check className="size-4 text-emerald-700" /> : null}
      </DropdownMenuItem>
      {query.isLoading ? <p className="px-2 py-2 text-[10px] text-muted-foreground" role="status">Bağlantılar kontrol ediliyor…</p> : null}
      {query.isError ? <p className="px-2 py-2 text-[10px] text-red-700" role="alert">Veritabanı bağlantı durumu alınamadı.</p> : null}
      {query.data && !query.data.testAvailable ? <p className="px-2 py-2 text-[10px] leading-4 text-amber-800" role="status">{testUnavailableMessage(query.data.testDiagnostic.status)}</p> : null}
      {error ? <p className="px-2 py-2 text-[10px] leading-4 text-red-700" role="alert" data-testid="status-database-switch-error">{error}</p> : null}
    </DropdownMenuContent>
  </DropdownMenu>;
}
