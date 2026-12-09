export type EmployeeRole = "admin" | "planner" | "operator" | "viewer";
export type EmployeeMenuKey =
  | "dashboard"
  | "orders"
  | "planning"
  | "workOrders"
  | "operations"
  | "quality"
  | "shipments"
  | "recipes"
  | "mrpRecipes"
  | "definitions"
  | "accounts"
  | "stock"
  | "invoices"
  | "organization"
  | "reports"
  | "accounting"
  | "settings";
export type EmployeeMenuAction = "view" | "edit";
export type EmployeeMenuPermissionOverrides = Partial<
  Record<EmployeeMenuKey, { view?: boolean; edit?: boolean }>
>;
export type EmployeeMenuPermissionMatrix = Record<
  EmployeeMenuKey,
  { view: boolean; edit: boolean }
>;

const roleCapabilities: Record<
  EmployeeRole,
  Record<EmployeeMenuKey, Record<EmployeeMenuAction, boolean>>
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

export const optionalEmployeeMenus = new Set<EmployeeMenuKey>(["quality", "shipments", "accounting"]);

export function canConfigureEmployeeMenu(
  _role: EmployeeRole,
  _menu: EmployeeMenuKey,
  _action: EmployeeMenuAction,
): boolean {
  return true;
}

export function getEmployeeMenuSettingValue(
  role: EmployeeRole,
  overrides: EmployeeMenuPermissionOverrides | null | undefined,
  menu: EmployeeMenuKey,
  action: EmployeeMenuAction,
): boolean {
  return overrides?.[menu]?.[action] ?? roleCapabilities[role][menu][action];
}

export function materializeEmployeeMenuPermissions(
  role: EmployeeRole,
  overrides: EmployeeMenuPermissionOverrides | null | undefined,
): EmployeeMenuPermissionMatrix {
  const matrix = {} as EmployeeMenuPermissionMatrix;
  for (const menu of Object.keys(roleCapabilities[role]) as EmployeeMenuKey[]) {
    const view = getEmployeeMenuSettingValue(role, overrides, menu, "view");
    matrix[menu] = {
      view,
      edit: view && getEmployeeMenuSettingValue(role, overrides, menu, "edit"),
    };
  }
  return matrix;
}

function hasCompleteMenuPermissionMatrix(
  overrides: EmployeeMenuPermissionOverrides | null | undefined,
): overrides is EmployeeMenuPermissionMatrix {
  return (Object.keys(roleCapabilities.admin) as EmployeeMenuKey[]).every(
    (menu) =>
      typeof overrides?.[menu]?.view === "boolean" &&
      typeof overrides?.[menu]?.edit === "boolean",
  );
}

export function canEmployeeAccessMenu(
  role: EmployeeRole,
  overrides: EmployeeMenuPermissionOverrides | null | undefined,
  menu: EmployeeMenuKey,
  action: EmployeeMenuAction,
): boolean {
  if (hasCompleteMenuPermissionMatrix(overrides)) {
    const view = overrides[menu].view;
    return action === "view" ? view : view && overrides[menu].edit;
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

export function employeeHomePath(
  employee?: {
    role: EmployeeRole;
    menuPermissions?: EmployeeMenuPermissionOverrides | null;
  } | null,
): string {
  if (!employee) return "/organization";
  const homeOptions: [EmployeeMenuKey, string][] = [
    ["dashboard", "/dashboard"],
    ["workOrders", "/work-orders"],
    ["operations", "/operations"],
    ["planning", "/planning"],
    ["shipments", "/shipments"],
    ["quality", "/quality"],
    ["stock", "/stock"],
    ["recipes", "/recipes"],
    ["mrpRecipes", "/mrp-recipes"],
    ["orders", "/orders"],
    ["accounts", "/accounts"],
    ["invoices", "/invoices"],
    ["organization", "/organization"],
    ["reports", "/reports"],
    ["settings", "/settings"],
    ["definitions", "/definitions"],
  ];
  for (const [menu, path] of homeOptions) {
    if (canEmployeeAccessMenu(employee.role, employee.menuPermissions, menu, "view")) {
      return path;
    }
  }
  return "/work-orders";
}