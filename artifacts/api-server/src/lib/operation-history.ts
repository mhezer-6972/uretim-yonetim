import type { NextFunction, Request, Response } from "express";
import { eq } from "drizzle-orm";
import {
  db,
  companiesTable,
  employeesTable,
  operationHistoryTable,
  getDatabaseEnvironment,
  withDatabaseEnvironment,
} from "@workspace/db";
import { getClerkUserId } from "./clerk-user-id";
import { getCachedProductionAccess } from "./productionAccess";
import { logger } from "./logger";

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const identifier = (value: unknown): value is string =>
  typeof value === "string" && (uuid.test(value) || /^\d{1,18}$/.test(value));

export function operationMetadata(path: string, method: string) {
  const clean = path.split("?")[0].replace(/^\/api(?=\/|$)/, "");
  const first = clean.split("/").filter(Boolean)[0] ?? "";
  const modules: Record<string, string> = {
    stock: "stock",
    "stock-cards": "stock",
    "stock-groups": "stock",
    "stock-balances": "stock",
    warehouses: "stock",
    "stock-movements": "stock",
    "stock-counts": "stock",
    "stock-units": "stock",
    orders: "orders",
    "work-orders": "work_orders",
    production: "production",
    recipes: "recipes",
    "mrp-recipes": "recipes",
    mrp: "mrp",
    shipments: "shipments",
    invoices: "invoices",
    accounts: "accounts",
    reports: "reports",
    settings: "settings",
    employees: "organization",
    branches: "organization",
    companies: "organization",
    organization: "organization",
    stations: "production",
    shifts: "production",
    "work-centers": "production",
    operations: "production",
    "production-configuration": "production",
    "production-stations": "production",
    "production-shifts": "production",
    "station-capacities": "production",
    "inventory-balances": "production",
    "operation-definitions": "production",
    dashboard: "dashboard",
    activities: "dashboard",
    "membership-invitations": "organization",
    "membership-email-invitations": "organization",
    "employee-email-invitations": "organization",
    accounting: "accounting",
  };
  const module = modules[first] ?? "other";
  const action = /\/oauth\/callback$/.test(clean)
    ? "process"
    : /^(GET|HEAD)$/.test(method)
      ? "read"
      : method === "DELETE"
        ? "delete"
        : /^(PUT|PATCH)$/.test(method)
          ? "update"
          : /\/(preview|import|reset|approve|cancel|void|accept|start|pause|finish|complete|post|scan|status|test-workspace|poll|disconnect)(\/|$)/.test(
                clean,
              )
            ? "process"
            : method === "POST"
              ? "create"
              : "process";
  // Paths are route templates, never query strings, invitation keys or uploaded filenames.
  const staticSegments = new Set([
    ...Object.keys(modules),
    "summary",
    "context",
    "database",
    "test-workspace",
    "operation-history",
    "branding",
    "logo",
    "mail-integration",
    "oauth",
    "callback",
    "connect",
    "disconnect",
    "connection",
    "poll",
    "authorization-alert",
    "notification",
    "autopilot",
    "shipment-parameters",
    "document-numbers",
    "hourly-wage",
    "exchange-rates",
    "exchange-rate",
    "carton-labels",
    "components",
    "operations",
    "execution",
    "status",
    "stock-receipt",
    "cartons",
    "void",
    "cancel",
    "post",
    "scan",
    "import",
    "export",
    "preview",
    "reset",
    "start",
    "pause",
    "finish",
    "complete",
    "accept",
    "approve",
    "invitations",
    "membership-invitations",
    "photo",
    "image",
    "upload",
    "balance",
    "balances",
    "items",
    "transactions",
    "ledger",
    "settings",
    "snapshot",
    "test-data",
    "permissions",
  ]);
  const parts = clean.split("/").filter(Boolean);
  return {
    module,
    action,
    path: `/${parts.map((part) => (staticSegments.has(part) ? part : identifier(part) ? ":id" : ":value")).join("/")}`.slice(
      0,
      500,
    ),
    recordId: parts.some((part) => /invitation|oauth/.test(part))
      ? null
      : (parts.find((part) => identifier(part)) ?? null),
  };
}

async function actorSnapshot(req: Request, res: Response, actorId: string) {
  const access = getCachedProductionAccess(res);
  if (access)
    return {
      ownerId: access.ownerId,
      companyId: access.companyId,
      branchId: access.branchId,
      actorId: access.actorId,
      actorName: access.actorName,
      actorRole: access.role,
    };
  // Identity comes only from the authenticated subject and trusted membership, not a request body/header.
  const [employee] = await db
    .select()
    .from(employeesTable)
    .where(eq(employeesTable.clerkUserId, actorId))
    .limit(1);
  if (employee)
    return {
      ownerId: employee.ownerId,
      companyId: employee.companyId,
      branchId: employee.branchId,
      actorId,
      actorName: `${employee.name} ${employee.surname}`.trim(),
      actorRole: employee.role,
    };
  const [company] = await db
    .select({ id: companiesTable.id })
    .from(companiesTable)
    .where(eq(companiesTable.ownerId, actorId))
    .limit(1);
  return {
    ownerId: actorId,
    companyId: company?.id ?? null,
    branchId: null,
    actorId,
    actorName: "Firma sahibi",
    actorRole: "admin",
  };
}

function safeDatabaseErrorInfo(error: unknown) {
  let current: unknown = error;
  let databaseErrorCode: string | undefined;
  for (let depth = 0; depth < 3; depth += 1) {
    if (typeof current !== "object" || current === null) break;
    if ("code" in current && typeof current.code === "string") {
      databaseErrorCode = current.code;
      break;
    }
    current = "cause" in current ? current.cause : undefined;
  }
  return {
    databaseErrorType: error instanceof Error ? error.name : typeof error,
    ...(databaseErrorCode ? { databaseErrorCode } : {}),
  };
}

export async function operationHistoryMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const actorId = getClerkUserId(req);
  if (
    !actorId ||
    req.method === "OPTIONS" ||
    req.path.startsWith("/settings/operation-history") ||
    req.path === "/healthz"
  ) {
    next();
    return;
  }
  const environment = getDatabaseEnvironment();
  const metadata = operationMetadata(req.path, req.method);
  const started = Date.now();
  let id: string;
  let failureStage: "actor_snapshot" | "history_insert" = "actor_snapshot";
  try {
    const actor = await actorSnapshot(req, res, actorId);
    failureStage = "history_insert";
    const [entry] = await db
      .insert(operationHistoryTable)
      .values({
        ...actor,
        ...metadata,
        environment,
        method: req.method,
        details: "İşlem başlatıldı; sonuç bekleniyor.",
      })
      .returning({ id: operationHistoryTable.id });
    id = entry!.id;
  } catch (error) {
    logger.error(
      {
        environment,
        module: metadata.module,
        method: req.method,
        path: metadata.path,
        failureStage,
        ...safeDatabaseErrorInfo(error),
      },
      "İşlem geçmişi başlangıç kaydı oluşturulamadı; istek çalıştırılmadı.",
    );
    res
      .status(503)
      .json({
        error:
          "İşlem geçmişi kaydı oluşturulamadığı için işlem başlatılmadı. Lütfen tekrar deneyin.",
      });
    return;
  }

  // Persist the attempt BEFORE invoking the handler. Crashes leave a visible pending entry, not a lost operation.
  let completed = false;
  let responseId: string | null = null;
  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (body && typeof body === "object" && "id" in body && identifier(body.id))
      responseId = body.id;
    return originalJson(body);
  }) as Response["json"];
  const finish = async (statusCode: number) => {
    const route =
      typeof req.route?.path === "string" ? req.route.path : metadata.path;
    const target = Object.entries(req.params ?? {}).find(
      ([key, value]) =>
        /^(id|orderId|workOrderId|stockCardId|invoiceId|shipmentId|recipeId|employeeId|cartonId|accountId|warehouseId|stationId|operationId)$/.test(
          key,
        ) && identifier(value),
    );
    const recordId = target
      ? String(target[1])
      : (responseId ?? metadata.recordId);
    const actionNames: Record<string, string> = {
      read: "Görüntüleme",
      create: "Oluşturma",
      update: "Güncelleme",
      delete: "Silme",
      process: "İşlem",
    };
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await withDatabaseEnvironment(environment, () =>
          db
            .update(operationHistoryTable)
            .set({
              statusCode,
              recordId,
              path: route.slice(0, 500),
              durationMs: Math.min(2147483647, Date.now() - started),
              details: `${actionNames[metadata.action]} ${statusCode === 499 ? "istemci bağlantısı kapandı" : statusCode >= 400 ? "başarısız" : "tamamlandı"}.`,
            })
            .where(eq(operationHistoryTable.id, id)),
        );
        return true;
      } catch {
        if (attempt < 2)
          await new Promise((resolve) =>
            setTimeout(resolve, 100 * (attempt + 1)),
          );
      }
    }
    logger.error(
      { historyId: id, environment },
      "İşlem sonucu kaydedilemedi; başlangıç kaydı geçmişte bekliyor olarak korundu.",
    );
    return false;
  };
  const originalEnd = res.end.bind(res);
  res.end = ((...args: Parameters<Response["end"]>) => {
    if (completed) return res;
    completed = true;
    void finish(res.statusCode)
      .then((recorded) => {
        if (!res.headersSent)
          res.setHeader(
            "X-Operation-History",
            recorded ? "recorded" : "pending",
          );
      })
      .finally(() => {
        originalEnd(...args);
      });
    return res;
  }) as Response["end"];
  res.once("close", () => {
    if (!completed) {
      completed = true;
      void finish(499);
    }
  });
  next();
}

export async function recordSystemOperation(
  transaction: Pick<typeof db, "insert">,
  input: {
    ownerId: string;
    module: string;
    action: string;
    recordId: string;
    details: string;
    statusCode?: number;
  },
) {
  await transaction.insert(operationHistoryTable).values({
    ...input,
    actorId: "system:autopilot",
    actorName: "Otopilot / Gmail",
    actorRole: "system",
    environment: getDatabaseEnvironment(),
    source: "autopilot",
    method: "SYSTEM",
    path: "/autopilot/order-import",
    statusCode: input.statusCode ?? 200,
  });
}
