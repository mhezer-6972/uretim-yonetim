type SchemaColumn = {
  table_name: string;
  column_name: string;
  data_type: string;
  udt_name: string;
};

export function getMissingSchemaColumns(
  sourceColumns: SchemaColumn[],
  targetColumns: SchemaColumn[],
): string[] {
  const columnKey = (column: SchemaColumn) =>
    JSON.stringify([column.table_name, column.column_name, column.data_type, column.udt_name]);
  const targetKeys = new Set(targetColumns.map(columnKey));
  return sourceColumns
    .filter((column) => !targetKeys.has(columnKey(column)))
    .map((column) => `${column.table_name}.${column.column_name}`);
}

export function getSafeDatabaseErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("code" in error)) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Za-z0-9_]{1,32}$/.test(code) ? code : null;
}
