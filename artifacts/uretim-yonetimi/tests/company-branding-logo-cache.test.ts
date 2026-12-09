import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getCachedCompanyDisplayName,
  getCachedCompanyLogoUrl,
  rememberCompanyDisplayName,
  rememberCompanyLogoUrl,
} from '../src/lib/company-branding-logo-cache.ts';

function createStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

test('company logo URL remains available after the signed-in brand component unmounts', () => {
  const storage = createStorage();
  rememberCompanyLogoUrl('/api/settings/branding/logo?v=2026-10-05', storage);

  assert.equal(getCachedCompanyLogoUrl(storage), '/api/settings/branding/logo?v=2026-10-05');
});

test('removing a saved logo clears the signed-out logo fallback', () => {
  const storage = createStorage();
  rememberCompanyLogoUrl('/api/settings/branding/logo?v=2026-10-05', storage);
  rememberCompanyLogoUrl(null, storage);

  assert.equal(getCachedCompanyLogoUrl(storage), null);
});

test('undefined branding does not erase the cached logo while account branding is loading', () => {
  const storage = createStorage();
  rememberCompanyLogoUrl('/api/settings/branding/logo?v=2026-10-05', storage);
  rememberCompanyLogoUrl(undefined, storage);

  assert.equal(getCachedCompanyLogoUrl(storage), '/api/settings/branding/logo?v=2026-10-05');
});

test('company display name is available to the signed-out landing page', () => {
  const storage = createStorage();
  rememberCompanyDisplayName('Kuzey Gıda', storage);

  assert.equal(getCachedCompanyDisplayName(storage), 'Kuzey Gıda');
});

test('clearing the company display name removes its signed-out fallback', () => {
  const storage = createStorage();
  rememberCompanyDisplayName('Kuzey Gıda', storage);
  rememberCompanyDisplayName(null, storage);

  assert.equal(getCachedCompanyDisplayName(storage), null);
});