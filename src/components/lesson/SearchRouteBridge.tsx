'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { isValidSearchToken, readReturnContext, setActiveReturnToken } from '@/components/search/returnContext';

/** Minimal client bridge when the lesson source disappeared but a valid search return token may exist. */
export function SearchRouteBridge({ sourceId, cardId, token }: { sourceId: string; cardId: string; token: string }) {
  const router = useRouter();
  useEffect(() => {
    if (isValidSearchToken(token)) {
      const context = readReturnContext(token);
      if (context && context.targetSourceId === sourceId && context.targetCardId === cardId) {
        setActiveReturnToken(token);
        router.replace('/library');
        return;
      }
    }
    router.replace(`/lesson/${encodeURIComponent(sourceId)}`);
  }, [router, sourceId, cardId, token]);
  return null;
}
