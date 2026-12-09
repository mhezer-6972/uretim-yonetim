import { and, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GetDocumentNumberSettingsResponse,
  UpdateDocumentNumberSettingsBody,
  UpdateDocumentNumberSettingsResponse,
} from "@workspace/api-zod";
import { db, documentNumberSettingsTable } from "@workspace/db";
import { requireUser } from "../lib/requireUser";
import { lockDocumentNumberSettings } from "../lib/documentNumbers";

const router: IRouter = Router();

function serializeSettings(settings: typeof documentNumberSettingsTable.$inferSelect) {
  const parsed = GetDocumentNumberSettingsResponse.parse(settings);
  return {
    ...parsed,
    orderPeriodStart: parsed.orderPeriodStart.toISOString().slice(0, 10),
    lotPeriodStart: parsed.lotPeriodStart.toISOString().slice(0, 10),
  };
}

router.get("/settings/document-numbers", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;

  const settings = await db.transaction((tx) =>
    lockDocumentNumberSettings(tx, ownerId),
  );
  res.json(serializeSettings(settings));
});

router.put("/settings/document-numbers", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;

  const input = UpdateDocumentNumberSettingsBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }

  const updated = await db.transaction(async (tx) => {
    await lockDocumentNumberSettings(tx, ownerId);
    const [settings] = await tx
      .update(documentNumberSettingsTable)
      .set({
        orderPeriodStart: input.data.orderPeriodStart.toISOString().slice(0, 10),
        orderStartingSequence: input.data.orderStartingSequence,
        lotPeriodStart: input.data.lotPeriodStart.toISOString().slice(0, 10),
        lotStartingSequence: input.data.lotStartingSequence,
        updatedAt: new Date(),
      })
      .where(eq(documentNumberSettingsTable.ownerId, ownerId))
      .returning();
    return settings;
  });

  const parsed = UpdateDocumentNumberSettingsResponse.parse(updated);
  res.json({
    ...parsed,
    orderPeriodStart: parsed.orderPeriodStart.toISOString().slice(0, 10),
    lotPeriodStart: parsed.lotPeriodStart.toISOString().slice(0, 10),
  });
});

export default router;