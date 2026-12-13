import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_PREFERENCES, type Preferences, type RecommendationPlan } from '@shared/recommendations';
import type { AppError } from '@shared/result';
import { call } from '../lib/api';
import { useScan } from '../scan/ScanContext';

interface PlanState {
  plan: RecommendationPlan | null;
  error: AppError | null;
  loading: boolean;
  reload: () => void;
}

/** Recomendações para a última análise. Recarrega quando uma nova análise termina ou as preferências mudam. */
export function usePlan(prefsVersion = 0): PlanState {
  const { scan, loaded } = useScan();
  const [plan, setPlan] = useState<RecommendationPlan | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!loaded) return;
    let alive = true;
    setLoading(true);
    void call('engine:plan').then((result) => {
      if (!alive) return;
      if (result.ok) {
        setPlan(result.data);
        setError(null);
      } else {
        setPlan(null);
        setError(result.error);
      }
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [loaded, scan?.id, prefsVersion, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { plan, error, loading, reload };
}

interface PrefsState {
  prefs: Preferences;
  loaded: boolean;
  saving: boolean;
  error: string | null;
  /** Aumenta a cada gravação bem-sucedida, para outras telas recarregarem o plano. */
  version: number;
  /** Aplica só o que mudou sobre o valor MAIS RECENTE, então duas escolhas seguidas não se sobrescrevem. */
  save: (patch: Partial<Preferences>) => Promise<void>;
}

/** Perfil (finalidade e jogo) e nível escolhidos. Cada mudança é gravada na hora. */
export function usePrefs(): PrefsState {
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const latest = useRef<Preferences>(DEFAULT_PREFERENCES);

  useEffect(() => {
    let alive = true;
    void call('prefs:get').then((result) => {
      if (!alive) return;
      if (result.ok) {
        latest.current = result.data;
        setPrefs(result.data);
      } else setError(result.error.message);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const save = useCallback(async (patch: Partial<Preferences>) => {
    const next: Preferences = { ...latest.current, ...patch };
    latest.current = next; // vale já para a próxima escolha, antes de a tela redesenhar
    setPrefs(next); // resposta imediata; se a gravação falhar, a tela volta ao valor salvo
    setSaving(true);
    setError(null);
    const result = await call('prefs:set', next);
    setSaving(false);
    if (result.ok) {
      setVersion((v) => v + 1);
      window.dispatchEvent(new Event('mago:prefs'));
    } else {
      setError(result.error.message);
      const current = await call('prefs:get');
      if (current.ok) {
        latest.current = current.data;
        setPrefs(current.data);
      }
    }
  }, []);

  return { prefs, loaded, saving, error, version, save };
}
