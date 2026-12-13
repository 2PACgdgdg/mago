import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

/** Campos consultados, na ordem exata em que aparecem em cada linha do CSV. */
const QUERY_FIELDS = [
  'index',
  'name',
  'driver_version',
  'memory.total',
  'memory.used',
  'temperature.gpu',
  'utilization.gpu',
  'clocks.gr',
  'clocks.mem',
  'power.draw',
  'fan.speed',
  'pcie.link.gen.current',
  'pcie.link.gen.max',
  'pcie.link.width.current',
  'pcie.link.width.max',
  'vbios_version'
] as const;

export interface NvidiaGpu {
  index: number;
  name: string;
  driverVersion: string | null;
  memoryTotalMB: number | null;
  memoryUsedMB: number | null;
  temperatureC: number | null;
  utilizationPct: number | null;
  coreClockMHz: number | null;
  memoryClockMHz: number | null;
  powerW: number | null;
  fanPct: number | null;
  pcieGenCurrent: number | null;
  pcieGenMax: number | null;
  pcieWidthCurrent: number | null;
  pcieWidthMax: number | null;
  vbios: string | null;
}

export interface NvidiaMemoryInfo {
  fbTotalMB: number | null;
  bar1TotalMB: number | null;
}

export type NvidiaResult =
  | { found: false; reason: string }
  | { found: true; gpus: NvidiaGpu[]; memory: NvidiaMemoryInfo[] };

export interface NvidiaProbe {
  query(signal?: AbortSignal): Promise<NvidiaResult>;
}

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

/** Interpreta a saída de `nvidia-smi --query-gpu=... --format=csv,noheader,nounits`. */
export function parseNvidiaCsv(text: string): NvidiaGpu[] {
  const gpus: NvidiaGpu[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const cols = line.split(',').map((c) => c.trim());
    if (cols.length < QUERY_FIELDS.length) continue;
    const index = numberField(cols[0]);
    const name = field(cols[1]);
    if (index === null || name === null) continue;
    gpus.push({
      index,
      name,
      driverVersion: field(cols[2]),
      memoryTotalMB: numberField(cols[3]),
      memoryUsedMB: numberField(cols[4]),
      temperatureC: numberField(cols[5]),
      utilizationPct: numberField(cols[6]),
      coreClockMHz: numberField(cols[7]),
      memoryClockMHz: numberField(cols[8]),
      powerW: numberField(cols[9]),
      fanPct: numberField(cols[10]),
      pcieGenCurrent: numberField(cols[11]),
      pcieGenMax: numberField(cols[12]),
      pcieWidthCurrent: numberField(cols[13]),
      pcieWidthMax: numberField(cols[14]),
      vbios: field(cols[15])
    });
  }
  return gpus;
}

function mibFrom(block: string, tag: string): number | null {
  const m = new RegExp(`<${tag}>\\s*([\\d.]+)\\s*MiB\\s*</${tag}>`, 'i').exec(block);
  return m ? Number(m[1]) : null;
}

/** Lê, do XML de `nvidia-smi -q -x`, o total da VRAM (FB) e da janela BAR1 de cada GPU. */
export function parseNvidiaMemoryXml(xml: string): NvidiaMemoryInfo[] {
  const result: NvidiaMemoryInfo[] = [];
  for (const gpu of xml.matchAll(/<gpu\b[^>]*>([\s\S]*?)<\/gpu>/gi)) {
    const body = gpu[1] ?? '';
    const fb = /<fb_memory_usage>([\s\S]*?)<\/fb_memory_usage>/i.exec(body)?.[1] ?? '';
    const bar1 = /<bar1_memory_usage>([\s\S]*?)<\/bar1_memory_usage>/i.exec(body)?.[1] ?? '';
    result.push({ fbTotalMB: mibFrom(fb, 'total'), bar1TotalMB: mibFrom(bar1, 'total') });
  }
  return result;
}

/** Procura o nvidia-smi em locais fixos do sistema (nunca pelo PATH, que pode ser manipulado). */
export function locateNvidiaSmi(env: NodeJS.ProcessEnv = process.env): string | null {
  const candidates = [
    path.join(env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'nvidia-smi.exe'),
    path.join(env['ProgramFiles'] ?? 'C:\\Program Files', 'NVIDIA Corporation', 'NVSMI', 'nvidia-smi.exe')
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

function run(exe: string, args: string[], signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      exe,
      args,
      { windowsHide: true, timeout: 20_000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', ...(signal ? { signal } : {}) },
      (error, stdout) => (error ? reject(error) : resolve(stdout))
    );
  });
}

/** Consulta somente leitura: duas chamadas ao nvidia-smi, sem argumentos vindos do usuário. */
export class NvidiaSmiProbe implements NvidiaProbe {
  constructor(private readonly exe: string | null = locateNvidiaSmi()) {}

  async query(signal?: AbortSignal): Promise<NvidiaResult> {
    if (!this.exe) return { found: false, reason: 'nvidia-smi não encontrado (driver NVIDIA não instalado ou sem o utilitário).' };
    try {
      const csv = await run(this.exe, [`--query-gpu=${QUERY_FIELDS.join(',')}`, '--format=csv,noheader,nounits'], signal);
      const gpus = parseNvidiaCsv(csv);
      if (gpus.length === 0) return { found: false, reason: 'O nvidia-smi não listou nenhuma GPU.' };
      let memory: NvidiaMemoryInfo[] = [];
      try {
        // O nvidia-smi não aceita `-d` junto com `-x`, então lemos o XML completo e extraímos só a memória.
        memory = parseNvidiaMemoryXml(await run(this.exe, ['-q', '-x'], signal));
      } catch {
        /* sem os dados de BAR1, apenas não deduzimos o Resizable BAR */
      }
      return { found: true, gpus, memory };
    } catch (error) {
      const message = error instanceof Error ? error.message.split('\n')[0] : 'erro desconhecido';
      return { found: false, reason: `Falha ao executar o nvidia-smi: ${message}` };
    }
  }
}
