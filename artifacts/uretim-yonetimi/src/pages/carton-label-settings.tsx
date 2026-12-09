import { useEffect, useState } from "react";
import { Check, Info, Save } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetCartonLabelSettingsQueryKey,
  useGetCartonLabelSettings,
  useUpdateCartonLabelSettings,
  type CartonLabelSettings,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ean13FromPrefix, ean13Svg } from "@/lib/ean13";

type CartonLabelTemplate = CartonLabelSettings["template"];

function LabelPreview({
  template,
  ean13,
}: {
  template: CartonLabelTemplate;
  ean13: string | null;
}) {
  if (template === "system") {
    return (
      <div className="w-40 border border-slate-600 bg-white p-2 text-slate-900 shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-800 pb-1">
          <div><span className="block text-[7px] font-bold">İŞ EMRİ</span><strong className="text-[10px]">İş emri numarası</strong></div>
          <div className="border border-slate-500 px-1.5 py-1 text-center"><span className="block text-[6px]">KOLİ</span><strong className="text-[9px]">01 / 10</strong></div>
        </div>
        <div className="flex justify-between border-b border-slate-600 py-1 text-[8px]"><span>ÜRÜN KODU</span><strong>Stok kodu</strong></div>
        <div className="flex justify-between border-b border-slate-600 py-1 text-[8px]"><span>MİKTAR</span><strong>300 adet</strong></div>
        <div className="mt-1 h-7 bg-[repeating-linear-gradient(90deg,#111_0_1px,transparent_1px_3px)]" />
      </div>
    );
  }

  return (
    <div className="w-56 border border-slate-600 bg-white p-2 text-slate-900 shadow-sm">
      {ean13 ? (
        <div className="mx-auto w-36" dangerouslySetInnerHTML={{ __html: ean13Svg(ean13) }} />
      ) : (
        <div className="mx-auto h-12 w-36 bg-[repeating-linear-gradient(90deg,#111_0_1px,transparent_1px_3px)]" />
      )}
      <div className="mt-1 grid grid-cols-3 border-l border-t border-slate-500 text-[6px]">
        {[
          ["İş Emri No", "İş emri numarası"],
          ["Ürün Kodu", "Stok kodu"],
          ["Ürün Adı", "Ürün adı"],
          ["Miktar", "300 adet"],
          ["Sipariş No", "Sipariş numarası"],
          ["Koli", "01 / 10"],
        ].map(([label, value]) => (
          <div key={label} className="min-h-8 border-b border-r border-slate-500 p-1">
            <span className="block text-slate-600">{label}</span>
            <strong className="block truncate">{value}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CartonLabelSettingsPanel() {
  const queryClient = useQueryClient();
  const settingsQuery = useGetCartonLabelSettings();
  const updateSettings = useUpdateCartonLabelSettings();
  const [template, setTemplate] = useState<CartonLabelTemplate>("system");
  const [ean13StartingNumber, setEan13StartingNumber] = useState("550034260000");
  const [customerSetting, setCustomerSetting] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!settingsQuery.data || dirty) return;
    setTemplate(settingsQuery.data.template);
    setEan13StartingNumber(settingsQuery.data.ean13StartingNumber);
    setCustomerSetting(settingsQuery.data.customerSetting);
  }, [dirty, settingsQuery.data]);

  const previewEan = /^[0-9]{12}$/.test(ean13StartingNumber)
    ? ean13FromPrefix(ean13StartingNumber)
    : null;
  const updateDraft = (callback: () => void) => {
    callback();
    setDirty(true);
    setSaved(false);
  };
  const save = () => {
    if (!/^[0-9]{12}$/.test(ean13StartingNumber)) return;
    updateSettings.mutate(
      {
        data: { template, ean13StartingNumber, customerSetting },
      },
      {
        onSuccess: (settings) => {
          queryClient.setQueryData(getGetCartonLabelSettingsQueryKey(), settings);
          setTemplate(settings.template);
          setEan13StartingNumber(settings.ean13StartingNumber);
          setCustomerSetting(settings.customerSetting);
          setDirty(false);
          setSaved(true);
        },
      },
    );
  };

  return (
    <section className="max-w-4xl overflow-hidden rounded-lg border border-border bg-white" data-testid="panel-carton-label-settings">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-xs font-bold text-[#18324c]">Etiket Dizaynı</h2>
        <p className="mt-1 text-[10px] leading-4 text-muted-foreground">Koli etiketi şablonunu seçin ve EAN-13 barkod başlangıcını belirleyin.</p>
      </div>

      <div className="grid gap-3 p-4 lg:grid-cols-2" role="radiogroup" aria-label="Koli etiketi şablonu">
        {([
          {
            value: "system" as const,
            label: "Sistem-Dizayn",
            description: "İş emri, koli bilgisi, ürün kodu ve miktar sabit alanlarda yazdırılır.",
          },
          {
            value: "formplast" as const,
            label: "Form Dizayn",
            description: "EAN-13 barkodu ve sevkiyat bilgileri seçilen form düzeninde basılır.",
          },
        ]).map((option) => {
          const selected = template === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => updateDraft(() => setTemplate(option.value))}
              className={`min-w-0 rounded-lg border p-3 text-left transition ${selected ? "border-teal-600 bg-teal-50/30 ring-1 ring-teal-600/15" : "border-slate-200 hover:border-teal-300"}`}
              data-testid={`option-carton-label-template-${option.value}`}
            >
              <span className="flex items-center gap-2">
                <span className={`grid size-4 place-items-center rounded-full border ${selected ? "border-teal-700" : "border-slate-400"}`}>
                  {selected ? <span className="size-2 rounded-full bg-teal-700" /> : null}
                </span>
                <strong className="text-xs text-[#263e53]">{option.label}</strong>
                {selected ? <span className="ml-auto flex items-center gap-1 rounded-full bg-teal-100 px-2 py-1 text-[9px] font-bold text-teal-800"><Check className="size-3" /> Seçili</span> : null}
              </span>
              <span className="mt-2 block min-h-8 text-[10px] leading-4 text-muted-foreground">{option.description}</span>
              <span className="mt-2 flex min-h-32 items-center justify-center overflow-hidden rounded border border-slate-200 bg-slate-50 p-2">
                <LabelPreview template={option.value} ean13={previewEan} />
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-4 border-t border-border p-4 md:grid-cols-[minmax(220px,280px)_1fr]">
        <label>
          <span className="control-label">EAN-13 BAŞLANGICI (12 HANELİ)</span>
          <Input
            inputMode="numeric"
            maxLength={12}
            value={ean13StartingNumber}
            onChange={(event) => updateDraft(() => setEan13StartingNumber(event.target.value.replace(/\D/g, "").slice(0, 12)))}
            aria-label="EAN-13 başlangıcı, 12 haneli"
            data-testid="input-carton-ean13-start"
          />
          <span className="mt-1 block text-[10px] leading-4 text-muted-foreground">
            Form Dizayn etiketinde ilk koliye bu numara verilir; sonraki koliler için sıradaki boş EAN-13 otomatik atanır.
          </span>
        </label>
        <label className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 p-3">
          <input
            type="checkbox"
            checked={customerSetting}
            onChange={(event) => updateDraft(() => setCustomerSetting(event.target.checked))}
            className="mt-0.5 size-4 accent-teal-700"
            data-testid="checkbox-carton-label-customer-setting"
          />
          <span>
            <strong className="block text-xs text-[#345066]">Müşteri Ayarı</strong>
            <span className="mt-1 block text-[10px] leading-4 text-muted-foreground">
              Açıkken Form Dizayn çıktısı 80 × 100 mm olur. Kapalıyken standart 100 × 126 mm ölçüsü kullanılır.
            </span>
          </span>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-3">
        <Button
          type="button"
          onClick={save}
          disabled={!dirty || ean13StartingNumber.length !== 12 || settingsQuery.isLoading || settingsQuery.isError || updateSettings.isPending}
          data-testid="button-save-carton-label-settings"
        >
          <Save className="size-3.5" /> {updateSettings.isPending ? "Kaydediliyor…" : "Kaydet"}
        </Button>
        <span className="text-[10px] text-muted-foreground">Bu ayarlar şirketinizdeki koli etiketleri için kullanılır.</span>
        {saved ? <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700" role="status" data-testid="status-carton-label-settings-saved"><Check className="size-3.5" /> Etiket tercihleri kaydedildi.</span> : null}
        {settingsQuery.isError ? (
          <p className="w-full text-xs text-red-700" role="alert" data-testid="error-carton-label-settings">Etiket ayarları yüklenemedi. <button className="font-semibold underline" onClick={() => void settingsQuery.refetch()}>Tekrar dene</button></p>
        ) : null}
        {updateSettings.isError ? <p className="w-full text-xs text-red-700" role="alert" data-testid="error-save-carton-label-settings">Etiket ayarları kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin.</p> : null}
        {ean13StartingNumber.length !== 12 ? <p className="w-full text-xs text-amber-800" role="alert">EAN-13 başlangıcı tam 12 rakam olmalıdır.</p> : null}
        <p className="flex w-full items-start gap-1.5 text-[10px] leading-4 text-muted-foreground"><Info className="mt-0.5 size-3 shrink-0" /> Her koliye atanan EAN-13 numarası kayıt altına alınır; iptal edilen kolilerin numaraları yeniden kullanılmaz. Eski UUID barkodları da sevkiyatta okunmaya devam eder. Sipariş ve iş emri numaraları ikinci bir barkod olarak değil, okunabilir metin olarak basılır.</p>
        <p className="w-full text-[10px] leading-4 text-muted-foreground">ERP entegrasyonunda barkod okuması mal kabul, üretim veya sevkiyat bağlamında doğrulanmalı ve ilgili hareket işlem geçmişine yazılmalıdır. <a href="https://teknosol.com.tr/barkod-sistemi-erp-entegrasyonu/" target="_blank" rel="noreferrer" className="font-semibold text-sky-700 underline" data-testid="link-barcode-integration-reference">Teknosol barkod–ERP entegrasyonu rehberi</a></p>
      </div>
    </section>
  );
}
