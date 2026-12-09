import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import {
  Activity, AlertCircle, ArrowRight, CheckCircle2,
  ClipboardCheck, Factory, PackageX, RefreshCw, ShieldAlert, ShieldCheck,
} from 'lucide-react';
import {
  CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer,
  Tooltip, XAxis, YAxis, Bar,
} from 'recharts';
import { getGetQualityWorkspaceQueryKey, useGetQualityWorkspace } from '@workspace/api-client-react';
import type { QualityWorkspace } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const number = (value: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(value);
const monthName = (value: string) => {
  const date = new Date(`${value}-01T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('tr-TR', { month: 'short' }).format(date);
};
const dateName = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short' }).format(date);
};
const tones: Record<string, string> = {
  critical: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
  major: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  minor: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
};

function PanelEmpty({ title, detail }: { title: string; detail: string }) {
  return <div className="grid min-h-36 place-items-center rounded-lg border border-dashed border-border bg-muted/20 p-5 text-center" data-testid="status-quality-chart-empty"><div><span className="mx-auto grid size-9 place-items-center rounded-full bg-accent text-accent-foreground"><Activity className="size-4" /></span><p className="mt-3 text-sm font-semibold">{title}</p><p className="mt-1 max-w-xs text-xs leading-5 text-muted-foreground">{detail}</p></div></div>;
}

function DashboardSkeleton() {
  return <div className="space-y-5" aria-label="Kalite özeti yükleniyor" data-testid="status-quality-dashboard-loading"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((n) => <Card key={n}><CardContent className="space-y-3 p-4"><Skeleton className="h-3 w-28" /><Skeleton className="h-9 w-24" /><Skeleton className="h-3 w-32" /></CardContent></Card>)}</div><div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]"><Card><CardContent className="p-4"><Skeleton className="h-72 w-full" /></CardContent></Card><Card><CardContent className="p-4"><Skeleton className="h-72 w-full" /></CardContent></Card></div></div>;
}

export default function QualityDashboardPage() {
  const query = useGetQualityWorkspace({ query: { queryKey: getGetQualityWorkspaceQueryKey(), staleTime: 60_000, refetchOnWindowFocus: true } });
  const [measurementIndex, setMeasurementIndex] = useState(0);
  const workspace: QualityWorkspace | undefined = query.data;
  const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  const chartColor = dark ? '#a6b8bc' : '#748489';
  const gridColor = dark ? 'rgba(220,235,232,.12)' : '#e4ebe8';
  const trends = workspace?.reports.monthlyTrend ?? [];
  const chartData = trends.map((row) => ({
    ...row,
    monthLabel: monthName(row.month),
    yieldRate: row.inspected ? Math.round((row.passed / row.inspected) * 1000) / 10 : null,
  }));
  const measurements = workspace?.reports.measurementSeries ?? [];
  const activeSeries = measurements[measurementIndex] ?? measurements[0];
  const measurementData = useMemo(() => activeSeries?.points.map((point) => ({ ...point, dateLabel: dateName(point.inspectionDate) })) ?? [], [activeSeries]);
  const activeHolds = workspace?.holds.filter((hold) => hold.status === 'active') ?? [];
  const scrappedHolds = workspace?.holds.filter((hold) => hold.status === 'scrapped') ?? [];
  const visibleScrappedQuantity = scrappedHolds.reduce((sum, hold) => sum + hold.quantity, 0);
  const openNcrs = workspace?.nonconformities.filter((item) => item.status !== 'closed') ?? [];
  const urgentItems = [
    ...openNcrs.map((item) => ({ key: `ncr-${item.id}`, type: 'ncr' as const, title: item.title, code: item.code, severity: item.severity, date: item.dueDate, detail: item.status === 'in_progress' ? 'İşlemde' : item.status === 'effectiveness' ? 'Etkinlik kontrolü' : 'Açık kayıt' })),
    ...activeHolds.map((hold) => ({ key: `hold-${hold.id}`, type: 'hold' as const, title: hold.stockName, code: hold.stockCode, severity: 'critical', date: hold.createdAt, detail: `${number(hold.quantity)} bloke · ${hold.quarantineWarehouseName}` })),
  ].sort((a, b) => {
    const order = { critical: 0, major: 1, minor: 2 };
    return (order[a.severity as keyof typeof order] ?? 2) - (order[b.severity as keyof typeof order] ?? 2);
  }).slice(0, 6);
  const defects = (workspace?.reports.defectsByCriterion ?? []).slice(0, 6);
  const suppliers = (workspace?.reports.supplierPerformance ?? []).slice(0, 5);
  const refreshTime = query.dataUpdatedAt ? new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(query.dataUpdatedAt) : null;

  return <main className="quality-dashboard min-h-[calc(100dvh-52px)] px-3 py-4 text-foreground sm:px-5 lg:px-7" data-testid="page-quality-dashboard">
    <div className="mx-auto max-w-[1580px] space-y-5">
      <header className="flex flex-col justify-between gap-4 border-b border-border pb-5 lg:flex-row lg:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2"><span className="grid size-7 place-items-center rounded-md bg-primary text-primary-foreground"><ShieldCheck className="size-4" /></span><span className="eyebrow">KALİTE GÜVENCESİ / KOMUTA GÖRÜNÜMÜ</span></div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">Kalite özeti</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">Muayene sonuçları, uygunsuzluklar ve bloke stok için tek, izlenebilir görünüm.</p>
          {refreshTime && <p className="mt-2 text-[11px] text-muted-foreground" data-testid="text-quality-dashboard-updated">Son veri: {refreshTime}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-border bg-card p-1" aria-label="Kalite sayfaları">
            <span className="inline-flex h-8 items-center gap-1.5 rounded px-3 text-xs font-bold text-primary" aria-current="page" data-testid="tab-quality-dashboard"><Activity className="size-3.5" /> Genel bakış</span>
            <Link href="/quality" className="inline-flex h-8 items-center gap-1.5 rounded px-3 text-xs font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground" data-testid="link-quality-operations"><ClipboardCheck className="size-3.5" /> Operasyon</Link>
          </div>
          <Button variant="outline" size="sm" onClick={() => void query.refetch()} disabled={query.isFetching} data-testid="button-refresh-quality-dashboard"><RefreshCw className={`mr-2 size-3.5 ${query.isFetching ? 'animate-spin' : ''}`} /> Yenile</Button>
          <Link href="/quality" className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:opacity-90" data-testid="link-open-quality-operations">Kayıtları yönet <ArrowRight className="size-3.5" /></Link>
        </div>
      </header>

      {query.isError ? <section className="rounded-lg border border-destructive/30 bg-destructive/5 p-8 text-center" role="alert" data-testid="status-quality-dashboard-error"><AlertCircle className="mx-auto mb-3 size-7 text-destructive" /><h2 className="text-base font-semibold">Kalite özeti yüklenemedi</h2><p className="mt-1 text-sm text-muted-foreground">Bağlantıyı veya kalite erişim iznini kontrol edin. Veriler gelmeden gösterge üretilmez.</p><Button variant="outline" className="mt-4" onClick={() => void query.refetch()} data-testid="button-retry-quality-dashboard">Yeniden dene</Button></section>
        : query.isLoading && !workspace ? <DashboardSkeleton />
          : !workspace ? <PanelEmpty title="Kalite verisi yok" detail="Çalışma alanından kullanılabilir kalite verisi alınamadı. Yenileyerek tekrar deneyin." />
            : <div className="space-y-4 animate-rise">
              <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Kalite göstergeleri">
                <Metric label="Bu ay muayene" value={number(workspace.summary.inspectionsThisMonth)} note="Rapor penceresinde kaydedilen kontrol" icon={ClipboardCheck} accent="teal" testId="metric-inspections-month" />
                <Metric label="Kabul oranı" value={`${number(workspace.summary.passRate)}%`} note="Mevcut rapor dönemindeki muayeneler" icon={CheckCircle2} accent="green" testId="metric-pass-rate" />
                <Metric label="Açık uygunsuzluk" value={number(workspace.summary.openNonconformities)} note="Kapanmamış DÖF kayıtları" icon={ShieldAlert} accent="amber" testId="metric-open-nonconformities" />
                <Metric label="Aktif bloke miktarı" value={number(workspace.summary.activeHeldQuantity)} note="Karantinada; yeniden muayene / karar bekler" icon={PackageX} accent="rose" testId="metric-held-quantity" />
              </section>

              <section className="grid gap-4 xl:grid-cols-[1.65fr_1fr]">
                <Card className="overflow-hidden">
                  <CardHeader className="flex-row items-start justify-between border-b border-border px-4 py-3.5"><div><p className="eyebrow">MUAYENE PERFORMANSI</p><CardTitle className="mt-1 text-base">Muayene sonucu eğilimi</CardTitle><p className="mt-1 text-xs text-muted-foreground">Aylık kabul / ret sayısı ve muayene bazlı kabul oranı</p></div><span className="rounded border border-border px-2 py-1 text-[10px] font-medium text-muted-foreground">12 aylık pencere</span></CardHeader>
                  <CardContent className="px-2 pb-3 pt-4 sm:px-4">
                    {chartData.some((row) => row.inspected > 0) ? <div className="h-[270px]" data-testid="chart-quality-monthly-trend"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={chartData} margin={{ top: 12, right: 12, left: -18, bottom: 0 }}>
                      <CartesianGrid stroke={gridColor} vertical={false} /><XAxis dataKey="monthLabel" tick={{ fill: chartColor, fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis yAxisId="count" tick={{ fill: chartColor, fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} /><YAxis yAxisId="rate" orientation="right" domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fill: chartColor, fontSize: 10 }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ background: dark ? '#17272b' : '#fffefa', border: `1px solid ${gridColor}`, borderRadius: 8, fontSize: 11 }} formatter={(value: number, name: string) => [name === 'Kabul oranı' ? `${number(value)}%` : number(value), name]} labelFormatter={(label) => `Ay: ${label}`} />
                      <Bar yAxisId="count" dataKey="passed" name="Kabul" stackId="quality" fill="#278a79" radius={[2, 2, 0, 0]} maxBarSize={26} /><Bar yAxisId="count" dataKey="failed" name="Ret" stackId="quality" fill="#c66b5d" maxBarSize={26} /><Line yAxisId="rate" type="monotone" dataKey="yieldRate" name="Kabul oranı" stroke="#b47a2a" strokeWidth={2.5} dot={{ r: 2, fill: '#b47a2a' }} connectNulls={false} />
                    </ComposedChart></ResponsiveContainer></div> : <PanelEmpty title="Eğilim için muayene yok" detail="Rapor döneminde muayene kaydı bulunmadığında grafik boş bırakılır." />}
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-2 text-[10px] text-muted-foreground"><span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-[#278a79]" /> Kabul edilen muayeneler</span><span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-[#c66b5d]" /> Reddedilen muayeneler</span><span className="inline-flex items-center gap-1.5"><i className="h-0.5 w-3 bg-[#b47a2a]" /> Muayene kabul oranı</span></div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="border-b border-border px-4 py-3.5"><p className="eyebrow">ÖNCELİKLİ TAKİP</p><CardTitle className="mt-1 text-base">Dikkat gerektiren kayıtlar</CardTitle><p className="mt-1 text-xs text-muted-foreground">Uygunsuzluklar ve aktif karantina · en fazla 6 kayıt</p></CardHeader>
                  <CardContent className="p-0">
                    {urgentItems.length ? <div className="divide-y divide-border">{urgentItems.map((item) => <div key={item.key} className="flex items-start gap-3 px-4 py-3" data-testid={`row-quality-attention-${item.key}`}><span className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-md ${item.type === 'hold' ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'}`}>{item.type === 'hold' ? <PackageX className="size-3.5" /> : <AlertCircle className="size-3.5" />}</span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="font-mono text-[10px] font-bold text-primary">{item.code}</span>{item.type === 'ncr' && <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${tones[item.severity] ?? tones.minor}`}>{item.severity === 'critical' ? 'Kritik' : item.severity === 'major' ? 'Majör' : 'Minör'}</span>}</div><p className="mt-1 line-clamp-1 text-xs font-semibold">{item.title}</p><p className="mt-1 text-[10px] text-muted-foreground">{item.detail}{item.date ? ` · ${dateName(item.date)}` : ''}</p></div></div>)}</div> : <div className="p-4"><PanelEmpty title="Açık takip kaydı yok" detail="Kapanmamış uygunsuzluk veya aktif karantina görünmüyor." /></div>}
                    <div className="border-t border-border px-4 py-3"><Link href="/quality" className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline" data-testid="link-review-quality-records">Operasyon alanını aç <ArrowRight className="size-3.5" /></Link><p className="mt-1 text-[10px] leading-4 text-muted-foreground">Bloke stok bu görünümde değiştirilemez; aksiyonlar operasyon alanında yetkiye göre verilir.</p></div>
                  </CardContent>
                </Card>
              </section>

              <section className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader className="border-b border-border px-4 py-3.5"><p className="eyebrow">TEDARİKÇİ KALİTESİ</p><CardTitle className="mt-1 text-base">Giriş kontrolü ret oranı</CardTitle><p className="mt-1 text-xs text-muted-foreground">Rapor penceresinde kontrol edilen miktara göre</p></CardHeader>
                  <CardContent className="p-4">
                    {suppliers.length ? <div className="space-y-3" data-testid="list-quality-suppliers">{suppliers.map((supplier) => <div key={supplier.supplierName} className="grid grid-cols-[minmax(90px,1fr)_2fr_52px] items-center gap-3" data-testid={`row-quality-supplier-${encodeURIComponent(supplier.supplierName)}`}><div className="min-w-0"><p className="truncate text-xs font-semibold">{supplier.supplierName}</p><p className="text-[10px] text-muted-foreground">{number(supplier.inspections)} muayene</p></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${supplier.rejectionRate >= 5 ? 'bg-rose-500' : 'bg-teal-600'}`} style={{ width: `${Math.min(100, Math.max(supplier.rejectionRate, supplier.rejectedQuantity > 0 ? 2 : 0))}%` }} /></div><span className={`text-right font-mono text-xs font-bold tabular-nums ${supplier.rejectionRate >= 5 ? 'text-destructive' : 'text-foreground'}`}>{number(supplier.rejectionRate)}%</span></div>)}</div> : <PanelEmpty title="Tedarikçi verisi yok" detail="Dönem içinde tedarikçi adıyla kaydedilmiş giriş muayenesi bulunmuyor." />}
                    {suppliers.length > 0 && <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-[10px] text-muted-foreground"><span>Toplam kontrol edilen miktar</span><span className="font-mono font-semibold text-foreground">{number(suppliers.reduce((sum, item) => sum + item.checkedQuantity, 0))}</span></div>}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="border-b border-border px-4 py-3.5"><p className="eyebrow">HATA KAYNAKLARI</p><CardTitle className="mt-1 text-base">En sık başarısız kriterler</CardTitle><p className="mt-1 text-xs text-muted-foreground">Kontrol sonuçlarında kaydedilen başarısız kriter sayısı</p></CardHeader>
                  <CardContent className="p-4">
                    {defects.length ? <div className="space-y-3" data-testid="list-quality-defects">{defects.map((defect, index) => <div key={defect.criterionName} className="grid grid-cols-[minmax(80px,1fr)_1.7fr_30px] items-center gap-3" data-testid={`row-quality-defect-${index}`}><p className="truncate text-xs font-medium" title={defect.criterionName}>{defect.criterionName}</p><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-[#c66b5d]" style={{ width: `${defects[0]?.failures ? Math.max(4, defect.failures / defects[0].failures * 100) : 0}%` }} /></div><span className="text-right font-mono text-xs font-bold tabular-nums">{number(defect.failures)}</span></div>)}</div> : <PanelEmpty title="Başarısız kriter yok" detail="Rapor döneminde başarısız ölçüm veya kriter sonucu kaydedilmemiş." />}
                  </CardContent>
                </Card>
              </section>

              <section className="grid gap-4 xl:grid-cols-[1.7fr_1fr]">
                <Card>
                  <CardHeader className="flex-col gap-3 border-b border-border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"><div><p className="eyebrow">ÖLÇÜM DAĞILIMI</p><CardTitle className="mt-1 text-base">Kriter ölçüm seyri</CardTitle><p className="mt-1 text-xs text-muted-foreground">Kaydedilen değerler ve tanımlı alt / üst limitler</p></div>
                    {measurements.length > 1 && <select value={measurementIndex} onChange={(event) => setMeasurementIndex(Number(event.target.value))} className="h-9 max-w-full rounded-md border border-input bg-background px-3 text-xs" aria-label="Ölçüm kriteri seç" data-testid="select-quality-measurement">{measurements.map((item, index) => <option key={item.criterionId} value={index}>{item.criterionName}</option>)}</select>}
                  </CardHeader>
                  <CardContent className="p-3 sm:p-4">
                    {activeSeries && measurementData.length ? <><div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-muted-foreground"><span className="font-semibold text-foreground">{activeSeries.criterionName}{activeSeries.unit ? ` · ${activeSeries.unit}` : ''}</span>{activeSeries.lowerLimit !== null && <span>Alt limit {number(activeSeries.lowerLimit)}</span>}{activeSeries.upperLimit !== null && <span>Üst limit {number(activeSeries.upperLimit)}</span>}</div><div className="h-[225px]" data-testid="chart-quality-measurement"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={measurementData} margin={{ top: 12, right: 12, left: -14, bottom: 0 }}><CartesianGrid stroke={gridColor} vertical={false} /><XAxis dataKey="dateLabel" tick={{ fill: chartColor, fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis tick={{ fill: chartColor, fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip contentStyle={{ background: dark ? '#17272b' : '#fffefa', border: `1px solid ${gridColor}`, borderRadius: 8, fontSize: 11 }} formatter={(value: number) => [`${number(value)}${activeSeries.unit ? ` ${activeSeries.unit}` : ''}`, 'Ölçüm']} labelFormatter={(label) => `Tarih: ${label}`} />{activeSeries.lowerLimit !== null && <ReferenceLine y={activeSeries.lowerLimit} stroke="#c66b5d" strokeDasharray="4 4" label={{ value: 'Alt', fill: '#c66b5d', fontSize: 9, position: 'insideTopLeft' }} />}{activeSeries.upperLimit !== null && <ReferenceLine y={activeSeries.upperLimit} stroke="#c66b5d" strokeDasharray="4 4" label={{ value: 'Üst', fill: '#c66b5d', fontSize: 9, position: 'insideTopLeft' }} />}<Line type="monotone" dataKey="value" name="Ölçüm" stroke="#278a79" strokeWidth={2} dot={{ r: 2.5, fill: '#278a79' }} activeDot={{ r: 4 }} /></ComposedChart></ResponsiveContainer></div></> : <PanelEmpty title="Ölçüm serisi bulunmuyor" detail="Ölçüm yöntemiyle, sayısal değer ve tanımlı kriter bulunan kayıtlar olduğunda seyir gösterilir." />}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="border-b border-border px-4 py-3.5"><p className="eyebrow">KARANTİNA SONUCU</p><CardTitle className="mt-1 text-base">Görünen hurda kayıtları</CardTitle><p className="mt-1 text-xs text-muted-foreground">Çözülmüş kayıtların sağlanan son 100 kaydı içinde</p></CardHeader>
                  <CardContent className="p-4">
                    {scrappedHolds.length ? <div data-testid="summary-quality-scrap"><p className="font-serif text-3xl font-semibold tabular-nums">{number(visibleScrappedQuantity)}</p><p className="mt-1 text-xs text-muted-foreground">Hurdaya ayrılan miktar · {scrappedHolds.length} kayıt</p><div className="mt-4 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50/70 p-3 text-[10px] leading-4 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200"><AlertCircle className="size-4 shrink-0" /><span>Bu görünüm dönemsel hurda trendi değildir; yalnızca API’nin sağladığı çözülmüş kayıt kesitini özetler.</span></div></div> : <PanelEmpty title="Görünen hurda kaydı yok" detail="Sağlanan çözülmüş karantina kayıtlarında hurdaya ayrılmış miktar bulunmuyor." />}
                  </CardContent>
                </Card>
              </section>
              <footer className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2 text-[10px] text-muted-foreground"><span className="inline-flex items-center gap-1.5"><Factory className="size-3.5" /> Veriler kalite çalışma alanından, mevcut şirket / şube kapsamıyla alınır.</span><span>Özet metrikler yalnızca API kapsamındaki kayıtları yansıtır.</span></footer>
            </div>}
    </div>
  </main>;
}

function Metric({ label, value, note, icon: Icon, accent, testId }: { label: string; value: string; note: string; icon: typeof Activity; accent: string; testId: string }) {
  const colors: Record<string, string> = {
    teal: 'bg-teal-50 text-teal-800 dark:bg-teal-950/50 dark:text-teal-300',
    green: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
    amber: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
    rose: 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
  };
  return <Card className="overflow-hidden"><CardContent className="relative flex items-start justify-between gap-3 p-4"><span className={`absolute inset-y-0 left-0 w-1 ${accent === 'rose' ? 'bg-rose-500' : accent === 'amber' ? 'bg-amber-500' : accent === 'green' ? 'bg-emerald-600' : 'bg-teal-600'}`} /><div className="min-w-0 pl-1"><p className="text-[10px] font-bold uppercase tracking-[.12em] text-muted-foreground">{label}</p><p className="mt-2 font-serif text-3xl font-semibold tabular-nums tracking-tight" data-testid={testId}>{value}</p><p className="mt-1 text-[10px] leading-4 text-muted-foreground">{note}</p></div><span className={`grid size-9 shrink-0 place-items-center rounded-md ${colors[accent]}`}><Icon className="size-4" /></span></CardContent></Card>;
}
