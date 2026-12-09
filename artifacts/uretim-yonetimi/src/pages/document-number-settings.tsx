import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetDocumentNumberSettingsQueryKey,
  useGetDocumentNumberSettings,
  useUpdateDocumentNumberSettings,
  type DocumentNumberSettingsInput,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type FormValues = {
  orderPeriodStart: string;
  orderStartingSequence: string;
  lotPeriodStart: string;
  lotStartingSequence: string;
};

export function DocumentNumberSettingsPanel() {
  const queryClient = useQueryClient();
  const settings = useGetDocumentNumberSettings();
  const update = useUpdateDocumentNumberSettings();
  const [values, setValues] = useState<FormValues | null>(null);

  useEffect(() => {
    if (settings.data) {
      setValues({
        orderPeriodStart: settings.data.orderPeriodStart,
        orderStartingSequence: String(settings.data.orderStartingSequence),
        lotPeriodStart: settings.data.lotPeriodStart,
        lotStartingSequence: String(settings.data.lotStartingSequence),
      });
    }
  }, [settings.data]);

  const set = (key: keyof FormValues, value: string) => {
    setValues((current) => current
      ? { ...current, [key]: value }
      : current);
  };
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!values) return;
    const data: DocumentNumberSettingsInput = {
      ...values,
      orderStartingSequence: Number(values.orderStartingSequence),
      lotStartingSequence: Number(values.lotStartingSequence),
    };
    update.mutate({ data }, {
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: getGetDocumentNumberSettingsQueryKey(),
        });
      },
    });
  };

  if (settings.isError) {
    return <div className="max-w-4xl rounded-md border border-red-200 bg-red-50 p-4 text-xs text-red-800" role="alert">
      Belge numarası ayarları alınamadı.{" "}
      <button className="font-semibold underline" onClick={() => void settings.refetch()}>Tekrar dene</button>
    </div>;
  }
  if (settings.isLoading || !values) {
    return <div className="max-w-4xl rounded-md border border-border bg-card p-4 text-xs text-muted-foreground">Belge numarası ayarları yükleniyor…</div>;
  }

  return <section className="max-w-4xl overflow-hidden rounded-md border border-border bg-card">
    <div className="border-b border-border p-4">
      <h2 className="text-sm font-bold">Sipariş ve Lot numaralandırması</h2>
      <p className="mt-1 text-[10px] leading-5 text-muted-foreground">
        Başlangıç tarihi numaranın ön ekidir. Aynı dönem içindeki yeni kayıtlarda sıra devam eder; başlangıç sırası yalnızca serideki ilk numarayı belirler.
      </p>
      <p className="mt-2 rounded-md bg-sky-50 px-3 py-2 text-[10px] leading-5 text-sky-900">
        Biçim: YYYYMMDD-0001. Daha önce kullanılan numaralar korunur; yeni numara başlangıç sırası ile mevcut en yüksek sıranın ilerisine atanır.
      </p>
    </div>
    <form onSubmit={save}>
      <div className="grid gap-4 p-4 md:grid-cols-2">
        <div className="space-y-3 rounded-md border border-border p-3">
          <h3 className="text-xs font-bold text-[#18324c]">Sipariş numarası serisi</h3>
          <label className="block">
            <span className="control-label">Dönem başlangıç tarihi</span>
            <Input required type="date" value={values.orderPeriodStart} onChange={(event) => set("orderPeriodStart", event.target.value)} data-testid="input-order-period-start" />
          </label>
          <label className="block">
            <span className="control-label">Başlangıç sıra numarası</span>
            <Input required type="number" min="1" max="99999999" step="1" value={values.orderStartingSequence} onChange={(event) => set("orderStartingSequence", event.target.value)} data-testid="input-order-starting-sequence" />
          </label>
        </div>
        <div className="space-y-3 rounded-md border border-border p-3">
          <h3 className="text-xs font-bold text-[#18324c]">Parti / Lot numarası serisi</h3>
          <label className="block">
            <span className="control-label">Dönem başlangıç tarihi</span>
            <Input required type="date" value={values.lotPeriodStart} onChange={(event) => set("lotPeriodStart", event.target.value)} data-testid="input-lot-period-start" />
          </label>
          <label className="block">
            <span className="control-label">Başlangıç sıra numarası</span>
            <Input required type="number" min="1" max="99999999" step="1" value={values.lotStartingSequence} onChange={(event) => set("lotStartingSequence", event.target.value)} data-testid="input-lot-starting-sequence" />
          </label>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-3">
        <Button type="submit" className="h-8 bg-[#237ca8] text-xs hover:bg-[#1b678d]" disabled={update.isPending} data-testid="button-save-document-number-settings">
          {update.isPending ? "Kaydediliyor…" : "Ayarları kaydet"}
        </Button>
        {update.isSuccess ? <span className="text-xs font-medium text-emerald-700" role="status">Ayarlar kaydedildi.</span> : null}
        {update.isError ? <span className="text-xs text-red-700" role="alert">{update.error instanceof Error ? update.error.message : "Ayarlar kaydedilemedi."}</span> : null}
      </div>
    </form>
  </section>;
}