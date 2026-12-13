import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import { call } from '../lib/api';

interface OnboardingValue {
  /** 'loading' enquanto o processo principal ainda não respondeu para a conta atual. */
  status: 'loading' | 'ready';
  /** A apresentação inicial já foi concluída (ou pulada) nesta conta? */
  done: boolean;
  /** Marca a apresentação como concluída. `skipped` diz se a pessoa a pulou. */
  finish: (skipped: boolean) => Promise<boolean>;
}

const OnboardingContext = createContext<OnboardingValue | null>(null);

/**
 * Sabe se a conta atual já viu a apresentação inicial, para as rotas do app decidirem se mandam a pessoa para ela. Se o processo
 * principal não responder, o app trata como "já vista": uma falha de leitura nunca deve trancar a pessoa fora do app.
 */
export function OnboardingProvider({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  const userId = state.status === 'authed' ? state.user.id : null;
  const [status, setStatus] = useState<'loading' | 'ready'>('loading');
  const [done, setDone] = useState(true);

  useEffect(() => {
    setStatus('loading');
    if (userId === null) return;
    let alive = true;
    void call('onboarding:get').then((result) => {
      if (!alive) return;
      setDone(result.ok ? result.data.done : true);
      setStatus('ready');
    });
    return () => {
      alive = false;
    };
  }, [userId]);

  const finish = useCallback(async (skipped: boolean) => {
    const result = await call('onboarding:finish', { skipped });
    if (result.ok) setDone(true);
    return result.ok;
  }, []);

  const value = useMemo(() => ({ status, done, finish }), [status, done, finish]);
  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export function useOnboarding(): OnboardingValue {
  const ctx = useContext(OnboardingContext);
  if (!ctx) throw new Error('useOnboarding precisa estar dentro de <OnboardingProvider>.');
  return ctx;
}
