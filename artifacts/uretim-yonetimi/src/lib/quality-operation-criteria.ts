export type QualityOperationStage = {
  name: string;
  station?: string | null;
  sequence: number;
};

export type ProcessQualifiedCriterion = {
  processName?: string | null;
  processNumber?: string | null;
};

function normalizeSearchText(value: string) {
  return value.trim().toLocaleLowerCase('tr-TR');
}

export function criteriaForQualityOperation<T extends ProcessQualifiedCriterion>(
  criteria: readonly T[],
  operation: QualityOperationStage | null | undefined,
): T[] {
  if (!operation) return [...criteria];
  const operationTerms = normalizeSearchText(
    `${operation.name} ${operation.station ?? ''} ${operation.sequence + 1}`,
  );
  const operationNumber = String(operation.sequence + 1);

  return criteria.filter((criterion) => {
    const processName = criterion.processName?.trim();
    const processNumber = criterion.processNumber?.trim();
    if (!processName && !processNumber) return true;

    const normalizedName = processName ? normalizeSearchText(processName) : '';
    const matchesName = !processName ||
      operationTerms.includes(normalizedName) ||
      normalizedName.includes(normalizeSearchText(operation.name));
    const matchesNumber = !processNumber ||
      processNumber === operationNumber ||
      processNumber === operationNumber.padStart(2, '0');

    return matchesName && matchesNumber;
  });
}
