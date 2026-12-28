'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';

const DueContext = createContext<{ due: number; setDue: (due: number) => void } | null>(null);
const noop = () => {};

export function DueProvider({ base, children }: { base: { due: number }; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  useEffect(() => { pathnameRef.current = pathname; }, [pathname]);
  const [override, setOverride] = useState<{ base: { due: number }; value: number } | null>(null);
  const baseRef = useRef(base);
  const overrideRef = useRef(override);
  const prevPath = useRef(pathname);
  useEffect(() => { baseRef.current = base; }, [base]);
  useEffect(() => { overrideRef.current = override; }, [override]);

  const setDue = useCallback((due: number) => {
    const next = { base: baseRef.current, value: due };
    overrideRef.current = next;
    setOverride(next);
    if (pathnameRef.current !== '/review') router.refresh();
  }, [router]);

  useEffect(() => {
    const changed = prevPath.current !== pathname;
    prevPath.current = pathname;
    if (!changed || pathname === '/review') return;
    if (overrideRef.current && overrideRef.current.base === baseRef.current) router.refresh();
  }, [pathname, router]);

  const active = override && override.base === base;
  const due = active ? override.value : base.due;
  return <DueContext.Provider value={{ due, setDue }}>{children}</DueContext.Provider>;
}

export function useDue(): number {
  return useContext(DueContext)?.due ?? 0;
}

export function useSetDue(): (due: number) => void {
  return useContext(DueContext)?.setDue ?? noop;
}
