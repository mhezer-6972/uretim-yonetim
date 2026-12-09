import { Router, type IRouter, type Request, type Response } from "express";
import {
  getBranchContactDetails,
  getCompanyProfileDetails,
  organizationContactDetailsAvailable,
} from "../lib/organization-contact-details";
import { clerkClient } from "@clerk/express";
import { and, count, desc, eq, inArray, isNotNull, max, ne, or, sql } from "drizzle-orm";
import {
  branchesTable,
  accountingResponsibilityCentersTable,
  companiesTable,
  db,
  defaultDatabaseEnvironment,
  employeesTable,
  getDatabaseAvailability,
  mailIntegrationSettingsTable,
  operationHistoryTable,
  stockCardsTable,
  stockCountItemsTable,
  stockCountsTable,
  stockCostInitializationsTable,
  stockCostLayersTable,
  stockMovementsTable,
  stockLocationsTable,
  warehousesTable,
  workOrdersTable,
  withDatabaseEnvironment,
  type DatabaseEnvironment,
} from "@workspace/db";
import {
  AssignProjectAdminUserAccessBody,
  AssignProjectAdminUserAccessResponse,
  AddProjectAdminBody,
  CreateProjectAdminBackupResponse,
  DownloadProjectAdminBackupParams,
  GetProjectAdminBackupsResponse,
  GetProjectAdminAccessResponse,
  GetProjectAdminInventoryQueryParams,
  GetProjectAdminInventoryResponse,
  GetProjectAdminCompanyDetailsQueryParams,
  GetProjectAdminCompanyDetailsResponse,
  GetProjectAdminUserDirectoryQueryParams,
  GetProjectAdminUserDirectoryResponse,
  GetProjectAdminOverviewResponse,
  GetProjectAdminSettingsResponse,
  GetProjectAdminUsersQueryParams,
  GetProjectAdminUsersResponse,
  RemoveProjectAdminQueryParams,
  RevokeProjectAdminUserAccessBody,
  UpdateProjectAdminSettingsBody,
  UpdateProjectAdminSettingsResponse,
  type ProjectAdmin,
  type ProjectAdminSettings,
} from "@workspace/api-zod";
import { getClerkUserId } from "../lib/clerk-user-id";
import {
  BackupInProgressError,
  createProjectPostgresBackup,
  findProjectPostgresBackup,
  listProjectPostgresBackups,
  projectBackupScheduleStatus,
} from "../lib/project-backups";
import {
  migrateProjectAdminPrivateMetadata,
  PROJECT_ADMIN_METADATA_KEY,
} from "../lib/project-admin-metadata";
import {
  ACCOUNTING_NAVIGATION_KEYS,
  DEFAULT_PROJECT_ADMIN_SETTINGS,
  PROJECT_NAVIGATION_KEYS,
  QUICK_ACCESS_KEYS,
  isProjectAdminMenuKey,
  normalizeProjectAdminSettings,
} from "../lib/project-admin-settings";

const router: IRouter = Router();

function inventoryBalanceKey(stockCardId: string, warehouseId: string): string {
  return `${stockCardId}:${warehouseId}`;
}

function roundedQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function roundedMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

type ProjectAdminState = {
  admins: ProjectAdmin[];
  settings: ProjectAdminSettings;
};

type ClerkUser = Awaited<ReturnType<typeof clerkClient.users.getUser>>;

type CompanyOverview = {
  id: string;
  environment: DatabaseEnvironment;
  code: string;
  name: string;
  createdAt: string;
  branchCount: number;
  activeEmployeeCount: number;
  inactiveEmployeeCount: number;
  mailStatus: "not_configured" | "disabled" | "connected" | "authorization_needed" | "incomplete";
  mailProvider: "gmail" | "imap" | null;
  lastActivityAt: string | null;
};

function emptyEnvironmentOverview(
  environment: DatabaseEnvironment,
  unavailableReason: string,
) {
  return {
    environment,
    available: false,
    unavailableReason,
    companyCount: 0,
    tenantCount: 0,
    branchCount: 0,
    activeEmployeeCount: 0,
    inactiveEmployeeCount: 0,
    connectedMailCount: 0,
    authorizationNeededMailCount: 0,
    recentOperationCount: 0,
    lastOperationAt: null,
  };
}

async function readProjectAdminEnvironment(
  environment: DatabaseEnvironment,
): Promise<{
  summary: ReturnType<typeof emptyEnvironmentOverview> | Record<string, unknown>;
  companies: CompanyOverview[];
}> {
  return withDatabaseEnvironment(environment, async () => {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [
      companyRows,
      companyTotalRows,
      branchRows,
      employeeRows,
      mailRows,
      operationRows,
      companyActivityRows,
    ] = await Promise.all([
      db
        .select({
          id: companiesTable.id,
          ownerId: companiesTable.ownerId,
          code: companiesTable.code,
          name: companiesTable.name,
          createdAt: companiesTable.createdAt,
        })
        .from(companiesTable)
        .orderBy(desc(companiesTable.createdAt))
        .limit(500),
      db
        .select({
          companyCount: count(),
          tenantCount: sql<number>`count(distinct ${companiesTable.ownerId})::int`,
        })
        .from(companiesTable),
      db
        .select({
          companyId: branchesTable.companyId,
          amount: count(),
        })
        .from(branchesTable)
        .groupBy(branchesTable.companyId),
      db
        .select({
          companyId: employeesTable.companyId,
          status: employeesTable.status,
          amount: count(),
        })
        .from(employeesTable)
        .groupBy(employeesTable.companyId, employeesTable.status),
      db
        .select({
          ownerId: mailIntegrationSettingsTable.ownerId,
          mailEnabled: mailIntegrationSettingsTable.mailEnabled,
          mailProvider: mailIntegrationSettingsTable.mailProvider,
          reauthorizationRequired: mailIntegrationSettingsTable.reauthorizationRequired,
          gmailCredentialPresent: sql<boolean>`(
            ${mailIntegrationSettingsTable.connectedEmail} is not null
            and ${mailIntegrationSettingsTable.refreshTokenCiphertext} is not null
          )`,
          imapCredentialPresent: sql<boolean>`(
            ${mailIntegrationSettingsTable.imapEmail} is not null
            and ${mailIntegrationSettingsTable.imapHost} is not null
            and ${mailIntegrationSettingsTable.imapUsername} is not null
            and ${mailIntegrationSettingsTable.imapPasswordCiphertext} is not null
          )`,
        })
        .from(mailIntegrationSettingsTable),
      db
        .select({
          recentOperationCount: sql<number>`count(*) filter (where ${operationHistoryTable.occurredAt} >= ${since})::int`,
          lastOperationAt: max(operationHistoryTable.occurredAt),
        })
        .from(operationHistoryTable),
      db
        .select({
          companyId: operationHistoryTable.companyId,
          lastActivityAt: max(operationHistoryTable.occurredAt),
        })
        .from(operationHistoryTable)
        .where(isNotNull(operationHistoryTable.companyId))
        .groupBy(operationHistoryTable.companyId),
    ]);

    const branchesByCompany = new Map(
      branchRows.map((row) => [row.companyId, Number(row.amount)]),
    );
    const employeesByCompany = new Map<
      string,
      { active: number; inactive: number }
    >();
    for (const row of employeeRows) {
      const counts = employeesByCompany.get(row.companyId) ?? {
        active: 0,
        inactive: 0,
      };
      if (row.status === "active") counts.active = Number(row.amount);
      else counts.inactive = Number(row.amount);
      employeesByCompany.set(row.companyId, counts);
    }

    const mailByOwner = new Map(mailRows.map((row) => [row.ownerId, row]));
    const activityByCompany = new Map(
      companyActivityRows.map((row) => [
        row.companyId!,
        row.lastActivityAt?.toISOString() ?? null,
      ]),
    );
    const getMailStatus = (ownerId: string): CompanyOverview["mailStatus"] => {
      const mail = mailByOwner.get(ownerId);
      if (!mail) return "not_configured";
      if (!mail.mailEnabled) return "disabled";
      if (mail.reauthorizationRequired) return "authorization_needed";
      const connected =
        mail.mailProvider === "gmail"
          ? mail.gmailCredentialPresent
          : mail.imapCredentialPresent;
      return connected ? "connected" : "incomplete";
    };

    const companies: CompanyOverview[] = companyRows.map((company) => {
      const employeeCounts = employeesByCompany.get(company.id);
      const mail = mailByOwner.get(company.ownerId);
      return {
        id: company.id,
        environment,
        code: company.code,
        name: company.name,
        createdAt: company.createdAt.toISOString(),
        branchCount: branchesByCompany.get(company.id) ?? 0,
        activeEmployeeCount: employeeCounts?.active ?? 0,
        inactiveEmployeeCount: employeeCounts?.inactive ?? 0,
        mailStatus: getMailStatus(company.ownerId),
        mailProvider: mail?.mailProvider ?? null,
        lastActivityAt: activityByCompany.get(company.id) ?? null,
      };
    });
    const allMailStatuses = [...mailByOwner.keys()].map(getMailStatus);
    const activeEmployeeCount = employeeRows
      .filter((row) => row.status === "active")
      .reduce((total, row) => total + Number(row.amount), 0);
    const inactiveEmployeeCount = employeeRows
      .filter((row) => row.status !== "active")
      .reduce((total, row) => total + Number(row.amount), 0);
    const operationSummary = operationRows[0];
    const companyTotals = companyTotalRows[0];

    return {
      companies,
      summary: {
        environment,
        available: true,
        unavailableReason: null,
        companyCount: Number(companyTotals?.companyCount ?? 0),
        tenantCount: Number(companyTotals?.tenantCount ?? 0),
        branchCount: branchRows.reduce(
          (total, row) => total + Number(row.amount),
          0,
        ),
        activeEmployeeCount,
        inactiveEmployeeCount,
        connectedMailCount: allMailStatuses.filter(
          (status) => status === "connected",
        ).length,
        authorizationNeededMailCount: allMailStatuses.filter(
          (status) => status === "authorization_needed",
        ).length,
        recentOperationCount: Number(
          operationSummary?.recentOperationCount ?? 0,
        ),
        lastOperationAt:
          operationSummary?.lastOperationAt?.toISOString() ?? null,
      },
    };
  });
}

function configuredRootEmail(): string | null {
  const email = process.env.PROJECT_ADMIN_ROOT_EMAIL?.trim().toLowerCase();
  return email || null;
}

function verifiedEmails(user: ClerkUser): string[] {
  return user.emailAddresses
    .filter((address) => address.verification?.status === "verified")
    .map((address) => address.emailAddress.trim().toLowerCase())
    .filter(Boolean);
}

async function getRootUser(rootEmail: string): Promise<ClerkUser | null> {
  const matches = await clerkClient.users.getUserList({
    emailAddress: [rootEmail],
    limit: 10,
  });
  return matches.data.find((user) => verifiedEmails(user).includes(rootEmail)) ?? null;
}

async function migratePreviousRootState(
  rootUser: ClerkUser,
  rootEmail: string,
): Promise<ClerkUser> {
  const previousRootEmail = process.env.PROJECT_ADMIN_PREVIOUS_ROOT_EMAIL
    ?.trim()
    .toLowerCase();
  if (!previousRootEmail || previousRootEmail === rootEmail) return rootUser;

  const previousRootUser = await getRootUser(previousRootEmail);
  if (!previousRootUser || previousRootUser.id === rootUser.id) return rootUser;

  const migration = migrateProjectAdminPrivateMetadata(
    previousRootUser.privateMetadata as Record<string, unknown>,
    rootUser.privateMetadata as Record<string, unknown>,
    previousRootUser.id,
  );
  if (!migration.changed) return rootUser;

  return clerkClient.users.updateUserMetadata(rootUser.id, {
    privateMetadata: migration.privateMetadata,
  });
}

function readAdmins(value: unknown): ProjectAdmin[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): ProjectAdmin[] => {
    if (!entry || typeof entry !== "object") return [];
    const candidate = entry as Record<string, unknown>;
    if (
      typeof candidate.userId !== "string" ||
      typeof candidate.email !== "string" ||
      typeof candidate.name !== "string"
    ) {
      return [];
    }
    return [{
      userId: candidate.userId,
      email: candidate.email.trim().toLowerCase(),
      name: candidate.name,
    }];
  });
}

function readState(rootUser: ClerkUser): ProjectAdminState {
  const privateMetadata = rootUser.privateMetadata as Record<string, unknown>;
  const raw = privateMetadata[PROJECT_ADMIN_METADATA_KEY];
  if (!raw || typeof raw !== "object") {
    return { admins: [], settings: DEFAULT_PROJECT_ADMIN_SETTINGS };
  }
  const value = raw as Record<string, unknown>;
  const admins = readAdmins(value.admins);
  const settings = normalizeProjectAdminSettings(value.settings);
  return { admins, settings };
}

async function writeState(
  rootUser: ClerkUser,
  state: ProjectAdminState,
): Promise<ClerkUser> {
  const privateMetadata = rootUser.privateMetadata as Record<string, unknown>;
  return clerkClient.users.updateUserMetadata(rootUser.id, {
    privateMetadata: {
      ...privateMetadata,
      [PROJECT_ADMIN_METADATA_KEY]: state,
    },
  });
}

async function resolveAdminContext(
  req: Request,
  res: Response,
): Promise<{
  userId: string;
  rootEmail: string;
  rootUser: ClerkUser;
  isRootAdmin: boolean;
  isProjectAdmin: boolean;
  state: ProjectAdminState;
} | null> {
  const userId = getClerkUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Oturum açmanız gerekiyor." });
    return null;
  }

  const rootEmail = configuredRootEmail();
  if (!rootEmail) {
    res.status(503).json({ error: "Proje ana yöneticisi henüz tanımlanmadı." });
    return null;
  }

  const [resolvedRootUser, currentUser] = await Promise.all([
    getRootUser(rootEmail),
    clerkClient.users.getUser(userId),
  ]);
  if (!resolvedRootUser) {
    res.status(503).json({ error: "Tanımlı proje ana yöneticisi hesabı bulunamadı." });
    return null;
  }

  const rootUser = await migratePreviousRootState(resolvedRootUser, rootEmail);
  const state = readState(rootUser);
  const isRootAdmin = userId === rootUser.id &&
    verifiedEmails(currentUser).includes(rootEmail);
  const isProjectAdmin = isRootAdmin ||
    state.admins.some((admin) => admin.userId === userId);

  return {
    userId,
    rootEmail,
    rootUser,
    isRootAdmin,
    isProjectAdmin,
    state,
  };
}

function accessPayload(
  context: NonNullable<Awaited<ReturnType<typeof resolveAdminContext>>>,
) {
  return GetProjectAdminAccessResponse.parse({
    isProjectAdmin: context.isProjectAdmin,
    isRootAdmin: context.isRootAdmin,
    rootEmail: context.isProjectAdmin ? context.rootEmail : null,
    admins: context.isProjectAdmin ? context.state.admins : [],
  });
}

function requireProjectAdmin(
  context: NonNullable<Awaited<ReturnType<typeof resolveAdminContext>>>,
  res: Response,
): boolean {
  if (context.isProjectAdmin) return true;
  res.status(403).json({ error: "Bu bölüme yalnızca proje yöneticileri erişebilir." });
  return false;
}

function requireRootAdmin(
  context: NonNullable<Awaited<ReturnType<typeof resolveAdminContext>>>,
  res: Response,
): boolean {
  if (context.isRootAdmin) return true;
  res.status(403).json({ error: "Proje yöneticisi yetkisini yalnızca ana yönetici verebilir." });
  return false;
}

router.get("/access", async (req, res): Promise<void> => {
  try {
    const context = await resolveAdminContext(req, res);
    if (!context) return;
    res.json(accessPayload(context));
  } catch (error) {
    req.log.error({ err: error }, "Could not resolve project administrator access");
    res.status(503).json({ error: "Proje yönetici bilgileri şu anda alınamıyor." });
  }
});

router.get("/overview", async (req, res): Promise<void> => {
  try {
    const context = await resolveAdminContext(req, res);
    if (!context || !requireProjectAdmin(context, res)) return;

    const availability = await getDatabaseAvailability();
    const environmentRows = await Promise.all(
      (["live", "test"] as const).map(async (environment) => {
        const available =
          environment === "live"
            ? availability.liveAvailable
            : availability.testAvailable;
        if (!available) {
          const reason =
            environment === "live"
              ? "Canlı veritabanı bağlantısı bu çalışma alanında etkin değil."
              : "Test bağlantısı kullanılamıyor, canlıyla aynı veritabanına yöneliyor veya şeması uyumlu değil.";
          return {
            summary: emptyEnvironmentOverview(environment, reason),
            companies: [] as CompanyOverview[],
          };
        }

        try {
          return await readProjectAdminEnvironment(environment);
        } catch (error) {
          req.log.warn(
            { err: error, environment },
            "Could not read project administration database overview",
          );
          return {
            summary: emptyEnvironmentOverview(
              environment,
              "Veritabanı bağlantısı veya gerekli tablolar doğrulanamadı.",
            ),
            companies: [] as CompanyOverview[],
          };
        }
      }),
    );

    const response = GetProjectAdminOverviewResponse.parse({
      generatedAt: new Date().toISOString(),
      activeEnvironment: defaultDatabaseEnvironment,
      environments: environmentRows.map((row) => row.summary),
      companies: environmentRows.flatMap((row) => row.companies),
      backup: {
        status: "partial",
        automated: process.env.NODE_ENV !== "development",
        message: projectBackupScheduleStatus().message,
      },
    });
    res.json(response);
  } catch (error) {
    req.log.error({ err: error }, "Could not load project administration overview");
    res.status(503).json({ error: "Proje özeti şu anda alınamıyor." });
  }
});

router.get("/company", async (req, res): Promise<void> => {
  try {
    const context = await resolveAdminContext(req, res);
    if (!context || !requireProjectAdmin(context, res)) return;
    const parsedQuery = GetProjectAdminCompanyDetailsQueryParams.safeParse(req.query);
    if (!parsedQuery.success) {
      res.status(400).json({ error: parsedQuery.error.message });
      return;
    }
    const { environment, companyId } = parsedQuery.data;
    const availability = await getDatabaseAvailability();
    if (!(environment === "live" ? availability.liveAvailable : availability.testAvailable)) {
      res.status(503).json({ error: "Seçilen veritabanı ortamı şu anda kullanılamıyor." });
      return;
    }

    const details = await withDatabaseEnvironment(environment, async () => {
      const startedAt = Date.now();
      const [companyRows] = await Promise.all([
        db.select({
          id: companiesTable.id,
          ownerId: companiesTable.ownerId,
          code: companiesTable.code,
          name: companiesTable.name,
          createdAt: companiesTable.createdAt,
        }).from(companiesTable).where(eq(companiesTable.id, companyId)).limit(1),
        db.execute(sql`select 1`),
      ]);
      const latencyMs = Math.max(0, Date.now() - startedAt);
      const company = companyRows[0];
      if (!company) return null;

      const [databaseSizeResult, branches, employees, mailRows, responsibilityRows, activity] = await Promise.all([
        db.execute(sql`select pg_database_size(current_database())::text as bytes`),
        db.select().from(branchesTable).where(and(eq(branchesTable.companyId, company.id), eq(branchesTable.ownerId, company.ownerId))).orderBy(branchesTable.code),
        db.select().from(employeesTable).where(and(eq(employeesTable.companyId, company.id), eq(employeesTable.ownerId, company.ownerId))).orderBy(employeesTable.status, employeesTable.name),
        db.select({
          mailEnabled: mailIntegrationSettingsTable.mailEnabled,
          mailProvider: mailIntegrationSettingsTable.mailProvider,
          reauthorizationRequired: mailIntegrationSettingsTable.reauthorizationRequired,
          connectedEmail: mailIntegrationSettingsTable.connectedEmail,
          senderEmail: mailIntegrationSettingsTable.senderEmail,
          imapEmail: mailIntegrationSettingsTable.imapEmail,
          imapHost: mailIntegrationSettingsTable.imapHost,
          notificationEmail: mailIntegrationSettingsTable.notificationEmail,
          pollIntervalMinutes: mailIntegrationSettingsTable.pollIntervalMinutes,
          lastMailPollAt: mailIntegrationSettingsTable.lastMailPollAt,
          autopilotEnabled: mailIntegrationSettingsTable.autopilotEnabled,
          notifyOnAutomaticWorkOrder: mailIntegrationSettingsTable.notifyOnAutomaticWorkOrder,
          refreshTokenCiphertext: mailIntegrationSettingsTable.refreshTokenCiphertext,
          imapPasswordCiphertext: mailIntegrationSettingsTable.imapPasswordCiphertext,
          updatedAt: mailIntegrationSettingsTable.updatedAt,
        }).from(mailIntegrationSettingsTable).where(eq(mailIntegrationSettingsTable.ownerId, company.ownerId)).limit(1),
        db.select({
          id: accountingResponsibilityCentersTable.id,
          code: accountingResponsibilityCentersTable.code,
          name: accountingResponsibilityCentersTable.name,
          active: accountingResponsibilityCentersTable.active,
          branchId: accountingResponsibilityCentersTable.branchId,
        }).from(accountingResponsibilityCentersTable).where(eq(accountingResponsibilityCentersTable.ownerId, company.ownerId)).orderBy(accountingResponsibilityCentersTable.code),
        db.select({
          id: operationHistoryTable.id,
          actorName: operationHistoryTable.actorName,
          actorRole: operationHistoryTable.actorRole,
          module: operationHistoryTable.module,
          action: operationHistoryTable.action,
          method: operationHistoryTable.method,
          path: operationHistoryTable.path,
          recordId: operationHistoryTable.recordId,
          details: operationHistoryTable.details,
          statusCode: operationHistoryTable.statusCode,
          durationMs: operationHistoryTable.durationMs,
          occurredAt: operationHistoryTable.occurredAt,
        }).from(operationHistoryTable).where(and(
          eq(operationHistoryTable.ownerId, company.ownerId),
          eq(operationHistoryTable.companyId, company.id),
          eq(operationHistoryTable.environment, environment),
        )).orderBy(desc(operationHistoryTable.occurredAt)).limit(100),
      ]);
      const branchIds = branches.map((branch) => branch.id);
      const contactDetailsAvailable = await organizationContactDetailsAvailable();
      const [companyProfiles, branchContacts] = await Promise.all([
        getCompanyProfileDetails(company.ownerId, [company.id], contactDetailsAvailable),
        getBranchContactDetails(company.ownerId, branchIds, contactDetailsAvailable),
      ]);
      const companyProfile = companyProfiles.get(company.id);
      const warehouses = branchIds.length
        ? await db.select().from(warehousesTable).where(and(eq(warehousesTable.ownerId, company.ownerId), inArray(warehousesTable.branchId, branchIds))).orderBy(warehousesTable.code)
        : [];
      const warehouseIds = warehouses.map((warehouse) => warehouse.id);
      const locations = warehouseIds.length
        ? await db.select().from(stockLocationsTable).where(and(eq(stockLocationsTable.ownerId, company.ownerId), inArray(stockLocationsTable.warehouseId, warehouseIds))).orderBy(stockLocationsTable.code)
        : [];
      const branchById = new Map(branches.map((branch) => [branch.id, branch]));
      const locationByWarehouse = new Map<string, typeof locations>();
      for (const location of locations) {
        const rows = locationByWarehouse.get(location.warehouseId) ?? [];
        rows.push(location);
        locationByWarehouse.set(location.warehouseId, rows);
      }
      const warehouseByBranch = new Map<string, typeof warehouses>();
      for (const warehouse of warehouses) {
        if (!warehouse.branchId) continue;
        const rows = warehouseByBranch.get(warehouse.branchId) ?? [];
        rows.push(warehouse);
        warehouseByBranch.set(warehouse.branchId, rows);
      }
      const todayLabel = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Istanbul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
      const turkeyDayStart = new Date(`${todayLabel}T00:00:00+03:00`);
      const turkeyDayEnd = new Date(turkeyDayStart.getTime() + 24 * 60 * 60 * 1000);
      const [todayActivityRows, todayWorkOrderRows, todayStockMovementRows] = await Promise.all([
        db.select({ count: sql<number>`count(*)::int` })
          .from(operationHistoryTable)
          .where(and(
            eq(operationHistoryTable.ownerId, company.ownerId),
            eq(operationHistoryTable.companyId, company.id),
            eq(operationHistoryTable.environment, environment),
            sql`${operationHistoryTable.occurredAt} >= ${turkeyDayStart}`,
            sql`${operationHistoryTable.occurredAt} < ${turkeyDayEnd}`,
          )),
        db.select({ count: sql<number>`count(*)::int` })
          .from(workOrdersTable)
          .where(and(
            eq(workOrdersTable.ownerId, company.ownerId),
            eq(workOrdersTable.companyId, company.id),
            sql`${workOrdersTable.createdAt} >= ${turkeyDayStart}`,
            sql`${workOrdersTable.createdAt} < ${turkeyDayEnd}`,
          )),
        warehouseIds.length
          ? db.select({ count: sql<number>`count(*)::int` })
              .from(stockMovementsTable)
              .where(and(
                eq(stockMovementsTable.ownerId, company.ownerId),
                inArray(stockMovementsTable.warehouseId, warehouseIds),
                eq(stockMovementsTable.movementDate, todayLabel),
              ))
          : Promise.resolve([{ count: 0 }]),
      ]);
      const mail = mailRows[0];
      const mailStatus: CompanyOverview["mailStatus"] = !mail
        ? "not_configured"
        : !mail.mailEnabled
          ? "disabled"
          : mail.reauthorizationRequired
            ? "authorization_needed"
            : mail.mailProvider === "gmail"
              ? mail.connectedEmail && mail.refreshTokenCiphertext ? "connected" : "incomplete"
              : mail.imapEmail && mail.imapHost && mail.imapPasswordCiphertext ? "connected" : "incomplete";
      const dbSizeValue = databaseSizeResult.rows[0] as { bytes?: string } | undefined;
      return {
        generatedAt: new Date().toISOString(),
        environment,
        company: {
          id: company.id,
          code: company.code,
          name: company.name,
          createdAt: company.createdAt.toISOString(),
          taxNumber: companyProfile?.taxNumber ?? null,
          taxOffice: companyProfile?.taxOffice ?? null,
          tradeRegistryNumber: companyProfile?.tradeRegistryNumber ?? null,
          address: companyProfile?.address ?? null,
          phone: companyProfile?.phone ?? null,
          email: companyProfile?.email ?? null,
        },
        runtime: {
          apiResponding: true,
          latencyMs,
          databaseSizeBytes: dbSizeValue?.bytes ? Number(dbSizeValue.bytes) : null,
          databaseSizeScope: "shared_environment_database" as const,
        },
        branches: branches.map((branch) => ({
          id: branch.id,
          code: branch.code,
          name: branch.name,
          status: branch.status,
          contactName: branchContacts.get(branch.id)?.contactName ?? null,
          address: branchContacts.get(branch.id)?.address ?? null,
          phone: branchContacts.get(branch.id)?.phone ?? null,
          email: branchContacts.get(branch.id)?.email ?? null,
          warehouses: (warehouseByBranch.get(branch.id) ?? []).map((warehouse) => ({
            id: warehouse.id,
            code: warehouse.code,
            name: warehouse.name,
            type: warehouse.type,
            address: warehouse.address,
            locations: (locationByWarehouse.get(warehouse.id) ?? []).map((location) => ({
              id: location.id,
              code: location.code,
              name: location.name,
              status: location.isActive,
            })),
          })),
        })),
        employees: employees.map((employee) => ({
          id: employee.id,
          employeeCode: employee.employeeCode,
          name: employee.name,
          surname: employee.surname,
          email: employee.loginEmail,
          status: employee.status,
          role: employee.role,
          branchId: employee.branchId,
          branchName: employee.branchId ? branchById.get(employee.branchId)?.name ?? null : null,
          permissions: employee.menuPermissions ?? {},
          createdAt: employee.createdAt.toISOString(),
          deactivatedAt: employee.lastDeletedAt?.toISOString() ?? null,
          deactivationReason: employee.lastDeletionReason,
        })),
        responsibilityCenters: responsibilityRows.map((center) => ({
          id: center.id,
          code: center.code,
          name: center.name,
          active: center.active,
          branchName: center.branchId ? branchById.get(center.branchId)?.name ?? null : null,
        })),
        mail: {
          status: mailStatus,
          provider: mail?.mailProvider ?? null,
          enabled: mail?.mailEnabled ?? false,
          connectedAddress: mail?.mailProvider === "gmail" ? mail.connectedEmail : mail?.imapEmail ?? null,
          senderAddress: mail?.senderEmail ?? null,
          host: mail?.mailProvider === "imap" ? mail.imapHost : null,
          updatedAt: mail?.updatedAt.toISOString() ?? null,
          credentialsHidden: true,
          notificationEmail: mail?.notificationEmail ?? null,
          pollIntervalMinutes: mail?.pollIntervalMinutes ?? 10,
          lastMailPollAt: mail?.lastMailPollAt?.toISOString() ?? null,
          autopilotEnabled: mail?.autopilotEnabled ?? false,
          notifyOnAutomaticWorkOrder: mail?.notifyOnAutomaticWorkOrder ?? false,
        },
        metrics: {
          activeEmployees: employees.filter((employee) => employee.status === "active").length,
          inactiveEmployees: employees.filter((employee) => employee.status !== "active").length,
          branches: branches.length,
          warehouses: warehouses.length,
          operationsToday: todayActivityRows[0]?.count ?? 0,
          workOrdersToday: todayWorkOrderRows[0]?.count ?? 0,
          stockMovementsToday: todayStockMovementRows[0]?.count ?? 0,
        },
        activity: activity.map((row) => ({
          id: row.id,
          actorName: row.actorName,
          actorRole: row.actorRole,
          module: row.module,
          action: row.action,
          method: row.method,
          path: row.path,
          recordId: row.recordId,
          details: row.details,
          statusCode: row.statusCode,
          durationMs: row.durationMs,
          occurredAt: row.occurredAt.toISOString(),
        })),
        dataAvailability: {
          companyTaxDetails: contactDetailsAvailable,
          branchContactDetails: contactDetailsAvailable,
          loginIpHistory: false,
          deviceAssignments: false,
          perCompanyDatabaseSize: false,
          companyBackupHistory: false,
          externalApiKeys: false,
        },
      };
    });
    if (!details) {
      res.status(404).json({ error: "Seçilen şirket bu ortamda bulunamadı." });
      return;
    }
    res.json(GetProjectAdminCompanyDetailsResponse.parse(details));
  } catch (error) {
    req.log.error({ err: error }, "Could not load project administrator company details");
    res.status(503).json({ error: "Şirket detayları şu anda alınamıyor." });
  }
});

router.get("/inventory", async (req, res): Promise<void> => {
  try {
    const context = await resolveAdminContext(req, res);
    if (!context || !requireProjectAdmin(context, res)) return;

    const query = GetProjectAdminInventoryQueryParams.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: query.error.message });
      return;
    }

    const availability = await getDatabaseAvailability();
    const available = query.data.environment === "live"
      ? availability.liveAvailable
      : availability.testAvailable;
    if (!available) {
      res.status(503).json({ error: "Seçilen veritabanı ortamı şu anda kullanılamıyor." });
      return;
    }

    const report = await withDatabaseEnvironment(query.data.environment, async () => {
      const [company] = await db.select({
        id: companiesTable.id,
        ownerId: companiesTable.ownerId,
        code: companiesTable.code,
        name: companiesTable.name,
      }).from(companiesTable)
        .where(eq(companiesTable.id, query.data.companyId))
        .limit(1);
      if (!company) return null;

      const [cards, warehouses, movements, countRows] = await Promise.all([
        db.select().from(stockCardsTable).where(eq(stockCardsTable.ownerId, company.ownerId)),
        db.select().from(warehousesTable).where(eq(warehousesTable.ownerId, company.ownerId)).orderBy(warehousesTable.code),
        db.select().from(stockMovementsTable).where(eq(stockMovementsTable.ownerId, company.ownerId)),
        db.select().from(stockCountsTable)
          .where(eq(stockCountsTable.ownerId, company.ownerId))
          .orderBy(desc(stockCountsTable.countDate), desc(stockCountsTable.createdAt))
          .limit(30),
      ]);

      const cardById = new Map(cards.map((card) => [card.id, card]));
      const warehouseById = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse]));
      const balances = new Map<string, number>();
      const addBalance = (stockCardId: string, warehouseId: string, delta: number) => {
        const key = inventoryBalanceKey(stockCardId, warehouseId);
        balances.set(key, (balances.get(key) ?? 0) + delta);
      };
      for (const movement of movements) {
        if (movement.movementType === "receipt") {
          addBalance(movement.stockCardId, movement.warehouseId, movement.quantity);
        } else if (movement.movementType === "issue") {
          addBalance(movement.stockCardId, movement.warehouseId, -movement.quantity);
        } else if (movement.movementType === "transfer") {
          addBalance(movement.stockCardId, movement.warehouseId, -movement.quantity);
          if (movement.targetWarehouseId) {
            addBalance(movement.stockCardId, movement.targetWarehouseId, movement.quantity);
          }
        } else {
          addBalance(movement.stockCardId, movement.warehouseId, movement.quantity);
        }
      }
      for (const [key, quantity] of balances) balances.set(key, roundedQuantity(quantity));

      const visiblePairs = [...balances.entries()].filter(([key, quantity]) => {
        const [stockCardId, warehouseId] = key.split(":");
        return quantity !== 0 && cardById.has(stockCardId!) && warehouseById.has(warehouseId!);
      });
      const pairCardIds = [...new Set(visiblePairs.map(([key]) => key.split(":")[0]!))];
      const pairWarehouseIds = [...new Set(visiblePairs.map(([key]) => key.split(":")[1]!))];
      const [costLayers, initializedPairs] = pairCardIds.length && pairWarehouseIds.length
        ? await Promise.all([
          db.select().from(stockCostLayersTable).where(and(
            eq(stockCostLayersTable.ownerId, company.ownerId),
            inArray(stockCostLayersTable.stockCardId, pairCardIds),
            inArray(stockCostLayersTable.warehouseId, pairWarehouseIds),
          )),
          db.select().from(stockCostInitializationsTable).where(and(
            eq(stockCostInitializationsTable.ownerId, company.ownerId),
            inArray(stockCostInitializationsTable.stockCardId, pairCardIds),
            inArray(stockCostInitializationsTable.warehouseId, pairWarehouseIds),
          )),
        ])
        : [[], []] as const;

      const initializedKeys = new Set(initializedPairs.map((item) =>
        inventoryBalanceKey(item.stockCardId, item.warehouseId)));
      const layerTotals = new Map<string, { value: number; estimated: boolean }>();
      for (const layer of costLayers) {
        const key = inventoryBalanceKey(layer.stockCardId, layer.warehouseId);
        const total = layerTotals.get(key) ?? { value: 0, estimated: false };
        total.value += layer.remainingQuantity * layer.unitCost;
        if (layer.layerType === "opening") total.estimated = true;
        layerTotals.set(key, total);
      }

      const publicBalances = visiblePairs.flatMap(([key, quantity]) => {
        const [stockCardId, warehouseId] = key.split(":");
        const card = cardById.get(stockCardId!);
        const warehouse = warehouseById.get(warehouseId!);
        if (!card || !warehouse) return [];
        const layers = layerTotals.get(key) ?? { value: 0, estimated: false };
        const estimatedOpening = !initializedKeys.has(key) && quantity > 0;
        const inventoryValue = roundedMoney(
          layers.value + (estimatedOpening ? quantity * card.purchasePrice : 0),
        );
        return [{
          stockCardId: card.id,
          stockCode: card.code,
          stockName: card.name,
          mainUnit: card.mainUnit,
          productKind: card.productKind ?? null,
          warehouseId: warehouse.id,
          warehouseCode: warehouse.code,
          warehouseName: warehouse.name,
          quantity,
          inventoryValue,
          averageUnitCost: quantity > 0
            ? Math.round((inventoryValue / quantity + Number.EPSILON) * 10_000) / 10_000
            : null,
          valuationIsEstimated: estimatedOpening || layers.estimated,
        }];
      }).sort((a, b) =>
        a.stockCode.localeCompare(b.stockCode, "tr") ||
        a.warehouseCode.localeCompare(b.warehouseCode, "tr"));

      const countIds = countRows.map((row) => row.id);
      const countItems = countIds.length
        ? await db.select().from(stockCountItemsTable).where(and(
          eq(stockCountItemsTable.ownerId, company.ownerId),
          inArray(stockCountItemsTable.stockCountId, countIds),
        ))
        : [];
      const countMovements = countIds.length
        ? await db.select().from(stockMovementsTable).where(and(
          eq(stockMovementsTable.ownerId, company.ownerId),
          eq(stockMovementsTable.movementType, "count_adjustment"),
          inArray(stockMovementsTable.stockCountId, countIds),
        ))
        : [];
      const movementByCountCard = new Map(countMovements
        .filter((movement) => movement.stockCountId !== null)
        .map((movement) => [
          `${movement.stockCountId}:${movement.stockCardId}`,
          movement,
        ]));
      const locationIds = [...new Set(countRows.flatMap((row) => row.locationId ? [row.locationId] : []))];
      const locations = locationIds.length
        ? await db.select().from(stockLocationsTable).where(and(
          eq(stockLocationsTable.ownerId, company.ownerId),
          inArray(stockLocationsTable.id, locationIds),
        ))
        : [];
      const locationById = new Map(locations.map((location) => [location.id, location]));
      const itemsByCount = new Map<string, typeof countItems>();
      for (const item of countItems) {
        const rows = itemsByCount.get(item.stockCountId) ?? [];
        rows.push(item);
        itemsByCount.set(item.stockCountId, rows);
      }
      const publicCounts = countRows.flatMap((countRow) => {
        const warehouse = warehouseById.get(countRow.warehouseId);
        if (!warehouse) return [];
        return [{
          id: countRow.id,
          countDate: countRow.countDate,
          createdAt: countRow.createdAt.toISOString(),
          warehouseId: warehouse.id,
          warehouseCode: warehouse.code,
          warehouseName: warehouse.name,
          locationName: countRow.locationId
            ? locationById.get(countRow.locationId)?.name ?? "Bilinmeyen raf"
            : "Rafı belirlenmemiş",
          notes: countRow.notes,
          items: (itemsByCount.get(countRow.id) ?? []).flatMap((item) => {
            const card = cardById.get(item.stockCardId);
            if (!card) return [];
            const movement = movementByCountCard.get(`${countRow.id}:${item.stockCardId}`);
            const inventoryCostImpact = movement?.totalCost == null
              ? null
              : (movement.quantity < 0 ? -movement.totalCost : movement.totalCost);
            return [{
              stockCode: card.code,
              stockName: card.name,
              mainUnit: card.mainUnit,
              productKind: card.productKind ?? null,
              systemQuantity: item.systemQuantity,
              countedQuantity: item.countedQuantity,
              variance: item.variance,
              inventoryCostImpact,
            }];
          }).sort((a, b) => a.stockCode.localeCompare(b.stockCode, "tr")),
        }];
      });

      return {
        generatedAt: new Date().toISOString(),
        environment: query.data.environment,
        companyId: company.id,
        companyCode: company.code,
        companyName: company.name,
        warehouses: warehouses.map(({ id, code, name, type }) => ({ id, code, name, type })),
        balances: publicBalances,
        counts: publicCounts,
      };
    });

    if (!report) {
      res.status(404).json({ error: "Seçilen şirket bu ortamda bulunamadı." });
      return;
    }
    res.json(GetProjectAdminInventoryResponse.parse(report));
  } catch (error) {
    req.log.error({ err: error }, "Could not load project administrator inventory report");
    res.status(503).json({ error: "Stok ve sayım raporu şu anda alınamıyor." });
  }
});

router.get("/users", async (req, res): Promise<void> => {
  try {
    const context = await resolveAdminContext(req, res);
    if (!context || !requireRootAdmin(context, res)) return;

    const query = GetProjectAdminUsersQueryParams.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: query.error.message });
      return;
    }

    const email = query.data.email.trim().toLowerCase();
    const availability = await getDatabaseAvailability();
    const available = query.data.environment === "live"
      ? availability.liveAvailable
      : availability.testAvailable;
    if (!available) {
      res.status(503).json({ error: "Seçilen veritabanı ortamı şu anda kullanılamıyor." });
      return;
    }

    const accountCandidates = await clerkClient.users.getUserList({
      emailAddress: [email],
      limit: 10,
    });
    const account = accountCandidates.data.find((user) =>
      user.emailAddresses.some((address) =>
        address.emailAddress.trim().toLowerCase() === email,
      ),
    ) ?? null;

    const directory = await withDatabaseEnvironment(query.data.environment, async () => {
      const [companyRows, branchRows, employeeRows] = await Promise.all([
        db.select({
          id: companiesTable.id,
          ownerId: companiesTable.ownerId,
          code: companiesTable.code,
          name: companiesTable.name,
        }).from(companiesTable).orderBy(companiesTable.name).limit(500),
        db.select({
          id: branchesTable.id,
          companyId: branchesTable.companyId,
          code: branchesTable.code,
          name: branchesTable.name,
          status: branchesTable.status,
        }).from(branchesTable).orderBy(branchesTable.code).limit(2_000),
        account
          ? db.select().from(employeesTable).where(sql`
              ${employeesTable.clerkUserId} = ${account.id}
              OR lower(trim(${employeesTable.loginEmail})) = ${email}
            `).limit(100)
          : Promise.resolve([]),
      ]);

      const companyById = new Map(companyRows.map((company) => [company.id, company]));
      const branchById = new Map(branchRows.map((branch) => [branch.id, branch]));

      return {
        companies: companyRows.map((company) => ({
          id: company.id,
          code: company.code,
          name: company.name,
          branches: branchRows
            .filter((branch) => branch.companyId === company.id && branch.status === "active")
            .map(({ id, code, name }) => ({ id, code, name })),
        })),
        memberships: employeeRows.flatMap((employee) => {
          const company = companyById.get(employee.companyId);
          if (!company) return [];
          const branch = employee.branchId
            ? branchById.get(employee.branchId) ?? null
            : null;
          return [{
            employeeId: employee.id,
            companyId: company.id,
            companyCode: company.code,
            companyName: company.name,
            branchId: employee.branchId,
            branchCode: branch?.code ?? null,
            branchName: branch?.name ?? null,
            employeeCode: employee.employeeCode,
            name: employee.name,
            surname: employee.surname,
            status: employee.status,
            role: employee.role,
            loginEmail: employee.loginEmail,
            menuPermissions: employee.menuPermissions ?? {},
          }];
        }),
      };
    });

    res.json(GetProjectAdminUsersResponse.parse({
      environment: query.data.environment,
      account: account
        ? {
          userId: account.id,
          name: [account.firstName, account.lastName].filter(Boolean).join(" ") ||
            account.username ||
            email,
          email,
          emailVerified: verifiedEmails(account).includes(email),
          createdAt: new Date(account.createdAt).toISOString(),
        }
        : null,
      ...directory,
    }));
  } catch (error) {
    req.log.error({ err: error }, "Could not load project administrator user directory");
    res.status(503).json({ error: "Kullanıcı erişim kayıtları şu anda alınamıyor." });
  }
});

router.get("/users/directory", async (req, res): Promise<void> => {
  try {
    const context = await resolveAdminContext(req, res);
    if (!context || !requireRootAdmin(context, res)) return;

    const query = GetProjectAdminUserDirectoryQueryParams.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: query.error.message });
      return;
    }

    const { environment, limit, offset } = query.data;
    const search = query.data.query?.trim() || undefined;
    const availability = await getDatabaseAvailability();
    if (!(environment === "live" ? availability.liveAvailable : availability.testAvailable)) {
      res.status(503).json({ error: "Seçilen veritabanı ortamı şu anda kullanılamıyor." });
      return;
    }

    const clerkPage = await clerkClient.users.getUserList({
      ...(search ? { query: search } : {}),
      limit,
      offset,
    });
    const normalizedAccounts = clerkPage.data.map((user) => {
      const primaryEmail = user.primaryEmailAddress?.emailAddress ??
        user.emailAddresses[0]?.emailAddress ??
        null;
      const email = primaryEmail?.trim().toLowerCase() ?? null;
      return {
        user,
        email,
        verified: email ? verifiedEmails(user).includes(email) : false,
      };
    });
    const accountIds = normalizedAccounts.map(({ user }) => user.id);
    const accountEmails = [...new Set(normalizedAccounts.flatMap(({ email }) => email ? [email] : []))];

    const employeeDirectory = await withDatabaseEnvironment(environment, async () => {
      const matchingConditions = [];
      if (accountIds.length) {
        matchingConditions.push(inArray(employeesTable.clerkUserId, accountIds));
      }
      if (accountEmails.length) {
        matchingConditions.push(sql`
          lower(trim(${employeesTable.loginEmail})) IN (
            ${sql.join(accountEmails.map((email) => sql`${email}`), sql`, `)}
          )
        `);
      }

      const employees = matchingConditions.length
        ? await db.select().from(employeesTable).where(or(...matchingConditions)).limit(10_000)
        : [];
      const companyIds = [...new Set(employees.map((employee) => employee.companyId))];
      const branchIds = [...new Set(employees.flatMap((employee) => employee.branchId ? [employee.branchId] : []))];
      const [companyRows, branchRows] = await Promise.all([
        companyIds.length
          ? db.select({
            id: companiesTable.id,
            code: companiesTable.code,
            name: companiesTable.name,
          }).from(companiesTable).where(inArray(companiesTable.id, companyIds))
          : Promise.resolve([]),
        branchIds.length
          ? db.select({
            id: branchesTable.id,
            code: branchesTable.code,
            name: branchesTable.name,
          }).from(branchesTable).where(inArray(branchesTable.id, branchIds))
          : Promise.resolve([]),
      ]);
      const companyById = new Map(companyRows.map((company) => [company.id, company]));
      const branchById = new Map(branchRows.map((branch) => [branch.id, branch]));

      return employees.flatMap((employee) => {
        const company = companyById.get(employee.companyId);
        if (!company) return [];
        const branch = employee.branchId ? branchById.get(employee.branchId) ?? null : null;
        return [{
          employeeId: employee.id,
          companyId: company.id,
          companyCode: company.code,
          companyName: company.name,
          branchId: employee.branchId,
          branchCode: branch?.code ?? null,
          branchName: branch?.name ?? null,
          employeeCode: employee.employeeCode,
          name: employee.name,
          surname: employee.surname,
          status: employee.status,
          role: employee.role,
          loginEmail: employee.loginEmail,
          menuPermissions: employee.menuPermissions ?? {},
          clerkUserId: employee.clerkUserId,
        }];
      });
    });

    const accounts = normalizedAccounts.map(({ user, email, verified }) => ({
      userId: user.id,
      name: [user.firstName, user.lastName].filter(Boolean).join(" ") ||
        user.username ||
        email ||
        "İsimsiz kullanıcı",
      email,
      emailVerified: verified,
      createdAt: new Date(user.createdAt).toISOString(),
      blocked: Boolean(user.banned),
      memberships: employeeDirectory
        .filter((membership) =>
          membership.clerkUserId === user.id ||
          Boolean(email && membership.loginEmail?.trim().toLowerCase() === email),
        )
        .map(({ clerkUserId: _clerkUserId, ...membership }) => membership),
    }));

    res.json(GetProjectAdminUserDirectoryResponse.parse({
      environment,
      totalCount: clerkPage.totalCount,
      limit,
      offset,
      accounts,
    }));
  } catch (error) {
    req.log.error({ err: error }, "Could not load project administrator user directory");
    res.status(503).json({ error: "Kullanıcı listesi şu anda alınamıyor." });
  }
});

function isEmployeeCodeUniqueViolation(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 5; depth += 1) {
    if (typeof current !== "object" || current === null) return false;
    const candidate = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (
      candidate.constraint === "employees_owner_company_code_idx" ||
      (candidate.code === "23505" && candidate.constraint === "employees_owner_company_code_idx")
    ) {
      return true;
    }
    current = candidate.cause;
  }
  return false;
}

router.post("/users/assign", async (req, res): Promise<void> => {
  try {
    const context = await resolveAdminContext(req, res);
    if (!context || !requireRootAdmin(context, res)) return;

    const body = AssignProjectAdminUserAccessBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }

    const input = body.data;
    const email = input.email.trim().toLowerCase();
    let clerkUser: ClerkUser;
    try {
      clerkUser = await clerkClient.users.getUser(input.userId);
    } catch {
      res.status(404).json({ error: "Seçilen giriş hesabı bulunamadı." });
      return;
    }
    if (!verifiedEmails(clerkUser).includes(email)) {
      res.status(400).json({ error: "Yetki vermeden önce bu e-posta adresinin giriş hesabında doğrulanmış olması gerekir." });
      return;
    }

    const availability = await getDatabaseAvailability();
    const available = input.environment === "live"
      ? availability.liveAvailable
      : availability.testAvailable;
    if (!available) {
      res.status(503).json({ error: "Seçilen veritabanı ortamı şu anda kullanılamıyor." });
      return;
    }

    const result = await withDatabaseEnvironment(input.environment, async () =>
      db.transaction(async (tx) => {
        const [company] = await tx.select({
          id: companiesTable.id,
          ownerId: companiesTable.ownerId,
          code: companiesTable.code,
          name: companiesTable.name,
        }).from(companiesTable).where(eq(companiesTable.id, input.companyId)).limit(1);
        if (!company) return { kind: "company-not-found" as const };

        let branch: { id: string; code: string; name: string } | null = null;
        if (input.branchId) {
          const [foundBranch] = await tx.select({
            id: branchesTable.id,
            code: branchesTable.code,
            name: branchesTable.name,
          }).from(branchesTable).where(and(
            eq(branchesTable.id, input.branchId),
            eq(branchesTable.companyId, company.id),
            eq(branchesTable.ownerId, company.ownerId),
            eq(branchesTable.status, "active"),
          )).limit(1);
          if (!foundBranch) return { kind: "branch-not-found" as const };
          branch = foundBranch;
        }

        const matchingEmployees = await tx.select().from(employeesTable).where(sql`
          ${employeesTable.clerkUserId} = ${clerkUser.id}
          OR lower(trim(${employeesTable.loginEmail})) = ${email}
        `).limit(2);
        if (matchingEmployees.length > 1) return { kind: "ambiguous" as const };
        const existing = matchingEmployees[0];
        if (existing && existing.companyId !== company.id) {
          return { kind: "other-company" as const };
        }
        if (existing?.clerkUserId && existing.clerkUserId !== clerkUser.id) {
          return { kind: "account-conflict" as const };
        }

        const employeeCode = input.employeeCode.trim();
        const codeConditions = [
          eq(employeesTable.ownerId, company.ownerId),
          eq(employeesTable.companyId, company.id),
          eq(employeesTable.employeeCode, employeeCode),
        ];
        if (existing) codeConditions.push(ne(employeesTable.id, existing.id));
        const [employeeWithCode] = await tx.select({ id: employeesTable.id })
          .from(employeesTable)
          .where(and(...codeConditions))
          .limit(1);
        if (employeeWithCode) return { kind: "employee-code-conflict" as const };

        const values = {
          ownerId: company.ownerId,
          companyId: company.id,
          branchId: input.branchId,
          employeeCode,
          name: input.name.trim(),
          surname: input.surname.trim(),
          status: "active" as const,
          role: input.role,
          loginEmail: email,
          menuPermissions: input.menuPermissions,
          clerkUserId: clerkUser.id,
          updatedAt: new Date(),
        };
        const [employee] = existing
          ? await tx.update(employeesTable).set(values)
            .where(and(
              eq(employeesTable.id, existing.id),
              eq(employeesTable.companyId, company.id),
              eq(employeesTable.ownerId, company.ownerId),
            )).returning()
          : await tx.insert(employeesTable).values(values).returning();
        if (!employee) return { kind: "write-failed" as const };

        return {
          kind: "ok" as const,
          membership: {
            employeeId: employee.id,
            companyId: company.id,
            companyCode: company.code,
            companyName: company.name,
            branchId: employee.branchId,
            branchCode: branch?.code ?? null,
            branchName: branch?.name ?? null,
            employeeCode: employee.employeeCode,
            name: employee.name,
            surname: employee.surname,
            status: employee.status,
            role: employee.role,
            loginEmail: employee.loginEmail,
            menuPermissions: employee.menuPermissions ?? {},
          },
        };
      }),
    );

    if (result.kind === "company-not-found" || result.kind === "branch-not-found") {
      res.status(404).json({ error: result.kind === "company-not-found" ? "Seçilen firma bulunamadı." : "Seçilen aktif şube bu firmaya ait değil." });
      return;
    }
    if (result.kind === "other-company" || result.kind === "account-conflict" || result.kind === "ambiguous") {
      res.status(409).json({ error: "Bu giriş hesabı başka bir çalışan kaydıyla eşleşiyor. Önce mevcut firma/çalışan bağlantısını kontrol edin." });
      return;
    }
    if (result.kind === "employee-code-conflict") {
      res.status(409).json({ error: "Bu çalışan kodu seçilen firmada zaten kullanılıyor. Farklı ve benzersiz bir çalışan kodu girin." });
      return;
    }
    if (result.kind !== "ok") {
      res.status(503).json({ error: "Çalışan yetkisi kaydedilemedi." });
      return;
    }

    req.log.info({
      environment: input.environment,
      userId: clerkUser.id,
      companyId: result.membership.companyId,
      employeeId: result.membership.employeeId,
    }, "Project administrator assigned company-scoped FVYS access");
    res.json(AssignProjectAdminUserAccessResponse.parse({
      environment: input.environment,
      membership: result.membership,
    }));
  } catch (error) {
    req.log.error({ err: error }, "Could not assign project administrator user access");
    if (isEmployeeCodeUniqueViolation(error)) {
      res.status(409).json({ error: "Bu çalışan kodu seçilen firmada zaten kullanılıyor. Farklı ve benzersiz bir çalışan kodu girin." });
      return;
    }
    res.status(409).json({ error: "Yetki kaydedilemedi. Çalışan kodunun benzersiz olduğunu ve hesabın başka bir firmaya bağlanmadığını kontrol edin." });
  }
});

router.post("/users/revoke", async (req, res): Promise<void> => {
  try {
    const context = await resolveAdminContext(req, res);
    if (!context || !requireRootAdmin(context, res)) return;

    const body = RevokeProjectAdminUserAccessBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }

    const { environment, employeeId } = body.data;
    const availability = await getDatabaseAvailability();
    if (!(environment === "live" ? availability.liveAvailable : availability.testAvailable)) {
      res.status(503).json({ error: "Seçilen veritabanı ortamı şu anda kullanılamıyor." });
      return;
    }

    const revoked = await withDatabaseEnvironment(environment, async () => {
      const now = new Date();
      const [employee] = await db.update(employeesTable).set({
        status: "inactive",
        lastDeletedAt: now,
        lastDeletionReason: "Kök yönetici tarafından FVYS erişimi kaldırıldı.",
        updatedAt: now,
      }).where(eq(employeesTable.id, employeeId)).returning({
        id: employeesTable.id,
        companyId: employeesTable.companyId,
      });
      return employee ?? null;
    });

    if (!revoked) {
      res.status(404).json({ error: "Seçilen ortamda FVYS çalışan erişimi bulunamadı." });
      return;
    }

    req.log.info({
      environment,
      employeeId: revoked.id,
      companyId: revoked.companyId,
    }, "Project administrator revoked company-scoped FVYS access");
    res.status(204).end();
  } catch (error) {
    req.log.error({ err: error }, "Could not revoke project administrator user access");
    res.status(503).json({ error: "FVYS erişimi kaldırılamadı. Seçili ortamı ve bağlantıyı kontrol edin." });
  }
});

router.get("/backups", async (req, res): Promise<void> => {
  try {
    const context = await resolveAdminContext(req, res);
    if (!context || !requireProjectAdmin(context, res)) return;
    const [backups, schedule] = await Promise.all([
      listProjectPostgresBackups(),
      Promise.resolve(projectBackupScheduleStatus()),
    ]);
    res.json(GetProjectAdminBackupsResponse.parse({
      backups,
      automated: schedule.automated,
      scheduleTimeZone: schedule.scheduleTimeZone,
      scheduleTimes: schedule.scheduleTimes,
      sqlServerConfigured: schedule.sqlServerConfigured,
      message: schedule.message,
    }));
  } catch (error) {
    req.log.error({ err: error }, "Could not list project backups");
    res.status(503).json({ error: "Yedekleme listesi şu anda alınamıyor." });
  }
});

router.post("/backups", async (req, res): Promise<void> => {
  try {
    const context = await resolveAdminContext(req, res);
    if (!context || !requireProjectAdmin(context, res)) return;
    const backup = await createProjectPostgresBackup({ trigger: "manual" });
    res.status(201).json(CreateProjectAdminBackupResponse.parse(backup));
  } catch (error) {
    if (error instanceof BackupInProgressError) {
      res.status(409).json({ error: "Başka bir yedekleme işlemi devam ediyor." });
      return;
    }
    req.log.error({ err: error }, "Could not create project PostgreSQL backup");
    res.status(503).json({
      error: "PostgreSQL yedeği oluşturulamadı. Veritabanı bağlantısını ve özel bulut depolamasını kontrol edin.",
    });
  }
});

router.get("/backups/:backupId/download", async (req, res): Promise<void> => {
  const parsed = DownloadProjectAdminBackupParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: "Yedek kimliği geçersiz." });
    return;
  }
  try {
    const context = await resolveAdminContext(req, res);
    if (!context || !requireProjectAdmin(context, res)) return;
    const backup = await findProjectPostgresBackup(parsed.data.backupId);
    if (!backup) {
      res.status(404).json({ error: "İstenen yedek bulunamadı." });
      return;
    }
    const [metadata] = await backup.file.getMetadata();
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${backup.filename}"`);
    res.setHeader("Cache-Control", "private, no-store");
    if (metadata.size) res.setHeader("Content-Length", String(metadata.size));
    const stream = backup.file.createReadStream();
    stream.on("error", (error) => {
      req.log.error({ err: error, backupId: parsed.data.backupId }, "Could not stream project backup");
      if (!res.headersSent) {
        res.status(503).json({ error: "Yedek dosyası indirilemedi." });
      } else {
        res.destroy(error);
      }
    });
    stream.pipe(res);
  } catch (error) {
    req.log.error({ err: error }, "Could not download project backup");
    if (!res.headersSent) res.status(503).json({ error: "Yedek dosyası indirilemedi." });
  }
});

router.post("/admins", async (req, res): Promise<void> => {
  const parsed = AddProjectAdminBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  try {
    const context = await resolveAdminContext(req, res);
    if (!context || !requireRootAdmin(context, res)) return;
    const email = parsed.data.email.trim().toLowerCase();
    if (email === context.rootEmail) {
      res.status(409).json({ error: "Ana yönetici zaten proje yöneticisidir." });
      return;
    }
    if (context.state.admins.length >= 10) {
      res.status(409).json({ error: "En fazla 10 ek proje yöneticisi tanımlanabilir." });
      return;
    }

    const matches = await clerkClient.users.getUserList({
      emailAddress: [email],
      limit: 10,
    });
    const target = matches.data.find((user) => verifiedEmails(user).includes(email));
    if (!target) {
      res.status(404).json({ error: "Bu e-posta ile doğrulanmış bir kullanıcı hesabı bulunamadı." });
      return;
    }
    if (context.state.admins.some((admin) => admin.userId === target.id)) {
      res.status(409).json({ error: "Bu kullanıcı zaten proje yöneticisidir." });
      return;
    }

    const name = [target.firstName, target.lastName].filter(Boolean).join(" ").trim() ||
      target.username ||
      email;
    const state: ProjectAdminState = {
      ...context.state,
      admins: [...context.state.admins, { userId: target.id, email, name }],
    };
    const updatedRoot = await writeState(context.rootUser, state);
    const updatedContext = { ...context, rootUser: updatedRoot, state };
    res.json(accessPayload(updatedContext));
  } catch (error) {
    req.log.error({ err: error }, "Could not grant project administrator access");
    res.status(503).json({ error: "Proje yöneticisi eklenemedi. Daha sonra tekrar deneyin." });
  }
});

router.delete("/admins", async (req, res): Promise<void> => {
  const parsed = RemoveProjectAdminQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  try {
    const context = await resolveAdminContext(req, res);
    if (!context || !requireRootAdmin(context, res)) return;
    const admins = context.state.admins.filter(
      (admin) => admin.userId !== parsed.data.userId,
    );
    if (admins.length === context.state.admins.length) {
      res.status(404).json({ error: "Proje yöneticisi bulunamadı." });
      return;
    }
    const state = { ...context.state, admins };
    const updatedRoot = await writeState(context.rootUser, state);
    res.json(accessPayload({ ...context, rootUser: updatedRoot, state }));
  } catch (error) {
    req.log.error({ err: error }, "Could not revoke project administrator access");
    res.status(503).json({ error: "Proje yöneticisi kaldırılamadı. Daha sonra tekrar deneyin." });
  }
});

router.get("/settings", async (req, res): Promise<void> => {
  try {
    const context = await resolveAdminContext(req, res);
    if (!context) return;
    res.json(GetProjectAdminSettingsResponse.parse(context.state.settings));
  } catch (error) {
    req.log.error({ err: error }, "Could not read project interface settings");
    res.status(503).json({ error: "Proje arayüz ayarları şu anda alınamıyor." });
  }
});

router.put("/settings", async (req, res): Promise<void> => {
  const parsed = UpdateProjectAdminSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const navigationOrder = parsed.data.navigationOrder;
  const accountingNavigationOrder = parsed.data.accountingNavigationOrder;
  if (
    navigationOrder.length !== PROJECT_NAVIGATION_KEYS.length ||
    new Set(navigationOrder).size !== PROJECT_NAVIGATION_KEYS.length
  ) {
    res.status(400).json({ error: "Menü sırası her menü öğesini bir kez içermelidir." });
    return;
  }
  if (
    accountingNavigationOrder.length !== ACCOUNTING_NAVIGATION_KEYS.length ||
    new Set(accountingNavigationOrder).size !== ACCOUNTING_NAVIGATION_KEYS.length
  ) {
    res.status(400).json({ error: "Muhasebe menü sırası her menü öğesini bir kez içermelidir." });
    return;
  }
  if (parsed.data.hiddenQuickAccessKeys.some((key) => !(QUICK_ACCESS_KEYS as readonly string[]).includes(key))) {
    res.status(400).json({ error: "Bilinmeyen hızlı erişim menüsü gönderildi." });
    return;
  }
  if (Object.keys(parsed.data.iconOverrides).some((key) => !isProjectAdminMenuKey(key))) {
    res.status(400).json({ error: "Bilinmeyen menü için ikon ayarı gönderildi." });
    return;
  }

  try {
    const context = await resolveAdminContext(req, res);
    if (!context || !requireProjectAdmin(context, res)) return;
    const state = { ...context.state, settings: parsed.data };
    const updatedRoot = await writeState(context.rootUser, state);
    const updatedContext = { ...context, rootUser: updatedRoot, state };
    res.json(UpdateProjectAdminSettingsResponse.parse(updatedContext.state.settings));
  } catch (error) {
    req.log.error({ err: error }, "Could not update project interface settings");
    res.status(503).json({ error: "Proje arayüz ayarları kaydedilemedi." });
  }
});

export default router;
