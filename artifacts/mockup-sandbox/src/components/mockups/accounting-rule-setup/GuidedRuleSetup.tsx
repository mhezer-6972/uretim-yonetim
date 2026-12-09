import './_group.css';
import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FileText,
  Info,
  LockKeyhole,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';

type PostingLine = {
  key: 'receivable' | 'sales' | 'vat';
  code: string;
  account: string;
  side: 'Borç' | 'Alacak';
  amount: number;
  explanation: string;
  marker: string;
};

const money = (value: number) =>
  new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    maximumFractionDigits: 2,
  }).format(value);

const accountSeeds: PostingLine[] = [
  {
    key: 'receivable',
    code: '120',
    account: 'Alıcılar',
    side: 'Borç',
    amount: 0,
    explanation: 'Müşterinin bize ödeyeceği toplam tutar.',
    marker: 'Tahsil edilecek',
  },
  {
    key: 'sales',
    code: '600',
    account: 'Yurtiçi Satışlar',
    side: 'Alacak',
    amount: 0,
    explanation: 'Ürün veya hizmet satışından doğan gelir.',
    marker: 'Satış geliri',
  },
  {
    key: 'vat',
    code: '391',
    account: 'Hesaplanan KDV',
    side: 'Alacak',
    amount: 0,
    explanation: 'Faturada müşteriden alınan ve devlete aktarılacak KDV.',
    marker: 'KDV',
  },
];

export function GuidedRuleSetup() {
  const [netText, setNetText] = useState('10000');
  const [vatRate, setVatRate] = useState('20');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [autoPost, setAutoPost] = useState(true);
  const [previewReviewed, setPreviewReviewed] = useState(false);
  const mappingActive = true;
  const [codes, setCodes] = useState({ receivable: '120', sales: '600', vat: '391' });
  const [sides, setSides] = useState<Record<PostingLine['key'], PostingLine['side']>>({
    receivable: 'Borç',
    sales: 'Alacak',
    vat: 'Alacak',
  });

  const net = Number(netText.replace(',', '.'));
  const rate = Number(vatRate);
  const validAmounts = Number.isFinite(net) && net > 0 && Number.isFinite(rate) && rate >= 0 && rate <= 100;
  const tax = validAmounts ? Math.round(net * rate) / 100 : 0;
  const gross = net + tax;

  const lines = useMemo(
    () =>
      accountSeeds.map((line) => ({
        ...line,
        code: codes[line.key],
        side: sides[line.key],
        amount: line.key === 'receivable' ? gross : line.key === 'sales' ? net : tax,
      })),
    [codes, sides, gross, net, tax],
  );
  const debit = lines.filter((line) => line.side === 'Borç').reduce((sum, line) => sum + line.amount, 0);
  const credit = lines.filter((line) => line.side === 'Alacak').reduce((sum, line) => sum + line.amount, 0);
  const balanced = validAmounts && Math.abs(debit - credit) < 0.005;
  const expectedMapping: Record<PostingLine['key'], { code: string; side: PostingLine['side'] }> = {
    receivable: { code: '120', side: 'Borç' },
    sales: { code: '600', side: 'Alacak' },
    vat: { code: '391', side: 'Alacak' },
  };
  const mappingValid = lines.every((line) =>
    line.account.trim().length > 0 &&
    line.code.trim() === expectedMapping[line.key].code &&
    line.side === expectedMapping[line.key].side
  );
  const autoPostEligible = mappingActive && balanced && mappingValid;

  const updateCode = (key: PostingLine['key'], value: string) => {
    setCodes((current) => ({ ...current, [key]: value }));
  };

  const resetAdvanced = () => {
    setCodes({ receivable: '120', sales: '600', vat: '391' });
    setSides({ receivable: 'Borç', sales: 'Alacak', vat: 'Alacak' });
  };

  return (
    <main className="min-h-[100dvh] bg-background px-4 py-5 text-foreground sm:px-7 sm:py-8">
      <div className="mx-auto w-full max-w-[1060px]">
        <header className="mb-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl border border-border bg-card text-[#997344] shadow-sm">
              <FileText size={18} strokeWidth={1.8} />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#997344]">FVYS · Muhasebe</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Kural merkezi <ChevronRight className="mx-1 inline" size={12} /> Yeni kural</p>
            </div>
          </div>
          <div className="hidden items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-[11px] font-medium text-muted-foreground sm:flex">
            <ShieldCheck size={14} className="text-[#527466]" />
            Sadece önizleme · Değişiklikler kaydedilmez
          </div>
        </header>

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_390px]">
          <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_16px_50px_-36px_rgba(36,43,48,.35)]">
            <div className="border-b border-border bg-[#f5f0e6] px-5 py-5 sm:px-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#ddcfb5] bg-card/75 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.09em] text-[#87683e]">
                  <Sparkles size={13} /> Hazır kural şablonu
                </div>
                <span className="rounded-md bg-[#e7dfd1] px-2.5 py-1 text-[10px] font-semibold text-[#6f6556]">1 olay türü</span>
              </div>
              <h1 className="mt-4 font-display text-[25px] font-extrabold leading-tight tracking-[-.035em] sm:text-[30px]">
                Yurt içi satış faturası
              </h1>
              <p className="mt-2 max-w-[560px] text-[13px] leading-6 text-muted-foreground">
                Faturanın gelirini, KDV’sini ve müşteriden alacağınızı anlaşılır bir fiş taslağına dönüştürün.
              </p>
            </div>

            <div className="space-y-6 p-5 sm:p-7">
              <div>
                <div className="mb-3 flex items-center gap-2">
                  <span className="grid size-6 place-items-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">1</span>
                  <h2 className="text-sm font-bold">Fatura tutarını girin</h2>
                  <span className="ml-auto text-[10px] font-medium text-muted-foreground">KDV hariç tutar</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-[1fr_176px]">
                  <label className="block rounded-xl border border-border bg-background px-4 py-3 focus-within:border-[#ae8855] focus-within:ring-2 focus-within:ring-[#d8bc8e]/30">
                    <span className="text-[10px] font-semibold text-muted-foreground">Net fatura tutarı</span>
                    <span className="mt-1 flex items-center gap-2">
                      <input
                        value={netText}
                        onChange={(event) => setNetText(event.target.value)}
                        inputMode="decimal"
                        aria-label="Net fatura tutarı"
                        className="min-w-0 flex-1 bg-transparent font-mono-ui text-[21px] font-medium tracking-tight outline-none"
                      />
                      <span className="text-sm font-semibold text-muted-foreground">TL</span>
                    </span>
                  </label>
                  <label className="block rounded-xl border border-border bg-background px-4 py-3 focus-within:border-[#ae8855] focus-within:ring-2 focus-within:ring-[#d8bc8e]/30">
                    <span className="text-[10px] font-semibold text-muted-foreground">KDV oranı</span>
                    <span className="mt-1 flex items-center gap-2">
                      <select
                        value={vatRate}
                        onChange={(event) => setVatRate(event.target.value)}
                        aria-label="KDV oranı"
                        className="w-full appearance-none bg-transparent font-mono-ui text-[19px] font-medium outline-none"
                      >
                        <option value="0">0%</option>
                        <option value="1">1%</option>
                        <option value="10">10%</option>
                        <option value="20">20%</option>
                      </select>
                      <ChevronDown size={15} className="shrink-0 text-muted-foreground" />
                    </span>
                  </label>
                </div>
                {!validAmounts && <p className="mt-2 text-[11px] font-medium text-destructive">Tutar sıfırdan büyük, KDV oranı %0–100 arasında olmalı.</p>}
                <div className="mt-3 flex items-start gap-2 rounded-lg bg-[#f3f0e9] px-3 py-2.5 text-[11px] leading-5 text-muted-foreground">
                  <Info size={14} className="mt-0.5 shrink-0 text-[#997344]" />
                  <span>Örnek: <strong className="font-semibold text-foreground">{money(net || 0)}</strong> net tutar ve %{rate || 0} KDV ile fatura toplamı <strong className="font-semibold text-foreground">{money(gross || 0)}</strong> olur.</span>
                </div>
              </div>

              <div className="border-t border-border pt-5">
                <div className="mb-3 flex items-center gap-2">
                  <span className="grid size-6 place-items-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">2</span>
                  <h2 className="text-sm font-bold">Fişte ne olacağını görün</h2>
                  <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-muted-foreground"><CircleHelp size={13} /> Hesapların anlamı</span>
                </div>
                <div className="overflow-hidden rounded-xl border border-border">
                  <div className="hidden grid-cols-[1.25fr_74px_1fr_118px] gap-3 bg-[#f3f0e9] px-4 py-2.5 text-[9px] font-bold uppercase tracking-[.1em] text-muted-foreground sm:grid">
                    <span>Hesap</span><span>Yön</span><span>Açıklama</span><span className="text-right">Tutar</span>
                  </div>
                  {lines.map((line) => (
                    <div key={line.key} className="grid gap-2 border-t border-border bg-card px-4 py-3 first:border-t-0 sm:grid-cols-[1.25fr_74px_1fr_118px] sm:items-center sm:gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className={`grid size-7 shrink-0 place-items-center rounded-lg ${line.side === 'Borç' ? 'bg-[#e8eee9] text-[#537564]' : 'bg-[#f4ead9] text-[#9b733e]'}`}>
                          {line.side === 'Borç' ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[12px] font-bold">{line.account}</p>
                          <p className="font-mono-ui text-[10px] text-muted-foreground">{line.code} · {line.marker}</p>
                        </div>
                      </div>
                      <span className={`w-fit rounded-md px-2 py-1 text-[10px] font-bold ${line.side === 'Borç' ? 'bg-[#e8eee9] text-[#537564]' : 'bg-[#f4ead9] text-[#9b733e]'}`}>{line.side}</span>
                      <p className="text-[10px] leading-4 text-muted-foreground">{line.explanation}</p>
                      <p className="font-mono-ui text-[13px] font-medium tabular-nums sm:text-right">{money(line.amount)}</p>
                    </div>
                  ))}
                  <div className="grid grid-cols-2 gap-3 border-t border-border bg-[#f8f6f1] px-4 py-3 sm:grid-cols-[1.25fr_74px_1fr_118px] sm:items-center">
                    <div className="col-span-2 flex items-center gap-2 sm:col-span-1">
                      <span className={`grid size-6 place-items-center rounded-full ${balanced ? 'bg-[#e2eee7] text-[#42715b]' : 'bg-[#f8e8e5] text-destructive'}`}>
                        {balanced ? <Check size={13} /> : <Info size={13} />}
                      </span>
                      <span className="text-[11px] font-bold">{balanced ? 'Fiş dengeli' : 'Fiş dengede değil'}</span>
                    </div>
                    <span className="text-[10px] text-muted-foreground">Borç toplamı</span>
                    <span className="text-[10px] text-muted-foreground sm:hidden">Alacak toplamı</span>
                    <span className="font-mono-ui text-[11px] font-semibold tabular-nums sm:text-right">{money(debit)}</span>
                    <span className="hidden text-[10px] text-muted-foreground sm:block">Alacak toplamı</span>
                    <span className="col-start-2 font-mono-ui text-[11px] font-semibold tabular-nums sm:col-start-4 sm:text-right">{money(credit)}</span>
                  </div>
                </div>
                <p className="mt-3 text-[10px] leading-5 text-muted-foreground">
                  Borç ve alacak eşit olduğunda fiş dengededir. Bu örnekte müşteri toplam <strong className="text-foreground">{money(gross)}</strong> borçlanır; net satış ve KDV ayrı gösterilir.
                </p>
              </div>

              <div className="border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => setAdvancedOpen((open) => !open)}
                  aria-expanded={advancedOpen}
                  className="flex w-full items-center justify-between rounded-lg px-1 py-1 text-left hover:text-[#87683e]"
                >
                  <span className="flex items-center gap-2 text-xs font-semibold"><SlidersHorizontal size={15} /> Gelişmiş ayarlar <span className="font-normal text-muted-foreground">isteğe bağlı</span></span>
                  <ChevronDown size={16} className={`text-muted-foreground transition-transform ${advancedOpen ? 'rotate-180' : ''}`} />
                </button>
                {advancedOpen && (
                  <div className="mt-3 space-y-3 rounded-xl border border-border bg-background p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-bold">Hesap kodu ve yönü</p>
                        <p className="mt-1 text-[10px] leading-4 text-muted-foreground">Standart eşleşmeyi değiştirmek zorunda değilsiniz.</p>
                      </div>
                      <button type="button" onClick={resetAdvanced} className="inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold text-[#87683e] hover:underline">
                        <RotateCcw size={12} /> Varsayılana dön
                      </button>
                    </div>
                    {lines.map((line) => (
                      <div key={line.key} className="grid grid-cols-[minmax(0,1fr)_94px_106px] items-end gap-2">
                        <label className="min-w-0 text-[10px] font-semibold text-muted-foreground">
                          {line.account}
                          <input
                            value={line.code}
                            onChange={(event) => updateCode(line.key, event.target.value)}
                            aria-label={`${line.account} hesap kodu`}
                            className="mt-1 h-9 w-full rounded-md border border-border bg-card px-2 font-mono-ui text-xs text-foreground outline-none focus:border-[#ae8855]"
                          />
                        </label>
                        <label className="text-[10px] font-semibold text-muted-foreground">
                          Yön
                          <select
                            value={line.side}
                            onChange={(event) => setSides((current) => ({ ...current, [line.key]: event.target.value as PostingLine['side'] }))}
                            aria-label={`${line.account} yönü`}
                            className="mt-1 h-9 w-full rounded-md border border-border bg-card px-2 text-[11px] text-foreground outline-none focus:border-[#ae8855]"
                          >
                            <option>Borç</option><option>Alacak</option>
                          </select>
                        </label>
                        <span className="pb-2 text-right font-mono-ui text-[10px] tabular-nums">{money(line.amount)}</span>
                      </div>
                    ))}
                    {!balanced && <p className="rounded-md bg-[#f8e8e5] px-2.5 py-2 text-[10px] leading-4 text-destructive">Yönleri değiştirmek fişi dengesiz yapabilir. Otomatik kayıt bu durumda devre dışı kalır.</p>}
                  </div>
                )}
              </div>

              <section className={`rounded-xl border p-4 ${autoPostEligible ? 'border-[#d8bc8e] bg-[#f7f2e8]' : 'border-border bg-muted/50'}`}>
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-card text-[#997344]"><LockKeyhole size={15} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold">Otomatik muhasebeleştirme</h3>
                    <p className="mt-1 text-[10px] leading-4 text-muted-foreground">Yalnızca aktif, dengeli ve geçerli eşleşmede kullanılabilir.</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={autoPost}
                        aria-label="Otomatik muhasebeleştirmeyi etkinleştir"
                        disabled={!autoPostEligible}
                        onClick={() => setAutoPost((value) => !value)}
                        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${autoPost && autoPostEligible ? 'bg-[#527466]' : 'bg-[#c9c5bc]'} disabled:cursor-not-allowed disabled:opacity-50`}
                      >
                        <span className={`absolute top-1 size-4 rounded-full bg-card shadow-sm transition-transform ${autoPost && autoPostEligible ? 'translate-x-6' : 'translate-x-1'}`} />
                      </button>
                    </div>
                    <p className="mt-2 text-[10px] leading-4 text-[#756d60]">
                      {autoPost
                        ? 'Açık: Bu prototipte yalnızca ayarın görünümünü gösterir; gerçek kayıt veya otomatik işlem yapılmaz.'
                        : 'Kapalı: Otomatik davranış seçilmedi. Bu prototip ayarı saklamaz ve gerçek kayıt oluşturmaz.'}
                    </p>
                    {!autoPostEligible && <p className="mt-2 text-[10px] font-semibold text-destructive">Fiş dengeli ve hesap eşleşmeleri geçerli olana kadar kullanılamaz.</p>}
                  </div>
                </div>
              </section>
            </div>
            <footer className="flex flex-col-reverse gap-3 border-t border-border bg-[#fbfaf7] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
            <p className="text-[10px] leading-4 text-muted-foreground" aria-live="polite">
              {previewReviewed ? 'Önizleme gözden geçirildi. Prototipte hiçbir ayar saklanmadı.' : 'Bu ekran bir prototiptir; hiçbir ayar kaydedilmez.'}
            </p>
              <button type="button" onClick={() => setPreviewReviewed(true)} className="h-10 rounded-lg bg-primary px-5 text-xs font-bold text-primary-foreground shadow-sm transition hover:opacity-90">
                {previewReviewed ? 'Önizleme gözden geçirildi' : 'Önizlemeyi kontrol et'}
              </button>
            </footer>
          </section>

          <aside className="space-y-4 lg:sticky lg:top-6">
            <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              <div className="flex items-center justify-between border-b border-border px-5 py-4">
                <div>
                  <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#997344]">Hızlı özet</p>
                  <h2 className="mt-1 text-sm font-bold">Fatura dağılımı</h2>
                </div>
                <span className="grid size-8 place-items-center rounded-lg bg-[#f3f0e9] text-[#997344]"><FileText size={15} /></span>
              </div>
              <div className="space-y-4 p-5">
                <div className="flex items-end justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">Net satış</span><span className="font-mono-ui text-sm font-medium tabular-nums">{money(net || 0)}</span>
                </div>
                <div className="flex items-end justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">Hesaplanan KDV · %{rate || 0}</span><span className="font-mono-ui text-sm font-medium tabular-nums">{money(tax)}</span>
                </div>
                <div className="border-t border-dashed border-border pt-4">
                  <div className="flex items-end justify-between gap-2">
                    <span className="text-[11px] font-bold">Fatura toplamı</span><span className="font-mono-ui text-[21px] font-medium tracking-tight tabular-nums">{money(gross || 0)}</span>
                  </div>
                  <p className="mt-1 text-right text-[9px] text-muted-foreground">Alıcılar hesabına borç yazılır</p>
                </div>
                <div className="rounded-lg bg-[#eef2ed] px-3 py-2.5">
                  <div className="flex items-center gap-2 text-[10px] font-bold text-[#456c58]">
                    <Check size={13} /> {balanced ? 'Borç = Alacak' : 'Toplamlar eşleşmiyor'}
                  </div>
                  <p className="mt-1 font-mono-ui text-[10px] tabular-nums text-[#5e7466]">{money(debit)} = {money(credit)}</p>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-border bg-[#f3f0e9] p-5">
              <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#997344]">Kısa sözlük</p>
              <div className="mt-3 space-y-3">
                <div><p className="text-[11px] font-bold">Borç, ödeme demek değildir</p><p className="mt-1 text-[10px] leading-4 text-muted-foreground">Muhasebede hesabın hangi tarafa yazıldığını anlatır. Burada 120, müşteriden alacağınızı gösterir.</p></div>
                <div className="border-t border-[#ded8cc] pt-3"><p className="text-[11px] font-bold">KDV, satış gelirinden ayrıdır</p><p className="mt-1 text-[10px] leading-4 text-muted-foreground">Faturadaki vergi tutarı 391 Hesaplanan KDV hesabında ayrı izlenir.</p></div>
              </div>
            </section>
            <p className="flex items-start gap-2 px-1 text-[10px] leading-4 text-muted-foreground">
              <Info size={13} className="mt-0.5 shrink-0" />
              Bu örnek yalnızca yurt içi satış faturası içindir. Muhasebe uygulamanızdan önce şirketinizin hesap planını ve mali müşavirinizin yönlendirmesini kontrol edin.
            </p>
          </aside>
        </div>
      </div>
    </main>
  );
}
