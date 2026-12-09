import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import type {
  QualityControlPlan,
  QualityControlPlanInput,
  QualityControlPlanUpdate,
  QualityCriterionInput,
  QualityWorkspace,
} from '@workspace/api-client-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const allProducts = '__legacy_all_products__';
const stages: Record<string, string> = { incoming: 'Giriş', process: 'Proses', final: 'Final' };
const phases: Record<string, string> = { prototype: 'Prototip', pre_series: 'Ön seri', serial: 'Seri üretim' };
const methods: Record<string, string> = { measurement: 'Ölçüm', visual: 'Görsel', functional: 'Fonksiyon', document: 'Doküman' };

type PlanDetails = QualityControlPlanInput['details'];
type PlanDraft = Omit<QualityControlPlanInput, 'stockCardId' | 'sampleSize' | 'criteria'> & {
  stockCardId: string;
  sampleSize: string;
  criteria: QualityCriterionInput[];
};

function emptyCriterion(): QualityCriterionInput {
  return {
    name: '',
    method: 'measurement',
    unit: null,
    targetValue: null,
    lowerLimit: null,
    upperLimit: null,
    required: true,
    processNumber: null,
    processName: null,
    machineEquipment: null,
    characteristicNumber: null,
    characteristicType: 'product',
    specialCharacteristicClass: null,
    specificationTolerance: null,
    evaluationTechnique: null,
    sampleQuantity: null,
    sampleFrequency: null,
    controlMethod: null,
    reactionPlan: null,
  };
}

function dateField(value: string | null | undefined) {
  return value ? value.slice(0, 10) : '';
}

function clean(value: string | null | undefined) {
  return value?.trim() || null;
}

function Field({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`grid min-w-0 gap-1.5 text-[11px] font-semibold text-foreground ${className}`}>
    <span>{label}</span>{children}
  </label>;
}

const controlClass = 'h-9 min-w-0 w-full rounded-md border border-input bg-background px-2.5 text-xs font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60';
const areaClass = 'min-h-20 min-w-0 w-full rounded-md border border-input bg-background px-2.5 py-2 text-xs font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60';

export function ControlPlanEditor({
  plan,
  stockCards,
  open,
  pending,
  serverError,
  onOpenChange,
  onSave,
}: {
  plan: QualityControlPlan | null;
  stockCards: QualityWorkspace['stockCards'];
  open: boolean;
  pending: boolean;
  serverError: string;
  onOpenChange: (open: boolean) => void;
  onSave: (id: string, data: QualityControlPlanUpdate) => void;
}) {
  const [draft, setDraft] = useState<PlanDraft | null>(null);
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    if (!open || !plan) return;
    const details = plan.details;
    setDraft({
      name: plan.name,
      stage: plan.stage,
      stockCardId: plan.stockCardId ?? allProducts,
      revision: plan.revision,
      sampleSize: String(plan.sampleSize),
      details: {
        productionPhase: details?.productionPhase ?? 'serial',
        planNumber: details?.planNumber ?? null,
        companyName: details?.companyName ?? null,
        partRevision: details?.partRevision ?? null,
        originalDate: dateField(details?.originalDate),
        revisionDate: dateField(details?.revisionDate),
        responsibleName: details?.responsibleName ?? null,
        responsibleContact: details?.responsibleContact ?? null,
        approvedBy: details?.approvedBy ?? null,
        approvedByContact: details?.approvedByContact ?? null,
        approvalDate: dateField(details?.approvalDate),
      },
      criteria: plan.criteria.length
        ? plan.criteria.map(({ id: _id, ...criterion }) => ({ ...criterion }))
        : [emptyCriterion()],
    });
    setValidationError('');
  }, [open, plan?.id]);

  const update = (change: Partial<PlanDraft>) => setDraft((current) => current ? { ...current, ...change } : current);
  const updateDetails = (field: keyof PlanDetails, value: string | null) => setDraft((current) =>
    current ? { ...current, details: { ...current.details, [field]: value } } : current);
  const updateCriterion = (index: number, change: Partial<QualityCriterionInput>) => setDraft((current) =>
    current ? { ...current, criteria: current.criteria.map((criterion, position) => position === index ? { ...criterion, ...change } : criterion) } : current);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!plan || !draft) return;
    const sampleSize = Number(draft.sampleSize);
    if (!draft.name.trim() || !draft.revision.trim() || !draft.criteria.length || draft.criteria.some((item) => !item.name.trim())) {
      setValidationError('Plan adı, revizyon ve adı girilmiş en az bir kontrol karakteristiği gereklidir.');
      return;
    }
    if (!Number.isInteger(sampleSize) || sampleSize < 1 || sampleSize > 1_000_000) {
      setValidationError('Genel örneklem büyüklüğü 1 ile 1.000.000 arasında tam sayı olmalıdır.');
      return;
    }
    if (draft.criteria.some((item) =>
      (item.lowerLimit !== null && item.lowerLimit !== undefined && !Number.isFinite(item.lowerLimit)) ||
      (item.upperLimit !== null && item.upperLimit !== undefined && !Number.isFinite(item.upperLimit)) ||
      (item.lowerLimit != null && item.upperLimit != null && item.lowerLimit > item.upperLimit) ||
      (item.sampleQuantity != null && (!Number.isInteger(item.sampleQuantity) || item.sampleQuantity < 1 || item.sampleQuantity > 1_000_000))
    )) {
      setValidationError('Alt sınır üst sınırdan büyük olamaz; örnek miktarı 1 ile 1.000.000 arasında tam sayı olmalıdır.');
      return;
    }
    if (draft.stockCardId !== allProducts && !stockCards.some((card) => card.id === draft.stockCardId)) {
      setValidationError('Kontrol edilecek ürün kartını seçin.');
      return;
    }
    const data: QualityControlPlanUpdate = {
      name: draft.name.trim(),
      stage: draft.stage,
      revision: draft.revision.trim(),
      sampleSize,
      details: {
        ...draft.details,
        planNumber: clean(draft.details.planNumber),
        companyName: clean(draft.details.companyName),
        partRevision: clean(draft.details.partRevision),
        responsibleName: clean(draft.details.responsibleName),
        responsibleContact: clean(draft.details.responsibleContact),
        approvedBy: clean(draft.details.approvedBy),
        approvedByContact: clean(draft.details.approvedByContact),
        originalDate: draft.details.originalDate || null,
        revisionDate: draft.details.revisionDate || null,
        approvalDate: draft.details.approvalDate || null,
      },
      criteria: draft.criteria.map((item) => ({
        ...item,
        name: item.name.trim(),
        unit: clean(item.unit),
        targetValue: clean(item.targetValue),
        processNumber: clean(item.processNumber),
        processName: clean(item.processName),
        machineEquipment: clean(item.machineEquipment),
        characteristicNumber: clean(item.characteristicNumber),
        specialCharacteristicClass: clean(item.specialCharacteristicClass),
        specificationTolerance: clean(item.specificationTolerance),
        evaluationTechnique: clean(item.evaluationTechnique),
        sampleFrequency: clean(item.sampleFrequency),
        controlMethod: clean(item.controlMethod),
        reactionPlan: clean(item.reactionPlan),
      })),
    };
    if (draft.stockCardId !== allProducts) data.stockCardId = draft.stockCardId;
    onSave(plan.id, data);
  };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[92dvh] max-w-6xl overflow-y-auto p-4 sm:p-6">
      <DialogHeader className="pr-7">
        <DialogTitle>Kontrol planını düzenle</DialogTitle>
        <DialogDescription>Bu sayfadan ayrılmadan plan başlığını, revizyon bilgilerini ve kontrol maddelerini güncelleyin.</DialogDescription>
      </DialogHeader>
      {draft && plan && <form onSubmit={submit} className="space-y-5">
        <section className="space-y-3 rounded-lg border border-primary/20 bg-primary/[.035] p-3 sm:p-4">
          <h3 className="text-xs font-bold uppercase tracking-[.12em] text-primary">Plan kimliği ve kapsamı</h3>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Plan adı"><input className={controlClass} value={draft.name} maxLength={120} required onChange={(event) => update({ name: event.target.value })} /></Field>
            <Field label="Plan numarası"><input className={controlClass} value={draft.details.planNumber ?? ''} maxLength={40} onChange={(event) => updateDetails('planNumber', event.target.value || null)} /></Field>
            <Field label="Kontrol aşaması"><select className={controlClass} value={draft.stage} onChange={(event) => update({ stage: event.target.value as PlanDraft['stage'] })}>{Object.entries(stages).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
            <Field label="Üretim safhası"><select className={controlClass} value={draft.details.productionPhase} onChange={(event) => updateDetails('productionPhase', event.target.value as PlanDetails['productionPhase'])}>{Object.entries(phases).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
            <Field label="Kontrol edilecek ürün"><select className={controlClass} value={draft.stockCardId} onChange={(event) => update({ stockCardId: event.target.value })}>
              {plan.stockCardId === null && <option value={allProducts}>Tüm ürünler (mevcut kapsam)</option>}
              {stockCards.map((card) => <option key={card.id} value={card.id}>{card.code} · {card.name}</option>)}
            </select></Field>
            <Field label="Firma / müşteri"><input className={controlClass} value={draft.details.companyName ?? ''} maxLength={160} onChange={(event) => updateDetails('companyName', event.target.value || null)} /></Field>
            <Field label="Parça revizyonu"><input className={controlClass} value={draft.details.partRevision ?? ''} maxLength={40} onChange={(event) => updateDetails('partRevision', event.target.value || null)} /></Field>
            <Field label="Plan revizyonu"><input className={controlClass} value={draft.revision} maxLength={20} required onChange={(event) => update({ revision: event.target.value })} /></Field>
            <Field label="Genel örneklem miktarı"><input className={controlClass} type="number" min={1} max={1_000_000} step={1} value={draft.sampleSize} required onChange={(event) => update({ sampleSize: event.target.value })} /></Field>
            <Field label="İlk yayın tarihi"><input className={controlClass} type="date" value={dateField(draft.details.originalDate)} onChange={(event) => updateDetails('originalDate', event.target.value || null)} /></Field>
            <Field label="Revizyon tarihi"><input className={controlClass} type="date" value={dateField(draft.details.revisionDate)} onChange={(event) => updateDetails('revisionDate', event.target.value || null)} /></Field>
            <Field label="Onay tarihi"><input className={controlClass} type="date" value={dateField(draft.details.approvalDate)} onChange={(event) => updateDetails('approvalDate', event.target.value || null)} /></Field>
            <Field label="Hazırlayan"><input className={controlClass} value={draft.details.responsibleName ?? ''} maxLength={160} onChange={(event) => updateDetails('responsibleName', event.target.value || null)} /></Field>
            <Field label="Hazırlayan iletişim"><input className={controlClass} value={draft.details.responsibleContact ?? ''} maxLength={240} onChange={(event) => updateDetails('responsibleContact', event.target.value || null)} /></Field>
            <Field label="Onaylayan"><input className={controlClass} value={draft.details.approvedBy ?? ''} maxLength={160} onChange={(event) => updateDetails('approvedBy', event.target.value || null)} /></Field>
            <Field label="Onaylayan iletişim"><input className={controlClass} value={draft.details.approvedByContact ?? ''} maxLength={240} onChange={(event) => updateDetails('approvedByContact', event.target.value || null)} /></Field>
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><h3 className="text-xs font-bold uppercase tracking-[.12em] text-primary">Proses ve kontrol karakteristikleri</h3><p className="mt-1 text-[11px] text-muted-foreground">Her satır bir ölçüm veya kontrol karakteristiğini tanımlar.</p></div>
            <button type="button" className="qc-button" onClick={() => update({ criteria: [...draft.criteria, emptyCriterion()] })}><Plus size={14} /> Satır ekle</button>
          </div>
          <div className="space-y-3">
            {draft.criteria.map((criterion, index) => <fieldset key={index} className="min-w-0 space-y-3 rounded-lg border border-border p-3 sm:p-4">
              <legend className="px-1 text-[11px] font-bold text-foreground">Kontrol satırı {index + 1}</legend>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Field label="Parça / proses no"><input className={controlClass} value={criterion.processNumber ?? ''} maxLength={40} onChange={(event) => updateCriterion(index, { processNumber: event.target.value || null })} /></Field>
                <Field label="Proses adı / tanımı"><input className={controlClass} value={criterion.processName ?? ''} maxLength={160} onChange={(event) => updateCriterion(index, { processName: event.target.value || null })} /></Field>
                <Field label="Makine / cihaz / mastar / kalıp"><input className={controlClass} value={criterion.machineEquipment ?? ''} maxLength={160} onChange={(event) => updateCriterion(index, { machineEquipment: event.target.value || null })} /></Field>
                <Field label="Karakteristik no"><input className={controlClass} value={criterion.characteristicNumber ?? ''} maxLength={40} onChange={(event) => updateCriterion(index, { characteristicNumber: event.target.value || null })} /></Field>
                <Field label="Karakteristik türü"><select className={controlClass} value={criterion.characteristicType ?? 'product'} onChange={(event) => updateCriterion(index, { characteristicType: event.target.value as NonNullable<QualityCriterionInput['characteristicType']> })}><option value="product">Ürün</option><option value="process">Proses</option></select></Field>
                <Field label="Özel karakteristik sınıfı"><input className={controlClass} value={criterion.specialCharacteristicClass ?? ''} maxLength={80} onChange={(event) => updateCriterion(index, { specialCharacteristicClass: event.target.value || null })} /></Field>
                <Field label="Kontrol edilecek özellik"><input className={controlClass} value={criterion.name} maxLength={120} required onChange={(event) => updateCriterion(index, { name: event.target.value })} /></Field>
                <Field label="Ürün / proses şartnamesi ve toleransı"><input className={controlClass} value={criterion.specificationTolerance ?? ''} maxLength={500} onChange={(event) => updateCriterion(index, { specificationTolerance: event.target.value || null })} /></Field>
                <Field label="Değerlendirme / ölçüm tekniği"><input className={controlClass} value={criterion.evaluationTechnique ?? ''} maxLength={240} onChange={(event) => updateCriterion(index, { evaluationTechnique: event.target.value || null })} /></Field>
                <Field label="Kayıt yöntemi"><select className={controlClass} value={criterion.method} onChange={(event) => updateCriterion(index, { method: event.target.value as QualityCriterionInput['method'] })}>{Object.entries(methods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
                <Field label="Birim"><input className={controlClass} value={criterion.unit ?? ''} maxLength={24} onChange={(event) => updateCriterion(index, { unit: event.target.value || null })} /></Field>
                <Field label="Hedef değer"><input className={controlClass} value={criterion.targetValue ?? ''} maxLength={80} onChange={(event) => updateCriterion(index, { targetValue: event.target.value || null })} /></Field>
                <Field label="Alt limit"><input className={controlClass} type="number" value={criterion.lowerLimit ?? ''} onChange={(event) => updateCriterion(index, { lowerLimit: event.target.value === '' ? null : Number(event.target.value) })} /></Field>
                <Field label="Üst limit"><input className={controlClass} type="number" value={criterion.upperLimit ?? ''} onChange={(event) => updateCriterion(index, { upperLimit: event.target.value === '' ? null : Number(event.target.value) })} /></Field>
                <Field label="Örnek büyüklüğü"><input className={controlClass} type="number" min={1} max={1_000_000} step={1} value={criterion.sampleQuantity ?? ''} placeholder={`Genel: ${draft.sampleSize}`} onChange={(event) => updateCriterion(index, { sampleQuantity: event.target.value === '' ? null : Number(event.target.value) })} /></Field>
                <Field label="Örnek sıklığı"><input className={controlClass} value={criterion.sampleFrequency ?? ''} maxLength={160} onChange={(event) => updateCriterion(index, { sampleFrequency: event.target.value || null })} /></Field>
                <Field label="Kontrol yöntemi"><input className={controlClass} value={criterion.controlMethod ?? ''} maxLength={240} onChange={(event) => updateCriterion(index, { controlMethod: event.target.value || null })} /></Field>
                <label className="flex items-center gap-2 self-end pb-2 text-[11px] font-semibold"><input type="checkbox" checked={criterion.required} onChange={(event) => updateCriterion(index, { required: event.target.checked })} /> Zorunlu kontrol</label>
                <Field label="Uygunsuzluk reaksiyon planı" className="sm:col-span-2 xl:col-span-3"><textarea className={areaClass} rows={2} maxLength={1000} value={criterion.reactionPlan ?? ''} onChange={(event) => updateCriterion(index, { reactionPlan: event.target.value || null })} /></Field>
              </div>
              <div className="flex justify-end">
                <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-destructive/30 px-2.5 text-[11px] font-semibold text-destructive hover:bg-destructive/5 disabled:cursor-not-allowed disabled:opacity-40" disabled={draft.criteria.length === 1 || pending} onClick={() => update({ criteria: draft.criteria.filter((_, position) => position !== index) })}><Trash2 size={13} /> Satırı kaldır</button>
              </div>
            </fieldset>)}
          </div>
        </section>

        {(validationError || serverError) && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{validationError || serverError}</p>}
        <DialogFooter className="gap-2 border-t border-border pt-3">
          <button type="button" className="qc-button border-border bg-background text-foreground hover:bg-muted" disabled={pending} onClick={() => onOpenChange(false)}>Vazgeç</button>
          <button type="submit" className="qc-button" disabled={pending}>{pending ? 'Kaydediliyor…' : <><Save size={14} /> Değişiklikleri kaydet</>}</button>
        </DialogFooter>
      </form>}
    </DialogContent>
  </Dialog>;
}

function detailDate(value: string | null | undefined) {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(parsed);
}

export function PrintableControlPlan({ plan, stockName }: { plan: QualityControlPlan; stockName: string }) {
  const details = plan.details;
  return <div className="qc-print-sheet">
    <header className="qc-print-header">
      <div><p className="qc-print-kicker">KALİTE GÜVENCE DOKÜMANI</p><h1>Kontrol Planı</h1><p>{plan.name}</p></div>
      <div className="qc-print-code"><strong>{details?.planNumber || 'PLAN NO —'}</strong><span>Revizyon {plan.revision}</span><span>{stages[plan.stage]} kontrolü</span></div>
    </header>
    <div className="qc-print-meta">
      {[
        ['Firma', details?.companyName || '—'],
        ['Parça / ürün', stockName],
        ['Parça revizyonu', details?.partRevision || '—'],
        ['Üretim safhası', phases[details?.productionPhase ?? 'serial']],
        ['Hazırlayan', details?.responsibleName || '—'],
        ['İletişim', details?.responsibleContact || '—'],
        ['Onaylayan', details?.approvedBy || '—'],
        ['Onaylayan iletişim', details?.approvedByContact || '—'],
        ['İlk yayın tarihi', detailDate(details?.originalDate)],
        ['Revizyon tarihi', detailDate(details?.revisionDate)],
        ['Onay tarihi', detailDate(details?.approvalDate)],
        ['Genel örneklem', String(plan.sampleSize)],
      ].map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
    </div>
    <table className="qc-print-table">
      <thead><tr>
        <th>No</th><th>Parça / proses no</th><th>Proses adı / tanımı</th><th>Makine / cihaz / mastar / kalıp</th>
        <th>Karakteristik no / tür / özellik</th><th>Şartname / tolerans</th><th>Değerlendirme / ölçüm tekniği</th>
        <th>Örnek büyüklüğü / sıklığı</th><th>Kontrol yöntemi</th><th>Uygunsuzluk reaksiyon planı</th>
      </tr></thead>
      <tbody>{plan.criteria.map((criterion, index) => <tr key={criterion.id}>
        <td>{index + 1}</td>
        <td>{criterion.processNumber || '—'}</td>
        <td>{criterion.processName || '—'}</td>
        <td>{criterion.machineEquipment || '—'}</td>
        <td>{[criterion.characteristicNumber, criterion.characteristicType === 'product' ? 'Ürün' : criterion.characteristicType === 'process' ? 'Proses' : '', criterion.name, criterion.specialCharacteristicClass].filter(Boolean).join(' · ')}</td>
        <td>{criterion.specificationTolerance || [criterion.targetValue, criterion.lowerLimit ?? '', criterion.upperLimit ?? '', criterion.unit ?? ''].filter(Boolean).join(' · ') || '—'}</td>
        <td>{criterion.evaluationTechnique || methods[criterion.method]}{criterion.unit ? ` (${criterion.unit})` : ''}</td>
        <td>{criterion.sampleQuantity ?? plan.sampleSize}{criterion.sampleFrequency ? ` / ${criterion.sampleFrequency}` : ''}</td>
        <td>{criterion.controlMethod || '—'}{criterion.required ? ' · Zorunlu' : ''}</td>
        <td>{criterion.reactionPlan || '—'}</td>
      </tr>)}</tbody>
    </table>
    <footer className="qc-print-footer"><span>Kontrol planı · {plan.name}</span><span>Plan kimliği: {plan.id}</span></footer>
  </div>;
}
