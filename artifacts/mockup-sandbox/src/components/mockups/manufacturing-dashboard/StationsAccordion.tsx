import "./_group.css";
import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  ChevronDown,
  Factory,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";

type Station = { code: string; name: string; description: string; active: boolean };

const initialStations: Station[] = [
  { code: "LAM-01", name: "Laminasyon Makinesi", description: "Bobin laminasyon operasyonları", active: true },
  { code: "MON-01", name: "Manuel Montaj Masası 1", description: "Manuel montaj ve plaka hazırlığı", active: true },
  { code: "KES-01", name: "Kesim İstasyonu", description: "Hammadde kesim operasyonları", active: true },
  { code: "PAK-01", name: "Paketleme İstasyonu", description: "Ürün paketleme ve etiketleme", active: false },
];

export function StationsAccordion() {
  const [stations, setStations] = useState<Station[]>(initialStations);
  const [openCode, setOpenCode] = useState<string | null>("LAM-01");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Station | null>(null);
  const [deleting, setDeleting] = useState<Station | null>(null);
  const [draft, setDraft] = useState<Station>({ code: "", name: "", description: "", active: true });
  const [formError, setFormError] = useState("");

  const filteredStations = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("tr-TR");
    if (!normalized) return stations;
    return stations.filter((station) =>
      `${station.code} ${station.name} ${station.description}`.toLocaleLowerCase("tr-TR").includes(normalized),
    );
  }, [query, stations]);

  const activeCount = stations.filter((station) => station.active).length;
  const startCreate = () => {
    setFormError("");
    setDraft({ code: "", name: "", description: "", active: true });
    setEditing({ code: "__new__", name: "", description: "", active: true });
  };
  const startEdit = (station: Station) => {
    setFormError("");
    setDraft({ ...station });
    setEditing(station);
  };
  const saveStation = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.code.trim() || !draft.name.trim()) {
      setFormError("Kod ve istasyon adı zorunludur.");
      return;
    }
    const code = draft.code.trim().toLocaleUpperCase("tr-TR");
    const duplicate = stations.some((station) => station.code === code && station.code !== editing?.code);
    if (duplicate) {
      setFormError("Bu istasyon kodu zaten kullanılıyor.");
      return;
    }
    const saved = { ...draft, code, name: draft.name.trim(), description: draft.description.trim() };
    if (editing?.code === "__new__") {
      setStations((current) => [...current, saved]);
      setOpenCode(saved.code);
    } else {
      setStations((current) => current.map((station) => station.code === editing?.code ? saved : station));
      setOpenCode(saved.code);
    }
    setEditing(null);
  };
  const confirmDelete = () => {
    if (!deleting) return;
    setStations((current) => current.filter((station) => station.code !== deleting.code));
    if (openCode === deleting.code) setOpenCode(null);
    setDeleting(null);
  };

  return (
    <main className="sta-shell">
      <style>{`
        .sta-shell { --sta-ink:#19333d; --sta-muted:#718084; --sta-line:#e0e8e3; --sta-paper:#f4f7f3; --sta-card:#fffefa; --sta-green:#187b70; min-height:100dvh; padding:clamp(18px,4vw,48px); background:radial-gradient(ellipse at 4% 0%,#e2f0e7 0,transparent 32%),var(--sta-paper); color:var(--sta-ink); font:13px var(--app-font-sans); }
        .sta-shell * { box-sizing:border-box; }
        .sta-wrap { width:min(900px,100%); margin:0 auto; }
        .sta-brand { display:flex; align-items:center; gap:10px; margin-bottom:28px; }
        .sta-brand-mark { display:grid; place-items:center; width:36px; height:36px; border-radius:11px; color:#fff; background:#19333d; }
        .sta-brand-title { font:700 13px var(--app-font-serif); letter-spacing:-.03em; }
        .sta-brand-caption { margin-top:2px; color:var(--sta-muted); font-size:10px; }
        .sta-heading-row { display:flex; justify-content:space-between; align-items:flex-end; gap:18px; margin-bottom:21px; }
        .sta-kicker { color:var(--sta-green); font-size:10px; font-weight:700; letter-spacing:.14em; text-transform:uppercase; }
        .sta-title { margin:7px 0 5px; font:600 clamp(25px,4vw,34px)/1.05 var(--app-font-serif); letter-spacing:-.055em; }
        .sta-subtitle { margin:0; color:var(--sta-muted); font-size:11px; }
        .sta-add { display:inline-flex; align-items:center; justify-content:center; gap:8px; min-height:38px; padding:0 13px; border:0; border-radius:8px; background:#19333d; color:white; font:600 11px var(--app-font-sans); cursor:pointer; transition:background .16s ease,transform .16s ease; }
        .sta-add:hover { background:#285a60; transform:translateY(-1px); }
        .sta-add:focus-visible, .sta-trigger:focus-visible, .sta-icon-button:focus-visible, .sta-secondary:focus-visible, .sta-danger:focus-visible, .sta-close:focus-visible { outline:3px solid #76bca8; outline-offset:2px; }
        .sta-card { overflow:hidden; border:1px solid var(--sta-line); border-radius:14px; background:var(--sta-card); box-shadow:0 5px 16px rgba(24,52,51,.045); }
        .sta-list-head { display:flex; justify-content:space-between; align-items:center; gap:14px; padding:16px 19px; border-bottom:1px solid var(--sta-line); }
        .sta-list-title { display:flex; align-items:center; gap:9px; font:600 14px var(--app-font-serif); }
        .sta-count { display:inline-flex; align-items:center; gap:6px; color:var(--sta-muted); font-size:10px; }
        .sta-count strong { color:#42635c; font-size:11px; }
        .sta-tools { display:flex; align-items:center; gap:8px; }
        .sta-search { display:flex; align-items:center; gap:7px; width:min(220px,44vw); height:33px; padding:0 9px; border:1px solid var(--sta-line); border-radius:7px; color:#7a8986; background:#fff; }
        .sta-search input { width:100%; min-width:0; border:0; outline:0; color:var(--sta-ink); background:transparent; font:10px var(--app-font-sans); }
        .sta-search input::placeholder { color:#9ca7a2; }
        .sta-row { border-bottom:1px solid #edf0eb; }
        .sta-row:last-child { border-bottom:0; }
        .sta-row-top { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:8px; }
        .sta-trigger { display:flex; align-items:center; gap:12px; width:100%; min-width:0; padding:14px 19px; border:0; background:transparent; text-align:left; color:inherit; cursor:pointer; }
        .sta-trigger:hover { background:#f8faf7; }
        .sta-code { flex:0 0 auto; padding:6px 8px; border:1px solid #e3ebe4; border-radius:6px; color:#42615b; background:#f1f6f0; font:700 10px ui-monospace,SFMono-Regular,Menlo,monospace; letter-spacing:.02em; }
        .sta-row-name-block { display:flex; align-items:center; justify-content:space-between; gap:10px; flex:1; min-width:0; }
        .sta-name { overflow:hidden; color:#203940; font-size:11px; font-weight:700; text-overflow:ellipsis; white-space:nowrap; }
        .sta-state { display:inline-flex; align-items:center; gap:5px; flex:0 0 auto; padding:4px 7px; border-radius:999px; font-size:9px; font-weight:700; }
        .sta-state::before { content:""; width:5px; height:5px; border-radius:50%; background:currentColor; }
        .sta-state-on { color:#397554; background:#e9f4eb; }
        .sta-state-off { color:#78817e; background:#eff1ed; }
        .sta-chevron { flex:0 0 auto; color:#80908b; transition:transform .2s ease; }
        .sta-chevron-open { transform:rotate(180deg); }
        .sta-quick-actions { display:flex; align-items:center; gap:5px; padding-right:15px; }
        .sta-icon-button { display:grid; place-items:center; width:30px; height:30px; border:1px solid transparent; border-radius:7px; color:#71817e; background:transparent; cursor:pointer; }
        .sta-icon-button:hover { border-color:var(--sta-line); color:#24464b; background:#f8faf7; }
        .sta-icon-button.sta-delete:hover { border-color:#f1dcd4; color:#a34b34; background:#fff5f0; }
        .sta-details { padding:0 19px 16px 83px; animation:sta-reveal .18s ease both; }
        .sta-detail-label { margin-bottom:5px; color:#91a09b; font-size:9px; font-weight:700; letter-spacing:.11em; text-transform:uppercase; }
        .sta-description { margin:0; color:#5d706f; font-size:11px; line-height:1.5; }
        .sta-details-actions { display:flex; justify-content:flex-end; gap:7px; margin-top:13px; }
        .sta-action { display:inline-flex; align-items:center; gap:6px; min-height:29px; padding:0 9px; border:1px solid var(--sta-line); border-radius:6px; color:#526865; background:#fff; font:600 9px var(--app-font-sans); cursor:pointer; }
        .sta-action:hover { background:#f6f9f6; }
        .sta-action-danger { color:#a34b34; border-color:#f0ded6; }
        .sta-empty { padding:37px 20px; text-align:center; color:var(--sta-muted); }
        .sta-empty strong { display:block; margin:8px 0 3px; color:var(--sta-ink); font:600 15px var(--app-font-serif); }
        .sta-foot { display:flex; align-items:flex-start; gap:8px; margin:13px 2px 0; color:#82918c; font-size:9px; line-height:1.5; }
        .sta-foot::before { content:""; flex:0 0 auto; width:6px; height:6px; margin-top:3px; border-radius:50%; background:#83aa92; }
        .sta-backdrop { position:fixed; inset:0; z-index:20; display:grid; place-items:center; padding:18px; background:rgba(15,34,39,.45); }
        .sta-dialog { width:min(460px,100%); overflow:hidden; border:1px solid var(--sta-line); border-radius:14px; background:var(--sta-card); box-shadow:0 22px 70px rgba(12,33,36,.24); }
        .sta-dialog-head { display:flex; justify-content:space-between; align-items:center; padding:16px 18px; border-bottom:1px solid var(--sta-line); }
        .sta-dialog-head h2 { margin:0; font:600 17px var(--app-font-serif); }
        .sta-close { display:grid; place-items:center; width:30px; height:30px; border:0; border-radius:7px; color:var(--sta-muted); background:transparent; cursor:pointer; }
        .sta-form { display:grid; gap:12px; padding:18px; }
        .sta-field { display:grid; gap:5px; color:#526865; font-size:10px; font-weight:600; }
        .sta-field input, .sta-field textarea, .sta-field select { width:100%; border:1px solid #dce5df; border-radius:7px; padding:9px 10px; color:#203940; background:#fff; font:11px var(--app-font-sans); }
        .sta-field textarea { min-height:74px; resize:vertical; }
        .sta-error { color:#a34b34; font-size:10px; }
        .sta-dialog-actions { display:flex; justify-content:flex-end; gap:8px; padding:0 18px 18px; }
        .sta-secondary, .sta-danger { min-height:34px; padding:0 12px; border:1px solid var(--sta-line); border-radius:7px; color:#526865; background:#fff; font:600 10px var(--app-font-sans); cursor:pointer; }
        .sta-danger { border-color:#a34b34; color:#fff; background:#a34b34; }
        .sta-confirm-copy { padding:18px 18px 16px; color:#607371; font-size:11px; line-height:1.5; }
        @keyframes sta-reveal { from { opacity:0; transform:translateY(-3px); } to { opacity:1; transform:translateY(0); } }
        @media (max-width:600px) {
          .sta-shell { padding:17px 13px 26px; }
          .sta-brand { margin-bottom:23px; }
          .sta-heading-row { align-items:flex-start; flex-direction:column; gap:13px; }
          .sta-add { min-height:35px; }
          .sta-list-head { align-items:flex-start; flex-direction:column; padding:14px; }
          .sta-tools, .sta-search { width:100%; }
          .sta-trigger { gap:8px; padding:13px 10px; }
          .sta-code { padding:5px 6px; font-size:9px; }
          .sta-name { font-size:10px; }
          .sta-row-name-block { align-items:flex-start; flex-direction:column; gap:5px; }
          .sta-quick-actions { gap:1px; padding-right:7px; }
          .sta-icon-button { width:27px; height:29px; }
          .sta-details { padding:0 13px 14px 64px; }
        }
        @media (prefers-reduced-motion:reduce) { .sta-chevron,.sta-add { transition:none; } .sta-details { animation:none; } }
      `}</style>
      <div className="sta-wrap">
        <div className="sta-brand">
          <span className="sta-brand-mark"><Factory size={17} strokeWidth={1.8} /></span>
          <div><div className="sta-brand-title">Üretim Yönetimi</div><div className="sta-brand-caption">Üretim çalışma alanı · Örnek işletme</div></div>
        </div>

        <header className="sta-heading-row">
          <div><div className="sta-kicker">Fabrika tanımları</div><h1 className="sta-title">Makine ve istasyonlar</h1><p className="sta-subtitle">Reçete operasyonlarının bağlandığı istasyonları yönetin.</p></div>
          <button className="sta-add" onClick={startCreate}><Plus size={15} /> İstasyon ekle</button>
        </header>

        <section className="sta-card" aria-labelledby="sta-list-heading">
          <header className="sta-list-head">
            <div>
              <div className="sta-list-title" id="sta-list-heading">İstasyon listesi</div>
              <div className="sta-count"><strong>{stations.length} istasyon</strong><span>·</span>{activeCount} aktif</div>
            </div>
            <div className="sta-tools">
              <label className="sta-search"><Search size={14} /><input type="search" aria-label="İstasyonlarda ara" placeholder="Kod veya ad ile ara" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
            </div>
          </header>
          <div>
            {filteredStations.length === 0 ? <div className="sta-empty"><Search size={20} /><strong>Eşleşen istasyon yok</strong><span>Farklı bir kod ya da adla tekrar deneyin.</span></div> :
              filteredStations.map((station) => {
                const expanded = openCode === station.code;
                const panelId = `station-panel-${station.code.toLowerCase().replace(/[^a-z0-9-]/g, "-")}`;
                return <article className="sta-row" key={station.code}>
                  <div className="sta-row-top">
                    <button className="sta-trigger" aria-expanded={expanded} aria-controls={panelId} onClick={() => setOpenCode(expanded ? null : station.code)}>
                      <span className="sta-code">{station.code}</span>
                      <span className="sta-row-name-block">
                        <span className="sta-name">{station.name}</span>
                        <span className={`sta-state ${station.active ? "sta-state-on" : "sta-state-off"}`}>{station.active ? "Aktif" : "Pasif"}</span>
                      </span>
                      <ChevronDown className={`sta-chevron ${expanded ? "sta-chevron-open" : ""}`} size={16} />
                    </button>
                    <div className="sta-quick-actions">
                      <button className="sta-icon-button" aria-label={`${station.name} istasyonunu düzenle`} title="Düzenle" onClick={() => startEdit(station)}><Pencil size={14} /></button>
                      <button className="sta-icon-button sta-delete" aria-label={`${station.name} istasyonunu sil`} title="Sil" onClick={() => setDeleting(station)}><Trash2 size={14} /></button>
                    </div>
                  </div>
                  {expanded && <div className="sta-details" id={panelId} role="region" aria-label={`${station.name} ayrıntıları`}>
                    <div className="sta-detail-label">Açıklama</div>
                    <p className="sta-description">{station.description || "Bu istasyon için açıklama eklenmemiş."}</p>
                    <div className="sta-details-actions">
                      <button className="sta-action" onClick={() => startEdit(station)}><Pencil size={12} /> Düzenle</button>
                      <button className="sta-action sta-action-danger" onClick={() => setDeleting(station)}><Trash2 size={12} /> Sil</button>
                    </div>
                  </div>}
                </article>;
              })}
          </div>
        </section>
        <p className="sta-foot">Örnek istasyon kayıtları önizleme içindir. Açık olan tek satırı görmek için başlık düğmesini seçin; klavye ile Tab, Enter veya Boşluk tuşlarını kullanabilirsiniz.</p>
      </div>

      {editing && <div className="sta-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditing(null); }}>
        <section className="sta-dialog" role="dialog" aria-modal="true" aria-labelledby="sta-dialog-title">
          <header className="sta-dialog-head"><h2 id="sta-dialog-title">{editing.code === "__new__" ? "Yeni istasyon" : "İstasyonu düzenle"}</h2><button className="sta-close" aria-label="Pencereyi kapat" onClick={() => setEditing(null)}><X size={17} /></button></header>
          <form onSubmit={saveStation}>
            <div className="sta-form">
              <label className="sta-field">İstasyon kodu<input autoFocus value={draft.code} onChange={(event) => setDraft({ ...draft, code: event.target.value })} placeholder="Örn. MON-02" /></label>
              <label className="sta-field">İstasyon adı<input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="İstasyon adını girin" /></label>
              <label className="sta-field">Açıklama<textarea value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="Operasyon açıklaması" /></label>
              <label className="sta-field">Durum<select value={draft.active ? "active" : "passive"} onChange={(event) => setDraft({ ...draft, active: event.target.value === "active" })}><option value="active">Aktif</option><option value="passive">Pasif</option></select></label>
              {formError && <div className="sta-error" role="alert">{formError}</div>}
            </div>
            <div className="sta-dialog-actions"><button type="button" className="sta-secondary" onClick={() => setEditing(null)}>Vazgeç</button><button type="submit" className="sta-danger" style={{ borderColor: "#19333d", background: "#19333d" }}>Kaydet</button></div>
          </form>
        </section>
      </div>}

      {deleting && <div className="sta-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleting(null); }}>
        <section className="sta-dialog" role="alertdialog" aria-modal="true" aria-labelledby="sta-delete-title">
          <header className="sta-dialog-head"><h2 id="sta-delete-title">İstasyon silinsin mi?</h2><button className="sta-close" aria-label="Pencereyi kapat" onClick={() => setDeleting(null)}><X size={17} /></button></header>
          <div className="sta-confirm-copy"><strong>{deleting.name}</strong> ({deleting.code}) listeden kaldırılacak. Bu işlem yalnızca bu örnek önizlemenin yerel durumunu etkiler.</div>
          <div className="sta-dialog-actions"><button className="sta-secondary" onClick={() => setDeleting(null)}>Vazgeç</button><button className="sta-danger" onClick={confirmDelete}>İstasyonu sil</button></div>
        </section>
      </div>}
    </main>
  );
}
