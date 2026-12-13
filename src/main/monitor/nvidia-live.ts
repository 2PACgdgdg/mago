import { execFile } from 'node:child_process';
import { locateNvidiaSmi } from '../scan/nvidia-smi';

/**
 * Leituras ao vivo de GPUs NVIDIA pelo nvidia-smi (a ferramenta oficial da NVIDIA, em caminho fixo do sistema).
 * Só consulta (`--query-gpu`); nenhum argumento vem da interface.
 */
export interface NvidiaLiveRow {
  index: number;
  name: string;
  temperatureC: number | null;
  utilizationPct: number | null;
  memoryUsedMB: number | null;
  memoryTotalMB: number | null;
  powerW: number | null;
  powerLimitW: number | null;
  /** Velocidade pretendida da ventoinha (% do máximo), como o nvidia-smi a define. */
  fanPct: number | null;
  coreClockMHz: number | null;
  memoryClockMHz: number | null;
  /** true se o driver informa limitação por temperatura (térmica por hardware ou por software). */
  thermalSlowdown: boolean | null;
  /** true se o driver informa limitação por teto de potência. */
  powerCap: boolean | null;
}

export type NvidiaLiveResult = { found: true; rows: NvidiaLiveRow[] } | { found: false; reason: string };

export interface NvidiaLiveProbe {
  read(): Promise<NvidiaLiveResult>;
}

export const BASE_FIELDS = [
  'index',
  'name',
  'temperature.gpu',
  'utilization.gpu',
  'memory.used',
  'memory.total',
  'power.draw',
  'power.limit',
  'fan.speed',
  'clocks.gr',
  'clocks.mem'
] as const;

/** Nomes antigos (`clocks_throttle_reasons`): os drivers novos aceitam os dois nomes, os antigos só este. */
export const THROTTLE_FIELDS = [
  'clocks_throttle_reasons.hw_thermal_slowdown',
  'clocks_throttle_reasons.sw_thermal_slowdown',
  'clocks_throttle_reasons.sw_power_cap'
] as const;

function field(value: string | undefined): string | null {
  if (value === undefined) return null;
  const v = value.trim();
  if (v === '' || /^\[?(N\/A|Not Supported|Unknown Error|Insufficient Permissions)\]?$/i.test(v)) return null;
  return v;
}

function numberField(value: string | undefined): number | null {
  const v = field(value);
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function flagField(value: string | undefined): boolean | null {
  const v = field(value);
  if (v === null) return null;
  if (/^active$/i.test(v)) return true;
  if (/^not active$/i.test(v)) return false;
  return null;
}

/** Interpreta a saída de `nvidia-smi --query-gpu=... --format=csv,noheader,nounits`. */
export function parseNvidiaLive(text: string, extended: boolean): NvidiaLiveRow[] {
  const expected = BASE_FIELDS.length + (extended ? THROTTLE_FIELDS.length : 0);
  const rows: NvidiaLiveRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const cols = line.split(',').map((c) => c.trim());
    if (cols.length < expected) continue;
    const index = numberField(cols[0]);
    const name = field(cols[1]);
    if (index === null || name === null) continue;
    let thermalSlowdown: boolean | null = null;
    let powerCap: boolean | null = null;
    if (extended) {
      const hw = flagField(cols[11]);
      const sw = flagField(cols[12]);
      thermalSlowdown = hw === true || sw === true ? true : hw === false || sw === false ? false : null;
      powerCap = flagField(cols[13]);
    }
    rows.push({
      index,
      name,
      temperatureC: numberField(cols[2]),
      utilizationPct: numberField(cols[3]),
      memoryUsedMB: numberField(cols[4]),
      memoryTotalMB: numberField(cols[5]),
      powerW: numberField(cols[6]),
      powerLimitW: numberField(cols[7]),
      fanPct: numberField(cols[8]),
      coreClockMHz: numberField(cols[9]),
      memoryClockMHz: numberField(cols[10]),
      thermalSlowdown,
      powerCap
    });
  }
  return rows;
}

function run(exe: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(exe, args, { windowsHide: true, timeout: 5_000, maxBuffer: 1024 * 1024, encoding: 'utf8' }, (error, stdout) =>
      error ? reject(error) : resolve(stdout)
    );
  });
}

export class NvidiaSmiLiveProbe implements NvidiaLiveProbe {
  /** Drivers antigos podem não aceitar os campos de limitação: depois da 1ª recusa, só os básicos. */
  private extended = true;

  constructor(private readonly exe: string | null = locateNvidiaSmi()) {}

  async read(): Promise<NvidiaLiveResult> {
    if (!this.exe) return { found: false, reason: 'nvidia-smi não encontrado (driver NVIDIA não instalado ou sem o utilitário).' };
    try {
      let rows: NvidiaLiveRow[] = [];
      if (this.extended) {
        try {
          rows = parseNvidiaLive(await run(this.exe, [`--query-gpu=${[...BASE_FIELDS, ...THROTTLE_FIELDS].join(',')}`, '--format=csv,noheader,nounits']), true);
        } catch {
          this.extended = false;
        }
      }
      if (!this.extended) {
        rows = parseNvidiaLive(await run(this.exe, [`--query-gpu=${BASE_FIELDS.join(',')}`, '--format=csv,noheader,nounits']), false);
      }
      if (rows.length === 0) return { found: false, reason: 'O nvidia-smi não listou nenhuma GPU.' };
      return { found: true, rows };
    } catch (error) {
      const message = error instanceof Error ? error.message.split('\n')[0] : 'erro desconhecido';
      return { found: false, reason: `Falha ao executar o nvidia-smi: ${message}` };
    }
  }
}
