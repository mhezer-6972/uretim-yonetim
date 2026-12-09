import type { EmployeeMenuPermissionOverrides, ProductionMenuKey } from "@workspace/db";
import type { ProductionRole } from "./productionAccess";

export type ProductionMenuAction = "view" | "edit";

export const optionalEmployeeMenus: ReadonlySet<ProductionMenuKey> = new Set([
  "quality",
  "shipments",
  "accounting",
]);
const menuKeys = [
  "dashboard",
  "orders",
  "planning",
  "workOrders",
  "operations",
  "quality",
  "shipments",
  "recipes",
  "mrpRecipes",
  "definitions",
  "accounts",
  "stock",
  "invoices",
  "organization",
  "reports",
  "accounting",
  "settings",
] as const satisfies readonly ProductionMenuKey[];

const roleCapabilities: Record<
  ProductionRole,
  Record<ProductionMenuKey, Record<ProductionMenuAction, boolean>>
> = {
  admin: {
    dashboard: { view: true, edit: true },
    orders: { view: true, edit: true },
    planning: { view: true, edit: true },
    workOrders: { view: true, edit: true },
    operations: { view: true, edit: true },
    quality: { view: true, edit: true },
    shipments: { view: true, edit: true },
    recipes: { view: true, edit: true },
    mrpRecipes: { view: true, edit: true },
    definitions: { view: true, edit: true },
    accounts: { view: true, edit: true },
    stock: { view: true, edit: true },
    invoices: { view: true, edit: true },
    organization: { view: true, edit: true },
    reports: { view: true, edit: true },
    accounting: { view: true, edit: true },
    settings: { view: true, edit: true },
  },
  planner: {
    dashboard: { view: true, edit: false },
    orders: { view: false, edit: false },
    planning: { view: true, edit: true },
    workOrders: { view: true, edit: true },
    operations: { view: true, edit: false },
    quality: { view: false, edit: false },
    shipments: { view: false, edit: false },
    recipes: { view: true, edit: false },
    mrpRecipes: { view: true, edit: false },
    definitions: { view: false, edit: false },
    accounts: { view: false, edit: false },
    stock: { view: true, edit: false },
    invoices: { view: false, edit: false },
    organization: { view: false, edit: false },
    reports: { view: false, edit: false },
    accounting: { view: false, edit: false },
    settings: { view: false, edit: false },
  },
  operator: {
    dashboard: { view: true, edit: false },
    orders: { view: false, edit: false },
    planning: { view: false, edit: false },
    workOrders: { view: true, edit: false },
    operations: { view: true, edit: true },
    quality: { view: false, edit: false },
    shipments: { view: false, edit: false },
    recipes: { view: false, edit: false },
    mrpRecipes: { view: false, edit: false },
    definitions: { view: false, edit: false },
    accounts: { view: false, edit: false },
    stock: { view: true, edit: false },
    invoices: { view: false, edit: false },
    organization: { view: false, edit: false },
    reports: { view: false, edit: false },
    accounting: { view: false, edit: false },
    settings: { view: false, edit: false },
  },
  viewer: {
    dashboard: { view: true, edit: false },
    orders: { view: false, edit: false },
    planning: { view: false, edit: false },
    workOrders: { view: true, edit: false },
    operations: { view: true, edit: false },
    quality: { view: false, edit: false },
    shipments: { view: false, edit: false },
    recipes: { view: false, edit: false },
    mrpRecipes: { view: false, edit: false },
    definitions: { view: false, edit: false },
    accounts: { view: false, edit: false },
    stock: { view: true, edit: false },
    invoices: { view: false, edit: false },
    organization: { view: false, edit: false },
    reports: { view: false, edit: false },
    accounting: { view: false, edit: false },
    settings: { view: false, edit: false },
  },
};

export function canEmployeeAccessMenu(
  role: ProductionRole,
  overrides: EmployeeMenuPermissionOverrides | null | undefined,
  menu: ProductionMenuKey,
  action: ProductionMenuAction,
): boolean {
  const hasCompleteMatrix = menuKeys.every(
    (key) =>
      typeof overrides?.[key]?.view === "boolean" &&
      typeof overrides?.[key]?.edit === "boolean",
  );
  if (hasCompleteMatrix && overrides) {
    const view = overrides[menu]?.view === true;
    return action === "view" ? view : view && overrides[menu]?.edit === true;
  }

  const menuOverride = overrides?.[menu];
  const baseline = roleCapabilities[role][menu][action];
  if (baseline) {
    if (menuOverride?.[action] === false) return false;
    return action !== "edit" || menuOverride?.view !== false;
  }
  if (!optionalEmployeeMenus.has(menu) || menuOverride?.[action] !== true) return false;
  return action !== "edit" || menuOverride.view === true;
}