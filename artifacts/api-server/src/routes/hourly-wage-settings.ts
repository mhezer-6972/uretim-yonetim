import { and, eq, inArray } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GetHourlyWageSettingsResponse,
  GetProductionLaborCostSettingsResponse,
  GetProductionCostAccountMappingsResponse,
  GetProductionWorkCenterMappingsResponse,
  UpdateProductionCostAccountMappingsBody,
  UpdateProductionCostAccountMappingsResponse,
  UpdateProductionWorkCenterMappingsBody,
  UpdateProductionWorkCenterMappingsResponse,
  UpdateProductionLaborCostSettingsBody,
  UpdateProductionLaborCostSettingsResponse,
  UpdateHourlyWageSettingsBody,
  UpdateHourlyWageSettingsResponse,
} from "@workspace/api-zod";
import {
  db,
  accountingChartAccountsTable,
  accountingResponsibilityCentersTable,
  hourlyWageSettingsTable,
  productionCostAccountMappingsTable,
  productionLaborCostSettingsTable,
  productionWorkCenterCostCentersTable,
  workCentersTable,
} from "@workspace/db";
import {
  DEFAULT_MONTHLY_GROSS_WAGE,
  hourlyWageRates,
} from "../lib/hourly-wage";
import {
  requireProductionMenuPermission,
  resolveProductionAccess,
} from "../lib/productionAccess";

const router: IRouter = Router();

function serializeSettings(monthlyGrossWage: number) {
  return {
    monthlyGrossWage,
    ...hourlyWageRates(monthlyGrossWage),
  };
}

router.get("/settings/hourly-wages", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionMenuPermission(access, "settings", "view", res)
  ) {
    return;
  }

  const [settings] = await db
    .select({ monthlyGrossWage: hourlyWageSettingsTable.monthlyGrossWage })
    .from(hourlyWageSettingsTable)
    .where(eq(hourlyWageSettingsTable.ownerId, access.ownerId))
    .limit(1);
  res.json(
    GetHourlyWageSettingsResponse.parse(
      serializeSettings(settings?.monthlyGrossWage ?? DEFAULT_MONTHLY_GROSS_WAGE),
    ),
  );
});

router.put("/settings/hourly-wages", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionMenuPermission(access, "settings", "edit", res)
  ) {
    return;
  }

  const input = UpdateHourlyWageSettingsBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }

  const [settings] = await db
    .insert(hourlyWageSettingsTable)
    .values({
      ownerId: access.ownerId,
      monthlyGrossWage: input.data.monthlyGrossWage,
    })
    .onConflictDoUpdate({
      target: hourlyWageSettingsTable.ownerId,
      set: {
        monthlyGrossWage: input.data.monthlyGrossWage,
        updatedAt: new Date(),
      },
    })
    .returning({ monthlyGrossWage: hourlyWageSettingsTable.monthlyGrossWage });

  res.json(
    UpdateHourlyWageSettingsResponse.parse(
      serializeSettings(settings!.monthlyGrossWage),
    ),
  );
});

router.get("/production-cost/labor-settings", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionMenuPermission(access, "settings", "view", res)
  ) {
    return;
  }

  const [settings] = await db
    .select({
      employerSgkRate: productionLaborCostSettingsTable.employerSgkRate,
      unemploymentRate: productionLaborCostSettingsTable.unemploymentRate,
      benefitsRate: productionLaborCostSettingsTable.benefitsRate,
      overtimeMultiplier: productionLaborCostSettingsTable.overtimeMultiplier,
    })
    .from(productionLaborCostSettingsTable)
    .where(eq(productionLaborCostSettingsTable.ownerId, access.ownerId))
    .limit(1);

  res.json(GetProductionLaborCostSettingsResponse.parse({
    configured: Boolean(settings),
    settings: settings ? { ...settings, configured: true } : null,
  }));
});

router.put("/production-cost/labor-settings", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionMenuPermission(access, "settings", "edit", res)
  ) {
    return;
  }
  if (!access.isOwner) {
    res.status(403).json({ error: "İşveren maliyet oranlarını yalnızca firma sahibi değiştirebilir." });
    return;
  }

  const input = UpdateProductionLaborCostSettingsBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }

  const values = {
    ...input.data,
    overtimeMultiplier: input.data.overtimeMultiplier ?? 1.5,
  };
  const [settings] = await db
    .insert(productionLaborCostSettingsTable)
    .values({ ownerId: access.ownerId, ...values })
    .onConflictDoUpdate({
      target: productionLaborCostSettingsTable.ownerId,
      set: { ...values, updatedAt: new Date() },
    })
    .returning({
      employerSgkRate: productionLaborCostSettingsTable.employerSgkRate,
      unemploymentRate: productionLaborCostSettingsTable.unemploymentRate,
      benefitsRate: productionLaborCostSettingsTable.benefitsRate,
      overtimeMultiplier: productionLaborCostSettingsTable.overtimeMultiplier,
    });

  res.json(UpdateProductionLaborCostSettingsResponse.parse({
    ...settings,
    configured: true,
  }));
});

async function loadAccountMappings(ownerId: string) {
  const items = await db.select({
    chartAccountId: productionCostAccountMappingsTable.chartAccountId,
    subcategory: productionCostAccountMappingsTable.subcategory,
    active: productionCostAccountMappingsTable.active,
    accountCode: accountingChartAccountsTable.code,
    accountName: accountingChartAccountsTable.name,
  }).from(productionCostAccountMappingsTable)
    .innerJoin(
      accountingChartAccountsTable,
      eq(productionCostAccountMappingsTable.chartAccountId, accountingChartAccountsTable.id),
    )
    .where(eq(productionCostAccountMappingsTable.ownerId, ownerId))
    .orderBy(accountingChartAccountsTable.code);
  return { items };
}

router.get("/production-cost/account-mappings", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionMenuPermission(access, "settings", "view", res)) return;
  res.json(GetProductionCostAccountMappingsResponse.parse(await loadAccountMappings(access.ownerId)));
});

router.put("/production-cost/account-mappings", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionMenuPermission(access, "settings", "edit", res)) return;
  if (!access.isOwner) {
    res.status(403).json({ error: "Üretim gider hesap eşleştirmelerini yalnızca firma sahibi değiştirebilir." });
    return;
  }
  const input = UpdateProductionCostAccountMappingsBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  const ids = input.data.items.map((item) => item.chartAccountId);
  if (new Set(ids).size !== ids.length) {
    res.status(400).json({ error: "Aynı hesap birden fazla maliyet kategorisine atanamaz." });
    return;
  }
  const accounts = ids.length
    ? await db.select({ id: accountingChartAccountsTable.id }).from(accountingChartAccountsTable)
      .where(and(
        eq(accountingChartAccountsTable.ownerId, access.ownerId),
        inArray(accountingChartAccountsTable.id, ids),
      ))
    : [];
  if (accounts.length !== ids.length) {
    res.status(409).json({ error: "Seçilen muhasebe hesaplarından biri bu firmaya ait değil." });
    return;
  }
  await db.transaction(async (tx) => {
    await tx.delete(productionCostAccountMappingsTable)
      .where(eq(productionCostAccountMappingsTable.ownerId, access.ownerId));
    if (input.data.items.length) {
      await tx.insert(productionCostAccountMappingsTable).values(input.data.items.map((item) => ({
        ownerId: access.ownerId,
        chartAccountId: item.chartAccountId,
        subcategory: item.subcategory,
        active: item.active ?? true,
      })));
    }
  });
  res.json(UpdateProductionCostAccountMappingsResponse.parse(await loadAccountMappings(access.ownerId)));
});

async function loadWorkCenterMappings(ownerId: string) {
  const items = await db.select({
    workCenterId: productionWorkCenterCostCentersTable.workCenterId,
    responsibilityCenterId: productionWorkCenterCostCentersTable.responsibilityCenterId,
    workCenterCode: workCentersTable.code,
    workCenterName: workCentersTable.name,
    responsibilityCenterCode: accountingResponsibilityCentersTable.code,
    responsibilityCenterName: accountingResponsibilityCentersTable.name,
  }).from(productionWorkCenterCostCentersTable)
    .innerJoin(workCentersTable, eq(productionWorkCenterCostCentersTable.workCenterId, workCentersTable.id))
    .innerJoin(
      accountingResponsibilityCentersTable,
      eq(productionWorkCenterCostCentersTable.responsibilityCenterId, accountingResponsibilityCentersTable.id),
    )
    .where(and(
      eq(productionWorkCenterCostCentersTable.ownerId, ownerId),
      eq(productionWorkCenterCostCentersTable.active, true),
    ))
    .orderBy(workCentersTable.code);
  return { items };
}

router.get("/production-cost/work-center-mappings", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionMenuPermission(access, "settings", "view", res)) return;
  res.json(GetProductionWorkCenterMappingsResponse.parse(await loadWorkCenterMappings(access.ownerId)));
});

router.put("/production-cost/work-center-mappings", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionMenuPermission(access, "settings", "edit", res)) return;
  if (!access.isOwner) {
    res.status(403).json({ error: "İş merkezi sorumluluk merkezi eşleştirmelerini yalnızca firma sahibi değiştirebilir." });
    return;
  }
  const input = UpdateProductionWorkCenterMappingsBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  const workCenterIds = input.data.items.map((item) => item.workCenterId);
  if (new Set(workCenterIds).size !== workCenterIds.length) {
    res.status(400).json({ error: "Her iş merkezi yalnız bir sorumluluk merkezine bağlanabilir." });
    return;
  }
  const centerIds = [...new Set(input.data.items.map((item) => item.responsibilityCenterId))];
  const [ownedWorkCenters, ownedResponsibilityCenters] = await Promise.all([
    workCenterIds.length
      ? db.select({ id: workCentersTable.id }).from(workCentersTable).where(and(
        eq(workCentersTable.ownerId, access.ownerId),
        inArray(workCentersTable.id, workCenterIds),
      ))
      : Promise.resolve([]),
    centerIds.length
      ? db.select({ id: accountingResponsibilityCentersTable.id }).from(accountingResponsibilityCentersTable).where(and(
        eq(accountingResponsibilityCentersTable.ownerId, access.ownerId),
        inArray(accountingResponsibilityCentersTable.id, centerIds),
      ))
      : Promise.resolve([]),
  ]);
  if (ownedWorkCenters.length !== workCenterIds.length || ownedResponsibilityCenters.length !== centerIds.length) {
    res.status(409).json({ error: "Seçilen iş merkezlerinden veya sorumluluk merkezlerinden biri bu firmaya ait değil." });
    return;
  }
  await db.transaction(async (tx) => {
    await tx.delete(productionWorkCenterCostCentersTable)
      .where(eq(productionWorkCenterCostCentersTable.ownerId, access.ownerId));
    if (input.data.items.length) {
      await tx.insert(productionWorkCenterCostCentersTable).values(input.data.items.map((item) => ({
        ownerId: access.ownerId,
        workCenterId: item.workCenterId,
        responsibilityCenterId: item.responsibilityCenterId,
        active: true,
      })));
    }
  });
  res.json(UpdateProductionWorkCenterMappingsResponse.parse(await loadWorkCenterMappings(access.ownerId)));
});

export default router;
