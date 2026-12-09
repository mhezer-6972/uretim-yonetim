import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import './_group.css';

function CalibrationPanel() {
  const [scale, setScale] = useState(() => localStorage.getItem('production-print-scale') ?? '100');
  const [width, setWidth] = useState(() => localStorage.getItem('production-print-width') ?? '50');
  const [height, setHeight] = useState(() => localStorage.getItem('production-print-height') ?? '50');
  const [saved, setSaved] = useState(false);

  function save() {
    localStorage.setItem('production-print-scale', scale);
    localStorage.setItem('production-print-width', width);
    localStorage.setItem('production-print-height', height);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
  }

  function reset() {
    setScale('100');
    setWidth('50');
    setHeight('50');
    localStorage.removeItem('production-print-scale');
    localStorage.removeItem('production-print-width');
    localStorage.removeItem('production-print-height');
  }

  return (
    <section className="legacy-panel overflow-hidden">
      <div className="border-b border-[#d8e2e9] px-4 py-3">
        <p className="text-xs font-bold">Yazdırma kalibrasyonu</p>
        <p className="mt-1 text-[10px] text-slate-500">Etiket çıktısını bu cihazın yazdırma ölçüsüne göre ayarlayın.</p>
      </div>
      <div className="space-y-3 p-4">
        <div className="rounded-md border border-sky-200 bg-sky-50/70 p-3 text-xs leading-5 text-sky-900">
          Bu kalibrasyon yalnızca bu cihazın tarayıcısında saklanır. Sunucuya, kullanıcı hesabına veya iş kayıtlarına gönderilmez.
        </div>
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_1fr_auto_auto]">
          <label><span className="control-label">Ölçek (%)</span><Input type="number" min="50" max="150" value={scale} onChange={(event) => setScale(event.target.value)} /></label>
          <label><span className="control-label">Ölçülen A (mm)</span><Input type="number" value={width} onChange={(event) => setWidth(event.target.value)} /></label>
          <label><span className="control-label">Ölçülen B (mm)</span><Input type="number" value={height} onChange={(event) => setHeight(event.target.value)} /></label>
          <Button className="self-end bg-[#237ca8] text-white hover:bg-[#1b678d]" onClick={save}>Kaydet</Button>
          <Button variant="outline" className="self-end" onClick={reset}>Sıfırla</Button>
        </div>
        {saved ? <p role="status" className="text-xs font-semibold text-emerald-700">Cihaz ayarı kaydedildi.</p> : null}
        <p className="text-[10px] leading-5 text-slate-500">Tarayıcı yazdırma penceresinde gerçek kağıt ölçüsüne göre test etiketi alın ve gerekirse ölçeği yeniden ayarlayın.</p>
      </div>
    </section>
  );
}

export function Current() {
  return (
    <main className="min-h-screen bg-[#f6f8fa] p-4 font-sans text-[#18324c] sm:p-6">
      <div className="mx-auto max-w-4xl space-y-3">
        <header className="rounded-lg border border-[#d8e2e9] bg-white p-4">
          <p className="text-xs font-bold">Etiket Dizaynı</p>
          <p className="mt-1 text-[10px] text-slate-500">Etiket çıktısı ve kalibrasyon</p>
        </header>
        <CalibrationPanel />
      </div>
    </main>
  );
}
