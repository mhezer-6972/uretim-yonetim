import { useEffect, useMemo, useRef, useState } from 'react';
import { getGetReportsQueryKey, useGetReports } from '@workspace/api-client-react';
import type { GetReportsParams, Reports } from '@workspace/api-client-react';
import {
  Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  AlertCircle, ArrowDownLeft, ArrowUpRight, CalendarDays, ChevronDown, Download, Printer, RefreshCw,
} from 'lucide-react';

const monthNames = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const formatter = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 });
const compactFormatter = new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 });
const colors = { ink: '#33495a', teal: '#4e8178', gold: '#bd8844', grid: '#e6e3da', muted: '#7b8585' };
const intervals = [
  { label: '5 dk', value: 300_000 },
  { label: '15 dk', value: 900_000 },
  { label: '1 saat', value: 3_600_000 },
];
type MonthRow = { month: string; monthLabel: string; collections: number; payments: number; invoices: number; invoiced: number };

function isTargetWithin(container: Element | null, target: EventTarget | null): boolean {
  return Boolean(container && target instanceof Node && container.contains(target));
}

function monthRows(report: Reports | undefined, year: number): MonthRow[] {
  return monthNames.map((monthLabel, index) => {
    const month = `${year}-${String(index + 1).padStart(2, '0')}`;
    const movement = report?.finance?.monthlyMovements?.find((item) => item.month === month);
    const sales = report?.sales?.monthlyTotals?.find((item) => item.month === month);
    return {
      month, monthLabel,
      collections: movement?.customerCollections ?? 0,
      payments: movement?.supplierPayments ?? 0,
      invoices: sales?.invoiceCount ?? 0,
      invoiced: sales?.invoicedAmount ?? 0,
    };
  });
}

function csvDownload<Row extends Record<string, string | number>>(
  rows: Row[],
  fields: Array<keyof Row>,
  filename: string,
  labels: Partial<Record<keyof Row, string>> = {},
) {
  const lines = [
    fields.map((field) => labels[field] ?? String(field)).join(';'),
    ...rows.map((row) => fields.map((field) => {
      const value = String(row[field]).replaceAll('.', ',');
      return value.includes(';') || value.includes('"') || value.includes('\n') ? `"${value.replaceAll('"', '""')}"` : value;
    }).join(';')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function currency(value: number) {
  return formatter.format(value);
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ name?: string; value?: number; color?: string }>; label?: string }) {
  if (!active || !payload?.length) return null;
  return <div className="rounded-lg border border-[#dedbd1] bg-[#fffefa] px-3 py-2.5 text-xs shadow-lg">
    <p className="mb-1.5 font-semibold text-[#354a5a]">{label}</p>
    {payload.map((item) => <div key={item.name} className="flex min-w-36 items-center justify-between gap-5 py-0.5">
      <span className="flex items-center gap-1.5 text-muted-foreground"><i className="size-2 rounded-full" style={{ background: item.color }} />{item.name}</span>
      <strong className="font-mono-ui text-[#354a5a]">{item.name === 'Fatura adedi' ? Number(item.value ?? 0).toLocaleString('tr-TR') : currency(Number(item.value ?? 0))}</strong>
    </div>)}
  </div>;
}

function AgingPanel({ aging }: { aging: Reports['finance']['openInvoiceAging'] }) {
  const bucketLabels: Record<string, string> = {
    not_due: 'Vadesi gelmemiş', overdue_1_30: '1–30 gün gecikmiş',
    overdue_31_60: '31–60 gün gecikmiş', overdue_61_plus: '61+ gün gecikmiş',
  };
  const exportRows = [
    ...aging.receivables.map((bucket) => ({
      side: 'Alacaklar',
      bucket: bucketLabels[bucket.bucket] ?? bucket.bucket,
      invoiceCount: bucket.invoiceCount,
      amount: bucket.amount,
    })),
    ...aging.payables.map((bucket) => ({
      side: 'Borçlar',
      bucket: bucketLabels[bucket.bucket] ?? bucket.bucket,
      invoiceCount: bucket.invoiceCount,
      amount: bucket.amount,
    })),
  ];
  const rows = [
    { name: 'Müşteri alacakları', buckets: aging.receivables, color: '#568378' },
    { name: 'Tedarikçi borçları', buckets: aging.payables, color: '#bd8844' },
  ];
  return <section className="overflow-hidden rounded-xl border border-[#dedbd1] bg-[#fffefa]">
    <div className="flex items-center justify-between gap-3 border-b border-[#e9e6dc] px-4 py-3">
      <div><h3 className="font-display text-sm font-extrabold text-[#33495a]">Açık fatura vade dağılımı</h3>
      <p className="mt-1 text-[10px] text-muted-foreground">Bugün itibarıyla düzenlenmiş, açık fatura bakiyeleri</p></div>
      <button type="button" onClick={() => csvDownload(exportRows, ['side', 'bucket', 'invoiceCount', 'amount'], 'acik-fatura-vade-dagilimi.csv', {
        side: 'Yön', bucket: 'Vade durumu', invoiceCount: 'Fatura adedi', amount: 'Tutar (TRY)',
      })} className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-[#dedbd1] px-2 text-[9px] font-semibold text-[#53696d] hover:bg-[#f4f2eb]" aria-label="Açık fatura vade dağılımını CSV olarak indir" data-testid="export-aging-csv"><Download size={12} /> CSV</button>
    </div>
    <div className="divide-y divide-[#eeece5]">
      {rows.map(({ name, buckets, color }) => <div key={name} className="p-3.5">
        <p className="mb-2 text-xs font-bold text-[#405667]">{name}</p>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
          {buckets.map((bucket) => <div key={bucket.bucket} title={`${bucketLabels[bucket.bucket] ?? bucket.bucket}: ${currency(bucket.amount)} · ${bucket.invoiceCount} fatura`}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[10px] text-muted-foreground">{bucketLabels[bucket.bucket] ?? bucket.bucket}</span>
              <span className="font-mono-ui text-[10px] font-medium text-[#33495a]">{compactFormatter.format(bucket.amount)}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#eeece5]">
              <div className="h-full rounded-full" style={{ width: `${Math.min(100, bucket.amount / Math.max(1, ...buckets.map((item) => item.amount)) * 100)}%`, background: color }} />
            </div>
          </div>)}
        </div>
      </div>)}
    </div>
  </section>;
}

export function FinanceDashboard() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [interval, setInterval] = useState(intervals[0].value);
  const [refreshMenu, setRefreshMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const params = useMemo<GetReportsParams>(() => ({
    from: `${year}-01-01`, to: `${year}-12-31`,
  }), [year]);
  const reportQuery = useGetReports(params, {
    query: {
      queryKey: getGetReportsQueryKey(params),
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      refetchInterval: autoRefresh ? interval : false,
    },
  });
  const report = reportQuery.data;
  const hasMonthlyMovements = Array.isArray(report?.finance?.monthlyMovements);
  const hasInvoiceSeries = Array.isArray(report?.sales?.monthlyTotals);
  const aging = report?.finance?.openInvoiceAging;
  const hasAging = Boolean(
    aging &&
    Array.isArray(aging.receivables) &&
    Array.isArray(aging.payables),
  );
  const rows = useMemo(() => monthRows(report, year), [report, year]);
  const monthlyInvoices = rows.reduce((sum, item) => sum + item.invoices, 0);
  const totalInvoiced = rows.reduce((sum, item) => sum + item.invoiced, 0);

  useEffect(() => {
    const dismiss = (event: MouseEvent) => {
      if (!isTargetWithin(menuRef.current, event.target)) setRefreshMenu(false);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setRefreshMenu(false); };
    document.addEventListener('mousedown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  const updatedAt = reportQuery.dataUpdatedAt
    ? new Date(reportQuery.dataUpdatedAt).toLocaleString('tr-TR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    : null;
  const loading = reportQuery.isLoading || reportQuery.isFetching;

  return <section className="mb-5 space-y-4" aria-label="Finansal gösterge paneli" data-testid="finance-dashboard">
    <div className="relative overflow-hidden rounded-xl border border-[#d8d5ca] bg-[#f1f0e9] p-4 md:p-5">
      <div className="absolute right-0 top-0 h-full w-1 bg-[#bd8844]" />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.18em] text-[#927146]">Finansal izleme · Takvim yılı</p>
          <h2 className="mt-1 font-display text-xl font-extrabold tracking-tight text-[#293e4e] md:text-2xl">Finansal görünüm</h2>
          <p className="mt-1 text-[11px] text-[#68777b]">Fatura, tahsilat ve tedarikçi ödeme hareketleri — seçili şube kapsamı</p>
          {updatedAt && <p className="mt-2 text-[9px] text-muted-foreground">Son güncelleme: {updatedAt}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <label className="flex h-9 items-center gap-2 rounded-md border border-[#d8d5ca] bg-[#fffefa] px-2.5">
            <CalendarDays size={14} className="text-[#698078]" />
            <span className="text-[10px] font-semibold text-muted-foreground">Yıl</span>
            <select aria-label="Rapor takvim yılı" value={year} onChange={(event) => setYear(Number(event.target.value))} className="bg-transparent text-xs font-bold text-[#33495a] outline-none" data-testid="finance-year-filter">
              {Array.from({ length: 7 }, (_, index) => new Date().getFullYear() - index).map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <div className="relative flex h-9 items-center rounded-md border border-[#d8d5ca] bg-[#fffefa]" ref={menuRef}>
            <button type="button" onClick={() => void reportQuery.refetch()} disabled={reportQuery.isFetching} className="flex h-full items-center gap-1.5 px-2.5 text-[10px] font-semibold text-[#405667] hover:bg-[#f4f2eb] disabled:opacity-60" aria-label="Raporu yenile" data-testid="finance-refresh">
              <RefreshCw size={13} className={reportQuery.isFetching ? 'animate-spin' : ''} /> Yenile
            </button>
            <span className="h-5 w-px bg-[#e5e1d7]" />
            <button type="button" aria-label="Otomatik yenileme ayarları" aria-expanded={refreshMenu} onClick={() => setRefreshMenu((open) => !open)} className="grid h-full w-8 place-items-center text-[#627578] hover:bg-[#f4f2eb]"><ChevronDown size={14} /></button>
            {refreshMenu && <div className="absolute right-0 top-10 z-30 w-56 rounded-lg border border-[#dedbd1] bg-[#fffefa] p-3 shadow-xl" role="dialog" aria-label="Yenileme ayarları">
              <label className="flex items-center justify-between text-xs font-semibold text-[#405667]">
                Otomatik yenileme
                <input type="checkbox" checked={autoRefresh} onChange={(event) => setAutoRefresh(event.target.checked)} aria-label="Otomatik yenilemeyi aç" className="size-4 accent-[#557d73]" />
              </label>
              <p className="mt-1 text-[9px] leading-4 text-muted-foreground">Kapalı başlar. Açıldığında seçilen aralıkta yenilenir.</p>
              <div className="mt-2 flex gap-1.5">{intervals.map((option) => <button key={option.value} type="button" disabled={!autoRefresh} onClick={() => setInterval(option.value)} aria-pressed={interval === option.value} className={`rounded-md px-2 py-1 text-[10px] ${interval === option.value ? 'bg-[#e8eee8] font-bold text-[#41685f]' : 'bg-[#f1f0e9] text-[#63716f]'} disabled:opacity-50`}>{option.label}</button>)}</div>
            </div>}
          </div>
          <button type="button" onClick={() => window.print()} className="grid size-9 place-items-center rounded-md border border-[#d8d5ca] bg-[#fffefa] text-[#53696d] hover:bg-[#f4f2eb]" aria-label="Yazdır veya PDF kaydet" title="Yazdır veya PDF kaydet" data-testid="finance-print"><Printer size={15} /></button>
        </div>
      </div>
    </div>

    {reportQuery.isError && !report && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e8c7b6] bg-[#fbf1eb] p-4 text-xs text-[#8e513b]">
      <span className="inline-flex items-center gap-2"><AlertCircle size={15} /> Finans raporu alınamadı. Bağlantıyı kontrol edip yeniden deneyin.</span>
      <button type="button" onClick={() => void reportQuery.refetch()} className="rounded-md border border-[#d8b7a7] px-3 py-1.5 font-semibold hover:bg-white/60">Yeniden dene</button>
    </div>}
    {report && (!hasMonthlyMovements || !hasInvoiceSeries || !hasAging) && <div role="status" className="rounded-lg border border-[#e7d9b7] bg-[#fbf5e8] px-3.5 py-2.5 text-[10px] leading-4 text-[#725f3c]">
      Finans raporunun bazı yeni özetleri alınamadı. Fatura ve cari kayıtlar görünür kalır; eksik hareket/vade bölümlerinde sıfır değer varsayılmamıştır.
    </div>}

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <article className="rounded-xl border border-[#d8d5ca] bg-[#fffefa] p-4">
        <div className="flex items-center justify-between"><span className="text-[10px] font-semibold text-muted-foreground">Fatura tutarı · {year}</span><span className="grid size-7 place-items-center rounded-md bg-[#f3ead9] text-[#a4783e]"><ArrowUpRight size={14} /></span></div>
        {loading && !report ? <div className="mt-3 h-7 w-32 animate-pulse rounded bg-[#eeece5]" /> : <strong className="mt-2 block font-mono-ui text-xl tracking-tight text-[#33495a]" title={report && hasInvoiceSeries ? currency(totalInvoiced) : undefined}>{report && hasInvoiceSeries ? currency(totalInvoiced) : '—'}</strong>}
        <p className="mt-1 text-[9px] text-muted-foreground">{loading && !report ? 'Yükleniyor…' : report && hasInvoiceSeries ? `${monthlyInvoices} fatura · fatura tarihine göre` : 'Fatura özeti alınamadı'}</p>
      </article>
      <article className="rounded-xl border border-[#d8d5ca] bg-[#fffefa] p-4">
        <div className="flex items-center justify-between"><span className="text-[10px] font-semibold text-muted-foreground">Müşterilerden tahsilat · {year}</span><span className="grid size-7 place-items-center rounded-md bg-[#e4eee8] text-[#4e8178]"><ArrowDownLeft size={14} /></span></div>
        {loading && !report ? <div className="mt-3 h-7 w-32 animate-pulse rounded bg-[#eeece5]" /> : <strong className="mt-2 block font-mono-ui text-xl tracking-tight text-[#33495a]" title={report?.finance ? currency(report.finance.customerCollections) : undefined}>{report?.finance ? currency(report.finance.customerCollections) : '—'}</strong>}
        <p className="mt-1 text-[9px] text-muted-foreground">Ödeme hareketleri · {year} kapsamı</p>
      </article>
      <article className="rounded-xl border border-[#d8d5ca] bg-[#fffefa] p-4">
        <div className="flex items-center justify-between"><span className="text-[10px] font-semibold text-muted-foreground">Tedarikçilere ödeme · {year}</span><span className="grid size-7 place-items-center rounded-md bg-[#f3e8dc] text-[#a46f46]"><ArrowUpRight size={14} /></span></div>
        {loading && !report ? <div className="mt-3 h-7 w-32 animate-pulse rounded bg-[#eeece5]" /> : <strong className="mt-2 block font-mono-ui text-xl tracking-tight text-[#33495a]" title={report?.finance ? currency(report.finance.supplierPayments) : undefined}>{report?.finance ? currency(report.finance.supplierPayments) : '—'}</strong>}
        <p className="mt-1 text-[9px] text-muted-foreground">Ödeme hareketleri · {year} kapsamı</p>
      </article>
      <article className="rounded-xl border border-[#d8d5ca] bg-[#e9eeeb] p-4">
        <div className="flex items-center justify-between"><span className="text-[10px] font-semibold text-[#5d706d]">Açık müşteri / tedarikçi bakiyesi</span><span className="grid size-7 place-items-center rounded-md bg-[#dce7e1] text-[#557d73]"><CalendarDays size={14} /></span></div>
        {loading && !report ? <div className="mt-3 h-7 w-32 animate-pulse rounded bg-[#dce3dd]" /> : <strong className="mt-2 block font-mono-ui text-xl tracking-tight text-[#33495a]" title={report?.finance ? `Alacak ${currency(report.finance.receivableBalance)} · Borç ${currency(report.finance.payableBalance)}` : undefined}>{report?.finance ? <>{currency(report.finance.receivableBalance)} <span className="text-xs font-sans text-[#788784]">/</span> {currency(report.finance.payableBalance)}</> : '—'}</strong>}
        <p className="mt-1 text-[9px] text-[#6f7d79]">Cari defter bakiyeleri · bilanço değildir</p>
      </article>
    </div>

    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(310px,.9fr)]">
      <section className="overflow-hidden rounded-xl border border-[#dedbd1] bg-[#fffefa]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e9e6dc] px-4 py-3">
          <div><h3 className="font-display text-sm font-extrabold text-[#33495a]">Tahsilat ve tedarikçi ödemeleri</h3><p className="mt-1 text-[10px] text-muted-foreground">Ödeme hareketleri tarihi · {year}</p></div>
          <button type="button" disabled={!report || loading} onClick={() => csvDownload(rows, ['month', 'monthLabel', 'collections', 'payments'], `tahsilat-ve-odemeler-${year}.csv`, {
            month: 'Dönem', monthLabel: 'Ay', collections: 'Müşteri tahsilatı (TRY)', payments: 'Tedarikçi ödemesi (TRY)',
          })} className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#dedbd1] px-2 text-[9px] font-semibold text-[#53696d] hover:bg-[#f4f2eb] disabled:opacity-50" aria-label="Tahsilat ve ödeme verilerini CSV olarak indir"><Download size={12} /> CSV</button>
        </div>
        {loading && !report ? <div className="m-4 h-[250px] animate-pulse rounded-lg bg-[#f0efe9]" /> :
          !report || !hasMonthlyMovements ? <div className="grid h-[250px] place-items-center px-6 text-center"><div><p className="text-xs font-semibold text-[#53696d]">{report ? 'Aylık hareket verisi alınamadı' : 'Finans verisi görüntülenemiyor'}</p><p className="mt-1 text-[10px] text-muted-foreground">{report ? 'Rapor API şeması bu alanı içermiyor; yanlışlıkla sıfır gösterilmiyor.' : 'Rapor bağlantısını yenileyerek tekrar deneyin.'}</p></div></div> :
            rows.every((item) => item.collections === 0 && item.payments === 0) ? <div className="grid h-[250px] place-items-center px-6 text-center"><div><p className="text-xs font-semibold text-[#53696d]">Bu yıl için ödeme hareketi yok</p><p className="mt-1 text-[10px] text-muted-foreground">Fatura tahsilatı ve tedarikçi ödemeleri tüm nakit hareketlerini kapsamaz.</p></div></div> :
            <div className="h-[250px] px-2 py-3">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <defs><linearGradient id="collectionsFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={colors.teal} stopOpacity={0.23} /><stop offset="100%" stopColor={colors.teal} stopOpacity={0.02} /></linearGradient></defs>
                  <CartesianGrid stroke={colors.grid} strokeDasharray="3 4" vertical={false} />
                  <XAxis dataKey="monthLabel" tick={{ fontSize: 10, fill: colors.muted }} axisLine={false} tickLine={false} />
                  <YAxis width={56} tickFormatter={(value) => compactFormatter.format(value)} tick={{ fontSize: 9, fill: colors.muted }} axisLine={false} tickLine={false} />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend wrapperStyle={{ fontSize: '10px', paddingTop: '6px' }} />
                  <Area dataKey="collections" name="Müşteri tahsilatı" type="monotone" stroke={colors.teal} fill="url(#collectionsFill)" strokeWidth={2} isAnimationActive={false} />
                  <Area dataKey="payments" name="Tedarikçi ödemesi" type="monotone" stroke={colors.gold} fill="transparent" strokeWidth={2} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>}
        <p className="border-t border-[#eeece5] px-4 py-2 text-[9px] leading-4 text-muted-foreground">Tahsilat ve ödeme serisi, müşteri/tedarikçi ödeme hareketlerini gösterir; tüm kasa ve banka faaliyetleri değildir.</p>
      </section>

      <section className="overflow-hidden rounded-xl border border-[#dedbd1] bg-[#fffefa]">
        <div className="flex items-center justify-between gap-2 border-b border-[#e9e6dc] px-4 py-3">
          <div><h3 className="font-display text-sm font-extrabold text-[#33495a]">Açık cari bakiyeler</h3><p className="mt-1 text-[10px] text-muted-foreground">Güncel müşteri ve tedarikçi defter bakiyesi</p></div>
        </div>
        {loading && !report ? <div className="m-4 h-[154px] animate-pulse rounded-lg bg-[#f0efe9]" /> :
          report?.finance ? <div className="space-y-3 p-4">
            {[{ name: 'Müşterilerden alacak', value: report.finance.receivableBalance, color: colors.teal }, { name: 'Tedarikçilere borç', value: report.finance.payableBalance, color: colors.gold }].map((item) => <div key={item.name} className="rounded-lg border border-[#ece9df] bg-[#fbfaf6] p-3">
              <div className="flex items-center justify-between gap-3"><span className="text-[10px] font-semibold text-[#63716f]">{item.name}</span><strong className="font-mono-ui text-sm text-[#33495a]" title={currency(item.value)}>{currency(item.value)}</strong></div>
              <div className="mt-2 h-1.5 rounded-full bg-[#ece9df]"><div className="h-full max-w-full rounded-full" style={{ width: `${Math.min(100, Math.abs(item.value) / Math.max(1, Math.abs(report.finance.receivableBalance), Math.abs(report.finance.payableBalance)) * 100)}%`, background: item.color }} /></div>
            </div>)}
            <div className="flex items-start gap-2 rounded-md border border-[#e9e2d2] bg-[#f7f2e7] p-2.5 text-[9px] leading-4 text-[#74654e]">
              <AlertCircle size={13} className="mt-0.5 shrink-0" /> Kasa, banka ve çek bakiyeleri bu rapor yanıtında izlenmiyor.
            </div>
          </div> : <div className="grid h-[154px] place-items-center text-xs text-muted-foreground">Rapor verisi yok</div>}
      </section>
    </div>

    {report && <div className="grid gap-4 xl:grid-cols-2">
      {hasAging ? <AgingPanel aging={aging!} /> : <section className="rounded-xl border border-[#dedbd1] bg-[#fffefa] p-4">
        <h3 className="font-display text-sm font-extrabold text-[#33495a]">Açık fatura vade dağılımı</h3>
        <p className="mt-2 text-[10px] leading-4 text-muted-foreground">Vade verisi alınamadı; bu bölüm eksik API verisini sıfır gibi göstermiyor.</p>
      </section>}
      <section className="overflow-hidden rounded-xl border border-[#dedbd1] bg-[#fffefa]">
        <div className="flex items-center justify-between gap-2 border-b border-[#e9e6dc] px-4 py-3">
          <div><h3 className="font-display text-sm font-extrabold text-[#33495a]">Fatura hacmi</h3><p className="mt-1 text-[10px] text-muted-foreground">Ay bazında fatura adedi ve tutarı · {year}</p></div>
          <button type="button" disabled={loading} onClick={() => csvDownload(rows, ['month', 'monthLabel', 'invoices', 'invoiced'], `fatura-hacmi-${year}.csv`, {
            month: 'Dönem', monthLabel: 'Ay', invoices: 'Fatura adedi', invoiced: 'Fatura tutarı (TRY)',
          })} className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#dedbd1] px-2 text-[9px] font-semibold text-[#53696d] hover:bg-[#f4f2eb] disabled:opacity-50" aria-label="Fatura hacmini CSV olarak indir"><Download size={12} /> CSV</button>
        </div>
        {!hasInvoiceSeries ? <div className="grid h-[220px] place-items-center px-6 text-center text-[10px] text-muted-foreground">Fatura aylık verisi alınamadı.</div> : <div className="h-[220px] px-2 py-3">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={colors.grid} strokeDasharray="3 4" vertical={false} />
              <XAxis dataKey="monthLabel" tick={{ fontSize: 10, fill: colors.muted }} axisLine={false} tickLine={false} />
              <YAxis yAxisId="amount" width={54} tickFormatter={(value) => compactFormatter.format(value)} tick={{ fontSize: 9, fill: colors.muted }} axisLine={false} tickLine={false} />
              <YAxis yAxisId="count" orientation="right" width={30} tick={{ fontSize: 9, fill: colors.muted }} axisLine={false} tickLine={false} />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: '10px', paddingTop: '6px' }} />
              <Line yAxisId="amount" dataKey="invoiced" name="Fatura tutarı" type="monotone" stroke="#557d73" strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line yAxisId="count" dataKey="invoices" name="Fatura adedi" type="monotone" stroke="#bd8844" strokeWidth={1.8} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>}
      </section>
    </div>}
  </section>;
}
