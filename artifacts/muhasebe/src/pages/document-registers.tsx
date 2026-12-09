import { useMemo, useState } from 'react';
import {
  getGetGoodsReceiptsQueryKey,
  getGetAccountingSalesDeliveryNotesQueryKey,
  useGetGoodsReceipts,
  useGetAccountingSalesDeliveryNotes,
} from '@workspace/api-client-react';
import type { GoodsReceipt, Shipment } from '@workspace/api-client-react';
import { ArrowUpRight, CircleAlert, FileText, Search, ShieldCheck, Truck } from 'lucide-react';
import { displayedDatabaseEnvironment } from '../../../uretim-yonetimi/src/lib/database-environment';

const environmentKey = () => displayedDatabaseEnvironment();
const formatDate = (value: string) => {
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
const normalize = (value: string) => value.toLocaleLowerCase('tr-TR').trim();

const billingStatusLabel: Record<string, string> = {
  unbilled: 'Faturalanmadı',
  draft: 'Fatura taslağı',
  partially_invoiced: 'Kısmen faturalandı',
  invoiced: 'Faturalandı',
};

function RegisterHeader({
  title,
  detail,
  sourceHref,
  sourceLabel,
}: {
  title: string;
  detail: string;
  sourceHref: string;
  sourceLabel: string;
}) {
  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.17em] text-[#997344]">Ticari belgeler · FVYS kaynağı</p>
          <h2 className="mt-1 font-display text-[26px] font-extrabold tracking-[-.03em]">{title}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{detail}</p>
        </div>
        <a
          href={sourceHref}
          target="_top"
          rel="noreferrer"
          className="inline-flex min-h-9 items-center gap-2 rounded-md bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition hover:bg-[#30475b]"
        >
          <ArrowUpRight size={14} />
          {sourceLabel}
        </a>
      </header>
    </>
  );
}

function SourceNotice({ children, caution = false }: { children: React.ReactNode; caution?: boolean }) {
  return (
    <div className={`flex items-start gap-3 rounded-xl border p-3.5 text-[11px] leading-5 ${caution ? 'border-[#e3cbb9] bg-[#fbf1e9] text-[#75563e]' : 'border-[#d7dfd2] bg-[#f0f4ec] text-[#506451]'}`}>
      {caution ? <CircleAlert size={16} className="mt-0.5 shrink-0" /> : <ShieldCheck size={16} className="mt-0.5 shrink-0" />}
      <span>{children}</span>
    </div>
  );
}

function SearchBox({ value, onChange, label, placeholder }: { value: string; onChange: (value: string) => void; label: string; placeholder: string }) {
  return (
    <label className="flex h-9 min-w-[220px] flex-1 items-center gap-2 rounded-md border border-border bg-background px-3">
      <Search size={14} className="shrink-0 text-muted-foreground" />
      <input
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="w-full bg-transparent text-xs outline-none"
      />
    </label>
  );
}

function PurchaseOrderLink({ id, orderNumber }: { id: string; orderNumber: string }) {
  return (
    <a
      href={`/receiving?purchaseOrderId=${encodeURIComponent(id)}`}
      target="_top"
      rel="noreferrer"
      title="Satın alma siparişini Mal Kabul ekranında aç"
      className="inline-flex items-center gap-1 font-mono-ui font-semibold text-[#55746d] hover:underline"
      data-testid={`link-purchase-order-${id}`}
    >
      {orderNumber}
      <ArrowUpRight size={11} />
    </a>
  );
}

function QueryState({
  loading,
  error,
  retry,
  emptyTitle,
  emptyDetail,
}: {
  loading: boolean;
  error: boolean;
  retry: () => void;
  emptyTitle: string;
  emptyDetail: string;
}) {
  if (loading) {
    return <div role="status" aria-label="Belgeler yükleniyor" className="space-y-2 p-5">{[0, 1, 2, 3].map((row) => <div key={row} className="h-14 animate-pulse rounded-md bg-muted" />)}</div>;
  }
  if (error) {
    return (
      <div className="m-5 rounded-lg border border-[#e8c7b6] bg-[#fbf1eb] p-5">
        <CircleAlert size={19} className="text-[#a44c30]" />
        <p className="mt-2 text-sm font-bold">Kaynak kayıtlar alınamadı</p>
        <p className="mt-1 text-xs text-muted-foreground">Bağlantıyı ve bu ortam için erişim yetkinizi kontrol edin.</p>
        <button className="mt-3 rounded-md bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground" onClick={retry}>Yeniden dene</button>
      </div>
    );
  }
  return (
    <div className="grid min-h-48 place-items-center p-6 text-center">
      <div>
        <FileText size={22} className="mx-auto text-[#9b8b6e]" />
        <h4 className="mt-3 text-sm font-bold">{emptyTitle}</h4>
        <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{emptyDetail}</p>
      </div>
    </div>
  );
}

function SearchBar({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">{children}</div>;
}

function RegisterCount({ children }: { children: React.ReactNode }) {
  return <div className="border-t border-border px-5 py-3 text-[10px] text-muted-foreground">{children}</div>;
}

function SearchableTable({
  title,
  detail,
  count,
  search,
  onSearch,
  searchLabel,
  placeholder,
  children,
}: {
  title: string;
  detail: string;
  count: number;
  search: string;
  onSearch: (value: string) => void;
  searchLabel: string;
  placeholder: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <h3 className="font-display text-sm font-bold">{title}</h3>
          <p className="mt-1 text-[10px] text-muted-foreground">{detail}</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e8eee5] px-2.5 py-1 text-[9px] font-bold text-[#56705a]"><ShieldCheck size={12} />Kanonik FVYS verisi</span>
      </div>
      <SearchBar>
        <SearchBox value={search} onChange={onSearch} label={searchLabel} placeholder={placeholder} />
      </SearchBar>
      {children}
      <RegisterCount>{count} kayıt · Seçili arama kapsamı</RegisterCount>
    </section>
  );
}

function shipmentMatches(shipment: Shipment, search: string) {
  const haystack = [
    shipment.shipmentNumber,
    shipment.customerName,
    shipment.notes ?? '',
    ...shipment.items.flatMap((item) => [item.stockCode, item.stockName]),
  ].join(' ');
  return normalize(haystack).includes(normalize(search));
}

function receiptMatches(receipt: GoodsReceipt, search: string) {
  const haystack = [
    receipt.receiptNumber,
    receipt.orderNumber,
    receipt.supplierName,
    receipt.deliveryNoteNumber ?? '',
    receipt.supplierInvoiceNumber ?? '',
    receipt.receivingWarehouseName,
    ...receipt.items.flatMap((item) => [item.stockCode ?? '', item.stockName]),
  ].join(' ');
  return normalize(haystack).includes(normalize(search));
}

function useAccountingSalesDeliveryNotes() {
  const environment = environmentKey();
  return useGetAccountingSalesDeliveryNotes({
    query: {
      queryKey: [...getGetAccountingSalesDeliveryNotesQueryKey(), environment],
      staleTime: 30_000,
      refetchOnWindowFocus: true,
    },
  });
}

function useGoodsReceipts() {
  const environment = environmentKey();
  return useGetGoodsReceipts(undefined, {
    query: {
      queryKey: [...getGetGoodsReceiptsQueryKey(), environment],
      staleTime: 30_000,
      refetchOnWindowFocus: true,
    },
  });
}

export function SalesDeliveryNotesPage() {
  const [search, setSearch] = useState('');
  const query = useAccountingSalesDeliveryNotes();
  const rows = useMemo(
    () => (query.data ?? []).filter((shipment) => shipmentMatches(shipment, search)).sort((left, right) => right.shipmentDate.localeCompare(left.shipmentDate)),
    [query.data, search],
  );
  return (
    <div className="rise-in space-y-5">
      <RegisterHeader title="Satış irsaliyeleri" detail="Sevkiyat sürecinde oluşturulan satış çıkış kayıtlarını ve bağlı siparişleri inceleyin." sourceHref="/shipments" sourceLabel="FVYS sevkiyatlarını aç" />
      <SourceNotice><strong>Kaynak kayıt korunur.</strong> Bu liste FVYS sevkiyat kayıtlarını gösterir; e-İrsaliye’nin GİB’e gönderildiği anlamına gelmez. Belge oluşturma ve sevkiyat işlemleri FVYS Sevkiyat ekranında yapılır.</SourceNotice>
      <SearchableTable title="Satış sevkiyat / irsaliye kayıtları" detail="Kayıt numarası, müşteri, tarih ve ürün bilgileri" count={rows.length} search={search} onSearch={setSearch} searchLabel="Satış irsaliyelerinde ara" placeholder="İrsaliye no, müşteri veya ürün ara">
        {query.isLoading || query.isError || !rows.length
          ? <QueryState loading={query.isLoading} error={query.isError} retry={() => void query.refetch()} emptyTitle={search ? 'Eşleşen kayıt bulunamadı' : 'Satış irsaliyesi kaydı bulunmuyor'} emptyDetail={search ? 'Arama metnini değiştirip yeniden deneyin.' : 'Bu ortamda FVYS sevkiyat kaydı yok.'} />
          : <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left"><thead><tr className="bg-[#f5f1e9] text-[9px] uppercase tracking-wider text-muted-foreground"><th className="px-5 py-3 font-semibold">Sevkiyat / kayıt no</th><th className="px-3 py-3 font-semibold">Müşteri</th><th className="px-3 py-3 font-semibold">Tarih</th><th className="px-3 py-3 font-semibold">Sipariş</th><th className="px-3 py-3 font-semibold">Kalemler</th><th className="px-3 py-3 font-semibold">Faturalama</th></tr></thead><tbody className="divide-y divide-border">{rows.map((shipment) => <tr key={shipment.id} className="text-xs transition-colors hover:bg-[#f8f7f2]" data-testid={`row-sales-delivery-note-${shipment.id}`}><td className="px-5 py-3"><p className="font-mono-ui font-semibold">{shipment.shipmentNumber}</p><p className="mt-1 text-[10px] text-muted-foreground">FVYS sevkiyat kaydı</p></td><td className="px-3 py-3 font-semibold">{shipment.customerName}</td><td className="px-3 py-3 whitespace-nowrap">{formatDate(shipment.shipmentDate)}</td><td className="px-3 py-3">{shipment.orderId ? <a className="font-semibold text-[#55746d] hover:underline" href={`/orders/${encodeURIComponent(shipment.orderId)}`} target="_top" rel="noreferrer">Siparişi aç <ArrowUpRight size={11} className="inline" /></a> : <span className="text-muted-foreground">Bağlı sipariş yok</span>}</td><td className="px-3 py-3"><p>{shipment.items.length} kalem</p><p className="mt-1 max-w-[220px] truncate text-[10px] text-muted-foreground">{shipment.items.slice(0, 3).map((item) => item.stockName).join(', ')}{shipment.items.length > 3 ? ', …' : ''}</p></td><td className="px-3 py-3"><span className="rounded-full bg-[#eef1f3] px-2 py-1 text-[9px] font-semibold">{billingStatusLabel[shipment.billingStatus ?? 'unbilled'] ?? 'Bilinmiyor'}</span></td></tr>)}</tbody></table></div>}
      </SearchableTable>
    </div>
  );
}

export function PurchaseDeliveryNotesPage() {
  const [search, setSearch] = useState('');
  const query = useGoodsReceipts();
  const rows = useMemo(
    () => (query.data ?? []).filter((receipt) => Boolean(receipt.deliveryNoteNumber?.trim()) && receiptMatches(receipt, search)).sort((left, right) => right.receivedDate.localeCompare(left.receivedDate)),
    [query.data, search],
  );
  return (
    <div className="rise-in space-y-5">
      <RegisterHeader title="Alış irsaliyeleri" detail="Tedarikçiden gelen irsaliye numaralarını ilgili Mal Kabul ve satın alma siparişleriyle birlikte görüntüleyin." sourceHref="/receiving" sourceLabel="Mal Kabul kayıtlarını aç" />
      <SourceNotice><strong>Kaynak kayıt korunur.</strong> Bu görünüm tedarikçi irsaliye numarası Mal Kabul sırasında girilmiş kayıtları listeler. Yeni kayıt ve düzeltmeler FVYS Mal Kabul ekranından yapılır.</SourceNotice>
      <SearchableTable title="Tedarikçi irsaliye listesi" detail="Tedarikçi irsaliye numarası, mal kabul, sipariş ve depo" count={rows.length} search={search} onSearch={setSearch} searchLabel="Alış irsaliyelerinde ara" placeholder="İrsaliye no, tedarikçi veya ürün ara">
        {query.isLoading || query.isError || !rows.length
          ? <QueryState loading={query.isLoading} error={query.isError} retry={() => void query.refetch()} emptyTitle={search ? 'Eşleşen kayıt bulunamadı' : 'Alış irsaliyesi kaydı bulunmuyor'} emptyDetail={search ? 'Arama metnini değiştirip yeniden deneyin.' : 'Mal Kabul sırasında tedarikçi irsaliye numarası girilen kayıtlar burada görünür.'} />
          : <div className="overflow-x-auto"><table className="w-full min-w-[1020px] text-left"><thead><tr className="bg-[#f5f1e9] text-[9px] uppercase tracking-wider text-muted-foreground"><th className="px-5 py-3 font-semibold">Tedarikçi irsaliye no</th><th className="px-3 py-3 font-semibold">Tedarikçi</th><th className="px-3 py-3 font-semibold">Mal kabul</th><th className="px-3 py-3 font-semibold">Satın alma siparişi</th><th className="px-3 py-3 font-semibold">Kabul tarihi</th><th className="px-3 py-3 font-semibold">Depo / durum</th></tr></thead><tbody className="divide-y divide-border">{rows.map((receipt) => <tr key={receipt.id} className="text-xs transition-colors hover:bg-[#f8f7f2]" data-testid={`row-purchase-delivery-note-${receipt.id}`}><td className="px-5 py-3 font-mono-ui font-semibold">{receipt.deliveryNoteNumber}</td><td className="px-3 py-3 font-semibold">{receipt.supplierName}</td><td className="px-3 py-3 font-mono-ui">{receipt.receiptNumber}</td><td className="px-3 py-3"><PurchaseOrderLink id={receipt.purchaseOrderId} orderNumber={receipt.orderNumber} /></td><td className="px-3 py-3 whitespace-nowrap">{formatDate(receipt.receivedDate)}</td><td className="px-3 py-3"><p>{receipt.receivingWarehouseName}</p><span className={`mt-1 inline-block rounded-full px-2 py-1 text-[9px] font-bold ${receipt.status === 'posted' ? 'bg-[#e8eee5] text-[#56705a]' : 'bg-[#f5e4dd] text-[#9a4a34]'}`}>{receipt.status === 'posted' ? 'Kaydedildi' : 'İptal'}</span></td></tr>)}</tbody></table></div>}
      </SearchableTable>
    </div>
  );
}

export function PurchaseInvoiceReferencesPage() {
  const [search, setSearch] = useState('');
  const query = useGoodsReceipts();
  const rows = useMemo(
    () => (query.data ?? []).filter((receipt) => Boolean(receipt.supplierInvoiceNumber?.trim()) && receiptMatches(receipt, search)).sort((left, right) => right.receivedDate.localeCompare(left.receivedDate)),
    [query.data, search],
  );
  return (
    <div className="rise-in space-y-5">
      <RegisterHeader title="Alış faturaları" detail="Mal Kabul kayıtlarına girilmiş tedarikçi fatura numaralarını kaynak kabul ve sipariş bilgileriyle görüntüleyin." sourceHref="/receiving" sourceLabel="Mal Kabul kayıtlarını aç" />
      <SourceNotice caution><strong>Bu ekran fatura referans listesidir.</strong> Sistem şu anda Mal Kabul kaydında tedarikçi fatura numarasını saklıyor; ayrı alış faturası, vergi toplamı, vade, ödeme veya borç kaydı bulunmuyor. Bu nedenle burada fatura tutarı gösterilmez ve bu liste muhasebe borcu oluşturmaz.</SourceNotice>
      <SearchableTable title="Mal Kabul’e bağlı fatura referansları" detail="Her satır, fatura numarasının girildiği Mal Kabul kaydını gösterir." count={rows.length} search={search} onSearch={setSearch} searchLabel="Alış faturalarında ara" placeholder="Fatura no, tedarikçi veya sipariş ara">
        {query.isLoading || query.isError || !rows.length
          ? <QueryState loading={query.isLoading} error={query.isError} retry={() => void query.refetch()} emptyTitle={search ? 'Eşleşen kayıt bulunamadı' : 'Alış faturası referansı bulunmuyor'} emptyDetail={search ? 'Arama metnini değiştirip yeniden deneyin.' : 'Mal Kabul sırasında tedarikçi fatura numarası girilen kayıtlar burada listelenir.'} />
          : <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left"><thead><tr className="bg-[#f5f1e9] text-[9px] uppercase tracking-wider text-muted-foreground"><th className="px-5 py-3 font-semibold">Tedarikçi fatura no</th><th className="px-3 py-3 font-semibold">Tedarikçi</th><th className="px-3 py-3 font-semibold">Mal kabul</th><th className="px-3 py-3 font-semibold">Satın alma siparişi</th><th className="px-3 py-3 font-semibold">Kabul tarihi</th><th className="px-3 py-3 font-semibold">Durum</th></tr></thead><tbody className="divide-y divide-border">{rows.map((receipt) => <tr key={receipt.id} className="text-xs transition-colors hover:bg-[#f8f7f2]" data-testid={`row-purchase-invoice-reference-${receipt.id}`}><td className="px-5 py-3 font-mono-ui font-semibold">{receipt.supplierInvoiceNumber}</td><td className="px-3 py-3 font-semibold">{receipt.supplierName}</td><td className="px-3 py-3 font-mono-ui">{receipt.receiptNumber}</td><td className="px-3 py-3"><PurchaseOrderLink id={receipt.purchaseOrderId} orderNumber={receipt.orderNumber} /></td><td className="px-3 py-3 whitespace-nowrap">{formatDate(receipt.receivedDate)}</td><td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-[9px] font-bold ${receipt.status === 'posted' ? 'bg-[#e8eee5] text-[#56705a]' : 'bg-[#f5e4dd] text-[#9a4a34]'}`}>{receipt.status === 'posted' ? 'Mal kabul kaydedildi' : 'Mal kabul iptal'}</span></td></tr>)}</tbody></table></div>}
      </SearchableTable>
    </div>
  );
}
