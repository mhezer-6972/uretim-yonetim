import { useState } from "react";
import { RefreshCw, ChevronLeft, ChevronRight, ScrollText } from "lucide-react";
import { useGetOperationHistory, type GetOperationHistoryParams } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { operationHistoryDateBoundary } from "@/lib/operation-history-filters";

const moduleNames: Record<string, string> = {
  stock: "Stok / Depo", orders: "Siparişler", work_orders: "İş emirleri", production: "Üretim",
  recipes: "Reçeteler", mrp: "MRP", shipments: "Sevkiyat", invoices: "Faturalar",
  accounts: "Cari hesaplar", reports: "Raporlar", settings: "Ayarlar",
  organization: "Firma / Kullanıcılar", dashboard: "Dashboard", other: "Diğer",
};
const actionNames: Record<string, string> = {
  read: "Görüntüleme", create: "Oluşturma", update: "Güncelleme", delete: "Silme", process: "İşlem",
};
const roleNames: Record<string, string> = { admin: "Yönetici", planner: "Planlamacı", operator: "Operatör", viewer: "İzleyici", system: "Sistem" };
const selectStyle = "h-9 w-full rounded-md border border-input bg-background px-2 text-xs";

export function OperationHistoryPanel() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [module, setModule] = useState("");
  const [action, setAction] = useState("");
  const [result, setResult] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const fromBoundary = operationHistoryDateBoundary(from, false);
  const toBoundary = operationHistoryDateBoundary(to, true);
  const datesValid = (!from || Boolean(fromBoundary)) && (!to || Boolean(toBoundary))
    && (!fromBoundary || !toBoundary || fromBoundary < toBoundary);
  const params: GetOperationHistoryParams = {
    page, limit: 25, search: search.trim() || undefined, module: module || undefined,
    action: action ? action as GetOperationHistoryParams["action"] : undefined,
    result: result ? result as GetOperationHistoryParams["result"] : undefined,
    from: fromBoundary, to: toBoundary,
  };
  const query = useGetOperationHistory(params, { query: { queryKey: ["operation-history", params], enabled: datesValid, retry: false, refetchInterval: 15000, staleTime: 0 } });
  const environment = query.data?.environment;
  const totalPages = Math.max(1, Math.ceil((query.data?.total ?? 0) / 25));
  const resetPage = (setter: (value: string) => void, value: string) => { setter(value); setPage(1); };
  const forbidden = query.error && "status" in query.error && query.error.status === 403;
  return <section className="min-w-0 space-y-4 rounded-xl border bg-white p-4" data-testid="operation-history-panel">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-bold"><ScrollText className="size-4" /> İşlem Geçmişi
          {environment ? <span className={`rounded-full px-2 py-1 text-[10px] ${environment === "test" ? "bg-amber-100 text-amber-900" : "bg-green-100 text-green-900"}`}>{environment === "test" ? "Test" : "Canlı"}</span> : null}
        </h3>
        <p className="mt-2 max-w-2xl text-xs leading-5 text-muted-foreground">Görüntüleme, ekleme, güncelleme, silme ve başarısız işlem denemeleri. Bu ekran yalnızca seçili ortamın ve firmanızın kayıtlarını gösterir.</p>
      </div>
      <Button variant="outline" size="sm" disabled={query.isFetching || !datesValid} onClick={() => void query.refetch()} data-testid="button-refresh-history"><RefreshCw className={`mr-1 size-3.5 ${query.isFetching ? "animate-spin" : ""}`} /> Yenile</Button>
    </header>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label><span className="control-label">Kullanıcı, kayıt veya işlem ara</span><Input className="h-9 text-xs" value={search} maxLength={160} onChange={e => resetPage(setSearch, e.target.value)} placeholder="Kullanıcı adı, kayıt ID, işlem…" data-testid="history-search" /></label>
      <label><span className="control-label">Modül</span><select className={selectStyle} value={module} onChange={e => resetPage(setModule, e.target.value)} data-testid="history-module"><option value="">Tüm modüller</option>{(query.data?.modules ?? []).map(value => <option key={value} value={value}>{moduleNames[value] ?? value}</option>)}</select></label>
      <label><span className="control-label">İşlem</span><select className={selectStyle} value={action} onChange={e => resetPage(setAction, e.target.value)} data-testid="history-action"><option value="">Tüm işlemler</option>{Object.entries(actionNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label><span className="control-label">Sonuç</span><select className={selectStyle} value={result} onChange={e => resetPage(setResult, e.target.value)} data-testid="history-result"><option value="">Tüm sonuçlar</option><option value="success">Başarılı</option><option value="failure">Başarısız</option><option value="pending">Sonuç bekleniyor</option></select></label>
      <label><span className="control-label">Başlangıç tarihi</span><Input className="h-9 text-xs" type="date" value={from} max={to || undefined} onChange={e => resetPage(setFrom, e.target.value)} data-testid="history-from" /></label>
      <label><span className="control-label">Bitiş tarihi</span><Input className="h-9 text-xs" type="date" value={to} min={from || undefined} onChange={e => resetPage(setTo, e.target.value)} data-testid="history-to" /></label>
    </div>
    {!datesValid ? <p role="alert" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Geçerli bir tarih aralığı girin. Başlangıç tarihi bitiş tarihinden sonra olamaz.</p> : null}
    {query.isLoading && datesValid ? <p className="py-6 text-center text-xs text-muted-foreground">İşlem kayıtları yükleniyor…</p> : null}
    {query.isError && datesValid ? <div role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-800">{forbidden ? "İşlem geçmişini yalnızca şirket sahibi ve yöneticiler görebilir." : "İşlem geçmişi alınamadı. Bağlantınızı kontrol edip yeniden deneyin."}</div> : null}
    {query.data && datesValid ? <>
      <p className="text-xs text-muted-foreground" aria-live="polite">{query.data.total.toLocaleString("tr-TR")} kayıt · Sayfa {page} / {totalPages}</p>
      {query.data.items.length ? <div className="max-w-full overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[700px] text-left text-xs">
          <thead className="bg-slate-50 text-[10px] uppercase text-slate-500"><tr>{["Tarih / Saat", "Kullanıcı", "Modül / İşlem", "Kayıt / Ayrıntı", "Sonuç"].map(label => <th key={label} className="px-3 py-3">{label}</th>)}</tr></thead>
          <tbody className="divide-y">{query.data.items.map(item => <tr key={item.id} data-testid={`history-row-${item.id}`} className="align-top">
            <td className="whitespace-nowrap px-3 py-3"><time dateTime={item.occurredAt}>{new Date(item.occurredAt).toLocaleString("tr-TR")}</time></td>
            <td className="px-3 py-3"><p className="font-semibold">{item.actorName}</p><p className="mt-1 text-[10px] text-muted-foreground">{roleNames[item.actorRole] ?? item.actorRole}</p><p className="mt-1 max-w-40 break-all text-[9px] text-slate-400">{item.actorId}</p></td>
            <td className="px-3 py-3"><p className="font-semibold">{moduleNames[item.module] ?? item.module}</p><p className="mt-1 text-muted-foreground">{actionNames[item.action] ?? item.action}</p>{item.source === "autopilot" ? <p className="mt-1 text-[10px] text-sky-700">Otopilot</p> : null}</td>
            <td className="max-w-64 px-3 py-3"><p>{item.details}</p>{item.recordId ? <p className="mt-1 break-all font-mono text-[10px] text-muted-foreground">{item.recordId}</p> : null}<details className="mt-2 text-[10px] text-muted-foreground"><summary className="cursor-pointer">Teknik ayrıntı</summary><p className="mt-1 break-all">{item.method} {item.path}</p><p>{item.durationMs} ms · HTTP {item.statusCode || "bekleniyor"}</p></details></td>
            <td className="whitespace-nowrap px-3 py-3"><span className={`rounded-full px-2 py-1 text-[10px] ${item.statusCode === 0 ? "bg-amber-100 text-amber-900" : item.statusCode >= 400 ? "bg-red-100 text-red-800" : "bg-green-100 text-green-800"}`}>{item.statusCode === 0 ? "Bekleniyor" : item.statusCode >= 400 ? "Başarısız" : "Başarılı"}</span></td>
          </tr>)}</tbody>
        </table>
      </div> : <div className="rounded-lg border border-dashed p-8 text-center"><p className="text-sm font-semibold">İşlem kaydı bulunamadı</p><p className="mt-2 text-xs text-muted-foreground">Filtreleri değiştirebilir veya uygulamada yeni bir işlem yapabilirsiniz.</p></div>}
      <div className="flex items-center justify-between gap-3"><Button size="sm" variant="outline" disabled={page === 1 || query.isFetching} onClick={() => setPage(value => value - 1)} data-testid="history-previous"><ChevronLeft className="size-4" /> Önceki</Button><Button size="sm" variant="outline" disabled={page >= totalPages || query.isFetching} onClick={() => setPage(value => value + 1)} data-testid="history-next">Sonraki <ChevronRight className="size-4" /></Button></div>
    </> : null}
    <p className="text-[10px] leading-5 text-muted-foreground">Kayıtlar bu özellik etkinleştirildikten itibaren tutulur; geçmiş işlemler sonradan oluşturulmaz. Şifreler, bağlantı adresleri, e-posta içerikleri ve form değerleri kaydedilmez. Geçmiş ekranının kendi yenilemeleri yeni kayıt üretmez. Bekleyen bir kayıt, işlem sonucunun henüz doğrulanmadığını belirtir. Hesap güvenliği sağlayıcısında doğrudan yapılan işlemler bu uygulama kaydının dışındadır.</p>
  </section>;
}
