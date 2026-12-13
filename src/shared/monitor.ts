import { z } from 'zod';
import type { SourceRef } from './recommendations';

/**
 * Monitoramento em tempo real (Fase 8).
 *
 * Regra de ouro: uma leitura ou tem um valor medido, ou diz por que não tem. Nunca existe um número
 * inventado, estimado em silêncio ou copiado de outro sensor para preencher um espaço vazio.
 */
export type Reading = { ok: true; value: number } | { ok: false; reason: string };
export type FlagReading = { ok: true; value: boolean } | { ok: false; reason: string };

export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'other';

/** Memória em MB aqui significa MiB (1024 x 1024 bytes), a mesma unidade do Windows e do nvidia-smi. */
export interface CpuSample {
  /** Uso total (contador "Processor Information" do Windows), de 0 a 100. */
  usagePct: Reading;
  /** Uso de cada processador lógico, na ordem do Windows. */
  threads: number[];
  /** Frequência nominal informada pelo Windows. */
  nominalMHz: Reading;
  /** ESTIMATIVA do Mago: frequência nominal x desempenho do processador (% Processor Performance). */
  effectiveMHz: Reading;
  /** O Mago não lê a temperatura da CPU; o motivo depende do que o Windows informou neste PC. */
  temperatureC: Reading;
}

export interface MemorySample {
  totalMB: Reading;
  usedMB: Reading;
  availableMB: Reading;
  usedPct: Reading;
  /** Memória virtual (RAM + arquivo de paginação) em uso e o total. */
  virtualUsedMB: Reading;
  virtualTotalMB: Reading;
}

export interface GpuSample {
  /** LUID do adaptador no Windows (ou `nvidia:<n>` quando só o nvidia-smi o conhece). */
  id: string;
  name: string;
  vendor: GpuVendor;
  /** Uso do motor mais ocupado da GPU (como o Gerenciador de Tarefas), pelos contadores do Windows. */
  busyPct: Reading;
  engine3dPct: Reading;
  /** Uso que o driver da fabricante informa (hoje só o `utilization.gpu` do nvidia-smi); definição própria, não comparável com `busyPct`. */
  vendorBusyPct: Reading;
  vramUsedMB: Reading;
  vramTotalMB: Reading;
  sharedMemoryUsedMB: Reading;
  temperatureC: Reading;
  coreClockMHz: Reading;
  memoryClockMHz: Reading;
  powerW: Reading;
  powerLimitW: Reading;
  /** Velocidade PRETENDIDA da ventoinha (% do máximo), como o nvidia-smi a define; não é uma medida em RPM. */
  fanPct: Reading;
  limitedByTemperature: FlagReading;
  limitedByPower: FlagReading;
  /** De onde vieram as leituras desta GPU. */
  sources: string[];
}

export interface DiskSample {
  /** Número do disco físico no Windows. */
  id: string;
  name: string;
  /** Letras de unidade que o Windows associa a este disco (ex.: "C: D:"). */
  volumes: string;
  busyPct: Reading;
  readMBps: Reading;
  writeMBps: Reading;
  queueLength: Reading;
  temperatureC: Reading;
}

export interface FanSample {
  /** Ventoinhas das GPUs NVIDIA (velocidade pretendida, em %). */
  gpus: Array<{ gpuId: string; name: string; pct: Reading }>;
  /** Ventoinhas da placa-mãe e da CPU: o Mago não as lê. */
  system: Reading;
}

export interface MonitorSample {
  /** Instante da leitura (ms desde 1970), pelo relógio do leitor. */
  at: number;
  cpu: CpuSample;
  memory: MemorySample;
  gpus: GpuSample[];
  disks: DiskSample[];
  fans: FanSample;
  /** Tempo de processador usado pelo próprio leitor desde a leitura anterior, em % de UM núcleo. */
  readerCpuPct: Reading;
  /** Contadores de GPU do Windows sem GPU correspondente (ex.: adaptadores de software), ignorados. */
  unmatchedGpuCounters: number;
}

/** O que o leitor descobriu uma vez, ao iniciar. */
export interface MonitorHello {
  logicalProcessors: number;
  /** Quantas ventoinhas o Windows lista (Win32_Fan). A classe não traz a velocidade medida. */
  fanDevices: number;
  /** Quantas zonas térmicas ACPI o Windows lista. Elas não representam a temperatura da CPU. */
  thermalZones: number;
  adapters: Array<{ id: string | null; name: string; vendor: GpuVendor }>;
  disks: Array<{ id: string; name: string }>;
}

export interface MeasuringState {
  startedAt: number;
  durationMs: number;
  label: string;
  /** Leituras já coletadas na janela. */
  samples: number;
}

export interface MonitorState {
  running: boolean;
  /** Intervalo entre leituras, em ms. */
  intervalMs: number;
  /** Mensagem quando o leitor não pôde iniciar ou parou sozinho. */
  error: string | null;
  hello: MonitorHello | null;
  measuring: MeasuringState | null;
  /** Último resultado de uma medição concluída (id e mensagem), para a tela avisar. */
  lastMeasurement: { id: string; at: number } | null;
  /** Por que a última medição não foi salva, quando não foi. */
  measurementError: string | null;
}

/** Uma página oficial e o que a tela afirma com base nela. */
export interface MonitorSourceNote {
  topic: string;
  source: SourceRef;
}

export interface MonitorSnapshot {
  state: MonitorState;
  latest: MonitorSample | null;
  sources: MonitorSourceNote[];
}

/* ───────── Medições guardadas (antes e depois) ───────── */

export type MetricUnit = '%' | 'MHz' | 'MB' | '°C' | 'W' | 'MB/s';

export interface MeasuredMetric {
  /** Chave estável, ex.: `cpu.usagePct`, `gpu:0x00000000_0x0000F5DB.busyPct`, `disk:0.temperatureC`. */
  key: string;
  label: string;
  unit: MetricUnit;
  avg: number;
  min: number;
  max: number;
  samples: number;
}

export interface Measurement {
  id: string;
  createdAt: number;
  label: string;
  durationMs: number;
  sampleCount: number;
  intervalMs: number;
  metrics: MeasuredMetric[];
  /** Métricas que não puderam ser lidas durante a janela, com o motivo. */
  unavailable: Array<{ key: string; label: string; reason: string }>;
  /** Média do tempo de processador que o leitor do Mago usou (% de UM núcleo); não inclui o custo do serviço WMI do Windows. */
  readerCpuPct: number | null;
}

export interface MetricChange {
  key: string;
  label: string;
  unit: MetricUnit;
  before: number;
  after: number;
  /** after - before, na mesma unidade. */
  delta: number;
}

export interface MeasurementComparison {
  before: Measurement;
  after: Measurement;
  /** Métricas presentes nas duas medições. */
  changes: MetricChange[];
  /** Presentes só em uma das duas (outra GPU, disco que sumiu, sensor que deixou de responder). */
  onlyInOne: Array<{ key: string; label: string; in: 'before' | 'after' }>;
  /** Otimizações REAIS (não simulações) que o Mago aplicou entre as duas medições. */
  appliedBetween: Array<{ runId: string; startedAt: number; titles: string[] }>;
  /** Avisos fixos sobre o que a comparação não prova. */
  caveats: string[];
}

export interface MeasurementSummary {
  id: string;
  createdAt: number;
  label: string;
}

const finite = z.number().finite();

/** Valida o que vem do banco: uma medição ilegível é ignorada em vez de quebrar a lista. */
export const measurementSchema = z.object({
  id: z.string().min(1),
  createdAt: finite,
  label: z.string(),
  durationMs: finite,
  sampleCount: finite,
  intervalMs: finite,
  metrics: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      unit: z.enum(['%', 'MHz', 'MB', '°C', 'W', 'MB/s']),
      avg: finite,
      min: finite,
      max: finite,
      samples: finite
    })
  ),
  unavailable: z.array(z.object({ key: z.string(), label: z.string(), reason: z.string() })),
  readerCpuPct: finite.nullable()
});

/* ───────── Validação dos pedidos da interface ───────── */

const uuid = z.string().regex(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, 'Identificador inválido.');

export const measureRequestSchema = z.object({
  label: z.string().trim().max(60, 'Use até 60 caracteres.').optional()
});
export const measurementIdSchema = z.object({ id: uuid });
export const compareRequestSchema = z.object({ beforeId: uuid, afterId: uuid });

export type MeasureRequest = z.infer<typeof measureRequestSchema>;

/** Duração fixa de uma medição: a interface não escolhe. */
export const MEASUREMENT_DURATION_MS = 30_000;
/** Menos leituras que isso numa janela não formam uma medição confiável. */
export const MEASUREMENT_MIN_SAMPLES = 5;
/** Intervalo fixo entre leituras. */
export const MONITOR_INTERVAL_MS = 2_000;
