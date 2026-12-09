import { useEffect, useMemo, useState } from 'react';
import { Activity, Boxes, ClipboardCheck, RefreshCw, Search, Warehouse } from 'lucide-react';
import {
  getGetProjectAdminInventoryQueryKey,
  getGetProjectAdminOverviewQueryKey,
  useGetProjectAdminInventory,
  useGetProjectAdminOverview,
} from '@workspace/api-client-react';
import type {
  ProjectAdminInventoryBalance,
  ProjectAdminInventoryReport,
} from '@workspace/api-client-react';

type Environment = 'test' | 'live';
type KindFilter = 'all' | 'raw_material' | 'semi_finished' | 'finished' | 'consumable' | 'uncategorized';

const kindLabels: Record<Exclude<KindFilter, 'all' | 'uncategorized'>, string> = {
  raw_material: 'İlk madde ve malzeme',
  semi_finished: 'Yarı mamül',
  finished: 'Mamül',
  consumable: 'Sarf malzeme',
};

function kindLabel(kind: string | null): string {
  if (!kind) return 'Sınıflandırılmamış';
  return kindLabels[kind as keyof typeof kindLabels] ?? 'Diğer';
}

function numberFormat(value: number): string {
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 4 }).format(value);
}

function moneyFormat(value: number): string {
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    maximumFractionDigits: 2,
  }).format(value);
}

function environmentLabel(environment: Environment): string {
  return environment === 'live' ? 'Canlı' : 'Test';
}

function reportErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'status' in error && error.status === 503) {
    return 'Seçilen veritabanı ortamı kullanılamıyor. Ortam durumunu kontrol edin.';
  }
  return 'Stok ve sayım raporu alınamadı. Bağlantıyı kontrol edip yeniden deneyin.';
}

function MetricCard({ icon: Icon, label, value, note }: {
  icon: typeof Boxes;
  label: string;
  value: string;
  note: string;
}) {
  return <div className="pc-metric">
    <div className="pc-metric-head"><span className="pc-metric-icon"><Icon size={16} /></span>{label}</div>
    <div className="pc-metric-value">{value}</div>
    <div className="pc-metric-note">{note}</div>
  </div>;
}

function LoadingReport() {
  return <div className="pc-card" aria-label="Rapor yükleniyor" data-testid="state-inventory-loading">
    <div className="pc-skeleton" /><div className="pc-skeleton" /><div className="pc-skeleton" />
  </div>;
}

function BalanceMatrix({ report, balances, warehouses }: {
  report: ProjectAdminInventoryReport;
  balances: ProjectAdminInventoryBalance[];
  warehouses: ProjectAdminInventoryReport['warehouses'];
}) {
  const grouped = useMemo(() => {
    const byCard = new Map<string, {
      card: ProjectAdminInventoryBalance;
      byWarehouse: Map<string, ProjectAdminInventoryBalance>;
    }>();
    for (const balance of balances) {
      const row = byCard.get(balance.stockCardId) ?? {
        card: balance,
        byWarehouse: new Map<string, ProjectAdminInventoryBalance>(),
      };
      row.byWarehouse.set(balance.warehouseId, balance);
      byCard.set(balance.stockCardId, row);
    }
    return [...byCard.values()].sort((a, b) =>
      a.card.stockCode.localeCompare(b.card.stockCode, 'tr-TR'));
  }, [balances]);

  if (!grouped.length) {
    return <div className="pc-empty" data-testid="state-inventory-empty">
      <div><strong>Bu filtrelerde stok bakiyesi yok</strong>Ortam, şirket veya depo filtresini değiştirebilir ya da sayım sonrasında yeniden kontrol edebilirsiniz.</div>
    </div>;
  }

  return <div className="pc-table-wrap">
    <table className="pc-table" data-testid="table-inventory-balances">
      <thead><tr>
        <th>Stok kartı</th><th>Ürün grubu</th>
        {warehouses.map((warehouse) => <th key={warehouse.id}>{warehouse.code}<div className="pc-inline-note">{warehouse.name}</div></th>)}
        <th>Depolar toplamı · maliyet</th>
      </tr></thead>
      <tbody>{grouped.map(({ card, byWarehouse }) => {
        const totals = [...byWarehouse.values()];
        const totalValue = totals.reduce((sum, balance) => sum + balance.inventoryValue, 0);
        const hasEstimate = totals.some((balance) => balance.valuationIsEstimated);
        return <tr key={card.stockCardId} data-testid={`row-inventory-card-${card.stockCardId}`}>
          <td><strong>{card.stockCode}</strong><div className="pc-inline-note">{card.stockName}</div><small>{card.mainUnit}</small></td>
          <td><span className="pc-pill">{kindLabel(card.productKind)}</span></td>
          {warehouses.map((warehouse) => {
            const balance = byWarehouse.get(warehouse.id);
            return <td key={warehouse.id} data-testid={`cell-inventory-${card.stockCardId}-${warehouse.id}`}>
              <strong>{numberFormat(balance?.quantity ?? 0)} {card.mainUnit}</strong>
              <div className="pc-inline-note">Stok değeri · {moneyFormat(balance?.inventoryValue ?? 0)}</div>
              <div className="pc-inline-note">Ort. FIFO birim maliyeti · {balance?.averageUnitCost === null || !balance ? '—' : moneyFormat(balance.averageUnitCost)}</div>
              {balance?.valuationIsEstimated ? <small className="pc-inventory-estimate">Tahmini değer</small> : null}
            </td>;
          })}
          <td><strong>{moneyFormat(totalValue)}</strong>{hasEstimate ? <div className="pc-inventory-estimate">İçinde tahmini açılış maliyeti var</div> : null}</td>
        </tr>;
      })}</tbody>
    </table>
    <p className="pc-inventory-footnote">Miktarlar aynı stok kartının ana birimiyle gösterilir. Farklı stok kartlarının adetleri birbirine eklenmez. Maliyet, kalan FIFO katmanlarından hesaplanır; geçmişi bulunmayan açılış bakiyeleri tahmini olarak işaretlenir.</p>
  </div>;
}

export default function InventoryReportPage() {
  const overview = useGetProjectAdminOverview({
    query: { queryKey: getGetProjectAdminOverviewQueryKey(), refetchOnWindowFocus: true },
  });
  const [environment, setEnvironment] = useState<Environment>('test');
  const [companyId, setCompanyId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [search, setSearch] = useState('');

  const companies = overview.data?.companies.filter((company) => company.environment === environment) ?? [];
  const environmentAvailable = overview.data?.environments.find((item) => item.environment === environment)?.available ?? false;

  useEffect(() => {
    if (!overview.data) return;
    const active = overview.data.activeEnvironment as Environment;
    if (environment === 'test' && !companies.some((company) => company.id === companyId) &&
      !overview.data.companies.some((company) => company.environment === 'test')) {
      setEnvironment(active);
      return;
    }
    if (!companies.some((company) => company.id === companyId)) {
      setCompanyId(companies[0]?.id ?? '');
      setWarehouseId('');
    }
  }, [overview.data, environment, companyId, companies]);

  const inventory = useGetProjectAdminInventory(
    { environment, companyId },
    { query: {
      queryKey: getGetProjectAdminInventoryQueryKey({ environment, companyId }),
      enabled: Boolean(companyId) && environmentAvailable,
      refetchOnWindowFocus: true,
    } },
  );
  const report = inventory.data;
  const availableWarehouses = report?.warehouses.filter((warehouse) =>
    !warehouseId || warehouse.id === warehouseId) ?? [];
  const searchTerm = search.trim().toLocaleLowerCase('tr-TR');
  const visibleBalances = (report?.balances ?? []).filter((balance) =>
    (kindFilter === 'all' ||
      (kindFilter === 'uncategorized' ? !balance.productKind : balance.productKind === kindFilter)) &&
    (!searchTerm || `${balance.stockCode} ${balance.stockName}`.toLocaleLowerCase('tr-TR').includes(searchTerm)) &&
    (!warehouseId || balance.warehouseId === warehouseId));
  const visibleCardCount = new Set(visibleBalances.map((balance) => balance.stockCardId)).size;
  const totalInventoryValue = visibleBalances.reduce((total, balance) => total + balance.inventoryValue, 0);
  const estimatedBalanceCount = visibleBalances.filter((balance) => balance.valuationIsEstimated).length;
  const recentCountVarianceLines = (report?.counts ?? []).reduce((total, count) =>
    total + count.items.filter((item) => item.variance !== 0).length, 0);

  const categoryStats = useMemo(() => {
    const kinds: KindFilter[] = ['raw_material', 'semi_finished', 'finished', 'consumable', 'uncategorized'];
    return kinds.map((kind) => {
      const rows = (report?.balances ?? []).filter((balance) =>
        kind === 'uncategorized' ? !balance.productKind : balance.productKind === kind);
      return {
        kind,
        cardCount: new Set(rows.map((row) => row.stockCardId)).size,
        positionCount: rows.length,
        value: rows.reduce((total, row) => total + row.inventoryValue, 0),
      };
    });
  }, [report?.balances]);

  if (overview.isLoading) return <>
    <div className="pc-heading"><div><div className="pc-eyebrow">Stok ve sayım analizi</div><h1>Depo stok karşılaştırması</h1><p>Şirket ve ortam verileri yükleniyor.</p></div></div>
    <LoadingReport />
  </>;
  if (overview.isError || !overview.data) return <>
    <div className="pc-heading"><div><div className="pc-eyebrow">Stok ve sayım analizi</div><h1>Depo stok karşılaştırması</h1><p>Proje ortamlarından şirket listesi alınamadı.</p></div></div>
    <div className="pc-card"><div className="pc-error" role="alert"><Activity size={20} /><p>Şirket ve ortam bilgileri yüklenemedi.</p><button className="pc-button" onClick={() => void overview.refetch()}><RefreshCw size={13} /> Yeniden dene</button></div></div>
  </>;

  return <section>
    <div className="pc-heading">
      <div><div className="pc-eyebrow">Stok ve sayım analizi</div>
        <h1>Depo stok karşılaştırması</h1>
        <p>Seçili şirketin stok kodlarını depolar arasında; miktar, FIFO maliyeti ve son sayım farklarıyla inceleyin.</p></div>
      {report ? <span className="pc-pill"><Activity size={13} /> Güncellendi {new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(report.generatedAt))}</span> : null}
    </div>

    <div className="pc-card pc-inventory-filters">
      <label>Ortam
        <select className="pc-select" value={environment} onChange={(event) => {
          setEnvironment(event.target.value as Environment);
          setCompanyId('');
          setWarehouseId('');
        }} data-testid="select-inventory-environment">
          <option value="test">Test</option><option value="live">Canlı</option>
        </select>
      </label>
      <label>Şirket
        <select className="pc-select" value={companyId} onChange={(event) => {
          setCompanyId(event.target.value);
          setWarehouseId('');
        }} disabled={!companies.length} data-testid="select-inventory-company">
          <option value="">Şirket seçin</option>
          {companies.map((company) => <option key={company.id} value={company.id}>{company.code} · {company.name}</option>)}
        </select>
      </label>
      <label>Ürün grubu
        <select className="pc-select" value={kindFilter} onChange={(event) => setKindFilter(event.target.value as KindFilter)} data-testid="select-inventory-kind">
          <option value="all">Tüm gruplar</option>
          <option value="raw_material">İlk madde ve malzeme</option>
          <option value="semi_finished">Yarı mamül</option>
          <option value="finished">Mamül</option>
          <option value="consumable">Sarf malzeme</option>
          <option value="uncategorized">Sınıflandırılmamış</option>
        </select>
      </label>
      <label>Depo
        <select className="pc-select" value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)} disabled={!report?.warehouses.length} data-testid="select-inventory-warehouse">
          <option value="">Tüm depolar</option>
          {(report?.warehouses ?? []).map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.name}</option>)}
        </select>
      </label>
      <label className="pc-inventory-search">Stok kartı ara
        <span className="pc-search"><Search size={14} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Kod veya ürün adı" data-testid="input-inventory-search" /></span>
      </label>
    </div>

    {overview.data.environments.find((item) => item.environment === environment)?.available === false ?
      <div className="pc-empty" role="status"><div><strong>{environmentLabel(environment)} ortamı kullanılamıyor</strong>{overview.data.environments.find((item) => item.environment === environment)?.unavailableReason}</div></div> :
      !companies.length ? <div className="pc-empty" data-testid="state-inventory-no-company"><div><strong>Bu ortamda şirket kaydı yok</strong>Diğer ortamı seçerek devam edebilirsiniz.</div></div> :
        inventory.isLoading ? <LoadingReport /> :
          inventory.isError || !report ? <div className="pc-card"><div className="pc-error" role="alert"><Activity size={20} /><p>{reportErrorMessage(inventory.error)}</p><button className="pc-button" onClick={() => void inventory.refetch()}><RefreshCw size={13} /> Yeniden dene</button></div></div> :
            <>
              <div className="pc-metrics">
                <MetricCard icon={Boxes} label="Stok kartı" value={numberFormat(visibleCardCount)} note="Filtrelerde bakiyesi bulunan kart" />
                <MetricCard icon={Warehouse} label="Depo-kart konumu" value={numberFormat(visibleBalances.length)} note="Stok bulunan depo eşleşmesi" />
                <MetricCard icon={Activity} label="Stok maliyet değeri" value={moneyFormat(totalInventoryValue)} note={estimatedBalanceCount ? `${estimatedBalanceCount} bakiyede tahmini açılış maliyeti var` : 'FIFO kalan maliyet katmanları'} />
                <MetricCard icon={ClipboardCheck} label="Son sayım kayıtları" value={numberFormat(report.counts.length)} note={`${recentCountVarianceLines} fark bulunan satır · son 30 kayıt`} />
              </div>

              <section className="pc-card pc-inventory-category-card">
                <div className="pc-card-head"><div><div className="pc-card-title">Ürün grubu özeti</div><div className="pc-card-sub">Maliyetler gruba göre toplanır; ölçü birimleri farklı ürünlerin adetleri birleştirilmez.</div></div></div>
                <div className="pc-inventory-category-grid">
                  {categoryStats.map((item) => <div className="pc-submetric" key={item.kind} data-testid={`inventory-category-${item.kind}`}>
                    <span>{item.kind === 'uncategorized' ? 'Sınıflandırılmamış' : kindLabel(item.kind)}</span>
                    <strong>{moneyFormat(item.value)}</strong>
                    <small>{item.cardCount} kart · {item.positionCount} depo-kart konumu</small>
                  </div>)}
                </div>
              </section>

              <section className="pc-card pc-inventory-section">
                <div className="pc-card-head"><div><div className="pc-card-title">Depolar arası stok ve maliyet</div><div className="pc-card-sub">{report.companyCode} · {report.companyName} · {environmentLabel(report.environment)} ortamı</div></div><span className="pc-pill">{visibleCardCount} stok kodu</span></div>
                <BalanceMatrix report={report} balances={visibleBalances} warehouses={availableWarehouses} />
              </section>

              <section className="pc-card pc-inventory-section">
                <div className="pc-card-head"><div><div className="pc-card-title">Son stok sayımları</div><div className="pc-card-sub">Son 30 sayım başlığı; detaylarda sistem miktarı, sayılan miktar ve fark satır bazında gösterilir.</div></div><span className="pc-pill">{report.counts.length} kayıt</span></div>
                {report.counts.length ? <div className="pc-inventory-counts">
                  {report.counts.map((count) => {
                    const varianceCount = count.items.filter((item) => item.variance !== 0).length;
                    return <details key={count.id} className="pc-inventory-count" data-testid={`row-project-stock-count-${count.id}`}>
                      <summary>
                        <span><strong>{count.warehouseCode} · {count.warehouseName}</strong><small>{count.locationName} · {count.countDate}</small></span>
                        <span>{count.items.length} satır · {varianceCount} fark</span>
                      </summary>
                      {count.notes ? <p className="pc-inventory-count-note">{count.notes}</p> : null}
                      <div className="pc-table-wrap"><table className="pc-table">
                        <thead><tr><th>Stok kodu / ürün</th><th>Grup</th><th>Sistem</th><th>Sayılan</th><th>Fark</th><th>Maliyet etkisi</th></tr></thead>
                        <tbody>{count.items.map((item, index) => <tr key={`${item.stockCode}-${index}`}>
                          <td><strong>{item.stockCode}</strong><div className="pc-inline-note">{item.stockName}</div></td>
                          <td>{kindLabel(item.productKind)}</td>
                          <td>{numberFormat(item.systemQuantity)} {item.mainUnit}</td>
                          <td>{numberFormat(item.countedQuantity)} {item.mainUnit}</td>
                          <td className={item.variance < 0 ? 'pc-inventory-negative' : item.variance > 0 ? 'pc-inventory-positive' : ''}>
                            {item.variance > 0 ? '+' : ''}{numberFormat(item.variance)} {item.mainUnit}
                          </td>
                          <td className={item.inventoryCostImpact === null ? '' : item.inventoryCostImpact < 0 ? 'pc-inventory-negative' : 'pc-inventory-positive'}>
                            {item.inventoryCostImpact === null ? '—' : `${item.inventoryCostImpact > 0 ? '+' : ''}${moneyFormat(item.inventoryCostImpact)}`}
                          </td>
                        </tr>)}</tbody>
                      </table></div>
                    </details>;
                  })}
                </div> : <div className="pc-empty"><div><strong>Henüz sayım kaydı yok</strong>Bu şirket ve ortam için tamamlanan stok sayımları burada görünecek.</div></div>}
              </section>
            </>}
  </section>;
}
