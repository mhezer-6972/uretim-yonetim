export type WorkOrderQualityCheckpointForPolicy = {
  id: string;
  kind: "first_sample" | "process" | "final";
  operationId: string | null;
};

export type WorkOrderOperationForPolicy = {
  id: string;
  sequence: number;
};

export type WorkOrderOperationProgressForPolicy = WorkOrderOperationForPolicy & {
  status: "pending" | "in_progress" | "completed" | "skipped";
};

export function canScheduleProcessCheckpointAtOperation(
  operations: readonly WorkOrderOperationProgressForPolicy[],
  operationId: string,
): boolean {
  const target = operations.find((operation) => operation.id === operationId);
  if (!target || target.status === "skipped") return false;
  return !operations.some((operation) =>
    operation.sequence > target.sequence && operation.status !== "pending",
  );
}

export type QualityOperationStageForPolicy = {
  name: string;
  station?: string | null;
  sequence: number;
};

export type ProcessQualifiedCriterionForPolicy = {
  processName?: string | null;
  processNumber?: string | null;
};

function normalizeQualityProcessText(value: string) {
  return value.trim().toLocaleLowerCase("tr-TR");
}

export function criteriaForCheckpointOperation<T extends ProcessQualifiedCriterionForPolicy>(
  criteria: readonly T[],
  operation: QualityOperationStageForPolicy | null | undefined,
): T[] {
  if (!operation) return [...criteria];
  const operationTerms = normalizeQualityProcessText(
    `${operation.name} ${operation.station ?? ""} ${operation.sequence + 1}`,
  );
  const operationNumber = String(operation.sequence + 1);

  return criteria.filter((criterion) => {
    const processName = criterion.processName?.trim();
    const processNumber = criterion.processNumber?.trim();
    if (!processName && !processNumber) return true;

    const normalizedName = processName ? normalizeQualityProcessText(processName) : "";
    const matchesName = !processName ||
      operationTerms.includes(normalizedName) ||
      normalizedName.includes(normalizeQualityProcessText(operation.name));
    const matchesNumber = !processNumber ||
      processNumber === operationNumber ||
      processNumber === operationNumber.padStart(2, "0");

    return matchesName && matchesNumber;
  });
}

export function checkpointsBlockingOperationTransition<T extends WorkOrderQualityCheckpointForPolicy>(
  checkpoints: T[],
  operations: WorkOrderOperationForPolicy[],
  operationId: string,
  nextStatus: "in_progress" | "skipped",
): T[] {
  const operation = operations.find((item) => item.id === operationId);
  if (!operation) return [];
  const precedingOperationIds = new Set(
    operations.filter((item) => item.sequence < operation.sequence).map((item) => item.id),
  );
  return checkpoints.filter((checkpoint) =>
    (checkpoint.kind === "first_sample" && checkpoint.operationId === operationId) ||
    (checkpoint.kind === "process" && (
      precedingOperationIds.has(checkpoint.operationId ?? "") ||
      (nextStatus === "skipped" && checkpoint.operationId === operationId)
    )),
  );
}

export function checkpointsBlockingWorkOrderCompletion<T extends WorkOrderQualityCheckpointForPolicy>(
  checkpoints: T[],
): T[] {
  return checkpoints.filter((checkpoint) => checkpoint.kind !== "final");
}
