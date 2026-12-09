import { useState } from "react";
import { Settings2 } from "lucide-react";
import "./_group.css";

const settingsGroups = [
  { title: "FİRMA", items: ["Kullanıcılar ve Yetkiler", "Firma Bilgileri"] },
  { title: "FİNANS", items: ["Ücretler", "Döviz Takibi"] },
  {
    title: "OPERASYON",
    items: [
      "Sabit Tanımlar",
      "Sevk Parametreleri",
      "Belge Numaraları",
      "Etiket Dizaynı",
    ],
  },
  { title: "BAĞLANTILAR", items: ["E-posta", "Entegrasyon", "Otopilot"] },
  { title: "KAYITLAR", items: ["İşlem Geçmişi"] },
];

function SettingsNavigation({
  activeTab,
  onSelect,
}: {
  activeTab: string;
  onSelect: (tab: string) => void;
}) {
  return (
    <nav
      aria-label="Ayarlar bölümleri"
      className="grid h-fit grid-cols-1 gap-3 border border-[#d8e2e9] bg-white p-3 shadow-sm sm:grid-cols-2 lg:grid-cols-1"
    >
      <p className="col-span-full px-2 text-[9px] font-bold uppercase tracking-[.16em] text-slate-400">
        Bölümler
      </p>
      {settingsGroups.map((group) => (
        <section key={group.title} className="min-w-0">
          <h2 className="px-2 pb-1 text-[9px] font-bold uppercase tracking-[.12em] text-slate-500">
            {group.title}
          </h2>
          <div className="grid gap-0.5">
            {group.items.map((item) => {
              const selected = activeTab === item;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => onSelect(item)}
                  aria-current={selected ? "page" : undefined}
                  className={`w-full border-l-[3px] px-3 py-2 text-left text-[11px] transition-colors ${
                    selected
                      ? "border-l-[#087EAF] bg-[#eaf5f8] font-semibold text-[#18324c]"
                      : "border-l-transparent text-slate-600 hover:bg-slate-50 hover:text-[#18324c]"
                  }`}
                >
                  {item}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </nav>
  );
}

function AutopilotPanel() {
  return (
    <div className="max-w-3xl">
      <div className="mb-3 flex min-h-[82px] items-center justify-between gap-4 rounded-xl bg-gradient-to-r from-emerald-900 to-teal-600 px-4 py-3 text-white shadow-sm md:px-5">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.18em] text-emerald-100">
            Akıllı üretim akışı
          </p>
          <h1 className="mt-1 text-xl font-bold tracking-tight">
            Sipariş geldiğinde, üretim hazır olsun.
          </h1>
          <p className="mt-1 text-[11px] text-white/75">
            Entegrasyondan gelen sipariş anında iş emrine dönüştürülür.
            Operatör seçimi yine sizin kontrolünüzde kalsın.
          </p>
        </div>
      </div>
      <section className="legacy-panel border-l-2 border-l-emerald-500">
        <div className="flex items-start justify-between p-4">
          <div>
            <p className="text-[9px] font-bold uppercase tracking-[.16em] text-emerald-700">
              Sipariş / iş emri senkronizasyonu
            </p>
            <h2 className="mt-1 text-sm font-bold">
              Otomatik iş emri oluştur
            </h2>
            <p className="mt-1 text-[10px] leading-5 text-slate-500">
              Yeni entegrasyon siparişi alınca, siparişi seçilen iş emri akışına
              otomatik taşır.
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2 py-1 text-[9px] text-slate-500">
            Kullanılamıyor
          </span>
        </div>
        <div className="mx-4 mb-4 grid gap-2 rounded-md bg-slate-50 p-3 text-[10px] text-slate-500 sm:grid-cols-3">
          <span>
            <b className="block text-[9px] text-sky-700">01</b>Sipariş
          </span>
          <span>
            <b className="block text-[9px] text-sky-700">02</b>İş emri
          </span>
          <span>
            <b className="block text-[9px] text-sky-700">03</b>Operatör
          </span>
        </div>
        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3">
          <span className="text-[10px] text-amber-700">
            Entegrasyon API&apos;si bağlı değil.
          </span>
          <button
            disabled
            className="h-8 rounded-md bg-slate-200 px-3 text-xs font-semibold text-slate-500"
          >
            Ayarı kaydet
          </button>
        </div>
      </section>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {["Akış kilidi", "Kontrol sizde", "Manuel akış korunur"].map((item) => (
          <section key={item} className="legacy-panel p-3">
            <p className="text-xs font-bold">{item}</p>
            <p className="mt-1 text-[10px] leading-4 text-slate-500">
              Bu ayar için gerekli backend bağlantısı henüz yok.
            </p>
          </section>
        ))}
      </div>
    </div>
  );
}

export function Current() {
  const [tab, setTab] = useState("Otopilot");
  return (
    <main className="settings-current min-h-screen bg-[#eaf0f4] p-4 sm:p-6">
      <header className="mb-4 flex flex-col justify-between gap-3 md:flex-row md:items-end">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-bold text-[#18324c]">Ayarlar</h1>
            <span className="text-[10px] text-slate-500">
              Uygulama tercihleri
            </span>
          </div>
          <p className="mt-0.5 text-[10px] font-medium text-slate-400">
            Kullanıcılar, yetkiler ve firma bilgileri
          </p>
        </div>
      </header>
      <div className="grid gap-4 lg:grid-cols-[190px_minmax(0,1fr)]">
        <SettingsNavigation activeTab={tab} onSelect={setTab} />
        <div className="min-w-0">
          {tab === "Otopilot" ? (
            <AutopilotPanel />
          ) : (
            <section className="legacy-panel max-w-3xl">
              <div className="flex items-start gap-3 p-5">
                <Settings2 className="mt-0.5 size-5 text-slate-400" />
                <div>
                  <p className="text-sm font-bold">{tab}</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    Bu ayar için backend veri sözleşmesi henüz bulunmuyor.
                    Uygulama sahte değer veya kayıt göstermiyor.
                  </p>
                  <span className="mt-3 inline-block rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-[9px] text-amber-800">
                    Kullanılamıyor
                  </span>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}