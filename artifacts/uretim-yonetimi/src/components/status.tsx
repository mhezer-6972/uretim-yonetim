import { cn } from '@/lib/utils';

const orderLabels: Record<string, string> = { new: 'Yeni', planned: 'Planlandı', in_progress: 'Üretimde', ready: 'Hazır', shipped: 'Sevk edildi', cancelled: 'İptal' };
const workLabels: Record<string, string> = { planned: 'Planlandı', in_progress: 'Üretimde', paused: 'Beklemede', completed: 'Tamamlandı', cancelled: 'İptal' };
const priorityLabels: Record<string, string> = { low: 'Düşük', normal: 'Normal', high: 'Yüksek', urgent: 'Acil' };
export const labelOrderStatus = (value: string) => orderLabels[value] ?? value;
export const labelWorkStatus = (value: string) => workLabels[value] ?? value;
export const labelPriority = (value: string) => priorityLabels[value] ?? value;
export function StatusPill({ value, kind = 'order' }: { value: string; kind?: 'order' | 'work' | 'priority' }) {
  const color = value === 'urgent' || value === 'cancelled' ? 'bg-red-50 text-red-700 border-red-200' :
    value === 'in_progress' ? 'bg-sky-50 text-sky-700 border-sky-200' :
    value === 'completed' || value === 'shipped' || value === 'ready' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
    value === 'paused' || value === 'high' ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-slate-50 text-slate-600 border-slate-200';
  const label = kind === 'work' ? labelWorkStatus(value) : kind === 'priority' ? labelPriority(value) : labelOrderStatus(value);
  return <span className={cn('inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold', color)} data-testid={`status-${value}`}>{label}</span>;
}