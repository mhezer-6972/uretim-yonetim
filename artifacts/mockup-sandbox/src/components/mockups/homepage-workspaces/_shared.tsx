import { useState, type CSSProperties } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  ClipboardCheck,
  ClipboardList,
  Clock3,
  Factory,
  Moon,
  ReceiptText,
  Sun,
  TrendingUp,
} from 'lucide-react';

type DashboardPreviewProps = { showWorkspaceLinks?: boolean };

const metricTiles = [
  { label: 'Aktif sipariş', value: '24', caption: 'Takipteki siparişler', color: '#176f72', href: '/orders', Icon: ClipboardList },
  { label: 'Geciken sipariş', value: '2', caption: 'Termin tarihi geçmiş', color: '#b45434', href: '/orders', Icon: CircleAlert },
  { label: 'Açık iş emri', value: '18', caption: 'Üretim akışında', color: '#9a6b21', href: '/work-orders', Icon: Factory },
  { label: 'Bu ay tamamlanan', value: '11', caption: 'Tamamlanan iş emirleri', color: '#34785c', href: '/work-orders', Icon: CheckCircle2 },
];

const weeklyProduction = [
  { day: 'Pzt', planned: 72, produced: 51 },
  { day: 'Sal', planned: 94, produced: 73 },
  { day: 'Çar', planned: 83, produced: 62 },
  { day: 'Per', planned: 108, produced: 84 },
  { day: 'Cum', planned: 96, produced: 71 },
  { day: 'Cmt', planned: 57, produced: 44 },
  { day: 'Paz', planned: 39, produced: 24 },
];

const workOrders = [
  { number: 'İE-2026-0148', product: 'Paslanmaz gövde — 40 mm', status: 'Üretimde', station: 'Torna 02', progress: 68, tone: 'bg-[#e1f1eb] text-[#187b70]' },
  { number: 'İE-2026-0145', product: 'Bağlantı flanşı — M12', status: 'Planlandı', station: 'CNC işleme', progress: 34, tone: 'bg-[#eef2f0] text-[#526865]' },
  { number: 'İE-2026-0142', product: 'Montaj plakası — seri B', status: 'Duraklatıldı', station: 'Montaj 01', progress: 82, tone: 'bg-[#fff0e8] text-[#a34b34]' },
];

const activities = [
  { icon: ClipboardList, title: 'Sipariş güncellendi', details: 'SİP-2026-0318 · termin tarihi değiştirildi', time: '10:42' },
  { icon: Factory, title: 'İş emri üretime alındı', details: 'İE-2026-0148 · Torna 02', time: '10:16' },
  { icon: CheckCircle2, title: 'İş emri tamamlandı', details: 'İE-2026-0139 · 240 adet', time: '09:38' },
];

const workspaceLinks = [
  {
    href: '/',
    number: '01',
    title: 'Ana Panel',
    subtitle: 'Üretim Yönetimi Genel Merkezi',
    detail: 'Sipariş, plan ve iş emirleri',
    Icon: Factory,
    accent: '#72c9e9',
    surface: 'workspace-production',
  },
  {
    href: '/accounting/',
    number: '02',
    title: 'Muhasebe',
    subtitle: 'Finansal kayıtlar ve raporlar',
    detail: 'Faturalar, hesaplar ve raporlar',
    Icon: ReceiptText,
    accent: '#72d3b4',
    surface: 'workspace-accounting',
  },
  {
    href: '/quality-control-center/',
    number: '03',
    title: 'Kalite Kontrol',
    subtitle: 'Kalite Kontrol Yönetim Merkezi',
    detail: 'Kontroller, numuneler ve onaylar',
    Icon: ClipboardCheck,
    accent: '#c3a8f2',
    surface: 'workspace-quality',
  },
];

export function DashboardPreview({ showWorkspaceLinks = false }: DashboardPreviewProps) {
  const [isDark, setIsDark] = useState(false);
  const currentDate = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'long', year: 'numeric' }).format(new Date());
  const maxBar = Math.max(...weeklyProduction.flatMap((item) => [item.planned, item.produced]));

  return (
    <div className={`${isDark ? 'dark' : ''} min-h-[100dvh] bg-background p-4 text-foreground sm:p-6`}>
      <div className="mx-auto max-w-7xl animate-rise space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-sm sm:px-5">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground"><Factory className="size-5" /></span>
            <div><p className="text-sm font-bold tracking-tight text-foreground">Üretim Yönetimi</p><p className="text-[10px] text-muted-foreground">Üretim çalışma alanı</p></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-2 text-[11px] font-medium text-muted-foreground">
              <CalendarClock className="size-3.5 text-primary" />{currentDate}
            </span>
            <button
              type="button"
              onClick={() => setIsDark((dark) => !dark)}
              className="grid size-9 place-items-center rounded-lg border border-border bg-card text-foreground transition hover:bg-accent"
              aria-label={isDark ? 'Açık temaya geç' : 'Koyu temaya geç'}
              title={isDark ? 'Açık tema' : 'Koyu tema'}
              data-testid="button-toggle-theme"
            >
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
            <a href="/orders" className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3.5 text-[11px] font-semibold text-primary-foreground transition hover:opacity-90" data-testid="link-dashboard-orders">
              <ClipboardList className="size-3.5" /> Siparişleri incele <ArrowUpRight className="size-3.5" />
            </a>
          </div>
        </header>

        <section className="flex flex-wrap items-end justify-between gap-3 px-1">
          <div><p className="eyebrow">OPERASYON ÖZETİ</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Günün üretim görünümü</h1><p className="mt-1 text-xs text-muted-foreground">Sipariş, üretim planı ve mevcut stok için tek bakış.</p></div>
          <a href="/planning" className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary" data-testid="link-dashboard-planning">Planlamayı aç <ArrowUpRight className="size-3.5" /></a>
        </section>

        {showWorkspaceLinks ? (
          <section className="workspace-switcher" aria-label="Çalışma alanları">
            <div className="workspace-switcher-heading">
              <div>
                <p className="workspace-switcher-eyebrow">BAĞLANTILI ÇALIŞMA ALANLARI</p>
                <h2>İhtiyacınız olan alana geçin</h2>
              </div>
              <span className="workspace-integrity"><span /> Tek sistem · ortak iş akışı</span>
            </div>
            <div className="workspace-grid">
              {workspaceLinks.map(({ href, number, title, subtitle, detail, Icon, accent, surface }) => (
                <a
                  key={href}
                  href={href}
                  className={`workspace-card ${surface}`}
                  style={{ '--workspace-accent': accent } as CSSProperties}
                  aria-label={`${title}: ${subtitle}`}
                  data-testid={`workspace-link-${number}`}
                >
                  <div className="workspace-card-top"><span>{number} / ÇALIŞMA ALANI</span><ArrowUpRight className="workspace-card-arrow" size={18} /></div>
                  <span className="workspace-card-icon"><Icon size={22} strokeWidth={1.8} /></span>
                  <span className="workspace-card-title">{title}</span>
                  <span className="workspace-card-subtitle">{subtitle}</span>
                  <span className="workspace-card-foot">{detail}<span aria-hidden="true">→</span></span>
                </a>
              ))}
            </div>
          </section>
        ) : null}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Operasyon göstergeleri">
          {metricTiles.map(({ label, value, caption, color, href, Icon }) => (
            <a href={href} key={label} className="group relative overflow-hidden rounded-xl border border-border bg-card p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-primary/50" data-testid={`card-stat-${label}`}>
              <span className="absolute -bottom-7 -right-6 size-20 rounded-full bg-muted" />
              <div className="relative flex items-center justify-between gap-2"><p className="text-[11px] font-semibold text-muted-foreground">{label}</p><span style={{ color }}><Icon className="size-4" /></span></div>
              <p className="relative mt-3 font-serif text-3xl font-semibold tracking-tight" style={{ color }}>{value}</p>
              <div className="relative mt-2 flex items-center justify-between"><p className="text-[10px] text-muted-foreground">{caption}</p><ArrowUpRight className="size-3.5 text-muted-foreground opacity-0 transition group-hover:opacity-100" /></div>
            </a>
          ))}
        </section>

        <section className="overflow-hidden rounded-lg border border-[#efd4c6] bg-card shadow-sm">
          <div className="grid md:grid-cols-[220px_minmax(0,1fr)]">
            <div className="flex flex-col justify-center border-b border-[#f3dfd4] bg-gradient-to-br from-[#fff1e9] to-[#fffaf6] p-4 md:border-b-0 md:border-r">
              <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#9c5b43]">Öncelikli takip</p><h2 className="mt-1 text-lg font-semibold leading-tight text-[#172f3b]">Geciken siparişler</h2><p className="mt-1 text-[10px] text-[#9c5b43]">2 sipariş termin tarihini geçti</p>
            </div>
            <div className="grid sm:grid-cols-2">
              <a href="/orders/318" className="flex min-w-0 flex-col justify-center gap-2 p-4 transition hover:bg-[#fffaf6]" data-testid="dashboard-overdue-order-318">
                <div className="flex items-center justify-between gap-2"><span className="truncate text-[11px] font-bold text-[#213b42]">SİP-2026-0318</span><span className="shrink-0 rounded-full bg-[#ffebe2] px-2 py-1 text-[9px] font-bold text-[#9c452e]">2 gün gecikme</span></div>
                <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground"><span className="truncate">Marmara Makina · Paslanmaz gövde</span><span className="shrink-0">12 Haz</span></div>
              </a>
              <a href="/orders/311" className="flex min-w-0 flex-col justify-center gap-2 border-t border-[#e0e7e2] p-4 transition hover:bg-[#fffaf6] sm:border-l sm:border-t-0" data-testid="dashboard-overdue-order-311">
                <div className="flex items-center justify-between gap-2"><span className="truncate text-[11px] font-bold text-[#213b42]">SİP-2026-0311</span><span className="shrink-0 rounded-full bg-[#ffebe2] px-2 py-1 text-[9px] font-bold text-[#9c452e]">1 gün gecikme</span></div>
                <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground"><span className="truncate">Eksen Endüstri · Bağlantı flanşı</span><span className="shrink-0">13 Haz</span></div>
              </a>
            </div>
          </div>
        </section>

        <section className="overflow-hidden rounded-lg border border-border bg-card shadow-sm" data-testid="panel-dashboard-stock">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#edf0eb] px-4 py-3.5">
            <div><div className="flex items-center gap-2"><h2 className="text-sm font-semibold tracking-tight text-[#172f3b]">Minimum seviyedeki stoklar</h2><span className="rounded-full bg-[#fff0e8] px-2 py-0.5 text-[9px] font-bold text-[#9c5b43]" data-testid="text-stock-alert-count">2</span></div><p className="mt-1 text-[10px] text-muted-foreground">Gerçek depo bakiyesi · minimumu sıfırdan büyük ve bakiye eşiğe eşit / altında</p></div>
            <a href="/stock" className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary" data-testid="link-dashboard-stock">Stokları aç <ArrowUpRight className="size-3" /></a>
          </div>
          <div className="divide-y divide-[#edf0eb]">
            {[
              { name: 'Rulman 6204 ZZ', code: 'STK-00048 · Ana Depo', balance: '8 adet', minimum: '12 adet', state: 'Minimumun altında' },
              { name: 'Paslanmaz sac 2 mm', code: 'STK-00112 · Hammadde Deposu', balance: '34 kg', minimum: '40 kg', state: 'Minimumun altında' },
            ].map((item) => (
              <div key={item.code} className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(120px,.8fr)_minmax(120px,.8fr)_auto] sm:items-center">
                <div className="min-w-0"><p className="truncate text-[11px] font-semibold text-[#213b42]">{item.name}</p><p className="mt-0.5 text-[9px] text-muted-foreground">{item.code}</p></div>
                <p className="text-[10px] text-muted-foreground">Bakiye <strong className="ml-1 font-semibold text-[#213b42]">{item.balance}</strong></p>
                <p className="text-[10px] text-muted-foreground">Minimum <strong className="ml-1 font-semibold text-[#213b42]">{item.minimum}</strong></p>
                <span className="w-fit rounded-full bg-[#fff0e8] px-2 py-1 text-[9px] font-bold text-[#9c452e]">{item.state}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="grid gap-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,.85fr)]">
          <section className="overflow-hidden rounded-lg border border-border bg-card shadow-sm">
            <div className="flex items-center justify-between border-b border-[#edf0eb] px-4 py-3.5"><div><h2 className="text-sm font-semibold tracking-tight text-[#172f3b]">Haftalık üretim</h2><p className="mt-1 text-[10px] text-muted-foreground">Planlanan ve üretilen adet karşılaştırması</p></div><TrendingUp className="size-4 text-[#187b70]" /></div>
            <div className="p-4">
              <p className="mb-3 text-[10px] text-muted-foreground">Tamamlanan miktar, iş emirlerindeki ilerleme yüzdesinden tahmin edilir; gerçekleşen üretim kaydı değildir.</p>
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><p className="font-serif text-2xl font-semibold tracking-tight text-[#172f3b]">483<span className="ml-1 text-xs font-medium text-muted-foreground">tahmini / 549 planlanan adet</span></p><p className="flex items-center gap-1 text-[10px] text-[#95543f]"><TrendingUp className="size-3.5" />66 adet tahmini fark</p></div>
              <div className="flex h-40 items-end gap-2 border-b border-[#e0e7e2] bg-[repeating-linear-gradient(to_bottom,transparent_0,transparent_38px,#edf1ed_39px)] sm:gap-3" role="img" aria-label="Haftalık iş emri ilerleme tahmini: 483 adet tahmini tamamlanmış, 549 adet planlanmış" data-testid="chart-weekly-production">
                {weeklyProduction.map((item) => <div key={item.day} className="flex h-full flex-1 flex-col items-center justify-end gap-2"><div className="flex h-[calc(100%-22px)] w-full items-end justify-center gap-1"><span className="w-2/5 max-w-6 rounded-t bg-[#d8e3dd] transition-[height] duration-300" style={{ height: `${item.planned / maxBar * 100}%` }} /><span className="w-2/5 max-w-6 rounded-t bg-[#218c7b] transition-[height] duration-300" style={{ height: `${item.produced / maxBar * 100}%` }} /></div><span className="pb-2 text-[9px] text-muted-foreground">{item.day}</span></div>)}
              </div>
              <div className="mt-3 flex flex-wrap gap-4 text-[10px] text-muted-foreground"><span className="flex items-center gap-1.5"><i className="size-2 rounded-sm bg-[#d8e3dd]" /> Planlanan</span><span className="flex items-center gap-1.5"><i className="size-2 rounded-sm bg-[#218c7b]" /> İlerlemeye göre tahmini tamamlanan</span></div>
            </div>
          </section>
          <section className="overflow-hidden rounded-lg border border-border bg-card shadow-sm">
            <div className="flex items-center justify-between border-b border-[#edf0eb] px-4 py-3.5"><div><h2 className="text-sm font-semibold tracking-tight text-[#172f3b]">Son hareketler</h2><p className="mt-1 text-[10px] text-muted-foreground">Erişim kapsamındaki sipariş ve iş emri akışı</p></div><Clock3 className="size-4 text-[#62817c]" /></div>
            <div className="divide-y divide-[#edf0eb] px-4">
              {activities.map(({ icon: Icon, title, details, time }) => <div className="grid grid-cols-[28px_minmax(0,1fr)_auto] gap-2.5 py-3" key={title}><span className="grid size-7 place-items-center rounded-lg bg-[#e1f1eb] text-[#187b70]"><Icon className="size-3.5" /></span><div className="min-w-0"><p className="truncate text-[11px] font-semibold">{title}</p><p className="mt-0.5 truncate text-[10px] text-muted-foreground">{details}</p></div><time className="pt-0.5 text-[9px] text-muted-foreground">{time}</time></div>)}
            </div>
          </section>
        </section>

        <section className="overflow-hidden rounded-lg border border-border bg-card shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#edf0eb] px-4 py-3.5"><div><h2 className="text-sm font-semibold tracking-tight text-[#172f3b]">Açık iş emirleri</h2><p className="mt-1 text-[10px] text-muted-foreground">İş emri durumu ve atanmış istasyon · fiziksel makine durumu değildir</p></div><a href="/work-orders" className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary" data-testid="link-dashboard-work-orders">Tüm iş emirleri <ArrowUpRight className="size-3" /></a></div>
          <div className="grid gap-px bg-[#edf0eb] sm:grid-cols-2 xl:grid-cols-3">
            {workOrders.map((workOrder) => <a href="/work-orders" key={workOrder.number} className="bg-card p-3.5 transition hover:bg-[#fbfcf9]" data-testid={`dashboard-work-order-${workOrder.number}`}><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-[10px] font-bold text-[#536a67]">{workOrder.number}</p><p className="mt-1 truncate text-xs font-semibold">{workOrder.product}</p></div><span className={`shrink-0 rounded-full px-2 py-1 text-[9px] font-semibold ${workOrder.tone}`}>{workOrder.status}</span></div><div className="mt-2 flex justify-between gap-2 text-[10px] text-muted-foreground"><span className="truncate">{workOrder.station}</span><span className="shrink-0">{workOrder.progress}%</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#e7ece8]"><div className="h-full rounded-full bg-[#218c7b] transition-[width]" style={{ width: `${workOrder.progress}%` }} /></div></a>)}
          </div>
        </section>

        <section className="flex flex-wrap items-start gap-3 rounded-lg border border-dashed border-border bg-[#f8faf7] p-3.5" data-testid="panel-dashboard-measurement-scope">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#8c7a4a]" /><div><p className="text-[11px] font-semibold text-[#344d4c]">Ölçüm kapsamı</p><p className="mt-1 text-[10px] leading-5 text-muted-foreground">Bu özet sipariş, iş emri, haftalık plan/üretim ve yetkiniz varsa stok bakiyesi verilerini kullanır. OEE, duruş nedenleri, fire oranı, bakım takvimi ve vardiya karşılaştırması sistemde ölçülmediğinden burada gösterilmez.</p></div>
        </section>
      </div>
    </div>
  );
}
