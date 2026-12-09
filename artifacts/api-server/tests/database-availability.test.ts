import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgresql://fixture.invalid/live";

const { getMissingSchemaColumns, getSafeDatabaseErrorCode } = await import("@workspace/db");

test("test schema diagnostic lists only live columns that are missing or have a different type", () => {
  const source = [
    { table_name: "orders", column_name: "id", data_type: "uuid", udt_name: "uuid" },
    { table_name: "orders", column_name: "status", data_type: "text", udt_name: "text" },
  ];
  const target = [
    { table_name: "orders", column_name: "id", data_type: "uuid", udt_name: "uuid" },
    { table_name: "orders", column_name: "status", data_type: "character varying", udt_name: "varchar" },
    { table_name: "extra_table", column_name: "extra", data_type: "text", udt_name: "text" },
  ];

  assert.deepEqual(getMissingSchemaColumns(source, target), ["orders.status"]);
});

test("database diagnostic exposes only a safe error code", () => {
  assert.equal(getSafeDatabaseErrorCode({ code: "28P01", message: "do not expose" }), "28P01");
  assert.equal(getSafeDatabaseErrorCode({ code: "bad code with details" }), null);
  assert.equal(getSafeDatabaseErrorCode(new Error("do not expose")), null);
});
