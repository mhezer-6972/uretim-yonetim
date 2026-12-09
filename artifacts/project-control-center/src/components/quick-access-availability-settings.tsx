import { useId } from 'react';
import { BookOpen, Check, CircleHelp, FileText, Receipt, ShieldCheck } from 'lucide-react';
import type { ProjectAdminSettings } from '@workspace/api-client-react';

type Props = {
  hiddenKeys: ProjectAdminSettings['hiddenQuickAccessKeys'];
  onChange: (keys: ProjectAdminSettings['hiddenQuickAccessKeys']) => void;
};

type QuickKey = ProjectAdminSettings['hiddenQuickAccessKeys'][number];
const groups: Array<{ title: string; description: string; icon: typeof ShieldCheck; items: Array<{ key: QuickKey; label: string; description: string }> }> = [
  { title: 'Kalite yönetimi', description: 'Kalite Kontrol Merkezi kısayolları', icon: ShieldCheck, items: [
    { key: 'quality-home', label: 'Kalite Kontrol Merkezi', description: 'Kalite iş alanının ana görünümü' },
    { key: 'quality-plans', label: 'Kontrol planları', description: 'Ürün ve süreç kontrol planları' },
    { key: 'quality-inspections', label: 'Muayeneler', description: 'Kalite muayenesi kayıtları' },
    { key: 'quality-issues', label: 'Uygunsuzluklar', description: 'Kalite sorunları ve takip adımları' },
    { key: 'quality-reports', label: 'Kalite raporları', description: 'Kalite performans raporları' },
  ] },
  { title: 'Muhasebe ve belgeler', description: 'Muhasebe Paneli ve belge kısayolları', icon: Receipt, items: [
    { key: 'accounting-home', label: 'Muhasebe Paneli', description: 'Muhasebe iş alanının ana görünümü' },
    { key: 'accounting-sales-invoices', label: 'Satış faturaları', description: 'Satış faturası listesi ve işlemleri' },
    { key: 'accounting-sales-delivery-notes', label: 'Satış irsaliyeleri', description: 'Satış sevk belgeleri' },
    { key: 'accounting-electronic-documents', label: 'E-belgeler', description: 'Elektronik belge taslakları ve durumları' },
    { key: 'accounting-purchase-invoices', label: 'Alış faturaları', description: 'Alış faturası kayıtları' },
    { key: 'accounting-purchase-delivery-notes', label: 'Alış irsaliyeleri', description: 'Tedarikçi sevk belgeleri' },
    { key: 'accounting-goods-receipts', label: 'Mal kabuller', description: 'Depoya alınan malların kayıtları' },
    { key: 'accounting-partners', label: 'Müşteri ve tedarikçiler', description: 'Cari hesap kartları' },
    { key: 'accounting-chart-of-accounts', label: 'Hesap planı', description: 'Muhasebe hesapları' },
    { key: 'accounting-cash-bank', label: 'Kasa ve banka', description: 'Kasa, banka ve tanım ekranları' },
    { key: 'accounting-posting-rules', label: 'Muhasebe kuralları', description: 'Belge kayıtlandırma kuralları' },
    { key: 'accounting-vouchers', label: 'Muhasebe fişleri', description: 'Muhasebe fişi kayıtları' },
  ] },
];

export function QuickAccessAvailabilitySettings({ hiddenKeys, onChange }: Props) {
  const id = useId();
  const hidden = new Set<QuickKey>(hiddenKeys);
  const toggle = (key: QuickKey, visible: boolean) => {
    const next = visible ? hiddenKeys.filter((item) => item !== key) : [...hiddenKeys.filter((item) => item !== key), key];
    onChange(next);
  };

  return <section className="pc-quick-access-settings" aria-labelledby={`${id}-title`} data-testid="settings-quick-access-availability">
    <header className="pc-card-head">
      <div><div className="pc-card-title" id={`${id}-title`}>Hızlı erişim görünürlüğü</div>
        <div className="pc-card-sub">Çalışma alanları arasında gösterilecek kısayolları belirleyin. Gizleme yalnızca görünürlüğü etkiler; kullanıcı yetkilerini değiştirmez.</div></div>
      <span className="pc-pill" data-testid="text-quick-access-visible-count">{groups.flatMap((group) => group.items).filter((item) => !hidden.has(item.key)).length} / 17 görünür</span>
    </header>
    <div className="pc-quick-access-groups">
      {groups.map(({ title, description, icon: Icon, items }, groupIndex) => <fieldset className="pc-quick-access-group" key={title} data-testid={`quick-access-group-${groupIndex}`}>
        <legend><span className="pc-quick-access-group-icon"><Icon size={16} /></span><span><strong>{title}</strong><small>{description}</small></span></legend>
        <div className="pc-quick-access-items">
          {items.map(({ key, label, description: detail }, index) => {
            const visible = !hidden.has(key);
            const inputId = `${id}-${key}`;
            const GroupIcon = groupIndex === 0 ? BookOpen : index < 4 ? FileText : CircleHelp;
            return <label className="pc-quick-access-item" htmlFor={inputId} key={key} data-testid={`quick-access-setting-${key}`}>
              <span className="pc-quick-access-item-icon"><GroupIcon size={14} /></span>
              <span className="pc-quick-access-item-copy"><strong>{label}</strong><small>{detail}</small></span>
              <span className={`pc-quick-access-switch ${visible ? 'is-visible' : ''}`} aria-hidden="true">{visible ? <Check size={12} /> : null}</span>
              <input id={inputId} type="checkbox" checked={visible} onChange={(event) => toggle(key, event.target.checked)}
                aria-label={`${label} kısayolunu ${visible ? 'gizle' : 'göster'}`} data-testid={`toggle-quick-access-${key}`} />
            </label>;
          })}
        </div>
      </fieldset>)}
    </div>
  </section>;
}
