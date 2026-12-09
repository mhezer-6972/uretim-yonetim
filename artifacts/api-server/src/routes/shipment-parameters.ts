import { and, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GetShipmentParametersResponse,
  UpdateShipmentParametersBody,
  UpdateShipmentParametersResponse,
} from "@workspace/api-zod";
import {
  businessPartnersTable,
  db,
  shipmentParametersTable,
} from "@workspace/db";
import { requireUser } from "../lib/requireUser";

const router: IRouter = Router();

router.get("/settings/shipment-parameters", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;

  const [settings] = await db
    .select({
      defaultCustomerAccountId: shipmentParametersTable.defaultCustomerAccountId,
    })
    .from(shipmentParametersTable)
    .where(eq(shipmentParametersTable.ownerId, ownerId))
    .limit(1);

  res.json(GetShipmentParametersResponse.parse({
    defaultCustomerAccountId: settings?.defaultCustomerAccountId ?? null,
  }));
});

router.put("/settings/shipment-parameters", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;

  const input = UpdateShipmentParametersBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }

  const accountId = input.data.defaultCustomerAccountId;
  if (accountId) {
    const [account] = await db
      .select({ id: businessPartnersTable.id })
      .from(businessPartnersTable)
      .where(and(
        eq(businessPartnersTable.id, accountId),
        eq(businessPartnersTable.ownerId, ownerId),
        eq(businessPartnersTable.type, "customer"),
        eq(businessPartnersTable.active, true),
      ))
      .limit(1);
    if (!account) {
      res.status(400).json({ error: "Varsayılan cari aktif bir müşteri hesabı olmalıdır." });
      return;
    }
  }

  const [settings] = await db
    .insert(shipmentParametersTable)
    .values({
      ownerId,
      defaultCustomerAccountId: accountId,
    })
    .onConflictDoUpdate({
      target: shipmentParametersTable.ownerId,
      set: {
        defaultCustomerAccountId: accountId,
        updatedAt: new Date(),
      },
    })
    .returning({
      defaultCustomerAccountId: shipmentParametersTable.defaultCustomerAccountId,
    });

  res.json(UpdateShipmentParametersResponse.parse({
    defaultCustomerAccountId: settings?.defaultCustomerAccountId ?? null,
  }));
});

export default router;
