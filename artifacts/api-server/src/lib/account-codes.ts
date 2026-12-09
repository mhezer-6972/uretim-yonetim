export type AccountCodeType = "customer" | "supplier" | "subcontractor";

export function isSupplierCompatibleAccountType(type: string): boolean {
  return type === "supplier" || type === "subcontractor";
}

export type AccountCodeRow = {
  accountingCode: string | null;
  warehouseCode: string | null;
};

export type AccountCodeSuggestion = {
  accountingCode: string;
  warehouseCode: string;
};

export function getAccountCodeSuggestion(
  type: AccountCodeType,
  rows: AccountCodeRow[],
): AccountCodeSuggestion {
  const accountingPrefix = type === "customer" ? "120" : "320";
  const warehousePrefix = type === "customer" ? "MUS" : type === "supplier" ? "TED" : "TAS";
  const accountingPattern = new RegExp(`^${accountingPrefix}\\.01\\.(\\d{3,})$`);
  const warehousePattern = new RegExp(`^${warehousePrefix}-(\\d{4,})$`);

  let accountingSequence = 0;
  let warehouseSequence = 1000;
  for (const row of rows) {
    const accountingMatch = row.accountingCode?.match(accountingPattern);
    if (accountingMatch) {
      accountingSequence = Math.max(accountingSequence, Number(accountingMatch[1]));
    }
    const warehouseMatch = row.warehouseCode?.match(warehousePattern);
    if (warehouseMatch) {
      warehouseSequence = Math.max(warehouseSequence, Number(warehouseMatch[1]));
    }
  }

  return {
    accountingCode: `${accountingPrefix}.01.${String(accountingSequence + 1).padStart(3, "0")}`,
    warehouseCode: `${warehousePrefix}-${String(warehouseSequence + 1).padStart(4, "0")}`,
  };
}

export function validateAccountCodes(
  type: AccountCodeType,
  accountingCode: string | null,
  warehouseCode: string | null,
): string | undefined {
  const accountingPrefix = type === "customer" ? "120" : "320";
  const warehousePrefix = type === "customer" ? "MUS" : type === "supplier" ? "TED" : "TAS";
  if (accountingCode && !new RegExp(`^${accountingPrefix}\\.\\d{2}\\.\\d{3,}$`).test(accountingCode)) {
    return type === "customer"
      ? "Müşteri THP kodu 120.XX.NNN biçiminde olmalıdır."
      : "Tedarikçi ve taşeron THP kodu 320.XX.NNN biçiminde olmalıdır.";
  }
  if (warehouseCode && !new RegExp(`^${warehousePrefix}-\\d{4,}$`).test(warehouseCode)) {
    return type === "customer"
      ? "Müşteri depo kodu MUS-NNNN biçiminde olmalıdır."
      : type === "supplier"
        ? "Tedarikçi depo kodu TED-NNNN biçiminde olmalıdır."
        : "Taşeron depo kodu TAS-NNNN biçiminde olmalıdır.";
  }
  return undefined;
}
