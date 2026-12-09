import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { Storage, type File } from "@google-cloud/storage";
import type { ProjectAdminBackup } from "@workspace/api-zod";
import { defaultDatabaseEnvironment } from "@workspace/db";
import { logger } from "./logger";

const REPLIT_SIDECAR_ENDPOINT = "http://127.0.0.1:1106";
const storage = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${REPLIT_SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${REPLIT_SIDECAR_ENDPOINT}/credential`,
      format: { type: "json", subject_token_field_name: "access_token" },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

const BACKUP_PREFIX = "project-backups/postgresql/";
const BACKUP_TIME_ZONE = "Europe/Istanbul";
const BACKUP_TIMES = ["00:00", "12:00"] as const;

export class BackupInProgressError extends Error {
  constructor() {
    super("A project backup is already running.");
    this.name = "BackupInProgressError";
  }
}

type BackupTrigger = "manual" | "scheduled";

type CreateBackupOptions = {
  trigger: BackupTrigger;
  scheduledSlot?: string;
};

function privateBucketLocation(): { bucketName: string; prefix: string } {
  const configured = process.env.PRIVATE_OBJECT_DIR?.trim();
  if (!configured) throw new Error("Private App Storage is not configured.");
  const [bucketName, ...prefixParts] = configured.split("/").filter(Boolean);
  if (!bucketName) throw new Error("Private App Storage bucket is unavailable.");
  return { bucketName, prefix: prefixParts.join("/") };
}

function storageObjectName(relativePath: string): string {
  const { prefix } = privateBucketLocation();
  return [prefix, relativePath].filter(Boolean).join("/");
}

function getBackupFile(id: string, environment: "test" | "live"): File {
  const { bucketName } = privateBucketLocation();
  return storage.bucket(bucketName).file(
    storageObjectName(`${BACKUP_PREFIX}${environment}/${id}.dump`),
  );
}

function compactUtcTimestamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function connectionDetails(connectionString: string): {
  safeConnectionString: string;
  password: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error("PostgreSQL connection settings are invalid.");
  }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
    throw new Error("The configured database is not PostgreSQL.");
  }
  const password = decodeURIComponent(parsed.password);
  parsed.password = "";
  return { safeConnectionString: parsed.toString(), password };
}

function activeDatabase(): {
  connectionString: string;
  environment: "test" | "live";
  schema: "test" | "public";
} {
  const environment = defaultDatabaseEnvironment;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("The active PostgreSQL database connection is not configured.");
  }
  return { connectionString, environment, schema: environment === "test" ? "test" : "public" };
}

export function getIstanbulScheduleSlot(date: Date): string | null {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: BACKUP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const hour = value("hour");
  if (value("minute") !== "00" || (hour !== "00" && hour !== "12")) return null;
  return `${value("year")}-${value("month")}-${value("day")}-${hour}00`;
}

let activeBackup = false;

export async function createProjectPostgresBackup(
  options: CreateBackupOptions,
): Promise<ProjectAdminBackup> {
  if (activeBackup) throw new BackupInProgressError();
  activeBackup = true;
  try {
    const now = new Date();
    const { connectionString, environment, schema } = activeDatabase();
    const id = options.trigger === "scheduled"
      ? `scheduled-${options.scheduledSlot ?? compactUtcTimestamp(now)}`
      : `manual-${compactUtcTimestamp(now)}-${randomUUID()}`;
    const filename = `postgresql-${environment}-${id}.dump`;
    const file = getBackupFile(id, environment);

    if (options.trigger === "scheduled") {
      const [exists] = await file.exists();
      if (exists) {
        throw new Error("A backup already exists for this scheduled time.");
      }
    }

    const { safeConnectionString, password } = connectionDetails(connectionString);
    const childEnvironment = { ...process.env };
    delete childEnvironment.PGPASSWORD;
    if (password) childEnvironment.PGPASSWORD = password;

    const child = spawn(
      process.env.PG_DUMP_PATH || "pg_dump",
      [
        "--format=custom",
        "--no-owner",
        "--no-privileges",
        "--schema",
        schema,
        "--dbname",
        safeConnectionString,
      ],
      { env: childEnvironment, stdio: ["ignore", "pipe", "pipe"] },
    );

    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-4_000);
    });

    const destination = file.createWriteStream({
      resumable: true,
      metadata: {
        contentType: "application/octet-stream",
        metadata: {
          engine: "postgresql",
          environment,
          trigger: options.trigger,
          scheduledSlot: options.scheduledSlot ?? "",
          createdAt: now.toISOString(),
        },
      },
      ...(options.trigger === "scheduled"
        ? { preconditionOpts: { ifGenerationMatch: 0 } }
        : {}),
    });

    const exit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
      (resolve, reject) => {
        child.once("error", reject);
        child.once("close", (code, signal) => resolve({ code, signal }));
      },
    );
    try {
      const result = await Promise.all([
        pipeline(child.stdout, destination),
        exit,
      ]);
      const processResult = result[1];
      if (processResult.code !== 0) {
        const details = stderr.trim();
        throw new Error(
          details
            ? `pg_dump failed: ${details}`
            : `pg_dump ended with ${processResult.signal ?? `exit code ${processResult.code}`}.`,
        );
      }
    } catch (error) {
      child.kill("SIGTERM");
      await file.delete({ ignoreNotFound: true }).catch(() => undefined);
      throw error;
    }

    const [metadata] = await file.getMetadata();
    const createdAt = metadata.timeCreated ?? now.toISOString();
    const sizeBytes = Number(metadata.size);
    if (!Number.isFinite(sizeBytes) || sizeBytes < 1) {
      await file.delete({ ignoreNotFound: true }).catch(() => undefined);
      throw new Error("The completed PostgreSQL backup is empty or invalid.");
    }

    return {
      id,
      engine: "postgresql",
      environment,
      createdAt: new Date(createdAt),
      sizeBytes,
      trigger: options.trigger,
      filename,
    };
  } finally {
    activeBackup = false;
  }
}

export async function listProjectPostgresBackups(): Promise<ProjectAdminBackup[]> {
  const { bucketName } = privateBucketLocation();
  const prefix = storageObjectName(BACKUP_PREFIX);
  const [files] = await storage.bucket(bucketName).getFiles({
    prefix,
    autoPaginate: true,
  });
  const entries = await Promise.all(files.map(async (file) => {
    const relative = file.name.slice(prefix.length);
    const match = /^(test|live)\/([a-zA-Z0-9-]+)\.dump$/.exec(relative);
    if (!match) return null;
    const [, environment, id] = match;
    const metadata = file.metadata;
    const sizeBytes = Number(metadata.size);
    const createdAt = metadata.timeCreated;
    const custom = metadata.metadata as Record<string, string> | undefined;
    const trigger: "scheduled" | "manual" =
      custom?.trigger === "scheduled" ? "scheduled" : "manual";
    if (!createdAt || !Number.isFinite(sizeBytes) || sizeBytes < 1) return null;
    return {
      id,
      engine: "postgresql" as const,
      environment: environment as "test" | "live",
      createdAt: new Date(createdAt),
      sizeBytes,
      trigger,
      filename: `postgresql-${environment}-${id}.dump`,
    };
  }));
  return entries
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()) as ProjectAdminBackup[];
}

export async function findProjectPostgresBackup(
  id: string,
): Promise<{ file: File; filename: string } | null> {
  if (!/^[a-zA-Z0-9-]{10,100}$/.test(id)) return null;
  for (const environment of ["live", "test"] as const) {
    const file = getBackupFile(id, environment);
    const [exists] = await file.exists();
    if (exists) return { file, filename: `postgresql-${environment}-${id}.dump` };
  }
  return null;
}

export function projectBackupScheduleStatus() {
  return {
    automated: process.env.NODE_ENV !== "development",
    scheduleTimeZone: BACKUP_TIME_ZONE,
    scheduleTimes: [...BACKUP_TIMES],
    sqlServerConfigured: false,
    message:
      "PostgreSQL yedekleri Replit’in özel bulut depolamasında tutulur. Düzenli saatlerde güvenilir çalışması için yayın türü her zaman açık VM olmalıdır. Microsoft SQL Server bağlantısı yapılandırılmadı.",
  };
}

export function startProjectBackupScheduler(): void {
  if (process.env.NODE_ENV === "development") return;
  let lastAttemptedSlot: string | null = null;

  const tick = () => {
    const slot = getIstanbulScheduleSlot(new Date());
    if (!slot || slot === lastAttemptedSlot) return;
    lastAttemptedSlot = slot;
    void createProjectPostgresBackup({ trigger: "scheduled", scheduledSlot: slot })
      .then((backup) => {
        logger.info(
          { backupId: backup.id, createdAt: backup.createdAt, sizeBytes: backup.sizeBytes },
          "Scheduled project PostgreSQL backup completed",
        );
      })
      .catch((error) => {
        logger.error({ err: error, scheduledSlot: slot }, "Scheduled project PostgreSQL backup failed");
      });
  };

  tick();
  const timer = setInterval(tick, 30_000);
  timer.unref();
  logger.info(
    { timeZone: BACKUP_TIME_ZONE, times: BACKUP_TIMES },
    "Project PostgreSQL backup scheduler started",
  );
}
