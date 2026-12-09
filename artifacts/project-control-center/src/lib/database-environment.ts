export type DatabaseEnvironment = "test" | "live";
const environmentKey = "production:database-environment";
const actorKey = "production:database-actor";
const branchKey = "production:branch-context";
const localDualDatabaseEnabled = import.meta.env?.VITE_LOCAL_DUAL_DATABASE === "true";
let writes = 0;
let switching = false;

export function selectedDatabaseEnvironment(): DatabaseEnvironment | null {
  const value = sessionStorage.getItem(environmentKey);
  return value === "test" || value === "live" ? value : null;
}
export function selectedProductionBranchId() { return sessionStorage.getItem(branchKey); }
export function clearProductionBranchContext() { sessionStorage.removeItem(branchKey); }
export function switchProductionBranch(branchId: string | null) {
  if (writes) throw new Error("Devam eden kayıt işleminin tamamlanmasını bekleyin.");
  if (branchId) sessionStorage.setItem(branchKey, branchId); else clearProductionBranchContext();
  switching = true;
  window.location.assign(import.meta.env.BASE_URL);
}
export function bindDatabaseEnvironmentToUser(userId: string) {
  const previous = sessionStorage.getItem(actorKey);
  if (previous && previous !== userId) {
    sessionStorage.removeItem(environmentKey);
    sessionStorage.removeItem(branchKey);
  }
  sessionStorage.setItem(actorKey, userId);
}
export function switchDatabaseEnvironment(environment: DatabaseEnvironment) {
  if (writes) throw new Error("Devam eden kayıt işleminin tamamlanmasını bekleyin.");
  switching = true;
  sessionStorage.setItem(environmentKey, environment);
  clearProductionBranchContext();
  window.location.assign(import.meta.env.BASE_URL);
}
export function installDatabaseFetch() {
  if (import.meta.env.DEV && !localDualDatabaseEnabled && selectedDatabaseEnvironment() === "live") {
    sessionStorage.removeItem(environmentKey);
    sessionStorage.removeItem(actorKey);
    clearProductionBranchContext();
  }
  if (import.meta.env.DEV && localDualDatabaseEnabled && !selectedDatabaseEnvironment()) sessionStorage.setItem(environmentKey, "test");
  const original = window.fetch.bind(window);
  window.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    const prefix = "/api/";
    if (url.origin !== window.location.origin || !url.pathname.startsWith(prefix)) return original(input, options);
    if (switching) throw new Error("Veritabanı ortamı değiştiriliyor; sayfanın yenilenmesini bekleyin.");
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(options?.headers).forEach((value, key) => headers.set(key, value));
    const environment = selectedDatabaseEnvironment();
    if (environment) headers.set("X-Database-Environment", environment);
    const route = url.pathname.slice(prefix.length).replace(/\/+$/, "");
    const branch = selectedProductionBranchId();
    if (branch && route !== "branches" && route !== "organization/context") headers.set("X-Production-Branch-Id", branch);
    const method = (options?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const writing = !["GET", "HEAD", "OPTIONS"].includes(method);
    if (writing) writes++;
    try { return await original(input, { ...options, headers }); } finally { if (writing) writes--; }
  };
}
