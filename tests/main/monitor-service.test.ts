import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MEASUREMENT_DURATION_MS, MEASUREMENT_MIN_SAMPLES, MONITOR_INTERVAL_MS, type Measurement, type MonitorSample, type MonitorState } from '../../src/shared/monitor';
import type { RunSummary } from '../../src/shared/optimization';
import { openDatabase, type Db } from '../../src/main/db/database';
import { MAX_MEASUREMENTS, MeasurementRepo } from '../../src/main/monitor/measurement-repo';
import type { NvidiaLiveProbe, NvidiaLiveResult, NvidiaLiveRow } from '../../src/main/monitor/nvidia-live';
import { MONITOR_SOURCE_NOTES, MonitorService } from '../../src/main/monitor/service';
import type { MonitorSource, MonitorSourceHandle } from '../../src/main/monitor/source';
import { SOURCES } from '../../src/main/engine/sources';
import { UserDataService } from '../../src/main/privacy/user-data';

const lines = readFileSync(path.resolve(import.meta.dirname, '..', 'fixtures', 'monitor', 'real-sampler.ndjson'), 'utf8').split(/\r?\n/).filter(Boolean);
const HELLO = lines[0]!;

function sampleLine(t: number, cpu = 30): string {
  const raw = JSON.parse(lines[2]!) as { t: number; cpu: { utility: number } };
  raw.t = t;
  raw.cpu.utility = cpu;
  return JSON.stringify(raw);
}

const ROW: NvidiaLiveRow = {
  index: 0,
  name: 'NVIDIA GeForce RTX 5060',
  temperatureC: 41,
  utilizationPct: 5,
  memoryUsedMB: 3000,
  memoryTotalMB: 8151,
  powerW: 30,
  powerLimitW: 145,
  fanPct: 30,
  coreClockMHz: 2800,
  memoryClockMHz: 14000,
  thermalSlowdown: false,
  powerCap: false
};

type Handlers = Parameters<MonitorSource['start']>[0];

/** Leitor falso: guarda os ouvintes e deixa o teste emitir linhas e a saída do processo. */
class FakeSource implements MonitorSource {
  starts = 0;
  stops = 0;
  handlers: Handlers | null = null;
  failWith: Error | null = null;
  gate: Promise<void> | null = null;

  async start(handlers: Handlers): Promise<MonitorSourceHandle> {
    this.starts++;
    if (this.gate) await this.gate;
    if (this.failWith) throw this.failWith;
    this.handlers = handlers;
    return { stop: () => void this.stops++ };
  }
  line(text: string): void {
    this.handlers?.onLine(text);
  }
  exit(info: { code: number | null; stderr?: string; requested?: boolean }): void {
    this.handlers?.onExit({ code: info.code, stderr: info.stderr ?? '', requested: info.requested ?? false });
  }
}

function addUser(db: Db, id: string): void {
  db.prepare('INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, `${id}@exemplo.com`, id, 'x', 'y', 1);
}

let db: Db;
let source: FakeSource;
let samples: MonitorSample[];
let states: MonitorState[];
let clock: number;
let runs: RunSummary[];
let nvidia: NvidiaLiveProbe & { result: NvidiaLiveResult | Promise<NvidiaLiveResult> };
let service: MonitorService;

function make(): MonitorService {
  return new MonitorService({
    source,
    nvidia,
    repo: new MeasurementRepo(db),
    runs: () => runs,
    emitSample: (s) => samples.push(s),
    emitState: (s) => states.push(s),
    now: () => clock
  });
}

beforeEach(() => {
  db = openDatabase(':memory:');
  addUser(db, 'u1');
  addUser(db, 'u2');
  source = new FakeSource();
  samples = [];
  states = [];
  clock = 1_791_820_000_000;
  runs = [];
  nvidia = { result: { found: true, rows: [ROW] }, read() { return Promise.resolve(this.result); } };
  service = make();
});
afterEach(() => {
  vi.useRealTimers();
  service.stop();
});

const settle = () => vi.waitFor(() => expect(true).toBe(true));
/** Uma leitura por vez, como no leitor de verdade (a cada 2 s): espera cada uma chegar antes de mandar a próxima. */
async function feed(count: number, from = clock, step = MONITOR_INTERVAL_MS): Promise<void> {
  const base = samples.length;
  for (let i = 0; i < count; i++) {
    source.line(sampleLine(from + i * step, 20 + i));
    await vi.waitFor(() => expect(samples.length).toBeGreaterThanOrEqual(base + i + 1));
  }
}

describe('ciclo de vida do monitoramento', () => {
  it('abre o leitor UMA vez; chamar start de novo só devolve o estado', async () => {
    const first = await service.start();
    const second = await service.start();
    expect(first.ok && second.ok).toBe(true);
    expect(source.starts).toBe(1);
    expect(service.isRunning()).toBe(true);
    if (first.ok) {
      expect(first.data.state.running).toBe(true);
      expect(first.data.state.intervalMs).toBe(MONITOR_INTERVAL_MS);
    }
  });

  it('inícios simultâneos (ex.: a página montando duas vezes) abrem um leitor só', async () => {
    const [a, b] = await Promise.all([service.start(), service.start()]);
    expect(a.ok && b.ok).toBe(true);
    expect(source.starts).toBe(1);
  });

  it('a apresentação do leitor vai para o estado e cada leitura chega à interface com o nvidia-smi já unido', async () => {
    await service.start();
    source.line(HELLO);
    await vi.waitFor(() => expect(states.at(-1)?.hello?.logicalProcessors).toBe(24));
    await feed(2);
    expect(samples).toHaveLength(2);
    const nv = samples[1]!.gpus.find((g) => g.vendor === 'nvidia')!;
    expect(nv.temperatureC).toEqual({ ok: true, value: 41 });
    const snapshot = await service.start();
    expect(snapshot.ok && snapshot.data.latest?.at).toBe(samples[1]!.at);
  });

  it('o estado inclui as fontes oficiais em que a tela se apoia, todas do catálogo', async () => {
    const result = await service.start();
    expect(result.ok && result.data.sources.length).toBe(MONITOR_SOURCE_NOTES.length);
    for (const n of MONITOR_SOURCE_NOTES) expect(Object.values(SOURCES)).toContain(n.source);
    expect(MONITOR_SOURCE_NOTES.map((n) => n.source.id).sort()).toEqual(['msCpuUtilization', 'msGpuTaskManager', 'msStorageReliability', 'msWin32Fan', 'msWin32OperatingSystem', 'nvidiaSmi']);
  });

  it('linhas que não são do Mago (texto solto, JSON de outro formato) são ignoradas sem derrubar nada', async () => {
    await service.start();
    source.line('Olá, mundo');
    source.line('{"type":"sample"}');
    source.line(sampleLine(clock));
    await vi.waitFor(() => expect(samples).toHaveLength(1));
    expect(service.isRunning()).toBe(true);
  });

  it('stop encerra o leitor, e leituras que ainda chegarem depois são descartadas', async () => {
    await service.start();
    await feed(1);
    service.stop();
    expect(source.stops).toBe(1);
    expect(service.isRunning()).toBe(false);
    source.line(sampleLine(clock + 5000));
    source.exit({ code: 0, requested: true });
    await settle();
    expect(samples).toHaveLength(1);
    expect(states.at(-1)?.running).toBe(false);
    expect(states.at(-1)?.error).toBeNull();
  });

  it('stop sem nada rodando não faz barulho', () => {
    service.stop();
    expect(source.stops).toBe(0);
    expect(states).toEqual([]);
  });

  it('um leitor que cai sozinho vira erro explicado no estado, sem fingir que continua rodando', async () => {
    await service.start();
    source.exit({ code: 1, stderr: 'Acesso negado ao contador\nlinha 2' });
    expect(service.isRunning()).toBe(false);
    const last = states.at(-1)!;
    expect(last.running).toBe(false);
    expect(last.error).toMatch(/parou sozinho \(código 1\): Acesso negado ao contador/);
    const again = await service.start();
    expect(again.ok).toBe(true);
    expect(source.starts).toBe(2);
    expect(states.at(-1)?.error).toBeNull();
  });

  it('falha ao iniciar (script adulterado, PowerShell ausente) vira erro com a mensagem real, não "tudo bem"', async () => {
    source.failWith = new Error('O script monitor-sampler.ps1 foi alterado e não será executado.');
    const result = await service.start();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toMatch(/foi alterado e não será executado/);
    expect(service.isRunning()).toBe(false);
    expect(states.at(-1)?.error).toMatch(/foi alterado/);
  });

  it('stop durante a partida: o leitor que subir logo depois é encerrado na hora', async () => {
    let open!: () => void;
    source.gate = new Promise<void>((resolve) => (open = resolve));
    const pending = service.start();
    service.stop();
    open();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('CANCELLED');
    expect(source.stops).toBe(1);
    expect(service.isRunning()).toBe(false);
  });

  it('não acumula atraso: se o nvidia-smi demora, leituras novas são descartadas em vez de empilhar', async () => {
    let release!: (r: NvidiaLiveResult) => void;
    nvidia.result = new Promise<NvidiaLiveResult>((resolve) => (release = resolve));
    await service.start();
    for (let i = 0; i < 10; i++) source.line(sampleLine(clock + i * 2000));
    release({ found: true, rows: [ROW] });
    await vi.waitFor(() => expect(samples.length).toBeGreaterThanOrEqual(1));
    await settle();
    expect(samples.length).toBeLessThanOrEqual(3);
  });

  it('se o nvidia-smi explode, a GPU NVIDIA fica indisponível e o resto das leituras segue', async () => {
    nvidia = { result: { found: false, reason: 'x' }, read: () => Promise.reject(new Error('boom')) };
    service = make();
    await service.start();
    source.line(HELLO);
    await feed(1);
    const nv = samples[0]!.gpus.find((g) => g.vendor === 'nvidia')!;
    expect(nv.temperatureC.ok).toBe(false);
    expect(nv.busyPct.ok).toBe(true);
  });
});

describe('medições (antes e depois)', () => {
  it('30 s de leituras viram uma medição salva, com média/mínimo/máximo, listada e anunciada no estado', async () => {
    await service.start();
    source.line(HELLO);
    const started = await service.measure('u1', '  antes do TRIM  ');
    expect(started.ok && started.data.measuring?.label).toBe('antes do TRIM');
    const total = MEASUREMENT_DURATION_MS / MONITOR_INTERVAL_MS + 1;
    await feed(total, clock);
    await vi.waitFor(() => expect(states.at(-1)?.lastMeasurement).not.toBeNull());
    const [saved] = service.list('u1');
    expect(saved).toBeDefined();
    expect(saved!.label).toBe('antes do TRIM');
    expect(saved!.sampleCount).toBe(total);
    const cpu = saved!.metrics.find((m) => m.key === 'cpu.usagePct')!;
    expect(cpu.min).toBe(20);
    expect(cpu.max).toBe(20 + total - 1);
    expect(states.at(-1)?.measuring).toBeNull();
    expect(states.at(-1)?.lastMeasurement?.id).toBe(saved!.id);
    expect(service.list('u2')).toEqual([]); // outra conta não vê
  });

  it('sem nome, a medição recebe "Medição de <data e hora>"', async () => {
    await service.start();
    await service.measure('u1', undefined);
    expect(states.at(-1)?.measuring?.label).toMatch(/^Medição de \d{2}\/\d{2}\/\d{4}/);
  });

  it('só conta as leituras feitas depois do início da medição', async () => {
    await service.start();
    await feed(3, clock - 100_000); // leituras antigas, antes de medir
    samples.length = 0;
    await service.measure('u1', 'x');
    expect(states.at(-1)?.measuring?.samples).toBe(0);
    await feed(2, clock);
    await vi.waitFor(() => expect(states.at(-1)?.measuring?.samples).toBe(2));
  });

  it('parar o monitoramento (ou sair da página) descarta a medição e explica por quê; nada é salvo', async () => {
    await service.start();
    await service.measure('u1', 'x');
    await feed(3, clock);
    service.stop();
    expect(states.at(-1)?.measuring).toBeNull();
    expect(states.at(-1)?.measurementError).toMatch(/interrompida/);
    expect(service.list('u1')).toEqual([]);
  });

  it('o leitor cair no meio também descarta a medição, com a explicação', async () => {
    await service.start();
    await service.measure('u1', 'x');
    source.exit({ code: 2 });
    expect(states.at(-1)?.measurementError).toMatch(/o leitor do monitoramento parou/);
    expect(service.list('u1')).toEqual([]);
  });

  it('se as leituras param de chegar, o prazo de segurança encerra a medição SEM salvar (poucas leituras)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await service.start();
    await service.measure('u1', 'x');
    await feed(MEASUREMENT_MIN_SAMPLES - 2, clock);
    vi.advanceTimersByTime(MEASUREMENT_DURATION_MS + 5 * MONITOR_INTERVAL_MS);
    expect(states.at(-1)?.measuring).toBeNull();
    expect(states.at(-1)?.measurementError).toMatch(/o mínimo é 5/);
    expect(service.list('u1')).toEqual([]);
  });

  it('cancelar a medição não salva e não mostra erro', async () => {
    await service.start();
    await service.measure('u1', 'x');
    await feed(2, clock);
    const state = service.cancelMeasure();
    expect(state.measuring).toBeNull();
    expect(state.measurementError).toBeNull();
    expect(service.list('u1')).toEqual([]);
    expect(service.isRunning()).toBe(true); // o monitoramento continua
  });

  it('não começa uma segunda medição durante a primeira', async () => {
    await service.start();
    await service.measure('u1', 'a');
    const again = await service.measure('u1', 'b');
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe('BUSY');
  });

  it('medir sem o monitoramento ligado liga o monitoramento antes; se ele não sobe, a medição falha com o motivo', async () => {
    const started = await service.measure('u1', 'x');
    expect(started.ok).toBe(true);
    expect(source.starts).toBe(1);
    service.stop();
    source.failWith = new Error('PowerShell ausente');
    const failed = await service.measure('u1', 'y');
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error.message).toMatch(/PowerShell ausente/);
  });

  it('um aviso de uma visita anterior não aparece na seguinte', async () => {
    await service.start();
    await service.measure('u1', 'x');
    service.stop();
    expect(states.at(-1)?.measurementError).toBeTruthy();
    await service.start();
    expect(states.at(-1)?.measurementError).toBeNull();
    expect(states.at(-1)?.lastMeasurement).toBeNull();
  });
});

describe('comparar e apagar', () => {
  async function saveTwo(): Promise<[Measurement, Measurement]> {
    await service.start();
    const total = MEASUREMENT_DURATION_MS / MONITOR_INTERVAL_MS + 1;
    await service.measure('u1', 'antes');
    await feed(total, clock);
    await vi.waitFor(() => expect(states.at(-1)?.lastMeasurement).not.toBeNull());
    clock += 10 * 60_000;
    samples.length = 0;
    await service.measure('u1', 'depois');
    await feed(total, clock);
    await vi.waitFor(() => expect(service.list('u1')).toHaveLength(2));
    const [after, before] = service.list('u1');
    return [before!, after!];
  }

  it('compara as duas e lista as otimizações reais do histórico aplicadas entre elas', async () => {
    const [before, after] = await saveTwo();
    runs = [{ id: 'r1', startedAt: before.createdAt + 1000, finishedAt: before.createdAt + 2000, status: 'completed', dryRun: false, titles: ['Ativar o TRIM'], counts: { applied: 1 } }];
    const result = service.compare('u1', before.id, after.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.appliedBetween.map((r) => r.runId)).toEqual(['r1']);
    expect(result.data.changes.length).toBeGreaterThan(5);
    expect(result.data.caveats.length).toBeGreaterThanOrEqual(3);
  });

  it('recusa comparar uma medição com ela mesma, ou medições que não existem ou são de outra conta', async () => {
    const [before, after] = await saveTwo();
    const same = service.compare('u1', before.id, before.id);
    expect(!same.ok && same.error.code).toBe('VALIDATION');
    const missing = service.compare('u1', before.id, '99999999-9999-4999-8999-999999999999');
    expect(!missing.ok && missing.error.code).toBe('NOT_FOUND');
    const other = service.compare('u2', before.id, after.id);
    expect(!other.ok && other.error.code).toBe('NOT_FOUND');
  });

  it('apagar remove só a medição da própria conta', async () => {
    const [before] = await saveTwo();
    const foreign = service.delete('u2', before.id);
    expect(!foreign.ok && foreign.error.code).toBe('NOT_FOUND');
    expect(service.list('u1')).toHaveLength(2);
    expect(service.delete('u1', before.id).ok).toBe(true);
    expect(service.list('u1')).toHaveLength(1);
    const again = service.delete('u1', before.id);
    expect(!again.ok && again.error.code).toBe('NOT_FOUND');
  });
});

function measurement(id: string, createdAt: number): Measurement {
  return { id, createdAt, label: id, durationMs: 30_000, sampleCount: 16, intervalMs: 2000, metrics: [{ key: 'cpu.usagePct', label: 'CPU: uso', unit: '%', avg: 10, min: 5, max: 20, samples: 16 }], unavailable: [], readerCpuPct: 3 };
}

describe('banco de medições', () => {
  it('guarda só as 30 mais recentes de cada conta', () => {
    const repo = new MeasurementRepo(db);
    for (let i = 0; i < MAX_MEASUREMENTS + 5; i++) repo.save('u1', measurement(`m${String(i).padStart(2, '0')}`, 1000 + i));
    repo.save('u2', measurement('outra', 1));
    const ids = repo.list('u1').map((m) => m.id);
    expect(ids).toHaveLength(MAX_MEASUREMENTS);
    expect(ids[0]).toBe(`m${MAX_MEASUREMENTS + 4}`);
    expect(ids).not.toContain('m00');
    expect(repo.count('u2')).toBe(1);
  });

  it('uma linha corrompida é ignorada em vez de quebrar a lista', () => {
    const repo = new MeasurementRepo(db);
    repo.save('u1', measurement('boa', 1));
    db.prepare('INSERT INTO monitor_measurements (id, user_id, created_at, label, payload) VALUES (?, ?, ?, ?, ?)').run('ruim', 'u1', 2, 'ruim', '{"id":1}');
    db.prepare('INSERT INTO monitor_measurements (id, user_id, created_at, label, payload) VALUES (?, ?, ?, ?, ?)').run('lixo', 'u1', 3, 'lixo', 'não é json');
    expect(repo.list('u1').map((m) => m.id)).toEqual(['boa']);
    expect(repo.get('u1', 'ruim')).toBeNull();
  });

  it('as medições somem junto com a conta e entram na exportação dos dados', () => {
    const repo = new MeasurementRepo(db);
    repo.save('u1', measurement('m1', 1));
    const exported = new UserDataService(db, { dataDir: 'C:\\d', databaseFile: 'C:\\d\\mago.db' }).exportData('u1') as { performanceMeasurements: Measurement[] };
    expect(exported.performanceMeasurements.map((m) => m.id)).toEqual(['m1']);
    db.prepare('DELETE FROM users WHERE id = ?').run('u1');
    expect(repo.count('u1')).toBe(0);
  });
});
