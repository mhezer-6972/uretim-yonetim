import "./_group.css";
import { ArrowUpRight, ClipboardList, Clock3, TrendingUp } from "lucide-react";

const production = [
  { day: "Pzt", planned: 36, produced: 28 },
  { day: "Sal", planned: 44, produced: 35 },
  { day: "Çar", planned: 30, produced: 25 },
  { day: "Per", planned: 48, produced: 40 },
  { day: "Cum", planned: 42, produced: 31 },
  { day: "Cmt", planned: 24, produced: 20 },
  { day: "Paz", planned: 12, produced: 9 },
];
const activity = [
  ["Sipariş güncellendi", "Sipariş #SP-2026-0318 · termin tarihi değişti", "10:42"],
  ["İş emri üretime alındı", "İE-2026-0142 · Montaj", "09:18"],
  ["Yeni sipariş oluşturuldu", "Müşteri A · 120 adet", "Dün 16:35"],
  ["İş emri tamamlandı", "İE-2026-0139 · Paketleme", "Dün 14:12"],
];
const maximum = 48;

export function CurrentDashboard() {
  return (
    <main className="min-h-screen bg-background p-5 text-foreground sm:p-7">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-serif text-sm font-bold text-[#18324c]">Dashboard</h1>
            <span className="text-[10px] text-muted-foreground">Üretim ve ticari görünüm</span>
          </div>
          <p className="mt-1 text-[10px] font-medium text-slate-400">Operasyon özeti</p>
        </div>
        <button className="mock-button"><ClipboardList size={15} /> Siparişlere git</button>
      </header>

      <section className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Aktif sipariş", "17", "Takipteki siparişler", "text-sky-700"],
          ["Geciken sipariş", "2", "Aksiyon bekliyor", "text-red-600"],
          ["Açık iş emri", "8", "Üretim hattında", "text-amber-600"],
          ["Bu ay tamamlanan", "12", "Tamamlanan iş emri", "text-emerald-700"],
        ].map(([label, value, caption, color]) => (
          <article key={label} className="group rounded-lg border border-border bg-card p-3 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-muted-foreground">{label}</p>
              <ArrowUpRight size={14} className="text-muted-foreground" />
            </div>
            <p className={`mt-2 text-2xl font-bold ${color}`}>{value}</p>
            <p className="mt-0.5 text-[10px] text-muted-foreground">{caption}</p>
          </article>
        ))}
      </section>

      <div className="mt-3 grid gap-3 xl:grid-cols-[1.25fr_1fr]">
        <section className="legacy-panel">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div>
              <h2 className="text-xs font-bold text-[#18324c]">Üretim ritmi</h2>
              <p className="mt-0.5 text-[10px] text-muted-foreground">Haftalık plan / gerçekleşen</p>
            </div>
            <TrendingUp size={16} className="text-sky-600" />
          </div>
          <div className="p-4">
            <div className="flex h-48 items-end gap-2">
              {production.map((item) => (
                <div key={item.day} className="flex flex-1 flex-col items-center gap-1.5">
                  <div className="flex h-36 w-full items-end justify-center gap-1">
                    <div className="w-2/5 rounded-t bg-slate-200" style={{ height: `${item.planned / maximum * 100}%` }} />
                    <div className="w-2/5 rounded-t bg-sky-500" style={{ height: `${item.produced / maximum * 100}%` }} />
                  </div>
                  <span className="text-[10px] text-muted-foreground">{item.day}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 flex gap-4 border-t border-border pt-3 text-[10px] text-muted-foreground">
              <span className="flex items-center gap-1.5"><i className="size-2 rounded-sm bg-slate-200" /> Planlanan</span>
              <span className="flex items-center gap-1.5"><i className="size-2 rounded-sm bg-sky-500" /> Üretilen</span>
            </div>
          </div>
        </section>

        <section className="legacy-panel">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div>
              <h2 className="text-xs font-bold text-[#18324c]">Son hareketler</h2>
              <p className="mt-0.5 text-[10px] text-muted-foreground">Sipariş ve iş emri akışı</p>
            </div>
            <Clock3 size={16} className="text-sky-600" />
          </div>
          <div className="divide-y divide-border">
            {activity.map(([title, details, time]) => (
              <article className="flex gap-2.5 px-4 py-3" key={title}>
                <span className="mt-1 size-1.5 shrink-0 rounded-full bg-sky-500" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold">{title}</p>
                  <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{details}</p>
                  <p className="mt-1 text-[9px] text-muted-foreground">{time}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>

      <section className="legacy-panel mt-3 grid-lines overflow-hidden">
        <div className="flex items-center justify-between gap-4 p-4">
          <div>
            <p className="text-[9px] font-bold uppercase tracking-[.16em] text-sky-700">Üretim Yönetimi</p>
            <h2 className="mt-1 text-sm font-bold text-[#18324c]">Siparişten iş emrine uzanan akışı tek yerde tutun.</h2>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">Planı aç <ArrowUpRight size={13} /></span>
        </div>
      </section>
    </main>
  );
}
