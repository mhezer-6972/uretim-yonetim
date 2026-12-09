import { and, eq, inArray, sql } from "drizzle-orm";
import {
  branchContactDetailsTable,
  companyProfileDetailsTable,
  db,
} from "@workspace/db";

export async function organizationContactDetailsAvailable(): Promise<boolean> {
  const result = await db.execute(sql`
    select
      to_regclass('company_profile_details') is not null as company_profile_details,
      to_regclass('branch_contact_details') is not null as branch_contact_details
  `);
  const row = result.rows[0] as {
    company_profile_details?: boolean;
    branch_contact_details?: boolean;
  } | undefined;
  return Boolean(row?.company_profile_details && row.branch_contact_details);
}

export async function getCompanyProfileDetails(
  ownerId: string,
  companyIds: string[],
  available = false,
) {
  if (!available || companyIds.length === 0) return new Map();
  const rows = await db.select().from(companyProfileDetailsTable).where(and(
    eq(companyProfileDetailsTable.ownerId, ownerId),
    inArray(companyProfileDetailsTable.companyId, companyIds),
  ));
  return new Map(rows.map((row) => [row.companyId, row]));
}

export async function getBranchContactDetails(
  ownerId: string,
  branchIds: string[],
  available = false,
) {
  if (!available || branchIds.length === 0) return new Map();
  const rows = await db.select().from(branchContactDetailsTable).where(and(
    eq(branchContactDetailsTable.ownerId, ownerId),
    inArray(branchContactDetailsTable.branchId, branchIds),
  ));
  return new Map(rows.map((row) => [row.branchId, row]));
}

export function normalizeContactValue(value: string | null | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

export function hasNonEmptyContactValue(values: Array<string | null | undefined>): boolean {
  return values.some((value) => Boolean(value?.trim()));
}
