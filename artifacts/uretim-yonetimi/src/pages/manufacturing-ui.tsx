import type { ReactNode } from "react";
import { AlertCircle, PackageOpen, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function ManufacturingHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-col justify-between gap-3 md:flex-row md:items-end">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[.16em] text-sky-700">
          {eyebrow}
        </p>
        <h1 className="mt-1 text-xl font-bold tracking-tight text-[#18324c]">
          {title}
        </h1>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
          {description}
        </p>
      </div>
      {action}
    </div>
  );
}

export function ManufacturingPanel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("legacy-panel overflow-hidden", className)}>
      {children}
    </section>
  );
}

export function PanelHeading({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
      <div>
        <h2 className="text-xs font-bold text-[#18324c]">{title}</h2>
        {detail ? (
          <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
            {detail}
          </p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

export function LoadingState({ label = "Veriler yükleniyor…" }: { label?: string }) {
  return (
    <div
      className="flex min-h-24 items-center justify-center gap-2 text-xs text-muted-foreground"
      data-testid="loading-manufacturing-data"
    >
      <RefreshCw className="size-3.5 animate-spin" />
      {label}
    </div>
  );
}

export function QueryError({
  onRetry,
  message = "Veriler alınamadı. Bağlantıyı kontrol edip tekrar deneyin.",
}: {
  onRetry: () => void;
  message?: string;
}) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800"
      data-testid="manufacturing-query-error"
    >
      <span className="flex items-center gap-2">
        <AlertCircle className="size-4 shrink-0" />
        {message}
      </span>
      <Button variant="outline" className="h-7 text-[10px]" onClick={onRetry} data-testid="button-retry-manufacturing">
        Tekrar dene
      </Button>
    </div>
  );
}

export function EmptyState({
  title,
  detail,
}: {
  title: string;
  detail: string;
}) {
  return (
    <div
      className="grid min-h-32 place-items-center p-5 text-center"
      data-testid="empty-manufacturing-data"
    >
      <div>
        <PackageOpen className="mx-auto size-6 text-slate-400" />
        <p className="mt-2 text-xs font-semibold text-[#18324c]">{title}</p>
        <p className="mt-1 max-w-md text-[10px] leading-4 text-muted-foreground">
          {detail}
        </p>
      </div>
    </div>
  );
}

export function formatQuantity(value: number, maximumFractionDigits = 3) {
  return new Intl.NumberFormat("tr-TR", { maximumFractionDigits }).format(value);
}

export function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

export function errorMessage(error: unknown) {
  const maybeData =
    error && typeof error === "object" && "data" in error
      ? (error as { data?: unknown }).data
      : undefined;
  if (
    maybeData &&
    typeof maybeData === "object" &&
    "error" in maybeData &&
    typeof (maybeData as { error?: unknown }).error === "string"
  ) {
    return (maybeData as { error: string }).error;
  }
  return error instanceof Error
    ? error.message
    : "İşlem sırasında bir hata oluştu.";
}