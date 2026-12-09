import { and, eq, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateMailIntegrationConnectionBody,
  CreateMailIntegrationConnectionResponse,
  DeleteMailIntegrationConnectionResponse,
  GetMailIntegrationConnectionResponse,
  GetMailAuthorizationAlertResponse,
  GetMailIntegrationSettingsResponse,
  GetMailOrderImportsResponse,
  CreateMailIntegrationSenderBody,
  CreateMailIntegrationSenderResponse,
  DeleteMailIntegrationSenderParams,
  DeleteMailIntegrationSenderResponse,
  UpdateMailIntegrationSettingsBody,
  UpdateMailIntegrationSettingsResponse,
  TestImapMailConnectionBody,
  TestImapMailConnectionResponse,
  SaveImapMailConnectionBody,
  SaveImapMailConnectionResponse,
  DeleteImapMailConnectionResponse,
} from "@workspace/api-zod";
import {
  db,
  mailIntegrationSendersTable,
  mailIntegrationSettingsTable,
} from "@workspace/db";
import {
  createGmailAuthorizationUrl,
  decryptGmailRefreshToken,
  encryptGmailRefreshToken,
  exchangeGmailAuthorizationCode,
  getSafeGmailOAuthErrorDiagnostics,
  getGmailProfile,
  isGmailAuthorizationError,
  isGmailOAuthConfigured,
  revokeGmailRefreshToken,
  GmailOAuthConfigurationError,
  GmailRefreshTokenRequiredError,
} from "../lib/gmail-client";
import {
  buildGmailOAuthReturnUrl,
  createGmailOAuthState,
  isSafeMailSettingsReturnPath,
  verifyGmailOAuthState,
} from "../lib/gmail-oauth-state";
import { listRecentMailImports } from "../lib/gmail-order-import";
import {
  requireProductionMenuPermission,
  resolveProductionAccess,
} from "../lib/productionAccess";
import { shouldShowGmailAuthorizationAlert } from "../lib/gmail-authorization-alert";
import { canReuseStoredGmailRefreshToken } from "../lib/gmail-refresh-token-policy";
import { recordSystemOperation } from "../lib/operation-history";
import { getCompanyMailSenders } from "../lib/gmail-sender-storage";
import { encryptImapPassword } from "../lib/imap-credentials";
import { verifyImapMailbox } from "../lib/imap-client";

const router: IRouter = Router();

type MailSettings = typeof mailIntegrationSettingsTable.$inferSelect;
type MailSender = typeof mailIntegrationSendersTable.$inferSelect;

function publicSender(sender: MailSender) {
  return {
    id: sender.id,
    email: sender.senderEmail,
    authorizedAt: sender.authorizedAt.toISOString(),
  };
}

function publicSettings(settings: MailSettings | null, senders: MailSender[]) {
  const authorizedSenders = senders.map(publicSender);
  return {
    mailEnabled: settings?.mailEnabled ?? false,
    pollIntervalMinutes: settings?.pollIntervalMinutes ?? 10,
    mailProvider: settings?.mailProvider ?? "gmail",
    targetEmail:
      settings?.mailProvider === "imap"
        ? settings.imapEmail ?? null
        : settings?.connectedEmail ?? null,
    imapHost: settings?.imapHost ?? null,
    imapPort: settings?.imapPort ?? null,
    imapUsername: settings?.imapUsername ?? null,
    imapPasswordConfigured: Boolean(settings?.imapPasswordCiphertext),
    gmailConnected: Boolean(
      settings?.refreshTokenCiphertext && !settings.reauthorizationRequired,
    ),
    senderEmail: authorizedSenders[0]?.email ?? settings?.senderEmail ?? null,
    authorizedSenders,
    autopilotEnabled: settings?.autopilotEnabled ?? false,
    notificationEmail: settings?.notificationEmail ?? null,
    notifyOnAutomaticWorkOrder:
      settings?.notifyOnAutomaticWorkOrder ?? false,
    enabledAt: settings?.enabledAt?.toISOString() ?? null,
  };
}

async function readSettings(ownerId: string): Promise<MailSettings | null> {
  const [settings] = await db
    .select()
    .from(mailIntegrationSettingsTable)
    .where(eq(mailIntegrationSettingsTable.ownerId, ownerId))
    .limit(1);
  return settings ?? null;
}

async function readSenders(ownerId: string): Promise<MailSender[]> {
  return getCompanyMailSenders(ownerId);
}

function requireMailIntegrationAdmin(
  access: NonNullable<Awaited<ReturnType<typeof resolveProductionAccess>>>,
  res: Parameters<typeof requireProductionMenuPermission>[3],
): boolean {
  if (!access.isOwner && access.role !== "admin") {
    res.status(403).json({
      error: "Gmail bağlantısını yalnızca firma sahibi veya Yönetici değiştirebilir.",
    });
    return false;
  }
  return requireProductionMenuPermission(access, "settings", "edit", res);
}

function redirectToMailSettings(returnPath: string, result: string): string {
  return buildGmailOAuthReturnUrl(returnPath, result, {
    callbackUri: process.env.GOOGLE_OAUTH_REDIRECT_URI,
    appBaseUrl: process.env.APP_BASE_URL,
    replitDevDomain: process.env.REPLIT_DEV_DOMAIN,
  });
}

function queryString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

router.get("/settings/mail-integration", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionMenuPermission(access, "settings", "view", res)
  ) {
    return;
  }
  const settings = await readSettings(access.ownerId);
  res.json(
    GetMailIntegrationSettingsResponse.parse(
      publicSettings(settings, await readSenders(access.ownerId)),
    ),
  );
});

router.get(
  "/settings/mail-integration/authorization-alert",
  async (req, res): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access) return;
    if (
      !access.isOwner &&
      (access.role !== "admin" || !access.companyId)
    ) {
      res.status(403).json({
        error: "Gmail yetki uyarılarını yalnızca firma sahibi veya şirket yöneticileri görüntüleyebilir.",
      });
      return;
    }

    const settings = await readSettings(access.ownerId);
    const reauthorizationRequired = shouldShowGmailAuthorizationAlert(
      access,
      settings,
    );
    res.json(
      GetMailAuthorizationAlertResponse.parse({ reauthorizationRequired }),
    );
  },
);

router.patch("/settings/mail-integration", async (req, res): Promise<void> => {
  const access = await resolveProductionAccess(req, res);
  if (
    !access ||
    !requireProductionMenuPermission(access, "settings", "edit", res)
  ) {
    return;
  }
  const input = UpdateMailIntegrationSettingsBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }

  const result = await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`mail-integration-settings:${access.ownerId}`}))`,
    );
    const [current] = await tx
      .select()
      .from(mailIntegrationSettingsTable)
      .where(eq(mailIntegrationSettingsTable.ownerId, access.ownerId))
      .limit(1)
      .for("update");

    const currentSenders = await tx
      .select()
      .from(mailIntegrationSendersTable)
      .where(eq(mailIntegrationSendersTable.ownerId, access.ownerId));
    const requestedSenderEmail =
      input.data.senderEmail === undefined
        ? undefined
        : input.data.senderEmail?.trim().toLowerCase() || null;
    const legacySenderChanged =
      requestedSenderEmail !== undefined &&
      requestedSenderEmail !== (current?.senderEmail ?? null);
    const effectiveCurrentSenders = currentSenders.length
      ? currentSenders
      : current?.senderEmail
        ? [{ senderEmail: current.senderEmail }]
        : [];
    const nextSenderEmail =
      requestedSenderEmail === undefined
        ? effectiveCurrentSenders[0]?.senderEmail ?? null
        : requestedSenderEmail;
    const nextSenderCount = legacySenderChanged
      ? Number(Boolean(nextSenderEmail))
      : effectiveCurrentSenders.length;

    const next = {
      mailEnabled: input.data.mailEnabled ?? current?.mailEnabled ?? false,
      pollIntervalMinutes:
        input.data.pollIntervalMinutes ?? current?.pollIntervalMinutes ?? 10,
      senderEmail: nextSenderEmail,
      autopilotEnabled:
        input.data.autopilotEnabled ?? current?.autopilotEnabled ?? false,
      notificationEmail:
        input.data.notificationEmail === undefined
          ? current?.notificationEmail ?? null
          : input.data.notificationEmail?.trim().toLowerCase() || null,
      notifyOnAutomaticWorkOrder:
        input.data.notifyOnAutomaticWorkOrder ??
        current?.notifyOnAutomaticWorkOrder ??
        false,
    };
    if (next.mailEnabled && nextSenderCount === 0) {
      return { kind: "sender-required" as const };
    }
    const incomingMailboxReady =
      current?.mailProvider === "imap"
        ? Boolean(
            current.imapEmail &&
              current.imapHost &&
              current.imapPort &&
              current.imapUsername &&
              current.imapPasswordCiphertext,
          )
        : Boolean(
            current?.refreshTokenCiphertext &&
              !current.reauthorizationRequired,
          );
    if (next.mailEnabled && !incomingMailboxReady) {
      return { kind: "gmail-required" as const };
    }
    if (next.autopilotEnabled && (!next.mailEnabled || nextSenderCount === 0)) {
      return { kind: "mail-required" as const };
    }
    if (next.notifyOnAutomaticWorkOrder && !next.notificationEmail) {
      return { kind: "notification-recipient-required" as const };
    }
    if (!next.mailEnabled && next.autopilotEnabled) {
      return { kind: "autopilot-must-be-disabled" as const };
    }

    if (legacySenderChanged) {
      await tx
        .delete(mailIntegrationSendersTable)
        .where(eq(mailIntegrationSendersTable.ownerId, access.ownerId));
      if (next.senderEmail) {
        await tx.insert(mailIntegrationSendersTable).values({
          ownerId: access.ownerId,
          senderEmail: next.senderEmail,
          authorizedAt: new Date(),
        });
      }
    }

    const senderChanged = legacySenderChanged;
    const enabledAt = !next.mailEnabled
      ? null
      : !current?.mailEnabled || senderChanged
        ? new Date()
        : current.enabledAt;
    const values = {
      ownerId: access.ownerId,
      ...next,
      enabledAt,
      updatedAt: new Date(),
    };
    const [saved] = current
      ? await tx
          .update(mailIntegrationSettingsTable)
          .set(values)
          .where(eq(mailIntegrationSettingsTable.ownerId, access.ownerId))
          .returning()
      : await tx
          .insert(mailIntegrationSettingsTable)
          .values({ id: access.ownerId, ...values })
          .returning();
    if (!saved) throw new Error("Mail integration settings were not saved.");
    return { kind: "updated" as const, settings: saved };
  });

  if (result.kind === "sender-required") {
    res.status(400).json({
      error: "Gelen kutusunu açmak için sipariş gönderen e-posta adresini girin.",
    });
    return;
  }
  if (result.kind === "gmail-required") {
    res.status(409).json({
        error: "Sipariş gelen kutusunu açmadan önce Gmail veya IMAP gelen kutusunu bağlayın.",
    });
    return;
  }
  if (result.kind === "mail-required") {
    res.status(409).json({
      error: "Otopilot için önce Mail gelen kutusu ve gönderen adresi etkin olmalıdır.",
    });
    return;
  }
  if (result.kind === "notification-recipient-required") {
    res.status(400).json({
      error: "Bildirim göndermek için hedef e-posta adresini girin.",
    });
    return;
  }
  if (result.kind === "autopilot-must-be-disabled") {
    res.status(409).json({
      error: "Mail gelen kutusunu kapatmadan önce Otopilot'u kapatın.",
    });
    return;
  }

  res.json(
    UpdateMailIntegrationSettingsResponse.parse(
      publicSettings(result.settings, await readSenders(access.ownerId)),
    ),
  );
});

router.post(
  "/settings/mail-integration/senders",
  async (req, res): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireMailIntegrationAdmin(access, res)) return;
    const input = CreateMailIntegrationSenderBody.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: input.error.message });
      return;
    }

    const email = input.data.email.trim().toLowerCase();
    const result = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`mail-integration-settings:${access.ownerId}`}))`,
      );
      const existingSenders = await tx
        .select()
        .from(mailIntegrationSendersTable)
        .where(eq(mailIntegrationSendersTable.ownerId, access.ownerId));
      if (existingSenders.some((sender) => sender.senderEmail === email)) {
        return { kind: "already-authorized" as const };
      }

      const [sender] = await tx
        .insert(mailIntegrationSendersTable)
        .values({
          ownerId: access.ownerId,
          senderEmail: email,
          authorizedAt: new Date(),
        })
        .returning();
      if (!sender) throw new Error("Mail sender authorization was not saved.");

      const [settings] = await tx
        .select()
        .from(mailIntegrationSettingsTable)
        .where(eq(mailIntegrationSettingsTable.ownerId, access.ownerId))
        .limit(1)
        .for("update");
      if (!settings) {
        await tx.insert(mailIntegrationSettingsTable).values({
          id: access.ownerId,
          ownerId: access.ownerId,
          senderEmail: email,
        });
      } else if (!settings.senderEmail) {
        await tx
          .update(mailIntegrationSettingsTable)
          .set({ senderEmail: email, updatedAt: new Date() })
          .where(eq(mailIntegrationSettingsTable.ownerId, access.ownerId));
      }
      await recordSystemOperation(tx, {
        ownerId: access.ownerId,
        module: "settings",
        action: "create",
        recordId: sender.id,
        statusCode: 201,
        details: `Yetkili sipariş göndereni eklendi: ${email}`,
      });
      return { kind: "created" as const, sender };
    });

    if (result.kind === "already-authorized") {
      res.status(409).json({ error: "Bu e-posta adresi zaten yetkili." });
      return;
    }
    res.status(201).json(
      CreateMailIntegrationSenderResponse.parse({
        sender: publicSender(result.sender),
      }),
    );
  },
);

router.delete(
  "/settings/mail-integration/senders/:senderId",
  async (req, res): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireMailIntegrationAdmin(access, res)) return;
    const input = DeleteMailIntegrationSenderParams.safeParse(req.params);
    if (!input.success) {
      res.status(400).json({ error: input.error.message });
      return;
    }

    const result = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`mail-integration-settings:${access.ownerId}`}))`,
      );
      const senders = await tx
        .select()
        .from(mailIntegrationSendersTable)
        .where(eq(mailIntegrationSendersTable.ownerId, access.ownerId))
        .for("update");
      const sender = senders.find((candidate) => candidate.id === input.data.senderId);
      if (!sender) return { kind: "not-found" as const };

      const remaining = senders.filter(
        (candidate) => candidate.id !== input.data.senderId,
      );
      const [settings] = await tx
        .select()
        .from(mailIntegrationSettingsTable)
        .where(eq(mailIntegrationSettingsTable.ownerId, access.ownerId))
        .limit(1)
        .for("update");
      const mailTrackingDisabled =
        remaining.length === 0 &&
        Boolean(settings?.mailEnabled || settings?.autopilotEnabled);

      await tx
        .delete(mailIntegrationSendersTable)
        .where(
          and(
            eq(mailIntegrationSendersTable.id, input.data.senderId),
            eq(mailIntegrationSendersTable.ownerId, access.ownerId),
          ),
        );
      if (settings) {
        await tx
          .update(mailIntegrationSettingsTable)
          .set({
            senderEmail: remaining[0]?.senderEmail ?? null,
            ...(remaining.length === 0
              ? {
                  mailEnabled: false,
                  autopilotEnabled: false,
                  enabledAt: null,
                }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(mailIntegrationSettingsTable.ownerId, access.ownerId));
      }
      await recordSystemOperation(tx, {
        ownerId: access.ownerId,
        module: "settings",
        action: "delete",
        recordId: sender.id,
        statusCode: 200,
        details: `Yetkili sipariş göndereni kaldırıldı: ${sender.senderEmail}`,
      });
      return {
        kind: "deleted" as const,
        senderId: input.data.senderId,
        mailTrackingDisabled,
      };
    });

    if (result.kind === "not-found") {
      res.status(404).json({ error: "Yetkili gönderen adres bulunamadı." });
      return;
    }
    res.json(
      DeleteMailIntegrationSenderResponse.parse({
        senderId: result.senderId,
        mailTrackingDisabled: result.mailTrackingDisabled,
      }),
    );
  },
);

router.get(
  "/settings/mail-integration/connection",
  async (req, res): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (
      !access ||
      !requireProductionMenuPermission(access, "settings", "view", res)
    ) {
      return;
    }
    const settings = await readSettings(access.ownerId);
    if (settings?.mailProvider === "imap") {
      const connected = Boolean(
        settings.imapEmail &&
          settings.imapHost &&
          settings.imapPort &&
          settings.imapUsername &&
          settings.imapPasswordCiphertext,
      );
      res.json(
        GetMailIntegrationConnectionResponse.parse({
          connected,
          emailAddress: settings.imapEmail ?? null,
          provider: "imap",
          error: connected ? null : "Şirket IMAP gelen kutusu henüz bağlanmadı.",
          reauthorizationRequired: false,
        }),
      );
      return;
    }
    if (!settings?.refreshTokenCiphertext) {
      res.json(
        GetMailIntegrationConnectionResponse.parse({
          connected: false,
          emailAddress: null,
          provider: "gmail",
          error: isGmailOAuthConfigured()
            ? "Şirket Gmail hesabı henüz bağlanmadı."
            : "Gmail bağlantısı için Google OAuth istemci bilgileri yapılandırılmalı.",
          reauthorizationRequired: false,
        }),
      );
      return;
    }
    if (settings.reauthorizationRequired) {
      res.json(
        GetMailIntegrationConnectionResponse.parse({
          connected: false,
          emailAddress: settings.connectedEmail,
          provider: "gmail",
          error: "Gmail bağlantısının yetkisi yenilenmeli.",
          reauthorizationRequired: true,
        }),
      );
      return;
    }
    try {
      const profile = await getGmailProfile(settings);
      if (
        !profile.emailAddress ||
        profile.emailAddress.toLowerCase() !==
          settings.connectedEmail?.toLowerCase()
      ) {
        await db
          .update(mailIntegrationSettingsTable)
          .set({ reauthorizationRequired: true, updatedAt: new Date() })
          .where(
            and(
              eq(mailIntegrationSettingsTable.ownerId, access.ownerId),
              eq(
                mailIntegrationSettingsTable.refreshTokenCiphertext,
                settings.refreshTokenCiphertext,
              ),
            ),
          );
        res.json(
          GetMailIntegrationConnectionResponse.parse({
            connected: false,
            emailAddress: settings.connectedEmail,
            provider: "gmail",
            error: "Gmail hesabı doğrulanamadı. Yeniden yetkilendirin.",
            reauthorizationRequired: true,
          }),
        );
        return;
      }
      res.json(
        GetMailIntegrationConnectionResponse.parse({
          connected: true,
          emailAddress: profile.emailAddress,
          provider: "gmail",
          error: null,
          reauthorizationRequired: false,
        }),
      );
    } catch (error) {
      const reauthorizationRequired = isGmailAuthorizationError(error);
      if (reauthorizationRequired) {
        await db
          .update(mailIntegrationSettingsTable)
          .set({ reauthorizationRequired: true, updatedAt: new Date() })
          .where(
            and(
              eq(mailIntegrationSettingsTable.ownerId, access.ownerId),
              eq(
                mailIntegrationSettingsTable.refreshTokenCiphertext,
                settings.refreshTokenCiphertext,
              ),
            ),
          );
      }
      res.json(
        GetMailIntegrationConnectionResponse.parse({
          connected: false,
          emailAddress: settings.connectedEmail,
          provider: "gmail",
          error: reauthorizationRequired
            ? "Gmail bağlantısının yetkisi sona erdi. Yeniden yetkilendirin."
            : "Gmail bağlantısı şu anda doğrulanamadı. Biraz sonra yeniden deneyin.",
          reauthorizationRequired,
        }),
      );
    }
  },
);

router.post(
  "/settings/mail-integration/imap/test",
  async (req, res): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireMailIntegrationAdmin(access, res)) return;
    const input = TestImapMailConnectionBody.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: input.error.message });
      return;
    }
    try {
      await verifyImapMailbox({
        host: input.data.host.trim(),
        port: input.data.port,
        username: input.data.username.trim(),
        password: input.data.password,
        secure: input.data.secure,
      });
      res.json(
        TestImapMailConnectionResponse.parse({
          connected: true,
          emailAddress: input.data.emailAddress.trim().toLowerCase(),
        }),
      );
    } catch {
      res.status(502).json({
        error: "IMAP sunucusuna bağlanılamadı. Sunucu, port, SSL ve posta hesabı bilgilerini kontrol edin.",
      });
    }
  },
);

router.put(
  "/settings/mail-integration/imap/connection",
  async (req, res): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireMailIntegrationAdmin(access, res)) return;
    const input = SaveImapMailConnectionBody.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: input.error.message });
      return;
    }
    if (!process.env.SESSION_SECRET) {
      res.status(503).json({
        error: "IMAP parolasını güvenli saklamak için SESSION_SECRET yapılandırılmalı.",
      });
      return;
    }
    const config = {
      host: input.data.host.trim(),
      port: input.data.port,
      username: input.data.username.trim(),
      password: input.data.password,
      secure: input.data.secure,
    };
    try {
      await verifyImapMailbox(config);
    } catch {
      res.status(502).json({
        error: "IMAP bağlantısı doğrulanamadı; ayarlar kaydedilmedi. Sunucu, port, SSL ve posta hesabı bilgilerini kontrol edin.",
      });
      return;
    }
    const current = await readSettings(access.ownerId);
    const values = {
      ownerId: access.ownerId,
      mailProvider: "imap" as const,
      imapEmail: input.data.emailAddress.trim().toLowerCase(),
      imapHost: config.host,
      imapPort: config.port,
      imapUsername: config.username,
      imapPasswordCiphertext: encryptImapPassword(config.password),
      imapSecure: config.secure,
      mailEnabled: false,
      autopilotEnabled: false,
      enabledAt: null,
      updatedAt: new Date(),
    };
    const [saved] = current
      ? await db
          .update(mailIntegrationSettingsTable)
          .set(values)
          .where(eq(mailIntegrationSettingsTable.ownerId, access.ownerId))
          .returning()
      : await db
          .insert(mailIntegrationSettingsTable)
          .values({ id: access.ownerId, ...values })
          .returning();
    if (!saved) throw new Error("IMAP mailbox settings were not saved.");
    res.json(
      SaveImapMailConnectionResponse.parse(
        publicSettings(saved, await readSenders(access.ownerId)),
      ),
    );
  },
);

router.delete(
  "/settings/mail-integration/imap/connection",
  async (req, res): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireMailIntegrationAdmin(access, res)) return;
    const current = await readSettings(access.ownerId);
    if (current?.mailProvider === "imap") {
      await db
        .update(mailIntegrationSettingsTable)
        .set({
          mailProvider: "gmail",
          mailEnabled: false,
          autopilotEnabled: false,
          enabledAt: null,
          imapEmail: null,
          imapHost: null,
          imapPort: null,
          imapUsername: null,
          imapPasswordCiphertext: null,
          updatedAt: new Date(),
        })
        .where(eq(mailIntegrationSettingsTable.ownerId, access.ownerId));
    } else if (current) {
      await db
        .update(mailIntegrationSettingsTable)
        .set({
          imapEmail: null,
          imapHost: null,
          imapPort: null,
          imapUsername: null,
          imapPasswordCiphertext: null,
          updatedAt: new Date(),
        })
        .where(eq(mailIntegrationSettingsTable.ownerId, access.ownerId));
    }
    res.json(DeleteImapMailConnectionResponse.parse({ disconnected: true }));
  },
);

router.post(
  "/settings/mail-integration/connection",
  async (req, res): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireMailIntegrationAdmin(access, res)) return;
    const input = CreateMailIntegrationConnectionBody.safeParse(req.body);
    if (!input.success || !isSafeMailSettingsReturnPath(input.data?.returnPath)) {
      res.status(400).json({
        error: input.success
          ? "Uygulama içindeki güvenli dönüş adresi gerekli."
          : input.error.message,
      });
      return;
    }
    try {
      const state = createGmailOAuthState({
        ownerId: access.ownerId,
        actorId: access.actorId,
        returnPath: input.data.returnPath,
      });
      res.json(
        CreateMailIntegrationConnectionResponse.parse({
          authorizationUrl: createGmailAuthorizationUrl(state),
        }),
      );
    } catch (error) {
      if (error instanceof GmailOAuthConfigurationError) {
        res.status(503).json({ error: error.message });
        return;
      }
      throw error;
    }
  },
);

router.delete(
  "/settings/mail-integration/connection",
  async (req, res): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (!access || !requireMailIntegrationAdmin(access, res)) return;
    const settings = await readSettings(access.ownerId);
    if (settings?.refreshTokenCiphertext) {
      try {
        await revokeGmailRefreshToken(
          decryptGmailRefreshToken(settings.refreshTokenCiphertext),
        );
      } catch {
        // Local credentials are still removed if Google's revocation endpoint is unavailable.
      }
      await db
        .update(mailIntegrationSettingsTable)
        .set({
          connectedEmail: null,
          refreshTokenCiphertext: null,
          reauthorizationRequired: false,
          mailEnabled: false,
          autopilotEnabled: false,
          enabledAt: null,
          updatedAt: new Date(),
        })
        .where(eq(mailIntegrationSettingsTable.ownerId, access.ownerId));
    }
    res.json(
      DeleteMailIntegrationConnectionResponse.parse({ disconnected: true }),
    );
  },
);

router.get(
  "/settings/mail-integration/oauth/callback",
  async (req, res): Promise<void> => {
    const stateValue = queryString(req.query.state);
    const state = stateValue ? verifyGmailOAuthState(stateValue) : null;
    if (!state) {
      res.status(400).send("Gmail bağlantı isteği geçersiz veya süresi dolmuş.");
      return;
    }
    const access = await resolveProductionAccess(req, res);
    if (!access) return;
    if (access.ownerId !== state.ownerId || access.actorId !== state.actorId) {
      res.status(403).json({
        error: "Gmail bağlantısını başlatan şirket yöneticisiyle aynı oturumda tamamlayın.",
      });
      return;
    }
    if (!requireMailIntegrationAdmin(access, res)) return;
    if (queryString(req.query.error)) {
      res.redirect(
        302,
        redirectToMailSettings(state.returnPath, "cancelled"),
      );
      return;
    }
    const code = queryString(req.query.code);
    if (!code) {
      res.status(400).send("Google yetkilendirme kodu döndürmedi.");
      return;
    }

    try {
      const grant = await exchangeGmailAuthorizationCode(code);
      await db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${`mail-integration-settings:${access.ownerId}`}))`,
        );
        const [lockedCurrent] = await tx
          .select()
          .from(mailIntegrationSettingsTable)
          .where(eq(mailIntegrationSettingsTable.ownerId, access.ownerId))
          .limit(1)
          .for("update");
        const sameLockedMailbox = Boolean(
          lockedCurrent?.refreshTokenCiphertext &&
            lockedCurrent.connectedEmail?.toLowerCase() ===
              grant.emailAddress.toLowerCase(),
        );
        const switchingProvider = lockedCurrent?.mailProvider !== "gmail";
        const canReuseStoredRefreshToken = canReuseStoredGmailRefreshToken({
          sameMailbox: sameLockedMailbox,
          hasStoredRefreshToken: Boolean(
            lockedCurrent?.refreshTokenCiphertext,
          ),
          reauthorizationRequired: Boolean(
            lockedCurrent?.reauthorizationRequired,
          ),
        });
        if (
          !grant.refreshToken &&
          !canReuseStoredRefreshToken
        ) {
          throw new GmailRefreshTokenRequiredError();
        }
        const savedValues = {
          ownerId: access.ownerId,
          mailProvider: "gmail" as const,
          connectedEmail: grant.emailAddress,
          refreshTokenCiphertext: grant.refreshToken
            ? encryptGmailRefreshToken(grant.refreshToken)
            : lockedCurrent!.refreshTokenCiphertext!,
          reauthorizationRequired: false,
          ...(!sameLockedMailbox || switchingProvider
            ? {
                mailEnabled: false,
                autopilotEnabled: false,
                enabledAt: null,
              }
            : {}),
          updatedAt: new Date(),
        };
        if (lockedCurrent) {
          await tx
            .update(mailIntegrationSettingsTable)
            .set(savedValues)
            .where(eq(mailIntegrationSettingsTable.ownerId, access.ownerId));
        } else {
          await tx.insert(mailIntegrationSettingsTable).values({
            id: access.ownerId,
            ...savedValues,
          });
        }
      });
      res.redirect(
        302,
        redirectToMailSettings(state.returnPath, "connected"),
      );
    } catch (error) {
      req.log.warn(
        {
          ownerId: access.ownerId,
          oauthDiagnostics: getSafeGmailOAuthErrorDiagnostics(error),
        },
        "Gmail OAuth authorization could not be completed.",
      );
      const outcome =
        error instanceof GmailRefreshTokenRequiredError ||
        isGmailAuthorizationError(error)
          ? "reauthorization_required"
          : "error";
      res.redirect(302, redirectToMailSettings(state.returnPath, outcome));
    }
  },
);

router.get(
  "/settings/mail-integration/imports",
  async (req, res): Promise<void> => {
    const access = await resolveProductionAccess(req, res);
    if (
      !access ||
      !requireProductionMenuPermission(access, "settings", "view", res)
    ) {
      return;
    }
    const imports = await listRecentMailImports(access.ownerId);
    res.json(
      GetMailOrderImportsResponse.parse(
        imports.map((item) => ({
          id: item.id,
          subject: item.subject,
          senderEmail: item.senderEmail,
          receivedAt: item.receivedAt.toISOString(),
          status: item.status,
          orderId: item.orderId,
          workOrderId: item.workOrderId,
          issue: item.issue,
          createdAt: item.createdAt.toISOString(),
        })),
      ),
    );
  },
);

export default router;
