import { useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
  Building2,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  Coins,
  FileText,
  Fingerprint,
  KeyRound,
  Layers3,
  Mail,
  PackageCheck,
  Settings2,
  Tags,
  Users,
  Workflow,
  X,
} from "lucide-react";
import "./_group.css";

type Setting = {
  name: string;
  description: string;
  icon: typeof Users;
  availability: "Bağlantı bekliyor" | "Veri kaynağı bağlı değil";
  detail: string;
  accent: string;
};

type SettingGroup = {
  name: string;
  eyebrow: string;
  icon: typeof Users;
  settings: Setting[];
};

const groups: SettingGroup[] = [
  {
    name: "Erişim ve firma",
    eyebrow: "Yönetim",
    icon: Building2,
    settings: [
      {
        name: "Kullanıcılar ve Yetkiler",
        description: "Ekip erişimleri ve rol sınırları",
        icon: Users,
        availability: "Bağlantı bekliyor",
        detail:
          "Kullanıcı ve yetki kayıtları bu mockup'a bağlı değil. Gerçek kişi veya rol bilgisi gösterilmez.",
        accent: "teal",
      },
      {
        name: "Firma Bilgileri",
        description: "Firma profili ve temel bilgiler",
        icon: Building2,
        availability: "Bağlantı bekliyor",
        detail:
          "Firma bilgileri için backend bağlantısı henüz yok. Bu nedenle profil alanları boş bırakıldı.",
        accent: "teal",
      },
    ],
  },
  {
    name: "Finansal tanımlar",
    eyebrow: "Finans",
    icon: Coins,
    settings: [
      {
        name: "Ücretler",
        description: "Ücret ve maliyet tanımları",
        icon: Coins,
        availability: "Bağlantı bekliyor",
        detail:
          "Ücret tanımları bu mockup'ta kullanılamıyor. Kaydedilmiş fiyat veya tutar verisi gösterilmez.",
        accent: "gold",
      },
      {
        name: "Döviz Takibi",
        description: "Kur kaynakları ve izleme tercihleri",
        icon: Coins,
        availability: "Veri kaynağı bağlı değil",
        detail:
          "Kur takibi gerçek uygulamada desteklenir. Bu önizleme kur API'sine erişmediği için güncel kur veya örnek değer göstermez.",
        accent: "gold",
      },
    ],
  },
  {
    name: "Üretim ve sevkiyat",
    eyebrow: "Operasyon",
    icon: PackageCheck,
    settings: [
      {
        name: "Sabit Tanımlar",
        description: "Operasyonda kullanılan temel listeler",
        icon: Layers3,
        availability: "Bağlantı bekliyor",
        detail:
          "Tanım listeleri bu mockup'a bağlı değil. Kayıt bulunmadığı için örnek seçenek eklenmedi.",
        accent: "blue",
      },
      {
        name: "Sevk Parametreleri",
        description: "Sevkiyat akışının çalışma kuralları",
        icon: PackageCheck,
        availability: "Bağlantı bekliyor",
        detail:
          "Sevkiyat parametrelerini yükleyecek backend bağlantısı henüz yok.",
        accent: "blue",
      },
      {
        name: "Belge Numaraları",
        description: "Belge serileri ve numara düzeni",
        icon: FileText,
        availability: "Bağlantı bekliyor",
        detail:
          "Belge numara serileri bu önizlemede bağlı değil. Kullanılabilir bir seri varsayılmaz.",
        accent: "blue",
      },
      {
        name: "Etiket Dizaynı",
        description: "Üretim ve sevk etiketleri",
        icon: Tags,
        availability: "Bağlantı bekliyor",
        detail:
          "Etiket şablonları bu mockup'ta yüklenmiyor. Herhangi bir tasarım veya baskı ayarı gösterilmez.",
        accent: "blue",
      },
    ],
  },
  {
    name: "Bağlantılar ve otomasyon",
    eyebrow: "Sistem",
    icon: Workflow,
    settings: [
      {
        name: "E-posta",
        description: "Bildirim ve gönderim ayarları",
        icon: Mail,
        availability: "Bağlantı bekliyor",
        detail:
          "E-posta sağlayıcısı veya gönderim ayarları bu önizlemeye bağlı değil.",
        accent: "violet",
      },
      {
        name: "Entegrasyon",
        description: "Harici sistem bağlantıları",
        icon: Workflow,
        availability: "Bağlantı bekliyor",
        detail:
          "Entegrasyon durumu ve bağlantı kayıtları için backend erişimi bulunmuyor.",
        accent: "violet",
      },
      {
        name: "Otopilot",
        description: "Otomatik iş akışı tercihleri",
        icon: Settings2,
        availability: "Bağlantı bekliyor",
        detail:
          "Otomasyon kuralları bu mockup'ta etkin değil. Herhangi bir akış çalıştırılmaz veya kaydedilmez.",
        accent: "violet",
      },
    ],
  },
  {
    name: "İz kayıtları",
    eyebrow: "İzlenebilirlik",
    icon: Clock3,
    settings: [
      {
        name: "İşlem Geçmişi",
        description: "Değişikliklerin izlenebilir kaydı",
        icon: Clock3,
        availability: "Bağlantı bekliyor",
        detail:
          "İşlem geçmişi backend kaydına bağlı değil. Bu nedenle burada sahte aktivite veya audit kaydı gösterilmez.",
        accent: "slate",
      },
    ],
  },
];

const accentStyles: Record<string, { icon: string; rail: string; wash: string }> = {
  teal: {
    icon: "bg-[#d9f0eb] text-[#167b70]",
    rail: "bg-[#167b70]",
    wash: "group-hover:bg-[#f0faf7]",
  },
  gold: {
    icon: "bg-[#f7ebce] text-[#9a6c19]",
    rail: "bg-[#bd8a2c]",
    wash: "group-hover:bg-[#fffbf1]",
  },
  blue: {
    icon: "bg-[#dceaf5] text-[#34769a]",
    rail: "bg-[#34769a]",
    wash: "group-hover:bg-[#f3f8fc]",
  },
  violet: {
    icon: "bg-[#e9e5f3] text-[#6e5d91]",
    rail: "bg-[#766593]",
    wash: "group-hover:bg-[#f8f6fb]",
  },
  slate: {
    icon: "bg-[#e4e9eb] text-[#526675]",
    rail: "bg-[#526675]",
    wash: "group-hover:bg-[#f5f7f8]",
  },
};

export function SettingsCards() {
  const [activeSetting, setActiveSetting] = useState<Setting | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!activeSetting) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setActiveSetting(null);
        return;
      }
      if (event.key !== "Tab" || !modalRef.current) return;
      const focusable = Array.from(
        modalRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      triggerRef.current?.focus();
    };
  }, [activeSetting]);

  const openSetting = (setting: Setting, trigger: HTMLButtonElement) => {
    triggerRef.current = trigger;
    setActiveSetting(setting);
  };

  return (
    <main className="settings-current min-h-[100dvh] bg-[#e8eff1] p-4 text-[#1e3045] sm:p-7 lg:p-10">
      <div className="mx-auto max-w-[1180px]">
        <header className="relative mb-7 overflow-hidden rounded-2xl border border-[#d4e0df] bg-[#f7faf8] px-5 py-6 shadow-[0_8px_24px_rgba(27,59,67,.05)] sm:px-8 sm:py-8">
          <div className="pointer-events-none absolute -right-8 -top-20 size-64 rounded-full border-[34px] border-[#dcebe5]/70" />
          <div className="pointer-events-none absolute right-16 top-0 h-full w-px bg-[#e2ebe8]" />
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="mb-3 flex items-center gap-2.5">
                <span className="grid size-8 place-items-center rounded-lg bg-[#183c4a] text-[#d5eee4]">
                  <Settings2 className="size-[17px]" strokeWidth={1.8} />
                </span>
                <span className="text-[10px] font-bold uppercase tracking-[.18em] text-[#647b7c]">
                  Üretim Yönetimi <span className="px-1 text-[#abb8b8]">/</span>{" "}
                  Kontrol merkezi
                </span>
              </div>
              <h1 className="font-['Space_Grotesk'] text-[30px] font-semibold tracking-[-.045em] text-[#18324c] sm:text-[38px]">
                Ayarlar
              </h1>
              <p className="mt-1.5 max-w-xl text-sm leading-6 text-[#627477]">
                Üretim ve sevkiyat akışının temel kontrolleri, tek bir düzenli
                görünümde.
              </p>
            </div>
            <div className="relative flex w-fit items-center gap-2 rounded-full border border-[#d9e4df] bg-white/80 px-3 py-2 text-[11px] font-medium text-[#54706c]">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#45a78a] opacity-25" />
                <span className="relative inline-flex size-2 rounded-full bg-[#45a78a]" />
              </span>
              Ayar bölümleri
              <span className="ml-1 border-l border-[#dfe8e3] pl-2 font-mono text-[10px] text-[#879a96]">
                12
              </span>
            </div>
          </div>
        </header>

        <div className="mb-4 flex items-center justify-between px-1">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.17em] text-[#77908d]">
              Bölüm seçin
            </p>
            <p className="mt-1 text-xs text-[#647477]">
              Bir karta dokunarak ilgili kontrolü açın.
            </p>
          </div>
          <span className="hidden items-center gap-1.5 text-[10px] font-medium text-[#849492] sm:flex">
            <CircleHelp className="size-3.5" /> Her bölüm ayrı pencerede açılır
          </span>
        </div>

        <div className="space-y-5">
          {groups.map((group, groupIndex) => {
            const GroupIcon = group.icon;
            return (
              <section
                key={group.name}
                aria-labelledby={`settings-group-${groupIndex}`}
                className="rounded-2xl border border-[#d6e0e1] bg-[#f5f8f7]/75 p-3.5 sm:p-4"
              >
                <div className="mb-3 flex items-center gap-2.5 px-1">
                  <GroupIcon className="size-4 text-[#587675]" strokeWidth={1.8} />
                  <h2
                    id={`settings-group-${groupIndex}`}
                    className="text-[12px] font-semibold tracking-[-.01em] text-[#284651]"
                  >
                    {group.name}
                  </h2>
                  <span className="ml-auto text-[9px] font-bold uppercase tracking-[.16em] text-[#90a09d]">
                    {group.eyebrow}
                  </span>
                  <span className="h-px w-5 bg-[#d9e2df]" aria-hidden="true" />
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
                  {group.settings.map((setting) => {
                    const Icon = setting.icon;
                    const colors = accentStyles[setting.accent];
                    return (
                      <button
                        key={setting.name}
                        type="button"
                        onClick={(event) => openSetting(setting, event.currentTarget)}
                        className={`group relative flex min-h-[108px] w-full items-start gap-3 overflow-hidden rounded-xl border border-[#dce5e4] bg-[#fbfcfb] p-3.5 text-left transition duration-200 hover:-translate-y-0.5 hover:border-[#b9cfca] hover:shadow-[0_8px_18px_rgba(30,61,68,.07)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#177d78] focus-visible:ring-offset-2 focus-visible:ring-offset-[#e8eff1] ${colors.wash}`}
                      >
                        <span
                          className={`absolute inset-y-0 left-0 w-[3px] opacity-65 transition-opacity group-hover:opacity-100 ${colors.rail}`}
                          aria-hidden="true"
                        />
                        <span
                          className={`grid size-9 shrink-0 place-items-center rounded-[10px] ${colors.icon}`}
                        >
                          <Icon className="size-[17px]" strokeWidth={1.8} />
                        </span>
                        <span className="min-w-0 flex-1 pt-0.5">
                          <span className="block text-[12px] font-semibold leading-4 text-[#233d4a]">
                            {setting.name}
                          </span>
                          <span className="mt-1.5 block text-[10px] leading-[1.45] text-[#78898a]">
                            {setting.description}
                          </span>
                        </span>
                        <ChevronRight className="mt-1 size-4 shrink-0 text-[#a2b1ae] transition-transform group-hover:translate-x-0.5 group-hover:text-[#467c77]" />
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
        <footer className="mt-5 flex flex-wrap items-center justify-between gap-2 px-1 text-[10px] text-[#849390]">
          <span className="flex items-center gap-1.5">
            <Fingerprint className="size-3.5" />
            Yapılandırma erişimleri yetki kapsamına göre belirlenir.
          </span>
          <span>Önizleme · Bağlı olmayan içerikler açıkça belirtilir</span>
        </footer>
      </div>

      {activeSetting && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#142a34]/45 p-0 backdrop-blur-[3px] sm:items-center sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setActiveSetting(null);
          }}
        >
          <section
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-dialog-title"
            aria-describedby="settings-dialog-description"
            className="relative w-full max-w-[480px] overflow-hidden rounded-t-2xl border border-[#d7e1df] bg-[#f8faf9] shadow-[0_24px_80px_rgba(12,35,44,.25)] sm:rounded-2xl"
          >
            <div className={`h-1 w-full ${accentStyles[activeSetting.accent].rail}`} />
            <div className="p-5 sm:p-7">
              <div className="flex items-start gap-4">
                <span
                  className={`grid size-11 shrink-0 place-items-center rounded-xl ${accentStyles[activeSetting.accent].icon}`}
                >
                  <activeSetting.icon className="size-5" strokeWidth={1.8} />
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="text-[9px] font-bold uppercase tracking-[.17em] text-[#7c918e]">
                    Ayar bölümü
                  </p>
                  <h2
                    id="settings-dialog-title"
                    className="mt-1 font-['Space_Grotesk'] text-[20px] font-semibold leading-tight tracking-[-.035em] text-[#1b3747]"
                  >
                    {activeSetting.name}
                  </h2>
                </div>
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={() => setActiveSetting(null)}
                  aria-label="Pencereyi kapat"
                  className="grid size-8 shrink-0 place-items-center rounded-lg text-[#718481] transition hover:bg-[#e9efed] hover:text-[#284651] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#177d78]"
                >
                  <X className="size-4" />
                </button>
              </div>

              <div className="mt-6 rounded-xl border border-[#e1e8e5] bg-white p-4">
                <div className="flex items-center gap-2">
                  <span className="grid size-5 place-items-center rounded-full bg-[#fff1d6] text-[#a57623]">
                    <Clock3 className="size-3" />
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-[.12em] text-[#8b702f]">
                    {activeSetting.availability}
                  </span>
                </div>
                <p
                  id="settings-dialog-description"
                  className="mt-3 text-[12px] leading-[1.7] text-[#607477]"
                >
                  {activeSetting.detail}
                </p>
              </div>

              {activeSetting.name === "Döviz Takibi" && (
                <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-[#dbe7e3] bg-[#f0f6f3] p-3.5">
                  <BadgeCheck className="mt-0.5 size-4 shrink-0 text-[#358276]" />
                  <p className="text-[10px] leading-[1.6] text-[#59736e]">
                    Kur takibi bölümü uygulamada bulunur. Bu prototipte bağlantı
                    kapalı olduğundan kur listesi ve değerleri sunulmaz.
                  </p>
                </div>
              )}

              <div className="mt-5 flex items-center justify-between gap-3 border-t border-[#e1e8e5] pt-4">
                <span className="flex items-center gap-1.5 text-[10px] text-[#879592]">
                  <KeyRound className="size-3.5" />
                  Değişiklik yapılmaz
                </span>
                <button
                  type="button"
                  onClick={() => setActiveSetting(null)}
                  className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#1b4652] px-4 text-[11px] font-semibold text-white shadow-sm transition hover:bg-[#245c65] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#177d78] focus-visible:ring-offset-2"
                >
                  Anlaşıldı <Check className="size-3.5" />
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}