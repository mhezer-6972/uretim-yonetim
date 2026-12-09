import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle, Barcode, Boxes, Camera, Check, CheckCircle2,
  ClipboardCheck, ClipboardList, Clock3, Factory, FileText, Info, Package,
  PackageCheck, ScanLine, ShieldCheck, Trash2, Truck, UserRound,
} from 'lucide-react';
import './_group.css';

type Mode = 'order' | 'dispatch';
type StockKind = 'Mamul' | 'Yarı mamul' | 'İlk madde / malzeme';
type PackageData = {
  code: string;
  product: string;
  sku: string;
  quantity: number;
  unit: string;
  category: StockKind;
  kind: 'package' | 'stock';
};
type PackageItem = PackageData & {
  id: number;
  association: string;
  associationType: 'Sipariş' | 'İrsaliye';
};

const orders = [
  {
    id: 'SIP-2026-00418',
    customer: 'Örnek Otomotiv A.Ş.',
    customerCode: 'CR-0047',
    target: 'FARO.01.003-B',
    sku: 'FARO.01.003-B',
    category: 'Mamul',
    quantity: 12,
    unit: 'adet',
    due: 'Bugün · 16:30',
  },
  {
    id: 'SIP-2026-00426',
    customer: 'Örnek Otomotiv A.Ş.',
    customerCode: 'CR-0121',
    target: '20182.130.02.1000.010',
    sku: '20182.130.02.1000.010',
    category: 'Yarı mamul',
    quantity: 8,
    unit: 'M2',
    due: 'Yarın · 10:00',
  },
  {
    id: 'SIP-2026-00431',
    customer: 'Örnek Tedarik A.Ş.',
    customerCode: 'CR-0089',
    target: '82100.080.080.1000.00',
    sku: '82100.080.080.1000.00',
    category: 'İlk madde / malzeme',
    quantity: 50,
    unit: 'birim',
    due: '18 Haz · 14:00',
  },
];

const seedPackages: PackageItem[] = [
  { id: 101, code: 'PKG-2606-0184', product: 'FARO.01.003-B', sku: 'FARO.01.003-B', quantity: 2, unit: 'adet', category: 'Mamul', kind: 'package', association: 'SIP-2026-00418', associationType: 'Sipariş' },
  { id: 102, code: 'PKG-2606-0185', product: 'FARO.01.003-B', sku: 'FARO.01.003-B', quantity: 2, unit: 'adet', category: 'Mamul', kind: 'package', association: 'SIP-2026-00418', associationType: 'Sipariş' },
];

const packageCatalog: Record<string, PackageData> = {
  'PKG-2606-0184': { code: 'PKG-2606-0184', product: 'FARO.01.003-B', sku: 'FARO.01.003-B', quantity: 2, unit: 'adet', category: 'Mamul', kind: 'package' },
  'PKG-2606-0185': { code: 'PKG-2606-0185', product: 'FARO.01.003-B', sku: 'FARO.01.003-B', quantity: 2, unit: 'adet', category: 'Mamul', kind: 'package' },
  'PKG-2606-0186': { code: 'PKG-2606-0186', product: 'FARO.01.003-B', sku: 'FARO.01.003-B', quantity: 2, unit: 'adet', category: 'Mamul', kind: 'package' },
  'PKG-2606-0187': { code: 'PKG-2606-0187', product: '20182.130.02.1000.010', sku: '20182.130.02.1000.010', quantity: 1, unit: 'M2', category: 'Yarı mamul', kind: 'package' },
  'PKG-2606-0188': { code: 'PKG-2606-0188', product: '82100.080.080.1000.00', sku: '82100.080.080.1000.00', quantity: 1, unit: 'birim', category: 'İlk madde / malzeme', kind: 'package' },
  'STK-20182.130.02.1000.010': { code: 'STK-20182.130.02.1000.010', product: '20182.130.02.1000.010', sku: '20182.130.02.1000.010', quantity: 0, unit: 'M2', category: 'Yarı mamul', kind: 'stock' },
  'STK-82100.080.080.1000.00': { code: 'STK-82100.080.080.1000.00', product: '82100.080.080.1000.00', sku: '82100.080.080.1000.00', quantity: 0, unit: 'birim', category: 'İlk madde / malzeme', kind: 'stock' },
};
const demoCodeBySku: Record<string, string> = {
  'FARO.01.003-B': 'PKG-2606-0186',
  '20182.130.02.1000.010': 'PKG-2606-0187',
  '82100.080.080.1000.00': 'PKG-2606-0188',
};

type Feedback = { type: 'success' | 'error' | 'info'; text: string } | null;

function formatShipmentQuantity(value: number) {
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 4 }).format(value);
}

export function ShipmentWorkspace() {
  const [mode, setMode] = useState<Mode>('order');
  const [orderId, setOrderId] = useState(orders[0].id);
  const [recipient, setRecipient] = useState('');
  const [orderPackagesByOrder, setOrderPackagesByOrder] = useState<Record<string, PackageItem[]>>({
    [orders[0].id]: seedPackages,
  });
  const [dispatchPackages, setDispatchPackages] = useState<PackageItem[]>([]);
  const [scanValue, setScanValue] = useState('');
  const [feedback, setFeedback] = useState<Feedback>({
    type: 'info',
    text: 'Başlangıç listesinde 2 paket var. Yeni paket kodunu okutabilir veya demo paketini ekleyebilirsiniz.',
  });
  const [cameraOpen, setCameraOpen] = useState(false);
  const [quantityStep, setQuantityStep] = useState<Omit<PackageData, 'quantity'> | null>(null);
  const [quantity, setQuantity] = useState('1');
  const [confirming, setConfirming] = useState(false);
  const [completed, setCompleted] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);
  const order = orders.find((item) => item.id === orderId) ?? orders[0];
  const packages = mode === 'order' ? (orderPackagesByOrder[orderId] ?? []) : dispatchPackages;
  const totalQuantity = useMemo(() => packages.reduce((sum, item) => sum + item.quantity, 0), [packages]);
  const quantitySummary = useMemo(() => {
    const totals = new Map<string, number>();
    packages.forEach((item) => totals.set(item.unit, (totals.get(item.unit) ?? 0) + item.quantity));
    return Array.from(totals, ([unit, amount]) => `${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 4 }).format(amount)} ${unit}`).join(' · ');
  }, [packages]);
  const targetQuantity = mode === 'order' ? order.quantity : null;
  const overTarget = targetQuantity !== null && totalQuantity > targetQuantity;
  const remaining = targetQuantity === null ? null : Math.max(targetQuantity - totalQuantity, 0);
  const isPartialOrderShipment = mode === 'order' && remaining !== null && remaining > 0;
  const completionLabel = mode === 'order'
    ? isPartialOrderShipment ? 'Kısmi sevkiyatı kaydet' : 'Sipariş sevkiyatını tamamla'
    : 'İrsaliyeyi oluştur';
  const confirmationTitle = mode === 'order'
    ? isPartialOrderShipment ? 'Kısmi sevkiyatı onaylıyor musunuz?' : 'Sipariş sevkiyatını tamamlıyor musunuz?'
    : 'İrsaliyeyi oluşturup çıkışı onaylıyor musunuz?';
  const confirmationDetail = mode === 'order'
    ? isPartialOrderShipment
      ? `${order.id} için ${formatShipmentQuantity(totalQuantity)} / ${formatShipmentQuantity(order.quantity)} ${order.unit} sevk edilecek; ${formatShipmentQuantity(remaining ?? 0)} ${order.unit} kalacak. Gerçek stok kaydı oluşturulmaz.`
      : `${order.id} siparişinin tamamı (${formatShipmentQuantity(order.quantity)} ${order.unit}) için çıkış önizlemesi. Gerçek stok kaydı oluşturulmaz.`
    : `${recipient} adına ${packages.length} paket (${quantitySummary}) için irsaliye önizlemesi. Gerçek irsaliye veya stok kaydı oluşturulmaz.`;
  const confirmationActionLabel = mode === 'order'
    ? isPartialOrderShipment ? 'Kısmi sevkiyatı onayla' : 'Sipariş sevkiyatını tamamla'
    : 'Evet, çıkışı onayla';
  const completionMessage = mode === 'order'
    ? isPartialOrderShipment
      ? `${order.id} için kısmi sevkiyat önizlemesi tamamlandı; siparişte ${formatShipmentQuantity(remaining ?? 0)} ${order.unit} kaldı. Gerçek stok çıkışı oluşturulmadı.`
      : `${order.id} siparişinin sevkiyat önizlemesi tamamlandı. Gerçek stok çıkışı oluşturulmadı.`
    : `${recipient} adına irsaliye önizlemesi tamamlandı. Gerçek kayıt oluşturulmadı.`;
  const canScan = mode === 'order' ? Boolean(orderId) : Boolean(recipient.trim());
  const recipientChoices = ['Örnek Otomotiv A.Ş.', 'Örnek Tedarik A.Ş.'];
  const demoCode = mode === 'order' ? (demoCodeBySku[order.sku] ?? 'PKG-2606-0186') : 'PKG-2606-0186';
  const done = completed;

  function updateModePackages(updater: (current: PackageItem[]) => PackageItem[]) {
    if (mode === 'order') {
      setOrderPackagesByOrder((current) => ({
        ...current,
        [orderId]: updater(current[orderId] ?? []),
      }));
    }
    else setDispatchPackages(updater);
  }

  function appendPackage(item: PackageData) {
    const allDraftPackages = [...Object.values(orderPackagesByOrder).flat(), ...dispatchPackages];
    if (item.kind === 'package' && allDraftPackages.some((entry) => entry.kind === 'package' && entry.code === item.code)) {
      setFeedback({ type: 'error', text: `${item.code} zaten bu sevkiyat listesinde. Aynı paket ikinci kez eklenmedi.` });
      setScanValue('');
      setQuantityStep(null);
      scanRef.current?.focus();
      return;
    }
    if (mode === 'order' && totalQuantity + item.quantity > order.quantity) {
      setFeedback({ type: 'error', text: `${item.sku} paketi sipariş hedefini aşar. Paket eklenmedi.` });
      setScanValue('');
      setQuantityStep(null);
      scanRef.current?.focus();
      return;
    }
    const association = mode === 'order' ? order.id : recipient;
    const associationType = mode === 'order' ? 'Sipariş' : 'İrsaliye';
    updateModePackages((current) => [{ ...item, association, associationType, id: Date.now() }, ...current]);
    setFeedback({
      type: 'success',
      text: `${item.code} eklendi · ${mode === 'order' ? order.id : 'İrsaliye taslağı'} ile ilişkilendirildi.`,
    });
    setScanValue('');
    setQuantityStep(null);
    setQuantity('1');
    scanRef.current?.focus();
  }

  function processCode(rawCode: string) {
    const code = rawCode.trim().toLocaleUpperCase('tr-TR');
    if (!code) {
      setFeedback({ type: 'error', text: 'Okutmak için bir barkod girin.' });
      return;
    }
    if (!canScan) {
      setFeedback({ type: 'error', text: mode === 'order' ? 'Önce bir müşteri siparişi seçin.' : 'Taramadan önce alıcı bilgisini seçin.' });
      return;
    }
    const found = packageCatalog[code];
    if (!found) {
      setFeedback({ type: 'error', text: `${code} tanınmadı. Paket barkodunu veya tanımlı stok kartı barkodunu kontrol edin.` });
      return;
    }
    if (found.kind === 'package') {
      const allDraftPackages = [...Object.values(orderPackagesByOrder).flat(), ...dispatchPackages];
      if (allDraftPackages.some((item) => item.kind === 'package' && item.code === code)) {
        setFeedback({ type: 'error', text: `${code} zaten başka bir sevkiyat taslağında. Tekrarlı okutma engellendi.` });
        setScanValue('');
        scanRef.current?.focus();
        return;
      }
    }
    if (mode === 'order' && found.sku !== order.sku) {
      setFeedback({ type: 'error', text: `${found.sku} bu siparişte beklenen ürün değil (${order.sku}). Paket eklenmedi.` });
      setScanValue('');
      scanRef.current?.focus();
      return;
    }
    if (found.kind === 'stock') {
      setQuantityStep(found);
      setQuantity('1');
      setScanValue('');
      setFeedback({ type: 'info', text: `${found.sku} stok kartı bulundu. Bu barkod paketi tanımlamaz; bu paketteki miktarı girerek devam edin.` });
      return;
    }
    appendPackage(found);
  }

  function submitScan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    processCode(scanValue);
  }

  function addStockPackage() {
    if (!quantityStep) return;
    const amount = Number(quantity);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFeedback({ type: 'error', text: 'Paket miktarı sıfırdan büyük olmalıdır.' });
      return;
    }
    if (mode === 'order' && totalQuantity + amount > order.quantity) {
      setFeedback({ type: 'error', text: `${amount} ${quantityStep.unit} sipariş hedefini aşar. Miktarı kontrol edin.` });
      return;
    }
    appendPackage({ ...quantityStep, quantity: amount });
  }

  function switchMode(nextMode: Mode) {
    if (nextMode === mode) return;
    setMode(nextMode);
    setConfirming(false);
    setCompleted(false);
    setFeedback({
      type: 'info',
      text: nextMode === 'order'
        ? 'Sipariş bağlantısı etkin. Siparişi seçili tutarak paketleri okutun.'
        : 'Siparişsiz sevkiyat: alıcıyı seçin, ardından paketleri irsaliye taslağına ekleyin.',
    });
    setQuantityStep(null);
  }

  function removePackage(id: number) {
    updateModePackages((current) => current.filter((item) => item.id !== id));
    setFeedback({ type: 'info', text: 'Paket taslak listesinden çıkarıldı. Stok hareketi oluşmadı.' });
  }

  function completeShipment() {
    setCompleted(true);
    setConfirming(false);
    setFeedback(null);
  }

  return (
    <div className="shipment-workspace">
      <div className="sw-shell">
        <aside className="sw-sidebar" aria-label="Ana menü">
          <div className="sw-brand">
            <span className="sw-brand-mark">Ey</span>
            <span className="sw-brand-text">Üretim Yönetimi</span>
          </div>
          <div className="sw-user">
            <span className="sw-avatar">SK</span>
            <div><div className="sw-user-name">Sezen Koç</div><div className="sw-user-role">Yönetici</div></div>
          </div>
          <nav aria-label="Çalışma alanları">
            <div className="sw-nav-group">
              <p className="sw-nav-title">Genel</p>
              <div className="sw-nav-item"><Factory size={15} /><span>Dashboard</span></div>
            </div>
            <div className="sw-nav-group">
              <p className="sw-nav-title">Üretim</p>
              <div className="sw-nav-item"><ClipboardList size={15} /><span>Siparişler</span></div>
              <div className="sw-nav-item"><Clock3 size={15} /><span>Planlama / MRP</span></div>
              <div className="sw-nav-item"><Factory size={15} /><span>İş Emirleri</span></div>
              <div className="sw-nav-item"><ShieldCheck size={15} /><span>Kalite Kontrol</span></div>
              <div className="sw-nav-item active" aria-current="page"><Truck size={15} /><span>Sevkiyat</span></div>
              <div className="sw-nav-item"><PackageCheck size={15} /><span>Reçeteler</span></div>
            </div>
            <div className="sw-nav-group">
              <p className="sw-nav-title">Ticari</p>
              <div className="sw-nav-item"><UserRound size={15} /><span>Cari Hesaplar</span></div>
              <div className="sw-nav-item"><Boxes size={15} /><span>Stok / Depo</span></div>
              <div className="sw-nav-item"><FileText size={15} /><span>Fatura</span></div>
            </div>
          </nav>
          <div className="sw-side-bottom"><span className="sw-live-dot" /> SİSTEMLER ÇALIŞIYOR<br /><span style={{ paddingLeft: 12 }}>v2.1.16</span></div>
        </aside>

        <main className="sw-main">
          <header className="sw-topbar">
            <div className="sw-crumb"><strong>Üretim Yönetimi</strong><span> / </span>Sevkiyat</div>
            <div className="sw-top-right"><span><span className="sw-live-dot" /> Sistemler çalışıyor</span><span className="sw-top-user"><span className="sw-avatar">SK</span><span>Sezen Koç</span></span></div>
          </header>

          <div className="sw-content">
            <div className="sw-page-head">
              <div>
                <div className="sw-eyebrow">DEPO · SEVKİYAT HAZIRLIĞI</div>
                <h1>Sevkiyat çalışma alanı</h1>
                <p>Paketleri okutun, doğru alıcıyla eşleştirin ve çıkışı güvenle tamamlayın.</p>
              </div>
              <div className="sw-head-status"><CheckCircle2 size={14} /> Okutma alanı hazır</div>
            </div>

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
                  <p className="sw-card-caption">{mode === 'order' ? 'Paket taraması, seçili siparişle anında ilişkilendirilir.' : 'Sipariş olmadan sevk edilecek ürünler için alıcı zorunludur.'}</p>
                </div>
              </div>
              {mode === 'order' ? (
                <>
                  <div className="sw-order-select-row">
                    <div className="sw-field">
                      <label htmlFor="sw-order">Açık müşteri siparişi</label>
                      <select id="sw-order" className="sw-select" value={orderId} onChange={(event) => { setOrderId(event.target.value); setFeedback({ type: 'info', text: 'Sipariş değiştirildi. Bundan sonra okutulan paketler yeni siparişle ilişkilendirilecek.' }); }} disabled={done}>
                        {orders.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.customer}</option>)}
                      </select>
                    </div>
                    <div className="sw-field">
                      <label>Müşteri</label>
                      <div className="sw-order-detail"><UserRound className="sw-detail-icon" size={14} /><span>{order.customer} <span style={{ color: '#92a1a9' }}>· {order.customerCode}</span></span></div>
                    </div>
                    <div className="sw-field">
                      <label>Sevk hedefi</label>
                      <div className="sw-order-detail"><Clock3 className="sw-detail-icon" size={14} /><span>{order.id}<span style={{ color: '#95a1a7' }}> · </span>{order.due}</span></div>
                    </div>
                  </div>
                  <div className="sw-order-product">
                    <div className="sw-product-desc">
                      <span className="sw-product-tile"><Package size={15} /></span>
                      <div><div className="sw-product-name">{order.target}</div><div className="sw-product-meta">Stok kartı {order.sku} · {order.category} · Siparişin hedef ürünü</div></div>
                    </div>
                    <div className="sw-target-qty"><b>{order.quantity} {order.unit}</b><span>Sipariş miktarı</span></div>
                  </div>
                </>
              ) : (
                <div className="sw-recipient-row">
                  <div className="sw-field">
                    <label htmlFor="sw-recipient">Alıcı / müşteri <span style={{ color: '#b7554e' }}>*</span></label>
                    <select id="sw-recipient" className="sw-select" value={recipient} onChange={(event) => { setRecipient(event.target.value); setFeedback(event.target.value ? { type: 'info', text: `${event.target.value} alıcısı için irsaliye taslağı hazırlanacak.` } : null); }} disabled={done}>
                      <option value="">Alıcı seçin</option>
                      {recipientChoices.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </div>
                  <div className="sw-inline-note"><Info size={14} /><span>Okutulan her satır <strong>{recipient || 'seçilen alıcı'}</strong> adına irsaliye taslağına eklenir.</span></div>
                </div>
              )}
            </section>

            <div className="sw-work-grid">
              <section className="sw-scan-card" aria-labelledby="sw-scan-title">
                <div className="sw-scan-heading">
                  <div><h2 id="sw-scan-title">Paket okutma</h2><p>Okuma alanı klavye-wedge okuyucularla uyumludur.</p></div>
                  <span className="sw-scanner-pill"><span className="sw-live-dot" /> Klavye uyumlu</span>
                </div>
                <form onSubmit={submitScan}>
                  <label className="sw-eyebrow" htmlFor="sw-barcode" style={{ display: 'block', margin: '13px 0 0', color: '#708595', fontSize: 8 }}>BARKOD / PAKET KODU</label>
                  <div className="sw-scan-entry">
                    <input
                      ref={scanRef}
                      id="sw-barcode"
                      className="sw-input"
                      value={scanValue}
                      onChange={(event) => setScanValue(event.target.value)}
                      placeholder="Paket barkodunu okutun veya yazın"
                      aria-label="Paket barkodu"
                      autoComplete="off"
                      disabled={!canScan || done}
                    />
                    <button className="sw-scan-button" type="submit" aria-label="Barkodu okut"><ScanLine size={14} /> Okut</button>
                    <button className="sw-camera-button" type="button" aria-label={cameraOpen ? 'Kamera taramasını kapat' : 'Kamera ile barkod tara'} title="Kamera ile tara" onClick={() => { setCameraOpen((open) => !open); setFeedback({ type: 'info', text: cameraOpen ? 'Kamera tarama görünümü kapatıldı.' : 'Simülasyon açık: örnek paketi seçerek kamera okumasını canlandırın.' }); }} disabled={!canScan || done}><Camera size={16} /></button>
                  </div>
                </form>
                <p className="sw-scan-help"><Barcode size={13} /> Fiziksel okuyucu kodu bu alana yazar ve Enter ile gönderir. Önce siparişi veya alıcıyı seçin.</p>

                {feedback && <div className={`sw-feedback ${feedback.type}`} role="status" aria-live="polite">
                  {feedback.type === 'error' ? <AlertCircle size={14} /> : feedback.type === 'success' ? <CheckCircle2 size={14} /> : <Info size={14} />}
                  <span>{feedback.text}</span>
                </div>}

                {cameraOpen && (
                  <div className="sw-camera-panel" role="region" aria-label="Simüle kamera tarayıcısı">
                    <span className="sw-camera-focus" />
                    <div className="sw-camera-content">
                      <Camera size={21} />
                      <strong>Kamera tarama simülasyonu</strong>
                      <small>Gerçek kamera izni kullanılmaz. Örnek kodu okutmayı deneyin.</small>
                      <div className="sw-camera-controls">
                        <button type="button" onClick={() => { setCameraOpen(false); processCode(demoCode); }}>Örnek paketi tara · {demoCode.slice(-4)}</button>
                        <button type="button" onClick={() => setCameraOpen(false)}>Kapat</button>
                      </div>
                    </div>
                  </div>
                )}

                {quantityStep && !done && (
                  <div className="sw-quantity-step" role="region" aria-label="Paket miktarı">
                    <div className="sw-step-head"><AlertCircle size={15} /><span>Stok kartı barkodu — paket miktarı gerekli<small>{quantityStep.product} · {quantityStep.sku}</small></span></div>
                    <div className="sw-quantity-row">
                      <div className="sw-field"><label htmlFor="sw-quantity">Paketteki miktar ({quantityStep.unit})</label><input id="sw-quantity" className="sw-input" type="number" min="0.0001" step="0.0001" value={quantity} onChange={(event) => setQuantity(event.target.value)} /></div>
                      <button type="button" className="sw-add-package" onClick={addStockPackage}><Check size={13} /> Pakete ekle</button>
                    </div>
                  </div>
                )}

                <div className="sw-scan-divider">Hızlı demo</div>
                <button className="sw-demo-btn" type="button" onClick={() => processCode(demoCode)} disabled={!canScan || done}>
                  Örnek paket kodunu okut
                  <span className="sw-demo-code">{demoCode} · {order.sku}</span>
                </button>
                <div className="sw-code-note"><strong>Tercih edilen:</strong> Her fiziksel pakete özel barkod (PKG-...) okutun. Yalnızca stok kartı kodu miktarı tanımlamaz; paket miktarını ayrıca girmeniz gerekir.</div>
              </section>

              <section className="sw-list-card" aria-labelledby="sw-list-title">
                <div className="sw-list-heading">
                  <div><h2 id="sw-list-title">{mode === 'order' ? 'Okutulan paketler' : 'İrsaliye taslağı · okutulanlar'}</h2><p>{mode === 'order' ? 'Her paket seçili siparişe bağlı olarak kaydedilir.' : 'Bu liste alıcı adına düzenlenecek taslak irsaliye içeriğidir.'}</p></div>
                  <span className="sw-count">{packages.length} paket</span>
                </div>
                <div className="sw-list-summary">
                  <div className="sw-association">{mode === 'order' ? <>Sipariş bağlantısı: <b>{order.id}</b> · {order.customer}</> : <>Alıcı: <b>{recipient || 'Henüz seçilmedi'}</b></>}</div>
                  <div className="sw-qty-total">
                    {mode === 'order'
                      ? <><strong>{totalQuantity} {order.unit}</strong>{remaining !== null && <span style={{ color: '#8999a2', fontSize: 9 }}> · {remaining} kaldı</span>}</>
                      : <><strong>{packages.length} paket</strong>{quantitySummary && <span>{quantitySummary}</span>}</>}
                  </div>
                </div>
                {packages.length === 0 ? (
                  <div className="sw-empty"><div><span className="sw-empty-icon"><Barcode size={18} /></span><strong>Henüz paket okutulmadı</strong><span>İlk paket barkodunu okutun. Taslak liste burada görünecek; stok henüz etkilenmez.</span></div></div>
                ) : (
                  <div className="sw-table-wrap">
                    <table className="sw-package-table">
                      <thead><tr><th>Paket kodu</th><th>Ürün</th><th>Bağlantı</th><th>Miktar</th><th><span className="sr-only">İşlem</span></th></tr></thead>
                      <tbody>{packages.map((item) => (
                        <tr key={item.id}>
                          <td><span className="sw-code">{item.code}</span></td>
                          <td><div className="sw-product-cell"><span className="sw-row-mark"><Package size={13} /></span><span><strong>{item.product}</strong><small>{item.sku} · {item.category}{item.kind === 'stock' ? ' · miktar manuel' : ' · paket barkodu'}</small></span></div></td>
                          <td><span className="sw-row-assoc"><b>{item.association}</b>{item.associationType === 'Sipariş' ? 'Siparişe bağlı' : 'İrsaliye taslağı'}</span></td>
                          <td><span className="sw-row-qty">{item.quantity} {item.unit}</span></td>
                          <td><button type="button" className="sw-remove" aria-label={`${item.code} paketini listeden çıkar`} title="Taslak listesinden çıkar" onClick={() => removePackage(item.id)} disabled={done}><Trash2 size={13} /></button></td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
                <div className="sw-list-footer">
                <div className="sw-stock-warning"><ShieldCheck size={15} /><span><strong>Önizleme modu:</strong> Okutma, kamera, irsaliye ve stok hareketi simüledir; bu taslak gerçek kayıt oluşturmaz.</span></div>
                  <button type="button" className={`sw-primary-button ${mode === 'dispatch' ? 'dispatch' : ''}`} disabled={packages.length === 0 || (mode === 'dispatch' && !recipient) || done || overTarget} onClick={() => { setConfirming(true); setFeedback(null); }}>
                    <CheckCircle2 size={14} /> {completionLabel}
                  </button>
                </div>
                {overTarget && <div className="sw-feedback error" role="alert" style={{ margin: '0 14px 13px' }}><AlertCircle size={14} /><span>Toplam miktar sipariş hedefini aşıyor. Tamamlamadan önce paket listesini düzeltin.</span></div>}
              </section>
            </div>

            {confirming && !done && (
              <div className="sw-confirm" role="alert">
                <div className="sw-confirm-copy"><AlertCircle size={17} /><span><strong>{confirmationTitle}</strong>{confirmationDetail}</span></div>
                <div className="sw-confirm-actions"><button type="button" className="sw-secondary-button" onClick={() => setConfirming(false)}>Vazgeç</button><button type="button" className="sw-primary-button" onClick={completeShipment}><Check size={13} /> {confirmationActionLabel}</button></div>
              </div>
            )}
            {done && (
              <div className="sw-complete-banner" role="status"><CheckCircle2 size={16} /> {completionMessage}</div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}