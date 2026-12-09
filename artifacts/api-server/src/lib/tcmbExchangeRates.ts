const TCMB_FEED_URL = "https://www.tcmb.gov.tr/kurlar/today.xml";
const CACHE_TTL_MS = 2 * 60 * 1000;

const supportedCurrencies = ["USD", "EUR"] as const;
type SupportedCurrency = (typeof supportedCurrencies)[number];

export type TcmbExchangeRate = {
  currencyCode: SupportedCurrency;
  currencyName: string;
  unit: number;
  forexBuying: number;
  forexSelling: number;
};

export type TcmbExchangeRates = {
  source: "TCMB";
  rateDate: string;
  fetchedAt: string;
  rates: TcmbExchangeRate[];
};

function readAttribute(attributes: string, name: string): string | undefined {
  return new RegExp(`\\b${name}="([^"]+)"`, "i").exec(attributes)?.[1];
}

function readTag(xml: string, tagName: string): string | undefined {
  return new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, "i")
    .exec(xml)?.[1]?.trim();
}

function readNumber(xml: string, tagName: string): number {
  const value = readTag(xml, tagName);
  if (!value || !/^\d+(?:\.\d+)?$/.test(value)) {
    throw new Error(`TCMB feed is missing a valid ${tagName} value.`);
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw new Error(`TCMB feed contains an invalid ${tagName} value.`);
  }
  return number;
}

function parseRateDate(xml: string): string {
  const attributes = /<Tarih_Date\b([^>]*)>/i.exec(xml)?.[1];
  const date = attributes ? readAttribute(attributes, "Tarih") : undefined;
  const match = date?.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!match) throw new Error("TCMB feed is missing a valid rate date.");

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31,
    isLeapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ][month - 1];
  if (!daysInMonth || day < 1 || day > daysInMonth) {
    throw new Error("TCMB feed is missing a valid rate date.");
  }

  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function parseTcmbExchangeRates(
  xml: string,
  fetchedAt = new Date().toISOString(),
): TcmbExchangeRates {
  const rateDate = parseRateDate(xml);
  const currencyBlocks = Array.from(
    xml.matchAll(/<Currency\b([^>]*)>([\s\S]*?)<\/Currency>/gi),
  );
  const rates: TcmbExchangeRate[] = [];

  for (const code of supportedCurrencies) {
    const entry = currencyBlocks.find(([, attributes]) =>
      readAttribute(attributes, "CurrencyCode") === code,
    );
    if (!entry) throw new Error(`TCMB feed does not contain ${code}.`);

    const body = entry[2];
    const currencyName = readTag(body, "Isim");
    if (!currencyName) throw new Error(`TCMB feed is missing the ${code} name.`);

    rates.push({
      currencyCode: code,
      currencyName,
      unit: Math.round(readNumber(body, "Unit")),
      forexBuying: readNumber(body, "ForexBuying"),
      forexSelling: readNumber(body, "ForexSelling"),
    });
  }

  return { source: "TCMB", rateDate, fetchedAt, rates };
}

export function createTcmbExchangeRateClient(fetchFeed: typeof fetch = fetch) {
  let cache: { data: TcmbExchangeRates; expiresAt: number } | null = null;
  let pendingFetch: Promise<TcmbExchangeRates> | null = null;

  return async function getTcmbExchangeRates(
    forceRefresh = false,
  ): Promise<TcmbExchangeRates> {
    if (!forceRefresh && cache && cache.expiresAt > Date.now()) return cache.data;
    if (pendingFetch) return pendingFetch;

    const request = (async () => {
      const response = await fetchFeed(TCMB_FEED_URL, {
        headers: { Accept: "application/xml, text/xml" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        throw new Error(`TCMB responded with status ${response.status}.`);
      }

      const data = parseTcmbExchangeRates(await response.text());
      cache = { data, expiresAt: Date.now() + CACHE_TTL_MS };
      return data;
    })();

    pendingFetch = request;
    try {
      return await request;
    } finally {
      if (pendingFetch === request) pendingFetch = null;
    }
  };
}

export const getTcmbExchangeRates = createTcmbExchangeRateClient();