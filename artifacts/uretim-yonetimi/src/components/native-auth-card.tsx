import type { ReactNode } from 'react';
import { Brand } from '@/components/brand';

// Native verification/recovery screens share the custom login screen's header.
export const nativeAuthAppearance = {
  elements: {
    rootBox: '!w-full',
    cardBox: '!w-full !max-w-full !shadow-none !rounded-none',
    logoBox: '!hidden',
    logoImage: '!hidden',
  },
};

export function NativeAuthCard({ children }: { children: ReactNode }) {
  return (
    <section className="w-full max-w-[440px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
      <div className="flex justify-center px-6 pt-6 md:px-8 md:pt-8"><Brand /></div>
      {children}
    </section>
  );
}
