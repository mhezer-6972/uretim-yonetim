import "./_group.css";
import { useMemo, useState } from "react";
import type { CSSProperties } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  Clock3,
  Factory,
  PackageCheck,
  X,
} from "lucide-react";

const weeklyProduction = [
  { day: "Pzt", planned: 36, produced: 28 },
  { day: "Sal", planned: 44, produced: 35 },
  { day: "Çar", planned: 30, produced: 25 },
  { day: "Per", planned: 48, produced: 40 },
  { day: "Cum", planned: 42, produced: 31 },
  { day: "Cmt", planned: 24, produced: 20 },
  { day: "Paz", planned: 12, produced: 9 },
];

const overdueOrders = [
  { code: "SP-2026-0312", customer: "Müşteri A", area: "Kaynak", delay: "3 gün gecikme" },
  { code: "SP-2026-0318", customer: "Müşteri B", area: "Montaj", delay: "1 gün gecikme" },
];

const recentActivity = [
  { title: "Sipariş güncellendi", detail: "SP-2026-0318 · termin tarihi değişti", time: "10:42", icon: ClipboardList },
  { title: "İş emri üretime alındı", detail: "İE-2026-0142 · Montaj", time: "09:18", icon: Factory },
  { title: "Yeni sipariş oluşturuldu", detail: "Müşteri A · 120 adet", time: "Dün, 16:35", icon: ArrowUpRight },
  { title: "İş emri tamamlandı", detail: "İE-2026-0139 · Paketleme", time: "Dün, 14:12", icon: PackageCheck },
];

export function DashboardRedesign() {
  const [ordersOpen, setOrdersOpen] = useState(false);
  const totalPlanned = useMemo(() => weeklyProduction.reduce((sum, item) => sum + item.planned, 0), []);
  const totalProduced = useMemo(() => weeklyProduction.reduce((sum, item) => sum + item.produced, 0), []);
  const maxValue = Math.max(...weeklyProduction.map((item) => item.planned));

  return (
    <main className="mdx-shell">
      <style>{`
        .mdx-shell {
          --mdx-ink: #172f3b; --mdx-muted: #6e7d80; --mdx-line: #e0e7e2;
          --mdx-paper: #f5f7f2; --mdx-card: #fffefa; --mdx-teal: #187b70;
          --mdx-teal-soft: #e1f1eb; --mdx-warn: #b45434; --mdx-warn-soft: #fff0e8;
          min-height: 100dvh; padding: clamp(18px, 3.5vw, 46px);
          color: var(--mdx-ink); background:
            radial-gradient(ellipse at 95% 0%, rgba(218,238,228,.68), transparent 35%),
            var(--mdx-paper);
          font-family: var(--app-font-sans); font-size: 13px;
        }
        .mdx-shell * { box-sizing: border-box; }
        .mdx-wrap { width: min(1180px, 100%); margin: 0 auto; }
        .mdx-topline { display:flex; align-items:center; justify-content:space-between; gap:18px; margin-bottom:28px; }
        .mdx-brand { display:flex; align-items:center; gap:11px; }
        .mdx-mark { display:grid; place-items:center; width:38px; height:38px; border-radius:12px; color:#fff; background:var(--mdx-ink); }
        .mdx-brand-name { font:700 14px var(--app-font-serif); letter-spacing:-.035em; }
        .mdx-brand-sub { color:var(--mdx-muted); font-size:11px; margin-top:2px; }
        .mdx-tenant { display:flex; align-items:center; gap:8px; border:1px solid var(--mdx-line); border-radius:999px; padding:8px 12px; background:rgba(255,254,250,.76); color:#42565b; font-size:11px; }
        .mdx-tenant-dot { width:7px; height:7px; border-radius:50%; background:#369b73; box-shadow:0 0 0 3px #e3f3e8; }
        .mdx-heading { display:flex; justify-content:space-between; align-items:flex-end; gap:18px; margin-bottom:22px; }
        .mdx-kicker { color:var(--mdx-teal); font-size:10px; font-weight:700; letter-spacing:.15em; text-transform:uppercase; }
        .mdx-title { margin:7px 0 4px; font:600 clamp(26px, 4vw, 36px)/1.05 var(--app-font-serif); letter-spacing:-.055em; }
        .mdx-subtitle { margin:0; color:var(--mdx-muted); font-size:12px; }
        .mdx-sample { display:flex; align-items:center; gap:7px; padding:8px 11px; color:#536a67; border:1px solid #dce8df; border-radius:8px; background:#edf5ee; font-size:10px; white-space:nowrap; }
        .mdx-stats { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; margin-bottom:14px; }
        .mdx-stat { position:relative; overflow:hidden; min-height:125px; padding:17px 18px; border:1px solid var(--mdx-line); border-radius:13px; background:var(--mdx-card); box-shadow:0 2px 9px rgba(21,51,47,.035); }
        .mdx-stat::after { content:""; position:absolute; width:68px; height:68px; border-radius:50%; right:-23px; bottom:-28px; background:var(--mdx-stat-wash,#eaf3ed); }
        .mdx-stat-label { color:var(--mdx-muted); font-size:11px; font-weight:600; }
        .mdx-stat-value { margin-top:12px; font:600 34px/.95 var(--app-font-serif); letter-spacing:-.06em; }
        .mdx-stat-note { position:relative; z-index:1; display:flex; align-items:center; gap:5px; margin-top:10px; color:#7c8988; font-size:10px; }
        .mdx-priority { display:grid; grid-template-columns:minmax(180px,.8fr) 1.7fr; align-items:stretch; overflow:hidden; margin-bottom:14px; border:1px solid #efd4c6; border-radius:13px; background:var(--mdx-card); }
        .mdx-priority-title { display:flex; flex-direction:column; justify-content:center; padding:18px 20px; background:linear-gradient(110deg,#fff1e9,#fff9f3); border-right:1px solid #f3dfd4; }
        .mdx-priority-caption { color:#9c5b43; font-size:10px; font-weight:700; letter-spacing:.11em; text-transform:uppercase; }
        .mdx-priority-heading { margin:7px 0 0; font:600 20px/1.05 var(--app-font-serif); letter-spacing:-.04em; }
        .mdx-priority-heading span { color:var(--mdx-warn); }
        .mdx-order-list { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); }
        .mdx-order { display:flex; flex-direction:column; justify-content:center; gap:7px; padding:15px 18px; min-width:0; }
        .mdx-order + .mdx-order { border-left:1px solid var(--mdx-line); }
        .mdx-order-top { display:flex; align-items:center; justify-content:space-between; gap:9px; }
        .mdx-order-code { font:700 11px var(--app-font-sans); letter-spacing:.01em; }
        .mdx-delay { padding:4px 7px; border-radius:999px; color:#9c452e; background:#ffebe2; font-size:9px; font-weight:700; white-space:nowrap; }
        .mdx-order-bottom { display:flex; align-items:center; justify-content:space-between; gap:8px; color:var(--mdx-muted); font-size:10px; }
        .mdx-content-grid { display:grid; grid-template-columns:minmax(0,1.28fr) minmax(300px,.82fr); gap:14px; }
        .mdx-panel { border:1px solid var(--mdx-line); border-radius:13px; background:var(--mdx-card); box-shadow:0 2px 9px rgba(21,51,47,.035); }
        .mdx-panel-head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; padding:17px 19px 13px; border-bottom:1px solid #edf0eb; }
        .mdx-panel-title { margin:0; font:600 16px var(--app-font-serif); letter-spacing:-.035em; }
        .mdx-panel-caption { margin:4px 0 0; color:var(--mdx-muted); font-size:10px; }
        .mdx-period { display:inline-flex; align-items:center; gap:6px; padding:6px 8px; color:#566b6c; border:1px solid var(--mdx-line); border-radius:7px; font-size:10px; }
        .mdx-chart-body { padding:18px 19px 14px; }
        .mdx-total-row { display:flex; align-items:flex-end; justify-content:space-between; gap:10px; margin-bottom:18px; }
        .mdx-total { font:600 27px/.95 var(--app-font-serif); letter-spacing:-.05em; }
        .mdx-total small { color:var(--mdx-muted); font:500 10px var(--app-font-sans); letter-spacing:0; }
        .mdx-variance { display:flex; align-items:center; gap:5px; color:#95543f; font-size:10px; }
        .mdx-chart { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:clamp(6px,2vw,18px); height:155px; align-items:end; border-bottom:1px solid var(--mdx-line); background:repeating-linear-gradient(to bottom,transparent 0,transparent 37px,#edf1ed 38px); }
        .mdx-bar-group { display:flex; height:100%; flex-direction:column; justify-content:flex-end; align-items:center; gap:8px; }
        .mdx-bars { height:125px; width:min(100%,54px); display:flex; align-items:flex-end; justify-content:center; gap:4px; }
        .mdx-bar { width:38%; min-width:8px; border-radius:4px 4px 1px 1px; transition:height .45s ease; }
        .mdx-bar-plan { background:#d8e3dd; }
        .mdx-bar-made { background:#218c7b; }
        .mdx-day { padding-bottom:8px; color:#768482; font-size:9px; }
        .mdx-legend { display:flex; align-items:center; gap:17px; padding-top:12px; color:var(--mdx-muted); font-size:9px; }
        .mdx-legend span { display:inline-flex; align-items:center; gap:6px; }
        .mdx-legend i { width:8px; height:8px; border-radius:2px; }
        .mdx-activity { padding:2px 18px 7px; }
        .mdx-event { display:grid; grid-template-columns:29px minmax(0,1fr) auto; align-items:start; gap:10px; padding:13px 0; border-bottom:1px solid #edf0eb; }
        .mdx-event:last-child { border-bottom:0; }
        .mdx-event-icon { display:grid; place-items:center; width:28px; height:28px; border-radius:8px; color:var(--mdx-teal); background:var(--mdx-teal-soft); }
        .mdx-event-title { margin:1px 0 3px; font-size:11px; font-weight:700; }
        .mdx-event-detail { color:var(--mdx-muted); font-size:10px; line-height:1.4; }
        .mdx-event-time { padding-top:3px; color:#899492; font-size:9px; white-space:nowrap; }
        .mdx-footnote { display:flex; justify-content:space-between; gap:12px; margin-top:15px; color:#82908d; font-size:9px; }
        .mdx-text-button { display:inline-flex; align-items:center; gap:7px; padding:8px 11px; border:0; border-radius:8px; color:#fff; background:var(--mdx-ink); font:600 10px var(--app-font-sans); cursor:pointer; }
        .mdx-text-button:hover { background:#285160; }
        .mdx-text-button:focus-visible, .mdx-modal-close:focus-visible { outline:3px solid #8cc7b4; outline-offset:2px; }
        .mdx-modal-backdrop { position:fixed; inset:0; z-index:20; display:grid; place-items:center; padding:18px; background:rgba(15,34,39,.44); }
        .mdx-modal { width:min(520px,100%); border:1px solid var(--mdx-line); border-radius:15px; background:var(--mdx-card); box-shadow:0 22px 70px rgba(12,33,36,.23); }
        .mdx-modal-head { display:flex; justify-content:space-between; align-items:center; padding:17px 19px; border-bottom:1px solid var(--mdx-line); }
        .mdx-modal-head h2 { margin:0; font:600 17px var(--app-font-serif); }
        .mdx-modal-close { display:grid; place-items:center; width:30px; height:30px; border:0; border-radius:7px; color:var(--mdx-muted); background:transparent; cursor:pointer; }
        .mdx-modal-list { padding:5px 19px 13px; }
        .mdx-modal-row { display:flex; justify-content:space-between; gap:12px; padding:12px 0; border-bottom:1px solid #edf0eb; font-size:11px; }
        .mdx-modal-row:last-child { border:0; }
        @media (max-width: 850px) {
          .mdx-stats { grid-template-columns:repeat(2,minmax(0,1fr)); }
          .mdx-content-grid { grid-template-columns:1fr; }
        }
        @media (max-width: 560px) {
          .mdx-shell { padding:17px 14px 25px; }
          .mdx-topline { margin-bottom:22px; }
          .mdx-tenant { font-size:0; padding:9px; }
          .mdx-tenant-dot { margin:0 2px; }
          .mdx-heading { display:block; }
          .mdx-sample { width:max-content; margin-top:13px; }
          .mdx-stats { gap:8px; }
          .mdx-stat { min-height:111px; padding:13px; }
          .mdx-stat-value { font-size:30px; }
          .mdx-priority { grid-template-columns:1fr; }
          .mdx-priority-title { padding:13px 16px; border-right:0; border-bottom:1px solid #f3dfd4; }
          .mdx-priority-heading { font-size:18px; }
          .mdx-order-list { grid-template-columns:1fr; }
          .mdx-order + .mdx-order { border-left:0; border-top:1px solid var(--mdx-line); }
          .mdx-panel-head { padding:15px 14px 12px; }
          .mdx-chart-body { padding:15px 13px 12px; }
          .mdx-chart { gap:4px; height:137px; }
          .mdx-bars { height:108px; }
          .mdx-day { font-size:8px; }
          .mdx-activity { padding:2px 14px 7px; }
          .mdx-footnote { display:block; line-height:1.5; }
        }
        @media (prefers-reduced-motion: reduce) { .mdx-bar { transition:none; } }
      `}</style>
      <div className="mdx-wrap">
        <div className="mdx-topline">
          <div className="mdx-brand">
            <span className="mdx-mark"><Factory size={18} strokeWidth={1.8} /></span>
            <div><div className="mdx-brand-name">Üretim Yönetimi</div><div className="mdx-brand-sub">Üretim çalışma alanı</div></div>
          </div>
          <div className="mdx-tenant"><span className="mdx-tenant-dot" /> Örnek işletme <ChevronDown size={12} /></div>
        </div>

        <header className="mdx-heading">
          <div>
            <div className="mdx-kicker">Operasyon özeti</div>
            <h1 className="mdx-title">Günün üretim görünümü</h1>
            <p className="mdx-subtitle">Siparişlerden iş emirlerine, vardiyanın kısa özeti.</p>
          </div>
          <div className="mdx-sample"><CalendarDays size={13} /> Temsili kayıtlarla önizleme</div>
        </header>

        <section className="mdx-stats" aria-label="Operasyon göstergeleri">
          {[
            { label: "Aktif sipariş", value: "17", note: "Takipteki siparişler", color: "#176f72", wash: "#e8f3ee", icon: ClipboardList },
            { label: "Geciken sipariş", value: "2", note: "Termin tarihi geçmiş", color: "#b45434", wash: "#fff0e8", icon: Clock3 },
            { label: "Açık iş emri", value: "8", note: "Devam eden iş emirleri", color: "#9a6b21", wash: "#f8f0df", icon: Factory },
            { label: "Bu ay tamamlanan", value: "12", note: "Tamamlanan iş emirleri", color: "#34785c", wash: "#e9f3e9", icon: PackageCheck },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <article key={item.label} className="mdx-stat" style={{ "--mdx-stat-wash": item.wash } as CSSProperties}>
                <div className="mdx-stat-label">{item.label}</div>
                <div className="mdx-stat-value" style={{ color: item.color }}>{item.value}</div>
                <div className="mdx-stat-note"><Icon size={12} /> {item.note}</div>
              </article>
            );
          })}
        </section>

        <section className="mdx-priority" aria-labelledby="mdx-overdue-title">
          <div className="mdx-priority-title">
            <div className="mdx-priority-caption">Öncelikli takip</div>
            <h2 className="mdx-priority-heading" id="mdx-overdue-title"><span>2 sipariş</span><br />gecikmiş durumda</h2>
          </div>
          <div className="mdx-order-list">
            {overdueOrders.map((order) => (
              <article className="mdx-order" key={order.code}>
                <div className="mdx-order-top"><span className="mdx-order-code">{order.code}</span><span className="mdx-delay">{order.delay}</span></div>
                <div className="mdx-order-bottom"><span>{order.customer}</span><span>{order.area}</span></div>
              </article>
            ))}
          </div>
        </section>

        <div className="mdx-content-grid">
          <section className="mdx-panel" aria-labelledby="mdx-production-title">
            <header className="mdx-panel-head">
              <div><h2 className="mdx-panel-title" id="mdx-production-title">Haftalık üretim</h2><p className="mdx-panel-caption">Planlanan ve üretilen adet karşılaştırması</p></div>
              <span className="mdx-period"><CalendarDays size={12} /> Bu hafta</span>
            </header>
            <div className="mdx-chart-body">
              <div className="mdx-total-row">
                <div className="mdx-total">{totalProduced}<small> / {totalPlanned} adet</small></div>
                <div className="mdx-variance"><ArrowDownRight size={13} /> {totalPlanned - totalProduced} adet plan farkı</div>
              </div>
              <div className="mdx-chart" role="img" aria-label={`Haftalık üretim: ${totalProduced} adet üretildi, ${totalPlanned} adet planlandı`}>
                {weeklyProduction.map((item) => (
                  <div className="mdx-bar-group" key={item.day}>
                    <div className="mdx-bars">
                      <div className="mdx-bar mdx-bar-plan" title={`Planlanan ${item.planned}`} style={{ height: `${item.planned / maxValue * 100}%` }} />
                      <div className="mdx-bar mdx-bar-made" title={`Üretilen ${item.produced}`} style={{ height: `${item.produced / maxValue * 100}%` }} />
                    </div>
                    <span className="mdx-day">{item.day}</span>
                  </div>
                ))}
              </div>
              <div className="mdx-legend"><span><i style={{ background: "#d8e3dd" }} /> Planlanan</span><span><i style={{ background: "#218c7b" }} /> Üretilen</span></div>
            </div>
          </section>

          <section className="mdx-panel" aria-labelledby="mdx-activity-title">
            <header className="mdx-panel-head">
              <div><h2 className="mdx-panel-title" id="mdx-activity-title">Son hareketler</h2><p className="mdx-panel-caption">Sipariş ve iş emri akışı</p></div>
              <Clock3 size={16} color="#62817c" />
            </header>
            <div className="mdx-activity">
              {recentActivity.map((event) => {
                const Icon = event.icon;
                return <article className="mdx-event" key={`${event.title}-${event.time}`}>
                  <span className="mdx-event-icon"><Icon size={14} /></span>
                  <div><p className="mdx-event-title">{event.title}</p><div className="mdx-event-detail">{event.detail}</div></div>
                  <time className="mdx-event-time">{event.time}</time>
                </article>;
              })}
            </div>
          </section>
        </div>
        <footer className="mdx-footnote"><span>Gösterilen kayıtlar tasarım önizlemesi için temsili olarak hazırlanmıştır.</span><button className="mdx-text-button" onClick={() => setOrdersOpen(true)}>Sipariş kayıtlarını incele <ArrowRight size={13} /></button></footer>
      </div>

      {ordersOpen && <div className="mdx-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOrdersOpen(false); }}>
        <section className="mdx-modal" role="dialog" aria-modal="true" aria-labelledby="mdx-modal-title">
          <header className="mdx-modal-head"><h2 id="mdx-modal-title">Öncelikli siparişler</h2><button className="mdx-modal-close" aria-label="Pencereyi kapat" onClick={() => setOrdersOpen(false)}><X size={17} /></button></header>
          <div className="mdx-modal-list">{overdueOrders.map((order) => <div className="mdx-modal-row" key={order.code}><span><strong>{order.code}</strong><br /><span style={{ color: "#6e7d80" }}>{order.customer} · {order.area}</span></span><span style={{ color: "#9c452e", whiteSpace: "nowrap" }}>{order.delay}</span></div>)}</div>
        </section>
      </div>}
    </main>
  );
}
