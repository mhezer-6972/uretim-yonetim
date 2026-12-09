import type { OrganizationContext } from '@workspace/api-client-react';

type StockAction = 'view' | 'edit';
type MenuPermission = { view?: boolean; edit?: boolean };
type MenuPermissions = Record<string, MenuPermission | undefined>;

export function canAccessStock(
  context: OrganizationContext | undefined,
  action: StockAction,
): boolean {
  if (!context) return false;
  if (context.isOwner) return true;

  const permissions = context.employee?.menuPermissions as MenuPermissions | null | undefined;
  const stock = permissions?.stock;
  if (stock?.view === false || (action === 'edit' && stock?.edit === false)) return false;
  if (stock?.view === true) return action === 'view' || stock.edit === true;

  const role = context.employee?.role ?? 'viewer';
  if (action === 'view') return ['admin', 'planner', 'operator', 'viewer'].includes(role);
  return ['admin', 'operator'].includes(role);
}
