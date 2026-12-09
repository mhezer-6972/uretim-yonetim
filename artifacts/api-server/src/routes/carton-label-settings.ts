import { eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GetCartonLabelSettingsResponse,
  UpdateCartonLabelSettingsBody,
  UpdateCartonLabelSettingsResponse,
} from "@workspace/api-zod";
import { cartonLabelSettingsTable, db } from "@workspace/db";
import { requireUser } from "../lib/requireUser";
import {
  DEFAULT_CARTON_LABEL_SETTINGS,
  lockCartonLabelSettings,
} from "../lib/carton-label-settings";

const router: IRouter = Router();

function publicSettings(settings: {
  template: string;
  ean13StartingNumber: string;
  customerSetting: boolean;
}) {
  return {
    template: settings.template,
    ean13StartingNumber: settings.ean13StartingNumber,
    customerSetting: settings.customerSetting,
  };
}

router.get("/settings/carton-label-settings", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;

  const [settings] = await db
    .select({
      template: cartonLabelSettingsTable.template,
      ean13StartingNumber: cartonLabelSettingsTable.ean13StartingNumber,
      customerSetting: cartonLabelSettingsTable.customerSetting,
    })
    .from(cartonLabelSettingsTable)
    .where(eq(cartonLabelSettingsTable.ownerId, ownerId))
    .limit(1);

  res.json(GetCartonLabelSettingsResponse.parse(
    settings ?? DEFAULT_CARTON_LABEL_SETTINGS,
  ));
});

router.put("/settings/carton-label-settings", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;

  const input = UpdateCartonLabelSettingsBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }

  const settings = await db.transaction(async (tx) => {
    const current = await lockCartonLabelSettings(tx, ownerId);
    const nextNumber = current.ean13StartingNumber === input.data.ean13StartingNumber
      ? current.ean13NextNumber
      : input.data.ean13StartingNumber;
    const [updated] = await tx
      .update(cartonLabelSettingsTable)
      .set({
        template: input.data.template,
        ean13StartingNumber: input.data.ean13StartingNumber,
        ean13NextNumber: nextNumber,
        customerSetting: input.data.customerSetting,
        updatedAt: new Date(),
      })
      .where(eq(cartonLabelSettingsTable.ownerId, ownerId))
      .returning({
        template: cartonLabelSettingsTable.template,
        ean13StartingNumber: cartonLabelSettingsTable.ean13StartingNumber,
        customerSetting: cartonLabelSettingsTable.customerSetting,
      });
    return updated;
  });

  res.json(UpdateCartonLabelSettingsResponse.parse(publicSettings(settings!)));
});

export default router;
