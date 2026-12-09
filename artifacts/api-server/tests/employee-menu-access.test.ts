import assert from "node:assert/strict";
import test from "node:test";
import type { Response } from "express";
import { canEmployeeAccessMenu } from "../src/lib/employee-menu-access";
import {
  getEmployeeApiMenuRequirement,
  redactEmployeeFinancialValues,
} from "../src/lib/employee-api-access";
import {
  requireAnyProductionMenuPermission,
  requireProductionMenuPermission,
  shouldBlockUnlinkedOwnerBootstrap,
  type ProductionAccess,
} from "../src/lib/productionAccess";

function makeResponse() {
  return {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this as unknown as Response;
    },
    json(body: unknown) {
      this.body = body;
      return this as unknown as Response;
    },
  };
}

const plannerAccess: ProductionAccess = {
  ownerId: "owner",
  actorId: "employee-user",
  actorName: "Planner",
  companyId: "company",
  branchId: "branch",
  employeeId: "employee",
  role: "planner",
  isOwner: false,
  menuPermissions: {},
};

const allMenus = [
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
] as const;

function explicitPermissionMatrix(
  enabled: Partial<Record<(typeof allMenus)[number], { view: boolean; edit: boolean }>> = {},
): ProductionAccess["menuPermissions"] {
  return Object.fromEntries(
    allMenus.map((menu) => [menu, enabled[menu] ?? { view: false, edit: false }]),
  ) as ProductionAccess["menuPermissions"];
}

test("a complete saved permission matrix allows selected menus and closes unselected menus", () => {
  const permissions = explicitPermissionMatrix({
    invoices: { view: true, edit: true },
  });
  assert.equal(canEmployeeAccessMenu("operator", permissions, "invoices", "view"), true);
  assert.equal(canEmployeeAccessMenu("operator", permissions, "invoices", "edit"), true);
  assert.equal(canEmployeeAccessMenu("operator", permissions, "settings", "view"), false);
  assert.equal(canEmployeeAccessMenu("operator", permissions, "workOrders", "view"), false);
});

test("legacy sparse overrides preserve role defaults", () => {
  assert.equal(
    canEmployeeAccessMenu("planner", { operations: { edit: true } }, "operations", "edit"),
    false,
  );
  assert.equal(
    canEmployeeAccessMenu("operator", { shipments: { view: true } }, "shipments", "view"),
    true,
  );
});

test("role defaults preserve the established planning and execution capabilities", () => {
  assert.equal(canEmployeeAccessMenu("planner", {}, "workOrders", "edit"), true);
  assert.equal(canEmployeeAccessMenu("planner", {}, "operations", "edit"), false);
  assert.equal(canEmployeeAccessMenu("operator", {}, "workOrders", "edit"), false);
  assert.equal(canEmployeeAccessMenu("operator", {}, "operations", "edit"), true);
  assert.equal(canEmployeeAccessMenu("viewer", {}, "organization", "edit"), false);
});

test("the administrator role has full access to every configured menu by default", () => {
  const menus = [
    "dashboard", "orders", "planning", "workOrders", "operations", "quality",
    "shipments", "recipes", "mrpRecipes", "definitions", "accounts", "stock",
    "invoices", "organization", "reports", "accounting", "settings",
  ] as const;
  for (const menu of menus) {
    assert.equal(canEmployeeAccessMenu("admin", {}, menu, "view"), true, `${menu} view`);
    assert.equal(canEmployeeAccessMenu("admin", {}, menu, "edit"), true, `${menu} edit`);
  }
});

test("normal staff keep safe defaults and optional menus require an explicit grant", () => {
  for (const role of ["planner", "operator", "viewer"] as const) {
    assert.equal(canEmployeeAccessMenu(role, {}, "orders", "view"), false);
    assert.equal(canEmployeeAccessMenu(role, {}, "accounts", "view"), false);
    assert.equal(canEmployeeAccessMenu(role, {}, "invoices", "view"), false);
    assert.equal(canEmployeeAccessMenu(role, {}, "accounting", "view"), false);
    assert.equal(canEmployeeAccessMenu(role, {}, "settings", "view"), false);
    assert.equal(canEmployeeAccessMenu(role, {}, "stock", "view"), true);
    assert.equal(canEmployeeAccessMenu(role, {}, "stock", "edit"), false);
    assert.equal(canEmployeeAccessMenu(role, {}, "shipments", "view"), false);
    assert.equal(canEmployeeAccessMenu(role, {}, "quality", "view"), false);
  }
  assert.equal(canEmployeeAccessMenu("operator", { shipments: { view: true } }, "shipments", "view"), true);
  assert.equal(canEmployeeAccessMenu("operator", { shipments: { view: true, edit: true } }, "shipments", "edit"), true);
  assert.equal(canEmployeeAccessMenu("operator", { quality: { edit: true } }, "quality", "edit"), false);
});

test("API guards apply a saved full matrix instead of broadening to every menu", () => {
  const response = makeResponse();
  const allowed = requireProductionMenuPermission(
    {
      ...plannerAccess,
      menuPermissions: explicitPermissionMatrix({ invoices: { view: true, edit: false } }),
    },
    "invoices",
    "view",
    response as unknown as Response,
  );
  assert.equal(allowed, true);
  assert.equal(response.statusCode, 200);
  const deniedResponse = makeResponse();
  const denied = requireProductionMenuPermission(
    {
      ...plannerAccess,
      menuPermissions: explicitPermissionMatrix({ invoices: { view: true, edit: false } }),
    },
    "settings",
    "view",
    deniedResponse as unknown as Response,
  );
  assert.equal(denied, false);
  assert.equal(deniedResponse.statusCode, 403);
});

test("menu overrides restrict one menu without changing other menu access", () => {
  const overrides = { operations: { view: false, edit: false } };
  assert.equal(canEmployeeAccessMenu("admin", overrides, "operations", "view"), false);
  assert.equal(canEmployeeAccessMenu("admin", overrides, "operations", "edit"), false);
  assert.equal(canEmployeeAccessMenu("admin", overrides, "workOrders", "edit"), true);
});

test("edit access is denied whenever the same menu is not viewable", () => {
  assert.equal(
    canEmployeeAccessMenu(
      "admin",
      { organization: { view: false, edit: true } },
      "organization",
      "edit",
    ),
    false,
  );
});

test("API menu guards return 403 when a role or override denies the requested action", () => {
  const response = makeResponse();
  const allowed = requireProductionMenuPermission(
    { ...plannerAccess, menuPermissions: { workOrders: { edit: false } } },
    "workOrders",
    "edit",
    response as unknown as Response,
  );
  assert.equal(allowed, false);
  assert.equal(response.statusCode, 403);
});

test("an owner bypasses employee menu restrictions", () => {
  const response = makeResponse();
  const allowed = requireProductionMenuPermission(
    {
      ...plannerAccess,
      role: "viewer",
      isOwner: true,
      menuPermissions: { operations: { view: false, edit: false } },
    },
    "operations",
    "edit",
    response as unknown as Response,
  );
  assert.equal(allowed, true);
  assert.equal(response.statusCode, 200);
});

test("API read guards allow a user through another visible production menu", () => {
  const response = makeResponse();
  const allowed = requireAnyProductionMenuPermission(
    {
      ...plannerAccess,
      menuPermissions: { operations: { view: false } },
    },
    ["workOrders", "operations"],
    "view",
    response as unknown as Response,
  );
  assert.equal(allowed, true);
  assert.equal(response.statusCode, 200);
});

test("API paths enforce read versus edit permissions for each menu", () => {
  assert.deepEqual(getEmployeeApiMenuRequirement("/stock-cards", "GET"), {
    menu: "stock",
    action: "view",
  });
  assert.deepEqual(getEmployeeApiMenuRequirement("/stock-movements", "POST"), {
    menu: "stock",
    action: "edit",
  });
  assert.deepEqual(getEmployeeApiMenuRequirement("/accounting/workspace", "GET"), {
    menu: "accounting",
    action: "view",
  });
  assert.deepEqual(getEmployeeApiMenuRequirement("/accounting/chart-accounts", "POST"), {
    menu: "accounting",
    action: "edit",
  });
  assert.deepEqual(getEmployeeApiMenuRequirement("/shipments", "POST"), {
    menu: "shipments",
    action: "edit",
  });
  assert.deepEqual(getEmployeeApiMenuRequirement("/work-orders/abc/operations", "PATCH"), {
    menu: "operations",
    action: "edit",
  });
  assert.deepEqual(getEmployeeApiMenuRequirement("/settings/document-numbers", "GET"), {
    menu: "settings",
    action: "view",
  });
  assert.deepEqual(getEmployeeApiMenuRequirement("/settings/hourly-wages", "GET"), {
    menu: "settings",
    action: "view",
  });
  assert.deepEqual(getEmployeeApiMenuRequirement("/settings/hourly-wages", "PUT"), {
    menu: "settings",
    action: "edit",
  });
  assert.deepEqual(getEmployeeApiMenuRequirement("/settings/carton-label-settings", "GET"), {
    menu: "settings",
    action: "view",
  });
  assert.deepEqual(getEmployeeApiMenuRequirement("/settings/carton-label-settings", "PUT"), {
    menu: "settings",
    action: "edit",
  });
  assert.equal(getEmployeeApiMenuRequirement("/unmapped-employee-api", "GET"), null);
});

test("lookup APIs accept the production or recipe menu that needs their read-only data", () => {
  const requirement = getEmployeeApiMenuRequirement("/operation-definitions", "GET");
  assert.equal(requirement?.action, "view");
  assert.deepEqual(requirement?.menus, [
    "workOrders", "operations", "recipes", "mrpRecipes", "definitions", "organization",
  ]);
  assert.deepEqual(getEmployeeApiMenuRequirement("/operation-definitions", "POST"), {
    menu: "definitions",
    action: "edit",
  });
  assert.deepEqual(getEmployeeApiMenuRequirement("/work-orders/abc", "GET"), {
    menu: "workOrders",
    menus: ["workOrders", "operations"],
    action: "view",
  });
});

test("read-only financial redaction covers nested stock and operation costs without changing dates", () => {
  const date = new Date("2025-02-03T00:00:00.000Z");
  assert.deepEqual(redactEmployeeFinancialValues({
    purchasePrice: 15.5,
    salesPrice: 20,
    purchasePriceDate: date,
    inventoryValue: 100,
    operations: [{ fixedCost: 8, unit: "adet" }],
  }), {
    purchasePrice: 0,
    salesPrice: 0,
    purchasePriceDate: null,
    inventoryValue: 0,
    operations: [{ fixedCost: 0, unit: "adet" }],
  });
});

test("unlinked employee email cannot fall through to owner bootstrap", () => {
  assert.equal(shouldBlockUnlinkedOwnerBootstrap(false, true), true);
  assert.equal(shouldBlockUnlinkedOwnerBootstrap(false, false), false);
  assert.equal(shouldBlockUnlinkedOwnerBootstrap(true, true), false);
});