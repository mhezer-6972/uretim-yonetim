import { spawnSync } from "node:child_process";

if (process.env.NODE_ENV !== "development" || process.env.REPLIT_DEPLOYMENT) {
  throw new Error("Test şeması yalnızca geliştirme veritabanında hazırlanabilir.");
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("Geliştirme DATABASE_URL ayarlı değil.");

let connection;
try {
  connection = new URL(databaseUrl);
} catch {
  throw new Error("Geliştirme PostgreSQL bağlantı ayarı geçersiz.");
}
if (!["postgres:", "postgresql:"].includes(connection.protocol)) {
  throw new Error("DATABASE_URL PostgreSQL bağlantısı değil.");
}
const password = decodeURIComponent(connection.password);
connection.password = "";
const safeConnectionString = connection.toString();
const childEnv = { ...process.env };
delete childEnv.PGPASSWORD;
if (password) childEnv.PGPASSWORD = password;

function run(command, args, input) {
  const result = spawnSync(command, args, {
    env: childEnv,
    input,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    // Never echo a connection string or driver output that could contain one.
    throw new Error(`${command} failed while preparing the development Test schema.`);
  }
  return result.stdout ?? "";
}

const exists = run("psql", [
  "-X",
  "-A",
  "-t",
  "-q",
  "--set=ON_ERROR_STOP=1",
  "--dbname",
  safeConnectionString,
  "--command",
  "SELECT EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'test')",
]).trim();

if (exists === "t") {
  console.log("Test şeması zaten var; mevcut kayıtlar ve yapı değiştirilmedi.");
  process.exit(0);
}
if (exists !== "f") {
  throw new Error("Geliştirme veritabanında Test şeması durumu doğrulanamadı.");
}

const publicSchemaDump = run("pg_dump", [
  "--schema-only",
  "--no-owner",
  "--no-privileges",
  "--schema=public",
  "--dbname",
  safeConnectionString,
]);

// PostgreSQL 17 pg_dump emits a setting that PostgreSQL 16 does not recognize.
// All schema-qualified application objects are copied into the isolated schema.
const testSchemaDump = publicSchemaDump
  .replace(/\bpublic\b/g, "test")
  .replace(/^SET transaction_timeout = 0;\r?\n/gm, "");

run("psql", [
  "-X",
  "--quiet",
  "--single-transaction",
  "--set=ON_ERROR_STOP=1",
  "--dbname",
  safeConnectionString,
], testSchemaDump);

console.log("Boş Test şeması, geliştirme veritabanındaki public yapısından oluşturuldu.");
