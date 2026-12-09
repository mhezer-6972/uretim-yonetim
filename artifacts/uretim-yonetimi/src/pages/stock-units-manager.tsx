import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  getGetStockUnitsQueryKey,
  useCreateStockUnit,
  useDeleteStockUnit,
  useGetStockUnits,
  useUpdateStockUnit,
  type StockUnit,
} from '@workspace/api-client-react';

function messageFor(error: unknown): string {
  if (error && typeof error === 'object') {
    if ('data' in error && error.data && typeof error.data === 'object' && 'error' in error.data) {
      return String(error.data.error);
    }
    if ('message' in error) return String(error.message);
  }
  return 'İşlem tamamlanamadı. Lütfen yeniden deneyin.';
}

export default function StockUnitsManager() {
  const queryClient = useQueryClient();
  const units = useGetStockUnits();
  const create = useCreateStockUnit();
  const update = useUpdateStockUnit();
  const remove = useDeleteStockUnit();
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [editing, setEditing] = useState<StockUnit | null>(null);
  const [editDescription, setEditDescription] = useState('');
  const [error, setError] = useState<unknown>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: getGetStockUnitsQueryKey() });
  const addUnit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await create.mutateAsync({ data: { code: code.trim(), description: description.trim() || null } });
      await refresh();
      setCode('');
      setDescription('');
    } catch (reason) {
      setError(reason);
    }
  };
  const saveUnit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing?.id) return;
    setError(null);
    try {
      await update.mutateAsync({ id: editing.id, data: { description: editDescription.trim() || null } });
      await refresh();
      setEditing(null);
    } catch (reason) {
      setError(reason);
    }
  };
  const deleteUnit = async (unit: StockUnit) => {
    if (!unit.id || !window.confirm(`“${unit.code}” birimi silinsin mi? Bu işlem geri alınamaz.`)) return;
    setError(null);
    try {
      await remove.mutateAsync({ id: unit.id });
      await refresh();
      if (editing?.id === unit.id) setEditing(null);
    } catch (reason) {
      setError(reason);
    }
  };

  return <div data-testid="stock-units-manager">
    <div className="border-b border-border px-5 py-5">
      <h2 className="font-serif text-lg font-semibold text-[#18354b]">Ölçü birimleri</h2>
      <p className="mt-1 text-xs text-muted-foreground">Hazır birimleri stok kartlarında seçin veya kendi birim kodunuzu kaydedin. Hazır birimler değiştirilemez.</p>
    </div>
    <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(240px,320px)_minmax(0,1fr)]">
      <div className="self-start rounded-lg border border-border bg-[#f8fbfc] p-4">
        <h3 className="text-sm font-bold text-[#18354b]">Yeni birim ekle</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">Eklediğiniz birim, stok kartının Ana birim listesinde görünür.</p>
        <form onSubmit={addUnit} className="mt-4 space-y-3">
          <label className="block">
            <span className="control-label">Birim kodu *</span>
            <input required maxLength={24} value={code} onChange={event => setCode(event.target.value.toLocaleUpperCase('tr-TR'))}
              placeholder="Örn. TON" data-testid="input-stock-unit-code" className="stock-search" />
          </label>
          <label className="block">
            <span className="control-label">Açıklama</span>
            <input maxLength={120} value={description} onChange={event => setDescription(event.target.value)}
              placeholder="Örn. Ton" data-testid="input-stock-unit-description" className="stock-search" />
          </label>
          <button type="submit" disabled={create.isPending} className="stock-primary inline-flex min-h-[38px] items-center gap-2 rounded-md px-4 text-xs font-bold" data-testid="button-create-stock-unit">
            <Plus className="size-4" />{create.isPending ? 'Kaydediliyor…' : 'Birimi kaydet'}
          </button>
        </form>
      </div>
      <div className="min-w-0">
        {error !== null && <div role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">{messageFor(error)}</div>}
        {editing && <form onSubmit={saveUnit} className="mb-4 rounded-lg border border-[#b9d1dd] bg-[#f1f8fb] p-4">
          <h3 className="text-xs font-bold text-[#18354b]">{editing.code} · Açıklamayı düzenle</h3>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="min-w-[180px] flex-1">
              <span className="control-label">Açıklama</span>
              <input maxLength={120} value={editDescription} onChange={event => setEditDescription(event.target.value)}
                className="stock-search" data-testid="input-edit-stock-unit-description" />
            </label>
            <button type="submit" disabled={update.isPending} className="stock-primary inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-xs font-semibold" data-testid="button-save-stock-unit"><Check className="size-3.5" /> Kaydet</button>
            <button type="button" onClick={() => setEditing(null)} className="stock-secondary inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-xs font-semibold"><X className="size-3.5" /> Vazgeç</button>
          </div>
        </form>}
        {units.isLoading ? <div className="space-y-2">{[1, 2, 3].map(item => <div key={item} className="skeleton h-12 rounded-md" />)}</div>
          : units.isError ? <div role="alert" className="rounded-lg border border-red-200 p-4 text-xs text-red-800">{messageFor(units.error)} <button type="button" onClick={() => units.refetch()} className="ml-2 font-bold underline">Yeniden dene</button></div>
          : <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[460px] border-collapse text-left text-xs">
              <thead className="bg-[#f1f5f8] text-[10px] font-bold uppercase tracking-wider text-[#667b8c]"><tr><th className="px-4 py-3">Kod</th><th className="px-4 py-3">Açıklama</th><th className="px-4 py-3">Tür</th><th className="px-4 py-3 text-right">İşlem</th></tr></thead>
              <tbody>{units.data?.map(unit => <tr key={unit.id ?? unit.code} className="border-t border-[#ecf1f4]" data-testid={`row-stock-unit-${unit.code}`}>
                <td className="px-4 py-3 font-mono font-bold text-[#276f94]">{unit.code}</td>
                <td className="px-4 py-3 text-[#20384e]">{unit.description || '—'}</td>
                <td className="px-4 py-3 text-muted-foreground">{unit.isDefault ? 'Hazır' : 'Özel'}</td>
                <td className="px-4 py-3 text-right">{!unit.isDefault && <span className="inline-flex gap-1">
                  <button type="button" onClick={() => { setEditing(unit); setEditDescription(unit.description ?? ''); setError(null); }} aria-label={`${unit.code} açıklamasını düzenle`} className="stock-secondary rounded-md p-2" data-testid={`button-edit-stock-unit-${unit.id}`}><Pencil className="size-3.5" /></button>
                  <button type="button" onClick={() => deleteUnit(unit)} disabled={remove.isPending} aria-label={`${unit.code} birimini sil`} className="stock-danger rounded-md border border-red-100 p-2" data-testid={`button-delete-stock-unit-${unit.id}`}><Trash2 className="size-3.5" /></button>
                </span>}</td>
              </tr>)}</tbody>
            </table>
          </div>}
      </div>
    </div>
  </div>;
}