import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Archive, ArrowRight, Boxes, Check, ChevronDown, CircleDollarSign, History, MapPin, Package, PackageCheck, Pencil, Plus, RefreshCw, Search, Trash2, Warehouse as WarehouseIcon, X } from 'lucide-react';
import {
  getGetStockCardsQueryKey, getGetStockCardQueryKey, getGetStockGroupsQueryKey, getGetStockBalancesQueryKey, getGetWarehousesQueryKey, getGetBranchesQueryKey, getGetBranchQueryKey,
  getGetStockWarehouseSettingsQueryKey, getGetWarehouseStockLocationsQueryKey,
  useGetStockCards, useGetStockCard, useCreateStockCard, useUpdateStockCard, useDeleteStockCard,
  useGenerateMissingStockCardBarcodes,
  useGetStockBalances,
  useGetStockUnits,
  useGetStockWarehouseSettings, useUpsertStockWarehouseSetting, useDeleteStockWarehouseSetting,
  useGetWarehouseStockLocations,
  useGetStockGroups, useCreateStockGroup, useUpdateStockGroup, useDeleteStockGroup,
  useGetWarehouses, useCreateWarehouse, useUpdateWarehouse, useDeleteWarehouse, useGetBranches, useGetBranch,
  type StockCard, type StockCardInput, type StockCardInputProductKind, type StockCardInputTrackingMode,
  type StockGroup, type StockGroupInput, type StockWarehouseSetting, type StockWarehouseSettingInput,
  type Warehouse, type WarehouseInput, type WarehouseType
} from '@workspace/api-client-react';
import './stock-page.css';
import StockInventoryPage from './stock-inventory-page';
import StockTraceHistoryDialog from './stock-trace-history-dialog';
import StockCatalogView from './stock-catalog-views';
import { StockPhoto, useStockPhotoActions } from './stock-photo';
import { ExcelImportPanel } from '@/components/excel-import';
import { stockCardTemplate, warehouseTemplate, parseStockCardWorkbook, parseWarehouseWorkbook } from './excel-import-policy';
import { compareStockCardsByCode } from './stock-code-order';
import { useSignedInOrganizationContext } from '@/lib/use-signed-in-organization-context';
import { selectedProductionBranchId } from '@/lib/database-environment';

const groupKeys = ['group1Id', 'group2Id', 'group3Id', 'group4Id', 'group5Id'] as const;
const warehouseTypes: { value: WarehouseType; label: string }[] = [
  { value: 'normal', label: 'Normal depo' }, { value: 'consignment', label: 'Emanet depo' },
  { value: 'quarantine', label: 'Karantina' }, { value: 'scrap', label: 'Hurda' }
];
const productKindLabels: Record<NonNullable<StockCard['productKind']>, string> = {
  raw_material: 'İlk Madde Ve Malzeme',
  semi_finished: 'Depolanan Yarı Mamül',
  finished: 'Mamül',
  consumable: 'Tüketim Malzemesi'
};
type StockQuickMovementType = 'receipt' | 'issue' | 'transfer';
type StockTab = 'cards' | 'movements' | 'prices' | 'barcodes' | 'warehouses' | 'counts' | 'locations';
const stockTabs = new Set<StockTab>(['cards', 'movements', 'prices', 'barcodes', 'warehouses', 'counts', 'locations']);
function requestedStockView(): StockTab {
  if (typeof window === 'undefined') return 'cards';
  const requested = new URLSearchParams(window.location.search).get('view');
  return stockTabs.has(requested as StockTab) ? requested as StockTab : 'cards';
}
function requestedStockAction(): StockQuickMovementType | null {
  if (typeof window === 'undefined') return null;
  const action = new URLSearchParams(window.location.search).get('action');
  return action === 'receipt' || action === 'issue' || action === 'transfer' ? action : null;
}
const blankCard = () => ({
  code: '', name: '', barcode: '', mainUnit: 'ADET', oemReference: '',
  productKind: '', trackingMode: '',
  group1Id: '', group2Id: '', group3Id: '', group4Id: '', group5Id: '',
  compatibleBrandModel: '', minimumQuantity: '0', purchasePrice: '0', purchasePriceDate: '',
  salesPrice: '0', salesPriceDate: '', vatRate: '20', cartonQuantity: '1'
});
type CardForm = ReturnType<typeof blankCard>;
const fromCard = (card: StockCard): CardForm => ({
  code: card.code, name: card.name, barcode: card.barcode ?? '', mainUnit: card.mainUnit,
  oemReference: card.oemReference ?? '', group1Id: card.group1Id ?? '', group2Id: card.group2Id ?? '',
  productKind: card.productKind ?? '', trackingMode: card.trackingMode ?? '',
  group3Id: card.group3Id ?? '', group4Id: card.group4Id ?? '', group5Id: card.group5Id ?? '',
  compatibleBrandModel: card.compatibleBrandModel ?? '', minimumQuantity: String(card.minimumQuantity),
  purchasePrice: String(card.purchasePrice), purchasePriceDate: card.purchasePriceDate?.slice(0, 10) ?? '',
  salesPrice: String(card.salesPrice), salesPriceDate: card.salesPriceDate?.slice(0, 10) ?? '',
  vatRate: String(card.vatRate), cartonQuantity: String(card.cartonQuantity)
});
function errorText(error: unknown) {
  if (error && typeof error === 'object') {
    if ('data' in error && error.data && typeof error.data === 'object' && 'error' in error.data) return String(error.data.error);
    if ('message' in error) return String(error.message);
  }
  return 'İşlem tamamlanamadı. Lütfen tekrar deneyin.';
}
function Modal({ title, subtitle, onClose, children, wide = false }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const dialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const dialogs = document.querySelectorAll('[role="dialog"]');
      if (event.key === 'Escape' && dialogs[dialogs.length - 1] === dialogRef.current) onClose();
    };
    document.addEventListener('keydown', key);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = previous; };
  }, [onClose]);
  return createPortal(<div className="stock-modal-shade fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section ref={dialogRef} role="dialog" aria-modal="true" aria-label={title} className={`stock-dialog flex max-h-[min(92dvh,920px)] w-full flex-col overflow-hidden rounded-xl border border-[#dce5ec] bg-[#fdfefe] shadow-2xl ${wide ? 'max-w-[850px]' : 'max-w-[480px]'}`}>
      <header className="flex shrink-0 items-start justify-between gap-4 border-b border-[#e7edf1] px-5 py-4 sm:px-6">
        <div><h2 className="font-serif text-lg font-semibold tracking-tight text-[#172a3e]">{title}</h2>{subtitle && <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>}</div>
        <button type="button" onClick={onClose} aria-label="Kapat" data-testid="button-close-modal" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="size-4" /></button>
      </header>
      <div className="min-h-0 overflow-y-auto">{children}</div>
    </section>
  </div>, document.body);
}
function Notice({ error, retry }: { error: unknown; retry?: () => void }) {
  return <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
    <span>{errorText(error)}</span>{retry && <button type="button" onClick={retry} className="inline-flex items-center gap-1 font-semibold underline"><RefreshCw className="size-3" /> Yeniden dene</button>}
  </div>;
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="stock-field"><span>{label}</span>{children}</label>;
}
function StockSummaryMetric({ icon, title, value, detail, tone = 'blue' }: {
  icon: ReactNode; title: string; value: string; detail: string; tone?: 'blue' | 'green' | 'red' | 'amber';
}) {
  const toneClass = {
    blue: 'border-t-[#267ea5] text-[#267ea5] bg-[#eaf4f7]',
    green: 'border-t-[#24845e] text-[#24845e] bg-[#eaf7f0]',
    red: 'border-t-[#c45b5b] text-[#b94747] bg-[#fff0ee]',
    amber: 'border-t-[#bd8d34] text-[#9a6813] bg-[#fff8e8]',
  }[tone];
  return <article className={`min-w-0 rounded-lg border border-border border-t-[3px] bg-white p-3 shadow-[0_2px_8px_rgba(19,40,61,.03)] ${toneClass.split(' ')[0]}`} data-testid={`metric-stock-${title.toLocaleLowerCase('tr-TR').replaceAll(' ', '-')}`}>
    <div className="flex items-start gap-2.5">
      <span className={`flex size-8 shrink-0 items-center justify-center rounded-md ${toneClass.split(' ').slice(2).join(' ')}`} aria-hidden="true">{icon}</span>
      <div className="min-w-0">
        <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
        <p className={`mt-1 truncate text-lg font-bold leading-none tabular-nums ${toneClass.split(' ')[1]}`}>{value}</p>
        <p className="mt-1 truncate text-[10px] text-muted-foreground">{detail}</p>
      </div>
    </div>
  </article>;
}
function formatStockQuantity(value: number) {
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 4 }).format(value);
}
function formatStockMoney(value: number) {
  return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 2 }).format(value);
}
function GroupField({ level, value, onChange }: { level: number; value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const groups = useGetStockGroups({ level });
  const selected = groups.data?.find((group) => group.id === value);
  return <div className="stock-field">
    <span>Grup kodu {level}</span>
    <button type="button" data-testid={`button-open-group-${level}`} onClick={() => setOpen(true)} className="flex min-h-[39px] w-full items-center justify-between gap-2 rounded-md border border-[#d7e1e9] bg-[#fbfdfe] px-3 text-left text-[13px] hover:border-[#308eb6]">
      <span className={selected ? 'truncate text-[#20384e]' : 'truncate text-[#9aaab8]'}>{selected ? `${selected.code} · ${selected.name}` : value ? 'Seçili grup yükleniyor…' : 'Grup seçin'}</span><ChevronDown className="size-4 shrink-0 text-muted-foreground" />
    </button>
    {open && <GroupPicker level={level} selected={value} onSelect={onChange} onClose={() => setOpen(false)} />}
  </div>;
}
function GroupPicker({ level, selected, onSelect, onClose }: { level: number; selected: string; onSelect: (id: string) => void; onClose: () => void }) {
  const queryClient = useQueryClient();
  const query = useGetStockGroups({ level });
  const create = useCreateStockGroup(); const update = useUpdateStockGroup(); const remove = useDeleteStockGroup();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<StockGroup | 'new' | null>(null);
  const [form, setForm] = useState({ code: '', name: '', description: '' });
  const [error, setError] = useState<unknown>(null);
  const pending = create.isPending || update.isPending || remove.isPending;
  const startEdit = (group: StockGroup | 'new') => {
    setEditing(group); setError(null);
    setForm(group === 'new' ? { code: '', name: '', description: '' } : { code: group.code, name: group.name, description: group.description ?? '' });
  };
  const save = async (e: FormEvent) => {
    e.preventDefault(); e.stopPropagation(); setError(null);
    const data: StockGroupInput = { level, code: form.code.trim(), name: form.name.trim(), description: form.description.trim() || null };
    try {
      const result = editing === 'new' ? await create.mutateAsync({ data }) : await update.mutateAsync({ id: (editing as StockGroup).id, data });
      await queryClient.invalidateQueries({ queryKey: getGetStockGroupsQueryKey({ level }) });
      if (editing === 'new') onSelect(result.id);
      setEditing(null);
    } catch (reason) { setError(reason); }
  };
  const deleteGroup = async (group: StockGroup) => {
    if (!window.confirm(`“${group.code} · ${group.name}” grup kodu silinsin mi? Bağlı stok kartları varsa işlem engellenebilir.`)) return;
    setError(null);
    try { await remove.mutateAsync({ id: group.id }); if (selected === group.id) onSelect(''); await queryClient.invalidateQueries({ queryKey: getGetStockGroupsQueryKey({ level }) }); }
    catch (reason) { setError(reason); }
  };
  const filtered = query.data?.filter((g) => `${g.code} ${g.name} ${g.description ?? ''}`.toLocaleLowerCase('tr').includes(search.toLocaleLowerCase('tr'))) ?? [];
  return <Modal title={`Grup kodu ${level} seç`} subtitle="Kod arayın, seçin veya yeni bir tanım oluşturun." onClose={onClose}>
    <div className="space-y-4 p-5 sm:p-6">
      {error !== null && <Notice error={error} />}
      {editing ? <form onSubmit={save} className="space-y-4">
        <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">{editing === 'new' ? 'Yeni grup kodu' : 'Grup kodunu düzenle'}</h3><button type="button" onClick={() => setEditing(null)} className="text-xs font-semibold text-primary">Listeye dön</button></div>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Kod *"><input required autoFocus value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} data-testid="input-group-code" /></Field><Field label="Ad *"><input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} data-testid="input-group-name" /></Field></div>
        <Field label="Açıklama"><textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} data-testid="input-group-description" /></Field>
        <button type="submit" disabled={pending} data-testid="button-save-group" className="stock-primary rounded-md px-4 py-2 text-xs font-semibold">{pending ? 'Kaydediliyor…' : 'Grup kodunu kaydet'}</button>
      </form> : <>
        <div className="flex gap-2"><div className="relative flex-1"><Search className="absolute left-3 top-3 size-4 text-muted-foreground" /><input autoFocus value={search} onChange={e => setSearch(e.target.value)} placeholder="Kod veya ad ile ara" aria-label="Grup kodu ara" data-testid="input-search-group" className="stock-search pl-9" /></div><button type="button" onClick={() => startEdit('new')} data-testid="button-new-group" className="stock-primary flex shrink-0 items-center gap-1 rounded-md px-3 text-xs font-semibold"><Plus className="size-3.5" /> Yeni</button></div>
        {query.isLoading ? <div className="space-y-2">{[1, 2, 3].map(n => <div key={n} className="skeleton h-14 rounded-md" />)}</div>
          : query.isError ? <Notice error={query.error} retry={() => query.refetch()} />
          : <div className="max-h-[360px] space-y-1.5 overflow-y-auto">
            <button type="button" onClick={() => { onSelect(''); onClose(); }} data-testid="button-clear-group" className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-xs ${!selected ? 'border-teal-300 bg-teal-50 text-teal-800' : 'border-border hover:bg-muted'}`}><span>Grup seçilmedi</span>{!selected && <Check className="size-4" />}</button>
            {filtered.map(group => <div key={group.id} className={`flex items-center gap-1 rounded-md border p-1 ${selected === group.id ? 'border-teal-300 bg-teal-50' : 'border-border bg-card hover:border-sky-200'}`}>
              <button type="button" onClick={() => { onSelect(group.id); onClose(); }} data-testid={`button-select-group-${group.id}`} className="min-w-0 flex-1 px-2 py-1.5 text-left"><span className="block truncate text-xs font-bold">{group.code} <span className="font-medium text-foreground">{group.name}</span></span>{group.description && <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{group.description}</span>}</button>
              {selected === group.id && <Check className="size-4 shrink-0 text-teal-700" />}
              <button type="button" onClick={() => startEdit(group)} aria-label={`${group.name} düzenle`} data-testid={`button-edit-group-${group.id}`} className="rounded p-2 text-muted-foreground hover:bg-muted"><Pencil className="size-3.5" /></button>
              <button type="button" disabled={pending} onClick={() => deleteGroup(group)} aria-label={`${group.name} sil`} data-testid={`button-delete-group-${group.id}`} className="stock-danger rounded p-2"><Trash2 className="size-3.5" /></button>
            </div>)}
            {!filtered.length && <p className="rounded-md border border-dashed border-border py-7 text-center text-xs text-muted-foreground">{search ? 'Aramayla eşleşen grup kodu yok.' : 'Bu düzeyde henüz grup kodu yok. Yeni bir kod ekleyin.'}</p>}
          </div>}
      </>}
    </div>
  </Modal>;
}
function WarehouseSettingsPanel({ stockCardId, minimumQuantity, onDirtyChange }: { stockCardId: string; minimumQuantity: string; onDirtyChange: (dirty: boolean) => void }) {
  const [warehouseId, setWarehouseId] = useState('');
  const queryClient = useQueryClient();
  const settings = useGetStockWarehouseSettings(stockCardId);
  const warehouses = useGetWarehouses();
  const locations = useGetWarehouseStockLocations(warehouseId, {
    query: {
      queryKey: getGetWarehouseStockLocationsQueryKey(warehouseId),
      enabled: Boolean(warehouseId),
      refetchOnMount: "always",
    },
  });
  const upsert = useUpsertStockWarehouseSetting();
  const remove = useDeleteStockWarehouseSetting();
  const [form, setForm] = useState({ minimumQuantity: '', reorderQuantity: '', maximumQuantity: '', locationCode: '', defaultLocationId: '' });
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const fieldsRef = useRef<HTMLDivElement>(null);
  const setting = settings.data?.find(item => item.warehouseId === warehouseId);
  const selectedWarehouse = warehouses.data?.find(item => item.id === warehouseId);

  useEffect(() => {
    if (!warehouseId) return;
    if (dirty) return;
    setForm(setting
      ? {
          minimumQuantity: String(setting.minimumQuantity),
          reorderQuantity: setting.reorderQuantity === null ? '' : String(setting.reorderQuantity),
          maximumQuantity: setting.maximumQuantity === null ? '' : String(setting.maximumQuantity),
          locationCode: setting.locationCode ?? '',
          defaultLocationId: setting.defaultLocationId ?? '',
        }
      : { minimumQuantity: String(Math.max(0, Number(minimumQuantity) || 0)), reorderQuantity: '', maximumQuantity: '', locationCode: '', defaultLocationId: '' });
    setDirty(false);
    onDirtyChange(false);
  }, [warehouseId, setting, minimumQuantity, dirty, onDirtyChange]);

  const change = (key: keyof typeof form, value: string) => {
    setForm(current => ({ ...current, [key]: value }));
    setDirty(true);
    onDirtyChange(true);
    setError(null);
  };
  const save = async () => {
    setError(null);
    if (settings.isError || !settings.data || warehouses.isError || !warehouses.data) {
      setError(new Error('Depo ayarları doğrulanmadan kayıt yapılamaz. Listeyi yeniden yükleyin.'));
      return;
    }
    const fields = fieldsRef.current?.querySelectorAll('input') ?? [];
    for (const field of fields) {
      if (!field.checkValidity()) {
        field.reportValidity();
        return;
      }
    }
    const minimum = Number(form.minimumQuantity);
    const reorder = form.reorderQuantity.trim() ? Number(form.reorderQuantity) : null;
    const maximum = form.maximumQuantity.trim() ? Number(form.maximumQuantity) : null;
    if (!Number.isFinite(minimum) || minimum < 0 || (reorder !== null && (!Number.isFinite(reorder) || reorder < 0)) || (maximum !== null && (!Number.isFinite(maximum) || maximum < 0))) {
      setError(new Error('Miktar eşikleri sıfır veya daha büyük geçerli sayılar olmalıdır.'));
      return;
    }
    const data: StockWarehouseSettingInput = {
      minimumQuantity: minimum,
      reorderQuantity: reorder,
      maximumQuantity: maximum,
      locationCode: form.locationCode.trim() || null,
      defaultLocationId: form.defaultLocationId || null,
    };
    try {
      await upsert.mutateAsync({ id: stockCardId, warehouseId, data });
      await queryClient.invalidateQueries({ queryKey: getGetStockWarehouseSettingsQueryKey(stockCardId) });
      setDirty(false);
      onDirtyChange(false);
    } catch (reason) { setError(reason); }
  };
  const deleteSetting = async () => {
    if (dirty && !window.confirm('Kaydedilmemiş depo eşiği değişiklikleri kaybolacak. Özel eşikleri yine de kaldırmak istiyor musunuz?')) return;
    if (!setting || !window.confirm(`“${selectedWarehouse?.name ?? 'Depo'}” için özel eşikler kaldırılsın mı? Depo, stok kartının minimum miktarını kullanacak.`)) return;
    setError(null);
    try {
      await remove.mutateAsync({ id: stockCardId, warehouseId });
      await queryClient.invalidateQueries({ queryKey: getGetStockWarehouseSettingsQueryKey(stockCardId) });
      setDirty(false);
      onDirtyChange(false);
    } catch (reason) { setError(reason); }
  };
  const changeWarehouse = (nextId: string) => {
    if (dirty && !window.confirm('Kaydedilmemiş depo eşiği değişiklikleri kaybolacak. Depoyu değiştirmek istiyor musunuz?')) return;
    setWarehouseId(nextId);
    setDirty(false);
    onDirtyChange(false);
    setError(null);
  };
  const pending = upsert.isPending || remove.isPending;
  return <section className="rounded-lg border border-[#c9dce7] bg-[#f8fbfc] p-4 sm:p-5" aria-labelledby="warehouse-settings-heading">
     <div className="mb-3 border-b border-border pb-3">
       <h3 id="warehouse-settings-heading" className="text-sm font-bold text-[#18354b]">Depo bazında stok ve raf ayarları</h3>
       <p className="mt-1 text-xs leading-relaxed text-[#61768a]">Eşikler stok kartının minimum miktarını yönetir. Varsayılan raf yalnızca yeni stok girişinde önerilir; miktarlar hareketler üzerinden her rafta ayrı tutulur.</p>
    </div>
    {error !== null && <div className="mb-3"><Notice error={error} /></div>}
    {settings.isError && <div className="mb-3"><Notice error={settings.error} retry={() => settings.refetch()} /></div>}
    {warehouses.isError && <div className="mb-3"><Notice error={warehouses.error} retry={() => warehouses.refetch()} /></div>}
        {locations.isError && <div className="mb-3"><Notice error={locations.error} retry={() => locations.refetch()} /></div>}
    {(settings.isLoading || warehouses.isLoading) ? <div className="skeleton h-16 rounded-md" aria-label="Depo ayarları yükleniyor" />
      : settings.isError || warehouses.isError || !settings.data || !warehouses.data
        ? <p className="rounded-md border border-dashed border-red-200 bg-white px-3 py-4 text-xs text-red-800">Ayarlar doğrulanamadığı için kayıt kapalı. Yukarıdan yeniden deneyin.</p>
      : !warehouses.data.length ? <p className="rounded-md border border-dashed border-border bg-white px-3 py-4 text-xs text-muted-foreground">Depo eşiği tanımlamak için önce bir depo oluşturun.</p>
      : <>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:items-end">
          <Field label="Depo seçin"><select aria-label="Eşik ayarları için depo seçin" value={warehouseId} onChange={event => changeWarehouse(event.target.value)} data-testid="select-stock-settings-warehouse">
            <option value="">Depo seçin</option>
            {warehouses.data.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}
          </select></Field>
          {warehouseId && <p className="text-xs text-muted-foreground">{setting ? 'Bu depo için özel eşikler tanımlı.' : `Etkin minimum: ${minimumQuantity || '0'} (stok kartından devralınır)`}</p>}
        </div>
        {warehouseId && <div ref={fieldsRef} className="mt-4 space-y-4" onKeyDown={event => {
          if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
            event.preventDefault();
            void save();
          }
        }}>
           <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Minimum miktar *"><input required type="number" min="0" step="any" value={form.minimumQuantity} onChange={event => change('minimumQuantity', event.target.value)} data-testid="input-warehouse-minimum" /></Field>
            <Field label="Yeniden sipariş miktarı"><input type="number" min="0" step="any" value={form.reorderQuantity} onChange={event => change('reorderQuantity', event.target.value)} data-testid="input-warehouse-reorder" /></Field>
            <Field label="Maksimum miktar"><input type="number" min="0" step="any" value={form.maximumQuantity} onChange={event => change('maximumQuantity', event.target.value)} data-testid="input-warehouse-maximum" /></Field>
          </div>
           <div className="grid gap-3 sm:grid-cols-2">
             <Field label="Bu depodaki varsayılan raf">
               <select value={form.defaultLocationId} onChange={event => change('defaultLocationId', event.target.value)} disabled={locations.isLoading || locations.isError} data-testid="select-stock-card-default-location">
                 <option value="">{locations.isLoading ? "Raflar yükleniyor…" : "Varsayılan raf seçilmedi"}</option>
                 {(locations.data ?? []).filter(location => location.isActive === "active").map(location => (
                   <option key={location.id} value={location.id}>{location.code} · {location.name}</option>
                 ))}
               </select>
               {locations.isError && <span className="mt-1 block text-[10px] text-red-700">Raf listesi doğrulanamadı; yeniden yükleyin.</span>}
               {!locations.isLoading && !locations.isError && !(locations.data ?? []).some(location => location.isActive === "active") && <span className="mt-1 block text-[10px] text-muted-foreground">Önce Stok/Depo → Raflar bölümünden bu depoya etkin raf ekleyin.</span>}
             </Field>
             <details className="rounded-md border border-[#e6edf1] bg-white px-3 py-2">
               <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Eski konum notu</summary>
               <Field label="Açıklama amaçlı konum kodu"><input value={form.locationCode} onChange={event => change('locationCode', event.target.value)} placeholder="Serbest metin" data-testid="input-warehouse-location" /></Field>
               <p className="mt-1 text-[10px] leading-4 text-muted-foreground">Bu eski metin alanı stok miktarını rafa bağlamaz. Gerçek raf bakiyesi yukarıdaki varsayılan raf ve stok hareketleriyle yönetilir.</p>
             </details>
           </div>
          <div className="flex flex-wrap justify-end gap-2">
            {setting && <button type="button" disabled={pending} onClick={deleteSetting} className="stock-danger rounded-md border border-red-100 px-3 py-2 text-xs font-semibold disabled:opacity-50" data-testid="button-delete-warehouse-setting"><Trash2 className="mr-1 inline size-3.5" /> Özel eşikleri kaldır</button>}
            <button type="button" onClick={() => void save()} disabled={pending || (!!setting && !dirty)} className="stock-primary rounded-md px-4 py-2 text-xs font-semibold" data-testid="button-save-warehouse-setting">{pending ? 'Kaydediliyor…' : setting ? 'Depo eşiklerini güncelle' : 'Depo eşiklerini oluştur'}</button>
          </div>
        </div>}
      </>}
  </section>;
}
function CardEditor({ id, onClose }: { id: string | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const photoActions = useStockPhotoActions();
  const detail = useGetStockCard(id ?? '', { query: { enabled: !!id, queryKey: getGetStockCardQueryKey(id ?? '') } });
  const units = useGetStockUnits();
  const create = useCreateStockCard(); const update = useUpdateStockCard();
  const [form, setForm] = useState<CardForm>(blankCard);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [dirty, setDirty] = useState(false);
  const [settingsDirty, setSettingsDirty] = useState(false);
  useEffect(() => { if (id && detail.data) setForm(fromCard(detail.data)); }, [id, detail.data]);
  useEffect(() => {
    if (!photo) { setPhotoPreview(null); return; }
    const url = URL.createObjectURL(photo);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  const change = (key: keyof CardForm, value: string) => { setForm(f => ({ ...f, [key]: value })); setDirty(true); };
  const requestClose = () => {
    if (saving) return;
    if ((dirty || settingsDirty) && !window.confirm('Kaydedilmemiş değişiklikleriniz var. Değişiklikleri kaybetmeden kapatmak için önce kaydedin. Yine de kapatılsın mı?')) return;
    setDirty(false);
    onClose();
  };
  const save = async (e: FormEvent) => {
    e.preventDefault(); setError(null);
    if (!units.data) { setError(new Error('Ölçü birimleri yüklenemedi. Lütfen yeniden deneyin.')); return; }
    if (settingsDirty) { setError(new Error('Önce depo eşiği değişikliklerini kaydedin.')); return; }
    if (!Number.isInteger(Number(form.cartonQuantity)) || Number(form.cartonQuantity) < 1) { setError(new Error('Koli adedi 1 veya daha büyük bir tam sayı olmalıdır.')); return; }
    const nullable = (value: string) => value.trim() || null;
    const data: StockCardInput = {
      code: form.code.trim(), name: form.name.trim(), barcode: nullable(form.barcode), mainUnit: form.mainUnit.trim(),
      oemReference: nullable(form.oemReference), compatibleBrandModel: nullable(form.compatibleBrandModel),
      productKind: (form.productKind || null) as StockCardInputProductKind,
      trackingMode: (form.trackingMode || null) as StockCardInputTrackingMode,
      group1Id: nullable(form.group1Id), group2Id: nullable(form.group2Id), group3Id: nullable(form.group3Id),
      group4Id: nullable(form.group4Id), group5Id: nullable(form.group5Id),
      minimumQuantity: Number(form.minimumQuantity), purchasePrice: Number(form.purchasePrice),
      purchasePriceDate: form.purchasePriceDate || null, salesPrice: Number(form.salesPrice),
      salesPriceDate: form.salesPriceDate || null, vatRate: Number(form.vatRate), cartonQuantity: Number(form.cartonQuantity)
    };
    setSaving(true);
    try {
      let cardId = id ?? createdId;
      let updatedCard: StockCard | null = null;
      if (cardId) updatedCard = await update.mutateAsync({ id: cardId, data });
      else {
        const created = await create.mutateAsync({ data });
        cardId = created.id;
        setCreatedId(cardId);
      }
      if (photo) await photoActions.upload(cardId, photo);
      else if (removePhoto) await photoActions.remove(cardId);
      if (updatedCard) {
        queryClient.setQueryData<StockCard[]>(getGetStockCardsQueryKey(), current =>
          current?.map(card => card.id === updatedCard!.id ? updatedCard! : card)
            .sort(compareStockCardsByCode)
        );
      }
      await queryClient.invalidateQueries({ queryKey: getGetStockCardQueryKey(cardId) });
      await queryClient.invalidateQueries({ queryKey: getGetStockCardsQueryKey() });
      await queryClient.invalidateQueries({ queryKey: getGetStockBalancesQueryKey() });
      setDirty(false);
      onClose();
    } catch (reason) { setError(reason); }
    finally { setSaving(false); }
  };
  const pending = saving || create.isPending || update.isPending;
  const input = (key: keyof CardForm, testId: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => <input {...props} value={form[key]} onChange={e => change(key, e.target.value)} data-testid={testId} />;
  return <Modal title={id ? 'Stok kartını düzenle' : 'Yeni stok kartı'} subtitle="Stok kimliği, sınıflandırma ve ticari bilgileri tanımlayın." onClose={requestClose} wide>
    {id && detail.isLoading ? <div className="space-y-4 p-6">{[1, 2, 3, 4].map(n => <div key={n} className="skeleton h-16 rounded-md" />)}</div>
      : id && detail.isError ? <div className="p-6"><Notice error={detail.error} retry={() => detail.refetch()} /></div>
      : <form onSubmit={save}>
        <div className="space-y-6 p-5 sm:p-6">
          {error !== null && <Notice error={error} />}
          {units.isError && <Notice error={units.error} retry={() => units.refetch()} />}
          {createdId && <p className="rounded-md bg-amber-50 p-3 text-xs text-amber-900">Stok kartı oluşturuldu ancak fotoğraf kaydedilemedi. Tekrar kaydetmeyi deneyebilirsiniz.</p>}
          <section className="rounded-lg border border-[#c9dce7] bg-[#f8fbfc] p-4">
            <h3 className="text-sm font-bold text-[#18354b]">Ürün fotoğrafı</h3>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              {photoPreview ? <img src={photoPreview} alt="Seçilen ürün fotoğrafı" className="size-20 rounded-md object-cover" />
                : id && detail.data?.photoPath && !removePhoto ? <StockPhoto cardId={id} photoPath={detail.data.photoPath} name={form.name} className="size-20 rounded-md" />
                : <StockPhoto cardId="" photoPath={null} name="" className="size-20 rounded-md" />}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#18354b]">Fotoğraf seç / değiştir
                  <input type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" data-testid="input-stock-photo" disabled={pending} className="mt-1 block max-w-full text-xs" onChange={e => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    e.target.value = '';
                    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size < 1 || file.size > 5 * 1024 * 1024) {
                      setError(new Error('JPG veya PNG biçiminde, en fazla 5 MB boyutunda bir fotoğraf seçin.'));
                      return;
                    }
                    setPhoto(file); setRemovePhoto(false); setDirty(true); setError(null);
                  }} />
                </label>
                <p className="text-[11px] text-muted-foreground">JPG veya PNG · En fazla 5 MB</p>
                {(photo || (id && detail.data?.photoPath && !removePhoto)) && <button type="button" disabled={pending} data-testid="button-remove-stock-photo" onClick={() => { setPhoto(null); setRemovePhoto(true); setDirty(true); }} className="stock-danger text-xs font-semibold">Fotoğrafı kaldır</button>}
              </div>
            </div>
          </section>
          <section><div className="mb-4 flex items-center justify-between border-b border-border pb-2"><h3 className="text-sm font-bold text-[#18354b]">Kart bilgileri</h3><span className="text-[11px] text-muted-foreground">* Zorunlu alan</span></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Stok kodu *">{input('code', 'input-stock-code', { required: true, placeholder: 'Örn. URN-001' })}</Field>
              <Field label="Stok adı *">{input('name', 'input-stock-name', { required: true, placeholder: 'Ürün veya malzeme adı' })}</Field>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <Field label="Barkod">{input('barcode', 'input-stock-barcode', { placeholder: 'Barkod numarası' })}</Field>
              <Field label="Ana birim *"><select required value={form.mainUnit} onChange={e => change('mainUnit', e.target.value)} data-testid="input-stock-main-unit">
                {!units.data && <option value={form.mainUnit}>{units.isError ? 'Birimler yüklenemedi' : 'Birimler yükleniyor…'}</option>}
                {units.data && form.mainUnit && !units.data.some(unit => unit.code === form.mainUnit) && <option value={form.mainUnit}>{form.mainUnit} (mevcut kayıt)</option>}
                {units.data?.map(unit => <option key={unit.code} value={unit.code}>{unit.code}{unit.description ? ` — ${unit.description}` : ''}</option>)}
              </select><span className="mt-1 block text-[10px] text-muted-foreground">Yeni birim eklemek için Ölçü birimleri sekmesini kullanın.</span></Field>
              <Field label="OEM / referans no">{input('oemReference', 'input-stock-oem', { placeholder: 'Üretici referansı' })}</Field>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Ürün türü"><select value={form.productKind} onChange={e => change('productKind', e.target.value)} data-testid="select-stock-product-kind">
                <option value="">Belirtilmedi</option><option value="semi_finished">Depolanan Yarı Mamül</option><option value="raw_material">İlk Madde Ve Malzeme</option><option value="finished">Mamül</option><option value="consumable">Tüketim Malzemesi</option>
              </select></Field>
              <Field label="İzleme yöntemi"><select value={form.trackingMode} onChange={e => change('trackingMode', e.target.value)} data-testid="select-stock-tracking-mode">
                <option value="">Belirtilmedi</option><option value="none">İzleme yok</option><option value="lot">Parti / lot</option><option value="serial">Seri numarası</option>
              </select></Field>
            </div>
          </section>
          <section><div className="mb-4 border-b border-border pb-2"><h3 className="text-sm font-bold text-[#18354b]">Sınıflandırma</h3><p className="mt-1 text-xs text-muted-foreground">Her düzey için bir grup kodu seçebilir veya yeni kod oluşturabilirsiniz.</p></div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{groupKeys.map((key, i) => <GroupField key={key} level={i + 1} value={form[key]} onChange={value => change(key, value)} />)}</div>
            <div className="mt-4"><Field label="Uyumlu marka / model">{input('compatibleBrandModel', 'input-stock-compatible', { placeholder: 'Örn. marka ve model bilgisi' })}</Field></div>
          </section>
          <section><div className="mb-4 border-b border-border pb-2"><h3 className="text-sm font-bold text-[#18354b]">Fiyat ve eşik bilgileri</h3></div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Minimum miktar">{input('minimumQuantity', 'input-stock-minimum', { type: 'number', min: 0, step: 'any', required: true })}</Field>
              <Field label="Alış fiyatı (₺)">{input('purchasePrice', 'input-stock-purchase-price', { type: 'number', min: 0, step: '0.01', required: true })}</Field>
              <Field label="Alış fiyatı tarihi">{input('purchasePriceDate', 'input-stock-purchase-date', { type: 'date' })}</Field>
              <Field label="Satış fiyatı (₺)">{input('salesPrice', 'input-stock-sales-price', { type: 'number', min: 0, step: '0.01', required: true })}</Field>
              <Field label="Satış fiyatı tarihi">{input('salesPriceDate', 'input-stock-sales-date', { type: 'date' })}</Field>
              <Field label="KDV oranı (%)">{input('vatRate', 'input-stock-vat', { type: 'number', min: 0, max: 100, step: 'any', required: true })}</Field>
            </div>
          </section>
          <section className="rounded-lg border border-[#c9dce7] bg-[#f0f6f9] p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#18354b]"><Package className="size-4 text-primary" /> Koli adedi</div>
            <p className="mb-3 mt-1 text-xs leading-relaxed text-[#61768a]">Bir sevkiyat kolisine giren ürün adedi. Bu değer stok kartından iş emrine aktarılır; iş emrindeki koli planı ve paketleme hesabında kullanılır.</p>
            <div className="max-w-[180px]"><Field label="Koli başına adet *">{input('cartonQuantity', 'input-stock-carton', { type: 'number', min: 1, step: 1, required: true })}</Field></div>
          </section>
          {id ? <WarehouseSettingsPanel stockCardId={id} minimumQuantity={form.minimumQuantity} onDirtyChange={setSettingsDirty} />
            : <p className="rounded-lg border border-dashed border-[#c9dce7] bg-[#f8fbfc] px-4 py-3 text-xs leading-relaxed text-[#61768a]">Depo bazında stok eşikleri kart oluşturulduktan sonra tanımlanabilir. Önce yeni stok kartını kaydedin.</p>}
        </div>
        <footer className="sticky bottom-0 flex justify-end gap-2 border-t border-border bg-[#fdfefe] px-5 py-4 sm:px-6">
          <button type="button" onClick={requestClose} className="stock-secondary rounded-md px-4 py-2 text-xs font-semibold" data-testid="button-cancel-stock">Vazgeç</button>
          <button type="submit" disabled={pending || settingsDirty || !units.data} className="stock-primary rounded-md px-5 py-2 text-xs font-semibold" data-testid="button-save-stock">{pending ? 'Kaydediliyor…' : id || createdId ? 'Değişiklikleri kaydet' : 'Stok kartı oluştur'}</button>
        </footer>
      </form>}
  </Modal>;
}
function WarehouseEditor({ warehouse, onClose }: { warehouse: Warehouse | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const create = useCreateWarehouse(); const update = useUpdateWarehouse();
  const organization = useSignedInOrganizationContext();
  const isOwner = Boolean(organization.data?.isOwner);
  const selectedBranchId = isOwner ? selectedProductionBranchId() : organization.data?.branchId ?? null;
  const branches = useGetBranches({ query: { queryKey: getGetBranchesQueryKey(), enabled: isOwner } });
  const employeeBranch = useGetBranch(organization.data?.branchId ?? '', {
    query: {
      queryKey: getGetBranchQueryKey(organization.data?.branchId ?? ''),
      enabled: !isOwner && Boolean(organization.data?.branchId),
    },
  });
  const branchOptions = isOwner ? branches.data ?? [] : employeeBranch.data ? [employeeBranch.data] : [];
  const [form, setForm] = useState<WarehouseInput>(() => warehouse
    ? { code: warehouse.code, name: warehouse.name, address: warehouse.address ?? '', type: warehouse.type, branchId: warehouse.branchId }
    : { code: '', name: '', address: '', type: 'normal', branchId: selectedBranchId });
  useEffect(() => {
    if (!warehouse && !isOwner && organization.data?.branchId) {
      setForm((current) => ({ ...current, branchId: organization.data!.branchId }));
    }
  }, [isOwner, organization.data?.branchId, warehouse]);
  const [error, setError] = useState<unknown>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setError(null);
    const data: WarehouseInput = { code: form.code.trim(), name: form.name.trim(), address: form.address?.trim() || null, type: form.type, branchId: form.branchId ?? null };
    try {
      if (warehouse) await update.mutateAsync({ id: warehouse.id, data });
      else await create.mutateAsync({ data });
      await queryClient.invalidateQueries({ queryKey: getGetWarehousesQueryKey() }); onClose();
    } catch (reason) { setError(reason); }
  };
  return <Modal title={warehouse ? 'Depoyu düzenle' : 'Yeni depo'} subtitle="Depo kimliği ve kullanım türünü belirleyin." onClose={onClose}>
    <form onSubmit={save}><div className="space-y-4 p-5 sm:p-6">
      {error !== null && <Notice error={error} />}
      <Field label="Depo kodu *"><input required value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} placeholder="Örn. D-01" data-testid="input-warehouse-code" /></Field>
      <Field label="Depo adı *"><input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Depo adı" data-testid="input-warehouse-name" /></Field>
      <Field label="Adres"><textarea value={form.address ?? ''} onChange={e => setForm({ ...form, address: e.target.value })} placeholder="Depo adresi" data-testid="input-warehouse-address" /></Field>
      <Field label="Depo türü"><select value={form.type} onChange={e => setForm({ ...form, type: e.target.value as WarehouseType })} data-testid="select-warehouse-type">{warehouseTypes.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</select></Field>
      <Field label="Şube">
        <select
          value={form.branchId ?? ''}
          disabled={!isOwner}
          onChange={event => setForm({ ...form, branchId: event.target.value || null })}
          data-testid="select-warehouse-branch"
        >
          {(!selectedBranchId || warehouse?.branchId === null) && <option value="">Şube atanmamış</option>}
          {branchOptions.filter(branch => branch.status === 'active').map(branch => <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>)}
        </select>
        <p className="mt-1 text-[10px] leading-4 text-muted-foreground">{isOwner ? 'Seçili şubeye bağlanan depolar, stok işlemlerinde yalnız o şube kapsamında görünür.' : 'Depo, erişiminiz olan şubeye bağlıdır.'}</p>
      </Field>
    </div><footer className="flex justify-end gap-2 border-t border-border px-5 py-4 sm:px-6"><button type="button" onClick={onClose} className="stock-secondary rounded-md px-4 py-2 text-xs font-semibold" data-testid="button-cancel-warehouse">Vazgeç</button><button type="submit" disabled={create.isPending || update.isPending} className="stock-primary rounded-md px-5 py-2 text-xs font-semibold" data-testid="button-save-warehouse">{create.isPending || update.isPending ? 'Kaydediliyor…' : 'Kaydet'}</button></footer></form>
  </Modal>;
}
export default function StockPage({
  readOnly = false,
  canEdit = !readOnly,
  canManageBarcodeGeneration = false,
}: {
  readOnly?: boolean;
  canEdit?: boolean;
  canManageBarcodeGeneration?: boolean;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<StockTab>(() => {
    const requested = requestedStockView();
    if (!canEdit && (requested === 'movements' || requested === 'counts' || requested === 'locations')) return 'cards';
    return requested;
  });
  const [initialMovementType] = useState<StockQuickMovementType | null>(() => canEdit ? requestedStockAction() : null);
  const [search, setSearch] = useState('');
  const [productKindFilter, setProductKindFilter] = useState<'all' | 'unspecified' | NonNullable<StockCard['productKind']>>('all');
  const [debounced, setDebounced] = useState('');
  const [editor, setEditor] = useState<string | 'new' | null>(null);
  const [traceHistoryCard, setTraceHistoryCard] = useState<StockCard | null>(null);
  const [warehouseEditor, setWarehouseEditor] = useState<Warehouse | 'new' | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [barcodeGenerationOpen, setBarcodeGenerationOpen] = useState(false);
  const [barcodePreviewCount, setBarcodePreviewCount] = useState<number | null>(null);
  const [barcodeGenerationError, setBarcodeGenerationError] = useState<unknown>(null);
  const changeTab = (next: StockTab) => {
    if (!canEdit && (next === 'movements' || next === 'counts' || next === 'locations')) return;
    setTab(next);
    setActionError(null);
    const url = new URL(window.location.href);
    if (next === 'cards') url.searchParams.delete('view');
    else url.searchParams.set('view', next);
    url.searchParams.delete('action');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    window.dispatchEvent(new CustomEvent('production:stock-tab-change', { detail: next }));
  };
  useEffect(() => {
    if (!initialMovementType) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('action');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, [initialMovementType]);
  useEffect(() => {
    if (!canEdit) return;
    setTab(requestedStockView());
  }, [canEdit]);
  useEffect(() => {
    const handleStockTabChange = (event: Event) => {
      const requested = (event as CustomEvent<string>).detail;
      if (!stockTabs.has(requested as StockTab)) return;
      if (!canEdit && (requested === 'movements' || requested === 'counts' || requested === 'locations')) return;
      setTab(requested as StockTab);
      setActionError(null);
    };
    window.addEventListener('production:stock-tab-change', handleStockTabChange);
    return () => window.removeEventListener('production:stock-tab-change', handleStockTabChange);
  }, [canEdit]);
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(search.trim()), 300); return () => window.clearTimeout(timer); }, [search]);
  const cards = useGetStockCards(debounced ? { search: debounced } : undefined);
  const allCards = useGetStockCards();
  const generateMissingBarcodes = useGenerateMissingStockCardBarcodes();
  const missingBarcodeCount = (allCards.data ?? []).filter((card) => !card.barcode?.trim()).length;
  const visibleCards = (cards.data ?? [])
    .filter((card) => productKindFilter === 'all' || (productKindFilter === 'unspecified' ? card.productKind === null : card.productKind === productKindFilter))
    .sort(compareStockCardsByCode);
  const balances = useGetStockBalances();
  const balanceRows = balances.data ?? [];
  const visibleCardIds = new Set(visibleCards.map((card) => card.id));
  const visibleBalanceRows = balanceRows.filter((balance) => visibleCardIds.has(balance.stockCardId));
  const quantityByCard = new Map<string, number>();
  for (const balance of balanceRows) {
    quantityByCard.set(balance.stockCardId, (quantityByCard.get(balance.stockCardId) ?? 0) + balance.quantity);
  }
  const cardsInStock = new Set(visibleBalanceRows.filter((balance) => balance.quantity > 0).map((balance) => balance.stockCardId)).size;
  const criticalLocations = visibleBalanceRows.filter((balance) => balance.quantity < 0 || (balance.minimumQuantity > 0 && balance.quantity <= balance.minimumQuantity)).length;
  const inventoryValue = visibleBalanceRows.reduce((total, balance) => total + balance.inventoryValue, 0);
  const hasEstimatedValue = visibleBalanceRows.some((balance) => balance.valuationIsEstimated);
  const organization = useSignedInOrganizationContext();
  const isOwner = Boolean(organization.data?.isOwner);
  const selectedBranchId = isOwner ? selectedProductionBranchId() : null;
  const branches = useGetBranches({ query: { queryKey: getGetBranchesQueryKey(), enabled: isOwner } });
  const employeeBranch = useGetBranch(organization.data?.branchId ?? '', {
    query: {
      queryKey: getGetBranchQueryKey(organization.data?.branchId ?? ''),
      enabled: !isOwner && Boolean(organization.data?.branchId),
    },
  });
  const branchNameById = new Map([
    ...(branches.data ?? []).map(branch => [branch.id, `${branch.code} · ${branch.name}`] as const),
    ...(employeeBranch.data ? [[employeeBranch.data.id, `${employeeBranch.data.code} · ${employeeBranch.data.name}`] as const] : []),
  ]);
  const warehouses = useGetWarehouses({ includeUnassigned: true });
  const warehouseCount = (warehouses.data ?? []).filter(warehouse => !selectedBranchId || warehouse.branchId === selectedBranchId).length;
  const createCardForImport = useCreateStockCard();
  const createWarehouseForImport = useCreateWarehouse();
  const deleteCard = useDeleteStockCard();
  const deleteWarehouse = useDeleteWarehouse();
  const prepareBarcodeGeneration = async () => {
    setActionError(null);
    setActionSuccess(null);
    setBarcodeGenerationError(null);
    const refreshed = await allCards.refetch();
    if (refreshed.error || !refreshed.data) {
      setActionError(refreshed.error ?? new Error('Stok kartları doğrulanamadı. Yeniden deneyin.'));
      return;
    }
    const missing = refreshed.data.filter((card) => !card.barcode?.trim()).length;
    if (missing === 0) {
      setActionSuccess('Eksik barkod bulunmuyor; hiçbir kayıt değiştirilmedi.');
      return;
    }
    setBarcodePreviewCount(missing);
    setBarcodeGenerationOpen(true);
  };
  const closeBarcodeGeneration = () => {
    if (generateMissingBarcodes.isPending) return;
    setBarcodeGenerationOpen(false);
    setBarcodePreviewCount(null);
    setBarcodeGenerationError(null);
  };
  const applyBarcodeGeneration = async () => {
    if (barcodePreviewCount === null) return;
    setBarcodeGenerationError(null);
    try {
      const result = await generateMissingBarcodes.mutateAsync({ data: { confirmed: true } });
      await queryClient.invalidateQueries({ queryKey: getGetStockCardsQueryKey() });
      const environmentName = result.environment === 'test' ? 'Test' : 'Canlı';
      const updatedMessage = result.updatedCount > 0
        ? `${environmentName} ortamında ${formatStockQuantity(result.updatedCount)} stok kartının barkodu oluşturuldu.`
        : `${environmentName} ortamında güncellenecek boş barkod kalmadı; hiçbir mevcut barkod değiştirilmedi.`;
      const skippedMessage = result.skippedCount > 0
        ? ` ${formatStockQuantity(result.skippedCount)} stok kodu Code 128 karakter sınırına uymadığı için atlandı.`
        : '';
      setActionSuccess(`${updatedMessage}${skippedMessage}`);
      setBarcodeGenerationOpen(false);
      setBarcodePreviewCount(null);
    } catch (reason) {
      setBarcodeGenerationError(reason);
    }
  };
  const removeCard = async (card: StockCard) => {
    if (!window.confirm(`“${card.code} · ${card.name}” stok kartı kalıcı olarak silinsin mi? Bağlı kayıtlar varsa işlem engellenebilir.`)) return;
    setActionError(null);
    setActionSuccess(null);
    try {
      await deleteCard.mutateAsync({ id: card.id });
      await queryClient.invalidateQueries({ queryKey: getGetStockCardsQueryKey() });
      await queryClient.invalidateQueries({ queryKey: getGetStockBalancesQueryKey() });
    }
    catch (reason) { setActionError(reason); }
  };
  const removeWarehouse = async (item: Warehouse) => {
    if (!window.confirm(`“${item.code} · ${item.name}” deposu kalıcı olarak silinsin mi?`)) return;
    setActionError(null);
    setActionSuccess(null);
    try { await deleteWarehouse.mutateAsync({ id: item.id }); await queryClient.invalidateQueries({ queryKey: getGetWarehousesQueryKey() }); }
    catch (reason) { setActionError(reason); }
  };
  return <div className="stock-workspace animate-rise space-y-4 pb-12">
    <div className="stock-banner overflow-hidden rounded-lg px-5 py-6 text-[#f5fbfd] sm:px-7 sm:py-7">
      <p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#86c9dd]">Ticari / Ana kayıtlar</p>
       <div className="mt-2 flex items-end justify-between gap-4"><div><h1 className="font-serif text-2xl font-bold tracking-tight sm:text-[28px]">Stok / Depo</h1><p className="mt-1.5 max-w-xl text-xs leading-5 text-[#adbfce]">{readOnly ? "Stok kartlarını, miktarları, barkod etiketlerini ve depoları görüntüleyin." : "Stok kartlarını, fiyatları, barkod etiketlerini, hareketleri ve depo tanımlarını yönetin."}</p></div><Boxes className="hidden size-11 text-[#6da5ba]/45 sm:block" strokeWidth={1.2} /></div>
    </div>
    <div className="stock-panel overflow-hidden" data-read-only={readOnly ? "true" : undefined} data-can-edit={canEdit ? "true" : "false"}>
      <nav className="flex gap-5 overflow-x-auto border-b border-border px-5" aria-label="Stok bölümleri">
         <button type="button" onClick={() => changeTab('cards')} data-testid="button-tab-stock-cards" className={`shrink-0 border-b-2 py-3 text-xs font-bold ${tab === 'cards' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>Stok Kartları</button>
         {canEdit && <button type="button" onClick={() => changeTab('movements')} data-testid="button-tab-stock-movements" className={`shrink-0 border-b-2 py-3 text-xs font-bold ${tab === 'movements' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>Stok Hareketleri</button>}
         {!readOnly && <button type="button" onClick={() => changeTab('prices')} data-testid="button-tab-stock-prices" className={`shrink-0 border-b-2 py-3 text-xs font-bold ${tab === 'prices' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>Fiyat Listesi</button>}
         <button type="button" onClick={() => changeTab('barcodes')} data-testid="button-tab-stock-barcodes" className={`shrink-0 border-b-2 py-3 text-xs font-bold ${tab === 'barcodes' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>Barkod Etiket</button>
         <button type="button" onClick={() => changeTab('warehouses')} data-testid="button-tab-warehouses" className={`shrink-0 border-b-2 py-3 text-xs font-bold ${tab === 'warehouses' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>Depolar</button>
         {canEdit && <button type="button" onClick={() => changeTab('counts')} data-testid="button-tab-stock-counts" className={`shrink-0 border-b-2 py-3 text-xs font-bold ${tab === 'counts' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>Stok Sayımı</button>}
         {canEdit && <button type="button" onClick={() => changeTab('locations')} data-testid="button-tab-stock-locations" className={`shrink-0 border-b-2 py-3 text-xs font-bold ${tab === 'locations' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>Raflar</button>}
      </nav>
      {tab === 'cards' ? <>
        {canEdit && <div className="px-4 pt-4 sm:px-5"><ExcelImportPanel
          title="Stok kartlarını Excel'den ekle"
          description="Şablonu indirip doldurun. Aynı stok kodu varsa kayıt değiştirilmeden atlanır."
          fileName="stok-kartlari-sablonu"
          testId="stock-cards"
          sheets={stockCardTemplate}
          existingKeys={(allCards.data ?? []).map((card) => card.code)}
          getKey={(item) => item.code}
          parseWorkbook={parseStockCardWorkbook}
          importRecord={async (data) => { await createCardForImport.mutateAsync({ data }); }}
          onImported={async () => {
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: getGetStockCardsQueryKey() }),
              queryClient.invalidateQueries({ queryKey: getGetStockBalancesQueryKey() }),
            ]);
          }}
          disabled={allCards.isLoading || allCards.isError}
        /></div>}
         <section className="space-y-3 border-b border-border p-4 sm:p-5" aria-label="Stok özeti" data-testid="stock-summary">
           {balances.isError ? <Notice error={balances.error} retry={() => void balances.refetch()} /> : null}
           <div className={`grid gap-3 sm:grid-cols-2 ${readOnly ? 'xl:grid-cols-4' : 'xl:grid-cols-5'}`}>
             <StockSummaryMetric icon={<Boxes className="size-4" />} title="Stok kartı" value={cards.isLoading ? '…' : cards.isError ? '—' : formatStockQuantity(visibleCards.length)} detail={debounced || productKindFilter !== 'all' ? 'Geçerli filtre kapsamı' : 'Kayıtlı ürün ve malzeme'} />
             <StockSummaryMetric icon={<PackageCheck className="size-4" />} title="Stokta bulunan ürün" value={balances.isLoading || cards.isLoading ? '…' : balances.isError || cards.isError ? '—' : formatStockQuantity(cardsInStock)} detail="Miktarı sıfırdan büyük kart" tone="green" />
             <StockSummaryMetric icon={<AlertTriangle className="size-4" />} title="Kritik stok konumu" value={balances.isLoading || cards.isLoading ? '…' : balances.isError || cards.isError ? '—' : formatStockQuantity(criticalLocations)} detail="Minimum seviyede veya negatif" tone={criticalLocations ? 'red' : 'green'} />
              <StockSummaryMetric icon={<WarehouseIcon className="size-4" />} title="Depo" value={warehouses.isLoading ? '…' : warehouses.isError ? '—' : formatStockQuantity(warehouseCount)} detail="Seçili şubedeki stok depoları" tone="amber" />
             {!readOnly && <StockSummaryMetric icon={<CircleDollarSign className="size-4" />} title="FIFO stok değeri" value={balances.isLoading ? '…' : balances.isError ? '—' : formatStockMoney(inventoryValue)} detail={hasEstimatedValue ? 'Tahmini açılış maliyeti içerir' : 'Mevcut maliyet katmanları'} />}
           </div>
         </section>
        <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex w-full flex-col gap-2 sm:max-w-[620px] sm:flex-row">
            <div className="relative min-w-0 flex-1"><Search className="absolute left-3 top-3 size-4 text-muted-foreground" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Kod, ad, barkod veya OEM ile ara" aria-label="Stok kartlarında ara" data-testid="input-search-stock" className="stock-search pl-9" /></div>
            <select value={productKindFilter} onChange={event => setProductKindFilter(event.target.value as typeof productKindFilter)} aria-label="Ürün türüne göre filtrele" data-testid="select-filter-stock-product-kind" className="stock-search sm:max-w-[260px]">
              <option value="all">Tüm ürün türleri</option>
              <option value="unspecified">Belirtilmedi</option>
              {Object.entries(productKindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            {canManageBarcodeGeneration && <button
              type="button"
              onClick={() => void prepareBarcodeGeneration()}
              disabled={allCards.isLoading || generateMissingBarcodes.isPending}
              title="Yalnızca seçili Test/Canlı ortamındaki şirketin boş barkodlarını stok kodundan doldurur."
              data-testid="button-generate-missing-stock-barcodes"
              className="stock-secondary inline-flex min-h-[39px] items-center justify-center gap-2 rounded-md px-3 text-xs font-semibold disabled:opacity-50"
            >
              <RefreshCw className="size-3.5" />
              {allCards.isError ? 'Barkod durumunu yenile' : missingBarcodeCount > 0 ? `Boş barkodları doldur (${formatStockQuantity(missingBarcodeCount)})` : 'Eksik barkod yok'}
            </button>}
            {canEdit && <button type="button" onClick={() => setEditor('new')} data-testid="button-new-stock" className="stock-primary inline-flex min-h-[39px] items-center justify-center gap-2 rounded-md px-4 text-xs font-bold"><Plus className="size-4" /> Yeni stok kartı</button>}
          </div>
        </div>
         {actionError && <div className="px-5 pt-4"><Notice error={actionError} /></div>}
         {actionSuccess && <p role="status" className="mx-5 mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900" data-testid="status-stock-action-success">{actionSuccess}</p>}
        <div className="flex items-center justify-between px-5 py-3 text-[11px] text-muted-foreground"><span data-testid="text-stock-count">{cards.data ? productKindFilter === 'all' ? `${cards.data.length} stok kartı` : `${visibleCards.length} / ${cards.data.length} stok kartı` : 'Stok kartları yükleniyor'}</span><span>Kart bilgileri</span></div>
        {cards.isLoading ? <div className="space-y-2 px-5 pb-5">{[1, 2, 3, 4, 5].map(n => <div key={n} className="skeleton h-14 rounded-md" />)}</div>
          : cards.isError ? <div className="px-5 pb-5"><Notice error={cards.error} retry={() => cards.refetch()} /></div>
          : !visibleCards.length ? <div className="mx-5 mb-5 flex flex-col items-center rounded-lg border border-dashed border-border bg-[#f8fbfc] px-5 py-12 text-center"><Archive className="size-8 text-[#8fb0c2]" strokeWidth={1.4} /><h3 className="mt-3 text-sm font-bold text-[#20384e]">{(cards.data?.length ?? 0) || search || productKindFilter !== 'all' ? 'Eşleşen stok kartı bulunamadı' : 'Henüz stok kartı yok'}</h3><p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{(cards.data?.length ?? 0) || search || productKindFilter !== 'all' ? 'Arama veya ürün türü filtresini değiştirip tekrar deneyin.' : 'İlk ürün veya malzeme kaydınızı oluşturarak stok ana verisini hazırlayın.'}</p>{!(cards.data?.length ?? 0) && !search && productKindFilter === 'all' && <button type="button" onClick={() => setEditor('new')} className="mt-4 text-xs font-bold text-primary" data-testid="button-empty-new-stock">İlk stok kartını oluştur <ArrowRight className="inline size-3" /></button>}</div>
             : <div className="overflow-x-auto"><table className="w-full min-w-[1320px] border-collapse text-left"><thead className="bg-[#f1f5f8] text-[10px] font-bold uppercase tracking-[.1em] text-[#667b8c]"><tr><th className="px-4 py-2.5">Fotoğraf</th><th className="w-[132px] min-w-[132px] whitespace-nowrap px-5 py-2.5">Stok kodu</th><th className="w-[156px] min-w-[156px] whitespace-nowrap px-4 py-2.5">Barkod</th><th className="px-4 py-2.5">Stok adı</th><th className="px-4 py-2.5">Ürün türü</th><th className="px-4 py-2.5">OEM / referans</th><th className="px-4 py-2.5">Birim</th><th className="px-4 py-2.5 text-right">Mevcut</th><th className="px-4 py-2.5 text-right">Koli adedi</th><th className="px-4 py-2.5 text-right">Satış fiyatı</th><th className="px-5 py-2.5 text-right">İşlem</th></tr></thead><tbody>{visibleCards.map(card => {
             const quantity = quantityByCard.get(card.id) ?? 0;
                return <tr key={card.id} data-testid={`row-stock-${card.id}`} className="border-t border-[#ecf1f4] text-xs hover:bg-[#f7fafc]"><td className="px-4 py-2"><StockPhoto cardId={card.id} photoPath={card.photoPath} name={card.name} className="size-10 rounded-md" /></td><td className="whitespace-nowrap px-5 py-3 font-mono text-[11px] font-semibold text-[#276f94]">{card.code}</td><td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-[#34495a]" data-testid={`text-stock-barcode-${card.id}`}>{card.barcode || '—'}</td><td className="max-w-[280px] px-4 py-3 font-semibold text-[#20384e]"><span className="block truncate">{card.name}</span>{card.compatibleBrandModel && <span className="block truncate pt-0.5 text-[10px] font-normal text-muted-foreground">{card.compatibleBrandModel}</span>}</td><td className="px-4 py-3" data-testid={`text-stock-product-kind-${card.id}`}>{card.productKind ? productKindLabels[card.productKind] : 'Belirtilmedi'}</td><td className="px-4 py-3 font-mono text-[11px] text-muted-foreground">{card.oemReference || '—'}</td><td className="px-4 py-3 text-muted-foreground">{card.mainUnit}</td><td className={`px-4 py-3 text-right font-semibold tabular-nums ${quantity < 0 ? 'text-red-700' : 'text-[#20384e]'}`} data-testid={`text-stock-balance-${card.id}`}>{balances.isError ? '—' : `${formatStockQuantity(quantity)} ${card.mainUnit}`}</td><td className="px-4 py-3 text-right tabular-nums">{card.cartonQuantity}</td><td className="px-4 py-3 text-right tabular-nums">{new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(card.salesPrice)}</td><td className="px-5 py-3"><div className="flex justify-end gap-1">{(card.trackingMode === 'lot' || card.trackingMode === 'serial') && <button type="button" onClick={() => setTraceHistoryCard(card)} data-testid={`button-stock-trace-history-${card.id}`} aria-label={`${card.name} lot/seri bakiye ve hareket geçmişi`} title="Lot/seri bakiyesi ve hareket geçmişi" className="stock-secondary rounded-md p-1.5"><History className="size-3.5" /></button>}<button type="button" onClick={() => setEditor(card.id)} data-testid={`button-edit-stock-${card.id}`} aria-label={`${card.name} düzenle`} className="stock-secondary rounded-md p-1.5"><Pencil className="size-3.5" /></button><button type="button" onClick={() => removeCard(card)} disabled={deleteCard.isPending} data-testid={`button-delete-stock-${card.id}`} aria-label={`${card.name} sil`} className="stock-danger rounded-md border border-red-100 p-1.5"><Trash2 className="size-3.5" /></button></div></td></tr>;
           })}</tbody></table></div>}
        </> : tab === 'prices' || tab === 'barcodes' ? <StockCatalogView tab={tab} /> : tab === 'warehouses' ? <>
        <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-sm font-bold">Depo tanımları</h2><p className="mt-1 text-xs text-muted-foreground">Fiziksel ve özel amaçlı depoları tanımlayın.</p></div><button type="button" onClick={() => setWarehouseEditor('new')} data-testid="button-new-warehouse" className="stock-primary inline-flex min-h-[39px] items-center justify-center gap-2 rounded-md px-4 text-xs font-bold"><Plus className="size-4" /> Yeni depo</button></div>
        {canEdit && <div className="px-4 pt-4 sm:px-5"><ExcelImportPanel
          title="Depoları Excel'den ekle"
          description="Kod, ad, tür ve adresi toplu ekleyin; eşleşen depo kodları değiştirilmez."
          fileName="depolar-sablonu"
          testId="warehouses"
          sheets={warehouseTemplate}
          existingKeys={(warehouses.data ?? []).map((warehouse) => warehouse.code)}
          getKey={(item) => item.code}
          parseWorkbook={parseWarehouseWorkbook}
          importRecord={async (data) => { await createWarehouseForImport.mutateAsync({ data }); }}
          onImported={() => queryClient.invalidateQueries({ queryKey: getGetWarehousesQueryKey() })}
          disabled={warehouses.isLoading || warehouses.isError}
        /></div>}
        {actionError && <div className="px-5 pt-4"><Notice error={actionError} /></div>}
        {warehouses.isLoading ? <div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map(n => <div key={n} className="skeleton h-32 rounded-md" />)}</div>
          : warehouses.isError ? <div className="p-5"><Notice error={warehouses.error} retry={() => warehouses.refetch()} /></div>
          : !warehouses.data?.length ? <div className="mx-5 my-5 flex flex-col items-center rounded-lg border border-dashed border-border bg-[#f8fbfc] px-5 py-12 text-center"><WarehouseIcon className="size-8 text-[#8fb0c2]" strokeWidth={1.4} /><h3 className="mt-3 text-sm font-bold">Henüz depo tanımlanmamış</h3><p className="mt-1 text-xs text-muted-foreground">İlk deponuzu ekleyerek depo ana verisini oluşturun.</p><button type="button" onClick={() => setWarehouseEditor('new')} className="mt-4 text-xs font-bold text-primary" data-testid="button-empty-new-warehouse">Yeni depo ekle <ArrowRight className="inline size-3" /></button></div>
           : <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-3">{warehouses.data.map(item => <article key={item.id} data-testid={`card-warehouse-${item.id}`} className="rounded-lg border border-border bg-[#fcfefe] p-4 transition-colors hover:border-[#b9d1dd]"><div className="flex items-start justify-between gap-2"><div className="flex size-9 items-center justify-center rounded-md bg-[#eaf4f7] text-primary"><WarehouseIcon className="size-4" /></div><span className="rounded-full bg-[#edf3f6] px-2.5 py-1 text-[10px] font-semibold text-[#60798b]">{warehouseTypes.find(t => t.value === item.type)?.label}</span></div><p className="mt-3 font-mono text-[10px] font-bold text-primary">{item.code}</p><h3 className="mt-0.5 text-sm font-bold">{item.name}</h3><p className="mt-1 flex min-h-5 items-center gap-1.5 truncate text-xs text-muted-foreground"><MapPin className="size-3 shrink-0" />{item.address || 'Adres belirtilmedi'}</p><p className="mt-1 text-[10px] text-muted-foreground" data-testid={`text-warehouse-branch-${item.id}`}>Şube: {item.branchId ? branchNameById.get(item.branchId) ?? item.branchId : 'Atanmamış'}</p><div className="mt-4 flex justify-end gap-2 border-t border-border pt-3"><button type="button" onClick={() => setWarehouseEditor(item)} data-testid={`button-edit-warehouse-${item.id}`} className="stock-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold"><Pencil className="size-3" /> Düzenle</button><button type="button" onClick={() => removeWarehouse(item)} disabled={deleteWarehouse.isPending || Boolean(selectedBranchId && item.branchId !== selectedBranchId)} title={selectedBranchId && item.branchId !== selectedBranchId ? 'Bu depo önce seçili şubeye atanmalıdır.' : 'Depoyu sil'} data-testid={`button-delete-warehouse-${item.id}`} className="stock-danger inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold disabled:opacity-40"><Trash2 className="size-3" /> Sil</button></div></article>)}</div>}
        </> : <StockInventoryPage tab={tab} initialMovementType={initialMovementType ?? undefined} />}
    </div>
     {traceHistoryCard && <StockTraceHistoryDialog card={traceHistoryCard} onClose={() => setTraceHistoryCard(null)} />}
     {canEdit && editor && <CardEditor key={editor} id={editor === 'new' ? null : editor} onClose={() => setEditor(null)} />}
    {canEdit && warehouseEditor && <WarehouseEditor key={warehouseEditor === 'new' ? 'new' : warehouseEditor.id} warehouse={warehouseEditor === 'new' ? null : warehouseEditor} onClose={() => setWarehouseEditor(null)} />}
    {canManageBarcodeGeneration && barcodeGenerationOpen && barcodePreviewCount !== null && <Modal
      title="Boş barkodları doldur"
      subtitle="İşlem yalnızca seçili veritabanı ortamındaki stok kartlarını etkiler."
      onClose={closeBarcodeGeneration}
    >
      <div className="space-y-4 p-5 sm:p-6">
        {barcodeGenerationError !== null && <Notice error={barcodeGenerationError} />}
        <p className="text-sm leading-6 text-[#20384e]">
          <strong>{formatStockQuantity(barcodePreviewCount)} stok kartında</strong> barkod alanı boş.
          Onaylarsanız bu alanlar, ilgili stok kodunun aynısıyla doldurulur.
        </p>
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
          Yalnızca sizin şirketinizdeki boş barkod alanları güncellenir. Mevcut barkodlar korunur.
          Oluşturulan değerler ürün standardı barkodu değil, stok kodundan türetilen şirket içi Code 128 barkodlarıdır.
          Kod 128’in yazdırma karakter aralığı dışında kalan stok kodları atlanır.
        </div>
        <footer className="flex justify-end gap-2 border-t border-border pt-4">
          <button type="button" onClick={closeBarcodeGeneration} disabled={generateMissingBarcodes.isPending} className="stock-secondary rounded-md px-4 py-2 text-xs font-semibold" data-testid="button-cancel-barcode-generation">Vazgeç</button>
          <button type="button" onClick={() => void applyBarcodeGeneration()} disabled={generateMissingBarcodes.isPending} className="stock-primary rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-50" data-testid="button-confirm-barcode-generation">
            {generateMissingBarcodes.isPending ? 'Barkodlar oluşturuluyor…' : 'Onayla ve barkod oluştur'}
          </button>
        </footer>
      </div>
    </Modal>}
  </div>;
}