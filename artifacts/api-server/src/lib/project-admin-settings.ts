import {
  GetProjectAdminSettingsResponse,
  type ProjectAdminSettings,
} from "@workspace/api-zod";

export const PROJECT_NAVIGATION_KEYS = [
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
  "accounting",
  "organization",
  "reports",
  "settings",
] as const;

export const ACCOUNTING_NAVIGATION_KEYS = [
  "accountingOverview",
  "accountingSalesInvoices",
  "accountingSalesDeliveryNotes",
  "accountingElectronicDocuments",
  "accountingPurchaseInvoices",
  "accountingPurchaseDeliveryNotes",
  "accountingGoodsReceipts",
  "accountingPartners",
  "accountingChartOfAccounts",
  "accountingCashBank",
  "accountingPostingRules",
  "accountingVouchers",
] as const;

const PROJECT_NAVIGATION_KEY_SET = new Set<string>(PROJECT_NAVIGATION_KEYS);
const ACCOUNTING_NAVIGATION_KEY_SET = new Set<string>(ACCOUNTING_NAVIGATION_KEYS);
export const QUICK_ACCESS_KEYS = [
  "quality-home",
  "quality-plans",
  "quality-inspections",
  "quality-issues",
  "quality-reports",
  "accounting-home",
  "accounting-sales-invoices",
  "accounting-sales-delivery-notes",
  "accounting-electronic-documents",
  "accounting-purchase-invoices",
  "accounting-purchase-delivery-notes",
  "accounting-goods-receipts",
  "accounting-partners",
  "accounting-chart-of-accounts",
  "accounting-cash-bank",
  "accounting-posting-rules",
  "accounting-vouchers",
] as const;
const QUICK_ACCESS_KEY_SET = new Set<string>(QUICK_ACCESS_KEYS);
const ICON_NAMES = new Set([
  "LayoutDashboard",
  "ClipboardList",
  "CalendarDays",
  "Factory",
  "Workflow",
  "ShieldCheck",
  "Truck",
  "PackageCheck",
  "Settings2",
  "UsersRound",
  "Boxes",
  "FileText",
  "Building2",
  "FileBarChart",
  "BookOpen",
]);

export const DEFAULT_PROJECT_ADMIN_SETTINGS: ProjectAdminSettings = {
  navigationOrder: [...PROJECT_NAVIGATION_KEYS],
  hiddenMenus: [],
  accountingNavigationOrder: [...ACCOUNTING_NAVIGATION_KEYS],
  hiddenAccountingMenus: [],
  hiddenQuickAccessKeys: [],
  iconOverrides: {},
  density: "comfortable",
  contentWidth: "wide",
};

export function isProjectAdminMenuKey(value: string): boolean {
  return PROJECT_NAVIGATION_KEY_SET.has(value) || ACCOUNTING_NAVIGATION_KEY_SET.has(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function completeOrder<T extends string>(value: unknown, validKeys: readonly T[]): T[] {
  const allowed = new Set<string>(validKeys);
  const ordered = Array.isArray(value)
    ? [...new Set(value.filter((key): key is T => typeof key === "string" && allowed.has(key)))]
    : [];
  for (const key of validKeys) {
    if (ordered.includes(key)) continue;
    const nextDefaultKey = validKeys
      .slice(validKeys.indexOf(key) + 1)
      .find((candidate) => ordered.includes(candidate));
    const insertionIndex = nextDefaultKey ? ordered.indexOf(nextDefaultKey) : -1;
    if (insertionIndex === -1) ordered.push(key);
    else ordered.splice(insertionIndex, 0, key);
  }
  return ordered;
}

function configuredKeys<T extends string>(value: unknown, validKeys: readonly T[]): T[] {
  if (!Array.isArray(value)) return [];
  const allowed = new Set<string>(validKeys);
  return [...new Set(value.filter((key): key is T => typeof key === "string" && allowed.has(key)))];
}

export function normalizeProjectAdminSettings(value: unknown): ProjectAdminSettings {
  const candidate = isRecord(value) ? value : {};
  const rawIconOverrides = isRecord(candidate.iconOverrides) ? candidate.iconOverrides : {};
  const iconOverrides = Object.fromEntries(
    Object.entries(rawIconOverrides).filter(([key, icon]) =>
      isProjectAdminMenuKey(key) && typeof icon === "string" && ICON_NAMES.has(icon),
    ),
  );
  const normalized = {
    ...DEFAULT_PROJECT_ADMIN_SETTINGS,
    navigationOrder: completeOrder(candidate.navigationOrder, PROJECT_NAVIGATION_KEYS),
    hiddenMenus: configuredKeys(candidate.hiddenMenus, PROJECT_NAVIGATION_KEYS),
    accountingNavigationOrder: completeOrder(candidate.accountingNavigationOrder, ACCOUNTING_NAVIGATION_KEYS),
    hiddenAccountingMenus: configuredKeys(candidate.hiddenAccountingMenus, ACCOUNTING_NAVIGATION_KEYS),
    hiddenQuickAccessKeys: configuredKeys(candidate.hiddenQuickAccessKeys, QUICK_ACCESS_KEYS),
    iconOverrides,
    density: candidate.density === "compact" ? "compact" : "comfortable",
    contentWidth: candidate.contentWidth === "standard" ? "standard" : "wide",
  };
  const parsed = GetProjectAdminSettingsResponse.safeParse(normalized);
  return parsed.success ? parsed.data : DEFAULT_PROJECT_ADMIN_SETTINGS;
}
