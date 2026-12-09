import assert from "node:assert/strict";
import test from "node:test";
import {
  ACCOUNTING_NAVIGATION_KEYS,
  PROJECT_NAVIGATION_KEYS,
  normalizeProjectAdminSettings,
} from "../src/lib/project-admin-settings";

test("legacy interface settings preserve existing choices and add the accounting module in its expected position", () => {
  const legacyNavigationOrder = PROJECT_NAVIGATION_KEYS.filter((key) => key !== "accounting");
  const settings = normalizeProjectAdminSettings({
    navigationOrder: legacyNavigationOrder,
    hiddenMenus: ["quality"],
    iconOverrides: { stock: "Boxes" },
    density: "compact",
    contentWidth: "standard",
  });

  assert.equal(settings.navigationOrder.includes("accounting"), true);
  assert.ok(settings.navigationOrder.indexOf("accounting") < settings.navigationOrder.indexOf("organization"));
  assert.deepEqual(settings.hiddenMenus, ["quality"]);
  assert.deepEqual(settings.iconOverrides, { stock: "Boxes" });
  assert.deepEqual(settings.accountingNavigationOrder, ACCOUNTING_NAVIGATION_KEYS);
  assert.deepEqual(settings.hiddenAccountingMenus, []);
  assert.equal(settings.density, "compact");
  assert.equal(settings.contentWidth, "standard");
});

test("accounting menu order, visibility, and icon choices survive normalization", () => {
  const order = [...ACCOUNTING_NAVIGATION_KEYS].reverse();
  const settings = normalizeProjectAdminSettings({
    accountingNavigationOrder: order,
    hiddenAccountingMenus: ["accountingVouchers"],
    iconOverrides: { accountingVouchers: "ClipboardList" },
  });

  assert.deepEqual(settings.accountingNavigationOrder, order);
  assert.deepEqual(settings.hiddenAccountingMenus, ["accountingVouchers"]);
  assert.deepEqual(settings.iconOverrides, { accountingVouchers: "ClipboardList" });
});

test("normalization removes duplicate or unknown menu keys and fills required options", () => {
  const settings = normalizeProjectAdminSettings({
    navigationOrder: ["settings", "settings", "unknown"],
    hiddenAccountingMenus: ["accountingVouchers", "invalid"],
  });

  assert.equal(new Set(settings.navigationOrder).size, PROJECT_NAVIGATION_KEYS.length);
  assert.equal(settings.navigationOrder.length, PROJECT_NAVIGATION_KEYS.length);
  assert.deepEqual(settings.hiddenAccountingMenus, ["accountingVouchers"]);
  assert.deepEqual(settings.accountingNavigationOrder, ACCOUNTING_NAVIGATION_KEYS);
});
