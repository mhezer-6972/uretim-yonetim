import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { AsyncLocalStorage } from "node:async_hooks";
import * as schema from "./schema";
import { getMissingSchemaColumns, getSafeDatabaseErrorCode } from "./database-availability";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

export type DatabaseEnvironment = "test" | "live";
const primaryPool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 8000 });
const primaryDb = drizzle(primaryPool, { schema });
// Test and Live share the Replit-managed PostgreSQL instance, but never its
// tables: Test connections resolve unqualified names only inside schema "test".
const testPool = new Pool({
  connectionString: process.env.DATABASE_URL,
  options: "-c search_path=test",
  connectionTimeoutMillis: 8000,
});
const testDb = drizzle(testPool, { schema });
const context = new AsyncLocalStorage<DatabaseEnvironment>();
export function resolveDefaultDatabaseEnvironment(
  nodeEnv = process.env.NODE_ENV,
  localDualDatabase = process.env.LOCAL_DUAL_DATABASE,
): DatabaseEnvironment {
  if (nodeEnv === "development" && localDualDatabase === "true") return "live";
  return nodeEnv === "development" ? "test" : "live";
}
export const defaultDatabaseEnvironment = resolveDefaultDatabaseEnvironment();

export function getDatabaseEnvironment(): DatabaseEnvironment {
  return context.getStore() ?? defaultDatabaseEnvironment;
}

export function withDatabaseEnvironment<T>(environment: DatabaseEnvironment, work: () => T): T {
  if (environment === "live" && defaultDatabaseEnvironment === "test") {
    throw new Error("Geliştirme ortamının canlı veritabanı bağlantısı yok.");
  }
  return context.run(environment, work);
}

// Background jobs use the deployment's primary connection. Only an explicitly
// scoped HTTP request can select the isolated Test schema.
function currentPool() {
  return (context.getStore() ?? defaultDatabaseEnvironment) === "test"
    ? testPool!
    : primaryPool;
}
function currentDb() {
  return (context.getStore() ?? defaultDatabaseEnvironment) === "test"
    ? testDb!
    : primaryDb;
}
export const pool: typeof primaryPool = new Proxy(primaryPool, {
  get(_target, key) {
    const selected = currentPool();
    const value = Reflect.get(selected, key, selected);
    return typeof value === "function" ? value.bind(selected) : value;
  },
});
export const db: typeof primaryDb = new Proxy(primaryDb, {
  get(_target, key) {
    const selected = currentDb();
    const value = Reflect.get(selected, key, selected);
    return typeof value === "function" ? value.bind(selected) : value;
  },
});

export type TestDatabaseDiagnosticStatus =
  | "available"
  | "missing_connection"
  | "same_database"
  | "connection_failed"
  | "schema_mismatch";

export type TestDatabaseDiagnostic = {
  status: TestDatabaseDiagnosticStatus;
  missingColumnCount: number;
  missingColumns: string[];
  errorCode: string | null;
};

type DatabaseAvailability = {
  testAvailable: boolean;
  liveAvailable: boolean;
  testDiagnostic: TestDatabaseDiagnostic;
};

const emptyTestDiagnostic = (status: TestDatabaseDiagnosticStatus): TestDatabaseDiagnostic => ({
  status,
  missingColumnCount: 0,
  missingColumns: [],
  errorCode: null,
});

let availability: Promise<DatabaseAvailability> | undefined;
let availabilityExpiresAt = 0;
export function getDatabaseAvailability() {
  if (Date.now() >= availabilityExpiresAt) {
    availability = undefined;
    availabilityExpiresAt = Date.now() + 30_000;
  }
  availability ??= (async () => {
    try {
      const [sourceSchema, testSchema] = await Promise.all([
        primaryPool.query(
          "select table_name, column_name, data_type, udt_name from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position",
        ),
        testPool.query(
          "select table_name, column_name, data_type, udt_name from information_schema.columns where table_schema = 'test' order by table_name, ordinal_position",
        ),
      ]);
      if (testSchema.rows.length === 0) {
        return {
          testAvailable: false,
          liveAvailable: defaultDatabaseEnvironment === "live",
          testDiagnostic: emptyTestDiagnostic("schema_mismatch"),
        };
      }
      const missingColumns = getMissingSchemaColumns(sourceSchema.rows, testSchema.rows);
      if (missingColumns.length > 0) {
        return {
          testAvailable: false,
          liveAvailable: defaultDatabaseEnvironment === "live",
          testDiagnostic: {
            status: "schema_mismatch",
            missingColumnCount: missingColumns.length,
            missingColumns: missingColumns.slice(0, 12),
            errorCode: null,
          },
        };
      }
      return {
        testAvailable: true,
        // Preview has no production connection; never call its public schema Live.
        liveAvailable: defaultDatabaseEnvironment === "live",
        testDiagnostic: emptyTestDiagnostic("available"),
      };
    } catch (error) {
      // No credentials, hostnames, or PostgreSQL error details leave this module.
      return {
        testAvailable: false,
        liveAvailable: defaultDatabaseEnvironment === "live",
        testDiagnostic: {
          ...emptyTestDiagnostic("connection_failed"),
          errorCode: getSafeDatabaseErrorCode(error),
        },
      };
    }
  })();
  return availability;
}

export * from "./schema";
export { getMissingSchemaColumns, getSafeDatabaseErrorCode } from "./database-availability";
