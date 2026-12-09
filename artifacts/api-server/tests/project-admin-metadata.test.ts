import assert from "node:assert/strict";
import test from "node:test";
import {
  migrateProjectAdminPrivateMetadata,
  PROJECT_ADMIN_METADATA_KEY,
  PROJECT_ADMIN_ROOT_MIGRATION_METADATA_KEY,
} from "../src/lib/project-admin-metadata";

test("moves root settings and retains delegated admins from both accounts", () => {
  const sourceMetadata = {
    unrelatedSourceMetadata: "not copied",
    [PROJECT_ADMIN_METADATA_KEY]: {
      admins: [
        { userId: "legacy-admin", email: "LEGACY@example.com", name: "Legacy admin" },
        { userId: "shared-admin", email: "source@example.com", name: "Source version" },
      ],
      settings: {
        density: "compact",
        contentWidth: "wide",
        hiddenMenus: ["reports"],
      },
      sourceOnlyValue: true,
    },
  };
  const targetMetadata = {
    unrelatedTargetMetadata: "preserved",
    [PROJECT_ADMIN_METADATA_KEY]: {
      admins: [
        { userId: "new-admin", email: "new@example.com", name: "New admin" },
        { userId: "shared-admin", email: "target@example.com", name: "Target version" },
      ],
      settings: {
        density: "comfortable",
        contentWidth: "standard",
        navigationOrder: ["dashboard"],
      },
      targetOnlyValue: true,
    },
  };

  const result = migrateProjectAdminPrivateMetadata(
    sourceMetadata,
    targetMetadata,
    "legacy-root-user-id",
  );
  const config = result.privateMetadata[PROJECT_ADMIN_METADATA_KEY] as {
    admins: Array<{ userId: string; email: string; name: string }>;
    settings: Record<string, unknown>;
    sourceOnlyValue?: boolean;
    targetOnlyValue?: boolean;
  };

  assert.equal(result.changed, true);
  assert.equal(result.privateMetadata.unrelatedTargetMetadata, "preserved");
  assert.equal(result.privateMetadata.unrelatedSourceMetadata, undefined);
  assert.deepEqual(config.admins.map((admin) => admin.userId), [
    "legacy-admin",
    "shared-admin",
    "new-admin",
  ]);
  assert.equal(config.admins[1]?.name, "Source version");
  assert.equal(config.settings.density, "compact");
  assert.equal(config.settings.contentWidth, "wide");
  assert.deepEqual(config.settings.hiddenMenus, ["reports"]);
  assert.deepEqual(config.settings.navigationOrder, ["dashboard"]);
  assert.equal(config.sourceOnlyValue, true);
  assert.equal(config.targetOnlyValue, true);
  assert.deepEqual(
    result.privateMetadata[PROJECT_ADMIN_ROOT_MIGRATION_METADATA_KEY],
    { sourceRootUserId: "legacy-root-user-id" },
  );
});

test("does not overwrite root state when the same source has already migrated", () => {
  const targetMetadata = {
    [PROJECT_ADMIN_ROOT_MIGRATION_METADATA_KEY]: {
      sourceRootUserId: "legacy-root-user-id",
    },
    [PROJECT_ADMIN_METADATA_KEY]: {
      settings: { density: "compact" },
      admins: [],
    },
  };

  const result = migrateProjectAdminPrivateMetadata(
    { [PROJECT_ADMIN_METADATA_KEY]: { settings: { density: "comfortable" }, admins: [] } },
    targetMetadata,
    "legacy-root-user-id",
  );

  assert.equal(result.changed, false);
  assert.equal(result.privateMetadata, targetMetadata);
  assert.deepEqual(
    (result.privateMetadata[PROJECT_ADMIN_METADATA_KEY] as { settings: unknown }).settings,
    { density: "compact" },
  );
});
