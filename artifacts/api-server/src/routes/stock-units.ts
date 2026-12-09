import { and, asc, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateStockUnitBody,
  CreateStockUnitResponse,
  DeleteStockUnitParams,
  GetStockUnitsResponse,
  UpdateStockUnitBody,
  UpdateStockUnitParams,
  UpdateStockUnitResponse,
} from "@workspace/api-zod";
import { db, stockCardsTable, stockUnitsTable } from "@workspace/db";
import { DEFAULT_STOCK_UNITS, normalizeStockUnitCode } from "../lib/stock-units";
import { requireUser } from "../lib/requireUser";

const router: IRouter = Router();

function publicUnit(row: typeof stockUnitsTable.$inferSelect) {
  return { id: row.id, code: row.code, description: row.description, isDefault: false };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

router.get("/stock-units", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const custom = await db.select().from(stockUnitsTable)
    .where(eq(stockUnitsTable.ownerId, ownerId))
    .orderBy(asc(stockUnitsTable.code));
  const body = [
    ...DEFAULT_STOCK_UNITS.map((unit) => ({ ...unit, id: null, isDefault: true })),
    ...custom.map(publicUnit),
  ];
  res.json(GetStockUnitsResponse.parse(body));
});

router.post("/stock-units", async (req, res, next): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const parsed = CreateStockUnitBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const code = normalizeStockUnitCode(parsed.data.code);
  if (!code || code.length > 24) {
    res.status(400).json({ error: "Birim kodu 1-24 karakter olmalıdır." });
    return;
  }
  if (DEFAULT_STOCK_UNITS.some((unit) => unit.code === code)) {
    res.status(409).json({ error: "Bu birim zaten hazır listede bulunuyor." });
    return;
  }
  try {
    const [row] = await db.insert(stockUnitsTable).values({
      ownerId,
      code,
      description: parsed.data.description?.trim() || null,
    }).returning();
    res.status(201).json(CreateStockUnitResponse.parse(publicUnit(row!)));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Bu birim kodu zaten kayıtlı." });
      return;
    }
    next(error);
  }
});

router.patch("/stock-units/:id", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const params = UpdateStockUnitParams.safeParse(req.params);
  const parsed = UpdateStockUnitBody.safeParse(req.body);
  if (!params.success || !parsed.success || !Object.keys(parsed.data ?? {}).length) {
    res.status(400).json({ error: "Geçerli bir kimlik ve güncellenecek açıklama gönderin." });
    return;
  }
  const [row] = await db.update(stockUnitsTable)
    .set({ description: parsed.data.description?.trim() || null, updatedAt: new Date() })
    .where(and(eq(stockUnitsTable.id, params.data.id), eq(stockUnitsTable.ownerId, ownerId)))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Birim bulunamadı." });
    return;
  }
  res.json(UpdateStockUnitResponse.parse(publicUnit(row)));
});

router.delete("/stock-units/:id", async (req, res): Promise<void> => {
  const ownerId = requireUser(req, res);
  if (!ownerId) return;
  const params = DeleteStockUnitParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [unit] = await db.select().from(stockUnitsTable)
    .where(and(eq(stockUnitsTable.id, params.data.id), eq(stockUnitsTable.ownerId, ownerId)))
    .limit(1);
  if (!unit) {
    res.status(404).json({ error: "Birim bulunamadı." });
    return;
  }
  const [used] = await db.select({ id: stockCardsTable.id }).from(stockCardsTable)
    .where(and(eq(stockCardsTable.ownerId, ownerId), eq(stockCardsTable.mainUnit, unit.code)))
    .limit(1);
  if (used) {
    res.status(409).json({ error: "Bu birim stok kartlarında kullanılıyor; önce kartların birimini değiştirin." });
    return;
  }
  await db.delete(stockUnitsTable)
    .where(and(eq(stockUnitsTable.id, unit.id), eq(stockUnitsTable.ownerId, ownerId)));
  res.status(204).end();
});

export default router;