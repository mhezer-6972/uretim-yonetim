import { useState } from "react";
import { Check, Printer, Save, Ruler, Info } from "lucide-react";

const formats = [
  {
    id: "sistem",
    name: "Sistem-Dizayn",
    description:
      "Programın kendi etiketi için; iş emri, koli bilgisi, ürün kodu ve miktar sabit alanlarda.",
  },
  {
    id: "formplast",
    name: "FormPlast-Dizayn",
    description:
      "Müşterinin kendi etiket ölçüsü üzerine EAN-13 barkodu, ürün adı, miktar / birim / sipariş no tanımlanır.",
  },
];

const barcodePattern =
  "101101101110100010010011001101001110101001101110010101001110011010100110010010111010011101001001101";

function Barcode({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`ld-barcode ${compact ? "ld-barcode-compact" : ""}`} aria-label="Örnek barkod">
      <div className="ld-bars" aria-hidden="true">
        {barcodePattern.split("").map((bar, index) =>
          bar === "1" ? <i key={index} /> : null,
        )}
      </div>
      <span>5 500034 260000</span>
    </div>
  );
}

function LabelPreview({ format }: { format: "sistem" | "formplast" }) {
  if (format === "sistem") {
    return (
      <div className="ld-paper ld-paper-system">
        <div className="ld-label-title">
          <div>
            <small>İŞ EMRİ</small>
            <strong>IE-2026-0031</strong>
          </div>
          <div className="ld-quantity"><small>KOLİ</small><b>001 <span>/ 15</span></b></div>
        </div>
        <div className="ld-label-row"><small>ÜRÜN KODU</small><b>FARO.01.001-C</b></div>
        <div className="ld-label-row"><small>MİKTAR</small><b>300 ADET</b></div>
        <Barcode />
      </div>
    );
  }

  return (
    <div className="ld-paper ld-paper-formplast">
      <div className="ld-form-barcode"><Barcode compact /></div>
      <div className="ld-form-grid">
        <div><small>İş Emri No</small><b>IE-2026-0031</b></div>
        <div><small>Ürün Kodu</small><b>FARO.01.001-C</b></div>
        <div className="ld-form-product"><small>Ürün Adı</small><b>SİYAH BOYALI KÖPÜK BALON</b></div>
        <div><small>Miktar</small><b>300 ADET</b></div>
        <div><small>Sipariş No</small><b>SIP-2026-0044</b></div>
        <div><small>Koli</small><b>001 / 15</b></div>
        <div className="ld-form-note"><small>Sevkiyat Kalite Kontrol</small><b>FARO Plastik</b></div>
      </div>
    </div>
  );
}

function FormatOption({
  id,
  name,
  description,
  selected,
  onSelect,
}: {
  id: "sistem" | "formplast";
  name: string;
  description: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      className={`ld-format ${selected ? "is-selected" : ""}`}
      onClick={onSelect}
    >
      <span className="ld-format-heading">
        <span className={`ld-radio ${selected ? "checked" : ""}`}>{selected ? <i /> : null}</span>
        <strong>{name}</strong>
        {selected ? <span className="ld-selected-tag"><Check size={11} /> Seçili</span> : null}
      </span>
      <span className="ld-format-description">{description}</span>
      <span className="ld-preview-stage">
        <LabelPreview format={id} />
      </span>
    </button>
  );
}

export function Reference() {
  const [format, setFormat] = useState<"sistem" | "formplast">("formplast");
  const [ean, setEan] = useState("550034260000");
  const [customerSetting, setCustomerSetting] = useState(true);
  const [scale, setScale] = useState("100");
  const [dimensionA, setDimensionA] = useState("50");
  const [dimensionB, setDimensionB] = useState("50");
  const [feedback, setFeedback] = useState("");

  function flash(message: string) {
    setFeedback(message);
    window.setTimeout(() => setFeedback(""), 2400);
  }

  function calculateScale() {
    const a = Number(dimensionA);
    const b = Number(dimensionB);
    if (!a || !b || a <= 0 || b <= 0) {
      flash("Hesaplama için A ve B ölçülerini girin.");
      return;
    }
    const next = Math.max(50, Math.min(150, Math.round((50 / ((a + b) / 2)) * Number(scale))));
    setScale(String(next));
    flash(`Önerilen ölçek: %${next}`);
  }

  return (
    <main className="ld-page">
      <style>{`
        .ld-page {
          --navy: #183b59; --ink: #253e53; --muted: #738696; --line: #d8e2e9;
          --teal: #168a91; --teal-dark: #116e76; --pale: #f3f7f8; --blue-pale: #eef6f8;
          box-sizing: border-box; min-height: 100dvh; padding: 14px;
          color: var(--ink); background: #f1f5f7; font-family: "DM Sans", "Segoe UI", sans-serif;
          font-size: 12px;
        }
        .ld-page *, .ld-page *::before, .ld-page *::after { box-sizing: border-box; }
        .ld-shell { width: min(1100px, 100%); margin: 0 auto; }
        .ld-card { background: #fff; border: 1px solid var(--line); border-radius: 8px; box-shadow: 0 2px 5px rgba(24,59,89,.035); }
        .ld-design-card { padding: 14px 16px 13px; }
        .ld-header { display:flex; align-items:flex-start; gap:10px; margin:0 0 13px; }
        .ld-heading-mark { width:28px; height:28px; border-radius:6px; display:grid; place-items:center; color:var(--teal-dark); background:#e5f3f2; flex:none; }
        .ld-header h1 { margin:0; color:#203c54; font-size:15px; line-height:1.3; font-weight:700; letter-spacing:-.02em; }
        .ld-header p { margin:3px 0 0; color:var(--muted); font-size:10px; line-height:1.5; }
        .ld-formats { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
        .ld-format { min-width:0; padding:10px; border:1px solid #dce5eb; border-radius:8px; background:#fff; color:inherit; text-align:left; cursor:pointer; transition:border-color .16s ease, background .16s ease; }
        .ld-format:hover { border-color:#91c7c7; }
        .ld-format.is-selected { border:1.5px solid #5aa8a4; background:#fcfefe; box-shadow:0 0 0 2px rgba(22,138,145,.06); }
        .ld-format-heading { display:flex; align-items:center; gap:7px; min-height:16px; }
        .ld-format-heading strong { font-size:11px; font-weight:700; color:#263e53; }
        .ld-radio { width:14px; height:14px; border:1px solid #aab9c5; border-radius:50%; display:grid; place-items:center; flex:none; }
        .ld-radio.checked { border-color:#168a91; }
        .ld-radio i { width:6px; height:6px; border-radius:50%; background:#168a91; }
        .ld-selected-tag { margin-left:auto; display:inline-flex; align-items:center; gap:3px; color:#147c7d; background:#eaf6f4; padding:3px 6px; border-radius:20px; font-size:9px; font-weight:700; }
        .ld-format-description { display:block; min-height:29px; margin:5px 0 8px 21px; color:#768897; font-size:9px; line-height:1.5; }
        .ld-preview-stage { min-height:117px; display:flex; align-items:center; justify-content:center; overflow:hidden; border:1px solid #e4e9ed; border-radius:5px; background-color:#fbfcfd;
          background-image:linear-gradient(45deg,#eef2f4 25%,transparent 25%),linear-gradient(-45deg,#eef2f4 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#eef2f4 75%),linear-gradient(-45deg,transparent 75%,#eef2f4 75%);
          background-size:12px 12px; background-position:0 0,0 6px,6px -6px,-6px 0; }
        .ld-paper { color:#1d252c; background:#fff; border:1px solid #515b62; box-shadow:0 2px 5px rgba(31,45,55,.15); font-family:Arial,sans-serif; }
        .ld-paper-system { width:145px; padding:5px 6px; }
        .ld-label-title { display:flex; justify-content:space-between; gap:5px; padding-bottom:4px; border-bottom:1px solid #222; }
        .ld-label-title small, .ld-label-row small { display:block; font-size:5px; line-height:1.25; font-weight:700; letter-spacing:.02em; }
        .ld-label-title strong { display:block; font-size:9px; line-height:1.3; }
        .ld-quantity { min-width:32px; padding:2px 4px; text-align:center; border:1px solid #4e5558; }
        .ld-quantity b { display:block; font-size:9px; line-height:1.1; }
        .ld-quantity b span { font-size:6px; font-weight:500; }
        .ld-label-row { display:flex; justify-content:space-between; align-items:center; padding:4px 1px; border-bottom:1px solid #555; }
        .ld-label-row b { font-size:7px; }
        .ld-barcode { margin-top:4px; padding:2px 2px 0; text-align:center; }
        .ld-bars { height:21px; display:flex; justify-content:center; align-items:stretch; gap:1px; overflow:hidden; }
        .ld-bars i { display:block; width:1.2px; height:100%; background:#161616; }
        .ld-barcode span { display:block; margin-top:1px; font-size:5.5px; letter-spacing:.18em; }
        .ld-paper-formplast { width:220px; padding:5px; }
        .ld-form-barcode { height:28px; display:flex; justify-content:center; overflow:hidden; border-bottom:1px solid #333; }
        .ld-barcode-compact { width:110px; margin:0; padding:0; }
        .ld-barcode-compact .ld-bars { height:17px; }
        .ld-barcode-compact .ld-bars i { width:1.1px; }
        .ld-barcode-compact span { font-size:5px; }
        .ld-form-grid { display:grid; grid-template-columns:1fr 1.15fr 1fr; }
        .ld-form-grid > div { min-height:19px; padding:3px 4px; border-right:1px solid #545b60; border-bottom:1px solid #545b60; }
        .ld-form-grid > div:nth-child(3n) { border-right:0; }
        .ld-form-grid small { display:block; margin-bottom:1px; font-size:4.5px; line-height:1.1; color:#39434b; }
        .ld-form-grid b { display:block; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-size:5.5px; }
        .ld-form-grid .ld-form-product { grid-column:span 2; }
        .ld-form-grid .ld-form-note { grid-column:span 3; display:flex; justify-content:space-between; min-height:15px; border-bottom:0; }
        .ld-form-note small { margin:0; }
        .ld-fields { display:grid; grid-template-columns:minmax(180px, 280px) 1fr; gap:10px 16px; align-items:start; margin-top:13px; }
        .ld-field-label { display:block; margin-bottom:5px; color:#596e7f; font-size:9px; font-weight:700; letter-spacing:.06em; }
        .ld-input { width:100%; height:34px; padding:0 10px; border:1px solid #cfdbe3; border-radius:6px; background:#fff; color:#263e53; font:500 12px "DM Sans","Segoe UI",sans-serif; outline:none; }
        .ld-input:focus { border-color:#258d91; box-shadow:0 0 0 3px rgba(22,138,145,.11); }
        .ld-helper { max-width:500px; margin:5px 0 0; color:#82919d; font-size:9px; line-height:1.45; }
        .ld-customer { display:flex; align-items:flex-start; gap:8px; width:min(100%,320px); min-height:43px; padding:8px 10px; border:1px solid #d6e2e9; border-radius:6px; background:#f5f9fb; cursor:pointer; }
        .ld-customer input { width:14px; height:14px; margin:1px 0 0; accent-color:#168a91; flex:none; }
        .ld-customer strong { display:block; color:#345066; font-size:10px; }
        .ld-customer small { display:block; margin-top:2px; color:#788d9c; font-size:8px; line-height:1.35; }
        .ld-actions { display:flex; align-items:center; gap:8px; margin-top:10px; }
        .ld-button { min-height:33px; display:inline-flex; justify-content:center; align-items:center; gap:7px; padding:0 12px; border:1px solid #d2dee5; border-radius:6px; background:#fff; color:#365167; font:700 10px "DM Sans","Segoe UI",sans-serif; cursor:pointer; transition:background .15s ease, transform .15s ease; }
        .ld-button:hover { background:#f4f8fa; }
        .ld-button:active { transform:translateY(1px); }
        .ld-button-primary { border-color:#176e7a; background:#176e7a; color:#fff; }
        .ld-button-primary:hover { background:#105d68; }
        .ld-feedback { min-height:15px; margin:8px 0 0; color:#167a70; font-size:10px; font-weight:700; }
        .ld-feedback:empty { display:none; }
        .ld-calibration { margin-top:9px; overflow:hidden; }
        .ld-cal-head { display:flex; align-items:flex-start; gap:9px; padding:11px 15px; border-bottom:1px solid #e0e7eb; }
        .ld-cal-icon { width:25px; height:25px; display:grid; place-items:center; border-radius:5px; color:#287b80; background:#eaf4f3; flex:none; }
        .ld-cal-head h2 { margin:0; color:#263e53; font-size:12px; line-height:1.4; font-weight:700; }
        .ld-cal-head p { margin:2px 0 0; color:#82919d; font-size:9px; }
        .ld-cal-body { padding:11px 15px 13px; }
        .ld-local-note { display:flex; gap:7px; align-items:flex-start; margin:0 0 10px; padding:8px 10px; border:1px solid #d7e7eb; border-radius:5px; background:#f3f8fa; color:#587183; font-size:9px; line-height:1.5; }
        .ld-local-note svg { flex:none; margin-top:1px; color:#357f88; }
        .ld-cal-copy { margin:0 0 10px; color:#718493; font-size:9px; line-height:1.5; }
        .ld-cal-controls { display:grid; grid-template-columns: minmax(90px,.72fr) minmax(145px,1.1fr) minmax(105px,.8fr) minmax(105px,.8fr) auto auto; gap:8px; align-items:end; }
        .ld-cal-controls .ld-input { height:33px; }
        .ld-cal-controls .ld-button { height:33px; white-space:nowrap; }
        .ld-status-line { margin:8px 0 0; color:#168074; font-size:9px; font-weight:700; }
        @media (max-width:760px) {
          .ld-page { padding:10px; }
          .ld-formats { gap:9px; }
          .ld-cal-controls { grid-template-columns:repeat(2,minmax(0,1fr)); }
          .ld-cal-controls .ld-button { width:100%; }
        }
        @media (max-width:560px) {
          .ld-page { padding:8px; font-size:11px; }
          .ld-design-card { padding:12px; }
          .ld-formats { grid-template-columns:1fr; }
          .ld-format-description { min-height:0; }
          .ld-preview-stage { min-height:112px; }
          .ld-fields { grid-template-columns:1fr; gap:10px; }
          .ld-customer { width:100%; }
          .ld-cal-head, .ld-cal-body { padding-left:12px; padding-right:12px; }
          .ld-cal-controls { grid-template-columns:1fr 1fr; gap:8px; }
          .ld-cal-controls label:first-child { grid-column:span 2; }
          .ld-cal-controls label:first-child .ld-input { max-width:none; }
          .ld-actions { margin-top:9px; }
        }
        @media (prefers-reduced-motion: reduce) {
          .ld-page *, .ld-page *::before, .ld-page *::after { transition:none !important; }
        }
      `}</style>

      <div className="ld-shell">
        <section className="ld-card ld-design-card" aria-labelledby="ld-title">
          <header className="ld-header">
            <div className="ld-heading-mark"><Printer size={15} /></div>
            <div>
              <h1 id="ld-title">Etiket Dizaynı</h1>
              <p>Etiket şablonunuzu seçin ve yazdırma öncesi bilgileri kontrol edin.</p>
            </div>
          </header>

          <div className="ld-formats" role="radiogroup" aria-label="Etiket formatı">
            {formats.map((item) => (
              <FormatOption
                key={item.id}
                id={item.id as "sistem" | "formplast"}
                name={item.name}
                description={item.description}
                selected={format === item.id}
                onSelect={() => setFormat(item.id as "sistem" | "formplast")}
              />
            ))}
          </div>

          <div className="ld-fields">
            <label>
              <span className="ld-field-label">EAN-13 BAŞLANGICI (12 HANELİ)</span>
              <input
                className="ld-input"
                inputMode="numeric"
                maxLength={12}
                value={ean}
                onChange={(event) => setEan(event.target.value.replace(/\D/g, "").slice(0, 12))}
                aria-label="EAN-13 başlangıcı, 12 haneli"
              />
              <p className="ld-helper">
                FormPlast-Dizayn için, her koli başında bir numara verilir ve barkod olarak basılır. 12 haneli ön eki girin.
              </p>
            </label>
            <label className="ld-customer">
              <input
                type="checkbox"
                checked={customerSetting}
                onChange={(event) => setCustomerSetting(event.target.checked)}
              />
              <span>
                <strong>Müşteri Ayarı</strong>
                <small>Final müşteri etiketi için 80 × 100 mm ölçü alanını kullanın.</small>
              </span>
            </label>
          </div>

          <div className="ld-actions">
            <button className="ld-button ld-button-primary" type="button" onClick={() => flash("Etiket tercihi bu önizleme oturumunda kaydedildi.")}>
              <Save size={13} /> Kaydet
            </button>
            <p className="ld-feedback" role="status">{feedback.includes("Etiket") ? feedback : ""}</p>
          </div>
        </section>

        <section className="ld-card ld-calibration" aria-labelledby="ld-cal-title">
          <header className="ld-cal-head">
            <div className="ld-cal-icon"><Ruler size={14} /></div>
            <div>
              <h2 id="ld-cal-title">Baskı Ölçeği</h2>
              <p>Yazıcı çıktısını ölçerek etiket baskı boyutunu ayarlayın.</p>
            </div>
          </header>
          <div className="ld-cal-body">
            <p className="ld-cal-copy">
              Aynı etiket iki bilgisayarda farklı boyutta basılıyorsa baskı ölçeğini yeniden ayarlayın. Ölçüleri cetvelle kontrol edin.
            </p>
            <p className="ld-local-note">
              <Info size={13} />
              <span><strong>Yalnızca bu tarayıcıda:</strong> Gerçek uygulamada kalibrasyon bu cihazın tarayıcısında tutulur; önizleme ayarları sunucuya veya iş kayıtlarına göndermez ve burada kalıcı olarak kaydedilmez.</span>
            </p>
            <div className="ld-cal-controls">
              <label>
                <span className="ld-field-label">ÖLÇEK (%)</span>
                <input className="ld-input" type="number" min="50" max="150" value={scale} onChange={(event) => setScale(event.target.value)} />
              </label>
              <button className="ld-button" type="button" onClick={() => flash("Kalibrasyon test etiketi yazdırılmaya hazır.")}>
                <Printer size={13} /> Kalibrasyon Etiketi Bas
              </button>
              <label>
                <span className="ld-field-label">ÖLÇÜLEN A (MM)</span>
                <input className="ld-input" type="number" value={dimensionA} onChange={(event) => setDimensionA(event.target.value)} />
              </label>
              <label>
                <span className="ld-field-label">ÖLÇÜLEN B (MM)</span>
                <input className="ld-input" type="number" value={dimensionB} onChange={(event) => setDimensionB(event.target.value)} />
              </label>
              <button className="ld-button" type="button" onClick={calculateScale}>Hesapla</button>
              <button className="ld-button ld-button-primary" type="button" onClick={() => flash("Kalibrasyon bu önizleme oturumu için uygulandı.")}>
                <Save size={13} /> Kaydet
              </button>
            </div>
            {feedback && !feedback.includes("Etiket") ? <p className="ld-status-line" role="status">{feedback}</p> : null}
          </div>
        </section>
      </div>
    </main>
  );
}
