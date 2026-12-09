import { useState } from "react";
import { getGetDatabaseSettingsQueryKey, useGetDatabaseSettings, usePrepareTestWorkspace } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { selectedDatabaseEnvironment, switchDatabaseEnvironment, type DatabaseEnvironment } from "@/lib/database-environment";
import { useSignedInOrganizationContext } from "@/lib/use-signed-in-organization-context";

export function DatabaseSettingsPanel() {
  const query = useGetDatabaseSettings({ query: {
    queryKey: getGetDatabaseSettingsQueryKey(),
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  } });
  const organization = useSignedInOrganizationContext();
  const [error, setError] = useState("");
  const prepare = usePrepareTestWorkspace();
  const current = selectedDatabaseEnvironment() ?? query.data?.defaultEnvironment;
  const cannotPrepareTest = query.data?.testAvailable && !query.data.testWorkspaceReady && !query.data.canInitializeTest;
  const testDiagnostic = query.data?.testDiagnostic;
  const diagnosticMessage = (() => {
    switch (testDiagnostic?.status) {
      case "missing_connection":
        return "Yayımlanmış veritabanında Test şeması bulunamadı.";
      case "same_database":
        return "Test ve Canlı veritabanı durumları doğrulanamadı.";
      case "connection_failed":
        return `Replit PostgreSQL içindeki Test şemasına erişilemedi${testDiagnostic.errorCode ? ` (${testDiagnostic.errorCode})` : ""}.`;
      case "schema_mismatch":
        return "Test şemasında eksik sütunlar var veya bazı sütun türleri Canlı ile uyuşmuyor.";
      default:
        return "Test şeması bulunamadı, erişilemiyor veya Canlı şemasıyla uyumlu değil.";
    }
  })();
  const preparationNotice = !cannotPrepareTest
    ? null
    : organization.isLoading
      ? "Şirket ve yetki bilgisi kontrol ediliyor…"
      : organization.isError
        ? "Şirket ve hesap bağlantısı doğrulanamadı. Sayfayı yenileyip yeniden deneyin."
        : organization.data?.isOwner && !organization.data.company
          ? "Bu Clerk hesabı şirket sahibi olarak görünüyor, ancak mevcut Canlı şirket kaydı bu hesaba bağlı değil. Test alanını hazırlamak için Canlı şirketin sahibi olan Clerk hesabıyla giriş yapın."
          : organization.data?.isOwner
            ? "Canlı şirket kaydınız var, ancak Test hazırlama izni alınamadı. Sayfayı yenileyip yeniden deneyin."
            : "Test çalışma alanını yalnızca Canlı şirketin sahibi hazırlayabilir. Şirket sahibi Clerk hesabıyla giriş yapın.";
  async function select(environment: DatabaseEnvironment) {
    try {
      if (environment === "test" && !query.data?.testWorkspaceReady) {
        await prepare.mutateAsync();
      }
      switchDatabaseEnvironment(environment);
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Geçiş yapılamadı."); }
  }
  return <section className="rounded-xl border bg-white p-4" data-testid="database-settings">
    <h3 className="text-sm font-bold">Veri Tabanı</h3>
    <p className="mt-2 text-xs text-muted-foreground">Seçim bu sekmedeki tüm menüler için geçerlidir. Geçişte sayfa yenilenir; kaydedilmemiş form bilgileri temizlenir.</p>
    {query.isLoading ? <p className="mt-3 text-xs">Bağlantılar kontrol ediliyor…</p> : null}
    {query.isError ? <p role="alert" className="mt-3 text-xs text-red-700">Veritabanı bağlantı durumu alınamadı.</p> : null}
    <div className="mt-4 flex flex-wrap gap-3">
      <Button data-testid="button-database-test" variant={current === "test" ? "default" : "outline"} disabled={prepare.isPending || !query.data?.testAvailable || current === "test" || (!query.data.testWorkspaceReady && !query.data.canInitializeTest)} onClick={() => void select("test")}>{prepare.isPending ? "Test hazırlanıyor…" : current === "test" ? "Test · Seçili" : query.data?.testWorkspaceReady ? "Test" : "Test · Hazırla ve aç"}</Button>
      <Button data-testid="button-database-live" variant={current === "live" ? "default" : "outline"} disabled={prepare.isPending || !query.data?.liveAvailable || current === "live"} onClick={() => void select("live")}>Canlı {current === "live" ? "· Seçili" : ""}</Button>
    </div>
    {query.data?.defaultEnvironment === "test" ? <p className="mt-3 text-xs text-amber-800">Geliştirme Önizlemesi Test şemasını kullanır. Test / Canlı geçişi yayınlanmış uygulamada kullanılabilir.</p> : null}
    {query.data?.defaultEnvironment === "live" && !query.data.testAvailable ? <div role="alert" data-testid="status-test-database-unavailable" className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-800">
      <strong className="block">Test veritabanı güvenli biçimde doğrulanamadı.</strong>
      <span className="mt-1 block">{diagnosticMessage} Sistem Canlı kayıtlarını Test gibi göstermez ve Canlıya otomatik geçmez.</span>
      {testDiagnostic?.status === "schema_mismatch" && testDiagnostic.missingColumns.length > 0 ? <span className="mt-2 block">Test’te eksik görünen sütunlar: {testDiagnostic.missingColumns.join(", ")}{testDiagnostic.missingColumnCount > testDiagnostic.missingColumns.length ? ` ve ${testDiagnostic.missingColumnCount - testDiagnostic.missingColumns.length} sütun daha` : ""}.</span> : null}
      <span className="mt-2 block text-red-700">Yayımlanmış PostgreSQL içinde `test` şeması bulunmalı ve Canlı `public` şemasıyla uyumlu olmalı. Geliştirme şeması hazırlandıktan sonra uygulamayı yayımlayın.</span>
    </div> : null}
    {query.data?.testAvailable && !query.data.testWorkspaceReady && query.data.canInitializeTest ? <p className="mt-3 text-xs text-amber-800">İlk kullanımda hesabınıza ayrı test çalışma alanı hazırlanır: şirket/şube üyelikleri ile 1.200 sentetik stok kartı ve bağlı reçeteler eklenir. Mevcut kayıtlar değiştirilmez; canlı siparişler, faturalar ve stok bakiyeleri kopyalanmaz.</p> : null}
    {preparationNotice ? <p className="mt-3 text-xs text-amber-800" role="status">{preparationNotice}</p> : null}
    <p className="mt-3 text-xs text-muted-foreground">Testte gerçek Gmail gönderimi ve çalışan daveti kapalıdır. Canlı siparişlerin otomatik alınması canlı ortamda devam eder. Şirket ve kullanıcı yetkileri her ortamda ayrı kontrol edilir. Kişisel hesap ve şifre ayarları ortak oturum hesabınıza aittir.</p>
    {error ? <p role="alert" className="mt-3 text-xs text-red-700">{error}</p> : null}
  </section>;
}
