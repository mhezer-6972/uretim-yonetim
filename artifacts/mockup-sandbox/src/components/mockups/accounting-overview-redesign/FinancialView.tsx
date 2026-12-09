import './_group.css';
import './FinancialView.css';
import { useMemo, useState, type ReactNode } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronRight,
  CircleAlert,
  FileText,
  Layers3,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';

type Voucher = {
  id: string;
  voucherNumber: string;
  voucherType: string;
  status: string;
  voucherDate: string;
  description: string;
  currencyCode: string;
  sourceType: string | null;
  sourceId: string | null;
  debitTotal: number;
  creditTotal: number;
  lineCount: number;
};

type PostingEvent = {
  id: string;
  sourceType: string;
  sourceId: string;
  eventType: string;
  status: string;
  voucherId: string | null;
  createdAt: string;
};

type Workspace = {
  generatedAt: string;
  summary: {
    activeAccountCount: number;
    accountCount: number;
    draftVoucherCount: number;
    postedVoucherCount: number;
    needsMappingCount: number;
    pendingElectronicDocumentCount: number;
  };
  sourceCounts: {
    customersAndSuppliers: number;
    stockCards: number;
    purchaseOrders: number;
    goodsReceipts: number;
    workOrders: number;
    shipments: number;
    invoices: number;
    branches: number;
    warehouses: number;
    employees: number;
    exchangeRates: number;
    stockCounts: number;
  };
  vouchers: Voucher[];
  postingEvents: PostingEvent[];
};

const previewWorkspace: Workspace = {
  generatedAt: '2026-10-20T12:10:00.000Z',
  summary: {
    activeAccountCount: 18,
    accountCount: 21,
    draftVoucherCount: 2,
    postedVoucherCount: 14,
    needsMappingCount: 1,
    pendingElectronicDocumentCount: 1,
  },
  sourceCounts: {
    customersAndSuppliers: 9,
    stockCards: 126,
    purchaseOrders: 7,
    goodsReceipts: 4,
    workOrders: 12,
    shipments: 8,
    invoices: 16,
    branches: 2,
    warehouses: 4,
    employees: 18,
    exchangeRates: 12,
    stockCounts: 3,
  },
  vouchers: [
    { id: 'v-101', voucherNumber: 'MF-2026-0015', voucherType: 'Mahsup', status: 'posted', voucherDate: '2026-10-20', description: 'Volta Elektronik satış faturası', currencyCode: 'TRY', sourceType: 'Fatura', sourceId: 'FTR-2026-0042', debitTotal: 18450, creditTotal: 18450, lineCount: 3 },
    { id: 'v-100', voucherNumber: 'MF-2026-0014', voucherType: 'Mahsup', status: 'posted', voucherDate: '2026-10-19', description: 'Hammadde satın alma faturası', currencyCode: 'TRY', sourceType: 'Fatura', sourceId: 'FTR-2026-0041', debitTotal: 12760, creditTotal: 12760, lineCount: 3 },
    { id: 'v-099', voucherNumber: 'MF-2026-0013', voucherType: 'Mahsup', status: 'draft', voucherDate: '2026-10-19', description: 'Depo sayım farkı', currencyCode: 'TRY', sourceType: 'Stok sayımı', sourceId: 'SYM-2026-0003', debitTotal: 850, creditTotal: 850, lineCount: 2 },
    { id: 'v-098', voucherNumber: 'MF-2026-0012', voucherType: 'Mahsup', status: 'posted', voucherDate: '2026-10-18', description: 'Paketleme malzemesi sevkiyatı', currencyCode: 'TRY', sourceType: 'Sevkiyat', sourceId: 'SVK-2026-0019', debitTotal: 7350, creditTotal: 7350, lineCount: 2 },
    { id: 'v-097', voucherNumber: 'MF-2026-0011', voucherType: 'Mahsup', status: 'draft', voucherDate: '2026-10-17', description: 'Manuel düzeltme kaydı', currencyCode: 'TRY', sourceType: null, sourceId: null, debitTotal: 2400, creditTotal: 2400, lineCount: 2 },
  ],
  postingEvents: [
    { id: 'e-101', sourceType: 'Fatura', sourceId: 'FTR-2026-0042', eventType: 'Satış faturası kesildi', status: 'posted', voucherId: 'v-101', createdAt: '2026-10-20T12:08:00.000Z' },
    { id: 'e-100', sourceType: 'Fatura', sourceId: 'FTR-2026-0041', eventType: 'Alış faturası kaydedildi', status: 'posted', voucherId: 'v-100', createdAt: '2026-10-19T15:22:00.000Z' },
    { id: 'e-099', sourceType: 'Stok sayımı', sourceId: 'SYM-2026-0003', eventType: 'Sayım farkı oluştu', status: 'draft', voucherId: 'v-099', createdAt: '2026-10-19T11:42:00.000Z' },
  ],
};

const invoiceOrderMap: Record<string, string> = {
  'FTR-2026-0042': 'ord-2026-0187',
};

function sourceDestination(sourceType: string | null, sourceId: string | null) {
  if (!sourceType || !sourceId) return null;
  const id = encodeURIComponent(sourceId);
  if (sourceType === 'Fatura') {
    const orderId = invoiceOrderMap[sourceId];
    return orderId
      ? { label: 'Satış siparişi', path: `/orders/${encodeURIComponent(orderId)}` }
      : { label: 'Fatura', path: `/invoices?invoiceId=${id}` };
  }

  const destinations: Record<string, { label: string; path: string }> = {
    'Stok sayımı': { label: 'Stok sayımı', path: `/stock-counts?stockCountId=${id}` },
    Sevkiyat: { label: 'Sevkiyat', path: `/shipments?shipmentId=${id}` },
    'Satın alma siparişi': { label: 'Satın alma siparişi', path: `/purchase-orders?purchaseOrderId=${id}` },
    'Mal kabul': { label: 'Mal kabul', path: `/goods-receipts?receiptId=${id}` },
    'İş emri': { label: 'İş emri', path: `/work-orders?workOrderId=${id}` },
  };

  return destinations[sourceType] ?? {
    label: sourceType,
    path: `/accounting/sources?sourceType=${encodeURIComponent(sourceType)}&sourceId=${id}`,
  };
}

const statusLabels: Record<string, string> = {
  draft: 'Taslak',
  posted: 'Kaydedildi',
  reversed: 'Ters kayıt',
  active: 'Aktif',
  inactive: 'Pasif',
  needs_mapping: 'Eşleştirme gerekli',
  error: 'Hata',
  ready: 'Hazır',
  queued: 'Kuyrukta',
  sent: 'İletildi',
  accepted: 'Kabul',
  rejected: 'Reddedildi',
  provider_unavailable: 'Sağlayıcı yok',
};

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
}

function formatMoney(value: number, currencyCode: string) {
  return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: currencyCode, maximumFractionDigits: 0 }).format(value);
}

function Status({ value }: { value: string }) {
  const tone = ['posted', 'active', 'accepted', 'ready'].includes(value)
    ? 'status-good'
    : ['error', 'rejected', 'provider_unavailable'].includes(value)
      ? 'status-alert'
      : value === 'needs_mapping'
        ? 'status-warn'
        : 'status-neutral';
  return <span className={`fvys-status ${tone}`} data-testid={`status-${value}`}>{statusLabels[value] ?? value}</span>;
}

function SectionTitle({ title, detail, trailing }: { title: string; detail: string; trailing?: ReactNode }) {
  return (
    <div className="fvys-section-head">
      <div>
        <h2>{title}</h2>
        <p>{detail}</p>
      </div>
      {trailing}
    </div>
  );
}

export function FinancialView() {
  const [destination, setDestination] = useState<{ label: string; path: string } | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const workspace = previewWorkspace;

  const sourceCounts = [
    ['Cari kartlar', workspace.sourceCounts.customersAndSuppliers],
    ['Stok kartları', workspace.sourceCounts.stockCards],
    ['Satın alma siparişi', workspace.sourceCounts.purchaseOrders],
    ['Mal kabul', workspace.sourceCounts.goodsReceipts],
    ['İş emirleri', workspace.sourceCounts.workOrders],
    ['Sevkiyat', workspace.sourceCounts.shipments],
    ['Faturalar', workspace.sourceCounts.invoices],
    ['Şubeler', workspace.sourceCounts.branches],
    ['Depolar', workspace.sourceCounts.warehouses],
    ['Çalışanlar', workspace.sourceCounts.employees],
    ['Kur bilgisi', workspace.sourceCounts.exchangeRates],
    ['Sayım kayıtları', workspace.sourceCounts.stockCounts],
  ];

  const visibleVouchers = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('tr-TR');
    return workspace.vouchers.filter((voucher) => {
      const matchesStatus = statusFilter === 'all' || voucher.status === statusFilter;
      const haystack = [voucher.voucherNumber, voucher.description, voucher.sourceType ?? '', voucher.sourceId ?? ''].join(' ').toLocaleLowerCase('tr-TR');
      return matchesStatus && (!normalized || haystack.includes(normalized));
    });
  }, [query, statusFilter, workspace.vouchers]);

  const openDestination = (label: string, path: string) => setDestination({ label, path });

  return (
    <main className="fvys-shell min-h-[100dvh] px-4 py-5 text-foreground sm:px-6 sm:py-7 xl:px-9">
      <div className="fvys-page">
        <div className="fvys-preview-banner" role="note" data-testid="preview-label">
          <span className="fvys-preview-mark"><Activity size={13} /></span>
          <span><strong>Tasarım önizlemesi</strong><span className="fvys-banner-separator">/</span> Örnek veriler, canlı muhasebe kaydı değildir.</span>
          <span className="fvys-sample-date">20 Eki 2026 · 15:10</span>
        </div>

        <header className="fvys-heading">
          <div className="fvys-heading-copy">
            <p className="fvys-eyebrow">FVYS <span>/</span> Muhasebe merkezi</p>
            <h1>Finansal görünüm</h1>
            <p className="fvys-heading-detail">Yevmiye kayıtlarını üretim ve ticari kaynaklarıyla birlikte izleyin.</p>
          </div>
          <div className="fvys-period">
            <span className="fvys-period-label">Çalışma dönemi</span>
            <span className="fvys-period-value">Ekim 2026 <ChevronRight size={14} /></span>
          </div>
        </header>

        {destination && (
          <div className="fvys-destination" role="status" aria-live="polite" data-testid="destination-confirmation">
            <div className="fvys-destination-icon"><Check size={15} /></div>
            <div className="min-w-0">
              <p><strong>{destination.label}</strong> hedefi seçildi</p>
              <code>{destination.path}</code>
            </div>
            <span className="fvys-local-note">Önizlemede gezinme kapalı</span>
            <button className="fvys-icon-button" aria-label="Hedef bildirimini kapat" onClick={() => setDestination(null)} data-testid="dismiss-destination">
              <X size={15} />
            </button>
          </div>
        )}

        <section className="fvys-summary-block" aria-label="Muhasebe özeti">
          <div className="fvys-summary-heading">
            <div className="fvys-summary-title">
              <span className="fvys-summary-index">01</span>
              <div><h2>Dönem özeti</h2><p>Hesap yapısı ve taslak iş yükü</p></div>
            </div>
            <span className="fvys-summary-period">20 Eki 2026 <span>·</span> önizleme verisi</span>
          </div>
          <div className="fvys-summary-area">
            <div className="fvys-primary-metrics">
            <button className="fvys-primary-tile accounts-tile" onClick={() => openDestination('Hesap planı', '/chart-of-accounts')} data-testid="summary-chart-of-accounts">
              <span className="fvys-tile-top"><span className="fvys-tile-icon"><BookOpen size={17} /></span><span className="fvys-tile-link">Hesap planını aç <ArrowUpRight size={14} /></span></span>
              <span className="fvys-tile-value">{workspace.summary.activeAccountCount}<small> / {workspace.summary.accountCount}</small></span>
              <span className="fvys-tile-title">Hesap planı</span>
              <span className="fvys-tile-note">Kayıtlı hesabın aktifi</span>
            </button>
            <button className="fvys-primary-tile drafts-tile" onClick={() => openDestination('Taslak fişler', '/vouchers?status=draft')} data-testid="summary-draft-vouchers">
              <span className="fvys-tile-top"><span className="fvys-tile-icon"><FileText size={17} /></span><span className="fvys-tile-link">Taslakları incele <ArrowUpRight size={14} /></span></span>
              <span className="fvys-tile-value">{workspace.summary.draftVoucherCount}</span>
              <span className="fvys-tile-title">Taslak fiş</span>
              <span className="fvys-tile-note">Kaydetme sonrası dengelenebilir</span>
            </button>
            </div>
            <div className="fvys-secondary-metrics">
            <div className="fvys-secondary-metric" data-testid="summary-posted-vouchers">
              <span className="fvys-secondary-icon"><Check size={14} /></span>
              <span className="fvys-secondary-copy"><strong>{workspace.summary.postedVoucherCount}</strong><span>Kesinleşen fiş</span></span>
            </div>
            <div className="fvys-secondary-metric" data-testid="summary-needs-mapping">
              <span className="fvys-secondary-icon mapping-icon"><CircleAlert size={14} /></span>
              <span className="fvys-secondary-copy"><strong>{workspace.summary.needsMappingCount}</strong><span>Eşleştirme bekleyen</span></span>
            </div>
            <div className="fvys-secondary-footnote"><span>{workspace.summary.pendingElectronicDocumentCount}</span> e-belge taslağı</div>
            </div>
          </div>
        </section>

        <div className="fvys-overview-grid">
          <section className="fvys-panel fvys-source-panel">
            <SectionTitle title="Operasyon kayıtları" detail={`Kaynak envanteri · ${new Date(workspace.generatedAt).toLocaleString('tr-TR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}`} trailing={<span className="fvys-count-label">{sourceCounts.length} kaynak türü</span>} />
            <div className="fvys-source-grid" data-testid="operation-source-counts">
              {sourceCounts.map(([label, value], index) => (
                <div className="fvys-source-item" key={String(label)} data-testid={`source-count-${index}`}>
                  <span>{label}</span><strong>{value}</strong>
                </div>
              ))}
            </div>
            <div className="fvys-source-foot"><Layers3 size={14} /><span>Operasyon kayıtları kendi modüllerinde tutulur; burada yalnızca finansal izleri gösterilir.</span></div>
          </section>

          <section className="fvys-panel fvys-voucher-panel">
            <SectionTitle title="Son fiş hareketleri" detail="Kaynak kaydı ve yevmiye bağlantısı" trailing={<span className="fvys-live-dot"><i />Örnek akış</span>} />
            <div className="fvys-list-controls">
              <label className="fvys-search">
                <Search size={14} />
                <input aria-label="Fiş hareketlerinde ara" placeholder="Fiş, açıklama veya kaynak ara" value={query} onChange={(event) => setQuery(event.target.value)} data-testid="voucher-search" />
                {query && <button aria-label="Aramayı temizle" onClick={() => setQuery('')}><X size={13} /></button>}
              </label>
              <select aria-label="Fiş durumuna göre filtrele" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} data-testid="voucher-status-filter">
                <option value="all">Tüm durumlar</option>
                <option value="posted">Kaydedildi</option>
                <option value="draft">Taslak</option>
              </select>
            </div>
            <div className="fvys-voucher-list">
              {visibleVouchers.map((voucher) => {
                const sourceTarget = sourceDestination(voucher.sourceType, voucher.sourceId);
                const event = workspace.postingEvents.find((item) => item.voucherId === voucher.id);
                const eventTarget = event ? sourceDestination(event.sourceType, event.sourceId) : null;
                return (
                  <article className="fvys-voucher-row" key={voucher.id} data-testid={`voucher-row-${voucher.id}`}>
                    <div className="fvys-voucher-main">
                      <div className="fvys-voucher-line">
                        <button className="fvys-link voucher-number" onClick={() => openDestination('Yevmiye fişi', `/vouchers?voucherId=${voucher.id}`)} data-testid={`voucher-link-${voucher.id}`}>
                          {voucher.voucherNumber}<ArrowUpRight size={12} />
                        </button>
                        <Status value={voucher.status} />
                      </div>
                      {sourceTarget ? (
                        <button className="fvys-voucher-description fvys-description-link" onClick={() => openDestination(sourceTarget.label, sourceTarget.path)} data-testid={`voucher-description-source-${voucher.id}`}>
                          {voucher.description}<ArrowUpRight size={11} />
                        </button>
                      ) : <p className="fvys-voucher-description">{voucher.description}</p>}
                      <div className="fvys-voucher-meta">
                        {sourceTarget && voucher.sourceId ? (
                          <button className="fvys-link fvys-source-link" onClick={() => openDestination(sourceTarget.label, sourceTarget.path)} data-testid={`invoice-source-link-${voucher.id}`}>
                            <span>{voucher.sourceType}</span><span className="fvys-mono">{voucher.sourceId}</span><ArrowUpRight size={11} />
                          </button>
                        ) : <span className="fvys-source-plain">{voucher.sourceType ?? 'Manuel'}{voucher.sourceId && <span className="fvys-mono"> · {voucher.sourceId}</span>}</span>}
                        <span className="fvys-meta-divider">·</span><span>{formatDate(voucher.voucherDate)}</span>
                      </div>
                      {event && eventTarget && (
                        <button className="fvys-event-link" onClick={() => openDestination(eventTarget.label, eventTarget.path)} data-testid={`event-order-link-${event.id}`}>
                          <span className="fvys-event-dot" />{event.eventType}<ArrowUpRight size={11} />
                        </button>
                      )}
                    </div>
                    <div className="fvys-voucher-amount">
                      <span><ArrowDownRight size={12} />Borç / Alacak</span>
                      <strong>{formatMoney(voucher.debitTotal, voucher.currencyCode)}</strong>
                      <small>{voucher.lineCount} satır · {voucher.voucherType}</small>
                    </div>
                  </article>
                );
              })}
              {visibleVouchers.length === 0 && (
                <div className="fvys-empty" data-testid="voucher-empty-state">
                  <Search size={18} />
                  <strong>Eşleşen fiş bulunamadı</strong>
                  <span>Arama veya durum filtresini değiştirin.</span>
                </div>
              )}
            </div>
            <div className="fvys-list-footer"><span>{visibleVouchers.length} / {workspace.vouchers.length} fiş gösteriliyor</span><button onClick={() => openDestination('Tüm fişler', '/vouchers')} data-testid="all-vouchers-link">Tüm fişler <ChevronRight size={13} /></button></div>
          </section>
        </div>

        <div className="fvys-lower-grid">
          <section className="fvys-panel fvys-events-panel">
            <SectionTitle title="Son kaynak olayları" detail="Kaynak olay → yevmiye fişi ilişkisi" trailing={<span className="fvys-count-label">Son {workspace.postingEvents.length} olay</span>} />
            <div className="fvys-events-table-wrap">
              <table className="fvys-events-table">
                <thead><tr><th>Kaynak / olay</th><th>Durum</th><th>Fiş</th><th className="date-col">Tarih</th></tr></thead>
                <tbody>
                  {workspace.postingEvents.map((event) => {
                    const sourceTarget = sourceDestination(event.sourceType, event.sourceId);
                    return (
                      <tr key={event.id} data-testid={`posting-event-${event.id}`}>
                        <td>
                          {sourceTarget ? (
                            <button className="fvys-table-source-link" onClick={() => openDestination(sourceTarget.label, sourceTarget.path)} data-testid={`posting-source-link-${event.id}`}>
                              <span>{event.sourceType}</span><span className="fvys-mono">{event.sourceId}</span><ArrowUpRight size={11} />
                            </button>
                          ) : <span className="fvys-table-source"><strong>{event.sourceType}</strong><span className="fvys-mono">{event.sourceId}</span></span>}
                          {sourceTarget ? <button className="fvys-table-event-link" onClick={() => openDestination(sourceTarget.label, sourceTarget.path)} data-testid={`posting-event-link-${event.id}`}>{event.eventType}<ArrowUpRight size={10} /></button> : <p className="fvys-event-label">{event.eventType}</p>}
                        </td>
                        <td><Status value={event.status} /></td>
                        <td>
                          {event.voucherId ? (
                            <button className="fvys-link fvys-table-voucher-link" onClick={() => openDestination('Yevmiye fişi', `/vouchers?voucherId=${event.voucherId}`)} data-testid={`posting-voucher-link-${event.id}`}>{event.voucherId}<ArrowUpRight size={10} /></button>
                          ) : <span className="fvys-mono">—</span>}
                        </td>
                        <td className="fvys-date-cell"><span>{formatDate(event.createdAt)}</span><small>{formatTime(event.createdAt)}</small></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {workspace.postingEvents.length === 0 && <div className="fvys-empty"><Layers3 size={18} /><strong>Kaynak olayı bulunmuyor</strong><span>Olay kayıtları oluştukça burada görünür.</span></div>}
            </div>
          </section>

          <aside className="fvys-integrity-stack">
            <section className="fvys-integrity-card" data-testid="source-integrity-information">
              <div className="fvys-integrity-head"><span><ShieldCheck size={16} /></span><p>Kaynak bütünlüğü</p><span className="fvys-integrity-state">İzlenebilir</span></div>
              <h2>Aynı operasyon, tek finansal iz.</h2>
              <p>Satın alma, stok ve üretim kayıtları operasyon modüllerinde kalır. Muhasebe, kaynak ilişkisini ve yevmiye izini tutar.</p>
              <div className="fvys-integrity-chain"><span>Operasyon kaydı</span><ChevronRight size={12} /><span>Kaynak olayı</span><ChevronRight size={12} /><span>Fiş</span></div>
            </section>
            <section className="fvys-panel fvys-edoc-panel" data-testid="e-document-information">
              <SectionTitle title="E-belge bağlantısı" detail="e-Fatura ve e-İrsaliye" trailing={<span className="fvys-provider-mark"><CircleAlert size={13} /></span>} />
              <div className="fvys-edoc-content">
                <Status value="provider_unavailable" />
                <p>Oluşturulan e-Fatura ve e-İrsaliye kayıtları yerel taslaktır. GİB'e iletilmez; sağlayıcı bağlantısı henüz yapılandırılmadı.</p>
                <div className="fvys-edoc-foot"><span><FileText size={13} />{workspace.summary.pendingElectronicDocumentCount} taslak belge</span><span>Yerel kayıt</span></div>
              </div>
            </section>
          </aside>
        </div>

        <footer className="fvys-page-footer"><span>FVYS · Muhasebe</span><span><span className="fvys-footer-dot" />Tasarım önizlemesi · Örnek değerler</span></footer>
      </div>
    </main>
  );
}
