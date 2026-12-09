import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useFieldArray, useForm } from "react-hook-form";
import {
  getGetMrpRecipeQueryKey,
  getGetMrpRecipesQueryKey,
  useCreateMrpRecipe,
  useDeleteMrpRecipe,
  useGetMrpRecipe,
  useGetMrpRecipes,
  useGetProductionConfiguration,
  useGetStockCards,
  useUpdateMrpRecipe,
  type MrpRecipe,
  type MrpRecipeInput,
} from "@workspace/api-client-react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { ExcelImportPanel, type ExcelImportPanelProps } from "@/components/excel-import";
import { mrpRecipeTemplate, parseMrpRecipeWorkbook } from "./excel-import-policy";
import {
  EmptyState,
  errorMessage,
  formatDateTime,
  formatQuantity,
  LoadingState,
  ManufacturingHeader,
  ManufacturingPanel,
  PanelHeading,
  QueryError,
} from "./manufacturing-ui";

type RecipeFormValue = {
  productName: string;
  stockCardId: string;
  components: Array<{
    materialName: string;
    unit: string;
    stockCardId: string;
    quantityPerUnit: string;
    scrapPercent: string;
    subassemblyRecipeId: string;
  }>;
  operations: Array<{
    sequence: string;
    name: string;
    stationId: string;
    setupMinutes: string;
    runMinutesPerUnit: string;
    wageRateType: MrpRecipeInput["operations"][number]["wageRateType"];
  }>;
};

const MrpRecipeExcelImportPanel = (props: ExcelImportPanelProps<MrpRecipeInput>) => (
  <ExcelImportPanel {...props} />
);

function RecipeEditor({
  recipe,
  stations,
  recipes,
  stockCards,
  pending,
  error,
  onSave,
}: {
  recipe?: MrpRecipe;
  stations: Array<{ id: string; code: string; name: string; active: boolean }>;
  recipes: MrpRecipe[];
  stockCards: Array<{ id: string; code: string; name: string; mainUnit: string }>;
  pending: boolean;
  error?: string;
  onSave: (value: MrpRecipeInput) => void;
}) {
  const form = useForm<RecipeFormValue>({ defaultValues: recipeInput(recipe) });
  const components = useFieldArray({ control: form.control, name: "components" });
  const operations = useFieldArray({ control: form.control, name: "operations" });

  useEffect(() => {
    form.reset(recipeInput(recipe));
  }, [form, recipe]);

  return (
    <Form {...form}>
      <form
        className="space-y-4"
        onSubmit={form.handleSubmit((value) => onSave(toRecipeInput(value)))}
        data-testid="form-recipe"
      >
        <label className="block">
          <span className="control-label">Ürün adı</span>
          <Input
            required
            {...form.register("productName", { required: true })}
            placeholder="Örn. Montajlı gövde"
            data-testid="input-recipe-product"
          />
        </label>
        <label className="block">
          <span className="control-label">Ürün stok kartı · iş emri eşleştirmesi</span>
          <select
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            {...form.register("stockCardId", {
              onChange: (event) => {
                const card = stockCards.find((item) => item.id === event.target.value);
                if (card) {
                  form.setValue("productName", card.name, { shouldValidate: true });
                }
              },
            })}
            data-testid="select-recipe-stock-card"
          >
            <option value="">Stok kartı seçmeden devam et</option>
            {stockCards.map((card) => (
              <option key={card.id} value={card.id}>
                {card.code} · {card.name} ({card.mainUnit})
              </option>
            ))}
          </select>
          <span className="mt-1 block text-[10px] text-muted-foreground">
            Seçilen kartın adı ürün adıyla eşleşir. MRP kullanılabilir bakiyeyi normal depolardaki stok hareketlerinden hesaplar.
          </span>
        </label>

        <section className="rounded-md border border-border">
          <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2.5">
            <div>
              <h3 className="text-xs font-bold text-[#18324c]">Reçete bileşenleri</h3>
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                Fire oranı, gereken miktara ayrıca eklenir.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              className="h-7 text-[10px]"
              onClick={() =>
                components.append({
                  materialName: "",
                  unit: "",
                  stockCardId: "",
                  quantityPerUnit: "",
                  scrapPercent: "",
                  subassemblyRecipeId: "",
                })
              }
              data-testid="button-add-recipe-component"
            >
              <Plus className="size-3" /> Malzeme ekle
            </Button>
          </div>
          <div className="space-y-2 p-3">
            {components.fields.map((field, index) => (
              <div
                key={field.id}
                className="grid gap-2 rounded-md bg-slate-50 p-2 sm:grid-cols-[1.2fr_1fr_.65fr_.6fr_auto]"
                data-testid={`recipe-component-${index}`}
              >
                <label>
                  <span className="control-label">Malzeme stok kartı</span>
                  {(() => {
                    const stockCardField = form.register(
                      `components.${index}.stockCardId`,
                      {
                        onChange: (event) => {
                          const card = stockCards.find((item) => item.id === event.target.value);
                          form.setValue(`components.${index}.subassemblyRecipeId`, "");
                          form.setValue(`components.${index}.materialName`, card?.name ?? "");
                          form.setValue(`components.${index}.unit`, card?.mainUnit ?? "");
                        },
                      },
                    );
                    return (
                      <select
                        className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                        {...stockCardField}
                        required={!form.watch(`components.${index}.subassemblyRecipeId`)}
                        disabled={Boolean(form.watch(`components.${index}.subassemblyRecipeId`))}
                        data-testid={`select-component-stock-card-${index}`}
                      >
                        <option value="">Stok kartı seçin</option>
                        {stockCards.map((card) => (
                          <option key={card.id} value={card.id}>
                            {card.code} · {card.name} ({card.mainUnit})
                          </option>
                        ))}
                      </select>
                    );
                  })()}
                  <span className="mt-1 block text-[10px] text-muted-foreground">
                    {form.watch(`components.${index}.materialName`) || "Stok kartı seçimi gerekli"}
                    {form.watch(`components.${index}.unit`) ? ` · ${form.watch(`components.${index}.unit`)}` : ""}
                  </span>
                </label>
                <label>
                  <span className="control-label">Alt reçete / yarı mamül</span>
                  {(() => {
                    const linkedRecipeField = form.register(
                      `components.${index}.subassemblyRecipeId`,
                      {
                        onChange: (event) => {
                          const child = recipes.find((item) => item.id === event.target.value);
                          const card = child?.stockCardId
                            ? stockCards.find((item) => item.id === child.stockCardId)
                            : undefined;
                          form.setValue(`components.${index}.stockCardId`, "");
                          if (child && card) {
                            form.setValue(`components.${index}.materialName`, child.productName);
                            form.setValue(`components.${index}.unit`, card.mainUnit);
                          } else {
                            form.setValue(`components.${index}.materialName`, "");
                            form.setValue(`components.${index}.unit`, "");
                          }
                        },
                      },
                    );
                    return (
                      <select
                        className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                        {...linkedRecipeField}
                        required={!form.watch(`components.${index}.stockCardId`)}
                        data-testid={`select-component-subassembly-${index}`}
                      >
                        <option value="">Hammadde / dış malzeme</option>
                        {recipes
                          .filter((item) => item.id !== recipe?.id && item.stockCardId)
                          .map((item) => {
                            const card = stockCards.find((candidate) => candidate.id === item.stockCardId);
                            return (
                              <option key={item.id} value={item.id}>
                                {card?.code ?? ""} · {item.productName}
                              </option>
                            );
                          })}
                      </select>
                    );
                  })()}
                </label>
                <label>
                  <span className="control-label">Ürün başına</span>
                  <Input
                    required
                    type="number"
                    min="0.0001"
                    step="0.0001"
                    {...form.register(`components.${index}.quantityPerUnit`, {
                      valueAsNumber: true,
                      min: 0.0001,
                    })}
                    data-testid={`input-component-quantity-${index}`}
                  />
                </label>
                <label>
                  <span className="control-label">Fire %</span>
                  <Input
                    required
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    {...form.register(`components.${index}.scrapPercent`, {
                      valueAsNumber: true,
                      min: 0,
                      max: 100,
                    })}
                    data-testid={`input-component-scrap-${index}`}
                  />
                </label>
                <div className="flex items-end justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8 text-slate-500 hover:text-red-700"
                    disabled={components.fields.length <= 1}
                    onClick={() => components.remove(index)}
                    aria-label="Malzemeyi kaldır"
                    data-testid={`button-remove-component-${index}`}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-md border border-border">
          <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2.5">
            <div>
              <h3 className="text-xs font-bold text-[#18324c]">Operasyon rotası</h3>
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                İstasyon, kurulum süresi ve ürün başına çalışma süresini tanımlayın.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              className="h-7 text-[10px]"
              onClick={() =>
                operations.append({
                  sequence: String(operations.fields.length + 1),
                  name: "",
                  stationId: "",
                  setupMinutes: "",
                  runMinutesPerUnit: "",
                  wageRateType: "normal",
                })
              }
              data-testid="button-add-recipe-operation"
            >
              <Plus className="size-3" /> Adım ekle
            </Button>
          </div>
          <div className="space-y-2 p-3">
            {!stations.length ? (
              <p className="rounded-md bg-amber-50 p-3 text-[10px] leading-4 text-amber-900">
                Operasyon eklemek için önce Üretim Tanımları bölümünde aktif bir istasyon kaydedin.
              </p>
            ) : null}
            {operations.fields.map((field, index) => (
              <div
                key={field.id}
                className="grid gap-2 rounded-md bg-slate-50 p-2 sm:grid-cols-[.45fr_1fr_1.05fr_.65fr_.7fr_1.15fr_auto]"
                data-testid={`recipe-operation-${index}`}
              >
                <label>
                  <span className="control-label">Sıra</span>
                  <Input
                    required
                    type="number"
                    min="1"
                    {...form.register(`operations.${index}.sequence`, {
                      valueAsNumber: true,
                      min: 1,
                    })}
                    data-testid={`input-operation-sequence-${index}`}
                  />
                </label>
                <label>
                  <span className="control-label">Operasyon</span>
                  <Input
                    required
                    {...form.register(`operations.${index}.name`, { required: true })}
                    placeholder="Kesim"
                    data-testid={`input-operation-name-${index}`}
                  />
                </label>
                <label>
                  <span className="control-label">İstasyon</span>
                  <select
                    className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                    required
                    {...form.register(`operations.${index}.stationId`, {
                      required: true,
                    })}
                    data-testid={`select-operation-station-${index}`}
                  >
                    <option value="">İstasyon seçin</option>
                    {stations.map((station) => (
                      <option key={station.id} value={station.id}>
                        {station.code} · {station.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="control-label">Kurulum dk</span>
                  <Input
                    required
                    type="number"
                    min="0"
                    {...form.register(`operations.${index}.setupMinutes`, {
                      valueAsNumber: true,
                      min: 0,
                    })}
                    data-testid={`input-operation-setup-${index}`}
                  />
                </label>
                <label>
                  <span className="control-label">Birim dk</span>
                  <Input
                    required
                    type="number"
                    min="0.0001"
                    step="0.0001"
                    {...form.register(`operations.${index}.runMinutesPerUnit`, {
                      valueAsNumber: true,
                      min: 0.0001,
                    })}
                    data-testid={`input-operation-run-${index}`}
                  />
                </label>
                <label>
                  <span className="control-label">Ücret türü</span>
                  <select
                    className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                    {...form.register(`operations.${index}.wageRateType`)}
                    data-testid={`select-operation-wage-rate-${index}`}
                  >
                    <option value="normal">Normal · 1,00×</option>
                    <option value="extra_time">Fazla süre · 1,25×</option>
                    <option value="overtime">Fazla çalışma · 1,50×</option>
                  </select>
                </label>
                <div className="flex items-end justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8 text-slate-500 hover:text-red-700"
                    disabled={operations.fields.length <= 1}
                    onClick={() => operations.remove(index)}
                    aria-label="Operasyonu kaldır"
                    data-testid={`button-remove-operation-${index}`}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {error ? (
          <p className="rounded-md bg-red-50 p-2.5 text-xs text-red-800" role="alert">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="submit" disabled={pending} data-testid="button-save-recipe">
            {pending ? "Kaydediliyor…" : "Reçeteyi kaydet"}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}

export function MrpRecipesPage() {
  const client = useQueryClient();
  const recipes = useGetMrpRecipes();
  const stockCardsQuery = useGetStockCards();
  const configuration = useGetProductionConfiguration();
  const create = useCreateMrpRecipe();
  const update = useUpdateMrpRecipe();
  const remove = useDeleteMrpRecipe();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<MrpRecipe>();
  const [notice, setNotice] = useState("");
  const stations = (configuration.data?.stations ?? []).filter((station) => station.active);
  const stockCards = (stockCardsQuery.data ?? []).map((card) => ({
    id: card.id,
    code: card.code,
    name: card.name,
    mainUnit: card.mainUnit,
  }));
  const editingDetail = useGetMrpRecipe(editing?.id ?? "", {
    query: { queryKey: getGetMrpRecipeQueryKey(editing?.id ?? ""), enabled: Boolean(open && editing) },
  });
  const pending = create.isPending || update.isPending;
  const invalidateRecipes = (recipeId?: string) => {
    void client.invalidateQueries({ queryKey: getGetMrpRecipesQueryKey() });
    if (recipeId) {
      void client.invalidateQueries({ queryKey: getGetMrpRecipeQueryKey(recipeId) });
    }
  };
  const save = (data: MrpRecipeInput) => {
    const onSuccess = (recipe: MrpRecipe) => {
      invalidateRecipes(recipe.id);
      setOpen(false);
      setEditing(undefined);
      setNotice("Reçete kaydedildi.");
    };
    if (editing) update.mutate({ id: editing.id, data }, { onSuccess });
    else create.mutate({ data }, { onSuccess });
  };
  const deleteRecipe = (recipe: MrpRecipe) => {
    if (!window.confirm(`${recipe.productName} reçetesini silmek istediğinize emin misiniz?`)) {
      return;
    }
    remove.mutate(
      { id: recipe.id },
      {
        onSuccess: () => {
          invalidateRecipes(recipe.id);
          setNotice("Reçete silindi.");
        },
      },
    );
  };

  return (
    <div className="animate-rise">
      <ManufacturingHeader
        eyebrow="Ürün tanımları"
        title="Reçeteler"
        description="Ürün başına gerçek malzeme tüketimini, fireyi ve operasyon rotasını yönetin."
        action={
          <Button
            onClick={() => {
              setEditing(undefined);
              setOpen(true);
            }}
            data-testid="button-new-recipe"
          >
            <Plus className="size-4" /> Yeni reçete
          </Button>
        }
      />
      {notice ? (
        <p className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800" data-testid="status-recipe-save">
          {notice}
        </p>
      ) : null}
      {remove.error ? (
        <p className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert" data-testid="error-delete-recipe">
          {errorMessage(remove.error)}
        </p>
      ) : null}
      <MrpRecipeExcelImportPanel
        title="MRP reçetelerini Excel'den ekle"
        description="Ürün, bileşen ve operasyonları üç sayfalı şablonla aktarın. Referans stok/istasyon kodları mevcut olmalı; yarı mamül MRP reçetelerini önce ekleyin."
        fileName="mrp-receteleri-sablonu"
        testId="mrp-recipes"
        sheets={mrpRecipeTemplate}
        existingKeys={(recipes.data ?? []).map((recipe) => recipe.stockCardId ?? recipe.productName)}
        getKey={(recipe) => recipe.stockCardId ?? recipe.productName}
        parseWorkbook={(workbook) => parseMrpRecipeWorkbook(workbook, {
          stockCards: stockCardsQuery.data ?? [],
          recipes: recipes.data ?? [],
          stations,
        })}
        importRecord={async (data) => { await create.mutateAsync({ data }); }}
        onImported={() => invalidateRecipes()}
        disabled={recipes.isLoading || recipes.isError || stockCardsQuery.isLoading || stockCardsQuery.isError || configuration.isLoading || configuration.isError}
      />
      <ManufacturingPanel>
        <PanelHeading
          title="Kayıtlı ürün reçeteleri"
          detail="MRP, ürün adıyla eşleşen reçetenin malzeme ve operasyon adımlarını kullanır."
        />
        {recipes.isLoading ? (
          <LoadingState />
        ) : recipes.isError ? (
          <div className="p-3">
            <QueryError onRetry={() => void recipes.refetch()} />
          </div>
        ) : recipes.data?.length ? (
          <div className="divide-y divide-border">
            {recipes.data.map((recipe) => (
              <article
                key={recipe.id}
                className="grid gap-3 p-4 xl:grid-cols-[1.1fr_1fr_1fr_auto]"
                data-testid={`recipe-card-${recipe.id}`}
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-[#18324c]">{recipe.productName}</h3>
                    {recipe.stockCardId ? (
                      <Badge variant="outline" className="text-[9px]">
                        Stok kartı: {stockCards.find((card) => card.id === recipe.stockCardId)?.code ?? "bağlı"}
                      </Badge>
                    ) : null}
                    <Badge variant="secondary" className="text-[9px]">
                      {recipe.components.length} malzeme · {recipe.operations.length} adım
                    </Badge>
                  </div>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Güncellendi {formatDateTime(recipe.updatedAt.toString())}
                  </p>
                </div>
                <div>
                  <p className="control-label">Malzeme tüketimi / ürün</p>
                  <ul className="space-y-1">
                    {recipe.components.map((component) => (
                      <li
                        key={component.id}
                        className="text-[10px] text-slate-700"
                        data-testid={`recipe-material-${component.id}`}
                      >
                        {component.materialName}: {formatQuantity(component.quantityPerUnit)} {component.unit}
                        {component.subassemblyRecipeId ? " · yarı mamül reçetesi" : ""}
                        {component.scrapPercent ? ` · %${formatQuantity(component.scrapPercent)} fire` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="control-label">Operasyon rotası</p>
                  <ol className="space-y-1">
                    {recipe.operations.map((operation) => (
                      <li
                        key={operation.id}
                        className="text-[10px] text-slate-700"
                        data-testid={`recipe-step-${operation.id}`}
                      >
                        {operation.sequence}. {operation.name} · {operation.stationName}
                        <span className="text-muted-foreground">
                          {" "}({operation.setupMinutes} dk kurulum + {formatQuantity(operation.runMinutesPerUnit)} dk/adet · {wageRateLabel(operation.wageRateType)})
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
                <div className="flex items-start justify-end gap-1">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8"
                    onClick={() => {
                      setEditing(recipe);
                      setOpen(true);
                    }}
                    data-testid={`button-edit-recipe-${recipe.id}`}
                  >
                    <Pencil className="size-3.5" /> Düzenle
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-slate-500 hover:text-red-700"
                    onClick={() => deleteRecipe(recipe)}
                    disabled={remove.isPending}
                    aria-label={`${recipe.productName} reçetesini sil`}
                    data-testid={`button-delete-recipe-${recipe.id}`}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState
            title="Henüz reçete yok"
            detail="Bir ürün reçetesi oluşturun. MRP, sipariş ürün adıyla eşleşen reçeteleri kullanır."
          />
        )}
      </ManufacturingPanel>
      {configuration.isError ? (
        <div className="mt-3">
          <QueryError
            message="İstasyonlar alınamadı; operasyon adımlarını kaydetmek için istasyon verisi gerekir."
            onRetry={() => void configuration.refetch()}
          />
        </div>
      ) : null}
      <Dialog
        open={open}
        onOpenChange={(value) => {
          setOpen(value);
          if (!value) setEditing(undefined);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Reçeteyi düzenle" : "Yeni ürün reçetesi"}</DialogTitle>
            <DialogDescription>
              Bileşen miktarları bir ürün içindir; MRP sipariş miktarı ve fire oranıyla çarpar.
            </DialogDescription>
          </DialogHeader>
          {editingDetail.isError ? (
            <p className="rounded-md bg-red-50 p-2.5 text-xs text-red-800" role="alert">
              {errorMessage(editingDetail.error)}
            </p>
          ) : null}
          <RecipeEditor
            key={editing?.id ?? "new"}
            recipe={editingDetail.data ?? editing}
            stations={stations}
            recipes={recipes.data ?? []}
            stockCards={stockCards}
            pending={pending}
            error={
              create.error || update.error
                ? errorMessage(create.error ?? update.error)
                : undefined
            }
            onSave={save}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function recipeInput(recipe?: MrpRecipe): RecipeFormValue {
  if (!recipe) return newRecipe;
  return {
    productName: recipe.productName,
    stockCardId: recipe.stockCardId ?? "",
    components: recipe.components.map(
      ({ materialName, unit, stockCardId, quantityPerUnit, scrapPercent, subassemblyRecipeId }) => ({
        materialName,
        unit,
        stockCardId: stockCardId ?? "",
        quantityPerUnit: String(quantityPerUnit),
        scrapPercent: String(scrapPercent),
        subassemblyRecipeId: subassemblyRecipeId ?? "",
      }),
    ),
    operations: recipe.operations.map(
      ({ sequence, name, stationId, setupMinutes, runMinutesPerUnit, wageRateType }) => ({
        sequence: String(sequence),
        name,
        stationId,
        setupMinutes: String(setupMinutes),
        runMinutesPerUnit: String(runMinutesPerUnit),
        wageRateType,
      }),
    ),
  };
}

function toRecipeInput(value: RecipeFormValue): MrpRecipeInput {
  return {
    productName: value.productName,
    stockCardId: value.stockCardId || null,
    components: value.components.map((component) => ({
      materialName: component.materialName,
      unit: component.unit,
      stockCardId: component.stockCardId || null,
      quantityPerUnit: Number(component.quantityPerUnit),
      scrapPercent: Number(component.scrapPercent),
      subassemblyRecipeId: component.subassemblyRecipeId || null,
    })),
    operations: value.operations.map((operation) => ({
      sequence: Number(operation.sequence),
      name: operation.name,
      stationId: operation.stationId,
      setupMinutes: Number(operation.setupMinutes),
      runMinutesPerUnit: Number(operation.runMinutesPerUnit),
      wageRateType: operation.wageRateType,
    })),
  };
}

const newRecipe: RecipeFormValue = {
  productName: "",
  stockCardId: "",
  components: [{
    materialName: "",
    unit: "",
    stockCardId: "",
    quantityPerUnit: "",
    scrapPercent: "",
    subassemblyRecipeId: "",
  }],
  operations: [
    {
      sequence: "1",
      name: "",
      stationId: "",
      setupMinutes: "",
      runMinutesPerUnit: "",
      wageRateType: "normal",
    },
  ],
};

function wageRateLabel(rate: MrpRecipeInput["operations"][number]["wageRateType"]) {
  if (rate === "extra_time") return "1,25×";
  if (rate === "overtime") return "1,50×";
  return "1,00×";
}