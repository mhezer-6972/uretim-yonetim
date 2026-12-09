import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express, { type Request } from "express";
import { eq } from "drizzle-orm";
import { clerkClient } from "@clerk/express";
import {
  branchesTable,
  companiesTable,
  db,
  employeeInvitationsTable,
  employeesTable,
} from "@workspace/db";
import { employeeApiAccessMiddleware } from "../src/lib/employee-api-access.ts";
import organizationRouter from "../src/routes/organization.ts";

test("unlinked employees can accept a live invitation, then resolve saved permissions; expired keys are rejected", async (t) => {
  const ownerId = `membership-invite-test-${randomUUID()}`;
  const userId = `user_${randomUUID().replaceAll("-", "")}`;
  const emailAddress = `employee-${randomUUID()}@example.test`;
  const [company] = await db
    .insert(companiesTable)
    .values({
      ownerId,
      code: `MEMBERSHIP-INVITE-${randomUUID()}`,
      name: "Membership invitation test company",
    })
    .returning();
  assert.ok(company);

  const [branch] = await db
    .insert(branchesTable)
    .values({
      ownerId,
      companyId: company.id,
      code: `BRANCH-${randomUUID()}`,
      name: "Invitation test branch",
      status: "active",
    })
    .returning();
  assert.ok(branch);

  const permissions = { orders: { view: true, edit: false } };
  const [employee] = await db
    .insert(employeesTable)
    .values({
      ownerId,
      companyId: company.id,
      branchId: branch.id,
      employeeCode: `EMP-${randomUUID()}`,
      name: "Test",
      surname: "Employee",
      status: "active",
      role: "viewer",
      loginEmail: emailAddress,
      menuPermissions: permissions,
    })
    .returning();
  assert.ok(employee);

  const validToken = randomBytes(32).toString("hex");
  const expiredToken = randomBytes(32).toString("hex");
  await db.insert(employeeInvitationsTable).values([
    {
      ownerId,
      employeeId: employee.id,
      tokenHash: createHash("sha256").update(validToken).digest("hex"),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
    {
      ownerId,
      employeeId: employee.id,
      tokenHash: createHash("sha256").update(expiredToken).digest("hex"),
      expiresAt: new Date(Date.now() - 60 * 1000),
    },
  ]);

  t.mock.method(clerkClient.users, "getUser", async () => ({
    emailAddresses: [
      { emailAddress, verification: { status: "verified" } },
    ],
  }) as never);

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(
      () => ({
        userId: req.get("x-test-clerk-user-id") ?? userId,
        tokenType: "session_token",
      }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as Request & { auth: typeof auth }).auth = auth;
    next();
  });
  app.use(employeeApiAccessMiddleware);
  app.use(organizationRouter);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const unlinkedContext = await fetch(`${baseUrl}/organization/context`);
    assert.equal(unlinkedContext.status, 403);
    assert.equal(
      (await unlinkedContext.json() as { code?: string }).code,
      "MEMBERSHIP_INVITATION_REQUIRED",
    );

    const missingEmailInvitation = await fetch(`${baseUrl}/membership-email-invitations/accept`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invitationId: randomUUID() }),
    });
    assert.equal(missingEmailInvitation.status, 400);
    assert.match(
      (await missingEmailInvitation.json() as { error: string }).error,
      /E-posta daveti bulunamadı/,
    );

    const expiredAcceptance = await fetch(`${baseUrl}/membership-invitations/accept`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invitationToken: expiredToken }),
    });
    assert.equal(expiredAcceptance.status, 400);
    assert.match(
      (await expiredAcceptance.json() as { error: string }).error,
      /süresi dolmuş/,
    );

    const acceptance = await fetch(`${baseUrl}/membership-invitations/accept`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invitationToken: validToken }),
    });
    assert.equal(acceptance.status, 200);
    const acceptedContext = await acceptance.json() as {
      employee: { menuPermissions: typeof permissions; role: string };
    };
    assert.equal(acceptedContext.employee.role, "viewer");
    assert.deepEqual(acceptedContext.employee.menuPermissions, permissions);

    const resolvedContext = await fetch(`${baseUrl}/organization/context`);
    assert.equal(resolvedContext.status, 200);
    const context = await resolvedContext.json() as {
      employee: { menuPermissions: typeof permissions; role: string };
    };
    assert.equal(context.employee.role, "viewer");
    assert.deepEqual(context.employee.menuPermissions, permissions);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await db.delete(employeeInvitationsTable)
      .where(eq(employeeInvitationsTable.employeeId, employee.id));
    await db.delete(employeesTable).where(eq(employeesTable.id, employee.id));
    await db.delete(branchesTable).where(eq(branchesTable.id, branch.id));
    await db.delete(companiesTable).where(eq(companiesTable.id, company.id));
  }
});
