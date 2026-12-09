import { Router, type IRouter } from "express";
import {
  GetExchangeRateHistoryResponse,
  GetExchangeRatesResponse,
  RefreshExchangeRatesResponse,
  RunExchangeRateCronResponse,
} from "@workspace/api-zod";
import {
  exchangeRateStore,
  type ExchangeRateBulletin,
  type ExchangeRateStore,
} from "../lib/exchangeRateStorage";
import {
  hashExchangeRateCronToken,
} from "../lib/exchangeRateSecurity";
import {
  getTcmbExchangeRates,
  type TcmbExchangeRates,
} from "../lib/tcmbExchangeRates";
import { requireUser } from "../lib/requireUser";

const UPSTREAM_ERROR =
  "TCMB döviz kurları şu anda alınamıyor. Lütfen biraz sonra tekrar deneyin.";

type ExchangeRatesDependencies = {
  getRates: typeof getTcmbExchangeRates;
  requireUser: typeof requireUser;
  store: ExchangeRateStore;
  now: () => Date;
};

type RateResponse = TcmbExchangeRates & {
  isStale: boolean;
  lastAttemptAt: Date | null;
};

function istanbulDateTime(now: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    date: `${value("year")}-${value("month")}-${value("day")}`,
    time: `${value("hour")}:${value("minute")}`,
  };
}

export function isExchangeRateRefreshDue(
  settings: {
    autoUpdateEnabled: boolean;
    updateTime: string;
    lastAutoRefreshDate: string | null;
  },
  now: Date,
): boolean {
  const local = istanbulDateTime(now);
  return (
    settings.autoUpdateEnabled &&
    local.time >= settings.updateTime &&
    settings.lastAutoRefreshDate !== local.date
  );
}

function asRates(bulletin: ExchangeRateBulletin): TcmbExchangeRates {
  return {
    source: "TCMB",
    rateDate: bulletin.rateDate,
    fetchedAt: bulletin.fetchedAt,
    rates: bulletin.rates,
  };
}

function withStatus(
  rates: TcmbExchangeRates,
  isStale: boolean,
  lastAttemptAt: Date | null,
): RateResponse {
  return { ...rates, isStale, lastAttemptAt };
}

export function createExchangeRatesRouter(
  dependencies: Partial<ExchangeRatesDependencies> = {},
): IRouter {
  const getRates = dependencies.getRates ?? getTcmbExchangeRates;
  const authenticate = dependencies.requireUser ?? requireUser;
  const store = dependencies.store ?? exchangeRateStore;
  const now = dependencies.now ?? (() => new Date());
  const router: IRouter = Router();

  async function forceRefresh(
    ownerId: string,
    automatic: boolean,
  ): Promise<RateResponse> {
    const attemptedAt = now();
    try {
      const rates = await getRates(true);
      await store.saveRates(rates);
      const localDate = istanbulDateTime(attemptedAt).date;
      const settings = await store.updateSettings(ownerId, {
        lastAttemptAt: attemptedAt,
        ...(automatic ? { lastAutoRefreshDate: localDate } : {}),
      });
      return withStatus(rates, false, settings.lastAttemptAt);
    } catch (error) {
      await store.updateSettings(ownerId, { lastAttemptAt: attemptedAt });
      throw error;
    }
  }

  router.get("/exchange-rates", async (req, res): Promise<void> => {
    const ownerId = authenticate(req, res);
    if (!ownerId) return;

    const settings = await store.ensureSettings(ownerId);
    const latest = (await store.getHistory(1))[0];
    const nowValue = now();
    const automaticRefreshDue = isExchangeRateRefreshDue(settings, nowValue);

    if (latest && !automaticRefreshDue) {
      res.json(
        GetExchangeRatesResponse.parse(
          withStatus(asRates(latest), false, settings.lastAttemptAt),
        ),
      );
      return;
    }

    try {
      const refreshed = await forceRefresh(ownerId, automaticRefreshDue);
      res.json(GetExchangeRatesResponse.parse(refreshed));
    } catch (error) {
      req.log.error({ err: error }, "TCMB exchange-rate fetch failed");
      if (latest) {
        const currentSettings = await store.ensureSettings(ownerId);
        res.json(
          GetExchangeRatesResponse.parse(
            withStatus(asRates(latest), true, currentSettings.lastAttemptAt),
          ),
        );
        return;
      }
      res.status(502).json({ error: UPSTREAM_ERROR });
    }
  });

  router.post("/exchange-rates/refresh", async (req, res): Promise<void> => {
    const ownerId = authenticate(req, res);
    if (!ownerId) return;

    try {
      const refreshed = await forceRefresh(ownerId, false);
      res.json(RefreshExchangeRatesResponse.parse(refreshed));
    } catch (error) {
      req.log.error({ err: error }, "Manual TCMB exchange-rate refresh failed");
      res.status(502).json({ error: UPSTREAM_ERROR });
    }
  });

  router.get("/exchange-rates/history", async (req, res): Promise<void> => {
    const ownerId = authenticate(req, res);
    if (!ownerId) return;

    const history = await store.getHistory(15);
    res.json(GetExchangeRateHistoryResponse.parse(history));
  });

  router.post("/exchange-rates/cron", async (req, res): Promise<void> => {
    const authorization = req.get("authorization") ?? "";
    const token = /^Bearer ([A-Za-z0-9_-]+)$/.exec(authorization)?.[1];
    if (!token) {
      res.status(401).json({ error: "Zamanlanmış görev anahtarı geçersiz." });
      return;
    }

    const settings = await store.findSettingsByCronTokenHash(
      hashExchangeRateCronToken(token),
    );
    if (!settings) {
      res.status(401).json({ error: "Zamanlanmış görev anahtarı geçersiz." });
      return;
    }
    if (!settings.autoUpdateEnabled) {
      res.status(409).json({ error: "Otomatik kur güncellemesi kapalı." });
      return;
    }

    const local = istanbulDateTime(now());
    if (local.time < settings.updateTime) {
      res.status(409).json({ error: "Zamanlanmış kur güncellemesi henüz gelmedi." });
      return;
    }
    if (settings.lastAutoRefreshDate === local.date) {
      const latest = (await store.getHistory(1))[0];
      if (latest) {
        res.json(
          RunExchangeRateCronResponse.parse(
            withStatus(asRates(latest), false, settings.lastAttemptAt),
          ),
        );
        return;
      }
    }

    try {
      const refreshed = await forceRefresh(settings.ownerId, true);
      res.json(RunExchangeRateCronResponse.parse(refreshed));
    } catch (error) {
      req.log.error({ err: error }, "Scheduled TCMB exchange-rate refresh failed");
      res.status(502).json({ error: UPSTREAM_ERROR });
    }
  });

  return router;
}

export default createExchangeRatesRouter();