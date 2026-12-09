import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  lt,
  notInArray,
} from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GetActivitiesQueryParams,
  GetActivitiesResponse,
  GetDashboardSummaryResponse,
} from "@workspace/api-zod";
import {
  activitiesTable,
  db,
  ordersTable,
  workOrdersTable,
} from "@workspace/db";
import { canEmployeeAccessMenu } from "../lib/employee-menu-access";
import {
  requireProductionMenuPermission,
  resolveProductionAccess,
} from "../lib/productionAccess";

const router: IRouter = Router();

router.get("/dashboard/summary", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionMenuPermission(access, "dashboard", "view", res)) return;
  const userId = access.ownerId;
  const productionScope = access.branchId
    ? [eq(workOrdersTable.branchId, access.branchId)]
    : [];
  const canSeeCommercial = access.isOwner ||
    canEmployeeAccessMenu(access.role, access.menuPermissions, "orders", "view");

  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  const monday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const weekDates = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setUTCDate(monday.getUTCDate() + index);
    return date.toISOString().slice(0, 10);
  });
  const nextMonday = new Date(monday);
  nextMonday.setUTCDate(monday.getUTCDate() + 7);
  const nextMondayDate = nextMonday.toISOString().slice(0, 10);

  const [
    activeOrders,
    overdueOrders,
    activeWorkOrders,
    completedThisMonth,
    weeklyRows,
  ] = await Promise.all([
    canSeeCommercial ? db
      .select({ value: count() })
      .from(ordersTable)
      .where(
        and(
          eq(ordersTable.ownerId, userId),
          notInArray(ordersTable.status, ["shipped", "cancelled"]),
        ),
      ) : Promise.resolve([{ value: 0 }]),
    canSeeCommercial ? db
      .select({ value: count() })
      .from(ordersTable)
      .where(
        and(
          eq(ordersTable.ownerId, userId),
          lt(ordersTable.dueDate, today),
          notInArray(ordersTable.status, ["shipped", "cancelled"]),
        ),
      ) : Promise.resolve([{ value: 0 }]),
    db
      .select({ value: count() })
      .from(workOrdersTable)
      .where(
        and(
          eq(workOrdersTable.ownerId, userId),
          inArray(workOrdersTable.status, [
            "planned",
            "in_progress",
            "paused",
          ]),
          ...productionScope,
        ),
      ),
    db
      .select({ value: count() })
      .from(workOrdersTable)
      .where(
        and(
          eq(workOrdersTable.ownerId, userId),
          eq(workOrdersTable.status, "completed"),
          gte(workOrdersTable.updatedAt, monthStart),
          ...productionScope,
        ),
      ),
    db
      .select({
        plannedStart: workOrdersTable.plannedStart,
        quantity: workOrdersTable.quantity,
        progress: workOrdersTable.progress,
      })
      .from(workOrdersTable)
      .where(
        and(
          eq(workOrdersTable.ownerId, userId),
          gte(workOrdersTable.plannedStart, weekDates[0]),
          lt(workOrdersTable.plannedStart, nextMondayDate),
          notInArray(workOrdersTable.status, ["cancelled"]),
          ...productionScope,
        ),
      ),
  ]);

  const labels = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
  const weeklyProduction = weekDates.map((day, index) => {
    const rows = weeklyRows.filter((row) => row.plannedStart === day);
    return {
      day: labels[index],
      planned: rows.reduce((total, row) => total + row.quantity, 0),
      produced: rows.reduce(
        (total, row) =>
          total +
          Math.round(
            (row.quantity * row.progress) / 100,
          ),
        0,
      ),
    };
  });

  res.json(
    GetDashboardSummaryResponse.parse({
      activeOrders: activeOrders[0]?.value ?? 0,
      overdueOrders: overdueOrders[0]?.value ?? 0,
      activeWorkOrders: activeWorkOrders[0]?.value ?? 0,
      completedThisMonth: completedThisMonth[0]?.value ?? 0,
      weeklyProduction,
    }),
  );
});

router.get("/activities", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionMenuPermission(access, "dashboard", "view", res)) return;
  const userId = access.ownerId;

  const query = GetActivitiesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  let activities: (typeof activitiesTable.$inferSelect)[];
  const canSeeCommercial = access.isOwner ||
    canEmployeeAccessMenu(access.role, access.menuPermissions, "orders", "view");
  if (!access.branchId && canSeeCommercial) {
    activities = await db
      .select()
      .from(activitiesTable)
      .where(eq(activitiesTable.ownerId, userId))
      .orderBy(desc(activitiesTable.occurredAt))
      .limit(query.data.limit);
  } else {
    const workOrders = await db
      .select({ id: workOrdersTable.id })
      .from(workOrdersTable)
      .where(and(
        eq(workOrdersTable.ownerId, userId),
        eq(workOrdersTable.branchId, access.branchId!),
      ));
    if (!workOrders.length) {
      activities = [];
    } else {
      activities = await db
        .select()
        .from(activitiesTable)
        .where(and(
          eq(activitiesTable.ownerId, userId),
          eq(activitiesTable.entityType, "work_order"),
          inArray(activitiesTable.entityId, workOrders.map((workOrder) => workOrder.id)),
        ))
        .orderBy(desc(activitiesTable.occurredAt))
        .limit(query.data.limit);
    }
  }

  res.json(
    GetActivitiesResponse.parse(
      activities.map((activity) => ({
        ...activity,
        occurredAt: activity.occurredAt.toISOString(),
      })),
    ),
  );
});

export default router;