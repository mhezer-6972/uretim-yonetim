import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express, { type Request } from "express";
import { eq } from "drizzle-orm";
import { clerkClient } from "@clerk/express";
import {
  companiesTable,
  db,
  employeeInvitationsTable,
  employeesTable,
  getDatabaseEnvironment,
} from "@workspace/db";
import organizationRouter from "../src/routes/organization.ts";

test("employee deletion requires a reason, retains the record, and revokes access and pending invitations", async (t) => {
  const ownerId = `employee-delete-test-${randomUUID()}`;
  const employeeUserId = `user_${randomUUID().replaceAll("-", "")}`;
  const clerkInvitationId = `inv_${randomUUID().replaceAll("-", "")}`;
  const [company] = await db.insert(companiesTable).values({
    ownerId,
    code: `EMPLOYEE-DELETE-${randomUUID()}`,
    name: "Employee deletion test company",
  }).returning();
  assert.ok(company);

  const [employee] = await db.insert(employeesTable).values({
    ownerId,
    companyId: company.id,
    employeeCode: `EMP-${randomUUID()}`,
    name: "Test",
    surname: "Employee",
    status: "active",
    role: "operator",
    loginEmail: `employee-${randomUUID()}@example.test`,
    clerkUserId: employeeUserId,
  }).returning();
  assert.ok(employee);

  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const acceptedAt = new Date();
  await db.insert(employeeInvitationsTable).values([
    {
      ownerId,
      employeeId: employee.id,
      tokenHash: randomUUID(),
      clerkInvitationId,
      expiresAt,
    },
    {
      ownerId,
      employeeId: employee.id,
      tokenHash: randomUUID(),
      expiresAt,
    },
    {
      ownerId,
      employeeId: employee.id,
      tokenHash: randomUUID(),
      clerkInvitationId: `inv_accepted_${randomUUID().replaceAll("-", "")}`,
      expiresAt,
      acceptedAt,
    },
  ]);

  const revokedInvitationIds: string[] = [];
  t.mock.method(clerkClient.invitations, "revokeInvitation", async (invitationId) => {
    revokedInvitationIds.push(invitationId);
    return {} as never;
  });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(
      () => ({
        userId: req.get("x-test-clerk-user-id") ?? ownerId,
        tokenType: "session_token",
      }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as Request & { auth: typeof auth }).auth = auth;
    next();
  });
  app.use(organizationRouter);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const missingReason = await fetch(`${baseUrl}/employees/${employee.id}`, {
      method: "DELETE",
    });
    assert.equal(missingReason.status, 400);

    const blankReason = await fetch(`${baseUrl}/employees/${employee.id}`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: "   " }),
    });
    assert.equal(blankReason.status, 400);

    const deletion = await fetch(`${baseUrl}/employees/${employee.id}`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: "  İşten ayrıldı  " }),
    });
    assert.equal(deletion.status, 204);

    const [retainedEmployee] = await db.select().from(employeesTable)
      .where(eq(employeesTable.id, employee.id))
      .limit(1);
    assert.ok(retainedEmployee);
    assert.equal(retainedEmployee.status, "inactive");
    assert.equal(retainedEmployee.lastDeletionReason, "İşten ayrıldı");
    assert.ok(retainedEmployee.lastDeletedAt instanceof Date);
    assert.equal(retainedEmployee.clerkUserId, employeeUserId);
    assert.equal(retainedEmployee.name, "Test");

    const invitationRows = await db.select().from(employeeInvitationsTable)
      .where(eq(employeeInvitationsTable.employeeId, employee.id));
    assert.equal(invitationRows.length, 3);
    assert.equal(invitationRows.filter((invitation) => invitation.revokedAt).length, 2);
    assert.equal(
      invitationRows.find((invitation) => invitation.acceptedAt)?.revokedAt,
      null,
    );
    assert.deepEqual(
      revokedInvitationIds,
      getDatabaseEnvironment() === "test" ? [] : [clerkInvitationId],
    );

    const employeeListResponse = await fetch(`${baseUrl}/employees`);
    assert.equal(employeeListResponse.status, 200);
    const employeeList = await employeeListResponse.json() as Array<{
      id: string;
      status: string;
      lastDeletionReason: string | null;
    }>;
    const listedEmployee = employeeList.find((item) => item.id === employee.id);
    assert.equal(listedEmployee?.status, "inactive");
    assert.equal(listedEmployee?.lastDeletionReason, "İşten ayrıldı");

    const formerUserResponse = await fetch(`${baseUrl}/employees`, {
      headers: { "x-test-clerk-user-id": employeeUserId },
    });
    assert.equal(formerUserResponse.status, 403);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await db.delete(employeeInvitationsTable)
      .where(eq(employeeInvitationsTable.employeeId, employee.id));
    await db.delete(employeesTable).where(eq(employeesTable.id, employee.id));
    await db.delete(companiesTable).where(eq(companiesTable.id, company.id));
  }
});
