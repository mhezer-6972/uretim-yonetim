import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";

// In-memory PostgreSQL transport fixtures; these tests never connect to a database.
process.env.NODE_ENV = "production";

test("history masks query credentials and dynamic paths, and classifies normal actions", async () => {
  const { operationMetadata } = await import("../src/lib/operation-history");
  const id = "d7512414-501e-43fd-9cd6-3e1e515d212b";
  assert.deepEqual(operationMetadata(`/api/orders/${id}?token=private-secret`, "DELETE"), {
    module: "orders", action: "delete", path: "/orders/:id", recordId: id,
  });
  assert.equal(operationMetadata("/membership-invitations/accept/private-secret", "POST").path.includes("private-secret"), false);
  assert.equal(operationMetadata("/settings/mail-integration/oauth/callback?code=private-secret", "GET").path.includes("private-secret"), false);
  assert.equal(operationMetadata("/work-orders/example/status", "POST").action, "process");
  assert.equal(operationMetadata("/stock", "GET").action, "read");
});

test("requests are registered before execution; completion stays scoped and payloads are not stored", async () => {
  const { db, pool, withDatabaseEnvironment } = await import("@workspace/db");
  const { operationHistoryMiddleware, recordSystemOperation } = await import("../src/lib/operation-history");
  const prototype = Object.getPrototypeOf(pool);
  const original = prototype.query;
  const inserts: Array<{ connection: object; values: unknown[] }> = [];
  const updates: Array<{ connection: object; values: unknown[] }> = [];
  const connectionsById = new Map<string, object>();
  let failInsert = false;
  let failUpdate = false;
  prototype.query = async function (query: { text: string }, values: unknown[]) {
    if (query.text.startsWith("insert")) {
      if (failInsert) throw new Error("Fixture transport failure");
      inserts.push({ connection: this, values });
      const id = randomUUID();
      connectionsById.set(id, this);
      return { rows: [[id]], command: "INSERT", rowCount: 1, fields: [] };
    }
    if (query.text.startsWith("update")) {
      if (failUpdate) throw new Error("Fixture transport failure");
      updates.push({ connection: this, values });
      return { rows: [], command: "UPDATE", rowCount: 1, fields: [] };
    }
    throw new Error("Unexpected fixture query");
  };
  const request = (path: string, method = "POST") => ({
    path, method, route: { path: "/orders" }, params: {},
    body: { password: "never-store-this", token: "never-store-this", customerName: "never-store-this" },
    auth: Object.assign(() => ({ userId: "user_history_fixture", sessionId: "session_fixture", tokenType: "session_token" }), { [Symbol.for("@clerk/express.auth")]: true }),
  }) as unknown as Request;
  const response = () => {
    const result = new EventEmitter() as unknown as Response;
    result.statusCode = 200;
    result.locals = { productionAccess: {
      ownerId: "owner_fixture", companyId: null, branchId: null, actorId: "user_history_fixture",
      actorName: "Test kullanıcısı", role: "admin",
    } };
    const headers = new Map();
    let resolveEnd!: () => void;
    const ended = new Promise<void>(resolve => { resolveEnd = resolve; });
    result.setHeader = ((name: string, value: unknown) => { headers.set(name, value); return result; }) as Response["setHeader"];
    result.status = (code: number) => { result.statusCode = code; return result; };
    result.end = (() => { resolveEnd(); return result; }) as Response["end"];
    result.json = (() => { result.end(); return result; }) as Response["json"];
    return { result, headers, ended };
  };
  try {
    let executed = 0;
    const run = async (environment: "test" | "live", index: number) => {
      const { result, ended } = response();
      await withDatabaseEnvironment(environment, () => operationHistoryMiddleware(request("/orders"), result, () => {
        assert.ok(inserts.length > executed, "attempt must be durable before business handler");
        executed++;
        setTimeout(() => { result.status(index % 3 ? 201 : 400).json({ id: randomUUID(), password: "never-store-this" }); }, index % 4);
      }));
      await ended;
    };
    await run("live", 1);
    const live = inserts[0]!.connection;
    await Promise.all(Array.from({ length: 20 }, (_, index) => run(index % 2 ? "live" : "test", index)));
    assert.equal(inserts.length, 21);
    assert.equal(updates.length, 21);
    for (const entry of inserts) {
      assert.equal(entry.connection === live, entry.values.includes("live"));
      assert.equal(JSON.stringify(entry.values).includes("never-store-this"), false);
    }
    for (const entry of updates) {
      const id = entry.values.at(-1);
      assert.equal(entry.values.includes("never-store-this"), false);
      assert.ok(typeof id === "string");
      assert.equal(entry.connection, connectionsById.get(id as string), "completion must use the attempt's database");
    }
    const countBeforeHistory = inserts.length;
    const ownFeed = response();
    await withDatabaseEnvironment("live", () => operationHistoryMiddleware(request("/settings/operation-history", "GET"), ownFeed.result, () => ownFeed.result.end()));
    await ownFeed.ended;
    assert.equal(inserts.length, countBeforeHistory, "reading history must not create recursive/polling entries");

    failInsert = true;
    const blocked = response();
    await withDatabaseEnvironment("live", () => operationHistoryMiddleware(request("/orders"), blocked.result, () => { throw new Error("must not execute"); }));
    await blocked.ended;
    assert.equal(blocked.result.statusCode, 503);
    failInsert = false;
    failUpdate = true;
    const pending = response();
    await withDatabaseEnvironment("test", () => operationHistoryMiddleware(request("/orders"), pending.result, () => pending.result.json({ id: randomUUID() })));
    await pending.ended;
    assert.equal(pending.headers.get("X-Operation-History"), "pending");
    failUpdate = false;

    await withDatabaseEnvironment("live", () => recordSystemOperation(db, {
      ownerId: "owner_fixture", module: "orders", action: "create", recordId: randomUUID(), details: "Otomatik sipariş",
    }));
    assert.equal(inserts.at(-1)?.connection, live);
    assert.ok(inserts.at(-1)?.values.includes("autopilot"));
  } finally {
    prototype.query = original;
  }
});

test("history API enforces tenant/admin access, accepts timestamp filters and paginates without exposing ownership", async () => {
  const express = (await import("express")).default;
  const router = (await import("../src/routes/operation-history")).default;
  const { pool } = await import("@workspace/db");
  const prototype = Object.getPrototypeOf(pool);
  const original = prototype.query;
  const queries: unknown[][] = [];
  let role = "admin";
  prototype.query = async function (query: { text: string }, values: unknown[]) {
    queries.push(values);
    assert.ok(values.includes("owner_fixture"));
    assert.equal(values.includes("forged_owner"), false);
    const rows = query.text.includes("count(*)") ? [[29]]
      : query.text.startsWith("select distinct") ? [["stock"]]
      : [[randomUUID(), "owner_fixture", null, null, "actor_fixture", "Test", "admin", "live",
        "application", "stock", "update", "PATCH", "/stock/:id", randomUUID(), "Güncelleme tamamlandı.", 200, 3, "2026-10-10T10:00:00Z"]];
    return { rows, command: "SELECT", rowCount: rows.length, fields: [] };
  };
  const app = express();
  app.use((_req, res, next) => {
    res.locals.productionAccess = {
      ownerId: "owner_fixture", actorId: "actor_fixture", actorName: "Test", companyId: null,
      branchId: null, role, isOwner: false, menuPermissions: { settings: { view: true } },
    };
    next();
  });
  app.use(router);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/settings/operation-history`;
  try {
    const response = await fetch(`${url}?page=2&limit=10&ownerId=forged_owner&from=2026-10-10T00:00:00Z&to=2026-10-11T00:00:00Z`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.page, 2);
    assert.equal(body.limit, 10);
    assert.equal(body.total, 29);
    assert.equal(body.items[0].occurredAt, "2026-10-10T10:00:00.000Z");
    assert.equal("ownerId" in body.items[0], false);
    assert.deepEqual(body.modules, ["stock"]);
    assert.ok(queries.some(values => values.includes(10)));
    assert.equal((await fetch(`${url}?from=not-a-date`)).status, 400);
    assert.equal((await fetch(`${url}?from=2026-10-11T00:00:00Z&to=2026-10-10T00:00:00Z`)).status, 400);
    assert.equal((await fetch(`${url}?page=0`)).status, 400);
    role = "operator";
    const before = queries.length;
    assert.equal((await fetch(url)).status, 403);
    assert.equal(queries.length, before);
  } finally {
    prototype.query = original;
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
