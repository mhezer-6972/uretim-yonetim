import './_group.css';
import { X } from 'lucide-react';

const inputClass = 'mt-1.5 h-10 w-full rounded-md border border-border bg-background px-3 text-xs outline-none focus:border-[#ae8855] focus:ring-2 focus:ring-[#d8bc8e]/30';
const labelClass = 'block text-[11px] font-semibold text-foreground';
const accountOptions = [
  '120 · Alıcılar',
  '391 · Hesaplanan KDV',
  '600 · Yurtiçi Satışlar',
];

function AccountSelect({ selected = '', placeholder = 'Hesap seçin' }: { selected?: string; placeholder?: string }) {
  return (
    <select className={inputClass} defaultValue={selected} aria-label="Hesap">
      <option value="">{placeholder}</option>
      {accountOptions.map((account) => <option key={account}>{account}</option>)}
    </select>
  );
}

export function Current() {
  return (
    <div className="min-h-screen bg-[#142333]/45 p-5 text-foreground">
      <div className="grid min-h-[calc(100vh-2.5rem)] place-items-center">
        <div className="max-h-[92dvh] w-full max-w-[620px] overflow-y-auto rounded-xl border border-border bg-card shadow-2xl">
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-card px-5 py-4">
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[.15em] text-[#997344]">FVYS · Muhasebe</p>
              <h2 className="mt-1 font-display text-lg font-extrabold">Muhasebe kuralı oluştur</h2>
            </div>
            <button className="grid size-8 place-items-center rounded-md hover:bg-muted" aria-label="Pencereyi kapat"><X size={17} /></button>
          </div>
          <div className="space-y-4 p-5">
            <label className={labelClass}>
              Kural adı
              <input className={inputClass} defaultValue="Satış Faturası" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              {[1, 2].map((line) => (
                <section key={line} className="rounded-lg border border-border bg-background p-3">
                  <p className="mb-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Fiş satırı {line}</p>
                  <label className={labelClass}>
                    Hesap
                    {line === 1 ? <AccountSelect selected="120 · Alıcılar" /> : <AccountSelect />}
                  </label>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <label className={labelClass}>Yön<select className={inputClass} defaultValue={line === 1 ? 'Borç' : 'Alacak'}><option>Borç</option><option>Alacak</option></select></label>
                    <label className={labelClass}>Tutar<select className={inputClass} defaultValue="Fatura brüt"><option>Fatura brüt</option><option>Fatura net</option><option>Fatura vergisi</option></select></label>
                  </div>
                  <input className={inputClass} placeholder="Satır açıklaması (isteğe bağlı)" />
                </section>
              ))}
            </div>
            <label className="inline-flex items-center gap-2 text-xs"><input type="checkbox" className="size-4 accent-[#31495c]" />Dengeli taslağı otomatik kaydet</label>
            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <button className="rounded-md border border-border px-3.5 py-2 text-xs font-semibold hover:bg-muted">Vazgeç</button>
              <button className="rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">Oluştur</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
