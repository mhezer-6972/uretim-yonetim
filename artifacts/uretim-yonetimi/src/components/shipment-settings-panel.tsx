import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetShipmentParametersQueryKey,
  useGetAccounts,
  useGetShipmentParameters,
  useUpdateShipmentParameters,
  type Account,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";

function accountLabel(account: Account) {
  return account.code ? `${account.code} · ${account.name}` : account.name;
}

export function ShipmentSettingsPanel() {
  const queryClient = useQueryClient();
  const settingsQuery = useGetShipmentParameters();
  const accountsQuery = useGetAccounts({ type: "customer" });
  const updateParameters = useUpdateShipmentParameters();
  const accounts = useMemo(
    () => (accountsQuery.data ?? []).filter((account) => account.active && account.type === "customer"),
    [accountsQuery.data],
  );
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [search, setSearch] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!settingsQuery.data || dirty) return;
    setSelectedAccountId(settingsQuery.data.defaultCustomerAccountId ?? "");
  }, [dirty, settingsQuery.data]);

  const selectedAccount = accounts.find((account) => account.id === selectedAccountId);
  const inputValue = listOpen
    ? search
    : selectedAccount
      ? accountLabel(selectedAccount)
      : selectedAccountId
        ? "Kayıtlı cari etkin değil veya bulunamadı"
        : "";
  const normalizedSearch = search.trim().toLocaleLowerCase("tr-TR");
  const filteredAccounts = accounts
    .filter((account) => {
      const searchable = `${account.code ?? ""} ${account.name}`.toLocaleLowerCase("tr-TR");
      return !normalizedSearch || searchable.includes(normalizedSearch);
    })
    .slice(0, 40);

  const selectAccount = (account: Account) => {
    setSelectedAccountId(account.id);
    setDirty(true);
    setSaved(false);
    setSearch("");
    setListOpen(false);
  };

  const save = () => {
    updateParameters.mutate(
      { data: { defaultCustomerAccountId: selectedAccountId || null } },
      {
        onSuccess: (settings) => {
          queryClient.setQueryData(getGetShipmentParametersQueryKey(), settings);
          setSelectedAccountId(settings.defaultCustomerAccountId ?? "");
          setDirty(false);
          setSaved(true);
        },
      },
    );
  };

  return (
    <section className="max-w-3xl overflow-hidden rounded-lg border border-border bg-white" data-testid="panel-shipment-parameters">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-xs font-bold text-[#18324c]">Sevk Parametreleri</h2>
        <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
          Koli barkodundan oluşturulan satış irsaliyelerinde otomatik seçilir.
        </p>
      </div>

      <div className="space-y-2 p-4">
        <label htmlFor="shipment-default-customer" className="control-label">
          VARSAYILAN CARİ
        </label>

        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            id="shipment-default-customer"
            type="search"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={listOpen}
            aria-controls="shipment-default-customer-options"
            autoComplete="off"
            value={inputValue}
            placeholder={accountsQuery.isLoading ? "Cariler yükleniyor…" : "Cari kodu veya adı yazın…"}
            disabled={settingsQuery.isLoading || accountsQuery.isLoading || updateParameters.isPending}
            onFocus={() => {
              setSearch("");
              setListOpen(true);
            }}
            onBlur={() => setListOpen(false)}
            onChange={(event) => {
              setSearch(event.target.value);
              setListOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") setListOpen(false);
              if (event.key === "Enter" && listOpen && filteredAccounts[0]) {
                event.preventDefault();
                selectAccount(filteredAccounts[0]);
              }
            }}
            className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-9 text-xs outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-100 disabled:opacity-60"
            data-testid="input-shipment-default-customer"
          />
          {selectedAccountId ? (
            <button
              type="button"
              aria-label="Varsayılan cariyi temizle"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setSelectedAccountId("");
                setSearch("");
                setDirty(true);
                setSaved(false);
              }}
              className="absolute right-8 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              data-testid="button-clear-shipment-default-customer"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />

          {listOpen ? (
            <div
              id="shipment-default-customer-options"
              role="listbox"
              aria-label="Aktif müşteri carileri"
              className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-slate-200 bg-white py-1 shadow-lg"
              data-testid="list-shipment-default-customer-options"
            >
              {accountsQuery.isError ? (
                <p className="px-3 py-2 text-xs text-red-700">Cari listesi yüklenemedi.</p>
              ) : filteredAccounts.length ? filteredAccounts.map((account) => (
                <button
                  key={account.id}
                  type="button"
                  role="option"
                  aria-selected={selectedAccountId === account.id}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => selectAccount(account)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs hover:bg-sky-50 focus:bg-sky-50 focus:outline-none"
                  data-testid={`option-shipment-default-customer-${account.id}`}
                >
                  <span className="min-w-0 truncate text-[#18324c]">{accountLabel(account)}</span>
                  {selectedAccountId === account.id ? <Check className="size-3.5 shrink-0 text-sky-700" /> : null}
                </button>
              )) : (
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  {accountsQuery.isLoading ? "Cariler yükleniyor…" : "Eşleşen aktif müşteri carisi bulunamadı."}
                </p>
              )}
            </div>
          ) : null}
        </div>

        <p className="text-[10px] leading-4 text-muted-foreground">Yükleme ekranında değiştirilebilir.</p>
        {settingsQuery.isError ? (
          <div className="flex items-center gap-2 text-xs text-red-700" role="alert" data-testid="error-shipment-parameters">
            <span>Ayar yüklenemedi.</span>
            <button type="button" className="font-semibold underline" onClick={() => void settingsQuery.refetch()}>Tekrar dene</button>
          </div>
        ) : null}
        {accountsQuery.isError ? (
          <p className="text-xs text-red-700" role="alert" data-testid="error-shipment-parameter-accounts">
            Cari listesi yüklenemedi. Bağlantıyı kontrol edip tekrar deneyin.
          </p>
        ) : null}
        {updateParameters.isError ? (
          <p className="text-xs text-red-700" role="alert" data-testid="error-save-shipment-parameters">
            Varsayılan cari kaydedilemedi. Seçiminizi kontrol edip tekrar deneyin.
          </p>
        ) : null}
        {saved ? (
          <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700" role="status" data-testid="status-shipment-parameters-saved">
            <Check className="size-3.5" /> Varsayılan cari kaydedildi.
          </p>
        ) : null}

        <Button
          type="button"
          className="mt-1"
          onClick={save}
          disabled={!dirty || settingsQuery.isLoading || accountsQuery.isLoading || accountsQuery.isError || settingsQuery.isError || updateParameters.isPending}
          data-testid="button-save-shipment-parameters"
        >
          {updateParameters.isPending ? "Kaydediliyor…" : "Kaydet"}
        </Button>
      </div>
    </section>
  );
}
