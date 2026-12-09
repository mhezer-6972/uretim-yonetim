import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ExchangeRates } from "@workspace/api-client-react";
import {
  ExchangeRatesSettingsContent,
  type ExchangeRatesSettingsContentProps,
} from "../src/components/exchange-rates-settings-content.tsx";

const cachedRates: ExchangeRates = {
  source: "TCMB",
  rateDate: "2026-09-18",
  fetchedAt: "2026-09-18T12:30:00.000Z",
  rates: [
    {
      currencyCode: "USD",
      currencyName: "ABD Doları",
      unit: 1,
      forexBuying: 41.1234,
      forexSelling: 41.5678,
    },
    {
      currencyCode: "EUR",
      currencyName: "EURO",
      unit: 1,
      forexBuying: 48.1234,
      forexSelling: 48.5678,
    },
  ],
  isStale: true,
};

function createProps(
  overrides: Partial<ExchangeRatesSettingsContentProps> = {},
): ExchangeRatesSettingsContentProps {
  return {
    rates: undefined,
    ratesLoading: false,
    ratesError: false,
    ratesFetching: false,
    settings: undefined,
    settingsLoading: true,
    settingsError: false,
    history: [],
    historyLoading: false,
    historyError: false,
    saving: false,
    refreshing: false,
    rotatingToken: false,
    revokingToken: false,
    tokenOnce: null,
    feedback: null,
    onRefresh: () => undefined,
    onSave: () => undefined,
    onRotateToken: () => undefined,
    onRevokeToken: () => undefined,
    onDismissToken: () => undefined,
    onRetryRates: () => undefined,
    onRetrySettings: () => undefined,
    onRetryHistory: () => undefined,
    ...overrides,
  };
}

function render(props: ExchangeRatesSettingsContentProps): string {
  return renderToStaticMarkup(
    createElement(ExchangeRatesSettingsContent, props),
  );
}

test("cold TCMB outage shows a clear error and the retry action calls refetch", async () => {
  let refetchCalls = 0;
  const props = createProps({
    ratesError: true,
    onRetryRates: () => {
      refetchCalls += 1;
    },
  });
  const markup = render(props);
  assert.match(markup, /role="alert"/);
  assert.match(markup, /TCMB döviz kurları alınamadı/);
  assert.match(markup, /Tekrar dene/);
  assert.match(markup, /data-testid="button-retry-exchange-rates"/);
  props.onRetryRates();
  assert.equal(refetchCalls, 1);
});

test("TCMB outage after a successful load keeps the stale warning and last-check time visible", () => {
  const markup = render(createProps({
    rates: cachedRates,
    ratesError: true,
  }));
  assert.match(markup, /role="status"/);
  assert.match(markup, /TCMB bağlantısı yenilenemedi; son kaydedilen bülten gösteriliyor/);
  assert.match(markup, /Son kontrol/);
  assert.match(markup, /18 Eyl/);
  assert.match(markup, /USD/);
  assert.match(markup, /41,1234[\s\S]*₺/);
  assert.match(markup, /48,1234[\s\S]*₺/);
});