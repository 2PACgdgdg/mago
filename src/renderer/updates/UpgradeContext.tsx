import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { UpgradePreview, UpgradeRun } from '@shared/updates';
import { call } from '../lib/api';

interface UpgradeContextValue {
  /** A atualização em andamento ou, se não há, o resultado da última (guardado na conta). */
  run: UpgradeRun | null;
  running: boolean;
  /** A lista que a pessoa está vendo para confirmar (null = nenhuma confirmação aberta). */
  preview: UpgradePreview | null;
  previewing: boolean;
  starting: boolean;
  error: string | null;
  /** Passo 1: lista o que o winget atualizaria (não instala nada). Com `packageId`, só aquele programa (o ▶ da linha). Devolve a lista quando há o que confirmar. */
  openPreview: (packageId?: string) => Promise<UpgradePreview | null>;
  closePreview: () => void;
  /** Passo 2: depois da confirmação, roda o winget. */
  start: (acceptPackageAgreements: boolean) => Promise<boolean>;
  dismissError: () => void;
}

const UpgradeContext = createContext<UpgradeContextValue | null>(null);

/** Um estado mais novo nunca é trocado por outro mais velho (o evento e a resposta do início podem chegar fora de ordem). */
function newer(current: UpgradeRun | null, next: UpgradeRun): UpgradeRun {
  if (current && current.id === next.id && current.status !== 'running' && next.status === 'running') return current;
  return next;
}

/**
 * Guarda o andamento da atualização de programas para todas as páginas do app logado. Fica acima das rotas: trocar de página no
 * meio da atualização não esconde o andamento.
 */
export function UpgradeProvider({ children }: { children: ReactNode }) {
  const [run, setRun] = useState<UpgradeRun | null>(null);
  const [preview, setPreview] = useState<UpgradePreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    let alive = true;
    // Se a tela foi recarregada no meio da atualização, ou o app foi reaberto, volta a mostrar o que há.
    void call('updates:upgrade-status').then((result) => {
      if (alive && result.ok && result.data) setRun((current) => (current ? newer(current, result.data!) : result.data));
    });
    const unsubscribe = window.mago?.on('updates:upgrade-progress', (next) => setRun((current) => newer(current, next)));
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, []);

  const openPreview = useCallback(async (packageId?: string) => {
    if (busy.current) return null;
    busy.current = true;
    setPreviewing(true);
    setError(null);
    setPreview(null);
    const result = await call('updates:upgrade-preview', packageId === undefined ? undefined : { packageId });
    busy.current = false;
    setPreviewing(false);
    if (!result.ok) {
      setError(result.error.message);
      return null;
    }
    setPreview(result.data);
    if (result.data.unavailableReason !== null) return null;
    return result.data;
  }, []);

  const closePreview = useCallback(() => setPreview(null), []);

  const start = useCallback(
    async (acceptPackageAgreements: boolean) => {
      if (busy.current || !preview || preview.unavailableReason !== null) return false;
      busy.current = true;
      setStarting(true);
      setError(null);
      const result = await call('updates:upgrade-start', { previewId: preview.previewId, acceptPackageAgreements });
      busy.current = false;
      setStarting(false);
      setPreview(null);
      if (!result.ok) {
        setError(result.error.message);
        return false;
      }
      setRun((current) => newer(current, result.data));
      return true;
    },
    [preview]
  );

  const dismissError = useCallback(() => setError(null), []);

  const running = run?.status === 'running';
  const value = useMemo(
    () => ({ run, running, preview, previewing, starting, error, openPreview, closePreview, start, dismissError }),
    [run, running, preview, previewing, starting, error, openPreview, closePreview, start, dismissError]
  );
  return <UpgradeContext.Provider value={value}>{children}</UpgradeContext.Provider>;
}

export function useUpgrade(): UpgradeContextValue {
  const ctx = useContext(UpgradeContext);
  if (!ctx) throw new Error('useUpgrade precisa estar dentro de <UpgradeProvider>.');
  return ctx;
}
