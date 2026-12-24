import { useEffect, useState } from 'react';
import { apiBlob } from '../lib/api';
import { attachmentContentPath } from '../lib/chat-api';

export function useAuthedBlob(attachmentUrl: string | null, variant: 'original' | 'thumbnail'): { href: string | null; error: boolean } {
  const [href, setHref] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    setHref(null);
    setError(false);
    if (!attachmentUrl) return;

    (async () => {
      try {
        const blob = await apiBlob(attachmentContentPath(attachmentUrl, variant));
        if (!alive) return;
        objectUrl = URL.createObjectURL(blob);
        setHref(objectUrl);
      } catch {
        if (alive) setError(true);
      }
    })();

    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachmentUrl, variant]);

  return { href, error };
}

export async function openAttachmentOriginal(attachmentUrl: string): Promise<void> {
  const blob = await apiBlob(attachmentContentPath(attachmentUrl, 'original'));
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
