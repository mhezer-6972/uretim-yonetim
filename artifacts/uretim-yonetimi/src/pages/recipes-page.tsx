import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import { zodResolver } from '@hookform/resolvers/zod';
import { useFieldArray, useForm, type FieldErrors, type UseFormRegister, type Control, type UseFormSetValue, type UseFormWatch } from 'react-hook-form';
import { z } from 'zod';
import { ArrowDown, ArrowLeft, ArrowUp, Boxes, Check, ChevronDown, ChevronRight, CircleAlert, Layers3, Pencil, Plus, RefreshCw, Search, Trash2, Workflow } from 'lucide-react';
import {
  getGetRecipeQueryKey, getGetRecipesQueryKey, getGetRecipeTreeQueryKey,
  useCreateRecipe, useDeleteRecipe, useGetOperationDefinitions, useGetRecipe, useGetRecipes, useGetRecipeTree, useGetStockCards, useGetWorkCenters, useUpdateRecipe,
  type Recipe, type RecipeInput, type RecipeSummary, type RecipeUpdate, type StockCard, type WorkCenter, type OperationDefinition,
} from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { ExcelImportPanel, type ExcelImportPanelProps } from '@/components/excel-import';
import { RecipeComponentTree } from '@/components/recipe-component-tree';
import { parseStockRecipeWorkbook, stockRecipeTemplate } from './excel-import-policy';

const StockRecipeExcelImportPanel = (props: ExcelImportPanelProps<RecipeInput>) => (
  <ExcelImportPanel {...props} />
);

const required = (label: string) => z.string().trim().min(1, `${label} gerekli.`);
const positive = (label: string) => z.number({ invalid_type_error: `${label} geçerli bir sayı olmalı.` }).finite().positive(`${label} sıfırdan büyük olmalı.`);
const nonnegative = (label: string) => z.number({ invalid_type_error: `${label} geçerli bir sayı olmalı.` }).finite().min(0, `${label} negatif olamaz.`);
const percent = (label: string) => nonnegative(label).max(100, `${label} en fazla 100 olabilir.`);
const componentSchema = z.object({
  kind: z.enum(['material', 'subassembly']),
  legacyUnlinked: z.boolean(),
  stockCardId: z.string(),
  materialName: z.string(),
  childRecipeId: z.string(),
  quantityPerBatch: positive('Miktar'),
  unit: required('Birim'),
  wastePercent: percent('Fire oranı'),
  unitCost: nonnegative('Birim maliyet'),
}).superRefine((row, ctx) => {
  if (row.kind === 'subassembly' && !row.childRecipeId) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['childRecipeId'], message: 'Alt reçete seçin.' });
});
const operationSchema = z.object({
  name: required('Operasyon adı'),
  station: z.string(),
  workCenterId: z.string(),
  operationDefinitionId: z.string(),
  notes: z.string(),
  setupMinutes: nonnegative('Hazırlık süresi'),
  runMinutes: nonnegative('İşlem süresi'),
});
const schema = z.object({
  code: required('Reçete kodu'),
  name: required('Reçete adı'),
  productName: required('Ürün'),
  stockCardId: z.string(),
  baseQuantity: positive('Baz miktar'),
  unit: required('Birim'),
  wastePercent: percent('Fire oranı'),
  operationCost: nonnegative('Operasyon maliyeti'),
  components: z.array(componentSchema),
  operations: z.array(operationSchema),
});
type FormValues = z.infer<typeof schema>;

const emptyValues: FormValues = {
  code: '', name: '', productName: '', stockCardId: '', baseQuantity: 1, unit: 'adet', wastePercent: 0, operationCost: 0,
  components: [], operations: [],
};
const fromRecipe = (recipe: Recipe): FormValues => ({
  code: recipe.code, name: recipe.name, productName: recipe.productName, stockCardId: recipe.stockCardId ?? '', baseQuantity: recipe.baseQuantity,
  unit: recipe.unit, wastePercent: recipe.wastePercent, operationCost: recipe.operationCost,
  components: [...recipe.components].sort((a, b) => a.position - b.position).map((item) => ({
    kind: item.kind, legacyUnlinked: item.kind === 'material' && !item.stockCardId, stockCardId: item.stockCardId ?? '', materialName: item.materialName ?? '', childRecipeId: item.childRecipeId ?? '',
    quantityPerBatch: item.quantityPerBatch, unit: item.unit, wastePercent: item.wastePercent, unitCost: item.unitCost,
  })),
  operations: [...recipe.operations].sort((a, b) => a.sequence - b.sequence).map((item) => ({
    name: item.name, station: item.station ?? '', workCenterId: item.workCenterId ?? '', operationDefinitionId: item.operationDefinitionId ?? '', notes: item.notes ?? '',
    setupMinutes: item.setupMinutes, runMinutes: item.runMinutes,
  })),
});
const recipeValues = (value: FormValues) => ({
  ...value,
  code: value.code.trim(), name: value.name.trim(), productName: value.productName.trim(), unit: value.unit.trim(),
  operations: value.operations.map((item) => ({
    name: item.name.trim(), station: item.station.trim() || null, workCenterId: item.workCenterId || null, operationDefinitionId: item.operationDefinitionId || null, notes: item.notes.trim() || null,
    setupMinutes: item.setupMinutes, runMinutes: item.runMinutes,
  })),
});
const toCreateInput = (value: FormValues): RecipeInput => ({
  ...recipeValues(value),
  stockCardId: value.stockCardId,
  components: value.components.map((item) => item.kind === 'material' ? ({
    kind: 'material' as const, stockCardId: item.stockCardId, quantityPerBatch: item.quantityPerBatch,
    unit: item.unit.trim(), wastePercent: item.wastePercent, unitCost: item.unitCost,
  }) : ({
    kind: 'subassembly' as const, childRecipeId: item.childRecipeId, quantityPerBatch: item.quantityPerBatch,
    unit: item.unit.trim(), wastePercent: item.wastePercent, unitCost: item.unitCost,
  })),
});
const toUpdateInput = (value: FormValues): RecipeUpdate => ({
  ...recipeValues(value),
  stockCardId: value.stockCardId || null,
  components: value.components.map((item) => item.kind === 'material' ? ({
    kind: 'material' as const, stockCardId: item.stockCardId || null, materialName: item.materialName.trim() || null,
    quantityPerBatch: item.quantityPerBatch, unit: item.unit.trim(), wastePercent: item.wastePercent, unitCost: item.unitCost,
  }) : ({
    kind: 'subassembly' as const, childRecipeId: item.childRecipeId, quantityPerBatch: item.quantityPerBatch,
    unit: item.unit.trim(), wastePercent: item.wastePercent, unitCost: item.unitCost,
  })),
});
const numberFormat = (value: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 }).format(value);
const errorMessage = (reason: unknown) => reason instanceof Error ? reason.message : 'İşlem tamamlanamadı. Tekrar deneyin.';
const selectClass = 'flex h-9 w-full rounded-md border border-input bg-card px-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';
const smallButton = 'h-8 rounded-md text-xs';

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return <label className="block min-w-0"><span className="control-label">{label}</span>{children}{error && <span role="alert" className="mt-1 block text-[11px] text-red-700">{error}</span>}</label>;
}
function StateBlock({ kind, onRetry, onCreate }: { kind: 'loading' | 'error' | 'empty'; onRetry?: () => void; onCreate?: () => void }) {
  if (kind === 'loading') return <div className="space-y-2 p-4" data-testid="recipes-loading">{Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-16 w-full" />)}</div>;
  return <div className="flex min-h-52 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card p-6 text-center" data-testid={`recipes-${kind}`}>
    {kind === 'error' ? <CircleAlert className="size-7 text-red-600" /> : <Boxes className="size-7 text-sky-600" />}
    <h3 className="mt-3 text-sm font-semibold text-[#18324c]">{kind === 'error' ? 'Reçeteler yüklenemedi' : 'Henüz reçete yok'}</h3>
    <p className="mt-1 max-w-sm text-xs text-muted-foreground">{kind === 'error' ? 'Bağlantıyı kontrol edip yeniden deneyin.' : 'Ürün bileşenlerini ve operasyon sırasını tanımlamak için ilk reçetenizi oluşturun.'}</p>
    {kind === 'error' && onRetry && <Button variant="outline" onClick={onRetry} className="mt-4 h-8 text-xs" data-testid="button-retry-recipes"><RefreshCw className="size-3.5" /> Tekrar dene</Button>}
    {kind === 'empty' && onCreate && <Button onClick={onCreate} className="mt-4 h-8 bg-[#237ca8] text-xs hover:bg-[#1b678d]" data-testid="button-empty-create-recipe"><Plus className="size-3.5" /> Reçete oluştur</Button>}
  </div>;
}
function RecipeForm({ initial, recipes, stockCards, onSave, onCancel, pending, serverError }: {
  initial?: Recipe; recipes: RecipeSummary[]; stockCards: StockCard[]; onSave: (value: FormValues) => void; onCancel: () => void; pending: boolean; serverError?: string;
}) {
  const workCenters = useGetWorkCenters();
  const operationDefinitions = useGetOperationDefinitions();
  const { register, control, watch, handleSubmit, setValue, setError, formState: { errors, dirtyFields } } = useForm<FormValues>({
    resolver: zodResolver(schema), defaultValues: initial ? fromRecipe(initial) : emptyValues,
  });
  const components = useFieldArray({ control, name: 'components' });
  const operations = useFieldArray({ control, name: 'operations' });
  const available = recipes.filter((recipe) => recipe.id !== initial?.id);
  const selectedStockCardId = watch('stockCardId');
  const [stockCardPickerOpen, setStockCardPickerOpen] = useState(false);
  const [stockCardSearch, setStockCardSearch] = useState('');
  const selectedStockCard = stockCards.find((card) => card.id === selectedStockCardId);
  const onFinishedCardChange = (id: string) => {
    const card = stockCards.find((item) => item.id === id);
    setValue('stockCardId', id, { shouldDirty: true, shouldValidate: true });
    setValue('productName', card?.name ?? '', { shouldDirty: true, shouldValidate: true });
    if (card) setValue('unit', card.mainUnit, { shouldDirty: true, shouldValidate: true });
  };
  return <form onSubmit={handleSubmit((value) => {
    if (!initial && !value.stockCardId) {
      setError('stockCardId', { type: 'manual', message: 'Mamul stok kartı seçin.' });
      return;
    }
    const missingComponent = value.components.findIndex((item) => item.kind === 'material' && (!item.stockCardId && (!initial || !item.materialName.trim())));
    if (missingComponent !== -1) {
      if (!initial) setError(`components.${missingComponent}.stockCardId`, { type: 'manual', message: 'Malzeme stok kartı seçin.' });
      else setError(`components.${missingComponent}.materialName`, { type: 'manual', message: 'Malzeme adı gerekli.' });
      return;
    }
    onSave(value);
  })} noValidate className="space-y-5" data-testid="form-recipe">
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Reçete kodu" error={errors.code?.message}><Input {...register('code')} data-testid="input-recipe-code" /></Field>
      <Field label="Reçete adı" error={errors.name?.message}><Input {...register('name')} data-testid="input-recipe-name" /></Field>
      <Field label="Mamul stok kartı" error={errors.stockCardId?.message}>
        <Popover open={stockCardPickerOpen} onOpenChange={(open) => { setStockCardPickerOpen(open); if (!open) setStockCardSearch(''); }}>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" role="combobox" aria-expanded={stockCardPickerOpen} className={`${selectClass} justify-between text-left font-normal`} data-testid="select-recipe-stock-card">
              <span className="truncate">{selectedStockCard ? `${selectedStockCard.code} · ${selectedStockCard.name}` : initial && !initial.stockCardId ? 'Bağlantısız eski reçete' : 'Stok kartı seçin'}</span>
              <ChevronDown className="ml-2 size-4 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" sideOffset={4} className="z-[60] w-[var(--radix-popover-trigger-width)] min-w-72 p-0">
            <Command>
              <CommandInput autoFocus value={stockCardSearch} onValueChange={setStockCardSearch} placeholder="Barkod, stok kodu veya ürün adıyla ara" aria-label="Reçete mamul stok kartında barkod, kod veya ad ara" data-testid="input-search-recipe-stock-card" />
              <CommandList className="max-h-64">
                <CommandEmpty>Aramayla eşleşen stok kartı bulunamadı.</CommandEmpty>
                <CommandGroup>
                  {stockCards.map((card) => <CommandItem key={card.id} value={`${card.barcode ?? ''} ${card.code} ${card.name} ${card.id}`} onSelect={() => { onFinishedCardChange(card.id); setStockCardPickerOpen(false); setStockCardSearch(''); }} className="min-h-9 text-xs" data-testid={`option-recipe-stock-card-${card.id}`}>
                    <Check className={`size-4 ${selectedStockCardId === card.id ? 'opacity-100' : 'opacity-0'}`} />
                    <span className="truncate">{card.code} · {card.name}</span>
                  </CommandItem>)}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </Field>
      <Field label="Ürün" error={errors.productName?.message}><Input {...register('productName', { onChange: (event) => { if (event.target.value !== stockCards.find((card) => card.id === selectedStockCardId)?.name) setValue('stockCardId', '', { shouldDirty: true, shouldValidate: true }); } })} data-testid="input-recipe-product" /></Field>
      <Field label="Baz miktar" error={errors.baseQuantity?.message}><Input type="number" min="0.000001" step="any" {...register('baseQuantity', { valueAsNumber: true })} data-testid="input-recipe-base-quantity" /></Field>
      <Field label="Birim" error={errors.unit?.message}><Input {...register('unit')} data-testid="input-recipe-unit" /></Field>
      <Field label="Fire oranı (%)" error={errors.wastePercent?.message}><Input type="number" min="0" max="100" step="any" {...register('wastePercent', { valueAsNumber: true })} data-testid="input-recipe-waste-percent" /></Field>
      <Field label="Operasyon maliyeti" error={errors.operationCost?.message}><Input type="number" min="0" step="any" {...register('operationCost', { valueAsNumber: true })} data-testid="input-recipe-operation-cost" /></Field>
    </div>
    <div className="border-t border-border pt-5">
       <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-bold text-[#18324c]">Bileşen satırları</h3><p className="text-[11px] text-muted-foreground">Miktarlar, bu reçetenin bir baz partisi içindir.</p></div><Button type="button" variant="outline" className={smallButton} onClick={() => components.append({ kind: 'material', legacyUnlinked: false, stockCardId: '', materialName: '', childRecipeId: '', quantityPerBatch: 1, unit: 'adet', wastePercent: 0, unitCost: 0 })} data-testid="button-add-component"><Plus className="size-3.5" /> Bileşen ekle</Button></div>
      {components.fields.length === 0 ? <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">Bileşen eklenmedi. Malzeme veya kayıtlı bir alt reçete ekleyebilirsiniz.</p> : <div className="space-y-2">
         {components.fields.map((field, index) => <ComponentRow key={field.id} index={index} count={components.fields.length} register={register} control={control} watch={watch} setValue={setValue} errors={errors} available={available} stockCards={stockCards} dirtyCost={Boolean(dirtyFields.components?.[index]?.unitCost)} legacyAllowed={field.legacyUnlinked} onRemove={() => components.remove(index)} onMove={(to) => components.move(index, to)} />)}
      </div>}
    </div>
    <div className="border-t border-border pt-5">
       <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-bold text-[#18324c]">Operasyon adımları</h3><p className="text-[11px] text-muted-foreground">Üretim adımlarını doğru sıraya taşıyın.</p></div><Button type="button" variant="outline" className={smallButton} onClick={() => operations.append({ name: '', station: '', workCenterId: '', operationDefinitionId: '', notes: '', setupMinutes: 0, runMinutes: 0 })} data-testid="button-add-operation"><Plus className="size-3.5" /> Operasyon ekle</Button></div>
      {operations.fields.length === 0 ? <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">Henüz operasyon adımı eklenmedi.</p> : <div className="space-y-2">
        {operations.fields.map((field, index) => <div key={field.id} className="rounded-lg border border-border bg-[#F8FAFC] p-3" data-testid={`row-operation-${index}`}>
          <div className="mb-3 flex items-center justify-between"><span className="text-xs font-bold text-[#237ca8]">Adım {index + 1}</span><RowActions prefix="operation" index={index} count={operations.fields.length} onMove={(to) => operations.move(index, to)} onRemove={() => operations.remove(index)} /></div>
           <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Operasyon" error={errors.operations?.[index]?.name?.message}><Input {...register(`operations.${index}.name`)} data-testid={`input-operation-name-${index}`} /></Field>
            <Field label="İstasyon" error={errors.operations?.[index]?.station?.message}><Input {...register(`operations.${index}.station`)} data-testid={`input-operation-station-${index}`} /></Field>
             <Field label="İş merkezi"><select className={selectClass} value={watch(`operations.${index}.workCenterId`)} onChange={(event) => setValue(`operations.${index}.workCenterId`, event.target.value, { shouldDirty: true })} data-testid={`select-operation-work-center-${index}`}><option value="">İş merkezi bağlama</option>{watch(`operations.${index}.workCenterId`) && !workCenters.data?.some((center) => center.id === watch(`operations.${index}.workCenterId`)) ? <option value={watch(`operations.${index}.workCenterId`)}>Mevcut bağlantı</option> : null}{workCenters.data?.map((center: WorkCenter) => <option key={center.id} value={center.id}>{center.code} · {center.name}</option>)}</select></Field>
             <Field label="Operasyon tanımı"><select className={selectClass} value={watch(`operations.${index}.operationDefinitionId`)} onChange={(event) => setValue(`operations.${index}.operationDefinitionId`, event.target.value, { shouldDirty: true })} data-testid={`select-operation-definition-${index}`}><option value="">Tanım bağlama</option>{watch(`operations.${index}.operationDefinitionId`) && !operationDefinitions.data?.some((definition) => definition.id === watch(`operations.${index}.operationDefinitionId`)) ? <option value={watch(`operations.${index}.operationDefinitionId`)}>Mevcut bağlantı</option> : null}{operationDefinitions.data?.map((definition: OperationDefinition) => <option key={definition.id} value={definition.id}>{definition.code} · {definition.name}</option>)}</select></Field>
            <Field label="Hazırlık (dk)" error={errors.operations?.[index]?.setupMinutes?.message}><Input type="number" min="0" step="any" {...register(`operations.${index}.setupMinutes`, { valueAsNumber: true })} data-testid={`input-operation-setup-${index}`} /></Field>
            <Field label="İşlem (dk)" error={errors.operations?.[index]?.runMinutes?.message}><Input type="number" min="0" step="any" {...register(`operations.${index}.runMinutes`, { valueAsNumber: true })} data-testid={`input-operation-run-${index}`} /></Field>
            <Field label="Notlar" error={errors.operations?.[index]?.notes?.message}><Textarea {...register(`operations.${index}.notes`)} className="min-h-9 resize-y text-xs" data-testid={`input-operation-notes-${index}`} /></Field>
          </div>
        </div>)}
      </div>}
    </div>
    {serverError && <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800" data-testid="text-recipe-server-error">{serverError}</div>}
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4"><Button type="button" variant="outline" onClick={onCancel} disabled={pending} data-testid="button-cancel-recipe">Vazgeç</Button><Button type="submit" disabled={pending} className="bg-[#237ca8] hover:bg-[#1b678d]" data-testid="button-save-recipe">{pending ? 'Kaydediliyor…' : initial ? 'Değişiklikleri kaydet' : 'Reçete oluştur'}</Button></div>
  </form>;
}
function RowActions({ prefix, index, count, onMove, onRemove }: { prefix: string; index: number; count: number; onMove: (to: number) => void; onRemove: () => void }) {
  return <div className="flex gap-1">
    <Button type="button" variant="outline" size="icon" className="size-7" disabled={index === 0} onClick={() => onMove(index - 1)} aria-label="Yukarı taşı" data-testid={`button-move-${prefix}-up-${index}`}><ArrowUp className="size-3.5" /></Button>
    <Button type="button" variant="outline" size="icon" className="size-7" disabled={index === count - 1} onClick={() => onMove(index + 1)} aria-label="Aşağı taşı" data-testid={`button-move-${prefix}-down-${index}`}><ArrowDown className="size-3.5" /></Button>
    <Button type="button" variant="outline" size="icon" className="size-7 text-red-700 hover:text-red-700" onClick={onRemove} aria-label="Satırı kaldır" data-testid={`button-remove-${prefix}-${index}`}><Trash2 className="size-3.5" /></Button>
  </div>;
}
function ComponentRow({ index, count, register, control, watch, setValue, errors, available, stockCards, dirtyCost, legacyAllowed, onRemove, onMove }: {
  index: number; count: number; register: UseFormRegister<FormValues>; control: Control<FormValues>; watch: UseFormWatch<FormValues>; setValue: UseFormSetValue<FormValues>;
  errors: FieldErrors<FormValues>; available: RecipeSummary[]; stockCards: StockCard[]; dirtyCost: boolean; legacyAllowed: boolean; onRemove: () => void; onMove: (to: number) => void;
}) {
  void control;
  const kind = watch(`components.${index}.kind`);
  return <div className="rounded-lg border border-border bg-[#F8FAFC] p-3" data-testid={`row-component-${index}`}>
    <div className="mb-3 flex items-center justify-between"><span className="text-xs font-bold text-[#237ca8]">Bileşen {index + 1}</span><RowActions prefix="component" index={index} count={count} onMove={onMove} onRemove={onRemove} /></div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Tür"><select {...register(`components.${index}.kind`, { onChange: () => {
        setValue(`components.${index}.stockCardId`, '', { shouldDirty: true, shouldValidate: true });
        setValue(`components.${index}.materialName`, '', { shouldDirty: true, shouldValidate: true });
        setValue(`components.${index}.childRecipeId`, '', { shouldDirty: true, shouldValidate: true });
        setValue(`components.${index}.legacyUnlinked`, false, { shouldDirty: true });
        setValue(`components.${index}.unit`, 'adet', { shouldDirty: true });
        setValue(`components.${index}.unitCost`, 0, { shouldDirty: true });
      } })} className={selectClass} data-testid={`select-component-kind-${index}`}><option value="material">Malzeme</option><option value="subassembly">Alt reçete</option></select></Field>
      {kind === 'material' ? <>
        <Field label="Malzeme stok kartı" error={errors.components?.[index]?.stockCardId?.message}><select className={selectClass} value={watch(`components.${index}.stockCardId`)} onChange={(event) => {
          const card = stockCards.find((item) => item.id === event.target.value);
          setValue(`components.${index}.stockCardId`, event.target.value, { shouldDirty: true, shouldValidate: true });
          setValue(`components.${index}.materialName`, card?.name ?? '', { shouldDirty: true, shouldValidate: true });
          if (card) {
            setValue(`components.${index}.unit`, card.mainUnit, { shouldDirty: true });
            if (!dirtyCost) setValue(`components.${index}.unitCost`, card.purchasePrice, { shouldDirty: false });
          }
        }} data-testid={`select-component-stock-card-${index}`}><option value="">{legacyAllowed ? 'Eski serbest metin bileşeni' : 'Stok kartı seçin'}</option>{stockCards.map((card) => <option key={card.id} value={card.id}>{card.code} · {card.name}</option>)}</select></Field>
        <Field label="Malzeme adı" error={errors.components?.[index]?.materialName?.message}><Input {...register(`components.${index}.materialName`, { onChange: (event) => {
          if (event.target.value !== stockCards.find((card) => card.id === watch(`components.${index}.stockCardId`))?.name) setValue(`components.${index}.stockCardId`, '', { shouldDirty: true, shouldValidate: true });
        } })} readOnly={Boolean(watch(`components.${index}.stockCardId`)) || !legacyAllowed} data-testid={`input-component-material-${index}`} /></Field>
      </>
        : <Field label="Kayıtlı alt reçete" error={errors.components?.[index]?.childRecipeId?.message}><select {...register(`components.${index}.childRecipeId`)} className={selectClass} data-testid={`select-component-child-${index}`}><option value="">Reçete seçin</option>{available.map((recipe) => <option key={recipe.id} value={recipe.id}>{recipe.code} · {recipe.productName}</option>)}</select>{available.length === 0 && <span className="mt-1 block text-[10px] text-muted-foreground">Önce başka bir reçete kaydedin.</span>}</Field>}
      <Field label="Parti miktarı" error={errors.components?.[index]?.quantityPerBatch?.message}><Input type="number" min="0.000001" step="any" {...register(`components.${index}.quantityPerBatch`, { valueAsNumber: true })} data-testid={`input-component-quantity-${index}`} /></Field>
      <Field label="Birim" error={errors.components?.[index]?.unit?.message}><Input {...register(`components.${index}.unit`)} data-testid={`input-component-unit-${index}`} /></Field>
      <Field label="Fire (%)" error={errors.components?.[index]?.wastePercent?.message}><Input type="number" min="0" max="100" step="any" {...register(`components.${index}.wastePercent`, { valueAsNumber: true })} data-testid={`input-component-waste-${index}`} /></Field>
      <Field label="Birim maliyet" error={errors.components?.[index]?.unitCost?.message}><Input type="number" min="0" step="any" {...register(`components.${index}.unitCost`, { valueAsNumber: true })} data-testid={`input-component-cost-${index}`} /></Field>
    </div>
  </div>;
}
function RecipeDetail({ id, onBack, onEdit, onDelete }: { id: string; onBack: () => void; onEdit: (recipe: Recipe) => void; onDelete: (recipe: Recipe) => void }) {
  const detail = useGetRecipe(id, { query: { enabled: !!id, queryKey: getGetRecipeQueryKey(id) } });
  const tree = useGetRecipeTree(id, { query: { enabled: !!id, queryKey: getGetRecipeTreeQueryKey(id) } });
  const workCenters = useGetWorkCenters();
  const operationDefinitions = useGetOperationDefinitions();
  return <div className="animate-rise">
    <Button variant="ghost" onClick={onBack} className="mb-3 h-8 px-0 text-xs text-muted-foreground" data-testid="button-back-recipes"><ArrowLeft className="size-3.5" /> Reçetelere dön</Button>
    {detail.isLoading ? <StateBlock kind="loading" /> : detail.isError || !detail.data ? <StateBlock kind="error" onRetry={() => void detail.refetch()} /> : <>
      <div className="legacy-banner mb-3 flex flex-wrap items-end justify-between gap-4 rounded-xl px-5 py-5 text-white">
        <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-sky-200">Reçete detayı · {detail.data.code}</p><h1 className="mt-2 text-xl font-bold">{detail.data.name}</h1><p className="mt-1 text-xs text-white/75">{detail.data.productName}</p></div>
        <div className="flex gap-2"><Button onClick={() => onEdit(detail.data!)} variant="secondary" className="h-8 text-xs" data-testid="button-edit-recipe"><Pencil className="size-3.5" /> Düzenle</Button><Button onClick={() => onDelete(detail.data!)} variant="secondary" className="h-8 text-xs text-red-700" data-testid="button-delete-recipe"><Trash2 className="size-3.5" /> Sil</Button></div>
      </div>
      <div className="grid gap-3 lg:grid-cols-[1fr_280px]">
        <div className="space-y-3">
          <section className="legacy-panel overflow-hidden"><div className="flex items-center gap-2 border-b border-border p-4"><Layers3 className="size-4 text-sky-600" /><h2 className="text-xs font-bold">Doğrudan bileşenler</h2><span className="ml-auto text-[10px] text-muted-foreground">{detail.data.components.length} satır</span></div>
            {detail.data.components.length ? <div className="divide-y divide-border">{[...detail.data.components].sort((a, b) => a.position - b.position).map((item, index) => <div key={item.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 text-xs"><span className="w-5 text-muted-foreground">{String(index + 1).padStart(2, '0')}</span><div className="min-w-44 flex-1"><p className="font-semibold">{item.kind === 'material' ? item.materialName : item.childRecipeProductName}</p><p className="text-[10px] text-muted-foreground">{item.kind === 'material' ? 'Malzeme' : `Alt reçete · ${item.childRecipeCode}`}</p></div><span className="font-semibold">{numberFormat(item.quantityPerBatch)} {item.unit}</span><span className="text-muted-foreground">Fire %{numberFormat(item.wastePercent)}</span><span className="text-muted-foreground">Birim maliyet {numberFormat(item.unitCost)}</span></div>)}</div> : <p className="p-5 text-xs text-muted-foreground">Bu reçeteye henüz bileşen eklenmedi.</p>}</section>
          <section className="legacy-panel overflow-hidden"><div className="flex items-center gap-2 border-b border-border p-4"><Workflow className="size-4 text-sky-600" /><h2 className="text-xs font-bold">Operasyonlar</h2><span className="ml-auto text-[10px] text-muted-foreground">{detail.data.operations.length} adım</span></div>
             {detail.data.operations.length ? <div className="divide-y divide-border">{[...detail.data.operations].sort((a, b) => a.sequence - b.sequence).map((operation, index) => {
               const center = workCenters.data?.find((item) => item.id === operation.workCenterId);
               const definition = operationDefinitions.data?.find((item) => item.id === operation.operationDefinitionId);
               return <div key={operation.id} className="flex flex-wrap items-start gap-4 px-4 py-3 text-xs"><span className="grid size-6 shrink-0 place-items-center rounded-md bg-sky-50 font-bold text-sky-700">{index + 1}</span><div className="min-w-40 flex-1"><p className="font-semibold">{operation.name}</p><p className="text-[10px] text-muted-foreground">{operation.station || 'İstasyon belirtilmedi'}{operation.notes ? ` · ${operation.notes}` : ''}</p>{operation.workCenterId || operation.operationDefinitionId ? <p className="mt-1 text-[10px] text-sky-700">{center ? `İş merkezi: ${center.code} · ${center.name}` : operation.workCenterId ? 'İş merkezi bağlantısı mevcut' : ''}{center && definition ? ' · ' : ''}{definition ? `Operasyon tanımı: ${definition.code} · ${definition.name}` : operation.operationDefinitionId ? 'Operasyon tanımı bağlantısı mevcut' : ''}</p> : null}</div><span className="text-muted-foreground">Hazırlık {numberFormat(operation.setupMinutes)} dk</span><span className="text-muted-foreground">İşlem {numberFormat(operation.runMinutes)} dk</span></div>;
             })}</div> : <p className="p-5 text-xs text-muted-foreground">Henüz operasyon eklenmedi.</p>}</section>
           {tree.isLoading ? <section className="legacy-panel p-4" aria-label="Bileşen ağacı yükleniyor"><Skeleton className="h-24 w-full" /></section> : tree.isError ? <section className="legacy-panel p-4" aria-label="Bileşen ağacı yüklenemedi"><StateBlock kind="error" onRetry={() => void tree.refetch()} /></section> : <RecipeComponentTree recipeId={detail.data.id} rows={tree.data ?? []} />}
        </div>
        <aside className="legacy-panel h-fit p-4"><h2 className="text-xs font-bold text-[#18324c]">Reçete bilgileri</h2><dl className="mt-4 divide-y divide-border text-xs">{[['Ürün', detail.data.productName], ['Baz miktar', `${numberFormat(detail.data.baseQuantity)} ${detail.data.unit}`], ['Fire oranı', `%${numberFormat(detail.data.wastePercent)}`], ['Operasyon maliyeti', numberFormat(detail.data.operationCost)], ['Son güncelleme', new Date(detail.data.updatedAt).toLocaleDateString('tr-TR')]].map(([label, value]) => <div key={label} className="flex justify-between gap-3 py-2.5"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-semibold">{value}</dd></div>)}</dl><p className="mt-4 rounded-md bg-sky-50 p-3 text-[11px] leading-5 text-sky-900">Bu tanım ve ağaç görünümü MRP çalıştırmaz; stok düşümü ayrı bir işlemdir. Miktarlar yalnızca ilgili üst reçetenin parti bazındadır.</p></aside>
      </div>
    </>}
  </div>;
}

export default function RecipesPage() {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Recipe | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Recipe | null>(null);
  const [serverError, setServerError] = useState('');
  const client = useQueryClient();
  const list = useGetRecipes({ search: search.trim() || undefined });
  const allRecipes = useGetRecipes();
  const stockCards = useGetStockCards();
  const workCenters = useGetWorkCenters();
  const operationDefinitions = useGetOperationDefinitions();
  const create = useCreateRecipe();
  const update = useUpdateRecipe();
  const remove = useDeleteRecipe();
  const refresh = (id?: string) => {
    void client.invalidateQueries({ queryKey: getGetRecipesQueryKey() });
    if (id) {
      void client.invalidateQueries({ queryKey: getGetRecipeQueryKey(id) });
      void client.invalidateQueries({ queryKey: getGetRecipeTreeQueryKey(id) });
    }
  };
  const save = (value: FormValues) => {
    setServerError('');
    if (editing === 'new') create.mutate({ data: toCreateInput(value) }, {
      onSuccess: (recipe) => { refresh(recipe.id); setEditing(null); setSelectedId(recipe.id); },
      onError: (error) => setServerError(errorMessage(error)),
    });
    else if (editing) update.mutate({ id: editing.id, data: toUpdateInput(value) }, {
      onSuccess: (recipe) => { refresh(recipe.id); setEditing(null); },
      onError: (error) => setServerError(errorMessage(error)),
    });
  };
  const destroy = () => {
    if (!deleting) return;
    setServerError('');
    const id = deleting.id;
    remove.mutate({ id }, {
      onSuccess: () => { refresh(id); setSelectedId(null); setDeleting(null); },
      onError: (error) => { setServerError(errorMessage(error)); setDeleting(null); },
    });
  };
  return <div>
    {selectedId ? <>{serverError && <div role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800" data-testid="text-recipe-action-error">{serverError}</div>}<RecipeDetail id={selectedId} onBack={() => { setSelectedId(null); setServerError(''); }} onEdit={(recipe) => { setServerError(''); setEditing(recipe); }} onDelete={setDeleting} /></> : <div className="animate-rise">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-sm font-bold text-[#18324c]">Reçeteler</h1><p className="mt-0.5 text-[10px] text-muted-foreground">Ürün bileşenleri ve operasyon tanımları</p></div><Button onClick={() => { setServerError(''); setEditing('new'); }} className="h-8 bg-[#237ca8] text-xs hover:bg-[#1b678d]" data-testid="button-create-recipe"><Plus className="size-3.5" /> Yeni reçete</Button></div>
      <div className="legacy-banner mb-3 flex min-h-24 items-center justify-between rounded-xl px-5 py-4 text-white"><div><p className="text-[9px] font-bold uppercase tracking-[.18em] text-sky-200">Üretim tanımları</p><h2 className="mt-1 text-xl font-bold">Reçeteler</h2><p className="mt-1 text-[11px] text-white/75">Malzeme, alt reçete ve operasyon adımlarını tek yerde yönetin.</p></div><Layers3 className="hidden size-10 text-white/25 sm:block" /></div>
      <StockRecipeExcelImportPanel
        title="Stok reçetelerini Excel'den ekle"
        description="Üç sayfalı şablonu kullanın. Malzeme kodları, alt reçeteler ve operasyon bağlantıları mevcut tanımlarla eşleştirilir."
        fileName="stok-receteleri-sablonu"
        testId="stock-recipes"
        sheets={stockRecipeTemplate}
        existingKeys={(allRecipes.data ?? []).map((recipe) => recipe.code)}
        getKey={(recipe) => recipe.code}
        parseWorkbook={(workbook) => parseStockRecipeWorkbook(workbook, {
          stockCards: stockCards.data ?? [],
          recipes: allRecipes.data ?? [],
          workCenters: workCenters.data ?? [],
          operationDefinitions: operationDefinitions.data ?? [],
        })}
        importRecord={async (data) => { await create.mutateAsync({ data }); }}
        onImported={() => refresh()}
        disabled={allRecipes.isLoading || allRecipes.isError || stockCards.isLoading || stockCards.isError || workCenters.isLoading || workCenters.isError || operationDefinitions.isLoading || operationDefinitions.isError}
      />
      <section className="legacy-panel overflow-hidden"><div className="flex flex-wrap items-center gap-3 border-b border-border p-3"><div className="relative min-w-52 flex-1"><Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" /><Input className="legacy-input pl-8" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Kod, reçete veya ürün ara" data-testid="input-search-recipes" /></div><span className="text-[10px] text-muted-foreground">{list.data?.length ?? 0} reçete</span></div>
        {serverError && <div role="alert" className="m-3 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800" data-testid="text-recipe-action-error">{serverError}</div>}
        {list.isLoading ? <StateBlock kind="loading" /> : list.isError ? <StateBlock kind="error" onRetry={() => void list.refetch()} /> : !list.data?.length ? search.trim() ? <div className="p-10 text-center text-xs text-muted-foreground" data-testid="recipes-search-empty">Aramanızla eşleşen reçete bulunamadı. Farklı bir kod, ad veya ürün deneyin.</div> : <StateBlock kind="empty" onCreate={() => setEditing('new')} /> : <div className="divide-y divide-border">{list.data.map((recipe) => <button key={recipe.id} type="button" onClick={() => setSelectedId(recipe.id)} className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-sky-50/40 focus-visible:outline-2 focus-visible:outline-sky-600" data-testid={`button-open-recipe-${recipe.id}`}><span className="grid size-8 shrink-0 place-items-center rounded-md bg-sky-50 text-sky-700"><Layers3 className="size-4" /></span><span className="min-w-44 flex-1"><span className="block text-xs font-bold text-[#18324c]">{recipe.code} <span className="font-medium text-muted-foreground">· {recipe.name}</span></span><span className="mt-1 block text-[10px] text-muted-foreground">{recipe.productName}</span></span><span className="min-w-24 text-[10px] text-muted-foreground"><span className="block uppercase tracking-wide">Baz miktar</span><span className="mt-1 block font-bold text-[#18324c]">{numberFormat(recipe.baseQuantity)} {recipe.unit}</span></span><span className="text-[10px] text-muted-foreground">{recipe.componentCount} bileşen · {recipe.operationCount} operasyon</span><ChevronRight className="size-4 text-sky-700" /></button>)}</div>}
      </section><p className="mt-3 text-[11px] text-muted-foreground">Reçeteler tanım amaçlıdır; MRP çalıştırma ve stok düşümü bu ekranda yapılmaz.</p>
    </div>}
    <Dialog open={!!editing} onOpenChange={(open) => { if (!open && !create.isPending && !update.isPending) { setEditing(null); setServerError(''); } }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-5xl overflow-y-auto p-4 sm:p-6" data-testid="dialog-recipe-form">
        <DialogHeader><DialogTitle>{editing === 'new' ? 'Yeni reçete' : 'Reçeteyi düzenle'}</DialogTitle><DialogDescription>Ürün bilgilerini, bileşen sırasını ve operasyon adımlarını tanımlayın.</DialogDescription></DialogHeader>
        {allRecipes.isError && <div role="alert" className="flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800">Alt reçete seçenekleri yüklenemedi.<Button type="button" variant="outline" onClick={() => void allRecipes.refetch()} className="h-7 text-xs" data-testid="button-retry-recipe-options">Tekrar dene</Button></div>}
        {stockCards.isError && <div role="alert" className="flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800" data-testid="text-recipe-stock-error">Stok kartları yüklenemedi.<Button type="button" variant="outline" onClick={() => void stockCards.refetch()} className="h-7 text-xs" data-testid="button-retry-recipe-stock">Tekrar dene</Button></div>}
        {!stockCards.isLoading && !stockCards.isError && !stockCards.data?.length && <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Reçete oluşturmak için önce mamul ve malzeme stok kartlarını tanımlayın. <Link href="/stock" className="font-semibold underline" data-testid="link-recipe-create-stock">Stok kartlarına git</Link></div>}
        {editing && <RecipeForm key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? undefined : editing} recipes={allRecipes.data ?? []} stockCards={stockCards.data ?? []} onSave={save} onCancel={() => { setEditing(null); setServerError(''); }} pending={create.isPending || update.isPending} serverError={serverError} />}
      </DialogContent>
    </Dialog>
    <AlertDialog open={!!deleting} onOpenChange={(open) => { if (!open && !remove.isPending) setDeleting(null); }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Reçete silinsin mi?</AlertDialogTitle><AlertDialogDescription>{deleting?.code} kodlu reçete kalıcı olarak silinecek. Başka bir reçetede alt reçete olarak kullanılıyorsa sunucu silme işlemini reddeder.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={remove.isPending} data-testid="button-cancel-delete-recipe">Vazgeç</AlertDialogCancel><AlertDialogAction onClick={destroy} disabled={remove.isPending} className="bg-red-700 hover:bg-red-800" data-testid="button-confirm-delete-recipe">Reçeteyi sil</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
    </AlertDialog>
  </div>;
}
