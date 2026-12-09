import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Clock3,
  Copy,
  History,
  RefreshCw,
  Save,
  ShieldCheck,
} from "lucide-react";
import type {
  ExchangeRateBulletin,
  ExchangeRateDirection,
  ExchangeRateSettings,
  ExchangeRates,
} from "@workspace/api-client-react";

const rateFormatter = new Intl.NumberFormat("tr-TR", {
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});
const percentFormatter = new Intl.NumberFormat("tr-TR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

type SettingsDraft = {
  autoUpdateEnabled: boolean;
  updateTime: string;
  defaultRateDirection: ExchangeRateDirection;
};

export type ExchangeRatesSettingsContentProps = {
  rates: ExchangeRates | undefined;
  ratesLoading: boolean;
  ratesError: boolean;
  ratesFetching: boolean;
  settings: ExchangeRateSettings | undefined;
  settingsLoading: boolean;
  settingsError: boolean;
  history: ExchangeRateBulletin[] | undefined;
  historyLoading: boolean;
  historyError: boolean;
  saving: boolean;
  refreshing: boolean;
  rotatingToken: boolean;
  revokingToken: boolean;
  tokenOnce: string | null;
  feedback: { message: string; tone: "success" | "error" } | null;
  onRefresh: () => void;
  onSave: (draft: SettingsDraft) => void;
  onRotateToken: () => void;
  onRevokeToken: () => void;
  onDismissToken: () => void;
  onRetryRates: () => void;
  onRetrySettings: () => void;
  onRetryHistory: () => void;
};

function dateOnly(value: string | Date): string {
  return value instanceof Date
    ? value.toISOString().slice(0, 10)
    : value.slice(0, 10);
}

function formatDate(value: string | Date): string {
  const date = dateOnly(value);
  return new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Istanbul",
  }).format(new Date(`${date}T12:00:00+03:00`));
}

function formatDateTime(value: string | Date): string {
  return new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  }).format(new Date(value));
}

function rateChange(current: number, previous?: number) {
  if (previous === undefined || previous === 0) return null;
  return {
    amount: current - previous,
    percent: ((current - previous) / previous) * 100,
  };
}

function RateChange({
  current,
  previous,
}: {
  current: number;
  previous?: number;
}) {
  const change = rateChange(current, previous);
  if (!change) {
    return <span className="text-[10px] text-slate-400">Önceki bülten yok</span>;
  }

  const isUp = change.amount > 0;
  const isFlat = change.amount === 0;
  const tone = isFlat
    ? "text-slate-500"
    : isUp
      ? "text-emerald-700"
      : "text-rose-700";
  const Icon = isUp ? ArrowUpRight : ArrowDownRight;

  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-semibold ${tone}`}>
      {!isFlat ? <Icon className="size-3" /> : null}
      {isFlat ? "Değişmedi" : `${change.amount > 0 ? "+" : ""}${rateFormatter.format(change.amount)} ₺`}
      {!isFlat ? ` · ${change.percent > 0 ? "+" : ""}${percentFormatter.format(change.percent)}%` : ""}
    </span>
  );
}

function ExchangeRateCard({
  currencyCode,
  name,
  rate,
  previous,
}: {
  currencyCode: "USD" | "EUR";
  name: string;
  rate?: ExchangeRates["rates"][number];
  previous?: ExchangeRates["rates"][number];
}) {
  return (
    <article
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_3px_12px_rgba(15,35,55,0.04)]"
      data-testid={`exchange-rate-${currencyCode.toLowerCase()}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-lg bg-sky-50 text-xs font-extrabold tracking-wide text-sky-800">
            {currencyCode}
          </span>
          <div>
            <p className="text-sm font-bold text-[#18324c]">{name}</p>
            <p className="mt-0.5 text-[10px] text-slate-500">1 {currencyCode} / TRY</p>
          </div>
        </div>
        <span className="rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-emerald-700">
          TCMB
        </span>
      </div>

      {rate ? (
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-lg bg-[#f5f8fa] p-3">
            <p className="text-[9px] font-bold uppercase tracking-[.12em] text-slate-500">Döviz alış</p>
            <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-[#18324c]">
              {rateFormatter.format(rate.forexBuying)} <span className="text-sm">₺</span>
            </p>
            <div className="mt-1.5">
              <RateChange current={rate.forexBuying} previous={previous?.forexBuying} />
            </div>
          </div>
          <div className="rounded-lg bg-sky-50/80 p-3">
            <p className="text-[9px] font-bold uppercase tracking-[.12em] text-sky-800">Döviz satış</p>
            <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-[#087eaf]">
              {rateFormatter.format(rate.forexSelling)} <span className="text-sm">₺</span>
            </p>
            <div className="mt-1.5">
              <RateChange current={rate.forexSelling} previous={previous?.forexSelling} />
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="h-[88px] animate-pulse rounded-lg bg-slate-100" />
          <div className="h-[88px] animate-pulse rounded-lg bg-slate-100" />
        </div>
      )}
    </article>
  );
}

export function ExchangeRatesSettingsContent({
  rates,
  ratesLoading,
  ratesError,
  ratesFetching,
  settings,
  settingsLoading,
  settingsError,
  history,
  historyLoading,
  historyError,
  saving,
  refreshing,
  rotatingToken,
  revokingToken,
  tokenOnce,
  feedback,
  onRefresh,
  onSave,
  onRotateToken,
  onRevokeToken,
  onDismissToken,
  onRetryRates,
  onRetrySettings,
  onRetryHistory,
}: ExchangeRatesSettingsContentProps) {
  const [draft, setDraft] = useState<SettingsDraft>({
    autoUpdateEnabled: true,
    updateTime: "15:45",
    defaultRateDirection: "selling",
  });
  const [isDirty, setIsDirty] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  const draftMatchesSettings =
    settings?.autoUpdateEnabled === draft.autoUpdateEnabled &&
    settings?.updateTime === draft.updateTime &&
    settings?.defaultRateDirection === draft.defaultRateDirection;

  useEffect(() => {
    if (settings && (!isDirty || draftMatchesSettings)) {
      setDraft({
        autoUpdateEnabled: settings.autoUpdateEnabled,
        updateTime: settings.updateTime,
        defaultRateDirection: settings.defaultRateDirection,
      });
      setIsDirty(false);
    }
  }, [draftMatchesSettings, isDirty, settings]);

  const previousBulletin = useMemo(() => {
    if (!rates || !history?.length) return undefined;
    const currentDate = dateOnly(rates.rateDate);
    return history.find((item) => dateOnly(item.rateDate) < currentDate);
  }, [history, rates]);
  const previousRates = previousBulletin?.rates ?? [];
  const orderedRates = ["USD", "EUR"] as const;
  const rateMap = new Map(rates?.rates.map((item) => [item.currencyCode, item]));
  const previousRateMap = new Map(previousRates.map((item) => [item.currencyCode, item]));

  const cronUrl =
    typeof window === "undefined"
      ? "/api/exchange-rates/cron"
      : `${window.location.origin}/api/exchange-rates/cron`;
  const [hour = "15", minute = "45"] = draft.updateTime.split(":");
  const cronExpression = `${Number(minute)} ${Number(hour)} * * *`;

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    window.setTimeout(() => setCopyState("idle"), 2200);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4" data-testid="exchange-rates-settings">
      <section className="overflow-hidden rounded-xl bg-[#10233d] text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-5 md:px-6">
          <div>
            <p className="text-[9px] font-bold uppercase tracking-[.2em] text-sky-300">
              TCMB · DÖVİZ TAKİBİ
            </p>
            <h2 className="mt-1.5 text-xl font-bold tracking-tight">Güncel kurlar</h2>
            <p className="mt-1 text-[11px] text-slate-300">
              Yalnızca USD ve EUR · Türk lirası karşılığı
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing || ratesFetching}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3.5 text-xs font-semibold transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-60"
            data-testid="button-refresh-exchange-rates"
          >
            <RefreshCw className={`size-3.5 ${refreshing || ratesFetching ? "animate-spin" : ""}`} />
            {refreshing || ratesFetching ? "Güncelleniyor…" : "Şimdi güncelle"}
          </button>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-white/10 bg-white/[.04] px-5 py-3 text-[10px] md:px-6">
          <p>
            <span className="mr-2 text-slate-400">Bülten tarihi</span>
            <strong data-testid="text-exchange-rate-date">
              {rates ? formatDate(rates.rateDate) : ratesLoading ? "Yükleniyor…" : "—"}
            </strong>
          </p>
          <p>
            <span className="mr-2 text-slate-400">Son kontrol</span>
            <strong data-testid="text-exchange-rate-last-check">
              {rates?.lastAttemptAt
                ? formatDateTime(rates.lastAttemptAt)
                : rates?.fetchedAt
                  ? formatDateTime(rates.fetchedAt)
                  : "—"}
            </strong>
          </p>
          <span className="inline-flex items-center gap-1.5 text-sky-200">
            <Clock3 className="size-3" />
            {settings?.autoUpdateEnabled
              ? `Otomatik güncelleme · ${settings.updateTime}`
              : "Otomatik güncelleme kapalı"}
          </span>
        </div>
      </section>

      {ratesError && !rates ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-800" role="alert">
          TCMB döviz kurları alınamadı.{" "}
          <button type="button" onClick={onRetryRates} className="font-bold underline" data-testid="button-retry-exchange-rates">
            Tekrar dene
          </button>
        </div>
      ) : null}
      {rates?.isStale ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-[11px] text-amber-900" role="status">
          TCMB bağlantısı yenilenemedi; son kaydedilen bülten gösteriliyor. Elle güncelleyerek yeniden deneyebilirsiniz.
        </div>
      ) : null}
      {ratesError && rates ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-[11px] text-amber-900" role="status">
          Son kontrol başarısız oldu; kayıtlı son bülten gösteriliyor.
        </div>
      ) : null}

      <section>
        <div className="mb-2 flex items-end justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#18324c]">Bültendeki kurlar</h3>
            <p className="mt-0.5 text-[10px] text-slate-500">
              Değişim, bir önceki TCMB bülteniyle karşılaştırılır.
            </p>
          </div>
          {previousBulletin ? (
            <p className="text-right text-[9px] text-slate-500">
              Önceki bülten: <strong>{formatDate(previousBulletin.rateDate)}</strong>
            </p>
          ) : null}
        </div>
        {ratesLoading && !rates ? (
          <div className="grid gap-3 md:grid-cols-2">
            <div className="h-44 animate-pulse rounded-xl bg-slate-100" />
            <div className="h-44 animate-pulse rounded-xl bg-slate-100" />
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {orderedRates.map((code) => (
              <ExchangeRateCard
                key={code}
                currencyCode={code}
                name={code === "USD" ? "ABD Doları" : "Euro"}
                rate={rateMap.get(code)}
                previous={previousRateMap.get(code)}
              />
            ))}
          </div>
        )}
      </section>

      <section className="grid gap-4 xl:grid-cols-[.9fr_1.1fr]">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_3px_12px_rgba(15,35,55,0.04)] md:p-5">
          <div className="flex items-start gap-3">
            <span className="grid size-9 place-items-center rounded-lg bg-sky-50 text-sky-800">
              <Clock3 className="size-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-[#18324c]">Otomatik güncelleme</h3>
              <p className="mt-1 text-[10px] leading-4 text-slate-500">
                Saatten sonraki ilk kullanımda uygulama kuru kontrol eder. Harici Cron, uygulama kullanılmasa da tetikleyebilir.
              </p>
            </div>
          </div>

          {settingsLoading ? (
            <div className="mt-4 h-32 animate-pulse rounded-lg bg-slate-100" />
          ) : settingsError || !settings ? (
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-[11px] text-red-800" role="alert">
              Döviz ayarları alınamadı.{" "}
              <button type="button" onClick={onRetrySettings} className="font-bold underline" data-testid="button-retry-exchange-settings">
                Tekrar dene
              </button>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
                <span>
                  <span className="block text-xs font-semibold text-[#18324c]">Günlük otomatik kontrol</span>
                  <span className="mt-0.5 block text-[10px] text-slate-500">Açıkken belirtilen saatten sonraki ilk kullanımda güncellenir.</span>
                </span>
                <input
                  type="checkbox"
                  checked={draft.autoUpdateEnabled}
                  onChange={(event) => {
                    setDraft((current) => ({ ...current, autoUpdateEnabled: event.target.checked }));
                    setIsDirty(true);
                  }}
                  className="size-4 accent-[#237ca8]"
                  data-testid="toggle-auto-update-exchange-rates"
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-[10px] font-semibold text-slate-600">Güncelleme saati · İstanbul</span>
                  <input
                    type="time"
                    value={draft.updateTime}
                    onChange={(event) => {
                      setDraft((current) => ({ ...current, updateTime: event.target.value }));
                      setIsDirty(true);
                    }}
                    className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-xs text-[#18324c] outline-none focus:border-sky-500"
                    data-testid="input-exchange-rate-update-time"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[10px] font-semibold text-slate-600">Yeni cari kartı kur yönü</span>
                  <select
                    value={draft.defaultRateDirection}
                    onChange={(event) => {
                      setDraft((current) => ({ ...current, defaultRateDirection: event.target.value as ExchangeRateDirection }));
                      setIsDirty(true);
                    }}
                    className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-xs text-[#18324c] outline-none focus:border-sky-500"
                    data-testid="select-default-account-rate-direction"
                  >
                    <option value="buying">TCMB döviz alış kuru</option>
                    <option value="selling">TCMB döviz satış kuru</option>
                  </select>
                </label>
              </div>
              <p className="text-[10px] leading-4 text-slate-500">
                Kur yönü cari kartında ayrıca değiştirilebilir; buradaki seçim yalnızca yeni kartlarda ön seçili gelir.
              </p>
              {feedback ? (
                <p className={`text-[10px] ${feedback.tone === "error" ? "text-rose-700" : "text-emerald-700"}`} role="status" data-testid="text-exchange-settings-feedback">
                  {feedback.message}
                </p>
              ) : null}
              <button
                type="button"
                onClick={() => onSave(draft)}
                disabled={!isDirty || saving || !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(draft.updateTime)}
                className="inline-flex h-9 items-center gap-2 rounded-md bg-[#237ca8] px-3.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#1b678d] disabled:cursor-not-allowed disabled:opacity-50"
                data-testid="button-save-exchange-settings"
              >
                <Save className="size-3.5" />
                {saving ? "Kaydediliyor…" : "Ayarları kaydet"}
              </button>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_3px_12px_rgba(15,35,55,0.04)] md:p-5">
          <div className="flex items-start gap-3">
            <span className="grid size-9 place-items-center rounded-lg bg-emerald-50 text-emerald-800">
              <ShieldCheck className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-bold text-[#18324c]">Harici Cron bağlantısı</h3>
              <p className="mt-1 text-[10px] leading-4 text-slate-500">
                Zamanlanmış görev, yayımlanmış uygulamanın güvenli API adresine istek gönderir. Anahtar URL’ye eklenmez.
              </p>
            </div>
          </div>
          <div className="mt-4 space-y-3">
            <div className="rounded-lg border border-slate-200 bg-[#f7fafb] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[9px] font-bold uppercase tracking-[.12em] text-slate-500">Görev adresi · POST</span>
                <button
                  type="button"
                  onClick={() => void copyText(cronUrl)}
                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-800 hover:underline"
                  data-testid="button-copy-cron-url"
                >
                  {copyState === "copied" ? <Check className="size-3" /> : <Copy className="size-3" />}
                  {copyState === "copied" ? "Kopyalandı" : "Adresi kopyala"}
                </button>
              </div>
              <code className="mt-2 block break-all font-mono text-[10px] text-[#18324c]" data-testid="text-exchange-cron-url">
                {cronUrl}
              </code>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg bg-[#f7fafb] p-3">
                <p className="text-[9px] font-bold uppercase tracking-[.12em] text-slate-500">Günlük zaman</p>
                <code className="mt-1.5 block font-mono text-xs font-semibold text-[#18324c]" data-testid="text-exchange-cron-schedule">
                  {cronExpression} · Europe/Istanbul
                </code>
              </div>
              <div className="rounded-lg bg-[#f7fafb] p-3">
                <p className="text-[9px] font-bold uppercase tracking-[.12em] text-slate-500">Kimlik doğrulama</p>
                <code className="mt-1.5 block font-mono text-[10px] text-[#18324c]">Authorization: Bearer …</code>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] text-slate-500">
                {settings?.hasCronToken
                  ? "Görev anahtarı etkin; tam değeri tekrar görüntülenemez."
                  : "Harici görev için tek seferlik bir anahtar üretin."}
              </span>
              <div className="flex gap-2">
                {settings?.hasCronToken ? (
                  <button
                    type="button"
                    onClick={onRevokeToken}
                    disabled={revokingToken}
                    className="h-8 rounded-md border border-rose-200 px-2.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    data-testid="button-revoke-cron-token"
                  >
                    {revokingToken ? "Kaldırılıyor…" : "Anahtarı kaldır"}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onRotateToken}
                  disabled={rotatingToken}
                  className="h-8 rounded-md border border-slate-200 px-2.5 text-[10px] font-semibold text-[#18324c] hover:bg-slate-50 disabled:opacity-50"
                  data-testid="button-generate-cron-token"
                >
                  {rotatingToken ? "Üretiliyor…" : settings?.hasCronToken ? "Anahtarı yenile" : "Anahtar üret"}
                </button>
              </div>
            </div>
            {tokenOnce ? (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3" role="status" data-testid="panel-one-time-cron-token">
                <p className="text-[10px] font-bold text-amber-950">Anahtar yalnızca bu kez gösteriliyor</p>
                <p className="mt-1 text-[9px] leading-4 text-amber-900">Cron sağlayıcınıza güvenli biçimde kopyalayın. Yeniden görmek için anahtarı yenilemeniz gerekir.</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded bg-white/80 p-2 font-mono text-[10px] text-amber-950">{tokenOnce}</code>
                  <button
                    type="button"
                    onClick={() => void copyText(tokenOnce)}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 text-[10px] font-semibold text-amber-950"
                    data-testid="button-copy-cron-token"
                  >
                    <Copy className="size-3" /> Kopyala
                  </button>
                  <button
                    type="button"
                    onClick={onDismissToken}
                    className="h-8 rounded-md px-2 text-[10px] font-semibold text-amber-900 underline"
                    data-testid="button-dismiss-cron-token"
                  >
                    Gizle
                  </button>
                </div>
              </div>
            ) : null}
            <p className="text-[9px] leading-4 text-slate-500">
              Cron sağlayıcısında yöntem olarak POST, başlık olarak Authorization değerini ve yukarıdaki Bearer anahtarını kullanın. Adres satırına anahtar eklemeyin; yayımlanmış adresi kullanın, önizleme adresini değil.
            </p>
            {copyState === "failed" ? (
              <p className="text-[10px] text-rose-700" role="status">Kopyalama engellendi; metni seçip elle kopyalayın.</p>
            ) : null}
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_3px_12px_rgba(15,35,55,0.04)]">
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3.5 md:px-5">
          <span className="grid size-8 place-items-center rounded-lg bg-slate-100 text-slate-700">
            <History className="size-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-[#18324c]">Son 15 TCMB bülteni</h3>
            <p className="mt-0.5 text-[10px] text-slate-500">USD ve EUR için alış/satış geçmişi</p>
          </div>
          <span className="ml-auto text-[10px] font-semibold text-slate-500">
            {history?.length ?? 0} / 15
          </span>
        </div>

        {historyLoading ? (
          <div className="space-y-2 p-4">
            <div className="h-8 animate-pulse rounded bg-slate-100" />
            <div className="h-8 animate-pulse rounded bg-slate-100" />
          </div>
        ) : historyError ? (
          <div className="p-4 text-[11px] text-red-800" role="alert">
            Kur geçmişi alınamadı.{" "}
            <button type="button" onClick={onRetryHistory} className="font-bold underline" data-testid="button-retry-exchange-history">
              Tekrar dene
            </button>
          </div>
        ) : !history?.length ? (
          <div className="p-6 text-center">
            <p className="text-xs font-semibold text-[#18324c]">Henüz bülten geçmişi yok</p>
            <p className="mt-1 text-[10px] text-slate-500">Yeni TCMB bültenleri kaydedildikçe burada en fazla 15 kayıt görünür.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] border-collapse text-left text-[10px]">
              <thead className="bg-[#f7fafb] text-[9px] font-bold uppercase tracking-[.1em] text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Bülten tarihi</th>
                  <th className="px-3 py-2.5 text-right">USD alış</th>
                  <th className="px-3 py-2.5 text-right">USD satış</th>
                  <th className="px-3 py-2.5 text-right">EUR alış</th>
                  <th className="px-3 py-2.5 text-right">EUR satış</th>
                  <th className="px-4 py-2.5 text-right">Kaydedilme</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((bulletin) => {
                  const bulletinRates = new Map(bulletin.rates.map((item) => [item.currencyCode, item]));
                  return (
                    <tr key={dateOnly(bulletin.rateDate)} className="hover:bg-sky-50/40" data-testid={`row-exchange-history-${dateOnly(bulletin.rateDate)}`}>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold text-[#18324c]">{formatDate(bulletin.rateDate)}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">{bulletinRates.get("USD") ? rateFormatter.format(bulletinRates.get("USD")!.forexBuying) : "—"}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">{bulletinRates.get("USD") ? rateFormatter.format(bulletinRates.get("USD")!.forexSelling) : "—"}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">{bulletinRates.get("EUR") ? rateFormatter.format(bulletinRates.get("EUR")!.forexBuying) : "—"}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">{bulletinRates.get("EUR") ? rateFormatter.format(bulletinRates.get("EUR")!.forexSelling) : "—"}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right text-slate-500">{formatDateTime(bulletin.fetchedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-slate-200 px-4 py-2.5 text-[9px] leading-4 text-slate-500">
          Kaynak: Türkiye Cumhuriyet Merkez Bankası. Hafta sonu ve tatillerde son yayımlanan bülten geçerli kalabilir.
        </div>
      </section>

      <p className="text-[9px] leading-4 text-slate-500">
        Gösterge kurları TCMB günlük bülteninden alınır; işlem taahhüdü değildir.
      </p>
    </div>
  );
}