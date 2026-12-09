import { clerkClient } from "@clerk/express";
import {
  branchContactDetailsTable,
  companyProfileDetailsTable,
  getDatabaseEnvironment,
} from "@workspace/db";
import { and, asc, eq, gt, isNotNull, isNull } from "drizzle-orm";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import {
  getBranchContactDetails,
  getCompanyProfileDetails,
  hasNonEmptyContactValue,
  normalizeContactValue,
  organizationContactDetailsAvailable,
} from "../lib/organization-contact-details";
import {
  AcceptEmployeeEmailInvitationBody,
  AcceptEmployeeEmailInvitationResponse,
  AcceptMembershipInvitationBody,
  AcceptMembershipInvitationResponse,
  CreateBranchBody,
  CreateBranchResponse,
  CreateCalendarDayBody,
  CreateCalendarDayResponse,
  CreateCompanyBody,
  CreateCompanyResponse,
  CreateEmployeeBody,
  CreateEmployeeResponse,
  CreateOperationDefinitionBody,
  CreateOperationDefinitionResponse,
  CreateShiftBody,
  CreateShiftResponse,
  CreateWorkCalendarBody,
  CreateWorkCalendarResponse,
  CreateWorkCenterBody,
  CreateWorkCenterResponse,
  DeleteBranchParams,
  DeleteCalendarDayParams,
  DeleteCompanyParams,
  DeleteEmployeeBody,
  DeleteEmployeeParams,
  DeleteOperationDefinitionParams,
  DeleteShiftParams,
  DeleteWorkCalendarParams,
  DeleteWorkCenterParams,
  GetBranchParams,
  GetBranchResponse,
  GetBranchesResponse,
  GetCalendarDayParams,
  GetCalendarDayResponse,
  GetCalendarDaysQueryParams,
  GetCalendarDaysResponse,
  GetCompaniesResponse,
  GetCompanyParams,
  GetCompanyResponse,
  GetEmployeeParams,
  GetEmployeeResponse,
  GetEmployeesResponse,
  GetOperationDefinitionParams,
  GetOperationDefinitionResponse,
  GetOperationDefinitionsResponse,
  GetOrganizationContextResponse,
  GetShiftParams,
  GetShiftResponse,
  GetShiftsResponse,
  GetWorkCalendarParams,
  GetWorkCalendarResponse,
  GetWorkCalendarsResponse,
  GetWorkCenterParams,
  GetWorkCenterResponse,
  GetWorkCentersResponse,
  SendEmployeeEmailInvitationParams,
  SendEmployeeEmailInvitationResponse,
  InviteEmployeeParams,
  InviteEmployeeResponse,
  UpdateBranchBody,
  UpdateBranchParams,
  UpdateBranchResponse,
  UpdateCalendarDayBody,
  UpdateCalendarDayParams,
  UpdateCalendarDayResponse,
  UpdateCompanyBody,
  UpdateCompanyParams,
  UpdateCompanyResponse,
  UpdateEmployeeBody,
  UpdateEmployeeParams,
  UpdateEmployeeResponse,
  UpdateOperationDefinitionBody,
  UpdateOperationDefinitionParams,
  UpdateOperationDefinitionResponse,
  UpdateShiftBody,
  UpdateShiftParams,
  UpdateShiftResponse,
  UpdateWorkCalendarBody,
  UpdateWorkCalendarParams,
  UpdateWorkCalendarResponse,
  UpdateWorkCenterBody,
  UpdateWorkCenterParams,
  UpdateWorkCenterResponse,
} from "@workspace/api-zod";
import {
  branchesTable,
  calendarDaysTable,
  companiesTable,
  db,
  employeeInvitationsTable,
  employeesTable,
  operationDefinitionsTable,
  shiftsTable,
  workCalendarsTable,
  workCentersTable,
  workOrdersTable,
} from "@workspace/db";
import {
  requireAnyProductionMenuPermission,
  requireProductionMenuPermission,
  requireProductionPermission,
  resolveProductionAccess,
} from "../lib/productionAccess";
import {
  getEmployeeEmailInvitationAcceptanceState,
  getEmployeeEmailInvitationMismatchMessage,
} from "../lib/employee-invitations";
import { buildEmployeeInvitationRedirectUrl } from "../lib/employee-invitation-url";
import { getClerkUserId } from "../lib/clerk-user-id";

const router: IRouter = Router();

type Access = NonNullable<Awaited<ReturnType<typeof resolveProductionAccess>>>;

class InvitationConflictError extends Error {}

function normalizeEmployeeLoginEmail(email: string | null | undefined) {
  return email?.trim().toLowerCase() || null;
}

async function getAccess(req: Parameters<typeof resolveProductionAccess>[0], res: Parameters<typeof resolveProductionAccess>[1], permission: "read" | "admin" = "read", allowBranchAdmin = false, skipMenuCheck = false, menu?: "organization" | "definitions"): Promise<Access | null> {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, permission, res)) return null;
  const requiredMenu = menu ?? (
    ["/work-calendars", "/shifts", "/calendar-days", "/work-centers", "/operation-definitions"]
      .some((prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`))
      ? "definitions"
      : "organization"
  );
  if (!skipMenuCheck && !requireProductionMenuPermission(access, requiredMenu, permission === "admin" ? "edit" : "view", res)) return null;
  if (permission === "admin" && !access.isOwner && access.role !== "admin" && !allowBranchAdmin) {
    res.status(403).json({ error: "Yalnızca şirket sahibi şirket genelindeki kayıtları yönetebilir." });
    return null;
  }
  return access;
}

function parseParams<T extends { id: string }>(schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false; error: { message: string } } }, req: { params: unknown }, res: { status: (status: number) => { json: (value: unknown) => unknown } }): T | null {
  const parsed = schema.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return null;
  }
  return parsed.data;
}

function parseBody<T>(schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false; error: { message: string } } }, req: { body: unknown }, res: { status: (status: number) => { json: (value: unknown) => unknown } }): T | null {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return null;
  }
  return parsed.data;
}

const companyProfileKeys = ["taxNumber", "taxOffice", "tradeRegistryNumber", "address", "phone", "email"] as const;
const branchContactKeys = ["contactName", "address", "phone", "email"] as const;
type CompanyProfileKey = typeof companyProfileKeys[number];
type BranchContactKey = typeof branchContactKeys[number];

function profilePatch<K extends string>(body: Partial<Record<K, string | null | undefined>>, keys: readonly K[]) {
  return Object.fromEntries(
    keys.filter((key) => Object.prototype.hasOwnProperty.call(body, key))
      .map((key) => [key, normalizeContactValue(body[key])]),
  ) as Partial<Record<K, string | null>>;
}

function hasProfileInput(body: object, keys: readonly string[]) {
  return keys.some((key) => Object.prototype.hasOwnProperty.call(body, key));
}

function publicCompany(
  row: typeof companiesTable.$inferSelect,
  profile?: typeof companyProfileDetailsTable.$inferSelect,
) {
  return {
    id: row.id, code: row.code, name: row.name, createdAt: row.createdAt, updatedAt: row.updatedAt,
    taxNumber: profile?.taxNumber ?? null,
    taxOffice: profile?.taxOffice ?? null,
    tradeRegistryNumber: profile?.tradeRegistryNumber ?? null,
    address: profile?.address ?? null,
    phone: profile?.phone ?? null,
    email: profile?.email ?? null,
  };
}
function publicBranch(
  row: typeof branchesTable.$inferSelect,
  contact?: typeof branchContactDetailsTable.$inferSelect,
) {
  return {
    id: row.id, companyId: row.companyId, code: row.code, name: row.name, status: row.status, createdAt: row.createdAt, updatedAt: row.updatedAt,
    contactName: contact?.contactName ?? null,
    address: contact?.address ?? null,
    phone: contact?.phone ?? null,
    email: contact?.email ?? null,
  };
}
function publicEmployee(row: typeof employeesTable.$inferSelect, invitationPending = false) {
  return { id: row.id, companyId: row.companyId, branchId: row.branchId, employeeCode: row.employeeCode, name: row.name, surname: row.surname, status: row.status, role: row.role, loginEmail: row.loginEmail, accountLinked: Boolean(row.clerkUserId), invitationPending: !row.clerkUserId && invitationPending, menuPermissions: row.menuPermissions ?? {}, lastDeletedAt: row.lastDeletedAt, lastDeletionReason: row.lastDeletionReason, createdAt: row.createdAt, updatedAt: row.updatedAt };
}
function publicCalendar(row: typeof workCalendarsTable.$inferSelect) {
  return { id: row.id, companyId: row.companyId, code: row.code, name: row.name, timeZone: row.timeZone, createdAt: row.createdAt, updatedAt: row.updatedAt };
}
function publicShift(row: typeof shiftsTable.$inferSelect) {
  return { id: row.id, companyId: row.companyId, code: row.code, name: row.name, startTime: row.startTime, endTime: row.endTime, createdAt: row.createdAt, updatedAt: row.updatedAt };
}
function publicCalendarDay(row: typeof calendarDaysTable.$inferSelect) {
  return { id: row.id, calendarId: row.calendarId, day: row.day, shiftId: row.shiftId, working: row.working, createdAt: row.createdAt, updatedAt: row.updatedAt };
}
function publicWorkCenter(row: typeof workCentersTable.$inferSelect) {
  return { id: row.id, companyId: row.companyId, calendarId: row.calendarId, code: row.code, name: row.name, capacity: row.capacity, capacityUnit: row.capacityUnit, createdAt: row.createdAt, updatedAt: row.updatedAt };
}
function publicOperation(row: typeof operationDefinitionsTable.$inferSelect) {
  return { id: row.id, companyId: row.companyId, code: row.code, name: row.name, unit: row.unit, fixedCost: row.fixedCost, createdAt: row.createdAt, updatedAt: row.updatedAt };
}

async function findCompany(ownerId: string, companyId: string) {
  const [row] = await db.select().from(companiesTable).where(and(eq(companiesTable.id, companyId), eq(companiesTable.ownerId, ownerId))).limit(1);
  return row;
}
async function validBranch(ownerId: string, companyId: string, branchId: string | null | undefined) {
  if (branchId == null) return true;
  const [row] = await db.select({ id: branchesTable.id }).from(branchesTable).where(and(eq(branchesTable.id, branchId), eq(branchesTable.ownerId, ownerId), eq(branchesTable.companyId, companyId))).limit(1);
  return Boolean(row);
}
async function validCalendar(ownerId: string, companyId: string, calendarId: string | null | undefined) {
  if (calendarId == null) return true;
  const [row] = await db.select({ id: workCalendarsTable.id }).from(workCalendarsTable).where(and(eq(workCalendarsTable.id, calendarId), eq(workCalendarsTable.ownerId, ownerId), eq(workCalendarsTable.companyId, companyId))).limit(1);
  return Boolean(row);
}
async function validShift(ownerId: string, companyId: string, shiftId: string | null | undefined) {
  if (shiftId == null) return true;
  const [row] = await db.select({ id: shiftsTable.id }).from(shiftsTable).where(and(eq(shiftsTable.id, shiftId), eq(shiftsTable.ownerId, ownerId), eq(shiftsTable.companyId, companyId))).limit(1);
  return Boolean(row);
}
function isDatabaseConflict(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && (error.code === "23505" || error.code === "23503");
}
function sendConflict(res: { status: (status: number) => { json: (value: unknown) => unknown } }, message = "Kayıt başka bir kayda bağlı veya aynı kod zaten mevcut.") {
  res.status(409).json({ error: message });
}

router.get("/companies", async (req, res) => {
  const access = await getAccess(req, res, "read", true);
  if (!access || !requireAnyProductionMenuPermission(access, ["workOrders", "operations", "definitions", "organization"], "view", res)) return;
  const rows = access.companyId ? await db.select().from(companiesTable).where(and(eq(companiesTable.ownerId, access.ownerId), eq(companiesTable.id, access.companyId))) : [];
  const detailsAvailable = await organizationContactDetailsAvailable();
  const profiles = await getCompanyProfileDetails(access.ownerId, rows.map((row) => row.id), detailsAvailable);
  res.json(GetCompaniesResponse.parse(rows.map((row) => publicCompany(row, profiles.get(row.id)))));
});
router.post("/companies", async (req, res, next) => {
  const access = await getAccess(req, res, "admin");
  if (!access) return;
  const body = parseBody(CreateCompanyBody, req, res);
  if (!body) return;
  if (!access.isOwner || access.companyId) { sendConflict(res, "Hesabınız için şirket zaten mevcut."); return; }
  try {
    const profile = profilePatch(body, companyProfileKeys);
    const hasDetails = hasNonEmptyContactValue(Object.values(profile));
    const detailsAvailable = hasDetails ? await organizationContactDetailsAvailable() : false;
    if (hasDetails && !detailsAvailable) {
      res.status(503).json({ error: "Firma kimlik ve iletişim alanları bu veritabanında henüz etkin değil." });
      return;
    }
    const row = await db.transaction(async (tx) => {
      const [created] = await tx.insert(companiesTable).values({
        ownerId: access.ownerId,
        code: body.code,
        name: body.name,
      }).returning();
      if (hasDetails) {
        await tx.insert(companyProfileDetailsTable).values({
          companyId: created!.id,
          ownerId: access.ownerId,
          ...profile,
        });
      }
      return created!;
    });
    res.status(201).json(CreateCompanyResponse.parse(publicCompany(row, hasDetails ? {
      companyId: row.id,
      ownerId: access.ownerId,
      taxNumber: profile.taxNumber ?? null,
      taxOffice: profile.taxOffice ?? null,
      tradeRegistryNumber: profile.tradeRegistryNumber ?? null,
      address: profile.address ?? null,
      phone: profile.phone ?? null,
      email: profile.email ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    } : undefined)));
  } catch (error) { if (isDatabaseConflict(error)) sendConflict(res); else next(error); }
});
router.get("/companies/:id", async (req, res) => {
  const access = await getAccess(req, res);
  const params = parseParams(GetCompanyParams, req, res);
  if (!access || !params) return;
  const row = access.companyId === params.id ? await findCompany(access.ownerId, params.id) : undefined;
  if (!row) { res.status(404).json({ error: "Şirket bulunamadı." }); return; }
  const detailsAvailable = await organizationContactDetailsAvailable();
  const profiles = await getCompanyProfileDetails(access.ownerId, [row.id], detailsAvailable);
  res.json(GetCompanyResponse.parse(publicCompany(row, profiles.get(row.id))));
});
router.patch("/companies/:id", async (req, res, next) => {
  const access = await getAccess(req, res, "admin");
  const params = parseParams(UpdateCompanyParams, req, res);
  const body = parseBody(UpdateCompanyBody, req, res);
  if (!access || !params || !body) return;
  if (!Object.keys(body).length) { res.status(400).json({ error: "En az bir alan güncellenmelidir." }); return; }
  try {
    const profile = profilePatch(body, companyProfileKeys);
    const detailsProvided = hasProfileInput(body, companyProfileKeys);
    const hasDetails = hasNonEmptyContactValue(Object.values(profile));
    const detailsAvailable = detailsProvided ? await organizationContactDetailsAvailable() : false;
    if (hasDetails && !detailsAvailable) {
      res.status(503).json({ error: "Firma kimlik ve iletişim alanları bu veritabanında henüz etkin değil." });
      return;
    }
    const result = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(companiesTable).where(and(
        eq(companiesTable.id, params.id),
        eq(companiesTable.ownerId, access.ownerId),
        eq(companiesTable.id, access.companyId ?? ""),
      )).limit(1).for("update");
      if (!existing) return null;
      const basePatch = {
        ...(body.code !== undefined ? { code: body.code } : {}),
        ...(body.name !== undefined ? { name: body.name } : {}),
      };
      let row = existing;
      if (Object.keys(basePatch).length) {
        const [updated] = await tx.update(companiesTable).set({ ...basePatch, updatedAt: new Date() })
          .where(and(eq(companiesTable.id, existing.id), eq(companiesTable.ownerId, access.ownerId))).returning();
        if (updated) row = updated;
      }
      if (detailsAvailable && detailsProvided) {
        await tx.insert(companyProfileDetailsTable).values({
          companyId: row.id,
          ownerId: access.ownerId,
          ...profile,
        }).onConflictDoUpdate({
          target: companyProfileDetailsTable.companyId,
          set: { ...profile, updatedAt: new Date() },
        });
      }
      const [savedProfile] = detailsAvailable
        ? await tx.select().from(companyProfileDetailsTable).where(and(
            eq(companyProfileDetailsTable.companyId, row.id),
            eq(companyProfileDetailsTable.ownerId, access.ownerId),
          )).limit(1)
        : [];
      return { row, profile: savedProfile };
    });
    if (!result) { res.status(404).json({ error: "Şirket bulunamadı." }); return; }
    res.json(UpdateCompanyResponse.parse(publicCompany(result.row, result.profile)));
  } catch (error) { if (isDatabaseConflict(error)) sendConflict(res); else next(error); }
});
router.delete("/companies/:id", async (req, res, next) => {
  const access = await getAccess(req, res, "admin");
  const params = parseParams(DeleteCompanyParams, req, res);
  if (!access || !params) return;
  if (!access.isOwner) {
    res.status(403).json({ error: "Şirket kaydını yalnızca firma sahibi silebilir." });
    return;
  }
  try {
    const result = await db.transaction(async (tx) => {
      const [company] = await tx.select({ id: companiesTable.id }).from(companiesTable)
        .where(and(eq(companiesTable.id, params.id), eq(companiesTable.ownerId, access.ownerId), eq(companiesTable.id, access.companyId ?? "")))
        .limit(1).for("update");
      if (!company) return "missing";
      for (const [table, column] of [
        [branchesTable, branchesTable.companyId],
        [employeesTable, employeesTable.companyId],
        [workCalendarsTable, workCalendarsTable.companyId],
        [shiftsTable, shiftsTable.companyId],
        [workCentersTable, workCentersTable.companyId],
        [operationDefinitionsTable, operationDefinitionsTable.companyId],
        [workOrdersTable, workOrdersTable.companyId],
      ] as const) {
        const [linked] = await tx.select({ id: table.id }).from(table).where(eq(column, company.id)).limit(1);
        if (linked) return "linked";
      }
      await tx.delete(companiesTable).where(eq(companiesTable.id, company.id));
      return "deleted";
    });
    if (result === "missing") { res.status(404).json({ error: "Şirket bulunamadı." }); return; }
    if (result === "linked") { sendConflict(res, "Bağlı şube, çalışan, takvim, üretim tanımı veya iş emri varken şirket silinemez."); return; }
    res.status(204).end();
  } catch (error) { if (isDatabaseConflict(error)) sendConflict(res); else next(error); }
});

router.get("/branches", async (req, res) => {
  const access = await getAccess(req, res, "read", true);
  if (!access || !requireAnyProductionMenuPermission(access, ["workOrders", "operations", "definitions", "organization"], "view", res)) return;
  const condition = access.companyId ? and(eq(branchesTable.ownerId, access.ownerId), eq(branchesTable.companyId, access.companyId), ...(access.branchId ? [eq(branchesTable.id, access.branchId)] : [])) : eq(branchesTable.ownerId, access.ownerId);
  const rows = await db.select().from(branchesTable).where(condition).orderBy(asc(branchesTable.code));
  const detailsAvailable = await organizationContactDetailsAvailable();
  const contacts = await getBranchContactDetails(access.ownerId, rows.map((row) => row.id), detailsAvailable);
  res.json(GetBranchesResponse.parse(rows.map((row) => publicBranch(row, contacts.get(row.id)))));
});
router.post("/branches", async (req, res, next) => {
  const access = await getAccess(req, res, "admin"); const body = parseBody(CreateBranchBody, req, res);
  if (!access || !body) return;
  if (!access.companyId || !(await findCompany(access.ownerId, access.companyId))) { sendConflict(res, "Önce şirket oluşturulmalıdır."); return; }
  try {
    const contact = profilePatch(body, branchContactKeys);
    const hasDetails = hasNonEmptyContactValue(Object.values(contact));
    const detailsAvailable = hasDetails ? await organizationContactDetailsAvailable() : false;
    if (hasDetails && !detailsAvailable) {
      res.status(503).json({ error: "Şube iletişim alanları bu veritabanında henüz etkin değil." });
      return;
    }
    const row = await db.transaction(async (tx) => {
      const [created] = await tx.insert(branchesTable).values({
        ownerId: access.ownerId,
        companyId: access.companyId!,
        code: body.code,
        name: body.name,
        status: body.status,
      }).returning();
      if (hasDetails) {
        await tx.insert(branchContactDetailsTable).values({
          branchId: created!.id,
          companyId: created!.companyId,
          ownerId: access.ownerId,
          ...contact,
        });
      }
      return created!;
    });
    res.status(201).json(CreateBranchResponse.parse(publicBranch(row, hasDetails ? {
      branchId: row.id,
      companyId: row.companyId,
      ownerId: access.ownerId,
      contactName: contact.contactName ?? null,
      address: contact.address ?? null,
      phone: contact.phone ?? null,
      email: contact.email ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    } : undefined)));
  }
  catch (error) { if (isDatabaseConflict(error)) sendConflict(res); else next(error); }
});
router.get("/branches/:id", async (req, res) => {
  const access = await getAccess(req, res); const params = parseParams(GetBranchParams, req, res); if (!access || !params) return;
  const [row] = await db.select().from(branchesTable).where(and(eq(branchesTable.id, params.id), eq(branchesTable.ownerId, access.ownerId), ...(access.companyId ? [eq(branchesTable.companyId, access.companyId)] : []), ...(access.branchId ? [eq(branchesTable.id, access.branchId)] : []))).limit(1);
  if (!row) { res.status(404).json({ error: "Şube bulunamadı." }); return; }
  const detailsAvailable = await organizationContactDetailsAvailable();
  const contacts = await getBranchContactDetails(access.ownerId, [row.id], detailsAvailable);
  res.json(GetBranchResponse.parse(publicBranch(row, contacts.get(row.id))));
});
router.patch("/branches/:id", async (req, res, next) => {
  const access = await getAccess(req, res, "admin"); const params = parseParams(UpdateBranchParams, req, res); const body = parseBody(UpdateBranchBody, req, res);
  if (!access || !params || !body) return; if (!Object.keys(body).length) { res.status(400).json({ error: "En az bir alan güncellenmelidir." }); return; }
  try {
    const contact = profilePatch(body, branchContactKeys);
    const contactProvided = hasProfileInput(body, branchContactKeys);
    const hasDetails = hasNonEmptyContactValue(Object.values(contact));
    const detailsAvailable = contactProvided ? await organizationContactDetailsAvailable() : false;
    if (hasDetails && !detailsAvailable) {
      res.status(503).json({ error: "Şube iletişim alanları bu veritabanında henüz etkin değil." });
      return;
    }
    const result = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(branchesTable).where(and(
        eq(branchesTable.id, params.id),
        eq(branchesTable.ownerId, access.ownerId),
        ...(access.companyId ? [eq(branchesTable.companyId, access.companyId)] : []),
      )).limit(1).for("update");
      if (!existing) return null;
      const basePatch = {
        ...(body.code !== undefined ? { code: body.code } : {}),
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      };
      let row = existing;
      if (Object.keys(basePatch).length) {
        const [updated] = await tx.update(branchesTable).set({ ...basePatch, updatedAt: new Date() })
          .where(and(eq(branchesTable.id, existing.id), eq(branchesTable.ownerId, access.ownerId))).returning();
        if (updated) row = updated;
      }
      if (detailsAvailable && contactProvided) {
        await tx.insert(branchContactDetailsTable).values({
          branchId: row.id,
          companyId: row.companyId,
          ownerId: access.ownerId,
          ...contact,
        }).onConflictDoUpdate({
          target: branchContactDetailsTable.branchId,
          set: { ...contact, companyId: row.companyId, ownerId: access.ownerId, updatedAt: new Date() },
        });
      }
      const [savedContact] = detailsAvailable
        ? await tx.select().from(branchContactDetailsTable).where(and(
            eq(branchContactDetailsTable.branchId, row.id),
            eq(branchContactDetailsTable.ownerId, access.ownerId),
            eq(branchContactDetailsTable.companyId, row.companyId),
          )).limit(1)
        : [];
      return { row, contact: savedContact };
    });
    if (!result) { res.status(404).json({ error: "Şube bulunamadı." }); return; }
    res.json(UpdateBranchResponse.parse(publicBranch(result.row, result.contact)));
  }
  catch (error) { if (isDatabaseConflict(error)) sendConflict(res); else next(error); }
});
router.delete("/branches/:id", async (req, res, next) => {
  const access = await getAccess(req, res, "admin"); const params = parseParams(DeleteBranchParams, req, res); if (!access || !params) return;
  try { const [row] = await db.delete(branchesTable).where(and(eq(branchesTable.id, params.id), eq(branchesTable.ownerId, access.ownerId), ...(access.companyId ? [eq(branchesTable.companyId, access.companyId)] : []))).returning({ id: branchesTable.id }); if (!row) { res.status(404).json({ error: "Şube bulunamadı." }); return; } res.status(204).end(); }
  catch (error) { if (isDatabaseConflict(error)) sendConflict(res); else next(error); }
});

router.get("/employees", async (req, res) => {
  const access = await getAccess(req, res); if (!access) return;
  const rows = await db.select().from(employeesTable).where(and(eq(employeesTable.ownerId, access.ownerId), ...(access.companyId ? [eq(employeesTable.companyId, access.companyId)] : []), ...(access.branchId ? [eq(employeesTable.branchId, access.branchId)] : []))).orderBy(asc(employeesTable.employeeCode));
  const pendingInvitations = await db.select({ employeeId: employeeInvitationsTable.employeeId }).from(employeeInvitationsTable).where(and(
    eq(employeeInvitationsTable.ownerId, access.ownerId),
    isNotNull(employeeInvitationsTable.clerkInvitationId),
    isNull(employeeInvitationsTable.acceptedAt),
    isNull(employeeInvitationsTable.revokedAt),
    gt(employeeInvitationsTable.expiresAt, new Date()),
  ));
  const pendingEmployeeIds = new Set(pendingInvitations.map((invitation) => invitation.employeeId));
  res.json(GetEmployeesResponse.parse(rows.map((row) => publicEmployee(row, pendingEmployeeIds.has(row.id)))));
});
router.post("/employees", async (req, res, next) => {
  const access = await getAccess(req, res, "admin", true); const body = parseBody(CreateEmployeeBody, req, res); if (!access || !body) return;
  if ("menuPermissions" in body && !access.isOwner && access.role !== "admin") { res.status(403).json({ error: "Menü yetkilerini yalnızca firma sahibi veya Yönetici değiştirebilir." }); return; }
  if (!access.companyId || !(await findCompany(access.ownerId, access.companyId))) { sendConflict(res, "Önce şirket oluşturulmalıdır."); return; }
  if (!access.isOwner && body.branchId !== access.branchId) { res.status(403).json({ error: "Yöneticiler yalnızca kendi şubelerindeki çalışanları yönetebilir." }); return; }
  if (!(await validBranch(access.ownerId, access.companyId, body.branchId))) { sendConflict(res, "Şube bu şirkete ait değil."); return; }
  try { const [row] = await db.insert(employeesTable).values({ ownerId: access.ownerId, companyId: access.companyId, branchId: body.branchId ?? null, employeeCode: body.employeeCode, name: body.name, surname: body.surname, status: body.status, role: body.role ?? "viewer", loginEmail: body.loginEmail?.trim().toLowerCase() ?? null, menuPermissions: body.menuPermissions ?? {} }).returning(); res.status(201).json(CreateEmployeeResponse.parse(publicEmployee(row!))); }
  catch (error) { if (isDatabaseConflict(error)) sendConflict(res); else next(error); }
});
router.get("/employees/:id", async (req, res) => {
  const access = await getAccess(req, res); const params = parseParams(GetEmployeeParams, req, res); if (!access || !params) return;
  const [row] = await db.select().from(employeesTable).where(and(eq(employeesTable.id, params.id), eq(employeesTable.ownerId, access.ownerId), ...(access.companyId ? [eq(employeesTable.companyId, access.companyId)] : []), ...(access.branchId ? [eq(employeesTable.branchId, access.branchId)] : []))).limit(1);
  if (!row) { res.status(404).json({ error: "Çalışan bulunamadı." }); return; } res.json(GetEmployeeResponse.parse(publicEmployee(row)));
});
router.patch("/employees/:id", async (req, res, next) => {
  const access = await getAccess(req, res, "admin", true); const params = parseParams(UpdateEmployeeParams, req, res); const body = parseBody(UpdateEmployeeBody, req, res);
  if (!access || !params || !body) return; if (!Object.keys(body).length) { res.status(400).json({ error: "En az bir alan güncellenmelidir." }); return; }
  if ("menuPermissions" in body && !access.isOwner && access.role !== "admin") { res.status(403).json({ error: "Menü yetkilerini yalnızca firma sahibi veya Yönetici değiştirebilir." }); return; }
  if (!access.isOwner && "branchId" in body && body.branchId !== access.branchId) { res.status(403).json({ error: "Yöneticiler çalışanları yalnızca kendi şubelerinde tutabilir." }); return; }
  if ("branchId" in body && !(await validBranch(access.ownerId, access.companyId ?? "", body.branchId))) { sendConflict(res, "Şube bu şirkete ait değil."); return; }
  const employeeScope = and(
    eq(employeesTable.id, params.id),
    eq(employeesTable.ownerId, access.ownerId),
    ...(access.companyId ? [eq(employeesTable.companyId, access.companyId)] : []),
    ...(!access.isOwner && access.branchId ? [eq(employeesTable.branchId, access.branchId)] : []),
  );
  const [existingEmployee] = await db.select({
    id: employeesTable.id,
    loginEmail: employeesTable.loginEmail,
  }).from(employeesTable).where(employeeScope).limit(1);
  if (!existingEmployee) { res.status(404).json({ error: "Çalışan bulunamadı." }); return; }

  const normalizedLoginEmail = "loginEmail" in body
    ? normalizeEmployeeLoginEmail(body.loginEmail)
    : undefined;
  const loginEmailChanged = "loginEmail" in body &&
    normalizeEmployeeLoginEmail(existingEmployee.loginEmail) !== normalizedLoginEmail;
  const updatedAt = new Date();

  try {
    const result = await db.transaction(async (tx) => {
      const [row] = await tx.update(employeesTable).set({
        ...body,
        branchId: "branchId" in body ? body.branchId ?? null : undefined,
        loginEmail: "loginEmail" in body ? normalizedLoginEmail : undefined,
        updatedAt,
      }).where(employeeScope).returning();
      if (!row) return null;

      const revokedInvitationIds: string[] = [];
      if (loginEmailChanged) {
        const revokedInvitations = await tx.update(employeeInvitationsTable)
          .set({ revokedAt: updatedAt })
          .where(and(
            eq(employeeInvitationsTable.ownerId, access.ownerId),
            eq(employeeInvitationsTable.employeeId, params.id),
            isNull(employeeInvitationsTable.acceptedAt),
            isNull(employeeInvitationsTable.revokedAt),
          ))
          .returning({ clerkInvitationId: employeeInvitationsTable.clerkInvitationId });
        for (const invitation of revokedInvitations) {
          if (invitation.clerkInvitationId) revokedInvitationIds.push(invitation.clerkInvitationId);
        }
      }
      return { row, revokedInvitationIds: [...new Set(revokedInvitationIds)] };
    });

    if (!result) { res.status(404).json({ error: "Çalışan bulunamadı." }); return; }
    for (const invitationId of result.revokedInvitationIds) {
      try {
        if (getDatabaseEnvironment() !== "test") await clerkClient.invitations.revokeInvitation(invitationId);
      } catch {
        // The app-level invitation is already revoked in the transaction above.
        req.log.warn({ employeeId: params.id }, "Could not revoke an old Clerk invitation after an employee email change");
      }
    }
    res.json(UpdateEmployeeResponse.parse(publicEmployee(result.row)));
  } catch (error) {
    if (isDatabaseConflict(error)) sendConflict(res);
    else next(error);
  }
});
router.delete("/employees/:id", async (req, res, next): Promise<void> => {
  const access = await getAccess(req, res, "admin", true);
  const params = parseParams(DeleteEmployeeParams, req, res);
  const body = parseBody(DeleteEmployeeBody, req, res);
  if (!access || !params || !body) return;

  const reason = body.reason.trim();
  if (reason.length < 3) {
    res.status(400).json({ error: "Silme nedeni en az 3 karakter olmalıdır." });
    return;
  }

  const updatedAt = new Date();
  try {
    const result = await db.transaction(async (tx) => {
      const [employee] = await tx.update(employeesTable).set({
        status: "inactive",
        lastDeletedAt: updatedAt,
        lastDeletionReason: reason,
        updatedAt,
      }).where(and(
        eq(employeesTable.id, params.id),
        eq(employeesTable.ownerId, access.ownerId),
        ...(access.companyId ? [eq(employeesTable.companyId, access.companyId)] : []),
        ...(!access.isOwner && access.branchId ? [eq(employeesTable.branchId, access.branchId)] : []),
      )).returning({ id: employeesTable.id });
      if (!employee) return null;

      const revokedInvitations = await tx.update(employeeInvitationsTable)
        .set({ revokedAt: updatedAt })
        .where(and(
          eq(employeeInvitationsTable.ownerId, access.ownerId),
          eq(employeeInvitationsTable.employeeId, employee.id),
          isNull(employeeInvitationsTable.acceptedAt),
          isNull(employeeInvitationsTable.revokedAt),
        ))
        .returning({ clerkInvitationId: employeeInvitationsTable.clerkInvitationId });

      return {
        revokedInvitationIds: [...new Set(
          revokedInvitations
            .map((invitation) => invitation.clerkInvitationId)
            .filter((invitationId): invitationId is string => Boolean(invitationId)),
        )],
      };
    });

    if (!result) {
      res.status(404).json({ error: "Çalışan bulunamadı." });
      return;
    }

    for (const invitationId of result.revokedInvitationIds) {
      try {
        if (getDatabaseEnvironment() !== "test") await clerkClient.invitations.revokeInvitation(invitationId);
      } catch {
        req.log.warn({ employeeId: params.id }, "Could not revoke a Clerk invitation after employee deactivation");
      }
    }

    res.status(204).end();
  } catch (error) {
    if (isDatabaseConflict(error)) sendConflict(res);
    else next(error);
  }
});

router.get("/work-calendars", async (req, res) => { const a = await getAccess(req, res); if (!a) return; const rows = await db.select().from(workCalendarsTable).where(and(eq(workCalendarsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(workCalendarsTable.companyId, a.companyId)] : []))).orderBy(asc(workCalendarsTable.code)); res.json(GetWorkCalendarsResponse.parse(rows.map(publicCalendar))); });
router.post("/work-calendars", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const b = parseBody(CreateWorkCalendarBody, req, res); if (!a || !b) return; if (!a.companyId || !(await findCompany(a.ownerId, a.companyId))) { sendConflict(res, "Önce şirket oluşturulmalıdır."); return; } try { const [r] = await db.insert(workCalendarsTable).values({ ownerId: a.ownerId, companyId: a.companyId, ...b }).returning(); res.status(201).json(CreateWorkCalendarResponse.parse(publicCalendar(r!))); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });
router.get("/work-calendars/:id", async (req, res) => { const a = await getAccess(req, res); const p = parseParams(GetWorkCalendarParams, req, res); if (!a || !p) return; const [r] = await db.select().from(workCalendarsTable).where(and(eq(workCalendarsTable.id, p.id), eq(workCalendarsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(workCalendarsTable.companyId, a.companyId)] : []))).limit(1); if (!r) { res.status(404).json({ error: "Takvim bulunamadı." }); return; } res.json(GetWorkCalendarResponse.parse(publicCalendar(r))); });
router.patch("/work-calendars/:id", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const p = parseParams(UpdateWorkCalendarParams, req, res); const b = parseBody(UpdateWorkCalendarBody, req, res); if (!a || !p || !b) return; if (!Object.keys(b).length) { res.status(400).json({ error: "En az bir alan güncellenmelidir." }); return; } try { const [r] = await db.update(workCalendarsTable).set({ ...b, updatedAt: new Date() }).where(and(eq(workCalendarsTable.id, p.id), eq(workCalendarsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(workCalendarsTable.companyId, a.companyId)] : []))).returning(); if (!r) { res.status(404).json({ error: "Takvim bulunamadı." }); return; } res.json(UpdateWorkCalendarResponse.parse(publicCalendar(r))); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });
router.delete("/work-calendars/:id", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const p = parseParams(DeleteWorkCalendarParams, req, res); if (!a || !p) return; try { const [r] = await db.delete(workCalendarsTable).where(and(eq(workCalendarsTable.id, p.id), eq(workCalendarsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(workCalendarsTable.companyId, a.companyId)] : []))).returning({ id: workCalendarsTable.id }); if (!r) { res.status(404).json({ error: "Takvim bulunamadı." }); return; } res.status(204).end(); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });

router.get("/shifts", async (req, res) => { const a = await getAccess(req, res); if (!a) return; const rows = await db.select().from(shiftsTable).where(and(eq(shiftsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(shiftsTable.companyId, a.companyId)] : []))).orderBy(asc(shiftsTable.code)); res.json(GetShiftsResponse.parse(rows.map(publicShift))); });
router.post("/shifts", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const b = parseBody(CreateShiftBody, req, res); if (!a || !b) return; if (!a.companyId || !(await findCompany(a.ownerId, a.companyId))) { sendConflict(res, "Ön önce şirket oluşturulmalıdır."); return; } try { const [r] = await db.insert(shiftsTable).values({ ownerId: a.ownerId, companyId: a.companyId, ...b }).returning(); res.status(201).json(CreateShiftResponse.parse(publicShift(r!))); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });
router.get("/shifts/:id", async (req, res) => { const a = await getAccess(req, res); const p = parseParams(GetShiftParams, req, res); if (!a || !p) return; const [r] = await db.select().from(shiftsTable).where(and(eq(shiftsTable.id, p.id), eq(shiftsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(shiftsTable.companyId, a.companyId)] : []))).limit(1); if (!r) { res.status(404).json({ error: "Vardiya bulunamadı." }); return; } res.json(GetShiftResponse.parse(publicShift(r))); });
router.patch("/shifts/:id", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const p = parseParams(UpdateShiftParams, req, res); const b = parseBody(UpdateShiftBody, req, res); if (!a || !p || !b) return; if (!Object.keys(b).length) { res.status(400).json({ error: "En az bir alan güncellenmelidir." }); return; } try { const [r] = await db.update(shiftsTable).set({ ...b, updatedAt: new Date() }).where(and(eq(shiftsTable.id, p.id), eq(shiftsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(shiftsTable.companyId, a.companyId)] : []))).returning(); if (!r) { res.status(404).json({ error: "Vardiya bulunamadı." }); return; } res.json(UpdateShiftResponse.parse(publicShift(r))); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });
router.delete("/shifts/:id", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const p = parseParams(DeleteShiftParams, req, res); if (!a || !p) return; try { const [r] = await db.delete(shiftsTable).where(and(eq(shiftsTable.id, p.id), eq(shiftsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(shiftsTable.companyId, a.companyId)] : []))).returning({ id: shiftsTable.id }); if (!r) { res.status(404).json({ error: "Vardiya bulunamadı." }); return; } res.status(204).end(); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });

router.get("/calendar-days", async (req, res) => { const a = await getAccess(req, res); const query = GetCalendarDaysQueryParams.safeParse(req.query); if (!a) return; if (!query.success) { res.status(400).json({ error: query.error.message }); return; } const rows = await db.select().from(calendarDaysTable).innerJoin(workCalendarsTable, eq(calendarDaysTable.calendarId, workCalendarsTable.id)).where(and(eq(calendarDaysTable.ownerId, a.ownerId), eq(workCalendarsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(workCalendarsTable.companyId, a.companyId)] : []), ...(query.data.calendarId ? [eq(calendarDaysTable.calendarId, query.data.calendarId)] : []))).orderBy(asc(calendarDaysTable.day)); res.json(GetCalendarDaysResponse.parse(rows.map((x) => publicCalendarDay(x.calendar_days)))); });
router.post("/calendar-days", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const b = parseBody(CreateCalendarDayBody, req, res); if (!a || !b) return; const [calendar] = await db.select({ id: workCalendarsTable.id, companyId: workCalendarsTable.companyId }).from(workCalendarsTable).where(and(eq(workCalendarsTable.id, b.calendarId), eq(workCalendarsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(workCalendarsTable.companyId, a.companyId)] : []))).limit(1); if (!calendar) { sendConflict(res, "Takvim bu şirkete ait değil."); return; } if (!(await validShift(a.ownerId, calendar.companyId, b.shiftId))) { sendConflict(res, "Vardiya bu şirkete ait değil."); return; } try { const [r] = await db.insert(calendarDaysTable).values({ ownerId: a.ownerId, calendarId: b.calendarId, day: b.day.toISOString().slice(0, 10), shiftId: b.shiftId ?? null, working: b.working }).returning(); res.status(201).json(CreateCalendarDayResponse.parse(publicCalendarDay(r!))); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });
router.get("/calendar-days/:id", async (req, res) => { const a = await getAccess(req, res); const p = parseParams(GetCalendarDayParams, req, res); if (!a || !p) return; const [r] = await db.select({ day: calendarDaysTable }).from(calendarDaysTable).innerJoin(workCalendarsTable, eq(calendarDaysTable.calendarId, workCalendarsTable.id)).where(and(eq(calendarDaysTable.id, p.id), eq(calendarDaysTable.ownerId, a.ownerId), eq(workCalendarsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(workCalendarsTable.companyId, a.companyId)] : []))).limit(1); if (!r) { res.status(404).json({ error: "Takvim günü bulunamadı." }); return; } res.json(GetCalendarDayResponse.parse(publicCalendarDay(r.day))); });
router.patch("/calendar-days/:id", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const p = parseParams(UpdateCalendarDayParams, req, res); const b = parseBody(UpdateCalendarDayBody, req, res); if (!a || !p || !b) return; if (!Object.keys(b).length) { res.status(400).json({ error: "En az bir alan güncellenmelidir." }); return; } const [old] = await db.select({ day: calendarDaysTable, companyId: workCalendarsTable.companyId }).from(calendarDaysTable).innerJoin(workCalendarsTable, eq(calendarDaysTable.calendarId, workCalendarsTable.id)).where(and(eq(calendarDaysTable.id, p.id), eq(calendarDaysTable.ownerId, a.ownerId), eq(workCalendarsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(workCalendarsTable.companyId, a.companyId)] : []))).limit(1); if (!old) { res.status(404).json({ error: "Takvim günü bulunamadı." }); return; } const calendarId = b.calendarId ?? old.day.calendarId; if (!(await validCalendar(a.ownerId, old.companyId, calendarId)) || !(await validShift(a.ownerId, old.companyId, b.shiftId === undefined ? old.day.shiftId : b.shiftId))) { sendConflict(res, "Takvim veya vardiya bu şirkete ait değil."); return; } try { const [r] = await db.update(calendarDaysTable).set({ ...b, day: b.day?.toISOString().slice(0, 10), calendarId, shiftId: "shiftId" in b ? b.shiftId ?? null : undefined, updatedAt: new Date() }).where(and(eq(calendarDaysTable.id, p.id), eq(calendarDaysTable.ownerId, a.ownerId))).returning(); res.json(UpdateCalendarDayResponse.parse(publicCalendarDay(r!))); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });
router.delete("/calendar-days/:id", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const p = parseParams(DeleteCalendarDayParams, req, res); if (!a || !p) return; try { const [r] = await db.delete(calendarDaysTable).where(and(eq(calendarDaysTable.id, p.id), eq(calendarDaysTable.ownerId, a.ownerId))).returning({ id: calendarDaysTable.id }); if (!r) { res.status(404).json({ error: "Takvim günü bulunamadı." }); return; } res.status(204).end(); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });

router.get("/work-centers", async (req, res) => { const a = await getAccess(req, res, "read", true); if (!a || !requireAnyProductionMenuPermission(a, ["workOrders", "operations", "recipes", "mrpRecipes", "definitions", "organization"], "view", res)) return; const rows = await db.select().from(workCentersTable).where(and(eq(workCentersTable.ownerId, a.ownerId), ...(a.companyId ? [eq(workCentersTable.companyId, a.companyId)] : []))).orderBy(asc(workCentersTable.code)); res.json(GetWorkCentersResponse.parse(rows.map(publicWorkCenter))); });
router.post("/work-centers", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const b = parseBody(CreateWorkCenterBody, req, res); if (!a || !b) return; if (!a.companyId || !(await findCompany(a.ownerId, a.companyId))) { sendConflict(res, "Önce şirket oluşturulmalıdır."); return; } if (!(await validCalendar(a.ownerId, a.companyId, b.calendarId))) { sendConflict(res, "Takvim bu şirkete ait değil."); return; } try { const [r] = await db.insert(workCentersTable).values({ ownerId: a.ownerId, companyId: a.companyId, ...b, calendarId: b.calendarId ?? null }).returning(); res.status(201).json(CreateWorkCenterResponse.parse(publicWorkCenter(r!))); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });
router.get("/work-centers/:id", async (req, res) => { const a = await getAccess(req, res); const p = parseParams(GetWorkCenterParams, req, res); if (!a || !p) return; const [r] = await db.select().from(workCentersTable).where(and(eq(workCentersTable.id, p.id), eq(workCentersTable.ownerId, a.ownerId), ...(a.companyId ? [eq(workCentersTable.companyId, a.companyId)] : []))).limit(1); if (!r) { res.status(404).json({ error: "İş merkezi bulunamadı." }); return; } res.json(GetWorkCenterResponse.parse(publicWorkCenter(r))); });
router.patch("/work-centers/:id", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const p = parseParams(UpdateWorkCenterParams, req, res); const b = parseBody(UpdateWorkCenterBody, req, res); if (!a || !p || !b) return; if (!Object.keys(b).length) { res.status(400).json({ error: "En az bir alan güncellenmelidir." }); return; } if (!a.companyId || !(await validCalendar(a.ownerId, a.companyId, b.calendarId))) { sendConflict(res, "Takvim bu şirkete ait değil."); return; } try { const [r] = await db.update(workCentersTable).set({ ...b, calendarId: "calendarId" in b ? b.calendarId ?? null : undefined, updatedAt: new Date() }).where(and(eq(workCentersTable.id, p.id), eq(workCentersTable.ownerId, a.ownerId), ...(a.companyId ? [eq(workCentersTable.companyId, a.companyId)] : []))).returning(); if (!r) { res.status(404).json({ error: "İş merkezi bulunamadı." }); return; } res.json(UpdateWorkCenterResponse.parse(publicWorkCenter(r))); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });
router.delete("/work-centers/:id", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const p = parseParams(DeleteWorkCenterParams, req, res); if (!a || !p) return; try { const [r] = await db.delete(workCentersTable).where(and(eq(workCentersTable.id, p.id), eq(workCentersTable.ownerId, a.ownerId), ...(a.companyId ? [eq(workCentersTable.companyId, a.companyId)] : []))).returning({ id: workCentersTable.id }); if (!r) { res.status(404).json({ error: "İş merkezi bulunamadı." }); return; } res.status(204).end(); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });

router.get("/operation-definitions", async (req, res) => { const a = await getAccess(req, res, "read", true); if (!a || !requireAnyProductionMenuPermission(a, ["workOrders", "operations", "recipes", "mrpRecipes", "definitions", "organization"], "view", res)) return; const rows = await db.select().from(operationDefinitionsTable).where(and(eq(operationDefinitionsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(operationDefinitionsTable.companyId, a.companyId)] : []))).orderBy(asc(operationDefinitionsTable.code)); res.json(GetOperationDefinitionsResponse.parse(rows.map(publicOperation))); });
router.post("/operation-definitions", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const b = parseBody(CreateOperationDefinitionBody, req, res); if (!a || !b) return; if (!a.companyId || !(await findCompany(a.ownerId, a.companyId))) { sendConflict(res, "Ön önce şirket oluşturulmalıdır."); return; } try { const [r] = await db.insert(operationDefinitionsTable).values({ ownerId: a.ownerId, companyId: a.companyId, ...b }).returning(); res.status(201).json(CreateOperationDefinitionResponse.parse(publicOperation(r!))); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });
router.get("/operation-definitions/:id", async (req, res) => { const a = await getAccess(req, res); const p = parseParams(GetOperationDefinitionParams, req, res); if (!a || !p) return; const [r] = await db.select().from(operationDefinitionsTable).where(and(eq(operationDefinitionsTable.id, p.id), eq(operationDefinitionsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(operationDefinitionsTable.companyId, a.companyId)] : []))).limit(1); if (!r) { res.status(404).json({ error: "İşlem tanımı bulunamadı." }); return; } res.json(GetOperationDefinitionResponse.parse(publicOperation(r))); });
router.patch("/operation-definitions/:id", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const p = parseParams(UpdateOperationDefinitionParams, req, res); const b = parseBody(UpdateOperationDefinitionBody, req, res); if (!a || !p || !b) return; if (!Object.keys(b).length) { res.status(400).json({ error: "En az bir alan güncellenmelidir." }); return; } try { const [r] = await db.update(operationDefinitionsTable).set({ ...b, updatedAt: new Date() }).where(and(eq(operationDefinitionsTable.id, p.id), eq(operationDefinitionsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(operationDefinitionsTable.companyId, a.companyId)] : []))).returning(); if (!r) { res.status(404).json({ error: "İşlem tanımı bulunamadı." }); return; } res.json(UpdateOperationDefinitionResponse.parse(publicOperation(r))); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });
router.delete("/operation-definitions/:id", async (req, res, next) => { const a = await getAccess(req, res, "admin"); const p = parseParams(DeleteOperationDefinitionParams, req, res); if (!a || !p) return; try { const [r] = await db.delete(operationDefinitionsTable).where(and(eq(operationDefinitionsTable.id, p.id), eq(operationDefinitionsTable.ownerId, a.ownerId), ...(a.companyId ? [eq(operationDefinitionsTable.companyId, a.companyId)] : []))).returning({ id: operationDefinitionsTable.id }); if (!r) { res.status(404).json({ error: "İşlem tanımı bulunamadı." }); return; } res.status(204).end(); } catch (e) { if (isDatabaseConflict(e)) sendConflict(res); else next(e); } });

router.get("/organization/context", async (req, res) => {
  const access = await getAccess(req, res, "read", false, true);
  if (!access) return;
  const company = access.companyId ? await findCompany(access.ownerId, access.companyId) : undefined;
  if (access.companyId && !company) { res.status(404).json({ error: "Şirket bulunamadı." }); return; }
  let employee: typeof employeesTable.$inferSelect | undefined;
  if (!access.isOwner) {
    if (!access.employeeId || !access.companyId) { res.status(404).json({ error: "Çalışan üyeliği bulunamadı." }); return; }
    const [membership] = await db.select().from(employeesTable).where(and(
      eq(employeesTable.id, access.employeeId),
      eq(employeesTable.ownerId, access.ownerId),
      eq(employeesTable.companyId, access.companyId),
      eq(employeesTable.clerkUserId, getClerkUserId(req) ?? ""),
    )).limit(1);
    if (!membership || !company) { res.status(404).json({ error: "Üyelik bulunamadı." }); return; }
    employee = membership;
  }
  res.json(GetOrganizationContextResponse.parse({
    company: company ? publicCompany(company) : null,
    employee: employee ? publicEmployee(employee) : null,
    role: access.role,
    isOwner: access.isOwner,
    branchId: access.branchId,
  }));
});

router.post("/employees/:id/invitations", async (req, res) => {
  const access = await getAccess(req, res, "admin", true); const params = parseParams(InviteEmployeeParams, req, res); if (!access || !params) return;
  const [employee] = await db.select().from(employeesTable).where(and(eq(employeesTable.id, params.id), eq(employeesTable.ownerId, access.ownerId), ...(access.companyId ? [eq(employeesTable.companyId, access.companyId)] : []), ...(!access.isOwner && access.branchId ? [eq(employeesTable.branchId, access.branchId)] : []))).limit(1);
  if (!employee) { res.status(404).json({ error: "Çalışan bulunamadı." }); return; }
  if (!employee.loginEmail || employee.clerkUserId) { sendConflict(res, "Çalışanın davet e-postası eksik veya hesap zaten bağlı."); return; }
  const oneTimeToken = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const tokenHash = createHash("sha256").update(oneTimeToken).digest("hex");
  try {
    const invitation = await db.transaction(async (tx) => {
      await tx.update(employeeInvitationsTable).set({ revokedAt: new Date() }).where(and(
        eq(employeeInvitationsTable.ownerId, access.ownerId),
        eq(employeeInvitationsTable.employeeId, employee.id),
        isNull(employeeInvitationsTable.clerkInvitationId),
        isNull(employeeInvitationsTable.acceptedAt),
        isNull(employeeInvitationsTable.revokedAt),
      ));
      const [created] = await tx.insert(employeeInvitationsTable).values({
        ownerId: access.ownerId,
        employeeId: employee.id,
        tokenHash,
        expiresAt,
      }).returning();
      return created!;
    });
    res.status(201).json(InviteEmployeeResponse.parse({
      id: invitation.id,
      employeeId: invitation.employeeId,
      status: "pending",
      expiresAt: invitation.expiresAt,
      createdAt: invitation.createdAt,
      oneTimeToken,
    }));
  } catch (error) {
    if (isDatabaseConflict(error)) sendConflict(res);
    else throw error;
  }
});

router.post("/employees/:id/email-invitations", async (req, res, next) => {
  const access = await getAccess(req, res, "admin");
  const params = parseParams(SendEmployeeEmailInvitationParams, req, res);
  if (!access || !params) return;

  const [employee] = await db.select().from(employeesTable).where(and(
    eq(employeesTable.id, params.id),
    eq(employeesTable.ownerId, access.ownerId),
    ...(access.companyId ? [eq(employeesTable.companyId, access.companyId)] : []),
    ...(access.branchId ? [eq(employeesTable.branchId, access.branchId)] : []),
  )).limit(1);
  if (!employee) { res.status(404).json({ error: "Çalışan bulunamadı." }); return; }
  if (!employee.loginEmail || employee.clerkUserId || employee.status !== "active") {
    sendConflict(res, "Aktif çalışanın davet e-postası tanımlanmalı ve hesaba bağlı olmamalıdır.");
    return;
  }

  const invitationId = randomUUID();
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + 7 * 24 * 60 * 60 * 1000);
  const tokenHash = createHash("sha256").update(randomBytes(32).toString("base64url")).digest("hex");
  let invitation: typeof employeeInvitationsTable.$inferSelect;
  try {
    const [created] = await db.insert(employeeInvitationsTable).values({
      id: invitationId,
      ownerId: access.ownerId,
      employeeId: employee.id,
      tokenHash,
      expiresAt,
    }).returning();
    invitation = created!;
  } catch (error) {
    if (isDatabaseConflict(error)) { sendConflict(res); return; }
    next(error);
    return;
  }

  let clerkInvitationId: string | undefined;
  try {
    const clerkInvitation = await clerkClient.invitations.createInvitation({
      emailAddress: employee.loginEmail.trim().toLowerCase(),
      expiresInDays: 7,
      ignoreExisting: true,
      notify: true,
      redirectUrl: buildEmployeeInvitationRedirectUrl(invitation.id, req),
      publicMetadata: { employeeInvitationId: invitation.id },
    });
    clerkInvitationId = clerkInvitation.id;
    const [updated] = await db.update(employeeInvitationsTable)
      .set({ clerkInvitationId })
      .where(and(eq(employeeInvitationsTable.id, invitation.id), eq(employeeInvitationsTable.ownerId, access.ownerId)))
      .returning();
    if (!updated) throw new Error("Invitation tracking record disappeared.");
    res.status(201).json(SendEmployeeEmailInvitationResponse.parse({
      id: invitation.id,
      employeeId: employee.id,
      emailAddress: employee.loginEmail.trim().toLowerCase(),
      status: "sent",
      expiresAt: invitation.expiresAt,
      createdAt: invitation.createdAt,
    }));
  } catch {
    if (clerkInvitationId) {
      try { await clerkClient.invitations.revokeInvitation(clerkInvitationId); } catch { /* Prevent a failed delivery record from being treated as an active invitation. */ }
    }
    try {
      await db.update(employeeInvitationsTable).set({ revokedAt: new Date() }).where(and(
        eq(employeeInvitationsTable.id, invitation.id),
        eq(employeeInvitationsTable.ownerId, access.ownerId),
        isNull(employeeInvitationsTable.acceptedAt),
        isNull(employeeInvitationsTable.revokedAt),
      ));
    } catch (error) {
      next(error);
      return;
    }
    res.status(503).json({ error: "Davet e-postası gönderilemedi. E-posta adresini kontrol edip tekrar deneyin." });
  }
});

router.post("/membership-invitations/accept", async (req, res) => {
  const userId = getClerkUserId(req);
  if (!userId) { res.status(401).json({ error: "Oturum açmanız gerekiyor." }); return; }
  const body = parseBody(AcceptMembershipInvitationBody, req, res);
  if (!body) return;
  try {
    const clerkUser = await clerkClient.users.getUser(userId);
    const verifiedEmails = clerkUser.emailAddresses.filter((x) => x.verification?.status === "verified").map((x) => x.emailAddress.trim().toLowerCase());
    if (!verifiedEmails.length) { res.status(401).json({ error: "Davet kabulü için doğrulanmış e-posta gerekir." }); return; }
    const tokenHash = createHash("sha256").update(body.invitationToken).digest("hex");
    const [invitation] = await db.select().from(employeeInvitationsTable).where(and(eq(employeeInvitationsTable.tokenHash, tokenHash), isNull(employeeInvitationsTable.acceptedAt), isNull(employeeInvitationsTable.revokedAt), gt(employeeInvitationsTable.expiresAt, new Date()))).limit(1);
    if (!invitation) { res.status(400).json({ error: "Davet geçersiz, süresi dolmuş veya kullanılmış." }); return; }
    const [employee] = await db.select().from(employeesTable).where(and(eq(employeesTable.id, invitation.employeeId), eq(employeesTable.ownerId, invitation.ownerId))).limit(1);
    if (!employee || employee.status !== "active" || !employee.loginEmail || !verifiedEmails.includes(employee.loginEmail.trim().toLowerCase())) { res.status(401).json({ error: "Doğrulanmış e-posta davet edilen çalışanla eşleşmiyor." }); return; }
    if (employee.clerkUserId && employee.clerkUserId !== userId) { sendConflict(res, "Davet başka bir hesaba bağlanmış."); return; }
    const [ownedCompany] = await db.select({ id: companiesTable.id }).from(companiesTable).where(eq(companiesTable.ownerId, userId)).limit(1);
    if (ownedCompany) { sendConflict(res, "Şirket sahibi olan hesap çalışan davetini kabul edemez."); return; }
    const linkedEmployees = await db.select({ id: employeesTable.id }).from(employeesTable).where(eq(employeesTable.clerkUserId, userId));
    if (linkedEmployees.some((linked) => linked.id !== employee.id)) {
      sendConflict(res, "Bu hesap başka bir çalışan üyeliğine zaten bağlı.");
      return;
    }
    const company = await findCompany(invitation.ownerId, employee.companyId);
    if (!company || !(await validBranch(invitation.ownerId, employee.companyId, employee.branchId))) {
      sendConflict(res, "Çalışanın şirket veya şube bağlantısı geçersiz.");
      return;
    }
    const result = await db.transaction(async (tx) => {
      if (!employee.clerkUserId) {
        const [claimed] = await tx.update(employeesTable).set({ clerkUserId: userId, updatedAt: new Date() }).where(and(
          eq(employeesTable.id, employee.id),
          eq(employeesTable.ownerId, invitation.ownerId),
          eq(employeesTable.companyId, employee.companyId),
          isNull(employeesTable.clerkUserId),
        )).returning({ id: employeesTable.id });
        if (!claimed) throw new InvitationConflictError("Employee account was claimed concurrently.");
      }
      const [accepted] = await tx.update(employeeInvitationsTable).set({ acceptedAt: new Date() }).where(and(eq(employeeInvitationsTable.id, invitation.id), eq(employeeInvitationsTable.ownerId, invitation.ownerId), isNull(employeeInvitationsTable.acceptedAt), isNull(employeeInvitationsTable.revokedAt), gt(employeeInvitationsTable.expiresAt, new Date()))).returning({ id: employeeInvitationsTable.id });
      if (!accepted) throw new InvitationConflictError("Invitation was accepted concurrently.");
      return true;
    });
    if (!result) { sendConflict(res, "Davet daha önce kabul edilmiş veya başka bir hesaba bağlanmış."); return; }
    const [boundEmployee] = await db.select().from(employeesTable).where(and(eq(employeesTable.id, employee.id), eq(employeesTable.ownerId, employee.ownerId), eq(employeesTable.clerkUserId, userId))).limit(1);
    if (!company || !boundEmployee) { sendConflict(res, "Üyelik doğrulanamadı."); return; }
    res.json(AcceptMembershipInvitationResponse.parse({
      company: publicCompany(company),
      employee: publicEmployee(boundEmployee),
      role: boundEmployee.role,
      isOwner: false,
      branchId: boundEmployee.branchId,
    }));
  } catch (error) {
    if (error instanceof InvitationConflictError) {
      sendConflict(res, "Davet daha önce kabul edilmiş veya bu hesap başka bir üyeliğe bağlı.");
      return;
    }
    if (isDatabaseConflict(error)) {
      sendConflict(res, "Hesap başka bir üyeliğe bağlanmış veya davet artık kullanılamıyor.");
      return;
    }
    res.status(503).json({ error: "Davet şu anda doğrulanamadı. Lütfen daha sonra tekrar deneyin." });
  }
});

router.post("/membership-email-invitations/accept", async (req, res) => {
  const userId = getClerkUserId(req);
  if (!userId) { res.status(401).json({ error: "Oturum açmanız gerekiyor." }); return; }
  const body = parseBody(AcceptEmployeeEmailInvitationBody, req, res);
  if (!body) return;

  try {
    const clerkUser = await clerkClient.users.getUser(userId);
    const verifiedEmails = clerkUser.emailAddresses
      .filter((email) => email.verification?.status === "verified")
      .map((email) => email.emailAddress.trim().toLowerCase());
    if (!verifiedEmails.length) { res.status(401).json({ error: "Davet kabulü için doğrulanmış e-posta gerekir." }); return; }

    const [invitation] = await db.select().from(employeeInvitationsTable)
      .where(eq(employeeInvitationsTable.id, body.invitationId))
      .limit(1);
    if (!invitation || !invitation.clerkInvitationId) {
      res.status(400).json({ error: "E-posta daveti bulunamadı veya kullanılamıyor." });
      return;
    }
    const [employee] = await db.select().from(employeesTable)
      .where(and(eq(employeesTable.id, invitation.employeeId), eq(employeesTable.ownerId, invitation.ownerId)))
      .limit(1);
    if (!employee) { res.status(400).json({ error: "Davet edilen çalışan kaydı bulunamadı." }); return; }
    const company = await findCompany(invitation.ownerId, employee.companyId);
    if (!company || !(await validBranch(invitation.ownerId, employee.companyId, employee.branchId))) {
      sendConflict(res, "Çalışanın şirket veya şube bağlantısı geçersiz.");
      return;
    }

    const acceptanceState = getEmployeeEmailInvitationAcceptanceState({
      currentUserId: userId,
      linkedClerkUserId: employee.clerkUserId,
      employeeStatus: employee.status,
      employeeEmail: employee.loginEmail,
      verifiedEmails,
      acceptedAt: invitation.acceptedAt,
      revokedAt: invitation.revokedAt,
      expiresAt: invitation.expiresAt,
    });
    // The employee link is authoritative after the first verified acceptance.
    // Clerk keeps invitation data around, so subsequent app loads remain idempotent.
    if (acceptanceState === "already-linked") {
      res.json(AcceptEmployeeEmailInvitationResponse.parse({
        company: publicCompany(company),
        employee: publicEmployee(employee),
        role: employee.role,
        isOwner: false,
        branchId: employee.branchId,
      }));
      return;
    }
    if (acceptanceState === "unavailable") {
      res.status(400).json({ error: "Davet geçersiz, süresi dolmuş veya kullanılmış." });
      return;
    }
    if (acceptanceState === "inactive") {
      sendConflict(res, "Pasif çalışan daveti kabul edemez.");
      return;
    }
    if (acceptanceState === "email-mismatch") {
      const currentPrimaryEmail = clerkUser.emailAddresses.find(
        (email) => email.id === clerkUser.primaryEmailAddressId,
      )?.emailAddress ?? null;
      res.status(401).json({
        error: getEmployeeEmailInvitationMismatchMessage(
          employee.loginEmail,
          clerkUser.emailAddresses,
          currentPrimaryEmail,
        ),
      });
      return;
    }
    if (acceptanceState === "linked-elsewhere") { sendConflict(res, "Davet başka bir hesaba bağlanmış."); return; }

    const [ownedCompany] = await db.select({ id: companiesTable.id }).from(companiesTable).where(eq(companiesTable.ownerId, userId)).limit(1);
    if (ownedCompany) { sendConflict(res, "Şirket sahibi olan hesap çalışan davetini kabul edemez."); return; }
    const linkedEmployees = await db.select({ id: employeesTable.id }).from(employeesTable).where(eq(employeesTable.clerkUserId, userId));
    if (linkedEmployees.length) {
      sendConflict(res, "Bu hesap başka bir çalışan üyeliğine zaten bağlı.");
      return;
    }

    await db.transaction(async (tx) => {
      const [claimed] = await tx.update(employeesTable).set({ clerkUserId: userId, updatedAt: new Date() }).where(and(
        eq(employeesTable.id, employee.id),
        eq(employeesTable.ownerId, invitation.ownerId),
        eq(employeesTable.companyId, employee.companyId),
        isNull(employeesTable.clerkUserId),
      )).returning({ id: employeesTable.id });
      if (!claimed) throw new InvitationConflictError("Employee account was claimed concurrently.");
      const [accepted] = await tx.update(employeeInvitationsTable).set({ acceptedAt: new Date() }).where(and(
        eq(employeeInvitationsTable.id, invitation.id),
        eq(employeeInvitationsTable.ownerId, invitation.ownerId),
        isNull(employeeInvitationsTable.acceptedAt),
        isNull(employeeInvitationsTable.revokedAt),
        gt(employeeInvitationsTable.expiresAt, new Date()),
      )).returning({ id: employeeInvitationsTable.id });
      if (!accepted) throw new InvitationConflictError("Invitation was accepted concurrently.");
    });

    const [boundEmployee] = await db.select().from(employeesTable).where(and(
      eq(employeesTable.id, employee.id),
      eq(employeesTable.ownerId, invitation.ownerId),
      eq(employeesTable.clerkUserId, userId),
    )).limit(1);
    if (!boundEmployee) { sendConflict(res, "Üyelik doğrulanamadı."); return; }
    res.json(AcceptEmployeeEmailInvitationResponse.parse({
      company: publicCompany(company),
      employee: publicEmployee(boundEmployee),
      role: boundEmployee.role,
      isOwner: false,
      branchId: boundEmployee.branchId,
    }));
  } catch (error) {
    if (error instanceof InvitationConflictError || isDatabaseConflict(error)) {
      sendConflict(res, "Hesap başka bir üyeliğe bağlanmış veya davet artık kullanılamıyor.");
      return;
    }
    res.status(503).json({ error: "Davet şu anda doğrulanamadı. Lütfen daha sonra tekrar deneyin." });
  }
});

export default router;