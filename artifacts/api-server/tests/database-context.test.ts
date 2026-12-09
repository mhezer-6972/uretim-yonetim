import { test } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";

test("concurrent test and live requests keep their own connections and background returns to live", async () => {
  // Isolated test-process fixtures; no real PostgreSQL request is executed.
  process.env.NODE_ENV = "production";
  const { db, pool, withDatabaseEnvironment, resolveDefaultDatabaseEnvironment } = await import("@workspace/db");
  assert.equal(resolveDefaultDatabaseEnvironment("development", "true"), "live");
  assert.equal(resolveDefaultDatabaseEnvironment("development", "false"), "test");
  assert.equal(resolveDefaultDatabaseEnvironment("production", "true"), "live");
  const prototype = Object.getPrototypeOf(pool);
  const original = prototype.query;
  let primary: object | undefined;
  prototype.query = function () {
    primary ??= this;
    return Promise.resolve({ rows: [{ scope: this === primary ? "live" : "test" }], command: "SELECT", rowCount: 1, fields: [] });
  };
  try {
    assert.equal((await db.execute(sql`select 1`)).rows[0]?.scope, "live");
    const results = await Promise.all(Array.from({ length: 30 }, (_, index) => {
      const environment = index % 2 ? "test" : "live";
      return withDatabaseEnvironment(environment, async () => {
        await new Promise(resolve => setTimeout(resolve, index % 5));
        const orm = await db.execute(sql`select 1`);
        const raw = await pool.query("select 1");
        assert.equal(orm.rows[0]?.scope, environment);
        assert.equal(raw.rows[0]?.scope, environment);
        return environment;
      });
    }));
    assert.equal(results.length, 30);
    assert.equal((await db.execute(sql`select 1`)).rows[0]?.scope, "live");
  } finally {
    prototype.query = original;
  }
});
