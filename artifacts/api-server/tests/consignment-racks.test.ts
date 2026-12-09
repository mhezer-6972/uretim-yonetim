import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express, { type Request } from "express";
import { and, eq } from "drizzle-orm";
import { companiesTable, db, stockLocationsTable, warehousesTable } from "@workspace/db";
import stockRouter from "../src/routes/stock.ts";
import { buildStandardWarehouseRacks } from "../src/lib/standard-warehouse-racks.ts";

type ApiRequest = (path: string, init?: RequestInit) => Promise<Response>;

async function withWarehouse(
  work: (warehouse: { ownerId: string; id: string }, request: ApiRequest) => Promise<void>,
  options: { code?: string; type?: "normal" | "consignment" | "scrap" | "quarantine" } = {},
): Promise<void> {
  const ownerId = `consignment-racks-test-${randomUUID()}`;
  await db.insert(companiesTable).values({
    ownerId,
    code: `COMPANY-${randomUUID()}`,
    name: "Consignment rack API test company",
  });
  const [warehouse] = await db.insert(warehousesTable).values({
    ownerId,
    code: options.code ?? "DP-EMN-01",
    name: "Consignment rack API test warehouse",
    type: options.type ?? "consignment",
  }).returning({ id: warehousesTable.id });
  assert.ok(warehouse);

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(
      () => ({ userId: ownerId, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as Request & { auth: typeof auth }).auth = auth;
    next();
  });
  app.use(stockRouter);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const request: ApiRequest = (path, init) => fetch(`http://127.0.0.1:${address.port}${path}`, init);

  try {
    await work({ ownerId, id: warehouse.id }, request);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await db.delete(stockLocationsTable).where(eq(stockLocationsTable.ownerId, ownerId));
    await db.delete(warehousesTable).where(eq(warehousesTable.ownerId, ownerId));
    await db.delete(companiesTable).where(eq(companiesTable.ownerId, ownerId));
  }
}

function postJson(request: ApiRequest, path: string): Promise<Response> {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
}

test("standart raf planı 128 benzersiz ve doğru adlandırılmış raf üretir", async () => {
  const racks = buildStandardWarehouseRacks();
  assert.equal(racks.length, 128);
  assert.equal(new Set(racks.map((rack) => rack.code)).size, 128);
  assert.deepEqual(racks[0], {
    code: "K01-S01-K1",
    name: "1. Koridor · 1. Sıra · 1. Kat",
  });
  assert.deepEqual(racks.at(-1), {
    code: "K04-S08-K4",
    name: "4. Koridor · 8. Sıra · 4. Kat",
  });

});

for (const [code, type] of [
  ["DP-EMN-01", "consignment"],
  ["DP-HUR", "scrap"],
  ["DP-KAR", "quarantine"],
] as const) {
  test(`${code} deposunda raf listesini bir defada oluşturur ve tekrarı güvenle tanır`, async () => {
    await withWarehouse(async ({ ownerId, id }, request) => {
    const path = `/warehouses/${id}/seed-standard-racks`;
    const firstResponse = await postJson(request, path);
    assert.equal(firstResponse.status, 201);
    const firstResult = await firstResponse.json() as { createdCount: number; totalCount: number; alreadyComplete: boolean; message: string };
    assert.equal(firstResult.createdCount, 128);
    assert.equal(firstResult.totalCount, 128);
    assert.equal(firstResult.alreadyComplete, false);
    assert.match(firstResult.message, new RegExp(`${code} .* için 128 raf oluşturuldu\\.`));

    const rows = await db.select().from(stockLocationsTable).where(and(
      eq(stockLocationsTable.ownerId, ownerId),
      eq(stockLocationsTable.warehouseId, id),
    ));
    assert.equal(rows.length, 128);

    const repeatedResponse = await postJson(request, path);
    assert.equal(repeatedResponse.status, 200);
    const repeatedResult = await repeatedResponse.json() as { createdCount: number; totalCount: number; alreadyComplete: boolean };
    assert.equal(repeatedResult.createdCount, 0);
    assert.equal(repeatedResult.totalCount, 128);
    assert.equal(repeatedResult.alreadyComplete, true);
    }, { code, type });
  });
}

test("mevcut kısmi raf listesi varsa hiçbir raf eklemeden durur", async () => {
  await withWarehouse(async ({ ownerId, id }, request) => {
    await db.insert(stockLocationsTable).values({
      ownerId,
      warehouseId: id,
      code: "K01-S01-K1",
      name: "Elle tanımlanmış raf",
    });

    const response = await postJson(request, `/warehouses/${id}/seed-standard-racks`);
    assert.equal(response.status, 409);

    const rows = await db.select().from(stockLocationsTable).where(and(
      eq(stockLocationsTable.ownerId, ownerId),
      eq(stockLocationsTable.warehouseId, id),
    ));
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.name, "Elle tanımlanmış raf");
  });
});

test("desteklenmeyen depolar ve depo koduyla uyuşmayan türler reddedilir", async () => {
  await withWarehouse(async ({ id }, request) => {
    const response = await postJson(request, `/warehouses/${id}/seed-standard-racks`);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /yalnız DP-EMN-01/);
  }, { code: "OTHER-01", type: "normal" });

  await withWarehouse(async ({ id }, request) => {
    const response = await postJson(request, `/warehouses/${id}/seed-standard-racks`);
    assert.equal(response.status, 409);
  }, { code: "DP-HUR", type: "consignment" });
});
