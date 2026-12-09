import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import express, { type Request } from "express";
import { eq } from "drizzle-orm";
import {
  businessPartnersTable,
  companiesTable,
  db,
  shipmentParametersTable,
} from "@workspace/db";
import { employeeApiAccessMiddleware } from "../src/lib/employee-api-access.ts";
import accountsRouter from "../src/routes/accounts.ts";
import shipmentParametersRouter from "../src/routes/shipment-parameters.ts";

test("shipment parameters save an owner-scoped active customer and account codes are searchable and unique", async () => {
  const ownerId = `shipment-parameters-test-${randomUUID()}`;
  const [company] = await db
    .insert(companiesTable)
    .values({
      ownerId,
      code: `SHIPMENT-PARAMETERS-${randomUUID()}`,
      name: "Shipment parameters test company",
    })
    .returning();
  assert.ok(company);

  const [inactiveCustomer] = await db
    .insert(businessPartnersTable)
    .values({
      ownerId,
      type: "customer",
      name: `Inactive customer ${randomUUID()}`,
      active: false,
    })
    .returning();
  const [supplier] = await db
    .insert(businessPartnersTable)
    .values({
      ownerId,
      type: "supplier",
      name: `Supplier ${randomUUID()}`,
    })
    .returning();
  const foreignOwnerId = `shipment-parameters-foreign-${randomUUID()}`;
  const [foreignCustomer] = await db
    .insert(businessPartnersTable)
    .values({
      ownerId: foreignOwnerId,
      type: "customer",
      name: `Foreign customer ${randomUUID()}`,
    })
    .returning();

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
  app.use(employeeApiAccessMiddleware);
  app.use(accountsRouter);
  app.use(shipmentParametersRouter);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const createdResponse = await fetch(`${baseUrl}/accounts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "customer",
        code: "CUS-007",
        name: `Code searchable customer ${randomUUID()}`,
      }),
    });
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json() as { id: string; code: string | null };
    assert.equal(created.code, "CUS-007");

    const searchResponse = await fetch(
      `${baseUrl}/accounts?type=customer&search=${encodeURIComponent("cus-007")}`,
    );
    assert.equal(searchResponse.status, 200);
    const searched = await searchResponse.json() as Array<{ id: string; code: string | null }>;
    assert.equal(searched.length, 1);
    assert.equal(searched[0]?.id, created.id);
    assert.equal(searched[0]?.code, "CUS-007");

    const duplicateResponse = await fetch(`${baseUrl}/accounts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "customer",
        code: "cus-007",
        name: `Duplicate code customer ${randomUUID()}`,
      }),
    });
    assert.equal(duplicateResponse.status, 409);

    const emptySettingsResponse = await fetch(`${baseUrl}/settings/shipment-parameters`);
    assert.equal(emptySettingsResponse.status, 200);
    assert.deepEqual(await emptySettingsResponse.json(), { defaultCustomerAccountId: null });

    const updateSettings = (defaultCustomerAccountId: string | null) =>
      fetch(`${baseUrl}/settings/shipment-parameters`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ defaultCustomerAccountId }),
      });
    const validDefaultResponse = await updateSettings(created.id);
    assert.equal(validDefaultResponse.status, 200);
    assert.deepEqual(await validDefaultResponse.json(), {
      defaultCustomerAccountId: created.id,
    });

    assert.equal((await updateSettings(inactiveCustomer!.id)).status, 400);
    assert.equal((await updateSettings(supplier!.id)).status, 400);
    assert.equal((await updateSettings(foreignCustomer!.id)).status, 400);

    const clearResponse = await updateSettings(null);
    assert.equal(clearResponse.status, 200);
    assert.deepEqual(await clearResponse.json(), { defaultCustomerAccountId: null });

    const finalSettingsResponse = await fetch(`${baseUrl}/settings/shipment-parameters`);
    assert.equal(finalSettingsResponse.status, 200);
    assert.deepEqual(await finalSettingsResponse.json(), { defaultCustomerAccountId: null });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    await db.delete(shipmentParametersTable)
      .where(eq(shipmentParametersTable.ownerId, ownerId));
    await db.delete(businessPartnersTable)
      .where(eq(businessPartnersTable.ownerId, ownerId));
    await db.delete(businessPartnersTable)
      .where(eq(businessPartnersTable.ownerId, foreignOwnerId));
    await db.delete(companiesTable)
      .where(eq(companiesTable.ownerId, ownerId));
  }
});
