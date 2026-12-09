import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMailOrder } from "../src/lib/gmail-order-import";

test("parses a Turkish plain-text order and normalizes its delivery date", () => {
  assert.deepEqual(
    parseMailOrder(
      [
        "Müşteri: Örnek Müşteri",
        "Şube: SB-01 · Test Şube",
        "Ürün: SKU-100",
        "Miktar: 100",
        "Termin: 20.10.2026",
      ].join("\n"),
    ),
    {
      branchName: "SB-01 · Test Şube",
      customerName: "Örnek Müşteri",
      productName: "SKU-100",
      quantity: 100,
      dueDate: "2026-10-20",
    },
  );
});

test("parses English JSON orders with an external reference number", () => {
  assert.deepEqual(
    parseMailOrder(
      JSON.stringify({
        orderNumber: "CUSTOMER-42",
        branch: "HQ",
        customerName: "Sample Customer",
        productName: "Item A",
        quantity: 7,
        dueDate: "2026-10-21",
      }),
    ),
    {
      orderNumber: "CUSTOMER-42",
      branchName: "HQ",
      customerName: "Sample Customer",
      productName: "Item A",
      quantity: 7,
      dueDate: "2026-10-21",
    },
  );
});

test("rejects incomplete, fractional, or impossible order values", () => {
  assert.equal(parseMailOrder("Müşteri: A\nŞube: SB-01\nÜrün: B\nMiktar: 2"), null);
  assert.equal(parseMailOrder("Müşteri: A\nÜrün: B\nMiktar: 2\nTermin: 2026-10-20"), null);
  assert.equal(
    parseMailOrder(
      "Müşteri: A\nŞube: SB-01\nÜrün: B\nMiktar: 1.5\nTermin: 2026-10-20",
    ),
    null,
  );
  assert.equal(
    parseMailOrder(
      "Müşteri: A\nŞube: SB-01\nÜrün: B\nMiktar: 2\nTermin: 31.02.2026",
    ),
    null,
  );
});
