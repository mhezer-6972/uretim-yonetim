import './_group.css';
import { Activity, ArrowUpRight, CircleAlert, FilePlus2, Layers3, Plus, ShieldCheck } from 'lucide-react';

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

const sampleWorkspace: Workspace = {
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

function Metric({ label, value, note, tone = 'gold' }: { label: string; value: number | string; note: string; tone?: string }) {
  const classes: Record<string, string> = { gold: 'bg-[#f1e5d0] text-[#84612f]', green: 'bg-[#dfeadf] text-[#4e7050]', blue: 'bg-[#dfe7eb] text-[#405e70]', rust: 'bg-[#f3e1d9] text-[#985741]' };
  return <article className="relative overflow-hidden rounded-xl border border-border bg-card p-5"><div className={`mb-5 grid size-9 place-items-center rounded-lg ${classes[tone]}`}><Activity size={17} /></div><p className="font-mono-ui text-3xl font-medium tracking-tight">{value}</p><p className="mt-1 text-[12px] font-semibold">{label}</p><p className="mt-1 text-[10px] text-muted-foreground">{note}</p><span className="absolute -right-5 -top-8 size-24 rounded-full border border-border/70" /></article>;
}

function PageHeading({ eyebrow, title, detail, action }: { eyebrow: string; title: string; detail: string; action?: React.ReactNode }) {
  return <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-[10px] font-bold uppercase tracking-[.17em] text-[#997344]">{eyebrow}</p><h2 className="mt-1 font-display text-[26px] font-extrabold tracking-[-.03em]">{title}</h2><p className="mt-1 max-w-2xl text-sm text-muted-foreground">{detail}</p></div>{action}</div>;
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return <section className="overflow-hidden rounded-xl border border-border bg-card"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4"><div><h3 className="font-display text-sm font-bold">{title}</h3>{description && <p className="mt-1 text-[11px] text-muted-foreground">{description}</p>}</div></div>{children}</section>;
}

function Status({ value }: { value: string }) {
  const translations: Record<string, string> = { draft: 'Taslak', posted: 'Kaydedildi', reversed: 'Ters kayıt', active: 'Aktif', inactive: 'Pasif', needs_mapping: 'Eşleştirme gerekli', error: 'Hata', ready: 'Hazır', queued: 'Kuyrukta', sent: 'İletildi', accepted: 'Kabul', rejected: 'Reddedildi', provider_unavailable: 'Sağlayıcı yok' };
  const tone = ['posted', 'active', 'accepted', 'ready'].includes(value) ? 'bg-[#e5eddf] text-[#4d6d50]' : ['error', 'rejected', 'provider_unavailable'].includes(value) ? 'bg-[#f5e4dd] text-[#9a4a34]' : ['needs_mapping'].includes(value) ? 'bg-[#f5ead8] text-[#876431]' : 'bg-[#e9e9e3] text-[#62665f]';
  return <span className={`inline-flex rounded-full px-2 py-1 text-[9px] font-bold ${tone}`}>{translations[value] ?? value}</span>;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('tr-TR');
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="grid min-h-60 place-items-center rounded-xl border border-dashed border-border bg-card/60 p-8 text-center"><div><Layers3 size={22} className="mx-auto text-[#a08a6b]" /><h3 className="mt-3 font-display font-bold">{title}</h3><p className="mt-1 text-sm text-muted-foreground">{detail}</p></div></div>;
}

function Overview({ workspace }: { workspace: Workspace }) {
  const counts = workspace.sourceCounts;
  const summaries = [
    ['Cari kartlar', counts.customersAndSuppliers], ['Stok kartları', counts.stockCards], ['Satın alma siparişi', counts.purchaseOrders], ['Mal kabul', counts.goodsReceipts],
    ['İş emirleri', counts.workOrders], ['Sevkiyat', counts.shipments], ['Faturalar', counts.invoices], ['Şubeler', counts.branches], ['Depolar', counts.warehouses], ['Çalışanlar', counts.employees], ['Kur bilgisi', counts.exchangeRates], ['Sayım kayıtları', counts.stockCounts],
  ];
  return <>
    <PageHeading eyebrow="Muhasebe merkezi · Örnek görünüm" title="Finansal görünüm" detail="Yevmiye kayıtlarını FVYS içindeki gerçek operasyon kaynaklarına bağlı tutun." action={<div className="flex gap-2"><button className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border bg-card px-3.5 text-xs font-semibold"><Plus size={14} />Taslak fiş</button><button className="inline-flex min-h-9 items-center gap-2 rounded-md bg-primary px-3.5 text-xs font-semibold text-primary-foreground"><FilePlus2 size={14} />E-belge taslağı</button></div>} />
    <div className="mb-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Hesap planı" value={workspace.summary.activeAccountCount} note={`${workspace.summary.accountCount} kayıtlı hesabın aktifi`} /><Metric label="Taslak fiş" value={workspace.summary.draftVoucherCount} note="Kaydetme sonrası dengelenebilir" tone="blue" /><Metric label="Kesinleşen fiş" value={workspace.summary.postedVoucherCount} note="Yevmiye defterine aktarılmış" tone="green" /><Metric label="Eşleştirme bekleyen" value={workspace.summary.needsMappingCount} note={`${workspace.summary.pendingElectronicDocumentCount} e-belge taslağı`} tone="rust" /></div>
    <div className="grid gap-5 xl:grid-cols-[1.35fr_.85fr]">
      <Section title="Operasyon kayıtları" description={`API görünümü · ${new Date(workspace.generatedAt).toLocaleString('tr-TR')}`}><div className="grid grid-cols-2 divide-x divide-y divide-border sm:grid-cols-3">{summaries.map(([label, value]) => <div key={String(label)} className="px-4 py-4"><p className="font-mono-ui text-xl">{value}</p><p className="mt-1 text-[10px] font-medium text-muted-foreground">{label}</p></div>)}</div></Section>
      <Section title="Son fiş hareketleri" description="Kaynak kayıtlarıyla izlenebilir kayıt akışı"><div className="divide-y divide-border">{workspace.vouchers.slice(0, 5).map((voucher) => <div key={voucher.id} className="flex items-center justify-between gap-3 px-5 py-3"><div className="min-w-0"><p className="truncate text-xs font-semibold">{voucher.voucherNumber} <span className="font-normal text-muted-foreground">· {voucher.description}</span></p><p className="mt-1 text-[10px] text-muted-foreground">{voucher.sourceType ?? 'Manuel'} · {formatDate(voucher.voucherDate)}</p></div><Status value={voucher.status} /></div>)}{workspace.vouchers.length === 0 && <div className="px-5 py-10"><EmptyState title="Henüz fiş yok" detail="Gerçek API kaydı oluştuğunda burada görünür." /></div>}</div></Section>
    </div>
    <div className="mt-5 grid gap-5 xl:grid-cols-[1.35fr_.85fr]">
      <Section title="Son kaynak olayları" description="Kaynak olay → yevmiye fişi ilişkisi"><div className="overflow-x-auto"><table className="w-full min-w-[580px] text-left"><thead><tr className="text-[10px] uppercase tracking-wider text-muted-foreground"><th className="px-5 py-3 font-semibold">Kaynak / olay</th><th className="px-3 py-3 font-semibold">Durum</th><th className="px-3 py-3 font-semibold">Fiş</th><th className="px-5 py-3 text-right font-semibold">Tarih</th></tr></thead><tbody className="divide-y divide-border">{workspace.postingEvents.slice(0, 6).map((event) => <tr key={event.id} className="text-xs"><td className="px-5 py-3"><span className="font-semibold">{event.sourceType}</span><span className="ml-2 font-mono-ui text-muted-foreground">{event.sourceId}</span><p className="mt-1 text-[10px] text-muted-foreground">{event.eventType}</p></td><td className="px-3 py-3"><Status value={event.status} /></td><td className="px-3 py-3 font-mono-ui">{event.voucherId ?? '—'}</td><td className="px-5 py-3 text-right text-muted-foreground">{formatDate(event.createdAt)}</td></tr>)}</tbody></table>{workspace.postingEvents.length === 0 && <EmptyState title="Kaynak olayı bulunmuyor" detail="Olay kayıtları oluştukça otomatik görünür." />}</div></Section>
      <div className="flex flex-col gap-5"><section className="rounded-xl border border-[#d8c29e] bg-[#f3e7d2] p-5"><div className="flex items-center gap-2 text-[#75572e]"><ShieldCheck size={17} /><p className="text-[10px] font-bold uppercase tracking-[.14em]">Kaynak bütünlüğü</p></div><p className="mt-3 font-display text-lg font-extrabold leading-snug text-[#283c4e]">Aynı satın alma, stok ve üretim kaydı; tek finansal iz.</p><p className="mt-2 text-xs leading-5 text-[#625847]">Kaynak kayıtları operasyon modüllerinde kalır. Muhasebe yalnızca kayıt ilişkisini ve yevmiye izini tutar.</p></section><Section title="E-belge bağlantısı"><div className="p-5"><Status value="provider_unavailable" /><p className="mt-3 text-xs leading-5 text-muted-foreground">Oluşturulan e-Fatura ve e-İrsaliye kayıtları yerel taslaktır. GİB'e iletilmez; sağlayıcı bağlantısı henüz yapılandırılmadı.</p></div></Section></div>
    </div>
    <div className="mt-4 flex items-center justify-end gap-1 text-[10px] text-muted-foreground"><ArrowUpRight size={12} />Şablon ekran · Örnek veriler</div>
  </>;
}

export function Current() {
  return <div className="min-h-screen bg-background p-4 text-foreground md:p-8"><Overview workspace={sampleWorkspace} /></div>;
}
