import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetExchangeRateHistoryQueryKey,
  getGetExchangeRateSettingsQueryKey,
  getGetExchangeRatesQueryKey,
  useGetExchangeRateHistory,
  useGetExchangeRateSettings,
  useGetExchangeRates,
  useRefreshExchangeRates,
  useRevokeExchangeRateCronToken,
  useRotateExchangeRateCronToken,
  useUpdateExchangeRateSettings,
  type ExchangeRateDirection,
} from "@workspace/api-client-react";
import {
  ExchangeRatesSettingsContent,
  type ExchangeRatesSettingsContentProps,
} from "@/components/exchange-rates-settings-content";

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function ExchangeRatesSettingsPanel() {
  const client = useQueryClient();
  const settings = useGetExchangeRateSettings({
    query: {
      queryKey: getGetExchangeRateSettingsQueryKey(),
      refetchOnWindowFocus: true,
      staleTime: 0,
    },
  });
  const rates = useGetExchangeRates({
    query: {
      queryKey: getGetExchangeRatesQueryKey(),
      refetchInterval: settings.data?.autoUpdateEnabled ? 30 * 60 * 1000 : false,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      staleTime: 0,
    },
  });
  const history = useGetExchangeRateHistory({
    query: {
      queryKey: getGetExchangeRateHistoryQueryKey(),
      refetchOnWindowFocus: true,
      staleTime: 0,
    },
  });
  const refresh = useRefreshExchangeRates();
  const updateSettings = useUpdateExchangeRateSettings();
  const rotateToken = useRotateExchangeRateCronToken();
  const revokeToken = useRevokeExchangeRateCronToken();
  const [tokenOnce, setTokenOnce] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    message: string;
    tone: "success" | "error";
  } | null>(null);

  useEffect(() => {
    if (!rates.data) return;
    void client.invalidateQueries({
      queryKey: getGetExchangeRateHistoryQueryKey(),
    });
  }, [client, rates.data?.fetchedAt, rates.data?.rateDate]);

  const invalidateRateData = () => {
    void client.invalidateQueries({ queryKey: getGetExchangeRatesQueryKey() });
    void client.invalidateQueries({
      queryKey: getGetExchangeRateHistoryQueryKey(),
    });
  };

  const callbacks: Pick<
    ExchangeRatesSettingsContentProps,
    | "onRefresh"
    | "onSave"
    | "onRotateToken"
    | "onRevokeToken"
    | "onDismissToken"
    | "onRetryRates"
    | "onRetrySettings"
    | "onRetryHistory"
  > = {
    onRefresh: () => {
      setFeedback(null);
      refresh.mutate(undefined, {
        onSuccess: () => {
          invalidateRateData();
          setFeedback({ message: "TCMB bülteni yenilendi.", tone: "success" });
        },
        onError: (error) => {
          setFeedback({
            message: errorMessage(error, "Kur güncellenemedi."),
            tone: "error",
          });
        },
      });
    },
    onSave: (draft) => {
      setFeedback(null);
      updateSettings.mutate(
        {
          data: {
            autoUpdateEnabled: draft.autoUpdateEnabled,
            updateTime: draft.updateTime,
            defaultRateDirection: draft.defaultRateDirection as ExchangeRateDirection,
          },
        },
        {
          onSuccess: () => {
            void client.invalidateQueries({
              queryKey: getGetExchangeRateSettingsQueryKey(),
            });
            setFeedback({
              message: "Döviz ayarları kaydedildi.",
              tone: "success",
            });
          },
          onError: (error) => {
            setFeedback({
              message: errorMessage(error, "Döviz ayarları kaydedilemedi."),
              tone: "error",
            });
          },
        },
      );
    },
    onRotateToken: () => {
      if (
        settings.data?.hasCronToken &&
        !window.confirm(
          "Mevcut anahtar hemen geçersiz olur. Cron sağlayıcısındaki anahtarı da değiştirmeniz gerekir. Devam edilsin mi?",
        )
      ) {
        return;
      }
      setFeedback(null);
      rotateToken.mutate(undefined, {
        onSuccess: (result) => {
          setTokenOnce(result.token);
          void client.invalidateQueries({
            queryKey: getGetExchangeRateSettingsQueryKey(),
          });
          setFeedback({
            message: "Zamanlanmış görev anahtarı üretildi.",
            tone: "success",
          });
        },
        onError: (error) => {
          setFeedback({
            message: errorMessage(error, "Görev anahtarı üretilemedi."),
            tone: "error",
          });
        },
      });
    },
    onRevokeToken: () => {
      if (
        !window.confirm(
          "Bu işlem harici Cron isteğini durdurur. Uygulamanın ilk kullanımda yaptığı otomatik kontrol etkilenmez. Anahtar kaldırılsın mı?",
        )
      ) {
        return;
      }
      revokeToken.mutate(undefined, {
        onSuccess: () => {
          setTokenOnce(null);
          void client.invalidateQueries({
            queryKey: getGetExchangeRateSettingsQueryKey(),
          });
          setFeedback({
            message: "Harici Cron anahtarı kaldırıldı.",
            tone: "success",
          });
        },
        onError: (error) => {
          setFeedback({
            message: errorMessage(error, "Görev anahtarı kaldırılamadı."),
            tone: "error",
          });
        },
      });
    },
    onDismissToken: () => setTokenOnce(null),
    onRetryRates: () => void rates.refetch(),
    onRetrySettings: () => void settings.refetch(),
    onRetryHistory: () => void history.refetch(),
  };

  return (
    <ExchangeRatesSettingsContent
      rates={rates.data}
      ratesLoading={rates.isLoading}
      ratesError={rates.isError}
      ratesFetching={rates.isFetching}
      settings={settings.data}
      settingsLoading={settings.isLoading}
      settingsError={settings.isError}
      history={history.data}
      historyLoading={history.isLoading}
      historyError={history.isError}
      saving={updateSettings.isPending}
      refreshing={refresh.isPending}
      rotatingToken={rotateToken.isPending}
      revokingToken={revokeToken.isPending}
      tokenOnce={tokenOnce}
      feedback={feedback}
      {...callbacks}
    />
  );
}