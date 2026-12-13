import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ScanProgress, ScanResult, ScanStepId } from '@shared/scan';
import { call } from '../lib/api';

type StepMap = Partial<Record<ScanStepId | 'saving', ScanProgress>>;

interface ScanContextValue {
  /** Última análise salva (ou a que acabou de terminar). */
  scan: ScanResult | null;
  /** false enquanto a última análise ainda está sendo carregada do banco. */
  loaded: boolean;
  running: boolean;
  steps: StepMap;
  progress: number;
  error: string | null;
  cancelled: boolean;
  start: () => Promise<boolean>;
  cancel: () => Promise<void>;
}

const ScanContext = createContext<ScanContextValue | null>(null);

/**
 * Guarda a análise e o andamento para todas as páginas do app logado. Fica acima das rotas, então
 * uma análise em andamento continua aparecendo se o usuário trocar de página.
 */
export function ScanProvider({ children }: { children: ReactNode }) {
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<StepMap>({});
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const runningRef = useRef(false);

  useEffect(() => {
    let alive = true;
    void call('scan:latest').then((result) => {
      if (!alive) return;
      if (result.ok) setScan(result.data);
      setLoaded(true);
    });
    const unsubscribe = window.mago?.on('scan:progress', (p) => {
      if (!runningRef.current) return;
      setSteps((prev) => ({ ...prev, [p.step]: p }));
      setProgress((prev) => Math.max(prev, p.progress));
    });
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, []);

  const start = useCallback(async () => {
    if (runningRef.current) return false;
    runningRef.current = true;
    setRunning(true);
    setSteps({});
    setProgress(0);
    setError(null);
    setCancelled(false);
    const result = await call('scan:start');
    runningRef.current = false;
    setRunning(false);
    if (result.ok) {
      setScan(result.data);
      setProgress(1);
      return true;
    }
    if (result.error.code === 'CANCELLED') setCancelled(true);
    else setError(result.error.message);
    return false;
  }, []);

  const cancel = useCallback(async () => {
    await call('scan:cancel');
  }, []);

  const value = useMemo(
    () => ({ scan, loaded, running, steps, progress, error, cancelled, start, cancel }),
    [scan, loaded, running, steps, progress, error, cancelled, start, cancel]
  );
  return <ScanContext.Provider value={value}>{children}</ScanContext.Provider>;
}

export function useScan(): ScanContextValue {
  const ctx = useContext(ScanContext);
  if (!ctx) throw new Error('useScan precisa estar dentro de <ScanProvider>.');
  return ctx;
}
