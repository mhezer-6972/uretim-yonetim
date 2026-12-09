import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express, { type Request } from "express";
import { clerkClient } from "@clerk/express";
import { PROJECT_ADMIN_METADATA_KEY } from "../src/lib/project-admin-metadata.ts";
import projectAdminRouter from "../src/routes/project-admin.ts";

test("a delegated project administrator cannot revoke FVYS employee access", async (t) => {
  const rootEmail = "root-admin@example.test";
  const rootUserId = "user_root_admin";
  const delegatedUserId = "user_delegated_admin";
  const originalRootEmail = process.env.PROJECT_ADMIN_ROOT_EMAIL;
  const originalPreviousRootEmail = process.env.PROJECT_ADMIN_PREVIOUS_ROOT_EMAIL;
  process.env.PROJECT_ADMIN_ROOT_EMAIL = rootEmail;
  delete process.env.PROJECT_ADMIN_PREVIOUS_ROOT_EMAIL;

  const rootUser = {
    id: rootUserId,
    emailAddresses: [{
      id: "email-root",
      emailAddress: rootEmail,
      verification: { status: "verified" },
    }],
    privateMetadata: {
      [PROJECT_ADMIN_METADATA_KEY]: {
        admins: [{
          userId: delegatedUserId,
          email: "delegate@example.test",
          name: "Delegated admin",
        }],
        settings: {},
      },
    },
  } as never;
  const delegatedUser = {
    id: delegatedUserId,
    emailAddresses: [{
      id: "email-delegate",
      emailAddress: "delegate@example.test",
      verification: { status: "verified" },
    }],
    privateMetadata: {},
  } as never;

  let metadataWriteCount = 0;
  t.mock.method(clerkClient.users, "getUserList", async () => ({
    data: [rootUser],
  }) as never);
  t.mock.method(clerkClient.users, "getUser", async (userId) =>
    userId === rootUserId ? rootUser : delegatedUser);
  t.mock.method(clerkClient.users, "updateUserMetadata", async () => {
    metadataWriteCount += 1;
    return rootUser;
  });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(
      () => ({ userId: delegatedUserId, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as Request & { auth: typeof auth }).auth = auth;
    next();
  });
  app.use(projectAdminRouter);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/users/revoke`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        environment: "test",
        employeeId: randomUUID(),
      }),
    });

    assert.equal(response.status, 403);
    assert.equal(metadataWriteCount, 0);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    if (originalRootEmail === undefined) delete process.env.PROJECT_ADMIN_ROOT_EMAIL;
    else process.env.PROJECT_ADMIN_ROOT_EMAIL = originalRootEmail;
    if (originalPreviousRootEmail === undefined) delete process.env.PROJECT_ADMIN_PREVIOUS_ROOT_EMAIL;
    else process.env.PROJECT_ADMIN_PREVIOUS_ROOT_EMAIL = originalPreviousRootEmail;
  }
});
