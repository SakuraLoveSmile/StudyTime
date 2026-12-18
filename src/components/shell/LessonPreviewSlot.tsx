'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type PreviewLayout = 'side' | 'full';

export interface PreviewRegistration {
  scope: string;
  owner: string;
  layout: PreviewLayout;
  open: boolean;
}

interface PreviewSlotValue {
  scope: string;
  registration: PreviewRegistration | null;
  register: (registration: Omit<PreviewRegistration, 'scope'>) => void;
  unregister: (owner: string) => void;
  host: HTMLDivElement | null;
  setHost: (node: HTMLDivElement | null) => void;
}

const PreviewSlotContext = createContext<PreviewSlotValue | null>(null);

export function LessonPreviewProvider({ scope, children }: { scope: string; children: ReactNode }) {
  const [registration, setRegistration] = useState<PreviewRegistration | null>(null);
  const [host, setHostState] = useState<HTMLDivElement | null>(null);
  const register = useCallback((next: Omit<PreviewRegistration, 'scope'>) => {
    setRegistration((previous) => {
      const value: PreviewRegistration = { ...next, scope };
      if (
        previous
        && previous.scope === value.scope
        && previous.owner === value.owner
        && previous.layout === value.layout
        && previous.open === value.open
      ) return previous;
      return value;
    });
  }, [scope]);
  const unregister = useCallback((owner: string) => {
    setRegistration((previous) => (previous && previous.owner === owner ? null : previous));
  }, []);
  const setHost = useCallback((node: HTMLDivElement | null) => {
    setHostState((previous) => (previous === node ? previous : node));
  }, []);
  const value = useMemo<PreviewSlotValue>(
    () => ({ scope, registration, register, unregister, host, setHost }),
    [scope, registration, register, unregister, host, setHost],
  );
  return <PreviewSlotContext.Provider value={value}>{children}</PreviewSlotContext.Provider>;
}

export function usePreviewSlot(): PreviewSlotValue | null {
  return useContext(PreviewSlotContext);
}

/** Only the registration owned by the current pathname may drive root metadata or the host. */
export function activePreviewRegistration(slot: PreviewSlotValue | null): PreviewRegistration | null {
  if (!slot?.registration) return null;
  return slot.registration.scope === slot.scope ? slot.registration : null;
}
