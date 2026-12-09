import assert from "node:assert/strict";
import test from "node:test";
import {
  canConfigureEmployeeMenu,
  canEmployeeAccessMenu,
  getEmployeeMenuSettingValue,
  materializeEmployeeMenuPermissions,
  type EmployeeMenuKey,
  type EmployeeRole,
} from "../src/lib/employee-menu-permissions";

const roles: EmployeeRole[] = ["admin", "planner", "operator", "viewer"];
const menus: EmployeeMenuKey[] = [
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
  "settings",
];

test("menu permission controls remain configurable regardless of the employee's role", () => {
  for (const role of roles) {
    for (const menu of menus) {
      assert.equal(canConfigureEmployeeMenu(role, menu, "view"), true, `${role} ${menu} view`);
      assert.equal(canConfigureEmployeeMenu(role, menu, "edit"), true, `${role} ${menu} edit`);
    }
  }
});

test("legacy sparse menu overrides preserve role defaults while edit requires view", () => {
  const grants = { invoices: { view: true, edit: true } };
  assert.equal(canEmployeeAccessMenu("viewer", grants, "invoices", "view"), false);
  assert.equal(canEmployeeAccessMenu("viewer", grants, "invoices", "edit"), false);
  assert.equal(
    canEmployeeAccessMenu("viewer", { invoices: { edit: true } }, "invoices", "edit"),
    false,
  );
  assert.equal(
    canEmployeeAccessMenu("operator", { shipments: { view: true } }, "shipments", "view"),
    true,
  );
});

test("a complete saved permission matrix controls only its selected menus", () => {
  const permissions = materializeEmployeeMenuPermissions("operator", {
    invoices: { view: true, edit: true },
  });
  assert.equal(canEmployeeAccessMenu("operator", permissions, "invoices", "view"), true);
  assert.equal(canEmployeeAccessMenu("operator", permissions, "invoices", "edit"), true);
  assert.equal(canEmployeeAccessMenu("operator", permissions, "settings", "view"), false);
  assert.equal(canEmployeeAccessMenu("operator", permissions, "workOrders", "view"), true);
});

test("admin controls retain saved selections before the full matrix is saved", () => {
  const permissions = { invoices: { view: true, edit: true } };
  assert.equal(getEmployeeMenuSettingValue("viewer", permissions, "invoices", "view"), true);
  assert.equal(getEmployeeMenuSettingValue("viewer", permissions, "invoices", "edit"), true);
  assert.equal(canEmployeeAccessMenu("viewer", permissions, "invoices", "view"), false);
  assert.equal(canEmployeeAccessMenu("viewer", permissions, "invoices", "edit"), false);
});
