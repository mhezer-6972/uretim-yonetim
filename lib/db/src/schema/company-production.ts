import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const employeeRoleEnum = pgEnum("employee_role", [
  "admin",
  "planner",
  "operator",
  "viewer",
]);

export type ProductionMenuKey =
  | "dashboard"
  | "orders"
  | "planning"
  | "workOrders"
  | "operations"
  | "quality"
  | "shipments"
  | "recipes"
  | "mrpRecipes"
  | "definitions"
  | "accounts"
  | "stock"
  | "invoices"
  | "organization"
  | "reports"
  | "accounting"
  | "settings";
export type EmployeeMenuPermissionOverrides = Partial<
  Record<ProductionMenuKey, { view?: boolean; edit?: boolean }>
>;

export const companiesTable = pgTable(
  "companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("companies_owner_id_unique_idx").on(table.ownerId),
    uniqueIndex("companies_owner_code_idx").on(table.ownerId, table.code),
    uniqueIndex("companies_owner_record_id_idx").on(table.ownerId, table.id),
    check("companies_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("companies_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
  ],
);

export const branchesTable = pgTable(
  "branches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    companyId: uuid("company_id").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    status: text("status", { enum: ["active", "inactive"] }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({ name: "branches_company_id_fk", columns: [table.companyId], foreignColumns: [companiesTable.id] }).onDelete("cascade"),
    uniqueIndex("branches_owner_company_code_idx").on(table.ownerId, table.companyId, table.code),
    uniqueIndex("branches_owner_record_id_idx").on(table.ownerId, table.id),
    check("branches_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("branches_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
  ],
);

export const employeesTable = pgTable(
  "employees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    companyId: uuid("company_id").notNull(),
    branchId: uuid("branch_id"),
    employeeCode: text("employee_code").notNull(),
    name: text("name").notNull(),
    surname: text("surname").notNull(),
    status: text("status", { enum: ["active", "inactive"] }).notNull().default("active"),
    role: employeeRoleEnum("role").notNull().default("viewer"),
    loginEmail: text("login_email"),
    menuPermissions: jsonb("menu_permissions")
      .$type<EmployeeMenuPermissionOverrides>()
      .notNull()
      .default({}),
    clerkUserId: text("clerk_user_id"),
    lastDeletedAt: timestamp("last_deleted_at", { withTimezone: true }),
    lastDeletionReason: text("last_deletion_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({ name: "employees_company_id_fk", columns: [table.companyId], foreignColumns: [companiesTable.id] }).onDelete("cascade"),
    foreignKey({ name: "employees_branch_id_fk", columns: [table.branchId], foreignColumns: [branchesTable.id] }).onDelete("restrict"),
    uniqueIndex("employees_owner_company_code_idx").on(table.ownerId, table.companyId, table.employeeCode),
    uniqueIndex("employees_owner_record_id_idx").on(table.ownerId, table.id),
    uniqueIndex("employees_clerk_user_id_unique_idx").on(table.clerkUserId),
    check("employees_code_nonblank_check", sql`length(trim(${table.employeeCode})) > 0`),
    check("employees_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
    check("employees_surname_nonblank_check", sql`length(trim(${table.surname})) > 0`),
  ],
);

export const employeeInvitationsTable = pgTable(
  "employee_invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    employeeId: uuid("employee_id").notNull(),
    tokenHash: text("token_hash").notNull(),
    clerkInvitationId: text("clerk_invitation_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({ name: "employee_invitations_employee_id_fk", columns: [table.employeeId], foreignColumns: [employeesTable.id] }).onDelete("cascade"),
    uniqueIndex("employee_invitations_token_hash_idx").on(table.tokenHash),
    uniqueIndex("employee_invitations_owner_record_id_idx").on(table.ownerId, table.id),
  ],
);

export const workCalendarsTable = pgTable(
  "work_calendars",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    companyId: uuid("company_id").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    timeZone: text("time_zone").notNull().default("UTC"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({ name: "work_calendars_company_id_fk", columns: [table.companyId], foreignColumns: [companiesTable.id] }).onDelete("cascade"),
    uniqueIndex("work_calendars_owner_company_code_idx").on(table.ownerId, table.companyId, table.code),
    uniqueIndex("work_calendars_owner_record_id_idx").on(table.ownerId, table.id),
    check("work_calendars_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("work_calendars_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
  ],
);

export const shiftsTable = pgTable(
  "shifts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    companyId: uuid("company_id").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({ name: "shifts_company_id_fk", columns: [table.companyId], foreignColumns: [companiesTable.id] }).onDelete("cascade"),
    uniqueIndex("shifts_owner_company_code_idx").on(table.ownerId, table.companyId, table.code),
    uniqueIndex("shifts_owner_record_id_idx").on(table.ownerId, table.id),
    check("shifts_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("shifts_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
  ],
);

export const calendarDaysTable = pgTable(
  "calendar_days",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    calendarId: uuid("calendar_id").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    shiftId: uuid("shift_id"),
    working: text("working", { enum: ["working", "non_working"] }).notNull().default("working"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({ name: "calendar_days_calendar_id_fk", columns: [table.calendarId], foreignColumns: [workCalendarsTable.id] }).onDelete("cascade"),
    foreignKey({ name: "calendar_days_shift_id_fk", columns: [table.shiftId], foreignColumns: [shiftsTable.id] }).onDelete("set null"),
    uniqueIndex("calendar_days_calendar_date_idx").on(table.calendarId, table.day),
    uniqueIndex("calendar_days_owner_record_id_idx").on(table.ownerId, table.id),
  ],
);

export const workCentersTable = pgTable(
  "work_centers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    companyId: uuid("company_id").notNull(),
    calendarId: uuid("calendar_id"),
    code: text("code").notNull(),
    name: text("name").notNull(),
    capacity: numeric("capacity", { precision: 14, scale: 4, mode: "number" }).notNull().default(1),
    capacityUnit: text("capacity_unit").notNull().default("hours"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({ name: "work_centers_company_id_fk", columns: [table.companyId], foreignColumns: [companiesTable.id] }).onDelete("cascade"),
    foreignKey({ name: "work_centers_calendar_id_fk", columns: [table.calendarId], foreignColumns: [workCalendarsTable.id] }).onDelete("set null"),
    uniqueIndex("work_centers_owner_company_code_idx").on(table.ownerId, table.companyId, table.code),
    uniqueIndex("work_centers_owner_record_id_idx").on(table.ownerId, table.id),
    check("work_centers_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("work_centers_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
    check("work_centers_capacity_positive_check", sql`${table.capacity} > 0`),
    check("work_centers_capacity_unit_nonblank_check", sql`length(trim(${table.capacityUnit})) > 0`),
  ],
);

export const operationDefinitionsTable = pgTable(
  "operation_definitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    companyId: uuid("company_id").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    unit: text("unit").notNull().default("piece"),
    fixedCost: numeric("fixed_cost", { precision: 14, scale: 4, mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({ name: "operation_definitions_company_id_fk", columns: [table.companyId], foreignColumns: [companiesTable.id] }).onDelete("cascade"),
    uniqueIndex("operation_definitions_owner_company_code_idx").on(table.ownerId, table.companyId, table.code),
    uniqueIndex("operation_definitions_owner_record_id_idx").on(table.ownerId, table.id),
    check("operation_definitions_code_nonblank_check", sql`length(trim(${table.code})) > 0`),
    check("operation_definitions_name_nonblank_check", sql`length(trim(${table.name})) > 0`),
    check("operation_definitions_unit_nonblank_check", sql`length(trim(${table.unit})) > 0`),
    check("operation_definitions_fixed_cost_nonnegative_check", sql`${table.fixedCost} >= 0`),
  ],
);

export const insertCompanySchema = createInsertSchema(companiesTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertBranchSchema = createInsertSchema(branchesTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertEmployeeSchema = createInsertSchema(employeesTable).omit({
  id: true,
  clerkUserId: true,
  lastDeletedAt: true,
  lastDeletionReason: true,
  createdAt: true,
  updatedAt: true,
});
export const insertEmployeeInvitationSchema = createInsertSchema(employeeInvitationsTable).omit({ id: true, createdAt: true });
export const insertWorkCalendarSchema = createInsertSchema(workCalendarsTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertShiftSchema = createInsertSchema(shiftsTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertCalendarDaySchema = createInsertSchema(calendarDaysTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertWorkCenterSchema = createInsertSchema(workCentersTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertOperationDefinitionSchema = createInsertSchema(operationDefinitionsTable).omit({ id: true, createdAt: true, updatedAt: true });

export type InsertCompany = z.infer<typeof insertCompanySchema>;
export type InsertBranch = z.infer<typeof insertBranchSchema>;
export type InsertEmployee = z.infer<typeof insertEmployeeSchema>;
export type InsertEmployeeInvitation = z.infer<typeof insertEmployeeInvitationSchema>;
export type InsertWorkCalendar = z.infer<typeof insertWorkCalendarSchema>;
export type InsertShift = z.infer<typeof insertShiftSchema>;
export type InsertCalendarDay = z.infer<typeof insertCalendarDaySchema>;
export type InsertWorkCenter = z.infer<typeof insertWorkCenterSchema>;
export type InsertOperationDefinition = z.infer<typeof insertOperationDefinitionSchema>;
export type Company = typeof companiesTable.$inferSelect;
export type Branch = typeof branchesTable.$inferSelect;
export type Employee = typeof employeesTable.$inferSelect;
export type EmployeeInvitation = typeof employeeInvitationsTable.$inferSelect;
export type WorkCalendar = typeof workCalendarsTable.$inferSelect;
export type Shift = typeof shiftsTable.$inferSelect;
export type CalendarDay = typeof calendarDaysTable.$inferSelect;
export type WorkCenter = typeof workCentersTable.$inferSelect;
export type OperationDefinition = typeof operationDefinitionsTable.$inferSelect;