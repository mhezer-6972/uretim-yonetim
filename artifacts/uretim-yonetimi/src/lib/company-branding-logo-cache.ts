const logoStorageKey = 'company-branding.logo-url.v1';
const nameStorageKey = 'company-branding.display-name.v1';

type LogoStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function getBrowserStorage(): LogoStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function getCachedCompanyLogoUrl(storage?: Pick<LogoStorage, 'getItem'>): string | null {
  try {
    return (storage ?? getBrowserStorage())?.getItem(logoStorageKey) ?? null;
  } catch {
    return null;
  }
}

export function getCachedCompanyDisplayName(storage?: Pick<LogoStorage, 'getItem'>): string | null {
  try {
    return (storage ?? getBrowserStorage())?.getItem(nameStorageKey) ?? null;
  } catch {
    return null;
  }
}

export function rememberCompanyLogoUrl(logoUrl: string | null | undefined, storage?: LogoStorage): void {
  if (logoUrl === undefined) return;
  try {
    const target = storage ?? getBrowserStorage();
    if (!target) return;
    if (logoUrl) target.setItem(logoStorageKey, logoUrl);
    else target.removeItem(logoStorageKey);
  } catch {
    // The cached logo is only a convenience for the signed-out landing page.
  }
}

export function rememberCompanyDisplayName(displayName: string | null | undefined, storage?: LogoStorage): void {
  if (displayName === undefined) return;
  try {
    const target = storage ?? getBrowserStorage();
    if (!target) return;
    if (displayName?.trim()) target.setItem(nameStorageKey, displayName.trim());
    else target.removeItem(nameStorageKey);
  } catch {
    // The cached name is only a convenience for the signed-out landing page.
  }
}