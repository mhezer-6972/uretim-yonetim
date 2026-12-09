import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { getCachedCompanyLogoUrl, rememberCompanyLogoUrl } from '@/lib/company-branding-logo-cache';

export function Brand({
  brandName = 'Üretim Yönetimi',
  logoUrl,
  light = false,
  compact = false,
}: {
  brandName?: string;
  logoUrl?: string | null;
  light?: boolean;
  compact?: boolean;
}) {
  const [cachedLogoUrl, setCachedLogoUrl] = useState(getCachedCompanyLogoUrl);
  useEffect(() => {
    if (logoUrl === undefined) return;
    rememberCompanyLogoUrl(logoUrl);
    setCachedLogoUrl(logoUrl);
  }, [logoUrl]);
  const initial = brandName.trim().charAt(0).toLocaleUpperCase('tr-TR') || 'Ü';
  const visibleLogoUrl = logoUrl === undefined ? cachedLogoUrl : logoUrl;
  return (
    <Link href="/" className="flex items-center gap-3" data-testid="link-brand">
      <span className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-sky-400 font-serif text-lg font-bold text-[#10233D]">
        <span aria-hidden="true">{initial}</span>
        {visibleLogoUrl ? <img
          src={visibleLogoUrl}
          alt=""
          className="absolute inset-0 size-full rounded-lg bg-white p-1 object-contain"
          onError={(event) => { event.currentTarget.style.display = 'none'; }}
        /> : null}
      </span>
      <span className={`${compact ? 'sr-only' : 'min-w-0 max-w-[145px] truncate'} text-[13px] font-semibold tracking-normal ${light ? 'text-white' : 'text-[#10233D]'}`}>
        {brandName}
      </span>
    </Link>
  );
}

export function Monogram({ name = 'RY' }: { name?: string }) {
  return <span className="grid size-9 place-items-center rounded-full bg-sky-100 text-xs font-bold text-sky-800" data-testid="avatar-user">{name}</span>;
}