import { getTableColumns, sql } from "drizzle-orm";
import { qualityInspectionsTable } from "@workspace/db";

export const legacyQualityInspectionSelection = {
  ...getTableColumns(qualityInspectionsTable),
  goodsReceiptItemId: sql<string | null>`null`,
};

function hasDatabaseErrorCode(error: unknown, expectedCode: string): boolean {
  const seen = new Set<object>();
  let current: unknown = error;

  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    if ("code" in current && current.code === expectedCode) return true;
    current = "cause" in current ? current.cause : undefined;
  }

  return false;
}

export async function withOptionalGoodsReceiptItemColumn<T>(
  query: (useLegacySelection: boolean) => Promise<T>,
): Promise<T> {
  try {
    return await query(false);
  } catch (error) {
    if (!hasDatabaseErrorCode(error, "42703")) throw error;
    return query(true);
  }
}
