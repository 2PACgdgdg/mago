import type {
  MeasuredMetric,
  Measurement,
  MeasurementComparison,
  MetricChange,
  MetricUnit,
  MonitorSample,
  Reading
} from '@shared/monitor';
import type { RunSummary } from '@shared/optimization';

/** Uma métrica de uma amostra: com valor, ou indisponível (com o motivo). */
export interface FlatMetric {
  key: string;
  label: string;
  unit: MetricUnit;
  reading: Reading;
}

/**
 * Achata uma amostra em métricas com chave estável. Só entram as que servem para comparar (as de capacidade, como o
 * total de RAM, não mudam entre duas medições).
 */
export function flattenSample(sample: MonitorSample): FlatMetric[] {
  const out: FlatMetric[] = [];
  const add = (key: string, label: string, unit: MetricUnit, reading: Reading): void => {
    out.push({ key, label, unit, reading });
  };
  add('cpu.usagePct', 'CPU: uso', '%', sample.cpu.usagePct);
  add('cpu.effectiveMHz', 'CPU: frequência estimada', 'MHz', sample.cpu.effectiveMHz);
  add('cpu.temperatureC', 'CPU: temperatura', '°C', sample.cpu.temperatureC);
  add('memory.usedPct', 'Memória: uso', '%', sample.memory.usedPct);
  add('memory.usedMB', 'Memória: em uso', 'MB', sample.memory.usedMB);
  for (const g of sample.gpus) {
    const p = `gpu:${g.id}`;
    add(`${p}.busyPct`, `${g.name}: uso`, '%', g.busyPct);
    add(`${p}.vramUsedMB`, `${g.name}: memória de vídeo em uso`, 'MB', g.vramUsedMB);
    add(`${p}.temperatureC`, `${g.name}: temperatura`, '°C', g.temperatureC);
    add(`${p}.coreClockMHz`, `${g.name}: clock do núcleo`, 'MHz', g.coreClockMHz);
    add(`${p}.powerW`, `${g.name}: consumo`, 'W', g.powerW);
  }
  for (const d of sample.disks) {
    const p = `disk:${d.id}`;
    add(`${p}.busyPct`, `${d.name}: atividade`, '%', d.busyPct);
    add(`${p}.readMBps`, `${d.name}: leitura`, 'MB/s', d.readMBps);
    add(`${p}.writeMBps`, `${d.name}: gravação`, 'MB/s', d.writeMBps);
    add(`${p}.temperatureC`, `${d.name}: temperatura`, '°C', d.temperatureC);
  }
  return out;
}

const roundTo = (value: number, digits: number): number => {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
};

export interface AggregateInput {
  id: string;
  createdAt: number;
  label: string;
  intervalMs: number;
  durationMs: number;
}

/** Resume as amostras de uma janela: média, mínimo e máximo de cada métrica lida; o que nunca foi lido vira "indisponível". */
export function aggregateMeasurement(samples: readonly MonitorSample[], meta: AggregateInput): Measurement {
  const acc = new Map<string, { label: string; unit: MetricUnit; values: number[]; reason: string | null }>();
  for (const sample of samples) {
    for (const m of flattenSample(sample)) {
      const entry = acc.get(m.key) ?? { label: m.label, unit: m.unit, values: [], reason: null };
      if (m.reading.ok) entry.values.push(m.reading.value);
      else entry.reason = m.reading.reason;
      acc.set(m.key, entry);
    }
  }
  const metrics: MeasuredMetric[] = [];
  const unavailable: Measurement['unavailable'] = [];
  for (const [key, e] of acc) {
    if (e.values.length === 0) {
      unavailable.push({ key, label: e.label, reason: e.reason ?? 'Sem leitura na janela.' });
      continue;
    }
    const digits = e.unit === 'MB/s' ? 2 : 1;
    const sum = e.values.reduce((a, b) => a + b, 0);
    metrics.push({
      key,
      label: e.label,
      unit: e.unit,
      avg: roundTo(sum / e.values.length, digits),
      min: roundTo(Math.min(...e.values), digits),
      max: roundTo(Math.max(...e.values), digits),
      samples: e.values.length
    });
  }
  const readerValues = samples.flatMap((s) => (s.readerCpuPct.ok ? [s.readerCpuPct.value] : []));
  return {
    id: meta.id,
    createdAt: meta.createdAt,
    label: meta.label,
    durationMs: meta.durationMs,
    sampleCount: samples.length,
    intervalMs: meta.intervalMs,
    metrics,
    unavailable,
    readerCpuPct: readerValues.length === 0 ? null : roundTo(readerValues.reduce((a, b) => a + b, 0) / readerValues.length, 1)
  };
}

/** Avisos que acompanham TODA comparação: o que ela não prova. */
export const COMPARISON_CAVEATS: readonly string[] = [
  'Duas medições nunca são idênticas: o que estava aberto, a temperatura do ambiente e o uso do PC mudam os números. Uma diferença não prova que uma otimização a causou, e uma igualdade não prova que ela não teve efeito.',
  'Só entram na comparação as leituras que existem nas duas medições. O que faltou em uma delas aparece à parte, com o motivo.',
  'O Mago não classifica as mudanças como melhores ou piores: "menor" ou "maior" depende do que você quer (menos temperatura é bom; menos uso pode ser só menos trabalho feito).'
];

/** Compara duas medições. `runs` são as otimizações do histórico; só as reais, aplicadas entre as duas, são citadas. */
export function compareMeasurements(before: Measurement, after: Measurement, runs: readonly RunSummary[]): MeasurementComparison {
  const afterByKey = new Map(after.metrics.map((m) => [m.key, m]));
  const beforeKeys = new Set(before.metrics.map((m) => m.key));
  const changes: MetricChange[] = [];
  const onlyInOne: MeasurementComparison['onlyInOne'] = [];
  for (const b of before.metrics) {
    const a = afterByKey.get(b.key);
    if (a) {
      changes.push({
        key: b.key,
        label: b.label,
        unit: b.unit,
        before: b.avg,
        after: a.avg,
        delta: roundTo(a.avg - b.avg, b.unit === 'MB/s' ? 2 : 1)
      });
    } else {
      onlyInOne.push({ key: b.key, label: b.label, in: 'before' });
    }
  }
  for (const a of after.metrics) if (!beforeKeys.has(a.key)) onlyInOne.push({ key: a.key, label: a.label, in: 'after' });

  const from = Math.min(before.createdAt, after.createdAt);
  const to = Math.max(before.createdAt, after.createdAt);
  const applied = runs
    .filter((r) => !r.dryRun && (r.counts.applied ?? 0) > 0 && r.startedAt >= from && r.startedAt <= to)
    .sort((x, y) => x.startedAt - y.startedAt)
    .map((r) => ({ runId: r.id, startedAt: r.startedAt, titles: r.titles }));

  const caveats = [...COMPARISON_CAVEATS];
  if (before.intervalMs !== after.intervalMs || Math.abs(before.sampleCount - after.sampleCount) > 3) {
    caveats.push('As duas medições têm quantidades de leituras diferentes; as médias continuam comparáveis, mas os mínimos e máximos podem não ser.');
  }
  return { before, after, changes, onlyInOne, appliedBetween: applied, caveats };
}
