import { and, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  DiscardCompanyLogoUploadBody,
  GetCompanyBrandingResponse,
  RequestCompanyLogoUploadUrlBody,
  RequestCompanyLogoUploadUrlResponse,
  UpdateCompanyBrandingBody,
  UpdateCompanyBrandingResponse,
} from "@workspace/api-zod";
import {
  companiesTable,
  companyBrandingSettingsTable,
  db,
} from "@workspace/db";
import {
  createCompanyLogoUpload,
  deleteCompanyLogoObject,
  getVerifiedCompanyLogo,
  isCompanyLogoContentType,
  isCompanyLogoObjectPathForOwner,
  MAX_COMPANY_LOGO_SIZE,
} from "../lib/companyBrandingStorage";
import {
  requireProductionPermission,
  resolveProductionAccess,
} from "../lib/productionAccess";

const router: IRouter = Router();

async function getCompanyAccess(
  req: Parameters<typeof resolveProductionAccess>[0],
  res: Parameters<typeof resolveProductionAccess>[1],
  ownerOnly = false,
) {
  const access = await resolveProductionAccess(req, res);
  if (!access || !requireProductionPermission(access, "read", res)) return null;
  if (ownerOnly && !access.isOwner) {
    res.status(403).json({ error: "Firma markasını yalnızca firma sahibi değiştirebilir." });
    return null;
  }
  return access;
}

async function getBrandingRow(ownerId: string) {
  const [branding] = await db
    .select()
    .from(companyBrandingSettingsTable)
    .where(eq(companyBrandingSettingsTable.ownerId, ownerId))
    .limit(1);
  return branding;
}

async function getDefaultCompanyName(
  ownerId: string,
  companyId: string | null,
): Promise<string | null> {
  if (!companyId) return null;
  const [company] = await db
    .select({ name: companiesTable.name })
    .from(companiesTable)
    .where(and(
      eq(companiesTable.id, companyId),
      eq(companiesTable.ownerId, ownerId),
    ))
    .limit(1);
  return company?.name ?? null;
}

function serializeBranding(
  branding: Awaited<ReturnType<typeof getBrandingRow>>,
  defaultName: string | null,
) {
  const displayName = branding?.displayName.trim() || defaultName?.trim() || "Üretim Yönetimi";
  const logoObjectPath = branding?.logoObjectPath ?? null;
  const updatedAt = branding?.updatedAt.toISOString() ?? null;
  const logoUrl = logoObjectPath && updatedAt
    ? `/api/settings/branding/logo?v=${encodeURIComponent(updatedAt)}`
    : null;
  return {
    displayName,
    logoObjectPath,
    logoUrl,
    updatedAt,
  };
}

router.get("/settings/branding", async (req, res): Promise<void> => {
  const access = await getCompanyAccess(req, res);
  if (!access) return;
  const [branding, defaultName] = await Promise.all([
    getBrandingRow(access.ownerId),
    getDefaultCompanyName(access.ownerId, access.companyId),
  ]);
  res.setHeader("Cache-Control", "no-store");
  res.json(GetCompanyBrandingResponse.parse(serializeBranding(branding, defaultName)));
});

router.put("/settings/branding", async (req, res): Promise<void> => {
  const access = await getCompanyAccess(req, res, true);
  if (!access) return;

  const input = UpdateCompanyBrandingBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  const displayName = input.data.displayName.trim();
  if (!displayName) {
    res.status(400).json({ error: "Görünen firma adı boş olamaz." });
    return;
  }

  const existing = await getBrandingRow(access.ownerId);
  const logoObjectPath = input.data.logoObjectPath;
  if (logoObjectPath && !isCompanyLogoObjectPathForOwner(access.ownerId, logoObjectPath)) {
    res.status(400).json({ error: "Logo dosyası bu firmaya ait değil." });
    return;
  }

  try {
    if (logoObjectPath && logoObjectPath !== existing?.logoObjectPath) {
      const uploadedLogo = await getVerifiedCompanyLogo(access.ownerId, logoObjectPath);
      if (!uploadedLogo) {
        res.status(400).json({ error: "Logo dosyası bulunamadı veya geçerli bir görsel değil." });
        return;
      }
    }

    const updatedAt = new Date();
    const [saved] = await db
      .insert(companyBrandingSettingsTable)
      .values({
        ownerId: access.ownerId,
        displayName,
        logoObjectPath,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: companyBrandingSettingsTable.ownerId,
        set: { displayName, logoObjectPath, updatedAt },
      })
      .returning();

    if (existing?.logoObjectPath && existing.logoObjectPath !== logoObjectPath) {
      try {
        await deleteCompanyLogoObject(access.ownerId, existing.logoObjectPath);
      } catch (error) {
        req.log.warn({ err: error }, "Could not remove the replaced company logo");
      }
    }

    const response = UpdateCompanyBrandingResponse.parse(
      serializeBranding(saved, null),
    );
    res.setHeader("Cache-Control", "no-store");
    res.json(response);
  } catch (error) {
    req.log.error({ err: error }, "Could not update company branding");
    res.status(500).json({ error: "Firma markası kaydedilemedi." });
  }
});

router.post("/settings/branding/logo/upload-url", async (req, res): Promise<void> => {
  const access = await getCompanyAccess(req, res, true);
  if (!access) return;

  const input = RequestCompanyLogoUploadUrlBody.safeParse(req.body);
  if (
    !input.success
    || !isCompanyLogoContentType(input.data?.contentType)
    || input.data.size > MAX_COMPANY_LOGO_SIZE
  ) {
    res.status(400).json({ error: "Logo PNG, JPG veya WebP biçiminde ve en fazla 3 MB olmalıdır." });
    return;
  }

  try {
    const upload = await createCompanyLogoUpload(access.ownerId);
    res.json(RequestCompanyLogoUploadUrlResponse.parse(upload));
  } catch (error) {
    req.log.error({ err: error }, "Could not create a company logo upload URL");
    res.status(500).json({ error: "Logo yükleme bağlantısı oluşturulamadı." });
  }
});

router.post("/settings/branding/logo/discard", async (req, res): Promise<void> => {
  const access = await getCompanyAccess(req, res, true);
  if (!access) return;

  const input = DiscardCompanyLogoUploadBody.safeParse(req.body);
  if (!input.success || !isCompanyLogoObjectPathForOwner(access.ownerId, input.data?.objectPath ?? "")) {
    res.status(400).json({ error: "Logo dosyası bu firmaya ait değil." });
    return;
  }

  const existing = await getBrandingRow(access.ownerId);
  if (existing?.logoObjectPath === input.data.objectPath) {
    res.status(409).json({ error: "Kullanımdaki firma logosu silinemez." });
    return;
  }

  try {
    await deleteCompanyLogoObject(access.ownerId, input.data.objectPath);
    res.status(204).end();
  } catch (error) {
    req.log.error({ err: error }, "Could not discard an uncommitted company logo");
    res.status(500).json({ error: "Yüklenmemiş firma logosu silinemedi." });
  }
});

router.get("/settings/branding/logo", async (req, res): Promise<void> => {
  const access = await getCompanyAccess(req, res);
  if (!access) return;
  const branding = await getBrandingRow(access.ownerId);
  if (!branding?.logoObjectPath) {
    res.status(404).json({ error: "Firma logosu bulunamadı." });
    return;
  }

  try {
    const logo = await getVerifiedCompanyLogo(access.ownerId, branding.logoObjectPath);
    if (!logo) {
      res.status(404).json({ error: "Firma logosu bulunamadı veya geçerli değil." });
      return;
    }
    res.setHeader("Content-Type", logo.contentType);
    res.setHeader("Content-Length", String(logo.size));
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const stream = logo.file.createReadStream();
    stream.on("error", (error) => {
      req.log.error({ err: error }, "Could not stream the company logo");
      if (res.headersSent) res.destroy(error);
      else res.status(500).end();
    });
    stream.pipe(res);
  } catch (error) {
    req.log.error({ err: error }, "Could not read the company logo");
    res.status(500).json({ error: "Firma logosu okunamadı." });
  }
});

export default router;