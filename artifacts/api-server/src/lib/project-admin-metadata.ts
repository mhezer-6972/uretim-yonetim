export const PROJECT_ADMIN_METADATA_KEY = "projectAdminConfig";
export const PROJECT_ADMIN_ROOT_MIGRATION_METADATA_KEY = "projectAdminRootMigration";

type MetadataRecord = Record<string, unknown>;

function isRecord(value: unknown): value is MetadataRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeAdmins(source: unknown, target: unknown): MetadataRecord[] {
  const merged = new Map<string, MetadataRecord>();

  for (const value of [
    ...(Array.isArray(source) ? source : []),
    ...(Array.isArray(target) ? target : []),
  ]) {
    if (!isRecord(value)) continue;
    if (
      typeof value.userId !== "string" ||
      typeof value.email !== "string" ||
      typeof value.name !== "string"
    ) {
      continue;
    }

    const userId = value.userId.trim();
    const email = value.email.trim().toLowerCase();
    const name = value.name.trim();
    if (!userId || !email || !name || merged.has(userId)) continue;
    merged.set(userId, { userId, email, name });
  }

  return [...merged.values()];
}

export function migrateProjectAdminPrivateMetadata(
  sourceMetadata: MetadataRecord,
  targetMetadata: MetadataRecord,
  sourceRootUserId: string,
): { privateMetadata: MetadataRecord; changed: boolean } {
  const existingMigration = targetMetadata[PROJECT_ADMIN_ROOT_MIGRATION_METADATA_KEY];
  if (
    isRecord(existingMigration) &&
    existingMigration.sourceRootUserId === sourceRootUserId
  ) {
    return { privateMetadata: targetMetadata, changed: false };
  }

  const sourceConfig = isRecord(sourceMetadata[PROJECT_ADMIN_METADATA_KEY])
    ? sourceMetadata[PROJECT_ADMIN_METADATA_KEY]
    : undefined;
  const targetConfig = isRecord(targetMetadata[PROJECT_ADMIN_METADATA_KEY])
    ? targetMetadata[PROJECT_ADMIN_METADATA_KEY]
    : undefined;
  const privateMetadata = { ...targetMetadata };

  if (sourceConfig || targetConfig) {
    const sourceSettings = isRecord(sourceConfig?.settings)
      ? sourceConfig.settings
      : {};
    const targetSettings = isRecord(targetConfig?.settings)
      ? targetConfig.settings
      : {};
    privateMetadata[PROJECT_ADMIN_METADATA_KEY] = {
      ...(targetConfig ?? {}),
      ...(sourceConfig ?? {}),
      admins: mergeAdmins(sourceConfig?.admins, targetConfig?.admins),
      settings: { ...targetSettings, ...sourceSettings },
    };
  }

  privateMetadata[PROJECT_ADMIN_ROOT_MIGRATION_METADATA_KEY] = {
    sourceRootUserId,
  };

  return { privateMetadata, changed: true };
}
