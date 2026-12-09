import { z } from 'zod';
import { displayedDatabaseEnvironment } from '@/lib/database-environment';

const shipmentDraftLineSchema = z.object({
  key: z.string().min(1),
  stockCardId: z.string().min(1),
  stockCode: z.string(),
  stockName: z.string(),
  unit: z.string(),
  quantity: z.number().positive(),
  locationId: z.string().nullable().optional(),
  cartonId: z.string().nullable(),
  packageBarcode: z.string().nullable(),
  packageLabel: z.string().nullable(),
  source: z.enum(['package', 'product']),
});

export const shipmentDraftSnapshotSchema = z.object({
  version: z.literal(1),
  mode: z.enum(['order', 'dispatch']),
  orderId: z.string(),
  stockCardId: z.string(),
  accountId: z.string(),
  recipient: z.string(),
  recipientMode: z.enum(['account', 'manual']),
  warehouseId: z.string(),
  shipmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string(),
  requestKey: z.string(),
  draft: z.array(shipmentDraftLineSchema),
});

export type ShipmentDraftLine = z.infer<typeof shipmentDraftLineSchema>;
export type ShipmentDraftSnapshot = z.infer<typeof shipmentDraftSnapshotSchema>;

export function shipmentDraftStorageKey(userId: string) {
  const key = `production:${displayedDatabaseEnvironment()}:shipment-draft:v1:${userId}`;
  const defaultEnvironment = import.meta.env?.DEV === false ? 'live' : 'test';
  if (displayedDatabaseEnvironment() === defaultEnvironment && typeof localStorage !== 'undefined' && localStorage.getItem(key) === null) {
    const previousSuffix = `:shipment-draft:v1:${userId}`;
    const previousKey = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
      .find((storageKey) => storageKey?.endsWith(previousSuffix) && !/^production:(test|live):/.test(storageKey));
    if (previousKey) {
      const previousDraft = localStorage.getItem(previousKey);
      if (previousDraft !== null) localStorage.setItem(key, previousDraft);
      localStorage.removeItem(previousKey);
    }
  }
  return key;
}