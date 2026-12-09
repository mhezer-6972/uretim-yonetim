import { useEffect, useMemo, useState } from 'react';
import { Barcode, Printer, Search } from 'lucide-react';
import { useGetStockCards, type StockCard } from '@workspace/api-client-react';
import { code128Svg } from '@/lib/barcode';

type CatalogTab = 'prices' | 'barcodes';

const currency = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });

function displayDate(value: string | null) {
  if (!value) return '—';
  const [year, month, day] = value.slice(0, 10).split('-');
  return year && month && day ? `${day}.${month}.${year}` : '—';
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character] ?? character);
}

function barcodeSvgFor(card: StockCard) {
  if (!card.barcode?.trim()) return null;
  try {
    return code128Svg(card.barcode);
  } catch {
    return null;
  }
}

function CatalogToolbar({ search, onSearch, count, label }: {
  search: string;
  onSearch: (value: string) => void;
  count: number | undefined;
  label: string;
}) {
  return <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
    <div className="relative w-full sm:max-w-[390px]">
      <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
      <input value={search} onChange={event => onSearch(event.target.value)} placeholder="Stok kodu, adı veya barkod ara"
        aria-label="Stok kartlarında ara" data-testid="input-search-stock-catalog" className="stock-search pl-9" />
    </div>
    <span className="text-[11px] text-muted-foreground" data-testid="text-stock-catalog-count">
      {count === undefined ? 'Stok kartları yükleniyor' : `${count} ${label}`}
    </span>
  </div>;
}

function LoadingRows() {
  return <div className="space-y-2 px-5 py-4" aria-label="Stok kartları yükleniyor">
    {[1, 2, 3, 4].map(row => <div key={row} className="skeleton h-12 rounded-md" />)}
  </div>;
}

function QueryError({ retry }: { retry: () => void }) {
  return <div className="p-5 text-xs text-red-700" role="alert">
    Stok kartları alınamadı. <button type="button" onClick={retry} className="font-bold underline">Tekrar dene</button>
  </div>;
}

function PriceList({ search, debouncedSearch, setSearch }: { search: string; debouncedSearch: string; setSearch: (value: string) => void }) {
  const cards = useGetStockCards(debouncedSearch ? { search: debouncedSearch } : undefined);
  return <>
    <CatalogToolbar search={search} onSearch={setSearch} count={cards.data?.length} label="stok kartı" />
    {cards.isLoading ? <LoadingRows />
      : cards.isError ? <QueryError retry={() => void cards.refetch()} />
      : !cards.data?.length ? <div className="p-8 text-center text-xs text-muted-foreground">
        {search ? 'Aramayla eşleşen stok kartı yok.' : 'Fiyatı görüntülenecek stok kartı bulunmuyor.'}
      </div>
      : <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left text-xs" data-testid="table-stock-price-list">
          <thead className="bg-[#f1f5f8] text-[10px] font-bold uppercase tracking-[.1em] text-[#667b8c]">
            <tr><th className="px-5 py-3">Stok kodu</th><th className="px-4 py-3">Stok adı</th><th className="px-4 py-3">Birim</th><th className="px-4 py-3 text-right">Alış fiyatı</th><th className="px-4 py-3">Alış tarihi</th><th className="px-4 py-3 text-right">Satış fiyatı</th><th className="px-5 py-3">Satış tarihi</th></tr>
          </thead>
          <tbody>{cards.data.map(card => <tr key={card.id} data-testid={`row-stock-price-${card.id}`} className="border-t border-[#ecf1f4] hover:bg-[#f7fafc]">
            <td className="whitespace-nowrap px-5 py-3 font-mono text-[11px] font-semibold text-[#276f94]">{card.code}</td>
            <td className="max-w-[260px] px-4 py-3 font-semibold text-[#20384e]"><span className="block truncate">{card.name}</span></td>
            <td className="px-4 py-3 text-muted-foreground">{card.mainUnit}</td>
            <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{currency.format(card.purchasePrice)}</td>
            <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{displayDate(card.purchasePriceDate)}</td>
            <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{currency.format(card.salesPrice)}</td>
            <td className="whitespace-nowrap px-5 py-3 text-muted-foreground">{displayDate(card.salesPriceDate)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </>;
}

function printLabels(cards: StockCard[]) {
  const printWindow = window.open('', '_blank', 'width=900,height=700');
  if (!printWindow) return false;
  const labels = cards.map(card => `
    <article class="label">
      <p class="code">${escapeHtml(card.code)}</p>
      <h1>${escapeHtml(card.name)}</h1>
      <div class="barcode">${barcodeSvgFor(card) ?? ''}</div>
      <p class="value">${escapeHtml(card.barcode ?? '')}</p>
    </article>
  `).join('');
  printWindow.document.open();
  printWindow.document.write(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Stok barkod etiketleri</title><style>
    @page{size:60mm 35mm;margin:2mm}
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;font-family:Arial,sans-serif;color:#10243b}
    .label{width:56mm;height:31mm;padding:2mm;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;text-align:center;break-after:page;page-break-after:always}
    .label:last-child{break-after:auto;page-break-after:auto}
    .code{width:100%;margin:0;font:7pt monospace;color:#52677b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    h1{width:100%;margin:1mm 0;font-size:9pt;line-height:1.15;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .barcode{width:100%;height:15mm}.barcode svg{display:block;width:100%;height:100%}
    .value{margin:1mm 0 0;font:8pt monospace;letter-spacing:.04em}
    @media screen{body{background:#e6ebef;padding:16px}.label{margin:0 auto 16px;background:#fff;box-shadow:0 3px 12px #10243b24}}
  </style></head><body>${labels}</body></html>`);
  printWindow.document.close();
  printWindow.focus();
  printWindow.requestAnimationFrame(() => printWindow.requestAnimationFrame(() => printWindow.print()));
  return true;
}

function BarcodeLabels({ search, debouncedSearch, setSearch }: { search: string; debouncedSearch: string; setSearch: (value: string) => void }) {
  const cards = useGetStockCards(debouncedSearch ? { search: debouncedSearch } : undefined);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [printError, setPrintError] = useState('');
  useEffect(() => {
    setSelectedIds(new Set());
    setPrintError('');
  }, [debouncedSearch]);
  const entries = useMemo(() => (cards.data ?? []).map(card => ({ card, svg: barcodeSvgFor(card) }))
    .filter(entry => Boolean(entry.card.barcode?.trim())), [cards.data]);
  const printableEntries = entries.filter(entry => entry.svg !== null);
  const selected = printableEntries.filter(entry => selectedIds.has(entry.card.id));
  const allSelected = printableEntries.length > 0 && selected.length === printableEntries.length;

  const toggleAll = () => setSelectedIds(allSelected
    ? new Set()
    : new Set(printableEntries.map(entry => entry.card.id)));
  const toggleCard = (id: string) => setSelectedIds(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const printSelected = () => {
    setPrintError('');
    if (!printLabels(selected.map(entry => entry.card))) {
      setPrintError('Yazdırma penceresi açılamadı. Tarayıcınızın açılır pencere iznini kontrol edin.');
    }
  };

  return <>
    <CatalogToolbar search={search} onSearch={setSearch} count={cards.data?.length} label="stok kartı" />
    {cards.isLoading ? <LoadingRows />
      : cards.isError ? <QueryError retry={() => void cards.refetch()} />
      : <>
        <div className="flex flex-wrap items-center gap-3 border-b border-border bg-[#fbfdfe] px-4 py-3 sm:px-5">
          <label className="inline-flex min-h-9 items-center gap-2 text-xs font-semibold text-[#344b60]">
            <input type="checkbox" checked={allSelected} onChange={toggleAll} disabled={!printableEntries.length}
              aria-label="Yazdırılabilir barkodların tümünü seç" data-testid="checkbox-select-all-stock-barcodes" />
            Tümünü seç
          </label>
          <span className="text-[10px] text-muted-foreground">{selected.length} etiket seçildi · yalnızca kayıtlı barkodlar</span>
          <button type="button" onClick={printSelected} disabled={!selected.length}
            className="stock-primary ml-auto inline-flex min-h-9 items-center gap-2 rounded-md px-3 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="button-print-stock-barcodes"><Printer className="size-3.5" /> Seçilenleri yazdır</button>
        </div>
        {printError && <p className="px-5 pt-3 text-xs text-red-700" role="alert" data-testid="text-stock-barcode-print-error">{printError}</p>}
        {!entries.length ? <div className="p-8 text-center">
          <Barcode className="mx-auto size-7 text-[#8fb0c2]" />
          <p className="mt-2 text-xs font-semibold text-[#20384e]">{search ? 'Eşleşen kayıtlı barkod yok' : 'Kayıtlı barkodu olan stok kartı yok'}</p>
          <p className="mt-1 text-[10px] text-muted-foreground">Bu ekranda yeni barkod oluşturulmaz veya kaydedilmez.</p>
        </div> : <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs" data-testid="table-stock-barcode-labels">
            <thead className="bg-[#f1f5f8] text-[10px] font-bold uppercase tracking-[.1em] text-[#667b8c]">
              <tr><th className="w-10 px-4 py-3"><span className="sr-only">Seç</span></th><th className="px-4 py-3">Stok kodu</th><th className="px-4 py-3">Stok adı</th><th className="px-4 py-3">Kayıtlı barkod</th><th className="px-4 py-3">Önizleme</th></tr>
            </thead>
            <tbody>{entries.map(({ card, svg }) => <tr key={card.id} data-testid={`row-stock-barcode-${card.id}`} className="border-t border-[#ecf1f4] hover:bg-[#f7fafc]">
              <td className="px-4 py-3"><input type="checkbox" checked={selectedIds.has(card.id)} onChange={() => toggleCard(card.id)} disabled={!svg}
                aria-label={`${card.code} ${card.name} barkod etiketini seç`} data-testid={`checkbox-stock-barcode-${card.id}`} /></td>
              <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] font-semibold text-[#276f94]">{card.code}</td>
              <td className="max-w-[220px] px-4 py-3 font-semibold text-[#20384e]"><span className="block truncate">{card.name}</span></td>
              <td className="px-4 py-3 font-mono text-[11px]">{card.barcode}</td>
              <td className="px-4 py-2">{svg
                ? <div className="w-36 [&_svg]:block [&_svg]:h-8 [&_svg]:w-full" aria-label={`Barkod önizlemesi ${card.barcode}`} dangerouslySetInnerHTML={{ __html: svg }} />
                : <span className="text-[10px] text-amber-800" title="Code 128 yalnızca yazdırılabilir ASCII karakterlerini destekler">Desteklenmeyen karakterler</span>}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      </>}
  </>;
}

export default function StockCatalogView({ tab }: { tab: CatalogTab }) {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  return tab === 'prices'
    ? <PriceList search={search} debouncedSearch={debounced} setSearch={setSearch} />
    : <BarcodeLabels search={search} debouncedSearch={debounced} setSearch={setSearch} />;
}