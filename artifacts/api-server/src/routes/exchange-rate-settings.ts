import { Router, type IRouter } from "express";
import {
  GetExchangeRateSettingsResponse,
  RotateExchangeRateCronTokenResponse,
  UpdateExchangeRateSettingsBody,
  UpdateExchangeRateSettingsResponse,
} from "@workspace/api-zod";
import { exchangeRateStore, type ExchangeRateStore } from "../lib/exchangeRateStorage";
import {
  createExchangeRateCronToken,
  hashExchangeRateCronToken,
} from "../lib/exchangeRateSecurity";
import { requireUser } from "../lib/requireUser";

type ExchangeRateSettingsDependencies = {
  store: ExchangeRateStore;
  requireUser: typeof requireUser;
};

export function createExchangeRateSettingsRouter(
  dependencies: Partial<ExchangeRateSettingsDependencies> = {},
): IRouter {
  const store = dependencies.store ?? exchangeRateStore;
  const authenticate = dependencies.requireUser ?? requireUser;
  const router: IRouter = Router();

  function serialize(settings: Awaited<ReturnType<typeof store.ensureSettings>>) {
    return {
      autoUpdateEnabled: settings.autoUpdateEnabled,
      updateTime: settings.updateTime,
      defaultRateDirection: settings.defaultRateDirection,
      hasCronToken: Boolean(settings.cronTokenHash),
      lastAttemptAt: settings.lastAttemptAt,
      lastAutoRefreshDate: settings.lastAutoRefreshDate,
    };
  }

  router.get("/settings/exchange-rates", async (req, res): Promise<void> => {
    const ownerId = authenticate(req, res);
    if (!ownerId) return;

    const settings = await store.ensureSettings(ownerId);
    res.json(GetExchangeRateSettingsResponse.parse(serialize(settings)));
  });

  router.put("/settings/exchange-rates", async (req, res): Promise<void> => {
    const ownerId = authenticate(req, res);
    if (!ownerId) return;

    const input = UpdateExchangeRateSettingsBody.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: input.error.message });
      return;
    }

    const settings = await store.updateSettings(ownerId, input.data);
    res.json(UpdateExchangeRateSettingsResponse.parse(serialize(settings)));
  });

  router.post(
    "/settings/exchange-rates/cron-token",
    async (req, res): Promise<void> => {
      const ownerId = authenticate(req, res);
      if (!ownerId) return;

      const token = createExchangeRateCronToken();
      await store.updateSettings(ownerId, {
        cronTokenHash: hashExchangeRateCronToken(token),
      });
      res.json(RotateExchangeRateCronTokenResponse.parse({ token }));
    },
  );

  router.delete(
    "/settings/exchange-rates/cron-token",
    async (req, res): Promise<void> => {
      const ownerId = authenticate(req, res);
      if (!ownerId) return;

      await store.updateSettings(ownerId, { cronTokenHash: null });
      res.sendStatus(204);
    },
  );

  return router;
}

export default createExchangeRateSettingsRouter();