import { useCallback, useEffect, useState } from 'react';
import type { NetworkLogEntry, NetworkState } from '@shared/network';
import { call } from '../lib/api';

export interface NetworkView {
  state: NetworkState | null;
  log: NetworkLogEntry[];
  error: string | null;
  busy: boolean;
  /** Liga ou desliga uma permissão de rede (só por ação da pessoa): as fontes oficiais de notas e/ou as ferramentas da Microsoft. */
  set: (change: { enabled?: boolean; tools?: boolean }) => Promise<boolean>;
  reloadLog: () => Promise<void>;
}

/** O estado da permissão de consultar a internet e o registro das consultas desta sessão. */
export function useNetwork(): NetworkView {
  const [state, setState] = useState<NetworkState | null>(null);
  const [log, setLog] = useState<NetworkLogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reloadLog = useCallback(async () => {
    const result = await call('network:log');
    if (result.ok) setLog(result.data);
  }, []);

  useEffect(() => {
    let alive = true;
    void call('network:get').then((result) => {
      if (!alive) return;
      if (result.ok) setState(result.data);
      else setError(result.error.message);
    });
    void reloadLog();
    return () => {
      alive = false;
    };
  }, [reloadLog]);

  const set = useCallback(
    async (change: { enabled?: boolean; tools?: boolean }) => {
      setBusy(true);
      setError(null);
      const result = await call('network:set', change);
      setBusy(false);
      if (result.ok) {
        setState(result.data);
        void reloadLog();
        return true;
      }
      setError(result.error.message);
      return false;
    },
    [reloadLog]
  );

  return { state, log, error, busy, set, reloadLog };
}
