import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { RunRecord, StartExecutionInput } from '@shared/optimization';
import { call } from '../lib/api';

interface ExecContextValue {
  /** Execução em andamento, ou a última que terminou nesta sessão (até a pessoa dispensar). */
  run: RunRecord | null;
  running: boolean;
  error: string | null;
  cancelRequested: boolean;
  /** Aumenta quando uma execução termina, para as telas recarregarem o que dependia do estado do Windows. */
  finishedCount: number;
  start: (input: StartExecutionInput) => Promise<RunRecord | null>;
  cancel: () => Promise<void>;
  dismiss: () => void;
}

const ExecContext = createContext<ExecContextValue | null>(null);

/**
 * Guarda o andamento da execução para todas as páginas do app logado. Fica acima das rotas, então uma
 * execução em andamento continua aparecendo se a pessoa trocar de página.
 */
export function ExecProvider({ children }: { children: ReactNode }) {
  const [run, setRun] = useState<RunRecord | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelRequested, setCancelRequested] = useState(false);
  const [finishedCount, setFinishedCount] = useState(0);
  const startingRef = useRef(false);

  useEffect(() => {
    let alive = true;
    // Se a tela foi recarregada no meio de uma execução, volta a mostrá-la.
    void call('exec:status').then((result) => {
      if (alive && result.ok && result.data) setRun(result.data);
    });
    const unsubscribe = window.mago?.on('exec:progress', (next) => setRun(next));
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, []);

  const start = useCallback(async (input: StartExecutionInput) => {
    if (startingRef.current) return null;
    startingRef.current = true;
    setStarting(true);
    setError(null);
    setCancelRequested(false);
    setRun(null);
    const result = await call('exec:start', input);
    startingRef.current = false;
    setStarting(false);
    setFinishedCount((n) => n + 1);
    if (result.ok) {
      setRun(result.data);
      return result.data;
    }
    setError(result.error.message);
    return null;
  }, []);

  const cancel = useCallback(async () => {
    setCancelRequested(true);
    await call('exec:cancel');
  }, []);

  const dismiss = useCallback(() => {
    setRun((current) => (current?.status === 'running' ? current : null));
    setError(null);
    setCancelRequested(false);
  }, []);

  const running = starting || run?.status === 'running';
  const value = useMemo(
    () => ({ run, running, error, cancelRequested, finishedCount, start, cancel, dismiss }),
    [run, running, error, cancelRequested, finishedCount, start, cancel, dismiss]
  );
  return <ExecContext.Provider value={value}>{children}</ExecContext.Provider>;
}

export function useExec(): ExecContextValue {
  const ctx = useContext(ExecContext);
  if (!ctx) throw new Error('useExec precisa estar dentro de <ExecProvider>.');
  return ctx;
}
