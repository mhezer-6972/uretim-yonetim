import {
  DashboardPreferencesButton,
  DashboardSortableSection,
  useDashboardPreferences,
} from '@/components/dashboard-layout-preferences';

export { DashboardSortableSection };

export const dashboardWidgets = [
  { id: 'active-orders', label: 'Aktif sipariş kartı', group: 'Özet kartları', area: 'commercial' },
  { id: 'overdue-orders-count', label: 'Geciken sipariş kartı', group: 'Özet kartları', area: 'commercial' },
  { id: 'active-work-orders', label: 'Açık iş emri kartı', group: 'Özet kartları', area: 'workOrders' },
  { id: 'completed-month', label: 'Bu ay tamamlanan kartı', group: 'Özet kartları', area: 'workOrders' },
  { id: 'overdue-orders', label: 'Geciken siparişler listesi', group: 'Ayrıntılı paneller', area: 'commercial' },
  { id: 'stock-alerts', label: 'Minimum seviyedeki stoklar', group: 'Ayrıntılı paneller', area: 'stock' },
  { id: 'weekly-production', label: 'Haftalık üretim grafiği', group: 'Ayrıntılı paneller', area: 'workOrders' },
  { id: 'recent-activity', label: 'Son hareketler', group: 'Ayrıntılı paneller', area: 'workOrders' },
  { id: 'open-work-orders', label: 'Açık iş emirleri listesi', group: 'Ayrıntılı paneller', area: 'workOrders' },
] as const;

export const dashboardSections = [
  { id: 'summary-metrics', label: 'Operasyon özeti' },
  { id: 'overdue-orders', label: 'Öncelikli takip' },
  { id: 'stock-alerts', label: 'Minimum seviyedeki stoklar' },
  { id: 'weekly-production', label: 'Haftalık üretim' },
  { id: 'recent-activity', label: 'Son hareketler' },
  { id: 'open-work-orders', label: 'Açık iş emirleri' },
] as const;

export type DashboardWidgetId = (typeof dashboardWidgets)[number]['id'];

const storageKey = (userId: string) => `dashboard-widgets:v1:${userId}`;

export function useDashboardWidgetPreferences() {
  return useDashboardPreferences({
    storageKey,
    widgets: dashboardWidgets,
    sections: dashboardSections,
  });
}

export function DashboardWidgetPreferencesButton({
  enabledIds,
  orderIds,
  allowedWidgets,
  ready,
  storageWarning,
  onSave,
}: {
  enabledIds: string[];
  orderIds: string[];
  allowedWidgets: typeof dashboardWidgets[number][];
  ready: boolean;
  storageWarning: boolean;
  onSave: (enabledIds: string[], orderIds: string[]) => void;
}) {
  return <DashboardPreferencesButton
    widgets={allowedWidgets}
    sections={dashboardSections}
    enabledIds={enabledIds}
    orderIds={orderIds}
    ready={ready}
    storageWarning={storageWarning}
    onSave={onSave}
  />;
}
