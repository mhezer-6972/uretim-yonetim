import { useAuth } from '@clerk/react';
import { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';

async function photoRequest(path: string, getToken: () => Promise<string | null>, init?: RequestInit) {
  const token = await getToken();
  if (!token) throw new Error('Fotoğraf işlemi için oturum açmanız gerekiyor.');
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: { ...init?.headers, Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error || `Fotoğraf işlemi tamamlanamadı (${response.status}).`);
  }
  return response;
}

export function useStockPhotoActions() {
  const { getToken } = useAuth();
  return {
    upload: async (cardId: string, file: File) => {
      const base = `/stock-cards/${cardId}/photo`;
      const response = await photoRequest(`${base}/upload-url`, getToken, { method: 'POST' });
      const { uploadURL, objectPath } = await response.json() as { uploadURL: string; objectPath: string };
      const upload = await fetch(uploadURL, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
      if (!upload.ok) throw new Error(`Fotoğraf yüklenemedi (${upload.status}).`);
      await photoRequest(base, getToken, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ objectPath }),
      });
    },
    remove: async (cardId: string) => {
      await photoRequest(`/stock-cards/${cardId}/photo`, getToken, { method: 'DELETE' });
    },
  };
}

export function StockPhoto({ cardId, photoPath, name, className = '' }: { cardId: string; photoPath: string | null; name: string; className?: string }) {
  const { getToken } = useAuth();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!photoPath) { setUrl(null); return; }
    let active = true;
    let objectUrl: string | null = null;
    setUrl(null);
    void photoRequest(`/stock-cards/${cardId}/photo`, getToken).then(response => response.blob()).then(blob => {
      objectUrl = URL.createObjectURL(blob);
      if (active) setUrl(objectUrl);
      else URL.revokeObjectURL(objectUrl);
    }).catch(() => { if (active) setUrl(null); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [cardId, photoPath, getToken]);
  return url
    ? <img src={url} alt={`${name} fotoğrafı`} className={`object-cover ${className}`} />
    : <span aria-label={photoPath ? `${name} fotoğrafı yükleniyor veya görüntülenemiyor` : 'Fotoğraf yok'} className={`flex items-center justify-center bg-[#edf3f6] text-[#8ba4b4] ${className}`}><ImageIcon className="size-5" /></span>;
}