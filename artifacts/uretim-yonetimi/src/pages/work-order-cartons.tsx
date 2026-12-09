import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Ban, Box, History, Pencil, Printer } from 'lucide-react';
import QRCode from 'qrcode';
import {
  getGetWorkOrderExecutionQueryKey,
  useCreateWorkOrderCartonBatch,
  useGetCartonLabelSettings,
  useGetStockCards,
  useGetWorkOrderExecution,
  useReplaceWorkOrderCarton,
  useVoidWorkOrderCarton,
  type WorkOrder,
  type WorkOrderExecution,
  type CartonLabelSettings,
} from '@workspace/api-client-react';
import { useSignedInOrganizationContext } from '@/lib/use-signed-in-organization-context';
import { Button } from '@/components/ui/button';
import { canEmployeeAccessMenu } from '@/lib/employee-menu-permissions';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { code128Svg } from '@/lib/barcode';
import { ean13Svg } from '@/lib/ean13';
import { cartonFillInputError, cartonPlanCount, cartonPlanInputError } from './work-order-carton-planning';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'İşlem tamamlanamadı.';
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character);
}

function formatTimestamp(value: string | null) {
  return value
    ? new Date(value).toLocaleString('tr-TR')
    : 'Eski iptal kaydı';
}

const DEFAULT_PRODUCT_UNITS_PER_PACKAGE = 100;

type ProductLabelInfo = {
  code: string;
  name: string;
  barcode: string | null;
  mainUnit: string;
  oemReference: string | null;
  compatibleBrandModel: string | null;
};

function countProductPackageLabels(cartons: WorkOrderExecution['cartons'], unitsPerPackage: number) {
  return cartons.reduce(
    (total, carton) => total + Math.ceil(carton.quantity / unitsPerPackage),
    0,
  );
}

function countAdditionalProductPackageLabels(quantity: number, cartonCapacity: number, unitsPerPackage: number) {
  if (
    !Number.isInteger(quantity) || quantity <= 0 ||
    !Number.isInteger(cartonCapacity) || cartonCapacity <= 0 ||
    !Number.isInteger(unitsPerPackage) || unitsPerPackage <= 0
  ) return 0;
  const fullCartons = Math.floor(quantity / cartonCapacity);
  const lastCartonQuantity = quantity % cartonCapacity;
  return fullCartons * Math.ceil(cartonCapacity / unitsPerPackage) +
    (lastCartonQuantity > 0 ? Math.ceil(lastCartonQuantity / unitsPerPackage) : 0);
}

function buildProductPackageLabels(cartons: WorkOrderExecution['cartons'], unitsPerPackage: number) {
  return cartons.flatMap((carton) => {
    const packageCount = Math.ceil(carton.quantity / unitsPerPackage);
    return Array.from({ length: packageCount }, (_, index) => ({
      cartonNumber: carton.cartonNumber,
      packageNumber: index + 1,
      packageCount,
      quantity: Math.min(unitsPerPackage, carton.quantity - index * unitsPerPackage),
    }));
  });
}

async function printLabels(
  work: WorkOrder,
  cartons: WorkOrderExecution['cartons'],
  settings: CartonLabelSettings,
  unit: string,
  targetWindow?: Window | null,
) {
  if (settings.template === 'formplast' && cartons.some((carton) => !carton.ean13)) {
    return false;
  }
  const printWindow = targetWindow ?? window.open('', '_blank', 'width=900,height=700');
  if (!printWindow) return false;
  printWindow.document.open();
  printWindow.document.write('<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Etiket hazırlanıyor</title></head><body>Etiket hazırlanıyor…</body></html>');
  printWindow.document.close();
  try {
    const formplast = settings.template === 'formplast';
    const qrCodes = formplast
      ? []
      : await Promise.all(cartons.map((carton) => QRCode.toDataURL(carton.id, {
          errorCorrectionLevel: 'M',
          margin: 1,
          width: 180,
          color: { dark: '#10243b', light: '#ffffff' },
        })));
    const orderReference = work.orderNumber || work.workOrderNumber;
    const labelCount = cartons.length;
    const labelWidth = formplast && settings.customerSetting ? 80 : 100;
    const labelHeight = formplast && settings.customerSetting ? 100 : 126;
    const labels = cartons.map((carton, index) => formplast ? `
      <section class="label formplast">
        <header><strong class="brand">ÜRETİM</strong><span>SEVKİYAT KOLİSİ</span></header>
        <h1>${escapeHtml(work.productName)}</h1>
        <div class="ean13">${ean13Svg(carton.ean13!)}</div>
        <div class="form-grid">
          <div><span>İş Emri No</span><strong>${escapeHtml(work.workOrderNumber)}</strong></div>
          <div><span>Ürün Kodu</span><strong>${escapeHtml(work.stockCode || '—')}</strong></div>
          <div class="product"><span>Ürün Adı</span><strong>${escapeHtml(work.productName)}</strong></div>
          <div><span>Miktar</span><strong>${carton.quantity.toLocaleString('tr-TR')} ${escapeHtml(unit || 'ADET')}</strong></div>
          <div><span>Sipariş No</span><strong>${escapeHtml(orderReference)}</strong></div>
          <div><span>Koli</span><strong>${String(carton.cartonNumber).padStart(3, '0')} / ${labelCount}</strong></div>
        </div>
        ${work.lotNumber ? `<div class="lot"><span>Parti / Lot</span><strong>${escapeHtml(work.lotNumber)}</strong></div>` : ''}
      </section>
    ` : `
      <section class="label">
        <header class="brand"><div class="mark">Ü</div><div class="brand-copy"><strong>ÜRETİM</strong><span>SEVKİYAT KOLİSİ</span></div></header>
        <div class="rule"></div>
        <div class="order-block">
          <div class="field-label">SİPARİŞ / İŞ EMRİ</div>
          <div class="order-value">${escapeHtml(orderReference)}</div>
          <div class="barcode-caption">${escapeHtml(orderReference)}</div>
        </div>
        <div class="rule"></div>
        <h1>${escapeHtml(work.productName)}</h1>
        <div class="details">
          <div class="detail"><span>İş emri</span><strong>${escapeHtml(work.workOrderNumber)}</strong></div>
          ${work.lotNumber ? `<div class="detail"><span>Parti / Lot</span><strong>${escapeHtml(work.lotNumber)}</strong></div>` : ''}
          ${work.stockCode ? `<div class="detail"><span>Stok kodu</span><strong>${escapeHtml(work.stockCode)}</strong></div>` : ''}
        </div>
        <div class="rule"></div>
        <div class="tracking">
          <div class="carton-code">
            <div class="field-label">KOLİ KİMLİĞİ · SEVKİYATTA OKUTUN</div>
            <div class="barcode carton-barcode">${code128Svg(carton.id)}</div>
            <div class="barcode-caption id-caption">${escapeHtml(carton.id)}</div>
            <div class="carton-number">KOLİ NO ${carton.cartonNumber}</div>
            <div class="label-sequence">ETİKET ${index + 1} / ${labelCount}</div>
          </div>
          <img class="qr" src="${qrCodes[index]}" alt="Koli kimliği QR kodu" />
        </div>
        <footer class="quantity"><span>MİKTAR</span><strong>${carton.quantity.toLocaleString('tr-TR')} <small>adet</small></strong></footer>
      </section>
    `).join('');
    printWindow.document.open();
    printWindow.document.write(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Koli etiketleri · ${escapeHtml(work.workOrderNumber)}</title><style>
      @page{size:${labelWidth}mm ${labelHeight}mm;margin:0}
      *{box-sizing:border-box}
      html,body{margin:0;padding:0;font-family:Arial,sans-serif;color:#10243b}
      .label{width:${labelWidth}mm;height:${labelHeight}mm;padding:5mm 5.5mm;display:flex;flex-direction:column;overflow:hidden;background:#fff;break-after:page;page-break-after:always;break-inside:avoid;page-break-inside:avoid}
      .label:last-child{break-after:auto;page-break-after:auto}
      .formplast{padding:4mm;color:#1d252c}
      .formplast header{height:7mm;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #333;padding-bottom:1.5mm}
      .formplast .brand{font-size:12pt;font-weight:900;letter-spacing:.04em}
      .formplast header span{font-size:6.5pt;font-weight:800;letter-spacing:.1em}
      .formplast h1{font-size:10pt;line-height:1.12;margin:2.5mm 0;max-height:12mm;overflow:hidden}
      .ean13{height:27mm;display:flex;align-items:center;justify-content:center;overflow:hidden;border-bottom:1px solid #333;padding:0 4mm 2mm}
      .ean13 svg{display:block;width:100%;height:100%}
      .form-grid{display:grid;grid-template-columns:1fr 1.2fr 1fr;margin-top:2mm;border-left:1px solid #545b60;border-top:1px solid #545b60}
      .form-grid>div{min-height:13mm;padding:2mm;border-right:1px solid #545b60;border-bottom:1px solid #545b60;overflow:hidden}
      .form-grid .product{grid-column:span 2}
      .form-grid span,.lot span{display:block;margin-bottom:1mm;font-size:5.5pt;color:#39434b}
      .form-grid strong,.lot strong{display:block;font-size:7pt;overflow-wrap:anywhere}
      .lot{display:flex;justify-content:space-between;gap:2mm;margin-top:auto;padding-top:2mm;font-size:7pt}
      .brand{display:flex;align-items:center;gap:3mm;height:13mm}
      .mark{font-size:19pt;font-weight:900;letter-spacing:.04em;line-height:1}
      .brand-copy{height:10mm;border-left:1px solid #10243b;padding-left:3mm;display:flex;flex-direction:column;justify-content:center;gap:1mm}
      .brand-copy strong{font-size:10pt;letter-spacing:.12em}.brand-copy span,.field-label{font-size:6.5pt;font-weight:700;letter-spacing:.09em;color:#52677b}
      .rule{height:0;border-top:1.2px solid #10243b;flex:none}
      .order-block{padding:2.5mm 0 2mm}
      .order-value{font-size:11pt;font-weight:800;letter-spacing:.03em;margin-top:1mm;overflow-wrap:anywhere}
      .barcode svg{display:block;width:100%;height:13mm}
      .barcode-caption{font-family:monospace;font-size:6.5pt;letter-spacing:.1em;text-align:center;overflow-wrap:anywhere}
      h1{font-size:13pt;line-height:1.12;margin:3mm 0 2.5mm;max-height:15mm;overflow:hidden}
      .details{display:flex;flex-direction:column;gap:1.5mm;padding-bottom:2.5mm}
      .detail{display:flex;justify-content:space-between;align-items:baseline;gap:3mm;font-size:8pt}
      .detail span{color:#52677b;white-space:nowrap}.detail strong{text-align:right;overflow-wrap:anywhere}
      .tracking{display:flex;align-items:center;gap:3mm;padding:3mm 0 2.5mm;min-height:35mm}
      .carton-code{min-width:0;flex:1}
      .carton-barcode{margin-top:1.5mm}.carton-barcode svg{height:12mm}
      .id-caption{text-align:left;font-size:6pt;letter-spacing:.025em}
      .carton-number{font-size:10pt;font-weight:800;margin-top:2.5mm}
      .label-sequence{font-size:7pt;font-weight:700;color:#52677b;margin-top:1mm}
      .qr{width:26mm;height:26mm;object-fit:contain;flex:none}
      .quantity{margin-top:auto;border-top:2px solid #10243b;padding-top:3mm;display:flex;align-items:baseline;justify-content:space-between}
      .quantity span{font-size:8pt;font-weight:800;letter-spacing:.12em}
      .quantity strong{font-size:17pt;white-space:nowrap}.quantity small{font-size:8pt}
      @media screen{body{background:#e6ebef;padding:18px}.label{margin:0 auto 18px;box-shadow:0 5px 18px #10243b24;border:1px solid #c8d1d9}}
      @media print{.label{margin:0}}
    </style></head><body>${labels}</body></html>`);
    printWindow.document.close();
    await Promise.all(Array.from(printWindow.document.images, (image) => image.decode().catch(() => undefined)));
    await new Promise<void>((resolve) => {
      printWindow.requestAnimationFrame(() => printWindow.requestAnimationFrame(() => resolve()));
    });
    printWindow.focus();
    printWindow.print();
    return true;
  } catch {
    printWindow.close();
    return false;
  }
}

async function printProductPackageLabels(
  work: WorkOrder,
  cartons: WorkOrderExecution['cartons'],
  product: ProductLabelInfo,
  unitsPerPackage: number,
  targetWindow?: Window | null,
) {
  const printWindow = targetWindow ?? window.open('', '_blank', 'width=900,height=700');
  if (!printWindow) return false;
  printWindow.document.open();
  printWindow.document.write('<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Ürün paket etiketleri hazırlanıyor</title></head><body>Ürün paket etiketleri hazırlanıyor…</body></html>');
  printWindow.document.close();
  try {
    const packages = buildProductPackageLabels(cartons, unitsPerPackage);
    const barcodeValue = product.barcode?.trim() || product.code;
    const productBarcode = barcodeValue && /^[\x20-\x7e]+$/.test(barcodeValue)
      ? code128Svg(barcodeValue)
      : '';
    const labels = packages.map((pack) => `
      <section class="label">
        <header><strong class="brand">ÜRETİM</strong><span>ÜRÜN PAKETİ</span></header>
        <h1>${escapeHtml(product.name || work.productName)}</h1>
        <div class="product-code"><span>STOK KODU</span><strong>${escapeHtml(product.code || work.stockCode || '—')}</strong></div>
        ${productBarcode ? `<div class="barcode">${productBarcode}</div>` : ''}
        ${barcodeValue ? `<div class="barcode-value">${escapeHtml(barcodeValue)}</div>` : ''}
        ${product.oemReference || product.compatibleBrandModel ? `<div class="references">${product.oemReference ? `OEM ${escapeHtml(product.oemReference)}` : ''}${product.oemReference && product.compatibleBrandModel ? ' · ' : ''}${product.compatibleBrandModel ? escapeHtml(product.compatibleBrandModel) : ''}</div>` : ''}
        <div class="trace"><span>İŞ EMRİ ${escapeHtml(work.workOrderNumber)}</span><span>LOT ${escapeHtml(work.lotNumber || '—')}</span></div>
        <footer><strong>${pack.quantity.toLocaleString('tr-TR')} ${escapeHtml(product.mainUnit || 'ADET')}</strong><span>KOLİ ${pack.cartonNumber} · PAKET ${pack.packageNumber}/${pack.packageCount}</span></footer>
      </section>
    `).join('');
    printWindow.document.open();
    printWindow.document.write(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Ürün paket etiketleri · ${escapeHtml(work.workOrderNumber)}</title><style>
      @page{size:70mm 50mm;margin:0}
      *{box-sizing:border-box}
      html,body{margin:0;padding:0;font-family:Arial,sans-serif;color:#10243b}
      .label{width:70mm;height:50mm;padding:2.3mm 2.8mm;display:flex;flex-direction:column;overflow:hidden;background:#fff;break-after:page;page-break-after:always;break-inside:avoid;page-break-inside:avoid}
      .label:last-child{break-after:auto;page-break-after:auto}
      header{height:4mm;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #10243b;padding-bottom:1mm}
      .brand{font-size:10pt;font-weight:900;letter-spacing:.04em}.brand+span{font-size:6pt;font-weight:800;letter-spacing:.1em}
      h1{font-size:9pt;line-height:1.05;margin:1.3mm 0 .8mm;max-height:6.5mm;overflow:hidden}
      .product-code{display:flex;justify-content:space-between;gap:2mm;font-size:6pt}
      .product-code span{font-weight:700;color:#52677b;letter-spacing:.06em}.product-code strong{text-align:right;overflow-wrap:anywhere}
      .barcode{height:8mm;margin-top:.6mm}.barcode svg{display:block;width:100%;height:8mm}
      .barcode-value{font:5.5pt monospace;text-align:center;line-height:1.1}
      .references{font-size:5.3pt;line-height:1.1;max-height:3mm;overflow:hidden}
      .trace{display:flex;justify-content:space-between;gap:1.5mm;margin-top:auto;font-size:5.2pt;line-height:1.1}
      .trace span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      footer{display:flex;justify-content:space-between;align-items:baseline;gap:1mm;border-top:1.2px solid #10243b;margin-top:1mm;padding-top:1mm}
      footer strong{font-size:12pt;white-space:nowrap}footer span{font-size:5.8pt;font-weight:800;text-align:right}
      @media screen{body{background:#e6ebef;padding:18px}.label{margin:0 auto 18px;box-shadow:0 5px 18px #10243b24;border:1px solid #c8d1d9}}
      @media print{.label{margin:0}}
    </style></head><body>${labels}</body></html>`);
    printWindow.document.close();
    await new Promise<void>((resolve) => {
      printWindow.requestAnimationFrame(() => printWindow.requestAnimationFrame(() => resolve()));
    });
    printWindow.focus();
    printWindow.print();
    return true;
  } catch {
    printWindow.close();
    return false;
  }
}

export function WorkOrderCartons({ work }: { work: WorkOrder }) {
  const client = useQueryClient();
  const context = useSignedInOrganizationContext();
  const labelSettings = useGetCartonLabelSettings();
  const canExecute = Boolean(context.data && (context.data.isOwner || canEmployeeAccessMenu(context.data.role, context.data.employee?.menuPermissions, 'operations', 'edit')));
  const stockCards = useGetStockCards();
  const execution = useGetWorkOrderExecution(work.id, {
    query: { queryKey: getGetWorkOrderExecutionQueryKey(work.id) },
  });
  const create = useCreateWorkOrderCartonBatch();
  const replaceCarton = useReplaceWorkOrderCarton();
  const voidCarton = useVoidWorkOrderCarton();
  const [quantityToPack, setQuantityToPack] = useState('');
  const [partialBatchEnabled, setPartialBatchEnabled] = useState(false);
  const [legacyCapacity, setLegacyCapacity] = useState('');
  const [cartonFillQuantity, setCartonFillQuantity] = useState('');
  const [batchConfirmationOpen, setBatchConfirmationOpen] = useState(false);
  const [error, setError] = useState('');
  const [editingCarton, setEditingCarton] = useState<WorkOrderExecution['cartons'][number] | null>(null);
  const [editQuantity, setEditQuantity] = useState('');
  const [editReason, setEditReason] = useState('');
  const [voidingCarton, setVoidingCarton] = useState<WorkOrderExecution['cartons'][number] | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [dialogError, setDialogError] = useState('');
  const [printAfterCompletion, setPrintAfterCompletion] = useState<'carton' | 'product' | null>(null);
  const [productUnitsPerPackage, setProductUnitsPerPackage] = useState(String(DEFAULT_PRODUCT_UNITS_PER_PACKAGE));
  const cartonCapacity = work.cartonQuantity;
  const remaining = execution.data?.remainingQuantity ?? 0;
  const activeCartons = execution.data?.cartons ?? [];
  const hasQuantityToPack = Boolean(quantityToPack.trim());
  const hasRequestedQuantity = !partialBatchEnabled || hasQuantityToPack;
  const requested = partialBatchEnabled
    ? hasQuantityToPack ? Number(quantityToPack) : 0
    : remaining;
  const capacity = cartonCapacity ?? Number(legacyCapacity);
  const unitsPerCarton = work.stockCardId
    ? cartonFillQuantity.trim() ? Number(cartonFillQuantity) : cartonCapacity ?? 0
    : capacity;
  const maximumUnitsPerCarton = work.stockCardId ? cartonCapacity : null;
  const planValidation = hasRequestedQuantity
    ? cartonPlanInputError(requested, remaining, unitsPerCarton, maximumUnitsPerCarton)
    : null;
  const cartonFillValidation = cartonFillInputError(unitsPerCarton, maximumUnitsPerCarton);
  const productCard = stockCards.data?.find((card) => card.id === work.stockCardId);
  const productCardMissing = Boolean(work.stockCardId && !productCard && !stockCards.isLoading);
  const productLabelInfo: ProductLabelInfo = {
    code: productCard?.code ?? work.stockCode ?? '',
    name: productCard?.name ?? work.productName,
    barcode: productCard?.barcode ?? null,
    mainUnit: productCard?.mainUnit ?? 'ADET',
    oemReference: productCard?.oemReference ?? null,
    compatibleBrandModel: productCard?.compatibleBrandModel ?? null,
  };
  const productPackageSize = Number(productUnitsPerPackage);
  const validProductPackageSize = Number.isInteger(productPackageSize) && productPackageSize > 0;
  const productPackageLabelCount = validProductPackageSize
    ? countProductPackageLabels(activeCartons, productPackageSize)
    : 0;
  const additionalProductPackageLabelCount = validProductPackageSize
    ? cartonFillValidation
      ? 0
      : countAdditionalProductPackageLabels(remaining, unitsPerCarton, productPackageSize)
    : 0;
  const missingCartonCount = remaining > 0 && !cartonFillValidation
    ? cartonPlanCount(remaining, unitsPerCarton) ?? 0
    : 0;
  const plannedCount = cartonPlanCount(requested, unitsPerCarton);
  const fullCartonCount = requested > 0 && unitsPerCarton > 0
    ? Math.floor(requested / unitsPerCarton)
    : 0;
  const finalCartonQuantity = requested > 0 && unitsPerCarton > 0
    ? requested % unitsPerCarton || unitsPerCarton
    : 0;
  const cartonDistribution = plannedCount === null
    ? ''
    : requested % unitsPerCarton === 0
      ? `${plannedCount.toLocaleString('tr-TR')} koli × ${unitsPerCarton.toLocaleString('tr-TR')} adet`
      : fullCartonCount > 0
        ? `${fullCartonCount.toLocaleString('tr-TR')} koli × ${unitsPerCarton.toLocaleString('tr-TR')} adet + 1 koli × ${finalCartonQuantity.toLocaleString('tr-TR')} adet`
        : `1 koli × ${finalCartonQuantity.toLocaleString('tr-TR')} adet`;
  const maxEditQuantity = editingCarton && execution.data
    ? Math.max(0, work.quantity - execution.data.packedQuantity + editingCarton.quantity)
    : 0;

  const refresh = () => void client.invalidateQueries({ queryKey: getGetWorkOrderExecutionQueryKey(work.id) });
  const requestBatchConfirmation = () => {
    setError('');
    if (!hasRequestedQuantity) {
      setError('Kısmi paketleme için bu gruptaki toplam adedi girin.');
      return;
    }
    if (planValidation) {
      setError(planValidation);
      return;
    }
    if (plannedCount === null) {
      setError(cartonFillValidation ?? 'Koli başına miktarı girin.');
      return;
    }
    if (plannedCount > 500) {
      setError('Bir seferde en fazla 500 koli oluşturulabilir. Paketlenecek miktarı azaltın.');
      return;
    }
    setBatchConfirmationOpen(true);
  };
  const createBatch = () => {
    setError('');
    if (!hasRequestedQuantity) {
      setError('Kısmi paketleme için bu gruptaki toplam adedi girin.');
      return;
    }
    if (planValidation || plannedCount === null || plannedCount > 500) {
      setError(planValidation ?? 'Bir seferde en fazla 500 koli oluşturulabilir.');
      return;
    }
    create.mutate({
      id: work.id,
      data: {
        ...(partialBatchEnabled ? { quantityToPack: requested } : {}),
        quantityPerCarton: unitsPerCarton,
      },
    }, {
      onSuccess: () => {
        refresh();
        setBatchConfirmationOpen(false);
        setQuantityToPack('');
        setPartialBatchEnabled(false);
        setCartonFillQuantity('');
        setLegacyCapacity('');
      },
      onError: (reason) => {
        setError(message(reason));
      },
    });
  };
  const beginEdit = (carton: WorkOrderExecution['cartons'][number]) => {
    setDialogError('');
    setEditingCarton(carton);
    setEditQuantity(String(carton.quantity));
    setEditReason('');
  };
  const saveReplacement = () => {
    if (!editingCarton) return;
    const quantity = Number(editQuantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      setDialogError('Koli miktarı en az 1 olan tam sayı olmalı.');
      return;
    }
    if (editReason.trim().length < 3) {
      setDialogError('Düzeltme nedeni en az 3 karakter olmalı.');
      return;
    }
    replaceCarton.mutate({
      id: work.id,
      cartonId: editingCarton.id,
      data: { quantity, reason: editReason.trim() },
    }, {
      onSuccess: () => {
        refresh();
        setEditingCarton(null);
        setDialogError('');
      },
      onError: (reason) => setDialogError(message(reason)),
    });
  };
  const beginVoid = (carton: WorkOrderExecution['cartons'][number]) => {
    setDialogError('');
    setVoidingCarton(carton);
    setVoidReason('');
  };
  const confirmVoid = () => {
    if (!voidingCarton) return;
    if (voidReason.trim().length < 3) {
      setDialogError('İptal nedeni en az 3 karakter olmalı.');
      return;
    }
    voidCarton.mutate({
      id: work.id,
      cartonId: voidingCarton.id,
      data: { reason: voidReason.trim() },
    }, {
      onSuccess: () => {
        refresh();
        setVoidingCarton(null);
        setDialogError('');
      },
      onError: (reason) => setDialogError(message(reason)),
    });
  };
  const print = (cartons: WorkOrderExecution['cartons']) => {
    if (labelSettings.isLoading) {
      setError('Etiket ayarları yükleniyor. Biraz sonra tekrar deneyin.');
      return;
    }
    if (labelSettings.isError || !labelSettings.data) {
      setError('Etiket ayarları yüklenemedi. Ayarlar sayfasını kontrol edip tekrar deneyin.');
      return;
    }
    if (labelSettings.data.template === 'formplast' && cartons.some((carton) => !carton.ean13)) {
      setError('Form Dizayn etiketinde EAN-13 bulunmayan eski koli var. Bu kolileri Sistem-Dizayn ile yazdırın.');
      return;
    }
    void printLabels(work, cartons, labelSettings.data, productLabelInfo.mainUnit).then((opened) => {
      if (!opened) setError('Etiket hazırlanamadı. Açılır pencerelere izin verip tekrar deneyin.');
    });
  };
  const printProductPackages = (cartons: WorkOrderExecution['cartons'], targetWindow?: Window | null) => {
    if (work.stockCardId && !productCard) {
      setError(stockCards.isError
        ? 'Bağlı stok kartı bilgileri yüklenemedi. Tekrar deneyin.'
        : 'Bağlı stok kartı bulunamadı; ürün etiketi yazdırılamadı.');
      return;
    }
    if (!validProductPackageSize) {
      setError('Paket başına adet 1 veya daha büyük bir tam sayı olmalı.');
      return;
    }
    void printProductPackageLabels(work, cartons, productLabelInfo, productPackageSize, targetWindow).then((opened) => {
      if (!opened) setError('Ürün etiketleri hazırlanamadı. Açılır pencerelere izin verip tekrar deneyin.');
    });
  };
  const requestPrint = (kind: 'carton' | 'product') => {
    const cartons = activeCartons;
    if (kind === 'product' && work.stockCardId && !productCard) {
      setError(stockCards.isError
        ? 'Bağlı stok kartı bilgileri yüklenemedi. Tekrar deneyin.'
        : 'Bağlı stok kartı bulunamadı; ürün etiketi yazdırılamadı.');
      return;
    }
    if (kind === 'product' && !validProductPackageSize) {
      setError('Paket başına adet 1 veya daha büyük bir tam sayı olmalı.');
      return;
    }
    if (
      cartons.length > 0 &&
      remaining > 0 &&
      canExecute &&
      work.status !== 'cancelled' &&
      work.status !== 'completed' &&
      missingCartonCount > 0 &&
      missingCartonCount <= 500
    ) {
      setPrintAfterCompletion(kind);
      return;
    }
    if (kind === 'carton') print(cartons);
    else printProductPackages(cartons);
  };
  const completeAndPrint = async () => {
    if (!printAfterCompletion) return;
    if (printAfterCompletion === 'product' && (!validProductPackageSize || (work.stockCardId && !productCard))) {
      setError(work.stockCardId && !productCard
        ? 'Bağlı stok kartı bilgileri kullanılamıyor; koli kayıtları oluşturulmadı.'
        : 'Paket başına adet 1 veya daha büyük bir tam sayı olmalı.');
      return;
    }
    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) {
      setError('Yazdırma penceresi açılamadı. Açılır pencerelere izin verip tekrar deneyin.');
      return;
    }
    printWindow.document.open();
    printWindow.document.write('<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Etiketler hazırlanıyor</title></head><body>Kalan koliler oluşturuluyor, etiketler hazırlanıyor…</body></html>');
    printWindow.document.close();
    setError('');
    try {
      const createdCartons = await create.mutateAsync({
        id: work.id,
        data: { quantityPerCarton: unitsPerCarton },
      });
      const refreshed = await execution.refetch();
      const allCartons = refreshed.isError || !refreshed.data
        ? [...(execution.data?.cartons ?? []), ...createdCartons]
        : refreshed.data.cartons;
      if (!allCartons.length) throw new Error('Yazdırılacak aktif koli bulunamadı.');
      const printKind = printAfterCompletion;
      if (printKind === 'carton' && (!labelSettings.data || labelSettings.isError)) {
        throw new Error('Etiket ayarları yüklenemedi. Ayarlar sayfasını kontrol edip tekrar deneyin.');
      }
      if (
        printKind === 'carton' &&
        labelSettings.data?.template === 'formplast' &&
        allCartons.some((carton) => !carton.ean13)
      ) {
        throw new Error('Form Dizayn etiketinde EAN-13 bulunmayan eski koli var. Bu kolileri Sistem-Dizayn ile yazdırın.');
      }
      setPrintAfterCompletion(null);
      setQuantityToPack('');
      setPartialBatchEnabled(false);
      setCartonFillQuantity('');
      setLegacyCapacity('');
      const opened = printKind === 'carton'
        ? await printLabels(work, allCartons, labelSettings.data!, productLabelInfo.mainUnit, printWindow)
        : await printProductPackageLabels(work, allCartons, productLabelInfo, productPackageSize, printWindow);
      if (!opened) throw new Error('Etiketler hazırlanamadı.');
    } catch (reason) {
      printWindow.close();
      setError(message(reason));
    }
  };

  return <>
    <section className="legacy-panel mt-3 overflow-hidden" data-testid="work-order-carton-plan">
      <div className="border-b border-border bg-sky-50/60 px-4 py-2.5 text-xs text-sky-950">Parti / Lot numarası: <strong className="font-mono">{work.lotNumber ?? '—'}</strong></div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div className="flex items-center gap-2"><Box className="size-4 text-sky-600" /><div><h2 className="text-sm font-bold text-[#18324c]">Koli planı</h2><p className="mt-0.5 text-[11px] text-muted-foreground">Stok kartındaki koli kapasitesi üst sınırdır; bu plan için daha düşük adet/koli seçebilirsiniz. Ürün etiketinde iç paket başına {validProductPackageSize ? productPackageSize.toLocaleString('tr-TR') : '—'} birim kullanılır.</p></div></div>
        {activeCartons.length ? <div className="flex flex-wrap items-end gap-2">
          <Button variant="outline" className="h-8 text-xs" onClick={() => requestPrint('carton')} data-testid="button-print-all-cartons"><Printer className="size-3.5" /> Tüm koli etiketleri · {activeCartons.length.toLocaleString('tr-TR')}{remaining > 0 && canExecute && work.status !== 'cancelled' && work.status !== 'completed' && missingCartonCount > 0 && missingCartonCount <= 500 ? ` (+${missingCartonCount.toLocaleString('tr-TR')} koli)` : ''}</Button>
          <label className="w-36"><span className="control-label">Adet / iç paket</span><Input type="number" min="1" step="1" value={productUnitsPerPackage} onChange={(event) => setProductUnitsPerPackage(event.target.value)} data-testid="input-product-units-per-package" /></label>
          <Button variant="outline" className="h-8 text-xs" disabled={!validProductPackageSize || (Boolean(work.stockCardId) && !productCard)} onClick={() => requestPrint('product')} data-testid="button-print-all-product-packages"><Printer className="size-3.5" /> Tüm ürün etiketleri · {productPackageLabelCount.toLocaleString('tr-TR')}{remaining > 0 && canExecute && work.status !== 'cancelled' && work.status !== 'completed' && missingCartonCount > 0 && missingCartonCount <= 500 ? ` (+${missingCartonCount.toLocaleString('tr-TR')} koli)` : ''}</Button>
        </div> : null}
        {productCardMissing ? <p className="basis-full text-right text-[11px] text-amber-800" role="status">{stockCards.isError ? 'Stok kartı bilgileri yüklenemedi.' : 'Bağlı stok kartı bulunamadı.'} <button className="underline" onClick={() => void stockCards.refetch()}>Tekrar dene</button></p> : null}
      </div>
      {execution.isLoading ? <div className="p-4 text-xs text-muted-foreground">Koli kayıtları yükleniyor…</div>
        : execution.isError ? <div className="p-4 text-xs text-red-700">Koli kayıtları alınamadı. <button className="underline" onClick={() => void execution.refetch()} data-testid="button-retry-cartons">Tekrar dene</button></div>
        : execution.data ? <>
          <div className="grid gap-2 border-b border-border p-4 sm:grid-cols-3">
            <div><p className="control-label">Koli kapasitesi</p><p className="text-sm font-semibold">{cartonCapacity ? `${cartonCapacity.toLocaleString('tr-TR')} adet / koli` : 'Stok kartı bağlantısı yok'}</p></div>
            <div><p className="control-label">Aktif koli</p><p className="text-sm font-semibold">{execution.data.cartonCount.toLocaleString('tr-TR')} koli · {execution.data.packedQuantity.toLocaleString('tr-TR')} adet</p></div>
            <div><p className="control-label">Kalan miktar</p><p className="text-sm font-semibold">{remaining.toLocaleString('tr-TR')} adet</p></div>
          </div>
          {canExecute && remaining > 0 && work.status !== 'cancelled' && work.status !== 'completed' ? <div className="space-y-3 border-b border-border bg-slate-50/70 p-4">
            <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              {work.stockCardId ? <label><span className="control-label">Adet / koli (bu grup)</span><Input type="number" min="1" max={cartonCapacity ?? undefined} step="1" value={cartonFillQuantity} onChange={(event) => { setCartonFillQuantity(event.target.value); setError(''); }} placeholder={cartonCapacity ? String(cartonCapacity) : 'Koli iç miktarı'} data-testid="input-carton-fill-quantity" /><span className="mt-1 block text-[10px] text-muted-foreground">{cartonCapacity ? `Stok kartı üst sınırı: ${cartonCapacity.toLocaleString('tr-TR')} adet / koli.` : 'Koli başına miktarı girin.'}</span></label>
                : <label><span className="control-label">Adet / koli (bu grup)</span><Input type="number" min="1" step="1" value={legacyCapacity} onChange={(event) => { setLegacyCapacity(event.target.value); setError(''); }} placeholder="Koli iç miktarı" data-testid="input-legacy-carton-capacity" /><span className="mt-1 block text-[10px] text-muted-foreground">Koli başına miktarı girin.</span></label>}
              <div><p className="control-label">Oluşacak koli sayısı</p><p className="flex h-9 items-center rounded-md border border-input bg-white px-3 text-sm font-semibold" data-testid="carton-plan-count">{plannedCount?.toLocaleString('tr-TR') ?? '—'} koli</p><span className="mt-1 block text-[10px] text-muted-foreground">{requested.toLocaleString('tr-TR')} adet {partialBatchEnabled ? 'bu grupta paketlenecek' : 'kalan miktarın tamamı'}</span></div>
              <Button className="h-9 bg-[#237ca8] text-xs hover:bg-[#1b678d]" disabled={create.isPending || !hasRequestedQuantity || Boolean(planValidation) || plannedCount === null || plannedCount > 500} onClick={requestBatchConfirmation} data-testid="button-create-cartons">Koli oluştur{plannedCount ? ` · ${plannedCount}` : ''}</Button>
            </div>
            <label className="flex w-fit items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={partialBatchEnabled} onChange={(event) => { setPartialBatchEnabled(event.target.checked); setQuantityToPack(''); setError(''); }} data-testid="checkbox-partial-carton-batch" />
              Kalan miktarın tamamı yerine bu grupta daha az miktar paketle
            </label>
            {partialBatchEnabled ? <label className="block max-w-sm"><span className="control-label">Bu grupta paketlenecek toplam adet</span><Input type="number" min="1" max={remaining} step="1" value={quantityToPack} onChange={(event) => { setQuantityToPack(event.target.value); setError(''); }} placeholder={`En fazla ${remaining.toLocaleString('tr-TR')} adet`} data-testid="input-quantity-to-pack" /><span className="mt-1 block text-[10px] text-muted-foreground">Kısmi grup miktarı; koli sayısı, seçtiğiniz adet / koli değerine göre hesaplanır.</span></label> : null}
            {partialBatchEnabled && !hasQuantityToPack ? <p className="text-xs text-muted-foreground">Koli sayısını hesaplamak için bu grupta paketlenecek miktarı girin.</p> : null}
            {plannedCount !== null && plannedCount > 500 ? <p className="text-xs text-amber-800">Bir seferde en fazla 500 koli oluşturulabilir. Koli başına miktarı artırın veya paketlenecek miktarı azaltın.</p> : null}
          </div> : null}
          {!batchConfirmationOpen && (error || planValidation) ? <p className="mx-4 mt-3 rounded-md bg-red-50 p-3 text-xs text-red-700" role="alert" data-testid="status-carton-error">{error || planValidation}</p> : null}
          {execution.data.cartons.length ? <div className="divide-y divide-border">
            {execution.data.cartons.map((carton) => <div key={carton.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-xs" data-testid={`carton-${carton.id}`}>
              <span className="w-20 font-bold text-[#18324c]">Koli {carton.cartonNumber}</span>
              <span className="min-w-24 flex-1">{carton.quantity.toLocaleString('tr-TR')} adet</span>
              {carton.isShipped ? <span className="rounded bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700" data-testid={`status-carton-shipped-${carton.id}`}>Sevk edildi · kilitli</span> : null}
              <Button variant="outline" className="h-7 text-xs" onClick={() => print([carton])} data-testid={`button-print-carton-${carton.id}`}><Printer className="size-3" /> Etiket yazdır</Button>
              {canExecute && !carton.isShipped && work.status !== 'completed' && work.status !== 'cancelled' ? <>
                <Button variant="outline" className="h-7 text-xs" onClick={() => beginEdit(carton)} data-testid={`button-edit-carton-${carton.id}`}><Pencil className="size-3" /> Miktarı düzelt</Button>
                <Button variant="ghost" className="h-7 text-xs text-red-700 hover:text-red-800" onClick={() => beginVoid(carton)} data-testid={`button-void-carton-${carton.id}`}><Ban className="size-3.5" /> Etiketi iptal et</Button>
              </> : null}
            </div>)}
          </div> : <p className="p-4 text-xs text-muted-foreground">Aktif koli yok. İptal edilen etiketler aşağıdaki geçmişte görünür.</p>}
          {execution.data.voidedCartons.length ? <details className="border-t border-border" data-testid="details-voided-cartons">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              <History className="size-3.5" /> İptal edilen etiketler ({execution.data.voidedCartons.length})
            </summary>
            <div className="divide-y divide-border bg-slate-50/50">
              {execution.data.voidedCartons.map((carton) => <div key={carton.id} className="flex flex-wrap items-start gap-2 px-4 py-3 text-xs" data-testid={`voided-carton-${carton.id}`}>
                <span className="w-20 font-semibold text-slate-600">Koli {carton.cartonNumber}</span>
                <span className="min-w-24 flex-1 text-slate-600">{carton.quantity.toLocaleString('tr-TR')} adet · iptal edildi</span>
                <div className="min-w-48 flex-1 text-[10px] leading-4 text-muted-foreground">
                  <p>{carton.voidReason || 'Eski iptal kaydı; nedeni kaydedilmemiş.'}</p>
                  <p>{formatTimestamp(carton.voidedAt)} · {carton.voidedByName || 'İşlemi yapan bilinmiyor'}</p>
                </div>
                {carton.replacementCartonNumber ? <span className="text-[10px] font-medium text-sky-800">Yeni etiket: Koli {carton.replacementCartonNumber}</span> : null}
                {carton.isShipped ? <span className="text-[10px] font-semibold text-amber-800">Önceki sevkiyat kaydı</span> : null}
              </div>)}
            </div>
          </details> : null}
        </> : null}
    </section>

    <Dialog open={batchConfirmationOpen} onOpenChange={(open) => {
      if (!create.isPending) {
        setBatchConfirmationOpen(open);
        if (!open) setError('');
      }
    }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Koli planını onayla</DialogTitle>
          <DialogDescription>
            Bu miktar ayrı bir koli grubu olarak kaydedilecek. İş emrinde kalan miktar: {remaining.toLocaleString('tr-TR')} adet.
          </DialogDescription>
        </DialogHeader>
        <dl className="grid gap-3 rounded-md border bg-slate-50 p-4 text-sm sm:grid-cols-2">
          <div><dt className="text-xs text-muted-foreground">Bu grupta paketlenecek</dt><dd className="mt-1 font-semibold">{requested.toLocaleString('tr-TR')} adet</dd></div>
          <div><dt className="text-xs text-muted-foreground">Hedef koli iç miktarı</dt><dd className="mt-1 font-semibold">{unitsPerCarton.toLocaleString('tr-TR')} adet / koli</dd></div>
          <div><dt className="text-xs text-muted-foreground">Oluşacak koli sayısı</dt><dd className="mt-1 font-semibold">{plannedCount?.toLocaleString('tr-TR')} koli</dd></div>
          <div><dt className="text-xs text-muted-foreground">Miktar dağılımı</dt><dd className="mt-1 font-semibold">{cartonDistribution}</dd></div>
        </dl>
        {error ? <p className="rounded-md bg-red-50 p-3 text-xs text-red-700" role="alert" data-testid="status-carton-confirmation-error">{error}</p> : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => { setBatchConfirmationOpen(false); setError(''); }} disabled={create.isPending}>Vazgeç</Button>
          <Button onClick={createBatch} disabled={create.isPending}>
            {create.isPending ? 'Koliler oluşturuluyor…' : `${plannedCount?.toLocaleString('tr-TR')} koli oluştur`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={Boolean(printAfterCompletion)} onOpenChange={(open) => { if (!create.isPending && !open) setPrintAfterCompletion(null); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Eksik koli kayıtları</DialogTitle>
          <DialogDescription>
            Şu anda {execution.data?.cartons.length ?? 0} aktif koli kaydı ve {remaining.toLocaleString('tr-TR')} adet paketlenecek miktar var.
            Devam ederseniz kalan miktar {missingCartonCount.toLocaleString('tr-TR')} yeni koli kaydı olarak oluşturulacak; sonra {printAfterCompletion === 'product'
              ? `${(productPackageLabelCount + additionalProductPackageLabelCount).toLocaleString('tr-TR')} ürün paket etiketi`
              : `${(activeCartons.length + missingCartonCount).toLocaleString('tr-TR')} koli etiketi`} yazdırılacak.
          </DialogDescription>
        </DialogHeader>
        {error ? <p className="rounded-md bg-red-50 p-3 text-xs text-red-700" role="alert">{error}</p> : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => setPrintAfterCompletion(null)} disabled={create.isPending}>Vazgeç</Button>
          <Button onClick={() => void completeAndPrint()} disabled={create.isPending}>
            {create.isPending ? 'Koliler oluşturuluyor…' : `${missingCartonCount.toLocaleString('tr-TR')} koli oluştur ve yazdır`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={Boolean(editingCarton)} onOpenChange={(open) => { if (!open) { setEditingCarton(null); setDialogError(''); } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Koli miktarını düzelt</DialogTitle>
          <DialogDescription>
            {editingCarton ? `Koli ${editingCarton.cartonNumber} iptal edilecek ve yeni barkodlu bir koli oluşturulacak. Eski etiket geçersiz olur; yeni etiketi yazdırın.` : ''}
          </DialogDescription>
        </DialogHeader>
        <label className="space-y-1.5">
          <span className="control-label">Yeni koli miktarı</span>
          <Input type="number" min="1" max={maxEditQuantity} step="1" value={editQuantity} onChange={(event) => setEditQuantity(event.target.value)} data-testid="input-replacement-carton-quantity" />
          <span className="block text-[11px] text-muted-foreground">Diğer aktif kolilerden sonra bu koliye en fazla {maxEditQuantity.toLocaleString('tr-TR')} adet yazılabilir.</span>
        </label>
        {cartonCapacity && Number(editQuantity) > cartonCapacity ? <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900">Bu miktar stok kartındaki koli standardını aşıyor; tek koli için istisna olarak kaydedilecek.</p> : null}
        <label className="space-y-1.5">
          <span className="control-label">Düzeltme nedeni</span>
          <Textarea value={editReason} onChange={(event) => setEditReason(event.target.value)} maxLength={500} placeholder="Örn. paketleme sırasında adet farkı tespit edildi" data-testid="input-replacement-carton-reason" />
        </label>
        {dialogError ? <p className="rounded-md bg-red-50 p-3 text-xs text-red-700" role="alert" data-testid="status-carton-dialog-error">{dialogError}</p> : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => setEditingCarton(null)} data-testid="button-cancel-carton-edit">Vazgeç</Button>
          <Button onClick={saveReplacement} disabled={replaceCarton.isPending || maxEditQuantity < 1 || !Number.isInteger(Number(editQuantity)) || Number(editQuantity) < 1 || Number(editQuantity) > maxEditQuantity || Number(editQuantity) === editingCarton?.quantity || editReason.trim().length < 3} data-testid="button-save-carton-replacement">
            {replaceCarton.isPending ? 'Kaydediliyor…' : 'Yeni etiket oluştur'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={Boolean(voidingCarton)} onOpenChange={(open) => { if (!open) { setVoidingCarton(null); setDialogError(''); } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Etiketi iptal et</DialogTitle>
          <DialogDescription>
            {voidingCarton ? `Koli ${voidingCarton.cartonNumber} iptal edilecek. Bu barkod artık sevkiyatta kullanılamaz; koli numarası geçmiş kaydında kalır.` : ''}
          </DialogDescription>
        </DialogHeader>
        <label className="space-y-1.5">
          <span className="control-label">İptal nedeni</span>
          <Textarea value={voidReason} onChange={(event) => setVoidReason(event.target.value)} maxLength={500} placeholder="İptal nedenini yazın" data-testid="input-carton-void-reason" />
        </label>
        {dialogError ? <p className="rounded-md bg-red-50 p-3 text-xs text-red-700" role="alert" data-testid="status-carton-dialog-error">{dialogError}</p> : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => setVoidingCarton(null)} data-testid="button-cancel-carton-void">Vazgeç</Button>
          <Button variant="destructive" onClick={confirmVoid} disabled={voidCarton.isPending || voidReason.trim().length < 3} data-testid="button-confirm-carton-void">
            {voidCarton.isPending ? 'İptal ediliyor…' : 'Etiketi iptal et'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}