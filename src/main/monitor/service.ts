import { randomUUID } from 'node:crypto';
import {
  MEASUREMENT_DURATION_MS,
  MEASUREMENT_MIN_SAMPLES,
  MONITOR_INTERVAL_MS,
  type Measurement,
  type MeasurementComparison,
  type MonitorHello,
  type MonitorSample,
  type MonitorSnapshot,
  type MonitorSourceNote,
  type MonitorState
} from '@shared/monitor';
import type { RunSummary } from '@shared/optimization';
import { fail, ok, type Result } from '@shared/result';
import { SOURCES } from '../engine/sources';
import { log } from '../log';
import { aggregateMeasurement, compareMeasurements } from './measure';
import type { MeasurementRepo } from './measurement-repo';
import type { NvidiaLiveProbe, NvidiaLiveResult } from './nvidia-live';
import { buildHello, buildSample, parseMonitorLine, type MonitorLine } from './parse';
import type { MonitorSource, MonitorSourceHandle } from './source';

export interface MonitorApi {
  /** Começa a ler (se já lê, devolve o estado). Só lê enquanto alguém chamou `start` e não chamou `stop`. */
  start(): Promise<Result<MonitorSnapshot>>;
  /** Para de ler e encerra o processo do leitor. Uma medição em andamento é descartada. */
  stop(): void;
  isRunning(): boolean;
  measure(userId: string, label: string | undefined): Promise<Result<MonitorState>>;
  cancelMeasure(): MonitorState;
  list(userId: string): Measurement[];
  compare(userId: string, beforeId: string, afterId: string): Result<MeasurementComparison>;
  delete(userId: string, id: string): Result<null>;
}

export interface MonitorServiceDeps {
  source: MonitorSource;
  /** null quando não há como consultar GPUs NVIDIA (os campos viram "indisponível"). */
  nvidia: NvidiaLiveProbe | null;
  repo: MeasurementRepo;
  /** Histórico de otimizações da conta, para dizer o que o Mago aplicou entre duas medições. */
  runs: (userId: string) => RunSummary[];
  emitSample: (sample: MonitorSample) => void;
  emitState: (state: MonitorState) => void;
  now?: () => number;
}

interface ActiveMeasurement {
  userId: string;
  id: string;
  label: string;
  startedAt: number;
  durationMs: number;
  samples: MonitorSample[];
  timer: ReturnType<typeof setTimeout>;
}

/** As páginas oficiais em que a tela se apoia, com o que cada uma sustenta. A interface mostra esta lista. */
export const MONITOR_SOURCE_NOTES: readonly MonitorSourceNote[] = [
  { topic: 'Uso da CPU e frequência: o uso e a frequência mudam juntos, e as duas leituras são instantâneas, não médias', source: SOURCES.msCpuUtilization },
  { topic: 'Uso e memória de vídeo da GPU (o motor mais ocupado representa a GPU, como no Gerenciador de Tarefas)', source: SOURCES.msGpuTaskManager },
  { topic: 'Memória física e virtual do Windows', source: SOURCES.msWin32OperatingSystem },
  { topic: 'Temperatura dos discos (informada pelo próprio disco ao Windows)', source: SOURCES.msStorageReliability },
  { topic: 'Ventoinhas: a classe do Windows traz só a velocidade pedida, não a medida', source: SOURCES.msWin32Fan },
  { topic: 'GPU NVIDIA: temperatura, clocks, consumo, ventoinha (velocidade pretendida) e limitações, pelo nvidia-smi', source: SOURCES.nvidiaSmi }
];

/** Mais leituras que isso esperando o nvidia-smi: descarta as novas em vez de acumular atraso. */
const MAX_PENDING = 3;

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/**
 * Monitoramento em tempo real. Só existe leitura enquanto `start` foi chamado e `stop` não: a página fecha, a pessoa sai da
 * conta, o app fecha ou uma análise começa ⇒ o processo do leitor é encerrado. As leituras ao vivo ficam só na memória;
 * apenas as medições que a pessoa pede (resumos) são gravadas.
 */
export class MonitorService implements MonitorApi {
  private handle: MonitorSourceHandle | null = null;
  private starting: Promise<Result<MonitorSnapshot>> | null = null;
  /** Muda a cada início/parada: linhas e saídas de um leitor antigo são ignoradas. */
  private generation = 0;
  private chain: Promise<void> = Promise.resolve();
  private pending = 0;
  private running = false;
  private hello: MonitorHello | null = null;
  private latest: MonitorSample | null = null;
  private error: string | null = null;
  private measurement: ActiveMeasurement | null = null;
  private lastMeasurement: MonitorState['lastMeasurement'] = null;
  private measurementError: string | null = null;

  constructor(private readonly deps: MonitorServiceDeps) {}

  isRunning(): boolean {
    return this.running;
  }

  start(): Promise<Result<MonitorSnapshot>> {
    if (this.running) return Promise.resolve(ok(this.snapshot()));
    if (this.starting) return this.starting;
    this.starting = this.doStart().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private async doStart(): Promise<Result<MonitorSnapshot>> {
    const generation = ++this.generation;
    this.error = null;
    this.hello = null;
    this.latest = null;
    // Avisos de uma visita anterior à página não valem para esta.
    this.measurementError = null;
    this.lastMeasurement = null;
    try {
      const handle = await this.deps.source.start({
        onLine: (line) => this.onLine(line, generation),
        onExit: (info) => this.onExit(info, generation)
      });
      if (generation !== this.generation) {
        handle.stop(); // alguém chamou `stop` enquanto o leitor ainda subia
        return fail('CANCELLED', 'O monitoramento foi parado antes de começar.');
      }
      this.handle = handle;
      this.running = true;
      this.emitState();
      return ok(this.snapshot());
    } catch (error) {
      if (generation !== this.generation) return fail('CANCELLED', 'O monitoramento foi parado antes de começar.');
      this.running = false;
      this.error = error instanceof Error ? error.message : 'Não foi possível iniciar o monitoramento.';
      log.warn(`Monitoramento não iniciou: ${this.error}`);
      this.emitState();
      return fail('INTERNAL', this.error);
    }
  }

  stop(): void {
    this.generation++;
    const handle = this.handle;
    this.handle = null;
    const wasActive = this.running || this.error !== null;
    this.running = false;
    this.error = null;
    this.latest = null;
    handle?.stop();
    if (this.measurement) this.abortMeasurement('Medição interrompida: o monitoramento foi parado.');
    if (wasActive || handle) this.emitState();
  }

  private onLine(line: string, generation: number): void {
    if (generation !== this.generation) return;
    const parsed = parseMonitorLine(line);
    if (!parsed) return;
    if (parsed.kind === 'sample' && this.pending >= MAX_PENDING) return;
    this.pending++;
    this.chain = this.chain
      .then(() => this.handleLine(parsed, generation))
      .catch((error: unknown) => log.warn(`Falha ao tratar uma leitura do monitoramento: ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => {
        this.pending--;
      });
  }

  private async handleLine(line: MonitorLine, generation: number): Promise<void> {
    if (generation !== this.generation) return;
    if (line.kind === 'hello') {
      this.hello = buildHello(line.hello);
      this.emitState();
      return;
    }
    const nvidia = await this.readNvidia();
    if (generation !== this.generation) return;
    const sample = buildSample(line.sample, this.hello, nvidia);
    this.latest = sample;
    this.deps.emitSample(sample);
    this.collect(sample);
  }

  private async readNvidia(): Promise<NvidiaLiveResult | null> {
    if (!this.deps.nvidia) return { found: false, reason: 'O nvidia-smi não está disponível neste computador.' };
    try {
      return await this.deps.nvidia.read();
    } catch (error) {
      return { found: false, reason: `Falha ao executar o nvidia-smi: ${error instanceof Error ? error.message : 'erro desconhecido'}` };
    }
  }

  private onExit(info: { code: number | null; stderr: string; requested: boolean }, generation: number): void {
    if (generation !== this.generation) return;
    this.handle = null;
    this.running = false;
    if (!info.requested) {
      const detail = info.stderr.split(/\r?\n/)[0]?.slice(0, 200) ?? '';
      this.error = `O leitor do monitoramento parou sozinho${info.code !== null ? ` (código ${info.code})` : ''}${detail ? `: ${detail}` : '.'}`;
      log.warn(this.error);
    }
    if (this.measurement) this.abortMeasurement('Medição interrompida: o leitor do monitoramento parou.');
    this.emitState();
  }

  /* ───────── Medições ───────── */

  async measure(userId: string, label: string | undefined): Promise<Result<MonitorState>> {
    if (this.measurement) return fail('BUSY', 'Já existe uma medição em andamento.');
    if (!this.running) {
      const started = await this.start();
      if (!started.ok) return started;
    }
    const now = this.now();
    const durationMs = MEASUREMENT_DURATION_MS;
    this.measurementError = null;
    this.lastMeasurement = null;
    this.measurement = {
      userId,
      id: randomUUID(),
      label: label && label.trim() !== '' ? label.trim() : `Medição de ${dateFormat.format(new Date(now))}`,
      startedAt: now,
      durationMs,
      samples: [],
      // Rede de segurança: se as leituras pararem de chegar, a medição não fica pendurada.
      timer: setTimeout(() => this.finishMeasurement(), durationMs + 4 * MONITOR_INTERVAL_MS)
    };
    this.emitState();
    return ok(this.state());
  }

  cancelMeasure(): MonitorState {
    if (this.measurement) {
      this.abortMeasurement(null);
      this.emitState();
    }
    return this.state();
  }

  private collect(sample: MonitorSample): void {
    const m = this.measurement;
    if (!m || sample.at < m.startedAt) return;
    m.samples.push(sample);
    if (sample.at - m.startedAt >= m.durationMs) this.finishMeasurement();
    else this.emitState();
  }

  private abortMeasurement(reason: string | null): void {
    if (!this.measurement) return;
    clearTimeout(this.measurement.timer);
    this.measurement = null;
    this.measurementError = reason;
  }

  private finishMeasurement(): void {
    const m = this.measurement;
    if (!m) return;
    clearTimeout(m.timer);
    this.measurement = null;
    if (m.samples.length < MEASUREMENT_MIN_SAMPLES) {
      this.measurementError = `A janela teve só ${m.samples.length} leitura(s) (o mínimo é ${MEASUREMENT_MIN_SAMPLES}); a medição não foi salva.`;
      this.emitState();
      return;
    }
    const first = m.samples[0]!;
    const last = m.samples[m.samples.length - 1]!;
    const measurement = aggregateMeasurement(m.samples, {
      id: m.id,
      createdAt: this.now(),
      label: m.label,
      intervalMs: MONITOR_INTERVAL_MS,
      durationMs: Math.max(0, last.at - first.at)
    });
    try {
      this.deps.repo.save(m.userId, measurement);
      this.lastMeasurement = { id: measurement.id, at: measurement.createdAt };
      this.measurementError = null;
    } catch (error) {
      log.error('Falha ao salvar a medição', error);
      this.measurementError = 'Não foi possível salvar a medição no banco de dados.';
    }
    this.emitState();
  }

  list(userId: string): Measurement[] {
    return this.deps.repo.list(userId);
  }

  compare(userId: string, beforeId: string, afterId: string): Result<MeasurementComparison> {
    if (beforeId === afterId) return fail('VALIDATION', 'Escolha duas medições diferentes para comparar.');
    const before = this.deps.repo.get(userId, beforeId);
    const after = this.deps.repo.get(userId, afterId);
    if (!before || !after) return fail('NOT_FOUND', 'Medição não encontrada.');
    return ok(compareMeasurements(before, after, this.deps.runs(userId)));
  }

  delete(userId: string, id: string): Result<null> {
    return this.deps.repo.delete(userId, id) ? ok(null) : fail('NOT_FOUND', 'Medição não encontrada.');
  }

  /* ───────── Estado ───────── */

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  private state(): MonitorState {
    const m = this.measurement;
    return {
      running: this.running,
      intervalMs: MONITOR_INTERVAL_MS,
      error: this.error,
      hello: this.hello,
      measuring: m ? { startedAt: m.startedAt, durationMs: m.durationMs, label: m.label, samples: m.samples.length } : null,
      lastMeasurement: this.lastMeasurement,
      measurementError: this.measurementError
    };
  }

  private snapshot(): MonitorSnapshot {
    return { state: this.state(), latest: this.latest, sources: [...MONITOR_SOURCE_NOTES] };
  }

  private emitState(): void {
    this.deps.emitState(this.state());
  }
}
