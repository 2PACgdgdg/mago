import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ScanResult } from '../../../src/shared/scan';
import { parseNvidiaCsv, parseNvidiaMemoryXml, type NvidiaProbe, type NvidiaResult } from '../../../src/main/scan/nvidia-smi';
import { ScriptError, type ScriptName, type ScriptRunner } from '../../../src/main/scan/runner';
import { Scanner } from '../../../src/main/scan/scanner';

const dir = path.resolve(import.meta.dirname, '..', '..', 'fixtures', 'scan', 'amd-nvidia-desktop');
const read = (file: string) => readFileSync(path.join(dir, file), 'utf8');

/** JSON bruto livre para os testes mexerem nos campos. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Raw = Record<string, any>;

export const HOME = 'C:\\Users\\tester';
/** Instante fixo da análise: 2026-10-11 23:00 UTC, ~20 min depois da inicialização do fixture. */
export const NOW = Date.parse('2026-10-11T23:00:00Z');

export function loadRaw(script: ScriptName): Raw {
  const file = script.replace('collect-', '').replace('.ps1', '.json');
  return JSON.parse(read(file)) as Raw;
}

export type Mutations = Partial<Record<ScriptName, ((raw: Raw) => void) | Error>>;

/** Executor falso: devolve o JSON do fixture (após a mutação) ou lança o erro indicado. */
export function fixtureRunner(mutations: Mutations = {}, onRun?: (script: ScriptName) => void): ScriptRunner {
  return {
    async run(script, options) {
      onRun?.(script);
      if (options?.signal?.aborted) throw new ScriptError('cancelled', 'Análise cancelada.');
      const mutation = mutations[script];
      if (mutation instanceof Error) throw mutation;
      const raw = loadRaw(script);
      mutation?.(raw);
      return { json: raw, durationMs: 1 };
    }
  };
}

export interface NvidiaFixtureOptions {
  /** Altera as GPUs lidas do CSV antes de devolver. */
  mutateCsv?: (csv: string) => string;
  mutateXml?: (xml: string) => string;
  result?: NvidiaResult;
}

export function fixtureNvidia(options: NvidiaFixtureOptions = {}): NvidiaProbe {
  return {
    async query(): Promise<NvidiaResult> {
      if (options.result) return options.result;
      const csv = options.mutateCsv ? options.mutateCsv(read('nvidia.csv')) : read('nvidia.csv');
      const xml = options.mutateXml ? options.mutateXml(read('nvidia-memory.xml')) : read('nvidia-memory.xml');
      return { found: true, gpus: parseNvidiaCsv(csv), memory: parseNvidiaMemoryXml(xml) };
    }
  };
}

export interface ScanOptions extends NvidiaFixtureOptions {
  mutations?: Mutations;
  now?: number;
}

export async function runFixtureScan(options: ScanOptions = {}): Promise<{ scan: ScanResult; progress: number[] }> {
  const progress: number[] = [];
  let n = 0;
  const scanner = new Scanner({
    runner: fixtureRunner(options.mutations),
    nvidia: fixtureNvidia(options),
    appVersion: '0.0.0-test',
    now: () => options.now ?? NOW,
    homeDir: HOME,
    newId: () => `scan-${++n}`
  });
  const scan = await scanner.run((p) => progress.push(p.progress));
  return { scan, progress };
}
