import type { Shipment } from '@workspace/api-client-react';
import { cn } from '@/lib/utils';

export type ShipmentBillingStatus = NonNullable<Shipment['billingStatus']>;

export const shipmentBillingLabels: Record<ShipmentBillingStatus, string> = {
  unbilled: 'Faturalanmadı',
  draft: 'Taslak faturada',
  partially_invoiced: 'Kısmen faturalandı',
  invoiced: 'Faturalandı',
};

const styles: Record<ShipmentBillingStatus, string> = {
  unbilled: 'border-amber-200 bg-amber-50 text-amber-800',
  draft: 'border-slate-300 bg-slate-50 text-slate-700',
  partially_invoiced: 'border-sky-200 bg-sky-50 text-sky-800',
  invoiced: 'border-emerald-200 bg-emerald-50 text-emerald-700',
};

/** A dispatch can be invoiced while the server still reports remaining (non-reserved) quantity. */
export function shipmentHasBillableQuantity(shipment: Shipment) {
  return (shipment.billableItems ?? []).some((item) => item.remainingQuantity > 0);
}

export function ShipmentBillingBadge({ shipment, className }: { shipment: Shipment; className?: string }) {
  const status = shipment.billingStatus ?? 'unbilled';
  return <span
    className={cn('inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold', styles[status] ?? styles.unbilled, className)}
    data-testid={`status-shipment-billing-${shipment.id}`}
  >{shipmentBillingLabels[status] ?? status}</span>;
}
