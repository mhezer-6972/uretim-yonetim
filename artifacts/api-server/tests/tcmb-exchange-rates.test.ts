import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express, { type Router } from "express";
import pino from "pino";
import pinoHttp from "pino-http";
import {
  createTcmbExchangeRateClient,
  parseTcmbExchangeRates,
} from "../src/lib/tcmbExchangeRates.ts";
import {
  createExchangeRatesRouter,
  isExchangeRateRefreshDue,
} from "../src/routes/exchange-rates.ts";
import type {
  ExchangeRateBulletin,
  ExchangeRateStore,
} from "../src/lib/exchangeRateStorage.ts";

const fixturePath = new URL("./fixtures/tcmb-today.xml", import.meta.url);
const fixtureXml = await readFile(fixturePath, "utf8");
const fetchedAt = "2026-10-03T09:30:00.000Z";
const upstreamError =
  "TCMB döviz kurları şu anda alınamıyor. Lütfen biraz sonra tekrar deneyin.";

test("parses the TCMB rate date and supported buying/selling rates", () => {
  assert.deepEqual(parseTcmbExchangeRates(fixtureXml, fetchedAt), {
    source: "TCMB",
    rateDate: "2026-10-02",
    fetchedAt,
    rates: [
      {
        currencyCode: "USD",
        currencyName: "ABD DOLARI",
        unit: 1,
        forexBuying: 41.1234,
        forexSelling: 41.1976,
      },
      {
        currencyCode: "EUR",
        currencyName: "EURO",
        unit: 1,
        forexBuying: 48.321,
        forexSelling: 48.4082,
      },
    ],
  });
});

test("fails explicitly when EUR is missing", () => {
  const xmlWithoutEur = fixtureXml.replace(
    /  <Currency CrossOrder="9"[\s\S]*?<\/Currency>\n/,
    "",
  );

  assert.throws(
    () => parseTcmbExchangeRates(xmlWithoutEur, fetchedAt),
    /TCMB feed does not contain EUR/,
  );
});

test("fails explicitly when a currency contains a non-numeric rate", () => {
  const xmlWithInvalidBuyingRate = fixtureXml.replace(
    "<ForexBuying>41.1234</ForexBuying>",
    "<ForexBuying>not-a-number</ForexBuying>",
  );

  assert.throws(
    () => parseTcmbExchangeRates(xmlWithInvalidBuyingRate, fetchedAt),
    /ForexBuying/,
  );
});

test("fails explicitly when the rate date is not a real calendar date", () => {
  const xmlWithInvalidDate = fixtureXml.replace(
    'Tarih="02.10.2026"',
    'Tarih="31.02.2026"',
  );

  assert.throws(
    () => parseTcmbExchangeRates(xmlWithInvalidDate, fetchedAt),
    /valid rate date/,
  );
});

test("the authenticated API endpoint returns the documented exchange-rate body", async () => {
  const appRouter = createTestRouter(async () =>
    new Response(fixtureXml, { status: 200 }),
  );
  const response = await requestRouter(appRouter, "Bearer test-session");

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.source, "TCMB");
  assert.equal(body.rateDate, "2026-10-02T00:00:00.000Z");
  assert.equal(body.isStale, false);
  assert.equal(body.rates.length, 2);
  assert.deepEqual(body.rates.map((rate: { currencyCode: string }) => rate.currencyCode), ["USD", "EUR"]);
  assert.equal(body.rates[0].forexBuying, 41.1234);
  assert.equal(body.rates[1].forexSelling, 48.4082);
  assert.match(body.lastAttemptAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.match(body.fetchedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test("the endpoint rejects unauthenticated requests before fetching rates", async () => {
  let fetchCount = 0;
  const appRouter = createTestRouter(async () => {
    fetchCount += 1;
    return new Response(fixtureXml, { status: 200 });
  });
  const response = await requestRouter(appRouter);

  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), {
    error: "Oturum açmanız gerekiyor.",
  });
  assert.equal(fetchCount, 0);
});

test("the endpoint reports upstream failure without returning rates", async () => {
  const appRouter = createTestRouter(async () =>
    new Response(fixtureXml, { status: 503 }),
  );
  const response = await requestRouter(appRouter, "Bearer test-session");

  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: upstreamError });
});

test("the endpoint reports a malformed successful upstream response without rates", async () => {
  const appRouter = createTestRouter(async () =>
    new Response("<Tarih_Date Tarih=\"31.02.2026\"></Tarih_Date>", {
      status: 200,
    }),
  );
  const response = await requestRouter(appRouter, "Bearer test-session");

  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: upstreamError });
});

function createTestRouter(fetchFeed: typeof fetch): Router {
  const getRates = createTcmbExchangeRateClient(fetchFeed);
  return createExchangeRatesRouter({
    getRates,
    store: createMemoryStore(),
    requireUser: (req, res) => {
      if (req.headers.authorization !== "Bearer test-session") {
        res.status(401).json({ error: "Oturum açmanız gerekiyor." });
        return null;
      }
      return "test-user";
    },
  });
}

function createMemoryStore(): ExchangeRateStore {
  let settings = {
    ownerId: "test-user",
    autoUpdateEnabled: true,
    updateTime: "15:45",
    defaultRateDirection: "selling" as const,
    cronTokenHash: null,
    lastAttemptAt: null,
    lastAutoRefreshDate: null,
    createdAt: new Date("2026-10-01T00:00:00.000Z"),
    updatedAt: new Date("2026-10-01T00:00:00.000Z"),
  };
  let history: ExchangeRateBulletin[] = [];
  return {
    getSettings: async () => settings,
    ensureSettings: async () => settings,
    updateSettings: async (_ownerId, patch) => {
      settings = { ...settings, ...patch, updatedAt: new Date() };
      return settings;
    },
    saveRates: async (rates) => {
      history = [{
        rateDate: rates.rateDate,
        fetchedAt: rates.fetchedAt,
        rates: rates.rates,
      }];
    },
    getHistory: async (limit = 15) => history.slice(0, limit),
    findSettingsByCronTokenHash: async () => null,
  } as ExchangeRateStore;
}

test("the scheduled refresh follows Istanbul time and runs at most once per local day", () => {
  const settings = {
    autoUpdateEnabled: true,
    updateTime: "15:45",
    lastAutoRefreshDate: null,
  };
  assert.equal(
    isExchangeRateRefreshDue(settings, new Date("2026-10-04T12:44:00.000Z")),
    false,
  );
  assert.equal(
    isExchangeRateRefreshDue(settings, new Date("2026-10-04T12:45:00.000Z")),
    true,
  );
  assert.equal(
    isExchangeRateRefreshDue(
      { ...settings, lastAutoRefreshDate: "2026-10-04" },
      new Date("2026-10-04T12:46:00.000Z"),
    ),
    false,
  );
});

async function requestRouter(
  router: Router,
  authorization?: string,
): Promise<Response> {
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(router);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;

  try {
    return await fetch(`http://127.0.0.1:${address.port}/exchange-rates`, {
      headers: authorization ? { authorization } : {},
    });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}