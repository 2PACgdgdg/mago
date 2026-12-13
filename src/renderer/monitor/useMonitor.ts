import { useCallback, useEffect, useRef, useState } from 'react';
import type { MonitorSample, MonitorSourceNote, MonitorState, Reading } from '@shared/monitor';
import { call } from '../lib/api';

/** Quantas leituras cada gráfico guarda (2 min a cada 2 s). */
export const SERIES_LENGTH = 60;

export type SeriesMap = Record<string, number[]>;

const valueOf = (r: Reading): number | null => (r.ok ? r.value : null);

function push(map: SeriesMap, key: string, value: number | null): void {
  if (value === null) return;
  const list = map[key] ?? [];
  list.push(value);
  if (list.length > SERIES_LENGTH) list.splice(0, list.length - SERIES_LENGTH);
  map[key] = list;
}

/** Acrescenta uma leitura aos gráficos (cópia nova, para o React redesenhar). */
export function appendSeries(prev: SeriesMap, sample: MonitorSample): SeriesMap {
  const next: SeriesMap = {};
  for (const [k, v] of Object.entries(prev)) next[k] = v;
  for (const key of Object.keys(next)) next[key] = [...next[key]!];
  push(next, 'cpu.usage', valueOf(sample.cpu.usagePct));
  push(next, 'cpu.mhz', valueOf(sample.cpu.effectiveMHz));
  push(next, 'memory.usedPct', valueOf(sample.memory.usedPct));
  push(next, 'reader.cpu', valueOf(sample.readerCpuPct));
  for (const g of sample.gpus) {
    push(next, `gpu:${g.id}.busy`, valueOf(g.busyPct));
    push(next, `gpu:${g.id}.vram`, valueOf(g.vramUsedMB));
    push(next, `gpu:${g.id}.temp`, valueOf(g.temperatureC));
  }
  for (const d of sample.disks) push(next, `disk:${d.id}.busy`, valueOf(d.busyPct));
  return next;
}

export interface MonitorView {
  state: MonitorState | null;
  sample: MonitorSample | null;
  series: SeriesMap;
  sources: MonitorSourceNote[];
  /** Esperando o leitor subir. */
  starting: boolean;
  error: string | null;
  paused: boolean;
  /** Número de leituras recebidas nesta visita (serve para saber se "parou de chegar"). */
  received: number;
  pause: () => void;
  resume: () => void;
  retry: () => void;
}

/**
 * Liga a página ao leitor: ao abrir pede `monitor:start`, ao sair (ou pausar) pede `monitor:stop`. O processo principal
 * também encerra o leitor sozinho se a janela fechar ou recarregar. As leituras ficam só aqui, na memória.
 */
export function useMonitor(): MonitorView {
  const [state, setState] = useState<MonitorState | null>(null);
  const [sample, setSample] = useState<MonitorSample | null>(null);
  const [series, setSeries] = useState<SeriesMap>({});
  const [sources, setSources] = useState<MonitorSourceNote[]>([]);
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [received, setReceived] = useState(0);
  const pausedRef = useRef(false);

  useEffect(() => {
    const offSample = window.mago?.on('monitor:sample', (s) => {
      if (pausedRef.current) return;
      setSample(s);
      setSeries((prev) => appendSeries(prev, s));
      setReceived((n) => n + 1);
    });
    const offState = window.mago?.on('monitor:state', (s) => setState(s));
    return () => {
      offSample?.();
      offState?.();
    };
  }, []);

  useEffect(() => {
    if (paused) return;
    let alive = true;
    setStarting(true);
    setError(null);
    setSeries({});
    void call('monitor:start').then((result) => {
      if (!alive) return;
      setStarting(false);
      if (result.ok) {
        setState(result.data.state);
        setSources(result.data.sources);
        if (result.data.latest) setSample(result.data.latest);
      } else if (result.error.code !== 'CANCELLED') {
        setError(result.error.message);
      }
    });
    return () => {
      alive = false;
      void call('monitor:stop');
    };
  }, [paused, attempt]);

  const pause = useCallback(() => {
    pausedRef.current = true;
    setPaused(true);
  }, []);
  const resume = useCallback(() => {
    pausedRef.current = false;
    setPaused(false);
  }, []);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { state, sample, series, sources, starting, error, paused, received, pause, resume, retry };
}
