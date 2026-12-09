export type DatabaseEnvironment = "test" | "live";
const storageKey = "production:database-environment";
const actorKey = "production:database-actor";
const branchContextStorageKey = "production:branch-context";
const localDualDatabaseEnabled = import.meta.env?.VITE_LOCAL_DUAL_DATABASE === "true";
let pendingWrites = 0;
let switching = false;
let observedEnvironment: DatabaseEnvironment | null = null;

export function displayedDatabaseEnvironment(): DatabaseEnvironment {
  return selectedDatabaseEnvironment() ?? observedEnvironment ?? (import.meta.env?.DEV === false ? "live" : "test");
}

export function selectedDatabaseEnvironment(): DatabaseEnvironment | null {
  if (typeof sessionStorage === "undefined") return null;
  const value = sessionStorage.getItem(storageKey);
  return value === "test" || value === "live" ? value : null;
}

export function gmailOAuthReturnDatabaseEnvironment(
  search: string,
): DatabaseEnvironment | null {
  const outcome = new URLSearchParams(search).get("gmailConnection");
  return ["connected", "cancelled", "reauthorization_required", "error"].includes(
    outcome ?? "",
  )
    ? "live"
    : null;
}

export function installDatabaseFetch() {
  const oauthReturnEnvironment = gmailOAuthReturnDatabaseEnvironment(
    window.location.search,
  );
  if (localDualDatabaseEnabled && oauthReturnEnvironment) {
    // Gmail OAuth is a Live-only operation. Restore Live before React starts
    // issuing organization/context requests after the external redirect.
    sessionStorage.setItem(storageKey, oauthReturnEnvironment);
  }
  if (
    import.meta.env.DEV &&
    !localDualDatabaseEnabled &&
    selectedDatabaseEnvironment() === "live"
  ) {
    clearDatabaseEnvironment();
  }
  if (import.meta.env.DEV && localDualDatabaseEnabled && !selectedDatabaseEnvironment()) {
    sessionStorage.setItem(storageKey, "test");
  }
  const original = window.fetch.bind(window);
  window.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    const prefix = import.meta.env.BASE_URL.replace(/\/$/, "") + "/api/";
    if (url.origin !== window.location.origin || !url.pathname.startsWith(prefix)) {
      return original(input, options);
    }
    if (switching) throw new Error("Veritabanı ortamı değiştiriliyor; sayfanın yenilenmesini bekleyin.");
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(options?.headers).forEach((value, key) => headers.set(key, value));
    const selected = selectedDatabaseEnvironment();
    if (selected) headers.set("X-Database-Environment", selected);
    const routePath = url.pathname.slice(prefix.length).replace(/\/+$/, "");
    const selectedBranchId = selectedProductionBranchId();
    if (
      selectedBranchId &&
      routePath !== "branches" &&
      routePath !== "organization/context"
    ) {
      headers.set("X-Production-Branch-Id", selectedBranchId);
    }
    const method = (options?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const writing = !["GET", "HEAD", "OPTIONS"].includes(method);
    if (writing) pendingWrites++;
    try {
      const response = await original(input, { ...options, headers });
      const observed = response.headers.get("X-Database-Environment");
      if ((observed === "test" || observed === "live") && observed !== observedEnvironment) {
        observedEnvironment = observed;
        window.dispatchEvent(new Event("production:database-observed"));
      }
      return response;
    }
    finally { if (writing) pendingWrites--; }
  };
}

export function switchDatabaseEnvironment(environment: DatabaseEnvironment) {
  if (pendingWrites) throw new Error("Devam eden kayıt işleminin tamamlanmasını bekleyin.");
  switching = true;
  sessionStorage.setItem(storageKey, environment);
  sessionStorage.removeItem(branchContextStorageKey);
  // Reload disposes every query cache, form, detail ID, and in-flight GET. Do
  // not retain an old record URL or browser draft across environments.
  for (const storage of [localStorage, sessionStorage]) {
    for (let index = storage.length - 1; index >= 0; index--) {
      const key = storage.key(index);
      if (key && key !== storageKey && /company-branding|company-logo|company-display/i.test(key)) storage.removeItem(key);
    }
  }
  window.location.assign(`${import.meta.env.BASE_URL}dashboard`);
}

export function clearDatabaseEnvironment() {
  sessionStorage.removeItem(storageKey);
  sessionStorage.removeItem(actorKey);
  sessionStorage.removeItem(branchContextStorageKey);
  observedEnvironment = null;
}

export function selectedProductionBranchId(): string | null {
  if (typeof sessionStorage === "undefined") return null;
  return sessionStorage.getItem(branchContextStorageKey);
}

export function switchProductionBranch(branchId: string | null) {
  if (pendingWrites) throw new Error("Devam eden kayıt işleminin tamamlanmasını bekleyin.");
  if (branchId) sessionStorage.setItem(branchContextStorageKey, branchId);
  else sessionStorage.removeItem(branchContextStorageKey);
  switching = true;
  window.location.assign(`${import.meta.env.BASE_URL}dashboard`);
}

export function clearProductionBranchContext() {
  sessionStorage.removeItem(branchContextStorageKey);
}

export function bindDatabaseEnvironmentToUser(userId: string) {
  const previousActor = sessionStorage.getItem(actorKey);
  if (previousActor && previousActor !== userId) clearDatabaseEnvironment();
  sessionStorage.setItem(actorKey, userId);
}
