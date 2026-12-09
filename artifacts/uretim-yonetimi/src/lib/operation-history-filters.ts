export function operationHistoryDateBoundary(value: string, end: boolean): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const [year, month, day] = value.split("-").map(Number);
  if (year! < 1 || month! < 1 || month! > 12 || day! < 1 || day! > 31) return undefined;
  const date = new Date(`${value}T00:00:00`);
  if (!Number.isFinite(date.getTime()) || date.getFullYear() !== year || date.getMonth() + 1 !== month || date.getDate() !== day) return undefined;
  if (end) date.setDate(date.getDate() + 1);
  if (!Number.isFinite(date.getTime()) || date.getFullYear() > 9999) return undefined;
  return date.toISOString();
}
