import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function pushSchema() {
  const result = spawnSync(
    "pnpm",
    ["exec", "drizzle-kit", "push", "--config", "./drizzle.config.ts"],
    { cwd: directory, encoding: "utf8", env: process.env },
  );
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  process.stdout.write(result.stdout ?? "");
  process.stderr.write(result.stderr ?? "");
  if (result.error) throw result.error;

  // Some drizzle-kit versions exit with status 0 even when PostgreSQL rejects DDL.
  if (result.status !== 0 || !/Changes applied|No changes detected/i.test(output)) {
    throw new Error(`Drizzle schema push failed (exit ${result.status ?? "unknown"}).`);
  }
}

try {
  pushSchema();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}