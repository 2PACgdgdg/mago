import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Measurement, MonitorSample } from '../../src/shared/monitor';
import type { RunSummary } from '../../src/shared/optimization';
import { COMPARISON_CAVEATS, aggregateMeasurement, compareMeasurements, flattenSample } from '../../src/main/monitor/measure';
import { buildHello, buildSample, parseMonitorLine } from '../../src/main/monitor/parse';
import type { NvidiaLiveRow } from '../../src/main/monitor/nvidia-live';

const lines = readFileSync(path.resolve(import.meta.dirname, '..', 'fixtures', 'monitor', 'real-sampler.ndjson'), 'utf8').split(/\r?\n/).filter(Boolean);
const helloLine = parseMonitorLine(lines[0]!);
const sampleLine = parseMonitorLine(lines[2]!);
if (helloLine?.kind !== 'hello' || sampleLine?.kind !== 'sample') throw new Error('fixture inválida');
const hello = buildHello(helloLine.hello);
const baseRaw = sampleLine.sample;

const ROW: NvidiaLiveRow = {
  index: 0,
  name: 'NVIDIA GeForce RTX 5060',
  temperatureC: 40,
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

/** Uma amostra real da fixture, com a CPU e a temperatura da GPU trocadas. */
function sample(at: number, cpu: number, gpuTemp: number | null = 40): MonitorSample {
  const raw = JSON.parse(JSON.stringify(baseRaw)) as typeof baseRaw;
  raw.t = at;
  if (raw.cpu.ok) raw.cpu.utility = cpu;
  return buildSample(raw, hello, { found: true, rows: [{ ...ROW, temperatureC: gpuTemp }] });
}

const meta = { id: 'm1', createdAt: 1_000_000, label: 'teste', intervalMs: 2000, durationMs: 30_000 };

describe('métricas de uma amostra', () => {
  it('chaves estáveis por componente: cpu., memory., gpu:<luid>., disk:<n>.', () => {
    const keys = flattenSample(sample(1, 10)).map((m) => m.key);
    expect(keys).toContain('cpu.usagePct');
    expect(keys).toContain('cpu.temperatureC');
    expect(keys).toContain('memory.usedPct');
    expect(keys).toContain('gpu:0x00000000_0x0000F5DB.temperatureC');
    expect(keys).toContain('gpu:0x00000000_0x00010AF5.busyPct');
    expect(keys).toContain('disk:0.temperatureC');
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('resumo de uma medição', () => {
  it('média, mínimo e máximo de cada leitura, e quantas leituras entraram', () => {
    const m = aggregateMeasurement([sample(1, 10), sample(2, 20), sample(3, 60)], meta);
    const cpu = m.metrics.find((x) => x.key === 'cpu.usagePct')!;
    expect(cpu).toMatchObject({ avg: 30, min: 10, max: 60, samples: 3, unit: '%' });
    expect(m.sampleCount).toBe(3);
    expect(m.id).toBe('m1');
  });

  it('o que NUNCA foi lido na janela vai para "indisponível" com o motivo, e não vira média de zeros', () => {
    const m = aggregateMeasurement([sample(1, 10), sample(2, 20)], meta);
    expect(m.metrics.find((x) => x.key === 'cpu.temperatureC')).toBeUndefined();
    const cpuTemp = m.unavailable.find((x) => x.key === 'cpu.temperatureC')!;
    expect(cpuTemp.reason).toMatch(/nenhuma zona térmica/);
    // GPU AMD: o Mago não lê temperatura dela
    const amdTemp = m.unavailable.find((x) => x.key === 'gpu:0x00000000_0x00010AF5.temperatureC')!;
    expect(amdTemp.reason).toMatch(/só consegue ler isso de GPUs NVIDIA/);
  });

  it('uma leitura que falhou em parte da janela conta só as leituras que existiram', () => {
    const m = aggregateMeasurement([sample(1, 10, 40), sample(2, 10, null), sample(3, 10, 50)], meta);
    const t = m.metrics.find((x) => x.key === 'gpu:0x00000000_0x0000F5DB.temperatureC')!;
    expect(t.samples).toBe(2);
    expect(t.avg).toBe(45);
  });

  it('guarda o consumo médio do próprio leitor e deixa claro que é de UM núcleo', () => {
    const m = aggregateMeasurement([sample(1, 10), sample(2, 10)], meta);
    expect(m.readerCpuPct).toBe(3.6);
    expect(aggregateMeasurement([], meta).readerCpuPct).toBeNull();
  });
});

function measurement(label: string, createdAt: number, cpu: number, extra: Partial<Measurement> = {}): Measurement {
  return { ...aggregateMeasurement([sample(createdAt, cpu), sample(createdAt + 1, cpu)], { ...meta, id: label, label, createdAt }), ...extra };
}

const run = (id: string, startedAt: number, extra: Partial<RunSummary> = {}): RunSummary => ({
  id,
  startedAt,
  finishedAt: startedAt + 5,
  status: 'completed',
  dryRun: false,
  titles: ['Ativar o TRIM'],
  counts: { applied: 1 },
  ...extra
});

describe('comparação de duas medições', () => {
  const before = measurement('antes', 1000, 30);
  const after = measurement('depois', 5000, 22);

  it('calcula a diferença das médias, na mesma unidade, sem dizer se é melhor ou pior', () => {
    const cmp = compareMeasurements(before, after, []);
    const cpu = cmp.changes.find((c) => c.key === 'cpu.usagePct')!;
    expect(cpu).toMatchObject({ before: 30, after: 22, delta: -8, unit: '%' });
    expect(JSON.stringify(cmp)).not.toMatch(/melhorou|piorou|ganho|mais rápido/i);
  });

  it('só compara o que existe nas duas; o resto aparece à parte (outra GPU, sensor que sumiu)', () => {
    const lessAfter: Measurement = { ...after, metrics: after.metrics.filter((m) => m.key !== 'memory.usedPct') };
    const cmp = compareMeasurements(before, lessAfter, []);
    expect(cmp.changes.find((c) => c.key === 'memory.usedPct')).toBeUndefined();
    expect(cmp.onlyInOne).toContainEqual({ key: 'memory.usedPct', label: 'Memória: uso', in: 'before' });
  });

  it('cita só as otimizações REAIS aplicadas entre as duas medições (simulação, falha e fora do intervalo não contam)', () => {
    const runs: RunSummary[] = [
      run('dentro', 3000),
      run('simulada', 3100, { dryRun: true, counts: { simulated: 1 } }),
      run('falhou', 3200, { status: 'failed', counts: { failed: 1 } }),
      run('antes-da-1a', 500),
      run('depois-da-2a', 9000),
      run('dentro-2', 4000, { titles: ['Trocar o plano de energia'] })
    ];
    const cmp = compareMeasurements(before, after, runs);
    expect(cmp.appliedBetween.map((r) => r.runId)).toEqual(['dentro', 'dentro-2']);
    expect(cmp.appliedBetween[1]!.titles).toEqual(['Trocar o plano de energia']);
  });

  it('a ordem escolhida não muda quais otimizações entram (vale o intervalo entre as duas)', () => {
    const cmp = compareMeasurements(after, before, [run('dentro', 3000)]);
    expect(cmp.appliedBetween.map((r) => r.runId)).toEqual(['dentro']);
  });

  it('traz sempre os avisos de que a diferença não prova a causa e de que não há "melhor" ou "pior"', () => {
    const cmp = compareMeasurements(before, after, []);
    for (const c of COMPARISON_CAVEATS) expect(cmp.caveats).toContain(c);
    expect(cmp.caveats.join(' ')).toMatch(/não prova que uma otimização a causou/);
    expect(cmp.caveats.join(' ')).toMatch(/não classifica as mudanças como melhores ou piores/);
  });

  it('avisa quando as janelas têm quantidades de leituras diferentes', () => {
    const cmp = compareMeasurements(before, { ...after, sampleCount: 15, intervalMs: 5000 }, []);
    expect(cmp.caveats.some((c) => /quantidades de leituras diferentes/.test(c))).toBe(true);
    expect(compareMeasurements(before, after, []).caveats.some((c) => /quantidades de leituras diferentes/.test(c))).toBe(false);
  });
});
