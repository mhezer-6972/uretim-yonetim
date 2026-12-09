import "./_group.css";
import { Pencil, Plus, Trash2 } from "lucide-react";

const stations = [
  { code: "LAM-01", name: "Laminasyon Makinesi", description: "Bobin laminasyon operasyonları", active: true },
  { code: "MON-01", name: "Manuel Montaj Masası 1", description: "Manuel montaj ve plaka hazırlığı", active: true },
  { code: "KES-01", name: "Kesim İstasyonu", description: "Hammadde kesim operasyonları", active: true },
  { code: "PAK-01", name: "Paketleme İstasyonu", description: "Ürün paketleme ve etiketleme", active: false },
];

export function CurrentStations() {
  return (
    <main className="min-h-screen bg-background p-5 text-foreground sm:p-7">
      <section className="legacy-panel overflow-hidden">
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h1 className="text-sm font-bold text-[#18324c]">Makine ve istasyonlar</h1>
            <p className="mt-1 text-[10px] text-muted-foreground">Reçete operasyonları aktif istasyonlara bağlanır.</p>
          </div>
          <button className="mock-button"><Plus size={14} /> İstasyon ekle</button>
        </header>
        <div className="divide-y divide-border">
          {stations.map((station) => (
            <article key={station.code} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <span className="rounded bg-slate-100 px-2 py-1 font-mono text-[10px] font-bold text-slate-700">{station.code}</span>
                <div>
                  <p className="text-xs font-semibold">{station.name}</p>
                  <p className="text-[10px] text-muted-foreground">{station.description}</p>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[9px] font-semibold ${station.active ? "bg-sky-100 text-sky-800" : "bg-slate-100 text-slate-600"}`}>
                  {station.active ? "Aktif" : "Pasif"}
                </span>
              </div>
              <div className="flex gap-1">
                <button className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[10px]"><Pencil size={12} /> Düzenle</button>
                <button className="grid size-7 place-items-center rounded text-slate-500 hover:text-red-700" aria-label={`${station.name} istasyonunu sil`}><Trash2 size={14} /></button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
