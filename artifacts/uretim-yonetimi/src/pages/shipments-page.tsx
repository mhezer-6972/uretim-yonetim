import { useEffect, useMemo, useRef, useState } from 'react';
import { useGetShipmentParameters } from "@workspace/api-client-react";
import { useUser } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import {
  AlertCircle, Barcode, Camera, Check, CheckCircle2, ClipboardCheck, Clock3,
  FileText, Info, Package, ScanLine, ShieldCheck, Trash2, UserRound,
} from 'lucide-react';
import {
  getGetOrderQueryKey, getGetOrdersQueryKey, getGetShipmentsQueryKey,
  getGetStockBalancesQueryKey, getGetStockLocationBalancesQueryKey, getGetStockMovementsQueryKey,
  getGetWarehouseStockLocationsQueryKey, getScanShipmentBarcodeQueryKey,
  useCreateShipment, useGetAccounts, useGetOrders, useGetShipments, useGetStockCards,
  useGetWarehouses, useGetWarehouseStockLocations, useScanShipmentBarcode,
  type Shipment, type ShipmentPackageLookup, type StockCard,
} from '@workspace/api-client-react';
import {
  shipmentDraftSnapshotSchema,
  shipmentDraftStorageKey,
  type ShipmentDraftLine,
  type ShipmentDraftSnapshot,
} from './shipment-draft-storage';
import { chooseShipmentBarcodeScan, extractCartonBarcode, shipmentScannerFocusTarget } from './shipment-barcode-scanning';
import { ShipmentBillingBadge, shipmentHasBillableQuantity } from '@/components/shipment-billing';
import './shipments-page.css';

type ShipmentMode = 'order' | 'dispatch';
type DraftLine = ShipmentDraftLine;

const localToday = new Date();
localToday.setMinutes(localToday.getMinutes() - localToday.getTimezoneOffset());
const today = localToday.toISOString().slice(0, 10);
const number = (value: number) => value.toLocaleString('tr-TR', { maximumFractionDigits: 3 });
const preciseNumber = (value: number) => value.toLocaleString('tr-TR', { maximumFractionDigits: 4 });
const dateOnly = (value: string) => new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeZone: 'UTC' }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
const message = (error: unknown) => {
  if (!(error instanceof Error)) return 'İşlem tamamlanamadı. Tekrar deneyin.';
  return error.message.replace(/^HTTP \d+[^:]*:\s*/i, '').trim() || error.message;
};
const keyId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const normalizeProductName = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR');
const eligibleForShipment = (card: StockCard) => !card.trackingMode || card.trackingMode === 'none';
const shipmentQuantitySummary = (shipment: Shipment) => {
  const totals = new Map<string, number>();
  for (const item of shipment.items) totals.set(item.unit, (totals.get(item.unit) ?? 0) + item.quantity);
  return Array.from(totals, ([unit, total]) => `${preciseNumber(total)} ${unit}`).join(' · ');
};

export default function ShipmentsPage() {
  const { isLoaded, user } = useUser();
  if (!isLoaded) return <div className="shipment-workspace"><div className="sw-content">Sevkiyat alanı yükleniyor…</div></div>;
  if (!user) return <div className="shipment-workspace"><div className="sw-content">Sevkiyat için oturum açın.</div></div>;
  return <ShipmentsWorkspace key={user.id} ownerId={user.id} />;
}

function ShipmentsWorkspace({ ownerId }: { ownerId: string }) {
  const draftStorageKey = shipmentDraftStorageKey(ownerId);
  const client = useQueryClient();
  const ordersQuery = useGetOrders();
  const accountsQuery = useGetAccounts({ type: 'customer' });
  const cardsQuery = useGetStockCards();
  const warehousesQuery = useGetWarehouses();
  const history = useGetShipments();
  const shipmentParametersQuery = useGetShipmentParameters();
  const [mode, setMode] = useState<ShipmentMode>('order');
  const [orderId, setOrderId] = useState('');
  const [stockCardId, setStockCardId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [recipient, setRecipient] = useState('');
  const [recipientMode, setRecipientMode] = useState<'account' | 'manual'>('account');
  const [warehouseId, setWarehouseId] = useState('');
  const shipmentLocationsQuery = useGetWarehouseStockLocations(warehouseId, {
    query: {
      queryKey: getGetWarehouseStockLocationsQueryKey(warehouseId),
      enabled: Boolean(warehouseId),
    },
  });
  const [shipmentDate, setShipmentDate] = useState(today);
  const [notes, setNotes] = useState('');
  const [barcode, setBarcode] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [quantityStepCard, setQuantityStepCard] = useState<StockCard | null>(null);
  const [requestKey, setRequestKey] = useState<string>(() => globalThis.crypto?.randomUUID?.() ?? '');
  const [draft, setDraft] = useState<DraftLine[]>([]);
  const [draftStorageReady, setDraftStorageReady] = useState(false);
  const [storageWarning, setStorageWarning] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const [selectedShipmentId, setSelectedShipmentId] = useState<string | null>(null);
  const [printShipmentId, setPrintShipmentId] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState('');
  const [cameraOn, setCameraOn] = useState(false);
  const [scanArgs, setScanArgs] = useState<{ barcode: string } | null>(null);
  const [scanFocusRequest, setScanFocusRequest] = useState(0);
  const [autoMatchedCardId, setAutoMatchedCardId] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const quantityInputRef = useRef<HTMLInputElement>(null);
  const focusAfterScanRef = useRef(false);
  const autoMatchAttemptedOrderRef = useRef<string | null>(null);
  const restoredDraftRef = useRef(false);
  const defaultAccountAppliedRef = useRef(false);

  const order = ordersQuery.data?.find((item) => item.id === orderId);
  const activeOrder = mode === 'order' ? order : undefined;
  const accounts = accountsQuery.data?.filter((item) => item.active && item.type === 'customer') ?? [];
  const cards = useMemo(() => cardsQuery.data ?? [], [cardsQuery.data]);
  const cardsUnavailable = cardsQuery.isError && !cardsQuery.data;
  const eligibleCards = useMemo(() => cards.filter(eligibleForShipment), [cards]);
  const matchingCards = useMemo(() => {
    const productName = activeOrder ? normalizeProductName(activeOrder.productName) : '';
    return productName ? cards.filter((card) => normalizeProductName(card.name) === productName) : [];
  }, [activeOrder?.productName, cards]);
  const matchingEligibleCards = useMemo(() => matchingCards.filter(eligibleForShipment), [matchingCards]);
  const scan = useScanShipmentBarcode(scanArgs ?? { barcode: '' }, {
    query: { enabled: Boolean(scanArgs), queryKey: getScanShipmentBarcodeQueryKey(scanArgs ?? { barcode: '' }), retry: false },
  });
  const createShipment = useCreateShipment();
  const pickedOrderCard = activeOrder ? cards.find((card) => card.id === (activeOrder.stockCardId || stockCardId)) : undefined;
  const selectedAccount = accounts.find((item) => item.id === accountId);
  const customerName = activeOrder?.customerName ?? (recipientMode === 'manual' ? recipient.trim() : selectedAccount?.name ?? '');
  const canScan = mode === 'order' ? Boolean(activeOrder) : Boolean(customerName);
  const totalQuantity = draft.reduce((sum, item) => sum + item.quantity, 0);
  const quantitySummary = Array.from(draft.reduce((totals, item) => {
    totals.set(item.unit, (totals.get(item.unit) ?? 0) + item.quantity);
    return totals;
  }, new Map<string, number>()), ([unit, amount]) => `${number(amount)} ${unit}`).join(' · ');
  const orderRemaining = activeOrder ? Math.max(0, activeOrder.remainingQuantity - totalQuantity) : null;

  useEffect(() => {
    const target = shipmentScannerFocusTarget({
      requested: focusAfterScanRef.current,
      canScan,
      scanPending: Boolean(scanArgs) || scan.isFetching,
      shipmentPending: createShipment.isPending,
      cameraOn,
      confirmOpen,
      quantityStepOpen: Boolean(quantityStepCard),
    });
    if (!target) return;
    const input = target === 'quantity' ? quantityInputRef.current : barcodeInputRef.current;
    if (!input || input.disabled) return;
    input.focus({ preventScroll: true });
    focusAfterScanRef.current = false;
  }, [
    scanFocusRequest, canScan, scanArgs, scan.isFetching, createShipment.isPending,
    cameraOn, confirmOpen, quantityStepCard,
  ]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftStorageKey);
      if (raw) {
        const parsed = shipmentDraftSnapshotSchema.safeParse(JSON.parse(raw) as unknown);
        if (!parsed.success) {
          localStorage.removeItem(draftStorageKey);
          setStorageWarning('Kaydedilmiş sevkiyat taslağı okunamadı ve bu cihazdan kaldırıldı. Yeni bir taslak oluşturabilirsiniz.');
        } else {
          const saved = parsed.data;
          restoredDraftRef.current = true;
          setMode(saved.mode);
          setOrderId(saved.orderId);
          setStockCardId(saved.stockCardId);
          setAccountId(saved.accountId);
          setRecipient(saved.recipient);
          setRecipientMode(saved.recipientMode);
          setWarehouseId(saved.warehouseId);
          setShipmentDate(saved.shipmentDate);
          setNotes(saved.notes);
          setRequestKey(saved.requestKey);
          setDraft(saved.draft);
          setNotice('Bu kullanıcıya ait tamamlanmamış sevkiyat taslağı geri yüklendi. Devam etmeden önce bilgileri kontrol edin.');
        }
      }
    } catch {
      setStorageWarning('Sevkiyat taslağı bu tarayıcıdan okunamadı. Bu cihazda saklama iznini kontrol edin.');
    } finally {
      setDraftStorageReady(true);
    }
  }, [draftStorageKey]);

  useEffect(() => {
    if (
      !draftStorageReady ||
      !shipmentParametersQuery.isSuccess ||
      !accountsQuery.isSuccess ||
      defaultAccountAppliedRef.current
    ) return;
    if (restoredDraftRef.current) {
      defaultAccountAppliedRef.current = true;
      return;
    }
    if (mode !== 'dispatch') return;

    defaultAccountAppliedRef.current = true;
    if (recipientMode !== 'account' || accountId || recipient.trim() || draft.length) return;
    const defaultAccountId = shipmentParametersQuery.data.defaultCustomerAccountId;
    if (defaultAccountId && accounts.some((account) => account.id === defaultAccountId)) {
      setAccountId(defaultAccountId);
    }
  }, [
    accounts, accountsQuery.isSuccess, accountId, draft.length, draftStorageReady,
    mode, recipient, recipientMode, shipmentParametersQuery.data,
    shipmentParametersQuery.isSuccess,
  ]);

  useEffect(() => {
    if (!draftStorageReady) return;
    try {
      if (draft.length === 0) {
        localStorage.removeItem(draftStorageKey);
        return;
      }
      const snapshot: ShipmentDraftSnapshot = {
        version: 1,
        mode,
        orderId,
        stockCardId,
        accountId,
        recipient,
        recipientMode,
        warehouseId,
        shipmentDate,
        notes,
        requestKey,
        draft,
      };
      const parsed = shipmentDraftSnapshotSchema.safeParse(snapshot);
      if (!parsed.success) {
        localStorage.removeItem(draftStorageKey);
        setStorageWarning('Sevkiyat taslağı tarayıcıya kaydedilemedi; bilgilerde geçersiz bir alan var.');
        return;
      }
      localStorage.setItem(draftStorageKey, JSON.stringify(parsed.data));
      setStorageWarning('');
    } catch {
      setStorageWarning('Sevkiyat taslağı bu tarayıcıya kaydedilemedi. Sayfayı yenilerseniz taslak korunmayabilir.');
    }
  }, [
    draftStorageReady, draftStorageKey, draft, mode, orderId, stockCardId,
    accountId, recipient, recipientMode, warehouseId, shipmentDate, notes, requestKey,
  ]);

  useEffect(() => {
    if (!order || mode !== 'order') return;
    setAccountId(order.customerAccountId ?? '');
    if (order.stockCardId) {
      setStockCardId(order.stockCardId);
      setAutoMatchedCardId(null);
      autoMatchAttemptedOrderRef.current = order.id;
      return;
    }
    if (cardsQuery.isLoading || cardsUnavailable || autoMatchAttemptedOrderRef.current === order.id) return;
    autoMatchAttemptedOrderRef.current = order.id;
    if (matchingCards.length === 1 && matchingEligibleCards.length === 1) {
      const [matchedCard] = matchingEligibleCards;
      setStockCardId(matchedCard.id);
      setAutoMatchedCardId(matchedCard.id);
    }
  }, [
    order?.id, order?.customerAccountId, order?.stockCardId, mode,
    cardsQuery.isLoading, cardsUnavailable, matchingCards, matchingEligibleCards,
  ]);

  useEffect(() => {
    if (!cameraOn || !videoRef.current || !streamRef.current) return;
    videoRef.current.srcObject = streamRef.current;
    void videoRef.current.play().catch(() => setCameraError('Kamera akışı başlatılamadı. Barkodu elle girebilirsiniz.'));
  }, [cameraOn]);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  async function startCamera() {
    setCameraError('');
    if (!('BarcodeDetector' in window)) {
      setCameraError('Bu tarayıcı yerel barkod algılamayı desteklemiyor. Barkodu elle girebilirsiniz.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Kamera erişimi bu tarayıcıda kullanılamıyor. Barkodu elle girin.');
      return;
    }
    const Detector = (window as unknown as {
      BarcodeDetector: {
        new (options?: { formats?: string[] }): { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> };
        getSupportedFormats?: () => Promise<string[]>;
      };
    }).BarcodeDetector;
    try {
      const requestedFormats = ['code_39', 'code_128', 'qr_code', 'ean_13', 'ean_8', 'upc_a', 'upc_e'];
      const supportedFormats = await Detector.getSupportedFormats?.();
      const formats = supportedFormats ? requestedFormats.filter((format) => supportedFormats.includes(format)) : requestedFormats;
      if (!formats.length) {
        setCameraError('Bu tarayıcı desteklenen barkod türlerini algılayamıyor. Barkodu elle girin.');
        return;
      }
      const detector = new Detector({ formats });
      streamRef.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      setCameraOn(true);
      const poll = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          const result = await detector.detect(videoRef.current);
          if (!streamRef.current) return;
          const detectedBarcode = chooseShipmentBarcodeScan(
            result.map((item) => item.rawValue),
            cards.flatMap((card) => [card.barcode ?? '', card.code]),
          );
          if (detectedBarcode) {
            setBarcode(detectedBarcode);
            submitBarcode(detectedBarcode);
            stopCamera();
            return;
          }
        } catch { /* Keep the camera open and try the next frame. */ }
        window.setTimeout(() => void poll(), 350);
      };
      window.setTimeout(() => void poll(), 400);
    } catch {
      setCameraError('Kamera açılamadı. Tarayıcı izinlerini kontrol edin veya barkodu elle girin.');
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOn(false);
  }

  function switchMode(nextMode: ShipmentMode) {
    if (nextMode === mode) return;
    if (draft.length && !window.confirm('Sevkiyat türünü değiştirirseniz mevcut taslak temizlenecek. Devam edilsin mi?')) return;
    stopCamera();
    setMode(nextMode);
    setDraft([]);
    setScanArgs(null);
    setQuantityStepCard(null);
    setBarcode('');
    setError('');
    setNotice(nextMode === 'order'
      ? 'Sipariş bağlantısı etkin. Siparişi seçin ve paketleri okutun.'
      : 'Siparişsiz sevkiyat: alıcıyı seçin, ardından paketleri taslağa ekleyin.');
    if (nextMode === 'dispatch') {
      const defaultAccountId = shipmentParametersQuery.data?.defaultCustomerAccountId;
      setAccountId(defaultAccountId && accounts.some((account) => account.id === defaultAccountId)
        ? defaultAccountId
        : '');
      setRecipient('');
      setRecipientMode('account');
    } else {
      setRecipient('');
      setRecipientMode('account');
      setAccountId(order?.customerAccountId ?? '');
      setStockCardId(order?.stockCardId ?? (order ? stockCardId : ''));
    }
  }

  function submitBarcode(raw = barcode) {
    const value = raw.trim();
    if (!value) return;
    focusAfterScanRef.current = true;
    setScanFocusRequest((current) => current + 1);
    if (!canScan) {
      setError(mode === 'order' ? 'Önce sevkiyata bağlanacak açık bir sipariş seçin.' : 'Önce alıcıyı seçin veya serbest alıcı adını girin.');
      return;
    }
    if (cardsQuery.isLoading) {
      setError('Stok kartları yükleniyor. Barkod okutmayı tamamlanana kadar bekleyin.');
      return;
    }
    setError('');
    const byCard = cards.find((card) => card.barcode?.toLocaleLowerCase() === value.toLocaleLowerCase() || card.code.toLocaleLowerCase() === value.toLocaleLowerCase());
    if (byCard) {
      if (byCard.trackingMode && byCard.trackingMode !== 'none') {
        setError('Lot veya seri takibi olan stok kartları sevkiyat için kullanılamaz.');
        return;
      }
      if (activeOrder?.stockCardId && activeOrder.stockCardId !== byCard.id) {
        setError('Ürün siparişin stok kartıyla eşleşmiyor.');
        return;
      }
      if (activeOrder && !activeOrder.stockCardId && !stockCardId) {
        setError('Önce siparişe bağlanacak stok kartını seçin.');
        return;
      }
      if (activeOrder && stockCardId && stockCardId !== byCard.id) {
        setError('Ürün seçilen sipariş stok kartıyla eşleşmiyor.');
        return;
      }
      setQuantityStepCard(byCard);
      setQuantity('1');
      setBarcode('');
      setNotice(`${byCard.code} stok kartı bulundu. Taslağa eklemeden önce paket miktarını girin.`);
      return;
    }
    const cartonBarcode = extractCartonBarcode(value);
    if (!cartonBarcode) {
      setBarcode(value);
      const visibleValue = value.replace(/[\u0000-\u001f\u007f]/g, '�').slice(0, 60);
      setError(`Koli kimliği okunamadı. Okutucunun gönderdiği değer: ${JSON.stringify(visibleValue)}. Etiketteki “Koli Kimliği” barkodunu kontrol edin.`);
      return;
    }
    setScanArgs({ barcode: cartonBarcode });
    setNotice('Paket barkodu sunucuda doğrulanıyor; taslak dışında stok hareketi oluşmuyor.');
  }

  function addProduct(card: StockCard) {
    const requested = Number(quantity);
    if (card.trackingMode && card.trackingMode !== 'none') {
      setError('Lot veya seri takibi olan stok kartları sevkiyat için kullanılamaz.');
      return;
    }
    if (!Number.isFinite(requested) || requested <= 0) {
      setError('Paket miktarı sıfırdan büyük olmalıdır.');
      return;
    }
    if (activeOrder) {
      if (activeOrder.stockCardId && activeOrder.stockCardId !== card.id) return setError('Ürün siparişin stok kartıyla eşleşmiyor.');
      if (stockCardId && stockCardId !== card.id) return setError('Ürün seçilen stok kartıyla eşleşmiyor.');
      if (requested > activeOrder.remainingQuantity - totalQuantity) return setError('Girilen miktar siparişin kalan miktarını aşıyor.');
    }
    if (activeOrder && draft.some((line) => line.stockCardId !== card.id)) return setError('Siparişli sevkiyatta farklı ürün kartları kullanılamaz.');
    focusAfterScanRef.current = true;
    setScanFocusRequest((current) => current + 1);
    setDraft((current) => [...current, {
      key: keyId(), stockCardId: card.id, stockCode: card.code, stockName: card.name,
      unit: card.mainUnit, quantity: requested, cartonId: null, packageBarcode: null,
      packageLabel: null, source: 'product', locationId: null,
    }]);
    setBarcode('');
    setQuantity('1');
    setQuantityStepCard(null);
    setNotice(`${card.code} ürün satırı taslağa eklendi. Stok yalnızca sevkiyat onayında düşer.`);
    setError('');
  }

  const packageLine = (pkg: ShipmentPackageLookup): DraftLine => ({
    key: keyId(), stockCardId: pkg.stockCardId, stockCode: pkg.stockCode,
    stockName: pkg.stockName, unit: pkg.unit, quantity: pkg.quantity,
    cartonId: pkg.cartonId, packageBarcode: pkg.barcode,
    packageLabel: `Koli ${pkg.cartonNumber} · ${pkg.workOrderNumber}`, source: 'package', locationId: null,
  });

  useEffect(() => {
    if (!scanArgs || !scan.isSuccess || !scan.data) return;
    const pkg = scan.data;
    const reject = (reason: string) => { setError(reason); setScanArgs(null); setBarcode(''); };
    if (cardsQuery.isLoading) return;
    if (cardsQuery.isError) return reject('Stok kartı özellikleri doğrulanamadığı için paket taslağa eklenmedi.');
    const packageCard = cards.find((card) => card.id === pkg.stockCardId);
    if (!packageCard) return reject('Paketin stok kartı bulunamadı; paket taslağa eklenmedi.');
    if (packageCard.trackingMode && packageCard.trackingMode !== 'none') return reject('Lot veya seri takibi olan stok kartına ait paketler sevkiyatta kullanılamaz.');
    if (draft.some((item) => item.cartonId === pkg.cartonId || item.packageBarcode === pkg.barcode)) return reject('Bu paket taslağa daha önce eklendi.');
    if (mode === 'order' && (!activeOrder || pkg.orderId !== activeOrder.id)) return reject(pkg.orderId ? 'Paket seçili siparişe bağlı değil.' : 'Sipariş bağlantısı olmayan paket, siparişli sevkiyata eklenemez.');
    if (activeOrder && !activeOrder.stockCardId && !stockCardId) return reject('Önce siparişe bağlanacak stok kartını seçin.');
    if (activeOrder?.stockCardId && pkg.stockCardId !== activeOrder.stockCardId) return reject('Paket ürünü siparişin stok kartıyla eşleşmiyor.');
    if (activeOrder && !activeOrder.stockCardId && pkg.stockCardId !== stockCardId) return reject('Paket ürünü seçilen stok kartıyla eşleşmiyor.');
    if (activeOrder && draft.some((item) => item.stockCardId !== pkg.stockCardId)) return reject('Siparişli sevkiyatta farklı ürün kartları kullanılamaz.');
    setDraft((current) => [...current, packageLine(pkg)]);
    setBarcode('');
    setError('');
    setNotice(`${pkg.cartonNumber}. koli taslağa eklendi. Henüz stok hareketi oluşmadı.`);
    setScanArgs(null);
  }, [scanArgs, scan.isSuccess, scan.data, draft, mode, activeOrder, stockCardId, cardsQuery.isLoading, cardsQuery.isError, cards]);

  useEffect(() => {
    if (scanArgs && scan.isError) {
      setError(message(scan.error));
      setBarcode('');
      setScanArgs(null);
    }
  }, [scanArgs, scan.isError, scan.error]);

  function removeLine(key: string) {
    setDraft((current) => current.filter((line) => line.key !== key));
    setNotice('Satır taslaktan çıkarıldı. Stokta değişiklik yapılmadı.');
  }

  const validDraft = draft.length > 0 && Boolean(warehouseId) && Boolean(customerName) && Boolean(shipmentDate) &&
    (mode === 'dispatch' || Boolean(activeOrder)) &&
    (!activeOrder || totalQuantity <= activeOrder.remainingQuantity) &&
    (!activeOrder || Boolean(activeOrder.stockCardId || stockCardId)) &&
    (!activeOrder || draft.every((item) => item.stockCardId === (activeOrder.stockCardId || stockCardId)));

  function submit() {
    if (!validDraft) {
      setConfirmError('Sevkiyat taslağı artık geçerli değil. Alıcı, depo, sipariş ve miktar bilgilerini kontrol edin.');
      return;
    }
    if (!requestKey) {
      setConfirmError('Güvenli istek kimliği oluşturulamadı. Sayfayı güvenli bağlantı üzerinden açıp yeniden deneyin.');
      return;
    }
    setError('');
    setConfirmError('');
    createShipment.mutate({
      data: {
        orderId: activeOrder?.id ?? null,
        customerAccountId: activeOrder ? activeOrder.customerAccountId ?? null : accountId || null,
        customerName,
        warehouseId,
        shipmentDate,
        requestKey,
        notes: notes.trim() || null,
        items: draft.map((item) => item.cartonId
          ? { cartonId: item.cartonId }
          : { stockCardId: item.stockCardId, quantity: item.quantity, locationId: item.locationId || null }),
      },
    }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getGetShipmentsQueryKey() });
        void client.invalidateQueries({ queryKey: getGetOrdersQueryKey() });
        if (activeOrder) void client.invalidateQueries({ queryKey: getGetOrderQueryKey(activeOrder.id) });
        void client.invalidateQueries({ queryKey: getGetStockBalancesQueryKey() });
        void client.invalidateQueries({ queryKey: getGetStockLocationBalancesQueryKey() });
        void client.invalidateQueries({ queryKey: getGetStockMovementsQueryKey() });
        setConfirmError('');
        try {
          localStorage.removeItem(draftStorageKey);
          setStorageWarning('');
        } catch {
          setStorageWarning('Sevkiyat kaydedildi ancak bu tarayıcıdaki taslak silinemedi.');
        }
        setDraft([]);
        setConfirmOpen(false);
        setNotes('');
        setBarcode('');
        setQuantityStepCard(null);
        setRequestKey(globalThis.crypto?.randomUUID?.() ?? '');
        setNotice('Sevkiyat kaydedildi. Stok çıkışı sunucu işlemiyle birlikte tamamlandı.');
      },
      onError: (reason) => setConfirmError(message(reason)),
    });
  }

  const recent = history.data ?? [];
  const selectedShipment = recent.find((shipment) => shipment.id === selectedShipmentId) ?? null;
  const printShipment = recent.find((shipment) => shipment.id === printShipmentId) ?? null;
  const shipmentWarehouse = (shipment: Shipment) => warehousesQuery.data?.find((item) => item.id === shipment.warehouseId);

  useEffect(() => {
    if (!printShipmentId) return;
    const finishPrint = () => setPrintShipmentId(null);
    window.addEventListener('afterprint', finishPrint);
    const timer = window.setTimeout(() => window.print(), 180);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('afterprint', finishPrint);
    };
  }, [printShipmentId]);

  const switchOrder = (nextId: string) => {
    if (draft.length && !window.confirm('Siparişi değiştirirseniz mevcut taslak temizlenecek. Devam edilsin mi?')) return;
    setOrderId(nextId);
    autoMatchAttemptedOrderRef.current = null;
    setDraft([]);
    setScanArgs(null);
    setQuantityStepCard(null);
    setError('');
    setNotice('');
    setStockCardId('');
    setAutoMatchedCardId(null);
    if (!nextId) {
      setAccountId('');
      setRecipient('');
    }
  };

  return <div className="shipment-workspace" data-testid="page-shipments">
    <div className="sw-content">
      <header className="sw-page-head">
        <div>
          <div className="sw-eyebrow">DEPO · SEVKİYAT HAZIRLIĞI</div>
          <h1>Sevkiyat çalışma alanı</h1>
          <p>Paketleri okutun, doğru alıcıyla eşleştirin ve çıkışı güvenle tamamlayın.</p>
        </div>
        <div className="sw-head-status"><CheckCircle2 size={14} /> {cameraOn ? 'Kamera tarıyor' : 'Okutma alanı hazır'}</div>
      </header>
      {storageWarning ? <div className="sw-feedback info" role="status"><Info size={14} /><span>{storageWarning}</span></div> : null}

      <div className="sw-mode-switch" role="group" aria-label="Sevkiyat türü">
        <button type="button" className={`sw-mode-btn ${mode === 'order' ? 'selected' : ''}`} aria-pressed={mode === 'order'} onClick={() => switchMode('order')}>
          <span className="sw-mode-icon"><ClipboardCheck size={15} /></span>
          <span><strong>Siparişe bağlı sevkiyat</strong><small>Seçilen siparişe paket ekleyin</small></span>
        </button>
        <button type="button" className={`sw-mode-btn ${mode === 'dispatch' ? 'selected' : ''}`} aria-pressed={mode === 'dispatch'} onClick={() => switchMode('dispatch')}>
          <span className="sw-mode-icon"><FileText size={15} /></span>
          <span><strong>Siparişsiz sevkiyat</strong><small>Alıcı seçin, irsaliye taslağı hazırlayın</small></span>
        </button>
      </div>

      <section className="sw-order-card" aria-labelledby="sw-order-title">
        <div className="sw-card-head">
          <div>
            <h2 id="sw-order-title" className="sw-card-title">{mode === 'order' ? 'Sipariş seçimi' : 'İrsaliye alıcısı'}</h2>
            <p className="sw-card-caption">{mode === 'order' ? 'Paket taraması seçili siparişle doğrulanır.' : 'Sipariş olmadan sevk edilecek ürünler için alıcı gerekir.'}</p>
          </div>
        </div>
        {mode === 'order' ? <>
          <div className="sw-order-select-row">
            <div className="sw-field">
              <label htmlFor="sw-order">Açık müşteri siparişi</label>
              <select id="sw-order" className="sw-select" value={orderId} disabled={createShipment.isPending} onChange={(event) => switchOrder(event.target.value)} data-testid="select-shipment-order">
                <option value="">{ordersQuery.isLoading ? 'Siparişler yükleniyor…' : 'Sipariş seçin'}</option>
                {ordersQuery.data?.filter((item) => item.status !== 'cancelled' && item.remainingQuantity > 0).map((item) => <option key={item.id} value={item.id}>{item.orderNumber} · {item.customerName} · kalan {number(item.remainingQuantity)}</option>)}
              </select>
            </div>
            <div className="sw-field">
              <label>Müşteri</label>
              <div className="sw-order-detail"><UserRound className="sw-detail-icon" size={14} /><span>{activeOrder?.customerName ?? 'Sipariş seçildiğinde gösterilir'}</span></div>
            </div>
            <div className="sw-field">
              <label>Sevk hedefi</label>
              <div className="sw-order-detail"><Clock3 className="sw-detail-icon" size={14} /><span>{activeOrder ? `${activeOrder.orderNumber} · ${dateOnly(activeOrder.dueDate)}` : 'Sipariş seçin'}</span></div>
            </div>
          </div>
          {activeOrder ? <div className="sw-order-product" data-testid="shipment-order-summary">
            <div className="sw-product-desc">
              <span className="sw-product-tile"><Package size={15} /></span>
              <div className="sw-product-copy">
                <div className="sw-product-name">{pickedOrderCard?.name ?? activeOrder.productName}</div>
                <div className="sw-product-meta">{pickedOrderCard
                  ? `Stok kartı ${pickedOrderCard.code} · ${pickedOrderCard.mainUnit}`
                  : activeOrder.stockCardId
                    ? cardsQuery.isLoading ? 'Siparişin stok kartı yükleniyor…' : cardsUnavailable ? 'Siparişin stok kartı bilgisi alınamadı' : 'Siparişe bağlı stok kartı bulunamadı'
                    : 'Sipariş için stok kartı eşleştirmesi gerekli'}</div>
              </div>
            </div>
            <div className="sw-target-qty">
              <b>{number(activeOrder.quantity)} {pickedOrderCard?.mainUnit ?? 'adet'}</b>
              <span>Sipariş miktarı</span>
              <small>{number(orderRemaining ?? activeOrder.remainingQuantity)} kaldı · {number(activeOrder.shippedQuantity)} sevk edildi</small>
            </div>
            {!activeOrder.stockCardId ? <div className="sw-order-card-select">
              <label htmlFor="sw-order-stock-card">Stok kartı · gerekli</label>
              <select id="sw-order-stock-card" className="sw-select" value={stockCardId} disabled={draft.length > 0 || createShipment.isPending || cardsQuery.isLoading || cardsUnavailable || eligibleCards.length === 0} onChange={(event) => { setStockCardId(event.target.value); setAutoMatchedCardId(null); setDraft([]); }} data-testid="select-order-shipment-stock-card">
                <option value="">{cardsQuery.isLoading ? 'Stok kartları yükleniyor…' : cardsUnavailable ? 'Stok kartları alınamadı' : eligibleCards.length ? 'Stok kartı seçin' : 'Sevkiyata uygun kart yok'}</option>
                {eligibleCards.map((card) => <option key={card.id} value={card.id}>{card.code} · {card.name} · {card.mainUnit}</option>)}
              </select>
              <small>
                {cardsQuery.isLoading ? 'Stok kartları yükleniyor…' : cardsUnavailable ? 'Stok kartı listesi alınamadı; tekrar deneyin.' : cards.length === 0
                  ? <>Stok kartı yok. <Link href="/stock" className="underline">Stok / Depo bölümünden kart oluşturun.</Link></>
                  : matchingCards.length === 1 && matchingEligibleCards.length === 0
                    ? 'Ürün adı eşleşiyor, ancak lot/seri takibi açık olduğu için bu kart sevkiyatta kullanılamıyor.'
                    : eligibleCards.length === 0
                      ? 'Lot/seri takibi açık kartlar bu sevkiyat akışında henüz desteklenmiyor.'
                      : autoMatchedCardId === stockCardId
                        ? `Ürün adıyla tam eşleşen tek stok kartı (${pickedOrderCard?.code ?? ''}) seçildi; sevkiyat öncesi doğrulayın.`
                        : stockCardId
                          ? `Seçilen stok kartı ${pickedOrderCard?.code ?? ''}. Eski sipariş bağlantısı ilk sevkiyatla kaydedilir.`
                          : matchingCards.length > 1
                          ? 'Aynı ürün adına sahip birden fazla kart var; doğru stok kodunu listeden seçin.'
                          : matchingCards.length === 0
                            ? 'Ürün adıyla tam eşleşme bulunamadı; doğru stok kartını listeden seçin.'
                            : 'Eski siparişin ürün-stok bağlantısı ilk sevkiyatla kaydedilir.'}
              </small>
            </div> : null}
            {activeOrder.stockCardId && !cardsQuery.isLoading && !cardsUnavailable && !pickedOrderCard ? <div className="sw-feedback error" role="alert">
              <AlertCircle size={14} />
              <span>Siparişin bağlı stok kartı listede bulunamadı. Sevkiyattan önce sipariş kaydındaki bağlantıyı düzeltin. <Link href={`/orders/${activeOrder.id}`} className="underline font-semibold" data-testid="link-fix-order-stock-card">Siparişi düzenle</Link></span>
            </div> : null}
            {pickedOrderCard && !eligibleForShipment(pickedOrderCard) ? <div className="sw-feedback error" role="alert">
              <AlertCircle size={14} />
              <span>Siparişin bağlı kartında lot/seri takibi açık; bu sevkiyat akışında desteklenmiyor.{activeOrder.shippedQuantity > 0
                ? ' Siparişte sevkiyat başladığı için ürün bağlantısı değiştirilemez.'
                : <> Uygun bir kartla düzeltmek için <Link href={`/orders/${activeOrder.id}`} className="underline font-semibold" data-testid="link-edit-tracked-order-stock-card">siparişi düzenleyin.</Link></>}</span>
            </div> : null}
            {cardsUnavailable ? <div className="sw-feedback error" role="alert"><AlertCircle size={14} /><span>Stok kartları alınamadı. Bağlantıyı kontrol edip yeniden deneyin.</span><button type="button" className="sw-secondary-button" onClick={() => void cardsQuery.refetch()}>Tekrar dene</button></div> : null}
          </div> : null}
          {ordersQuery.isError ? <div className="sw-feedback error" role="alert"><AlertCircle size={14} /><span>Açık siparişler yüklenemedi. Sayfayı yenileyip tekrar deneyin.</span></div> : null}
        </> : <div className="sw-recipient-row">
          <div className="sw-field">
            <label htmlFor="sw-recipient">Alıcı / müşteri <span className="sw-required">*</span></label>
            <select id="sw-recipient" className="sw-select" value={recipientMode === 'manual' ? '__manual__' : accountId} disabled={createShipment.isPending} onChange={(event) => {
              if (event.target.value === '__manual__') { setRecipientMode('manual'); setAccountId(''); }
              else { setRecipientMode('account'); setAccountId(event.target.value); setRecipient(''); }
            }} data-testid="select-shipment-account">
              <option value="">Alıcı seçin</option>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.code ? `${account.code} · ` : ''}{account.name}</option>)}
              <option value="__manual__">Serbest alıcı adı gir</option>
            </select>
            {accountsQuery.isError ? <small className="sw-field-error">Cari hesaplar yüklenemedi.</small> : null}
          </div>
          {recipientMode === 'manual' ? <div className="sw-field">
            <label htmlFor="sw-manual-recipient">Serbest alıcı adı</label>
            <input id="sw-manual-recipient" className="sw-input" value={recipient} onChange={(event) => setRecipient(event.target.value)} placeholder="Teslim alacak kişi / kurum" disabled={createShipment.isPending} data-testid="input-shipment-recipient" />
          </div> : <div className="sw-inline-note"><Info size={14} /><span>Okutulan satırlar <strong>{customerName || 'seçilen alıcı'}</strong> adına irsaliye taslağına eklenir.</span></div>}
        </div>}
      </section>

      <section className="sw-delivery-strip" aria-label="Sevkiyat bilgileri">
        <div className="sw-field">
          <label htmlFor="sw-warehouse">Çıkış deposu <span className="sw-required">*</span></label>
          <select id="sw-warehouse" className="sw-select" value={warehouseId} onChange={(event) => { setWarehouseId(event.target.value); setDraft((current) => current.map((line) => ({ ...line, locationId: null }))); }} disabled={warehousesQuery.isLoading || createShipment.isPending} data-testid="select-shipment-warehouse">
            <option value="">{warehousesQuery.isLoading ? 'Depolar yükleniyor…' : 'Depo seçin'}</option>
            {warehousesQuery.data?.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}
          </select>
          {warehousesQuery.isError ? <small className="sw-field-error">Depolar yüklenemedi. Sayfayı yenileyin.</small> : null}
        </div>
        <div className="sw-field">
          <label htmlFor="sw-shipment-date">Sevkiyat tarihi</label>
          <input id="sw-shipment-date" className="sw-input" type="date" value={shipmentDate} onChange={(event) => setShipmentDate(event.target.value)} disabled={createShipment.isPending} data-testid="input-shipment-date" />
        </div>
        <details className="sw-notes">
          <summary><FileText size={14} /> Teslimat notu {notes.trim() ? <span className="sw-note-set">eklendi</span> : null}</summary>
          <textarea className="sw-input sw-notes-input" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Teslimat veya taşıma notu" rows={2} disabled={createShipment.isPending} data-testid="input-shipment-notes" />
        </details>
      </section>

      <div className="sw-work-grid">
        <section className="sw-scan-card" aria-labelledby="sw-scan-title">
          <div className="sw-scan-heading">
            <div><h2 id="sw-scan-title">Paket okutma</h2><p>Klavye okuyucu barkodu bu alana yazar ve Enter ile gönderir.</p></div>
            <span className="sw-scanner-pill"><span className="sw-live-dot" /> Klavye uyumlu</span>
          </div>
          <form onSubmit={(event) => { event.preventDefault(); submitBarcode(); }}>
            <label className="sw-field-label" htmlFor="sw-barcode">BARKOD / PAKET KODU</label>
            <div className="sw-scan-entry">
              <input ref={barcodeInputRef} id="sw-barcode" className="sw-input sw-scan-input" value={barcode} onChange={(event) => setBarcode(event.target.value)} placeholder="Paket barkodunu okutun veya yazın" autoComplete="off" disabled={!canScan || scan.isFetching || createShipment.isPending} data-testid="input-shipment-barcode" />
              <button className="sw-scan-button" type="submit" disabled={!canScan || !barcode.trim() || scan.isFetching || createShipment.isPending} data-testid="button-add-shipment-barcode"><ScanLine size={14} /> {scan.isFetching ? 'Doğrulanıyor' : 'Okut'}</button>
              <button className="sw-camera-button" type="button" aria-label={cameraOn ? 'Kamerayı kapat' : 'Kamera ile barkod tara'} title="Kamera ile tara" onClick={cameraOn ? stopCamera : () => void startCamera()} disabled={!canScan || cardsQuery.isLoading || createShipment.isPending} data-testid="button-toggle-shipment-camera"><Camera size={16} /></button>
            </div>
          </form>
          <p className="sw-scan-help"><Barcode size={13} /> Koli etiketi miktarı içerir. Stok kartı barkodu okutulursa paket miktarını ayrıca girin.</p>
          {notice ? <div className="sw-feedback success" role="status" aria-live="polite"><CheckCircle2 size={14} /><span>{notice}</span></div> : null}
          {error ? <div className="sw-feedback error" role="alert"><AlertCircle size={14} /><span>{error}</span><button type="button" onClick={() => setError('')} aria-label="Hatayı kapat">×</button></div> : null}
          {cameraError ? <div className="sw-feedback info" role="status"><Info size={14} /><span>{cameraError}</span></div> : null}
          {cameraOn ? <div className="sw-camera-panel" role="region" aria-label="Kamera ile barkod tarama"><video ref={videoRef} muted playsInline data-testid="video-shipment-scanner" /><span className="sw-camera-focus" /><button type="button" className="sw-camera-close" onClick={stopCamera}>Kamerayı kapat</button></div> : null}
          {quantityStepCard ? <div className="sw-quantity-step" role="region" aria-label="Stok kartı miktarı">
            <div className="sw-step-head"><AlertCircle size={15} /><span>Stok kartı barkodu — paket miktarı gerekli<small>{quantityStepCard.code} · {quantityStepCard.name}</small></span></div>
            <div className="sw-quantity-row">
              <div className="sw-field"><label htmlFor="sw-quantity">Paketteki miktar ({quantityStepCard.mainUnit})</label><input ref={quantityInputRef} id="sw-quantity" className="sw-input" type="number" min="0.0001" step="0.0001" value={quantity} onChange={(event) => setQuantity(event.target.value)} disabled={createShipment.isPending} data-testid="input-shipment-scan-quantity" /></div>
              <button type="button" className="sw-add-package" onClick={() => addProduct(quantityStepCard)} disabled={createShipment.isPending}><Check size={13} /> Kalemi taslağa ekle</button>
            </div>
          </div> : null}
          <div className="sw-code-note"><strong>Tercih edilen:</strong> Her fiziksel paketin kendi barkodunu okutun. Stok kartı barkodu tek başına paket miktarını tanımlamaz.</div>
        </section>

        <section className="sw-list-card" aria-labelledby="sw-list-title">
          <div className="sw-list-heading">
            <div><h2 id="sw-list-title">{mode === 'order' ? 'Okutulan paketler' : 'İrsaliye taslağı · okutulanlar'}</h2><p>{mode === 'order' ? 'Paketler seçili siparişe bağlı olarak kaydedilir.' : 'Bu liste seçilen alıcı adına hazırlanacak.'}</p></div>
            <span className="sw-count">{draft.length} satır</span>
          </div>
          <div className="sw-list-summary">
            <div className="sw-association">{activeOrder ? <>Sipariş bağlantısı: <b>{activeOrder.orderNumber}</b> · {activeOrder.customerName}</> : <>Alıcı: <b>{customerName || 'Henüz seçilmedi'}</b></>}</div>
            <div className="sw-qty-total">
              {activeOrder
                ? <><strong>{number(totalQuantity)} {pickedOrderCard?.mainUnit ?? draft[0]?.unit ?? ''}</strong><span className="sw-remaining"> · {number(orderRemaining ?? activeOrder.remainingQuantity)} kaldı</span></>
                : <><strong>{draft.length} satır</strong>{quantitySummary && <span>{quantitySummary}</span>}</>}
            </div>
          </div>
          {draft.length === 0 ? <div className="sw-empty"><div><span className="sw-empty-icon"><Barcode size={18} /></span><strong>Henüz paket okutulmadı</strong><span>İlk paket barkodunu okutun. Taslak burada görünür; stok henüz etkilenmez.</span></div></div> : <div className="sw-table-wrap">
            <table className="sw-package-table">
              <thead><tr><th>Paket kodu</th><th>Ürün</th><th>Bağlantı</th><th>Raf</th><th>Miktar</th><th><span className="sr-only">İşlem</span></th></tr></thead>
              <tbody>{draft.map((item) => <tr key={item.key} data-testid={`shipment-draft-line-${item.key}`}>
                <td><span className="sw-code" title={item.packageBarcode ?? item.stockCode}>{item.packageLabel ?? 'Stok kartı'}</span><small className="sw-barcode-id">{item.packageBarcode ? item.packageBarcode.slice(0, 12) : item.stockCode}</small></td>
                <td><div className="sw-product-cell"><span className="sw-row-mark"><Package size={13} /></span><span><strong>{item.stockName}</strong><small>{item.stockCode} · {item.source === 'package' ? 'paket barkodu' : 'miktar manuel'}</small></span></div></td>
                <td><span className="sw-row-assoc"><b>{activeOrder?.orderNumber ?? customerName ?? 'Alıcı seçilmedi'}</b>{activeOrder ? 'Siparişe bağlı' : 'İrsaliye taslağı'}</span></td>
                <td>
                  <select
                    className="sw-select"
                    value={item.locationId ?? ''}
                    onChange={(event) => setDraft((current) => current.map((line) => line.key === item.key ? { ...line, locationId: event.target.value || null } : line))}
                    disabled={createShipment.isPending || shipmentLocationsQuery.isLoading || shipmentLocationsQuery.isError}
                    aria-label={`${item.stockCode} çıkış rafı`}
                    data-testid={`select-shipment-line-location-${item.key}`}
                  >
                    <option value="">Rafı belirlenmemiş</option>
                    {(shipmentLocationsQuery.data ?? []).filter((location) => location.isActive === 'active').map((location) => (
                      <option key={location.id} value={location.id}>{location.code} · {location.name}</option>
                    ))}
                  </select>
                </td>
                <td><span className="sw-row-qty">{number(item.quantity)} {item.unit}</span></td>
                <td><button type="button" className="sw-remove" aria-label={`${item.packageLabel ?? item.stockCode} satırını taslaktan çıkar`} title="Taslak listesinden çıkar" onClick={() => removeLine(item.key)} disabled={createShipment.isPending} data-testid={`button-remove-shipment-line-${item.key}`}><Trash2 size={13} /></button></td>
              </tr>)}</tbody>
            </table>
          </div>}
          <div className="sw-list-footer">
            <div className="sw-stock-warning"><ShieldCheck size={15} /><span><strong>Taslak modu:</strong> Okutma stok hareketi oluşturmaz. Stok çıkışı sevkiyat onayında sunucuda kaydedilir.</span></div>
            <button type="button" className={`sw-primary-button ${mode === 'dispatch' ? 'dispatch' : ''}`} disabled={!validDraft || createShipment.isPending} onClick={() => { setConfirmOpen(true); setError(''); setConfirmError(''); }} data-testid="button-review-shipment"><CheckCircle2 size={14} /> {mode === 'order' ? 'Sevkiyatı tamamla' : 'İrsaliyeyi oluştur'}</button>
          </div>
          {!validDraft && draft.length > 0 ? <div className="sw-list-validation" role="status">Devam etmek için alıcı, depo, tarih ve gerekli stok kartı bağlantısını tamamlayın.</div> : null}
        </section>
      </div>

      {confirmOpen ? <div className="sw-confirm-backdrop">
        <section className="sw-confirm" role="dialog" aria-modal="true" aria-labelledby="shipment-confirm-title">
          <div className="sw-confirm-body">
            <div className="sw-confirm-copy"><AlertCircle size={17} /><span><strong id="shipment-confirm-title">{mode === 'order' ? 'Sevkiyat çıkışını onaylıyor musunuz?' : 'İrsaliyeyi oluşturup çıkışı onaylıyor musunuz?'}</strong>{activeOrder ? `${activeOrder.orderNumber} için ${number(totalQuantity)} ${pickedOrderCard?.mainUnit ?? draft[0]?.unit ?? ''} çıkışı.` : `${customerName} adına ${draft.length} satır (${quantitySummary}) için irsaliye.`} Bu işlem irsaliyeyi ve stok hareketlerini birlikte kaydeder.</span></div>
            {confirmError ? <div className="sw-feedback error sw-confirm-error" role="alert"><AlertCircle size={14} /><span>{confirmError}</span></div> : null}
          </div>
          <div className="sw-confirm-actions">
            <button type="button" className="sw-secondary-button" autoFocus onClick={() => { setConfirmOpen(false); setConfirmError(''); }} disabled={createShipment.isPending} data-testid="button-cancel-shipment-post">Vazgeç</button>
            <button type="button" className="sw-primary-button" onClick={submit} disabled={createShipment.isPending || !validDraft} data-testid="button-confirm-shipment-post"><Check size={13} /> {createShipment.isPending ? 'Kaydediliyor…' : 'Evet, çıkışı onayla'}</button>
          </div>
        </section>
      </div> : null}

      <section className="sw-history-card" aria-labelledby="sw-history-title">
        <div className="sw-history-heading"><div><h2 id="sw-history-title">Sevkiyat geçmişi</h2><p>Sunucuya kaydedilmiş sevk irsaliyeleri</p></div><span>{recent.length} kayıt</span></div>
        {history.isLoading ? <div className="sw-history-loading" aria-label="Sevkiyat geçmişi yükleniyor"><span /><span /><span /></div> : history.isError ? <div className="sw-history-error" role="alert"><span>Sevkiyat geçmişi alınamadı.</span><button type="button" className="sw-secondary-button" onClick={() => void history.refetch()}>Tekrar dene</button></div> : recent.length ? <div className="sw-table-wrap">
          <table className="sw-package-table sw-history-table">
            <thead><tr><th>İrsaliye no</th><th>Alıcı</th><th>Depo / tarih</th><th>Kalemler</th><th>Toplam miktar</th><th>Fatura</th><th>İşlem</th></tr></thead>
            <tbody>{recent.map((shipment) => {
              const warehouse = shipmentWarehouse(shipment);
              return <tr key={shipment.id} data-testid={`row-shipment-${shipment.id}`}>
                <td><strong className="sw-history-number">{shipment.shipmentNumber}</strong></td>
                <td>{shipment.customerName}</td>
                <td><span>{warehouse?.name ?? 'Depo'}</span><small className="sw-history-date">{dateOnly(shipment.shipmentDate)}</small></td>
                <td>{shipment.items.length} kalem</td>
                <td><strong>{shipmentQuantitySummary(shipment)}</strong></td>
                <td><ShipmentBillingBadge shipment={shipment} /></td>
                <td><div className="sw-history-actions">
                  <button type="button" className="sw-secondary-button" aria-expanded={selectedShipmentId === shipment.id} onClick={() => setSelectedShipmentId(shipment.id)} data-testid={`button-view-shipment-${shipment.id}`}>İncele</button>
                  <button type="button" className="sw-secondary-button" onClick={() => { setSelectedShipmentId(shipment.id); setPrintShipmentId(shipment.id); }} data-testid={`button-print-shipment-${shipment.id}`}>Yazdır</button>
                  {shipmentHasBillableQuantity(shipment) ? <Link href={`/invoices?shipmentId=${encodeURIComponent(shipment.id)}`} className="sw-secondary-button" data-testid={`link-invoice-shipment-${shipment.id}`}><FileText size={13} /> Faturalandır</Link> : null}
                </div></td>
              </tr>;
            })}</tbody>
          </table>
        </div> : <div className="sw-history-empty"><strong>Henüz sevkiyat yok</strong><span>Onaylanan sevkiyatlar burada görünür.</span></div>}
        {selectedShipment ? <section className="sw-history-detail" aria-labelledby="shipment-detail-title" data-testid="shipment-detail">
          <div className="sw-history-detail-heading">
            <div><h3 id="shipment-detail-title">{selectedShipment.shipmentNumber} · Sevkiyat ayrıntısı</h3><p>Kayıtlı sevkiyat bilgileri; geçmiş kaydı değiştirilmez.</p></div>
            <div className="sw-history-actions">
              <button type="button" className="sw-secondary-button" onClick={() => setPrintShipmentId(selectedShipment.id)} data-testid="button-print-selected-shipment"><FileText size={13} /> Yazdır</button>
              {shipmentHasBillableQuantity(selectedShipment) ? <Link href={`/invoices?shipmentId=${encodeURIComponent(selectedShipment.id)}`} className="sw-secondary-button" data-testid="link-invoice-selected-shipment">Faturalandır</Link> : null}
              <button type="button" className="sw-secondary-button" onClick={() => setSelectedShipmentId(null)}>Kapat</button>
            </div>
          </div>
          <dl className="sw-history-metadata">
            <div><dt>Alıcı</dt><dd>{selectedShipment.customerName}</dd></div>
            <div><dt>Depo</dt><dd>{shipmentWarehouse(selectedShipment)?.name ?? 'Depo bilgisi yok'}</dd></div>
            <div><dt>Tarih</dt><dd>{dateOnly(selectedShipment.shipmentDate)}</dd></div>
            <div><dt>Fatura durumu</dt><dd><ShipmentBillingBadge shipment={selectedShipment} /></dd></div>
            <div><dt>Sipariş</dt><dd>{selectedShipment.orderId ? ordersQuery.data?.find((item) => item.id === selectedShipment.orderId)?.orderNumber ?? 'Siparişli sevkiyat' : 'Siparişsiz sevkiyat'}</dd></div>
          </dl>
          {selectedShipment.notes ? <p className="sw-history-notes"><strong>Teslimat notu:</strong> {selectedShipment.notes}</p> : null}
          <div className="sw-table-wrap">
            <table className="sw-package-table">
              <thead><tr><th>Stok kodu</th><th>Ürün</th><th>Miktar</th><th>Birim</th></tr></thead>
              <tbody>{selectedShipment.items.map((item) => <tr key={item.id}>
                <td><strong>{item.stockCode}</strong></td>
                <td>{item.stockName}</td>
                <td>{preciseNumber(item.quantity)}</td>
                <td>{item.unit}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </section> : null}
      </section>
      {printShipment ? <article className="sw-print-sheet">
        <header className="sw-print-header">
          <div><strong>Üretim Yönetimi</strong><span>Sevkiyat kayıt çıktısı</span></div>
          <h1>{printShipment.shipmentNumber}</h1>
        </header>
        <dl className="sw-print-metadata">
          <div><dt>Alıcı</dt><dd>{printShipment.customerName}</dd></div>
          <div><dt>Sevkiyat tarihi</dt><dd>{dateOnly(printShipment.shipmentDate)}</dd></div>
          <div><dt>Çıkış deposu</dt><dd>{shipmentWarehouse(printShipment)?.name ?? 'Depo bilgisi yok'}</dd></div>
          <div><dt>Sipariş</dt><dd>{printShipment.orderId ? ordersQuery.data?.find((item) => item.id === printShipment.orderId)?.orderNumber ?? 'Siparişli sevkiyat' : 'Siparişsiz sevkiyat'}</dd></div>
        </dl>
        <table className="sw-print-table">
          <thead><tr><th>Stok kodu</th><th>Ürün</th><th>Miktar</th><th>Birim</th></tr></thead>
          <tbody>{printShipment.items.map((item) => <tr key={item.id}>
            <td>{item.stockCode}</td><td>{item.stockName}</td><td>{preciseNumber(item.quantity)}</td><td>{item.unit}</td>
          </tr>)}</tbody>
          <tfoot><tr><td colSpan={2}>Kalem: {printShipment.items.length}</td><td colSpan={2}>Toplam miktar: {shipmentQuantitySummary(printShipment)}</td></tr></tfoot>
        </table>
        {printShipment.notes ? <p className="sw-print-notes"><strong>Teslimat notu:</strong> {printShipment.notes}</p> : null}
        <footer className="sw-print-footer">Bu çıktı, uygulamada kayıtlı sevkiyat bilgilerinin görüntülenmesi içindir.</footer>
      </article> : null}
    </div>
  </div>;
}