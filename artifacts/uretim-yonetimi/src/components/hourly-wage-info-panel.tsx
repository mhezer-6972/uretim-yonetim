import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetHourlyWageSettingsQueryKey,
  getGetAccountingWorkspaceQueryKey,
  getGetProductionLaborCostSettingsQueryKey,
  getGetProductionCostAccountMappingsQueryKey,
  getGetProductionWorkCenterMappingsQueryKey,
  getGetWorkCentersQueryKey,
  useGetAccountingWorkspace,
  useGetHourlyWageSettings,
  useGetProductionLaborCostSettings,
  useGetProductionCostAccountMappings,
  useGetProductionWorkCenterMappings,
  useGetWorkCenters,
  useUpdateProductionCostAccountMappings,
  useUpdateProductionWorkCenterMappings,
  useUpdateProductionLaborCostSettings,
  useUpdateHourlyWageSettings,
} from "@workspace/api-client-react";
import { CheckCircle2, Info, RefreshCw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const laborLawUrl = "https://www.mevzuat.gov.tr/mevzuatmetin/1.5.4857.htm";
const minimumWageUrl =
  "https://www.csgb.gov.tr/Media/gm2fekds/asgari-%C3%BCcret-2026.pdf";

const overheadCategories = [
  ["indirect_material", "Endirekt malzeme"],
  ["indirect_labor", "Endirekt işçilik"],
  ["depreciation", "Amortisman"],
  ["utilities", "Enerji ve su"],
  ["maintenance", "Bakım ve onarım"],
  ["external_services", "Dış hizmetler"],
  ["setup_downtime", "Kurulum ve duruş"],
  ["scrap_rework", "Fire ve yeniden işleme"],
  ["internal_logistics", "İç lojistik"],
  ["inventory_holding", "Stok bulundurma"],
  ["disposal", "Bertaraf"],
  ["other", "Diğer üretim giderleri"],
] as const;

type OverheadSubcategory = typeof overheadCategories[number][0];
type AccountMappingDraft = { chartAccountId: string; subcategory: OverheadSubcategory; active: boolean };

export function HourlyWageInfoPanel() {
  const queryClient = useQueryClient();
  const settings = useGetHourlyWageSettings();
  const update = useUpdateHourlyWageSettings();
  const laborSettings = useGetProductionLaborCostSettings();
  const updateLaborSettings = useUpdateProductionLaborCostSettings();
  const accounting = useGetAccountingWorkspace();
  const workCenters = useGetWorkCenters();
  const accountMappings = useGetProductionCostAccountMappings();
  const updateAccountMappings = useUpdateProductionCostAccountMappings();
  const centerMappings = useGetProductionWorkCenterMappings();
  const updateCenterMappings = useUpdateProductionWorkCenterMappings();
  const [monthlyGrossWage, setMonthlyGrossWage] = useState("65000");
  const [employerSgkRate, setEmployerSgkRate] = useState("");
  const [unemploymentRate, setUnemploymentRate] = useState("");
  const [benefitsRate, setBenefitsRate] = useState("");
  const [accountDraft, setAccountDraft] = useState<AccountMappingDraft[]>([]);
  const [centerDraft, setCenterDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    if (settings.data) {
      setMonthlyGrossWage(String(settings.data.monthlyGrossWage));
    }
  }, [settings.data?.monthlyGrossWage]);

  useEffect(() => {
    if (laborSettings.data?.settings) {
      setEmployerSgkRate(String(laborSettings.data.settings.employerSgkRate));
      setUnemploymentRate(String(laborSettings.data.settings.unemploymentRate));
      setBenefitsRate(String(laborSettings.data.settings.benefitsRate));
    }
  }, [
    laborSettings.data?.settings?.employerSgkRate,
    laborSettings.data?.settings?.unemploymentRate,
    laborSettings.data?.settings?.benefitsRate,
  ]);

  useEffect(() => {
    if (accountMappings.data) {
      setAccountDraft(accountMappings.data.items.map((item) => ({
        chartAccountId: item.chartAccountId,
        subcategory: item.subcategory,
        active: item.active ?? true,
      })));
    }
  }, [accountMappings.data?.items]);

  useEffect(() => {
    if (workCenters.data && centerMappings.data) {
      const saved = new Map(centerMappings.data.items.map((item) => [item.workCenterId, item.responsibilityCenterId]));
      setCenterDraft(Object.fromEntries(workCenters.data.map((center) => [center.id, saved.get(center.id) ?? ""])));
    }
  }, [workCenters.data, centerMappings.data?.items]);

  const parsedWage = Number(monthlyGrossWage.replace(",", "."));
  const validWage =
    Number.isFinite(parsedWage) &&
    parsedWage > 0 &&
    parsedWage <= 999_999_999_999.99;
  const normalRate = validWage ? parsedWage / 225 : null;
  const rate = (multiplier: number) =>
    normalRate === null
      ? null
      : Math.round((normalRate * multiplier + Number.EPSILON) * 100) / 100;
  const currency = (value: number | null) =>
    value === null
      ? "—"
      : `${new Intl.NumberFormat("tr-TR", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(value)} TL`;
  const isDirty =
    settings.data !== undefined &&
    validWage &&
    Math.round(parsedWage * 100) !==
      Math.round(settings.data.monthlyGrossWage * 100);
  const parsedBurdenRates = [
    employerSgkRate,
    unemploymentRate,
    benefitsRate,
  ].map((value) => Number(value.replace(",", ".")));
  const validBurdenRates = parsedBurdenRates.every(
    (value) => Number.isFinite(value) && value >= 0 && value <= 100,
  );
  const isBurdenDirty =
    validBurdenRates &&
    (!laborSettings.data?.settings ||
      parsedBurdenRates.some((value, index) => {
        const saved = [
          laborSettings.data?.settings?.employerSgkRate,
          laborSettings.data?.settings?.unemploymentRate,
          laborSettings.data?.settings?.benefitsRate,
        ][index];
        return saved === undefined || Math.abs(value - saved) > 0.00005;
      }));
  const loadedHourlyCost =
    laborSettings.data?.configured && normalRate !== null && validBurdenRates
      ? Math.round(
          (normalRate * (1 + parsedBurdenRates.reduce((sum, value) => sum + value, 0) / 100) +
            Number.EPSILON) *
            100,
        ) / 100
      : null;

  const saveSettings = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validWage || update.isPending) return;
    update.mutate(
      { data: { monthlyGrossWage: Math.round(parsedWage * 100) / 100 } },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({
            queryKey: getGetHourlyWageSettingsQueryKey(),
          });
        },
      },
    );
  };

  const saveLaborSettings = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validBurdenRates || updateLaborSettings.isPending) return;
    updateLaborSettings.mutate(
      {
        data: {
          employerSgkRate: parsedBurdenRates[0]!,
          unemploymentRate: parsedBurdenRates[1]!,
          benefitsRate: parsedBurdenRates[2]!,
          overtimeMultiplier: laborSettings.data?.settings?.overtimeMultiplier ?? 1.5,
        },
      },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({
            queryKey: getGetProductionLaborCostSettingsQueryKey(),
          });
        },
      },
    );
  };

  const savedAccountIds = accountDraft
    .map((item) => item.chartAccountId)
    .filter(Boolean);
  const duplicateAccounts = new Set(savedAccountIds).size !== savedAccountIds.length;
  const availableChartAccounts = (accounting.data?.chartAccounts ?? []).filter((item) => item.active);
  const responsibilityCenters = (accounting.data?.responsibilityCenters ?? []).filter((item) => item.active);
  const saveAccountMappings = () => {
    if (duplicateAccounts || updateAccountMappings.isPending) return;
    updateAccountMappings.mutate(
      { data: { items: accountDraft.filter((item) => item.chartAccountId) } },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({ queryKey: getGetProductionCostAccountMappingsQueryKey() });
        },
      },
    );
  };
  const saveCenterMappings = () => {
    if (updateCenterMappings.isPending) return;
    updateCenterMappings.mutate(
      {
        data: {
          items: Object.entries(centerDraft)
            .filter(([, responsibilityCenterId]) => responsibilityCenterId)
            .map(([workCenterId, responsibilityCenterId]) => ({ workCenterId, responsibilityCenterId })),
        },
      },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({ queryKey: getGetProductionWorkCenterMappingsQueryKey() });
          void queryClient.invalidateQueries({ queryKey: getGetAccountingWorkspaceQueryKey() });
          void queryClient.invalidateQueries({ queryKey: getGetWorkCentersQueryKey() });
        },
      },
    );
  };

  return (
    <section
      className="max-w-4xl overflow-hidden rounded-lg border border-border bg-white"
      data-testid="panel-hourly-wage-settings"
      aria-labelledby="hourly-wage-information-title"
    >
      <div className="border-b border-border px-4 py-3">
        <h2
          id="hourly-wage-information-title"
          className="text-xs font-bold text-[#18324c]"
        >
          Ücret Varsayımı ve Saatlik Maliyet
        </h2>
        <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
          Şirket genelindeki brüt aylık varsayımdan hesaplanan, MRP işçilik
          tahmininde kullanılacak saatlik tutarlar.
        </p>
      </div>

      <form
        className="space-y-3 border-b border-border bg-slate-50/60 p-4"
        onSubmit={saveSettings}
        data-testid="form-hourly-wage-settings"
      >
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-56 flex-1">
            <span className="control-label">Şirket genelinde aylık brüt ücret varsayımı</span>
            <div className="relative">
              <Input
                type="number"
                min="0.01"
                max="999999999999.99"
                step="0.01"
                value={monthlyGrossWage}
                onChange={(event) => setMonthlyGrossWage(event.target.value)}
                disabled={settings.isLoading || update.isPending}
                data-testid="input-monthly-gross-wage"
                aria-label="Aylık brüt ücret varsayımı"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                TL
              </span>
            </div>
          </label>
          <Button
            type="button"
            variant="outline"
            className="h-9 text-xs"
            onClick={() => setMonthlyGrossWage("33030")}
            disabled={settings.isLoading || update.isPending}
            data-testid="button-set-minimum-wage"
          >
            2026 asgari ücretini kullan · 33.030 TL
          </Button>
          <Button
            type="submit"
            className="h-9 text-xs"
            disabled={!validWage || !isDirty || update.isPending || settings.isLoading}
            data-testid="button-save-hourly-wage"
          >
            {update.isPending ? (
              <RefreshCw className="size-3.5 animate-spin" />
            ) : (
              <Save className="size-3.5" />
            )}
            {update.isPending ? "Kaydediliyor…" : "Kaydet"}
          </Button>
        </div>
        {settings.isLoading ? (
          <p className="text-[10px] text-muted-foreground">Ücret varsayımı yükleniyor…</p>
        ) : settings.isError ? (
          <div className="flex flex-wrap items-center gap-2 text-[10px] text-red-700" role="alert">
            <span>Ücret ayarları alınamadı.</span>
            <Button
              type="button"
              variant="outline"
              className="h-7 text-[10px]"
              onClick={() => void settings.refetch()}
              data-testid="button-retry-hourly-wage-settings"
            >
              Tekrar dene
            </Button>
          </div>
        ) : null}
        {update.isSuccess ? (
          <p className="flex items-center gap-1.5 text-[10px] text-emerald-800" role="status" data-testid="status-hourly-wage-saved">
            <CheckCircle2 className="size-3.5" /> Ücret varsayımı kaydedildi.
          </p>
        ) : null}
        {update.isError ? (
          <p className="text-[10px] text-red-700" role="alert" data-testid="error-hourly-wage-save">
            Kaydedilemedi. Bilgileri kontrol edip tekrar deneyin.
          </p>
        ) : null}
      </form>

      <form
        className="space-y-3 border-b border-border bg-amber-50/40 p-4"
        onSubmit={saveLaborSettings}
        data-testid="form-production-labor-burdens"
      >
        <div>
          <h3 className="text-xs font-bold text-[#18324c]">
            Üretim işçiliği işveren yükleri
          </h3>
          <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
            Şirket geneli oranlar, saatlik brüt ücret varsayımına uygulanır.
            Bireysel çalışan maaşı tutulmaz. Değerleri mali müşavirinizle doğrulayın.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label>
            <span className="control-label">İşveren SGK payı (%)</span>
            <Input
              type="number"
              min="0"
              max="100"
              step="0.0001"
              value={employerSgkRate}
              onChange={(event) => setEmployerSgkRate(event.target.value)}
              disabled={laborSettings.isLoading || updateLaborSettings.isPending}
              data-testid="input-employer-sgk-rate"
            />
          </label>
          <label>
            <span className="control-label">İşsizlik sigortası işveren payı (%)</span>
            <Input
              type="number"
              min="0"
              max="100"
              step="0.0001"
              value={unemploymentRate}
              onChange={(event) => setUnemploymentRate(event.target.value)}
              disabled={laborSettings.isLoading || updateLaborSettings.isPending}
              data-testid="input-employer-unemployment-rate"
            />
          </label>
          <label>
            <span className="control-label">Yan haklar (%)</span>
            <Input
              type="number"
              min="0"
              max="100"
              step="0.0001"
              value={benefitsRate}
              onChange={(event) => setBenefitsRate(event.target.value)}
              disabled={laborSettings.isLoading || updateLaborSettings.isPending}
              data-testid="input-production-benefits-rate"
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] text-muted-foreground">
            {laborSettings.data?.configured
              ? "Bu oranlar şirketin işveren maliyet varsayımıdır; iş emri maliyet akışı tamamlandığında gerçek operasyon süresine uygulanır."
              : "Kaydetmeden önce her oranı girin; sıfır oran bilerek seçilebilir."}
          </p>
          <p className="text-xs font-semibold text-[#18324c]" data-testid="text-loaded-hourly-cost">
            Şirket geneli yüklü saatlik maliyet:{" "}
            {loadedHourlyCost === null ? "oranlar kaydedilmedi" : `${currency(loadedHourlyCost)} / saat`}
          </p>
          <Button
            type="submit"
            className="h-9 text-xs"
            disabled={
              !validBurdenRates ||
              !isBurdenDirty ||
              updateLaborSettings.isPending ||
              laborSettings.isLoading
            }
            data-testid="button-save-production-labor-burdens"
          >
            {updateLaborSettings.isPending ? (
              <RefreshCw className="size-3.5 animate-spin" />
            ) : (
              <Save className="size-3.5" />
            )}
            {updateLaborSettings.isPending ? "Kaydediliyor…" : "İşçilik oranlarını kaydet"}
          </Button>
        </div>
        {laborSettings.isError ? (
          <div className="flex flex-wrap items-center gap-2 text-[10px] text-red-700" role="alert">
            <span>İşçilik yükü ayarları alınamadı.</span>
            <Button type="button" variant="outline" className="h-7 text-[10px]" onClick={() => void laborSettings.refetch()}>
              Tekrar dene
            </Button>
          </div>
        ) : null}
        {updateLaborSettings.isSuccess ? (
          <p className="flex items-center gap-1.5 text-[10px] text-emerald-800" role="status">
            <CheckCircle2 className="size-3.5" /> İşveren yükü oranları kaydedildi.
          </p>
        ) : null}
        {updateLaborSettings.isError ? (
          <p className="text-[10px] text-red-700" role="alert">
            İşveren yükü oranları kaydedilemedi; ayarları kontrol edin.
          </p>
        ) : null}
      </form>

      <div className="grid gap-3 p-4 md:grid-cols-3">
        <article
          className="rounded-md border border-slate-200 bg-slate-50 p-3"
          data-testid="hourly-wage-normal-rate"
        >
          <p className="text-[10px] font-semibold text-slate-600">
            Normal saatlik ücret
          </p>
          <p className="mt-2 text-xs font-bold text-[#18324c]">
            Aylık brüt maaş ÷ 225
          </p>
          <p className="mt-2 border-t border-slate-200 pt-2 text-sm font-bold text-[#18324c]" data-testid="text-normal-hourly-rate">
            {currency(rate(1))}<span className="text-[10px] font-normal text-muted-foreground"> / saat</span>
          </p>
        </article>

        <article
          className="rounded-md border border-amber-200 bg-amber-50/50 p-3"
          data-testid="hourly-wage-extra-time-rate"
        >
          <p className="text-[10px] font-semibold text-amber-900">
            Fazla sürelerle çalışma · %25 zamlı
          </p>
          <p className="mt-2 text-xs font-bold text-[#18324c]">
            Saatlik ücret × 1,25
          </p>
          <p className="mt-2 border-t border-amber-200 pt-2 text-[10px] leading-4 text-muted-foreground">
            Sözleşmedeki haftalık süre 45 saatin altındaysa, bu süreyi aşan ve
            45 saate kadar olan çalışma.
            <strong className="mt-1 block text-sm text-[#18324c]" data-testid="text-extra-time-hourly-rate">
              {currency(rate(1.25))}<span className="text-[10px] font-normal text-muted-foreground"> / saat</span>
            </strong>
          </p>
        </article>

        <article
          className="rounded-md border border-sky-200 bg-sky-50/60 p-3"
          data-testid="hourly-wage-overtime-rate"
        >
          <p className="text-[10px] font-semibold text-sky-900">
            Fazla çalışma · %50 zamlı
          </p>
          <p className="mt-2 text-xs font-bold text-[#18324c]">
            Saatlik ücret × 1,50
          </p>
          <p className="mt-2 border-t border-sky-200 pt-2 text-[10px] leading-4 text-muted-foreground">
            Haftalık 45 saati aşan çalışma.
            <strong className="mt-1 block text-sm text-[#18324c]" data-testid="text-overtime-hourly-rate">
              {currency(rate(1.5))}<span className="text-[10px] font-normal text-muted-foreground"> / saat</span>
            </strong>
          </p>
        </article>
      </div>

      <div className="space-y-2 border-t border-border px-4 py-3">
        <p
          className="flex items-start gap-1.5 rounded-md border border-sky-200 bg-sky-50/70 p-2.5 text-[10px] leading-4 text-sky-950"
          role="note"
          data-testid="hourly-wage-information-note"
        >
          <Info className="mt-0.5 size-3 shrink-0" />
          Bu tek şirket varsayımı kişi bazında maaş saklamaz ve bordro hesabı
          değildir. MRP işçilik tahmini, reçete adımındaki süreyi seçilen normal,
          %25 veya %50 oranıyla çarpar; malzeme ve genel giderleri kapsamaz.
          İş emri gerçek maliyetine bağlanması ayrıca tamamlanmalıdır.
        </p>
        <p className="text-[10px] leading-4 text-muted-foreground">
          KDV oranı bu ekranda değiştirilmez; her ürünün oranı stok kartında
          tanımlanır.
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px]">
          <a
            href={laborLawUrl}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-sky-800 underline underline-offset-2"
          >
            4857 sayılı İş Kanunu, 41. madde
          </a>
          <a
            href={minimumWageUrl}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-sky-800 underline underline-offset-2"
          >
            2026 asgari ücret tablosu
          </a>
        </div>
      </div>

      <div className="space-y-4 border-t border-border p-4" data-testid="panel-production-overhead-mappings">
        <div>
          <h3 className="text-xs font-bold text-[#18324c]">Genel üretim gideri eşleştirmeleri</h3>
          <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
            Yalnız posted muhasebe fişleri, fiş tarihinin ayı ve sorumluluk merkezi üzerinden; gerçek operasyon dakikası oranında dağıtılır. Gider hesaplarını mali müşavirinizle doğrulayın.
          </p>
        </div>
        <div className="space-y-2">
          {accountDraft.map((mapping, index) => (
            <div key={`${mapping.subcategory}-${index}`} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
              <select
                className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                value={mapping.subcategory}
                onChange={(event) => setAccountDraft((current) => current.map((item, row) => row === index ? { ...item, subcategory: event.target.value as OverheadSubcategory } : item))}
                aria-label={`Üretim gider kategorisi ${index + 1}`}
              >
                {overheadCategories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <select
                className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                value={mapping.chartAccountId}
                onChange={(event) => setAccountDraft((current) => current.map((item, row) => row === index ? { ...item, chartAccountId: event.target.value } : item))}
                aria-label={`Muhasebe gider hesabı ${index + 1}`}
              >
                <option value="">Muhasebe hesabı seçin</option>
                {availableChartAccounts.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}
              </select>
              <Button type="button" variant="outline" className="h-9 text-xs" onClick={() => setAccountDraft((current) => current.filter((_, row) => row !== index))}>Kaldır</Button>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="button" variant="outline" className="h-8 text-xs" onClick={() => setAccountDraft((current) => [...current, { chartAccountId: "", subcategory: "other", active: true }])}>Hesap eşleştirmesi ekle</Button>
            <Button type="button" className="h-8 text-xs" disabled={updateAccountMappings.isPending || duplicateAccounts || accountMappings.isLoading || accounting.isLoading} onClick={saveAccountMappings}>{updateAccountMappings.isPending ? "Kaydediliyor…" : "Hesap eşleştirmelerini kaydet"}</Button>
          </div>
          {duplicateAccounts ? <p className="text-[10px] text-red-700" role="alert">Bir muhasebe hesabı yalnız bir maliyet kategorisine bağlanabilir.</p> : null}
          {accountMappings.isError || accounting.isError ? <p className="text-[10px] text-red-700" role="alert">Muhasebe hesapları veya maliyet eşleştirmeleri yüklenemedi.</p> : null}
          {updateAccountMappings.isError ? <p className="text-[10px] text-red-700" role="alert">Hesap eşleştirmeleri kaydedilemedi.</p> : null}
          {updateAccountMappings.isSuccess ? <p className="text-[10px] text-emerald-800" role="status">Gider hesap eşleştirmeleri kaydedildi.</p> : null}
        </div>
        <div className="space-y-2 border-t border-border pt-4">
          <div>
            <h3 className="text-xs font-bold text-[#18324c]">İş merkezi → sorumluluk merkezi</h3>
            <p className="mt-1 text-[10px] leading-4 text-muted-foreground">GÜG, iş merkezinin bağlı olduğu FVYS merkezinde biriken giderlerden dağıtılır.</p>
          </div>
          {workCenters.data?.map((center) => (
            <label key={center.id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:items-center">
              <span className="text-xs font-medium text-slate-700">{center.code} · {center.name}</span>
              <select
                className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                value={centerDraft[center.id] ?? ""}
                onChange={(event) => setCenterDraft((current) => ({ ...current, [center.id]: event.target.value }))}
                aria-label={`${center.name} sorumluluk merkezi`}
              >
                <option value="">Sorumluluk merkezi seçin</option>
                {responsibilityCenters.map((centerOption) => <option key={centerOption.id} value={centerOption.id}>{centerOption.code} · {centerOption.name}</option>)}
              </select>
            </label>
          ))}
          {!workCenters.isLoading && !workCenters.data?.length ? <p className="text-xs text-muted-foreground">Önce Üretim Tanımları bölümünde iş merkezi oluşturun.</p> : null}
          {!responsibilityCenters.length && !accounting.isLoading ? <p className="text-xs text-amber-800">Önce FVYS / Muhasebe → Tanımlar bölümünde etkin sorumluluk merkezi oluşturun.</p> : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {workCenters.isError || accounting.isError || centerMappings.isError ? <p className="text-[10px] text-red-700" role="alert">İş merkezleri veya sorumluluk merkezleri yüklenemedi.</p> : <span />}
            <Button type="button" className="h-8 text-xs" disabled={updateCenterMappings.isPending || workCenters.isLoading || centerMappings.isLoading} onClick={saveCenterMappings}>{updateCenterMappings.isPending ? "Kaydediliyor…" : "Merkez eşleştirmelerini kaydet"}</Button>
          </div>
          {updateCenterMappings.isError ? <p className="text-[10px] text-red-700" role="alert">İş merkezi eşleştirmeleri kaydedilemedi.</p> : null}
          {updateCenterMappings.isSuccess ? <p className="text-[10px] text-emerald-800" role="status">İş merkezi sorumluluk merkezleri kaydedildi.</p> : null}
        </div>
      </div>
    </section>
  );
}
