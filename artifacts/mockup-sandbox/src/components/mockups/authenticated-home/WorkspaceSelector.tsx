import {
  ArrowUpRight,
  BadgeCheck,
  Boxes,
  ClipboardCheck,
  Factory,
  LockKeyhole,
  ReceiptText,
} from "lucide-react";

const workspaces = [
  {
    key: "production",
    href: "/",
    number: "01",
    eyebrow: "ÜRETİM OPERASYONLARI",
    title: "Ana Panel",
    description: "Siparişleri, planlamayı ve iş emirlerini tek yerden yönetin.",
    action: "Üretim alanına geç",
    icon: Factory,
    illustration: Boxes,
    accent: "from-cyan-500/25 via-sky-900/40 to-[#12223a]",
    iconTone: "text-cyan-200",
    edge: "hover:border-cyan-300/50",
    badge: "ÜY",
  },
  {
    key: "accounting",
    href: "/accounting/",
    number: "02",
    eyebrow: "FİNANS & MUHASEBE",
    title: "Muhasebe",
    description: "Faturaları, maliyetleri ve finansal kayıtları takip edin.",
    action: "Muhasebeye geç",
    icon: ReceiptText,
    illustration: ReceiptText,
    accent: "from-emerald-500/25 via-emerald-950/35 to-[#12223a]",
    iconTone: "text-emerald-200",
    edge: "hover:border-emerald-300/50",
    badge: "FV",
  },
  {
    key: "quality",
    href: "/quality-control-center/",
    number: "03",
    eyebrow: "KALİTE GÜVENCESİ",
    title: "Kalite Kontrol",
    description: "Muayeneleri, uygunsuzlukları ve kalite kararlarını yönetin.",
    action: "Kalite alanına geç",
    icon: ClipboardCheck,
    illustration: BadgeCheck,
    accent: "from-indigo-500/25 via-slate-900/35 to-[#12223a]",
    iconTone: "text-indigo-200",
    edge: "hover:border-indigo-300/50",
    badge: "QC",
  },
];

export function WorkspaceSelector() {
  return (
    <main className="relative min-h-[100dvh] overflow-hidden bg-[#081322] text-[#eef4f7]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse at 15% 0%, rgba(19,112,151,.18), transparent 34%), radial-gradient(ellipse at 95% 85%, rgba(57,58,122,.15), transparent 32%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[.12]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(150,190,207,.14) 1px, transparent 1px), linear-gradient(90deg, rgba(150,190,207,.14) 1px, transparent 1px)",
          backgroundSize: "52px 52px",
          maskImage: "linear-gradient(to bottom, black, transparent 80%)",
        }}
      />

      <div className="relative mx-auto flex min-h-[100dvh] max-w-[1440px] flex-col px-5 sm:px-8 lg:px-12">
        <header className="flex items-center justify-between border-b border-white/10 py-5 sm:py-6">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl border border-cyan-200/20 bg-cyan-300/10 font-sans text-lg font-bold text-cyan-100 shadow-[inset_0_1px_0_rgba(255,255,255,.12)]">
              Ü
            </span>
            <div>
              <p className="text-sm font-semibold tracking-wide">Üretim Yönetimi</p>
              <p className="mt-0.5 text-[10px] uppercase tracking-[.2em] text-slate-500">
                Çalışma alanı seçimi
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-2 rounded-full border border-emerald-300/15 bg-emerald-300/[.07] px-3 py-1.5 text-[11px] font-medium text-emerald-100/85 sm:inline-flex">
              <LockKeyhole className="size-3.5" />
              Oturum açık
            </span>
            <span
              aria-label="Kullanıcı hesabı"
              className="grid size-9 place-items-center rounded-full border border-white/15 bg-white/[.06] text-xs font-semibold text-slate-200"
            >
              K
            </span>
          </div>
        </header>

        <section className="flex flex-1 flex-col justify-center py-12 sm:py-16 lg:py-20">
          <div className="mb-9 max-w-3xl sm:mb-12">
            <div className="mb-5 inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.24em] text-cyan-200/80">
              <span className="size-1.5 rounded-full bg-cyan-300" />
              Oturum sonrası çalışma alanı
            </div>
            <h1 className="max-w-3xl text-3xl font-semibold leading-[1.12] tracking-[-.035em] text-white sm:text-4xl lg:text-5xl">
              Hoş geldiniz.
              <span className="mt-2 block text-slate-300">
                Hangi alandan devam edelim?
              </span>
            </h1>
            <p className="mt-5 max-w-xl text-sm leading-6 text-slate-400 sm:text-base sm:leading-7">
              Devam etmek istediğiniz çalışma alanını seçin. Her modül kendi
              iş akışlarını ve kayıtlarını korur.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-3 md:gap-5 xl:gap-6">
            {workspaces.map((workspace, index) => {
              const MainIcon = workspace.icon;
              const ArtIcon = workspace.illustration;

              return (
                <a
                  key={workspace.key}
                  href={workspace.href}
                  aria-label={`${workspace.title}: ${workspace.action}`}
                  className={`group relative flex min-h-[390px] flex-col overflow-hidden rounded-[1.35rem] border border-white/10 bg-[#101d2e] p-3 shadow-[0_24px_60px_rgba(0,0,0,.2)] transition duration-300 hover:-translate-y-1 hover:bg-[#14243a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 focus-visible:ring-offset-4 focus-visible:ring-offset-[#081322] sm:min-h-[420px] ${workspace.edge}`}
                  style={{ animationDelay: `${index * 90}ms` }}
                  data-testid={`workspace-link-${workspace.key}`}
                >
                  <div
                    className={`relative mb-5 flex min-h-[190px] flex-1 items-center justify-center overflow-hidden rounded-[1rem] bg-gradient-to-br ${workspace.accent}`}
                  >
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 opacity-40"
                      style={{
                        backgroundImage:
                          "linear-gradient(135deg, transparent 43%, rgba(255,255,255,.12) 43.2%, transparent 43.6%), linear-gradient(45deg, transparent 67%, rgba(255,255,255,.08) 67.2%, transparent 67.6%)",
                      }}
                    />
                    <div
                      aria-hidden="true"
                      className="absolute -right-12 -top-16 size-52 rounded-full border border-white/10"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute -bottom-20 -left-12 size-56 rounded-full border border-white/[.08]"
                    />
                    <div className="relative flex flex-col items-center">
                      <span
                        className={`grid size-24 place-items-center rounded-[1.6rem] border border-white/20 bg-[#091524]/65 shadow-[0_20px_45px_rgba(0,0,0,.28)] transition duration-300 group-hover:scale-[1.04] sm:size-28 ${workspace.iconTone}`}
                      >
                        <ArtIcon className="size-12 stroke-[1.35] sm:size-14" />
                      </span>
                      <div className="mt-4 flex items-center gap-2">
                        <MainIcon className="size-3.5 text-white/65" />
                        <span className="font-mono text-[10px] font-medium tracking-[.18em] text-white/70">
                          {workspace.badge}
                        </span>
                      </div>
                    </div>
                    <span className="absolute left-4 top-4 font-mono text-[10px] tracking-[.18em] text-white/55">
                      {workspace.number}
                    </span>
                    <span className="absolute right-4 top-4 size-1.5 rounded-full bg-white/70" />
                  </div>

                  <div className="px-2 pb-2">
                    <p className="text-[9px] font-bold uppercase tracking-[.2em] text-slate-500">
                      {workspace.eyebrow}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-3">
                      <h2 className="text-xl font-semibold tracking-[-.02em] text-white sm:text-2xl">
                        {workspace.title}
                      </h2>
                      <ArrowUpRight className="size-5 shrink-0 text-slate-500 transition duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-white" />
                    </div>
                    <p className="mt-2 min-h-10 text-xs leading-5 text-slate-400 sm:text-sm">
                      {workspace.description}
                    </p>
                    <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-4 text-[11px] font-semibold text-slate-300">
                      <span>{workspace.action}</span>
                      <span className="size-1.5 rounded-full bg-white/40 transition group-hover:bg-cyan-200" />
                    </div>
                  </div>
                </a>
              );
            })}
          </div>

          <div className="mt-7 flex flex-col gap-2 border-t border-white/10 pt-5 text-[10px] text-slate-500 sm:flex-row sm:items-center sm:justify-between">
            <span className="flex items-center gap-2">
              <LockKeyhole className="size-3.5" />
              Erişim, hesabınızın yetkilerine göre korunur.
            </span>
            <span className="font-mono tracking-wide">ÜRETİM · MUHASEBE · KALİTE</span>
          </div>
        </section>
      </div>
    </main>
  );
}
