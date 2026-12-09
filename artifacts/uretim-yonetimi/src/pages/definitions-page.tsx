import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import {
  getGetInventoryBalancesQueryKey,
  getGetProductionConfigurationQueryKey,
  useCreateProductionShift,
  useCreateProductionStation,
  useCreateStationCapacity,
  useDeleteInventoryBalance,
  useDeleteProductionShift,
  useDeleteProductionStation,
  useDeleteStationCapacity,
  useGetInventoryBalances,
  useGetProductionConfiguration,
  useSaveInventoryBalance,
  useUpdateProductionShift,
  useUpdateProductionStation,
  useUpdateStationCapacity,
  type InventoryBalance,
  type ProductionShift,
  type ProductionShiftInput,
  type ProductionStation,
  type ProductionStationInput,
  type StationCapacity,
  type Weekday,
} from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ExcelImportPanel, type ExcelImportPanelProps } from "@/components/excel-import";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  EmptyState,
  errorMessage,
  formatQuantity,
  LoadingState,
  ManufacturingHeader,
  ManufacturingPanel,
  PanelHeading,
  QueryError,
} from "./manufacturing-ui";
import {
  parseProductionDefinitionWorkbook,
  productionDefinitionTemplate,
  type ProductionDefinitionImport,
} from "./excel-import-policy";
import { DefinitionTransferPanel } from "./definition-transfer-panel";

const ProductionDefinitionExcelImportPanel = (
  props: ExcelImportPanelProps<ProductionDefinitionImport>,
) => <ExcelImportPanel {...props} />;

const weekdays: Array<{ value: Weekday; label: string }> = [
  { value: "mon", label: "Pzt" },
  { value: "tue", label: "Sal" },
  { value: "wed", label: "Çar" },
  { value: "thu", label: "Per" },
  { value: "fri", label: "Cum" },
  { value: "sat", label: "Cmt" },
  { value: "sun", label: "Paz" },
];

type StationFormValue = ProductionStationInput & { description: string };
const emptyStation: StationFormValue = {
  code: "",
  name: "",
  description: "",
  active: false,
};

function StationEditor({
  station,
  pending,
  onSave,
}: {
  station?: ProductionStation;
  pending: boolean;
  onSave: (value: ProductionStationInput) => void;
}) {
  const form = useForm<StationFormValue>({
    defaultValues: station
      ? {
          code: station.code,
          name: station.name,
          description: station.description ?? "",
          active: station.active,
        }
      : emptyStation,
  });
  useEffect(() => {
    form.reset(
      station
        ? {
            code: station.code,
            name: station.name,
            description: station.description ?? "",
            active: station.active,
          }
        : emptyStation,
    );
  }, [form, station]);
  return (
    <Form {...form}>
      <form
        className="space-y-3"
        onSubmit={form.handleSubmit((value) => onSave(value))}
        data-testid="form-production-station"
      >
        <label className="block">
          <span className="control-label">İstasyon kodu</span>
          <Input required {...form.register("code", { required: true })} placeholder="KES-01" data-testid="input-station-code" />
        </label>
        <label className="block">
          <span className="control-label">İstasyon / makine adı</span>
          <Input required {...form.register("name", { required: true })} placeholder="CNC kesim" data-testid="input-station-name" />
        </label>
        <label className="block">
          <span className="control-label">Açıklama</span>
          <Input {...form.register("description")} placeholder="İsteğe bağlı" data-testid="input-station-description" />
        </label>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" {...form.register("active")} data-testid="checkbox-station-active" />
          MRP planlamasında kullanılabilir
        </label>
        <DialogFooter>
          <Button type="submit" disabled={pending} data-testid="button-save-station">
            {pending ? "Kaydediliyor…" : "İstasyonu kaydet"}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}

function ShiftEditor({
  shift,
  pending,
  onSave,
}: {
  shift?: ProductionShift;
  pending: boolean;
  onSave: (value: ProductionShiftInput) => void;
}) {
  const form = useForm<ProductionShiftInput>({
    defaultValues: shift
      ? {
          code: shift.code ?? "",
          name: shift.name,
          startTime: shift.startTime,
          endTime: shift.endTime,
          breakMinutes: shift.breakMinutes,
          workingDays: shift.workingDays,
        }
      : {
          code: "",
          name: "",
          startTime: "",
          endTime: "",
          breakMinutes: 0,
          workingDays: [],
        },
  });
  useEffect(() => {
    form.reset(
      shift
        ? {
            code: shift.code ?? "",
            name: shift.name,
            startTime: shift.startTime,
            endTime: shift.endTime,
            breakMinutes: shift.breakMinutes,
            workingDays: shift.workingDays,
          }
        : {
            code: "",
            name: "",
            startTime: "",
            endTime: "",
            breakMinutes: 0,
            workingDays: [],
          },
    );
  }, [form, shift]);
  const selectedDays = form.watch("workingDays") ?? [];
  return (
    <Form {...form}>
      <form
        className="space-y-3"
        onSubmit={form.handleSubmit((value) => {
          if (!value.workingDays.length) {
            form.setError("workingDays", {
              type: "required",
              message: "En az bir çalışma günü seçin.",
            });
            return;
          }
          onSave({ ...value, code: value.code.trim().toLocaleUpperCase("tr-TR") });
        })}
        data-testid="form-production-shift"
      >
        <label className="block">
          <span className="control-label">Vardiya adı</span>
          <Input required {...form.register("name", { required: true })} placeholder="Gündüz vardiyası" data-testid="input-shift-name" />
        </label>
        {!shift && <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Hızlı seçim:</span>
          {([{ code: "GV", name: "Gündüz vardiyası" }, { code: "GC", name: "Gece vardiyası" }] as const).map((preset) => (
            <Button key={preset.code} type="button" variant="outline" size="sm" onClick={() => {
              form.setValue("code", preset.code, { shouldDirty: true, shouldValidate: true });
              form.setValue("name", preset.name, { shouldDirty: true, shouldValidate: true });
            }} data-testid={`button-shift-preset-${preset.code}`}>
              {preset.code} · {preset.name}
            </Button>
          ))}
        </div>}
        <label className="block">
          <span className="control-label">Vardiya kodu *</span>
          <Input required maxLength={12} className="uppercase" {...form.register("code", {
            required: true,
            pattern: /^[A-Za-zÇĞİÖŞÜçğıöşü0-9_-]{1,12}$/,
          })} placeholder="GV veya GC" data-testid="input-shift-code" />
          <span className="mt-1 block text-[11px] text-muted-foreground">Gündüz için GV, gece için GC. Diğer vardiyalara farklı bir kod verebilirsiniz.</span>
          {form.formState.errors.code && <span className="mt-1 block text-xs text-red-700" role="alert">1–12 harf, rakam, tire veya alt çizgi girin.</span>}
        </label>
        <div className="grid grid-cols-3 gap-2">
          <label>
            <span className="control-label">Başlangıç</span>
            <Input type="time" required {...form.register("startTime", { required: true })} data-testid="input-shift-start" />
          </label>
          <label>
            <span className="control-label">Bitiş</span>
            <Input type="time" required {...form.register("endTime", { required: true })} data-testid="input-shift-end" />
          </label>
          <label>
            <span className="control-label">Mola dk</span>
            <Input
              type="number"
              min="0"
              required
              {...form.register("breakMinutes", { valueAsNumber: true, min: 0 })}
              data-testid="input-shift-break"
            />
          </label>
        </div>
        <fieldset>
          <legend className="control-label">Çalışma günleri</legend>
          <div className="flex flex-wrap gap-1.5">
            {weekdays.map((day) => (
              <label
                key={day.value}
                className={`flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1.5 text-[10px] ${selectedDays.includes(day.value) ? "border-sky-300 bg-sky-50 font-semibold text-sky-800" : "border-border text-muted-foreground"}`}
              >
                <input
                  type="checkbox"
                  checked={selectedDays.includes(day.value)}
                  onChange={(event) => {
                    const next = event.target.checked
                      ? [...selectedDays, day.value]
                      : selectedDays.filter((value) => value !== day.value);
                    form.setValue("workingDays", next, { shouldValidate: true });
                    if (next.length) form.clearErrors("workingDays");
                  }}
                  data-testid={`checkbox-shift-day-${day.value}`}
                />
                {day.label}
              </label>
            ))}
          </div>
          {form.formState.errors.workingDays?.message ? (
            <p className="mt-1 text-[10px] text-red-700">{form.formState.errors.workingDays.message}</p>
          ) : null}
        </fieldset>
        <DialogFooter>
          <Button type="submit" disabled={pending} data-testid="button-save-shift">
            {pending ? "Kaydediliyor…" : "Vardiyayı kaydet"}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}

function CapacityEditor({
  stations,
  shifts,
  capacity,
  pending,
  onSave,
}: {
  stations: ProductionStation[];
  shifts: ProductionShift[];
  capacity?: StationCapacity;
  pending: boolean;
  onSave: (value: {
    stationId: string;
    shiftId: string;
    availableMinutesPerDay: number;
  }) => void;
}) {
  const form = useForm<{
    stationId: string;
    shiftId: string;
    availableMinutesPerDay: number;
  }>({
    defaultValues: {
      stationId: capacity?.stationId ?? "",
      shiftId: capacity?.shiftId ?? "",
      availableMinutesPerDay: capacity?.availableMinutesPerDay,
    },
  });
  useEffect(() => {
    form.reset({
      stationId: capacity?.stationId ?? "",
      shiftId: capacity?.shiftId ?? "",
      availableMinutesPerDay: capacity?.availableMinutesPerDay,
    });
  }, [capacity, form]);
  return (
    <Form {...form}>
      <form
        className="space-y-3"
        onSubmit={form.handleSubmit((value) => onSave(value))}
        data-testid="form-station-capacity"
      >
        <label className="block">
          <span className="control-label">İstasyon</span>
          <select
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
            required
            {...form.register("stationId", { required: true })}
            data-testid="select-capacity-station"
          >
            <option value="">İstasyon seçin</option>
            {stations.map((station) => (
              <option key={station.id} value={station.id}>
                {station.code} · {station.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="control-label">Vardiya</span>
          <select
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
            required
            {...form.register("shiftId", { required: true })}
            data-testid="select-capacity-shift"
          >
            <option value="">Vardiya seçin</option>
            {shifts.map((shift) => (
              <option key={shift.id} value={shift.id}>
                {shift.name} · {shift.startTime}–{shift.endTime}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="control-label">Bu istasyonda vardiya başına uygun dakika</span>
          <Input
            type="number"
            min="1"
            required
            {...form.register("availableMinutesPerDay", {
              valueAsNumber: true,
              min: 1,
            })}
            data-testid="input-capacity-minutes"
          />
        </label>
        <DialogFooter>
          <Button
            type="submit"
            disabled={pending || stations.length === 0 || shifts.length === 0}
            data-testid="button-save-capacity"
          >
            {pending ? "Kaydediliyor…" : "Kapasiteyi kaydet"}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}

function InventoryEditor({
  balance,
  pending,
  onSave,
}: {
  balance?: InventoryBalance;
  pending: boolean;
  onSave: (value: {
    materialName: string;
    unit: string;
    quantityOnHand: number;
  }) => void;
}) {
  const form = useForm<{
    materialName: string;
    unit: string;
    quantityOnHand: number;
  }>({
    defaultValues: {
      materialName: balance?.materialName ?? "",
      unit: balance?.unit ?? "",
      quantityOnHand: balance?.quantityOnHand,
    },
  });
  useEffect(() => {
    form.reset({
      materialName: balance?.materialName ?? "",
      unit: balance?.unit ?? "",
      quantityOnHand: balance?.quantityOnHand,
    });
  }, [balance, form]);
  return (
    <Form {...form}>
      <form
        className="grid gap-3 sm:grid-cols-[1.2fr_.65fr_.75fr_auto]"
        onSubmit={form.handleSubmit((value) => onSave(value))}
        data-testid="form-inventory-balance"
      >
        <label>
          <span className="control-label">Malzeme</span>
          <Input required {...form.register("materialName", { required: true })} placeholder="Sac levha" data-testid="input-stock-material" />
        </label>
        <label>
          <span className="control-label">Birim</span>
          <Input required {...form.register("unit", { required: true })} placeholder="kg" data-testid="input-stock-unit" />
        </label>
        <label>
          <span className="control-label">Eldeki miktar</span>
          <Input
            type="number"
            min="0"
            step="0.0001"
            required
            {...form.register("quantityOnHand", { valueAsNumber: true, min: 0 })}
            data-testid="input-stock-quantity"
          />
        </label>
        <div className="flex items-end">
          <Button type="submit" className="w-full" disabled={pending} data-testid="button-save-stock-balance">
            {pending ? "Kaydediliyor…" : balance ? "Bakiyeyi güncelle" : "Bakiye kaydet"}
          </Button>
        </div>
      </form>
    </Form>
  );
}

export function ProductionDefinitionsPage() {
  const client = useQueryClient();
  const configuration = useGetProductionConfiguration();
  const balances = useGetInventoryBalances();
  const createStation = useCreateProductionStation();
  const updateStation = useUpdateProductionStation();
  const deleteStation = useDeleteProductionStation();
  const createShift = useCreateProductionShift();
  const updateShift = useUpdateProductionShift();
  const deleteShift = useDeleteProductionShift();
  const createCapacity = useCreateStationCapacity();
  const updateCapacity = useUpdateStationCapacity();
  const deleteCapacity = useDeleteStationCapacity();
  const saveBalance = useSaveInventoryBalance();
  const deleteBalance = useDeleteInventoryBalance();
  const [stationDialog, setStationDialog] = useState(false);
  const [editingStation, setEditingStation] = useState<ProductionStation>();
  const [shiftDialog, setShiftDialog] = useState(false);
  const [editingShift, setEditingShift] = useState<ProductionShift>();
  const [capacityDialog, setCapacityDialog] = useState(false);
  const [editingCapacity, setEditingCapacity] = useState<StationCapacity>();
  const [editingBalance, setEditingBalance] = useState<InventoryBalance>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const stations = configuration.data?.stations ?? [];
  const shifts = configuration.data?.shifts ?? [];
  const capacities = configuration.data?.capacities ?? [];
  const refreshConfiguration = () =>
    void client.invalidateQueries({ queryKey: getGetProductionConfigurationQueryKey() });
  const refreshBalances = () =>
    void client.invalidateQueries({ queryKey: getGetInventoryBalancesQueryKey() });
  const afterSaved = (message: string, refresh = refreshConfiguration) => {
    setError("");
    setNotice(message);
    refresh();
  };
  const fail = (reason: unknown) => {
    setNotice("");
    setError(errorMessage(reason));
  };
  const saveStation = (value: ProductionStationInput) => {
    const onSuccess = () => {
      afterSaved("İstasyon kaydedildi.");
      setStationDialog(false);
      setEditingStation(undefined);
    };
    const onError = (reason: Error) => fail(reason);
    if (editingStation) {
      updateStation.mutate(
        { id: editingStation.id, data: value },
        { onSuccess, onError },
      );
    } else {
      createStation.mutate({ data: value }, { onSuccess, onError });
    }
  };
  const saveShift = (value: ProductionShiftInput) => {
    const onSuccess = () => {
      afterSaved("Vardiya kaydedildi.");
      setShiftDialog(false);
      setEditingShift(undefined);
    };
    const onError = (reason: Error) => fail(reason);
    if (editingShift) {
      updateShift.mutate({ id: editingShift.id, data: value }, { onSuccess, onError });
    } else {
      createShift.mutate({ data: value }, { onSuccess, onError });
    }
  };
  const saveCapacity = (value: {
    stationId: string;
    shiftId: string;
    availableMinutesPerDay: number;
  }) => {
    const onSuccess = () => {
      afterSaved("İstasyon vardiya kapasitesi kaydedildi.");
      setCapacityDialog(false);
      setEditingCapacity(undefined);
    };
    const onError = (reason: Error) => fail(reason);
    if (editingCapacity) {
      updateCapacity.mutate(
        {
          id: editingCapacity.id,
          data: { availableMinutesPerDay: value.availableMinutesPerDay },
        },
        { onSuccess, onError },
      );
    } else {
      createCapacity.mutate({ data: value }, { onSuccess, onError });
    }
  };
  const saveStock = (value: {
    materialName: string;
    unit: string;
    quantityOnHand: number;
  }) => {
    saveBalance.mutate(
      { data: value },
      {
        onSuccess: () => {
          afterSaved("Gerçek stok bakiyesi kaydedildi.", refreshBalances);
          setEditingBalance(undefined);
        },
        onError: fail,
      },
    );
  };
  const removeStation = (station: ProductionStation) => {
    if (!window.confirm(`${station.name} istasyonunu silmek istediğinize emin misiniz?`)) return;
    deleteStation.mutate(
      { id: station.id },
      {
        onSuccess: () => afterSaved("İstasyon silindi."),
        onError: fail,
      },
    );
  };
  const removeShift = (shift: ProductionShift) => {
    if (!window.confirm(`${shift.name} vardiyasını silmek istediğinize emin misiniz?`)) return;
    deleteShift.mutate(
      { id: shift.id },
      {
        onSuccess: () => afterSaved("Vardiya silindi."),
        onError: fail,
      },
    );
  };
  const removeCapacity = (capacity: StationCapacity) => {
    if (!window.confirm(`${capacity.stationName} · ${capacity.shiftName} kapasitesini silmek istediğinize emin misiniz?`)) return;
    deleteCapacity.mutate(
      { id: capacity.id },
      {
        onSuccess: () => afterSaved("Kapasite tanımı silindi."),
        onError: fail,
      },
    );
  };
  const removeBalance = (balance: InventoryBalance) => {
    if (!window.confirm(`${balance.materialName} stok bakiyesini silmek istediğinize emin misiniz?`)) return;
    deleteBalance.mutate(
      { id: balance.id },
      {
        onSuccess: () => afterSaved("Stok bakiyesi silindi.", refreshBalances),
        onError: fail,
      },
    );
  };

  return (
    <div className="animate-rise">
      <ManufacturingHeader
        eyebrow="Üretim altyapısı"
        title="Üretim Tanımları"
        description="İstasyon, vardiya çalışma günleri, uygun dakika ve MRP’nin kullanacağı gerçek stok bakiyelerini tanımlayın."
      />
      {notice ? (
        <p className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800" data-testid="status-definition-save">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert" data-testid="status-definition-error">
          {error}
        </p>
      ) : null}

      {configuration.isError ? (
        <QueryError onRetry={() => void configuration.refetch()} />
      ) : null}
      <DefinitionTransferPanel
        stations={stations}
        shifts={shifts}
        disabled={configuration.isLoading || configuration.isError}
      />
      <ProductionDefinitionExcelImportPanel
        title="İstasyon ve vardiyaları Excel'den ekle"
        description="Yeni istasyon ve vardiya tanımları eklenir; aynı kodlu kayıtlar değiştirilmez."
        fileName="istasyon-vardiya-sablonu"
        testId="production-definitions"
        sheets={productionDefinitionTemplate}
        existingKeys={[
          ...stations.map((station) => `station:${station.code}`),
          ...shifts.flatMap((shift) => shift.code ? [`shift:${shift.code}`] : []),
        ]}
        getKey={(item) => item.key}
        parseWorkbook={parseProductionDefinitionWorkbook}
        importRecord={async (item) => {
          if (item.kind === "station") await createStation.mutateAsync({ data: item.data });
          else await createShift.mutateAsync({ data: item.data });
        }}
        onImported={refreshConfiguration}
        disabled={configuration.isLoading || configuration.isError}
      />
      <ManufacturingPanel className="mb-3">
        <PanelHeading
          title="Makine ve istasyonlar"
          detail="Reçete operasyonları aktif istasyonlara bağlanır."
          action={
            <Button
              size="sm"
              onClick={() => {
                setEditingStation(undefined);
                setStationDialog(true);
              }}
              data-testid="button-add-station"
            >
              <Plus className="size-3.5" /> İstasyon ekle
            </Button>
          }
        />
        {configuration.isLoading ? (
          <LoadingState />
        ) : stations.length ? (
          <details className="group" data-testid="accordion-station-list">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 border-b border-border px-4 py-3.5 transition hover:bg-slate-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
              <div>
                <p className="text-xs font-semibold text-[#18324c]">İstasyon listesi</p>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  {stations.length} kayıt · {stations.filter((station) => station.active).length} aktif · {stations.filter((station) => !station.active).length} pasif
                </p>
              </div>
              <span className="flex shrink-0 items-center gap-2 text-[10px] font-semibold text-primary">
                <span>Listeyi göster / gizle</span>
                <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
              </span>
            </summary>
            <div className="divide-y divide-border">
            {stations.map((station) => (
              <div
                key={station.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                data-testid={`row-station-${station.id}`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="rounded bg-slate-100 px-2 py-1 font-mono text-[10px] font-bold text-slate-700">{station.code}</span>
                  <div>
                    <p className="text-xs font-semibold">{station.name}</p>
                    <p className="text-[10px] text-muted-foreground">{station.description || "Açıklama yok"}</p>
                  </div>
                  <Badge variant={station.active ? "default" : "secondary"} className="text-[9px]">
                    {station.active ? "Aktif" : "Pasif"}
                  </Badge>
                </div>
                <div className="flex gap-1">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7"
                    onClick={() => {
                      setEditingStation(station);
                      setStationDialog(true);
                    }}
                    data-testid={`button-edit-station-${station.id}`}
                  >
                    <Pencil className="size-3" /> Düzenle
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-slate-500 hover:text-red-700"
                    onClick={() => removeStation(station)}
                    aria-label={`${station.name} istasyonunu sil`}
                    data-testid={`button-delete-station-${station.id}`}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
            </div>
          </details>
        ) : (
          <EmptyState title="İstasyon tanımlanmamış" detail="Operasyon rotasına bağlamak için makine veya istasyon ekleyin." />
        )}
      </ManufacturingPanel>

      <div className="mb-3 grid gap-3 xl:grid-cols-2">
        <ManufacturingPanel>
          <PanelHeading
            title="Vardiyalar"
            detail="Çalışma günleri ve saatleri kapasite döneminde dikkate alınır."
            action={
              <Button
                size="sm"
                onClick={() => {
                  setEditingShift(undefined);
                  setShiftDialog(true);
                }}
                data-testid="button-add-shift"
              >
                <Plus className="size-3.5" /> Vardiya ekle
              </Button>
            }
          />
          {configuration.isLoading ? (
            <LoadingState />
          ) : shifts.length ? (
            <div className="divide-y divide-border">
              {shifts.map((shift) => (
                <div key={shift.id} className="flex items-center justify-between gap-3 px-4 py-3" data-testid={`row-shift-${shift.id}`}>
                  <div>
                    <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                      <Badge variant="outline">{shift.code ?? "Kod yok"}</Badge>
                      {shift.name} <span className="font-normal text-muted-foreground">{shift.startTime}–{shift.endTime}</span>
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      {shift.workingDays.map((day) => weekdays.find((item) => item.value === day)?.label ?? day).join(" · ")}
                      {" · "}{shift.breakMinutes} dk mola
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <Button variant="outline" size="icon" className="size-7" onClick={() => { setEditingShift(shift); setShiftDialog(true); }} aria-label={`${shift.name} vardiyasını düzenle`} data-testid={`button-edit-shift-${shift.id}`}>
                      <Pencil className="size-3" />
                    </Button>
                    <Button variant="ghost" size="icon" className="size-7 text-slate-500 hover:text-red-700" onClick={() => removeShift(shift)} aria-label={`${shift.name} vardiyasını sil`} data-testid={`button-delete-shift-${shift.id}`}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="Vardiya tanımlanmamış" detail="Kapasite hesabı için çalışma saatlerini ve haftanın günlerini kaydedin." />
          )}
        </ManufacturingPanel>

        <ManufacturingPanel>
          <PanelHeading
            title="İstasyon / vardiya kapasitesi"
            detail="Her istasyon için vardiya başına kullanılabilir gerçek dakika."
            action={
              <Button
                size="sm"
                onClick={() => {
                  setEditingCapacity(undefined);
                  setCapacityDialog(true);
                }}
                disabled={!stations.length || !shifts.length}
                data-testid="button-add-capacity"
              >
                <Plus className="size-3.5" /> Kapasite ekle
              </Button>
            }
          />
          {configuration.isLoading ? (
            <LoadingState />
          ) : capacities.length ? (
            <div className="divide-y divide-border">
              {capacities.map((capacity) => (
                <div key={capacity.id} className="flex items-center justify-between gap-3 px-4 py-3" data-testid={`row-capacity-${capacity.id}`}>
                  <div>
                    <p className="text-xs font-semibold">{capacity.stationName} <span className="font-normal text-muted-foreground">· {capacity.shiftName}</span></p>
                    <p className="mt-1 text-[10px] text-muted-foreground">{formatQuantity(capacity.availableMinutesPerDay)} uygun dakika / çalışma günü</p>
                  </div>
                  <div className="flex gap-1">
                    <Button variant="outline" size="icon" className="size-7" onClick={() => { setEditingCapacity(capacity); setCapacityDialog(true); }} aria-label={`${capacity.stationName} kapasitesini düzenle`} data-testid={`button-edit-capacity-${capacity.id}`}>
                      <Pencil className="size-3" />
                    </Button>
                    <Button variant="ghost" size="icon" className="size-7 text-slate-500 hover:text-red-700" onClick={() => removeCapacity(capacity)} aria-label={`${capacity.stationName} kapasitesini sil`} data-testid={`button-delete-capacity-${capacity.id}`}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="Kapasite kaydı yok" detail="Her reçete istasyonu için en az bir vardiya kapasitesi tanımlayın." />
          )}
        </ManufacturingPanel>
      </div>

      <ManufacturingPanel>
        <PanelHeading
          title="MRP stok bakiyeleri"
          detail="MRP yalnızca burada kaydedilmiş gerçek miktarları kullanır. Eksik malzeme bakiyesi sıfır varsayılmaz; çalıştırmayı engeller."
        />
        <div className="border-b border-border bg-slate-50/70 p-4">
          <InventoryEditor
            key={editingBalance?.id ?? "new-balance"}
            balance={editingBalance}
            pending={saveBalance.isPending}
            onSave={saveStock}
          />
          {editingBalance ? (
            <Button variant="link" className="mt-1 h-7 px-0 text-[10px]" onClick={() => setEditingBalance(undefined)} data-testid="button-cancel-edit-stock">
              Düzenlemeyi kapat
            </Button>
          ) : null}
          {saveBalance.error ? <p className="mt-2 text-xs text-red-700">{errorMessage(saveBalance.error)}</p> : null}
        </div>
        {balances.isLoading ? (
          <LoadingState />
        ) : balances.isError ? (
          <div className="p-3"><QueryError onRetry={() => void balances.refetch()} /></div>
        ) : balances.data?.length ? (
          <div className="divide-y divide-border">
            {balances.data.map((balance) => (
              <div key={balance.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5" data-testid={`row-stock-balance-${balance.id}`}>
                <div>
                  <p className="text-xs font-semibold">{balance.materialName}</p>
                  <p className="text-[10px] text-muted-foreground">Eldeki bakiye</p>
                </div>
                <div className="flex items-center gap-3">
                  <p className="text-xs font-bold text-[#18324c]">{formatQuantity(balance.quantityOnHand)} {balance.unit}</p>
                  <Button variant="outline" size="sm" className="h-7" onClick={() => setEditingBalance(balance)} data-testid={`button-edit-stock-${balance.id}`}>
                    <Pencil className="size-3" /> Düzenle
                  </Button>
                  <Button variant="ghost" size="icon" className="size-7 text-slate-500 hover:text-red-700" onClick={() => removeBalance(balance)} aria-label={`${balance.materialName} stok bakiyesini sil`} data-testid={`button-delete-stock-${balance.id}`}>
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="Stok bakiyesi kaydedilmemiş" detail="Bileşenlerin eldeki miktarını kaydedin. Gerçekten sıfır stok varsa 0 girin." />
        )}
      </ManufacturingPanel>

      <Dialog open={stationDialog} onOpenChange={(open) => { setStationDialog(open); if (!open) setEditingStation(undefined); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingStation ? "İstasyonu düzenle" : "Yeni istasyon"}</DialogTitle>
            <DialogDescription>İstasyon adı ve aktiflik bilgisi reçete rotalarında kullanılır.</DialogDescription>
          </DialogHeader>
          <StationEditor
            key={editingStation?.id ?? "new-station"}
            station={editingStation}
            pending={createStation.isPending || updateStation.isPending}
            onSave={saveStation}
          />
          {createStation.error || updateStation.error ? (
            <p className="text-xs text-red-700" role="alert">{errorMessage(createStation.error ?? updateStation.error)}</p>
          ) : null}
        </DialogContent>
      </Dialog>
      <Dialog open={shiftDialog} onOpenChange={(open) => { setShiftDialog(open); if (!open) setEditingShift(undefined); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingShift ? "Vardiyayı düzenle" : "Yeni vardiya"}</DialogTitle>
            <DialogDescription>Kod, saat, mola süresi ve çalışma günlerini kaydedin. Önceden eklenen vardiyalara kodu buradan verebilirsiniz.</DialogDescription>
          </DialogHeader>
          <ShiftEditor
            key={editingShift?.id ?? "new-shift"}
            shift={editingShift}
            pending={createShift.isPending || updateShift.isPending}
            onSave={saveShift}
          />
          {createShift.error || updateShift.error ? (
            <p className="text-xs text-red-700" role="alert">{errorMessage(createShift.error ?? updateShift.error)}</p>
          ) : null}
        </DialogContent>
      </Dialog>
      <Dialog open={capacityDialog} onOpenChange={(open) => { setCapacityDialog(open); if (!open) setEditingCapacity(undefined); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingCapacity ? "Kapasiteyi düzenle" : "Yeni istasyon kapasitesi"}</DialogTitle>
            <DialogDescription>Bu dakika değeri seçilen vardiyanın çalışma günlerinde kullanılabilir sayılır.</DialogDescription>
          </DialogHeader>
          <CapacityEditor
            key={editingCapacity?.id ?? "new-capacity"}
            stations={stations.filter((station) => station.active)}
            shifts={shifts}
            capacity={editingCapacity}
            pending={createCapacity.isPending || updateCapacity.isPending}
            onSave={saveCapacity}
          />
          {createCapacity.error || updateCapacity.error ? (
            <p className="text-xs text-red-700" role="alert">{errorMessage(createCapacity.error ?? updateCapacity.error)}</p>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}