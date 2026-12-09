import { useMemo } from 'react';
import {
  getGetInvoicesQueryKey,
  getGetShipmentsQueryKey,
  getGetWorkOrdersQueryKey,
  useGetInvoices,
  useGetShipments,
  useGetWorkOrders,
} from '@workspace/api-client-react';
import type { AccountingWorkspace } from '@workspace/api-client-react';

export type AccountingSourceReference = {
  sourceType: string;
  sourceId: string;
  displayType: string;
  displayNumber: string;
  numberKind: 'document' | 'record';
  href: string | null;
  linkLabel: string;
  orderNumber: string | null;
  ettn: string | null;
  electronicDocumentType: string | null;
};

function normalize(value: string | null | undefined) {
  return (value ?? '').toLocaleLowerCase('tr-TR').replace(/[_-]+/g, ' ').trim();
}

export function sourceTypeLabel(sourceType: string | null | undefined) {
  const type = normalize(sourceType);
  if (type.includes('invoice') || type.includes('fatura')) return 'Fatura';
  if (type.includes('purchase') || type.includes('satın alma')) return 'Satın alma';
  if (type.includes('receipt') || type.includes('mal kabul') || type.includes('goods')) return 'Mal kabul';
  if (type.includes('work order') || type.includes('production order') || type.includes('iş emri') || type.includes('üretim emri')) return 'Üretim iş emri';
  if (type.includes('shipment') || type.includes('sevkiyat') || type.includes('dispatch')) return 'Sevkiyat';
  if (type.includes('stock') || type.includes('stok') || type.includes('sayım') || type.includes('inventory')) return 'Stok';
  if (type.includes('account') || type.includes('cari') || type.includes('customer') || type.includes('supplier')) return 'Cari hesap';
  if (!sourceType) return 'Manuel kayıt';
  return sourceType;
}

export function useAccountingSourceReferences(workspace: AccountingWorkspace) {
  const sourceRows = useMemo(
    () => [
      ...workspace.vouchers.map((item) => ({ sourceType: item.sourceType, sourceId: item.sourceId })),
      ...workspace.postingEvents.map((item) => ({ sourceType: item.sourceType, sourceId: item.sourceId })),
      ...workspace.electronicDocuments.map((item) => ({ sourceType: item.sourceType, sourceId: item.sourceId })),
    ],
    [workspace.electronicDocuments, workspace.postingEvents, workspace.vouchers],
  );
  const sourceTypes = useMemo(() => sourceRows.map((item) => normalize(item.sourceType)), [sourceRows]);
  const needsInvoices = sourceTypes.some((type) => type.includes('invoice') || type.includes('fatura'));
  const needsShipments = sourceTypes.some((type) => type.includes('shipment') || type.includes('sevkiyat') || type.includes('dispatch'));
  const needsWorkOrders = sourceTypes.some((type) =>
    type.includes('work order') || type.includes('production order') || type.includes('iş emri') || type.includes('üretim emri'),
  );
  const environmentKey = workspace.activeEnvironment;

  const invoicesQuery = useGetInvoices(undefined, {
    query: {
      queryKey: [...getGetInvoicesQueryKey(), environmentKey],
      enabled: needsInvoices,
      staleTime: 30_000,
      refetchOnWindowFocus: true,
    },
  });
  const shipmentsQuery = useGetShipments({
    query: {
      queryKey: [...getGetShipmentsQueryKey(), environmentKey],
      enabled: needsShipments,
      staleTime: 30_000,
      refetchOnWindowFocus: true,
    },
  });
  const workOrdersQuery = useGetWorkOrders(undefined, {
    query: {
      queryKey: [...getGetWorkOrdersQueryKey(), environmentKey],
      enabled: needsWorkOrders,
      staleTime: 30_000,
      refetchOnWindowFocus: true,
    },
  });

  const invoicesById = useMemo(
    () => new Map((invoicesQuery.data ?? []).flatMap((item) => [[item.id, item] as const, [item.invoiceNumber, item] as const])),
    [invoicesQuery.data],
  );
  const shipmentsById = useMemo(
    () => new Map((shipmentsQuery.data ?? []).map((item) => [item.id, item] as const)),
    [shipmentsQuery.data],
  );
  const workOrdersById = useMemo(
    () => new Map((workOrdersQuery.data ?? []).map((item) => [item.id, item] as const)),
    [workOrdersQuery.data],
  );
  const electronicDocumentsBySource = useMemo(() => {
    const index = new Map<string, (typeof workspace.electronicDocuments)[number]>();
    for (const document of workspace.electronicDocuments) {
      const key = `${normalize(document.sourceType)}:${document.sourceId}`;
      const current = index.get(key);
      if (!current || (!current.gibUuid && document.gibUuid)) index.set(key, document);
    }
    return index;
  }, [workspace.electronicDocuments]);

  const resolve = useMemo(
    () => (sourceType: string | null | undefined, sourceId: string | null | undefined): AccountingSourceReference | null => {
      if (!sourceType || !sourceId) return null;
      const type = normalize(sourceType);
      const document = electronicDocumentsBySource.get(`${type}:${sourceId}`);
      let displayType = sourceTypeLabel(sourceType);
      let displayNumber = sourceId;
      let numberKind: AccountingSourceReference['numberKind'] = 'record';
      let href: string | null = null;
      let linkLabel = 'Kaynak kaydı';
      let orderNumber: string | null = null;

      if (type.includes('invoice') || type.includes('fatura')) {
        const invoice = invoicesById.get(sourceId);
        if (invoice) {
          displayNumber = invoice.invoiceNumber;
          numberKind = 'document';
          orderNumber = invoice.orderNumber;
          href = invoice.orderId ? `/orders/${encodeURIComponent(invoice.orderId)}` : '/invoices';
          linkLabel = invoice.orderNumber ? `Sipariş ${invoice.orderNumber}` : 'Fatura kaydı';
        } else {
          href = '/invoices';
          linkLabel = 'Faturalar';
        }
        displayType = 'Fatura';
      } else if (type.includes('shipment') || type.includes('sevkiyat') || type.includes('dispatch')) {
        const shipment = shipmentsById.get(sourceId);
        if (shipment) {
          displayNumber = shipment.shipmentNumber;
          numberKind = 'document';
        }
        href = '/shipments';
        linkLabel = 'Sevkiyat kaydı';
        displayType = 'Sevkiyat';
      } else if (
        type.includes('work order') || type.includes('production order') || type.includes('iş emri') || type.includes('üretim emri')
      ) {
        const workOrder = workOrdersById.get(sourceId);
        if (workOrder) {
          displayNumber = workOrder.workOrderNumber;
          numberKind = 'document';
        }
        href = `/work-orders/${encodeURIComponent(sourceId)}`;
        linkLabel = 'Üretim iş emri';
        displayType = 'Üretim iş emri';
      } else if (type.includes('purchase') || type.includes('satın alma')) {
        href = `/receiving?purchaseOrderId=${encodeURIComponent(sourceId)}`;
        linkLabel = 'Satın alma siparişini aç';
        displayType = 'Satın alma';
      } else if (type.includes('receipt') || type.includes('mal kabul') || type.includes('goods')) {
        href = '/receiving';
        linkLabel = 'Mal kabul kaydı';
        displayType = 'Mal kabul';
      } else if (type.includes('stock') || type.includes('stok') || type.includes('sayım') || type.includes('inventory')) {
        href = '/stock';
        linkLabel = 'Stok / Depo kaydı';
        displayType = 'Stok';
      } else if (type.includes('order') || type.includes('sipariş')) {
        href = `/orders/${encodeURIComponent(sourceId)}`;
        linkLabel = 'Sipariş kaydı';
        displayType = 'Sipariş';
      } else if (type.includes('account') || type.includes('cari') || type.includes('customer') || type.includes('supplier')) {
        href = '/accounts';
        linkLabel = 'Cari hesap kaydı';
        displayType = 'Cari hesap';
      }

      return {
        sourceType,
        sourceId,
        displayType,
        displayNumber,
        numberKind,
        href,
        linkLabel,
        orderNumber,
        ettn: document?.gibUuid ?? null,
        electronicDocumentType: document?.documentType ?? null,
      };
    },
    [electronicDocumentsBySource, invoicesById, shipmentsById, workOrdersById],
  );

  const queryErrors = [
    needsInvoices && invoicesQuery.isError ? 'Fatura kaynak kayıtları yüklenemedi.' : null,
    needsShipments && shipmentsQuery.isError ? 'Sevkiyat kaynak kayıtları yüklenemedi.' : null,
    needsWorkOrders && workOrdersQuery.isError ? 'Üretim iş emri kaynak kayıtları yüklenemedi.' : null,
  ].filter((message): message is string => Boolean(message));

  return { resolve, queryErrors };
}
