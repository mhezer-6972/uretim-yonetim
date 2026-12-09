import type { NextFunction, Request, Response } from "express";
import type { ProductionMenuKey } from "@workspace/db";
import {
  requireAnyProductionMenuPermission,
  requireProductionMenuPermission,
  resolveProductionAccess,
} from "./productionAccess";
import type { ProductionMenuAction } from "./employee-menu-access";

export interface EmployeeApiMenuRequirement {
  menu: ProductionMenuKey;
  menus?: ProductionMenuKey[];
  action: ProductionMenuAction;
}

const menuPrefixes: Array<{ prefix: string; menu: ProductionMenuKey }> = [
  { prefix: "/dashboard", menu: "dashboard" },
  { prefix: "/activities", menu: "dashboard" },
  { prefix: "/orders", menu: "orders" },
  { prefix: "/mrp", menu: "planning" },
  { prefix: "/work-orders", menu: "workOrders" },
  { prefix: "/operations", menu: "operations" },
  { prefix: "/quality", menu: "quality" },
  { prefix: "/shipments", menu: "shipments" },
  { prefix: "/recipes", menu: "recipes" },
  { prefix: "/mrp-recipes", menu: "mrpRecipes" },
  { prefix: "/production", menu: "definitions" },
  { prefix: "/production-configuration", menu: "definitions" },
  { prefix: "/production-stations", menu: "definitions" },
  { prefix: "/production-shifts", menu: "definitions" },
  { prefix: "/station-capacities", menu: "definitions" },
  { prefix: "/inventory-balances", menu: "definitions" },
  { prefix: "/accounts", menu: "accounts" },
  { prefix: "/accounting", menu: "accounting" },
  { prefix: "/invoices", menu: "invoices" },
  { prefix: "/reports", menu: "reports" },
  { prefix: "/stock-cards", menu: "stock" },
  { prefix: "/stock-groups", menu: "stock" },
  { prefix: "/stock-balances", menu: "stock" },
  { prefix: "/stock-movements", menu: "stock" },
  { prefix: "/stock-counts", menu: "stock" },
  { prefix: "/purchase-orders", menu: "stock" },
  { prefix: "/purchasing-departments", menu: "stock" },
  { prefix: "/goods-receipts", menu: "stock" },
  { prefix: "/putaway-tasks", menu: "stock" },
  { prefix: "/stock-traces", menu: "stock" },
  { prefix: "/stock-units", menu: "stock" },
  { prefix: "/warehouses", menu: "stock" },
  { prefix: "/settings/carton-label-settings", menu: "settings" },
  { prefix: "/settings/document-numbers", menu: "settings" },
  { prefix: "/settings/hourly-wages", menu: "settings" },
  { prefix: "/settings/mail-integration", menu: "settings" },
  { prefix: "/settings/exchange-rates", menu: "settings" },
  { prefix: "/exchange-rates", menu: "settings" },
  { prefix: "/companies", menu: "organization" },
  { prefix: "/branches", menu: "organization" },
  { prefix: "/employees", menu: "organization" },
  { prefix: "/work-calendars", menu: "definitions" },
  { prefix: "/shifts", menu: "definitions" },
  { prefix: "/work-centers", menu: "definitions" },
  { prefix: "/operation-definitions", menu: "definitions" },
  { prefix: "/calendar-days", menu: "definitions" },
  { prefix: "/employee-invitations", menu: "organization" },
];

function isPathWithin(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

export function isMembershipInvitationAcceptanceRequest(
  method: string,
  path: string,
): boolean {
  return method.toUpperCase() === "POST" && (
    path === "/membership-invitations/accept" ||
    path === "/membership-email-invitations/accept"
  );
}

export function getEmployeeApiMenuRequirement(
  path: string,
  method: string,
): EmployeeApiMenuRequirement | null {
  const normalizedMethod = method.toUpperCase();

  // Branding is visible in the shell for all signed-in staff. The branding
  // endpoints independently keep changes owner-only.
  if (isPathWithin(path, "/settings/branding")) {
    return {
      menu: normalizedMethod === "GET" ? "dashboard" : "settings",
      action: normalizedMethod === "GET" ? "view" : "edit",
    };
  }

  if (path === "/settings/shipment-parameters") {
    if (normalizedMethod === "GET") {
      return {
        menu: "shipments",
        menus: ["shipments", "settings"],
        action: "view",
      };
    }
    return { menu: "settings", action: "edit" };
  }

  const route = menuPrefixes.find(({ prefix }) => isPathWithin(path, prefix));
  if (!route) return null;

  const isRead = normalizedMethod === "GET" || normalizedMethod === "HEAD";
  if (isRead && (isPathWithin(path, "/companies") || isPathWithin(path, "/branches"))) {
    return {
      menu: route.menu,
      menus: ["workOrders", "operations", "definitions", "organization"],
      action: "view",
    };
  }
  if (
    isRead &&
    (isPathWithin(path, "/work-centers") || isPathWithin(path, "/operation-definitions"))
  ) {
    return {
      menu: route.menu,
      menus: ["workOrders", "operations", "recipes", "mrpRecipes", "definitions", "organization"],
      action: "view",
    };
  }

  if (path === "/mrp/preview" && normalizedMethod === "POST") {
    return { menu: route.menu, action: "view" };
  }

  // Work-order execution endpoints live below /work-orders, but are controlled
  // by Operations permissions rather than work-order planning permissions.
  if (
    isPathWithin(path, "/work-orders") &&
    /^\/work-orders\/[^/]+\/(execution|status|stock-receipt|operations|cartons)(\/|$)/.test(path)
  ) {
    return {
      menu: "operations",
      action: normalizedMethod === "GET" || normalizedMethod === "HEAD" ? "view" : "edit",
    };
  }

  if (isRead && /^\/work-orders(?:\/[^/]+)?$/.test(path)) {
    return {
      menu: route.menu,
      menus: ["workOrders", "operations"],
      action: "view",
    };
  }

  return {
    menu: route.menu,
    action: normalizedMethod === "GET" || normalizedMethod === "HEAD" ? "view" : "edit",
  };
}

const sensitiveStockNumberFields = new Set([
  "purchasePrice",
  "salesPrice",
  "unitCost",
  "averageUnitCost",
  "averageCost",
  "totalCost",
  "surplusUnitCost",
  "inventoryValue",
  "totalValue",
  "unitPrice",
  "vatRate",
  "fixedCost",
]);
const sensitiveStockDateFields = new Set(["purchasePriceDate", "salesPriceDate"]);

export function redactEmployeeFinancialValues(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactEmployeeFinancialValues);
  if (typeof value !== "object" || value === null) return value;
  if (value instanceof Date) return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      sensitiveStockNumberFields.has(key)
        ? 0
        : sensitiveStockDateFields.has(key)
          ? null
          : redactEmployeeFinancialValues(entry),
    ]),
  );
}

export async function employeeApiAccessMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  // The acceptance handler authenticates the Clerk session and enforces the
  // verified-email, token, expiry, and employee-binding checks itself. This
  // exact POST is the only route an unlinked account may reach.
  if (isMembershipInvitationAcceptanceRequest(req.method, req.path)) {
    next();
    return;
  }

  try {
    const access = await resolveProductionAccess(req, res);
    if (!access) return;
    res.locals.productionAccess = access;

    if (access.isOwner) {
      next();
      return;
    }

    // These low-sensitivity endpoints are needed to render the signed-in shell
    // and its company brand, regardless of a user's selected menu overrides.
    if (
      (req.path === "/organization/context" && req.method === "GET") ||
      (isPathWithin(req.path, "/settings/branding") && req.method === "GET")
    ) {
      next();
      return;
    }

    const requirement = getEmployeeApiMenuRequirement(req.path, req.method);
    const hasPermission = requirement
      ? requirement.menus
        ? requireAnyProductionMenuPermission(access, requirement.menus, requirement.action, res)
        : requireProductionMenuPermission(access, requirement.menu, requirement.action, res)
      : false;
    if (!requirement || !hasPermission) {
      if (!requirement) {
        res.status(403).json({ error: "Bu API yolu için çalışan erişimi tanımlanmamış." });
      }
      return;
    }

    if (
      access.role !== "admin" &&
      (requirement.menu === "stock" || isPathWithin(req.path, "/operation-definitions"))
    ) {
      const originalJson = res.json.bind(res);
      res.json = ((body: unknown) => originalJson(redactEmployeeFinancialValues(body))) as Response["json"];
    }
    next();
  } catch (error) {
    next(error);
  }
}