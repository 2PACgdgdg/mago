import { z } from 'zod';
import type {
  CpuSample,
  DiskSample,
  FanSample,
  FlagReading,
  GpuSample,
  GpuVendor,
  MemorySample,
  MonitorHello,
  MonitorSample,
  Reading
} from '@shared/monitor';
import type { NvidiaLiveResult, NvidiaLiveRow } from './nvidia-live';

/* ───────── Linhas escritas por monitor-sampler.ps1 ───────── */

const num = z.number().finite();
const nullableNum = num.nullable().optional();
const failed = z.object({ ok: z.literal(false), error: z.string() });

const helloSchema = z.object({
  type: z.literal('hello'),
  logicalProcessors: z.number().int().min(0),
  fanDevices: z.number().int().min(0),
  thermalZones: z.number().int().min(0),
  adapters: z.array(z.object({ name: z.string(), vendorId: z.string().nullable(), luid: z.string().nullable() })),
  disks: z.array(z.object({ id: z.string(), name: z.string() }))
});

const cpuSchema = z.union([
  z.object({
    ok: z.literal(true),
    utility: num,
    performance: num,
    frequency: num,
    threads: z.array(z.object({ u: num, p: num }))
  }),
  failed
]);
const memorySchema = z.union([
  z.object({ ok: z.literal(true), totalKB: num, freeKB: num, virtualTotalKB: num, virtualFreeKB: num }),
  failed
]);
const gpuSchema = z.union([
  z.object({
    ok: z.literal(true),
    adapters: z.array(
      z.object({ luid: z.string(), dedicatedBytes: nullableNum, sharedBytes: nullableNum, busyPct: nullableNum, engine3dPct: nullableNum })
    )
  }),
  failed
]);
const disksSchema = z.union([
  z.object({
    ok: z.literal(true),
    items: z.array(
      z.object({
        id: z.string(),
        volumes: z.string(),
        busyPct: num,
        readBps: num,
        writeBps: num,
        queue: num,
        tempC: nullableNum
      })
    ),
    tempError: z.string().nullable().optional()
  }),
  failed
]);

const sampleSchema = z.object({
  type: z.literal('sample'),
  t: num,
  cpu: cpuSchema,
  memory: memorySchema,
  gpu: gpuSchema,
  disks: disksSchema,
  readerCpuPct: nullableNum
});

export type RawHello = z.infer<typeof helloSchema>;
export type RawSample = z.infer<typeof sampleSchema>;
export type MonitorLine = { kind: 'hello'; hello: RawHello } | { kind: 'sample'; sample: RawSample };

/** Interpreta uma linha do leitor. Devolve null para qualquer coisa que não seja uma linha válida do Mago. */
export function parseMonitorLine(line: string): MonitorLine | null {
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    return null;
  }
  const hello = helloSchema.safeParse(json);
  if (hello.success) return { kind: 'hello', hello: hello.data };
  const sample = sampleSchema.safeParse(json);
  if (sample.success) return { kind: 'sample', sample: sample.data };
  return null;
}

/* ───────── Leituras ───────── */

const MIB = 1024 * 1024;

const live = (value: number): Reading => ({ ok: true, value });
const missing = (reason: string): Reading => ({ ok: false, reason });
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const round = (value: number, digits = 1): number => {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
};
const flag = (value: boolean | null, reason: string): FlagReading => (value === null ? { ok: false, reason } : { ok: true, value });
const reasonOf = (error: string): string => `Falha ao ler: ${error.length > 160 ? `${error.slice(0, 157)}...` : error}`;

export function vendorOf(vendorId: string | null): GpuVendor {
  switch ((vendorId ?? '').toUpperCase()) {
    case '10DE':
      return 'nvidia';
    case '1002':
      return 'amd';
    case '8086':
      return 'intel';
    default:
      return 'other';
  }
}

export function buildHello(raw: RawHello): MonitorHello {
  return {
    logicalProcessors: raw.logicalProcessors,
    fanDevices: raw.fanDevices,
    thermalZones: raw.thermalZones,
    adapters: raw.adapters.map((a) => ({ id: a.luid, name: a.name, vendor: vendorOf(a.vendorId) })),
    disks: raw.disks
  };
}

export function cpuTemperatureReason(hello: MonitorHello | null): string {
  const zones = hello?.thermalZones ?? 0;
  if (zones > 0) {
    return `O Windows lista ${zones} zona(s) térmica(s) ACPI, mas elas não representam a temperatura do processador; o Mago não as mostra como se fossem. O Mago não instala drivers de sensor nem estima este valor.`;
  }
  return 'O Windows não informou nenhuma leitura de temperatura da CPU neste PC (nenhuma zona térmica listada). O Mago não instala drivers de sensor nem estima este valor.';
}

export function systemFansReason(hello: MonitorHello | null): string {
  const fans = hello?.fanDevices ?? 0;
  if (fans > 0) {
    return `O Windows lista ${fans} ventoinha(s), mas a classe Win32_Fan só traz a velocidade pedida (DesiredSpeed), não a medida por um tacômetro; o Mago não a mostra como se fosse a velocidade real.`;
  }
  return 'O Windows não listou nenhuma ventoinha neste PC (Win32_Fan vazio), e o Mago não lê a velocidade das ventoinhas da placa-mãe nem da CPU.';
}

function buildCpu(raw: RawSample['cpu'], hello: MonitorHello | null): CpuSample {
  const temperatureC = missing(cpuTemperatureReason(hello));
  if (!raw.ok) {
    const reason = reasonOf(raw.error);
    return { usagePct: missing(reason), threads: [], nominalMHz: missing(reason), effectiveMHz: missing(reason), temperatureC };
  }
  const nominal = raw.frequency > 0 ? live(round(raw.frequency, 0)) : missing('O Windows informou frequência nominal 0.');
  const effective =
    raw.frequency > 0 && raw.performance > 0
      ? live(round((raw.frequency * raw.performance) / 100, 0))
      : missing('O Windows não informou o desempenho do processador (% Processor Performance).');
  return {
    usagePct: live(round(clamp(raw.utility, 0, 100))),
    threads: raw.threads.map((t) => round(clamp(t.u, 0, 100))),
    nominalMHz: nominal,
    effectiveMHz: effective,
    temperatureC
  };
}

function buildMemory(raw: RawSample['memory']): MemorySample {
  if (!raw.ok) {
    const reason = reasonOf(raw.error);
    return { totalMB: missing(reason), usedMB: missing(reason), availableMB: missing(reason), usedPct: missing(reason), virtualUsedMB: missing(reason), virtualTotalMB: missing(reason) };
  }
  const totalMB = raw.totalKB / 1024;
  const availableMB = raw.freeKB / 1024;
  const usedMB = Math.max(0, totalMB - availableMB);
  const virtualTotalMB = raw.virtualTotalKB / 1024;
  const virtualUsedMB = Math.max(0, virtualTotalMB - raw.virtualFreeKB / 1024);
  return {
    totalMB: live(round(totalMB, 0)),
    usedMB: live(round(usedMB, 0)),
    availableMB: live(round(availableMB, 0)),
    usedPct: totalMB > 0 ? live(round(clamp((100 * usedMB) / totalMB, 0, 100))) : missing('O Windows informou memória total 0.'),
    virtualUsedMB: live(round(virtualUsedMB, 0)),
    virtualTotalMB: live(round(virtualTotalMB, 0))
  };
}

const noVendorSensor = (vendor: GpuVendor): string =>
  vendor === 'nvidia'
    ? 'O nvidia-smi não informou este valor para esta GPU.'
    : 'Não lido: o Mago só consegue ler isso de GPUs NVIDIA (pelo nvidia-smi). Para esta GPU, os contadores do Windows informam uso e memória, mas não temperatura, clock, consumo nem ventoinha.';

interface GpuCounters {
  dedicatedBytes: number | null;
  sharedBytes: number | null;
  busyPct: number | null;
  engine3dPct: number | null;
}

function emptyGpu(id: string, name: string, vendor: GpuVendor, reason: string): GpuSample {
  const m = missing(reason);
  const f: FlagReading = { ok: false, reason };
  return {
    id,
    name,
    vendor,
    busyPct: m,
    engine3dPct: m,
    vendorBusyPct: m,
    vramUsedMB: m,
    vramTotalMB: m,
    sharedMemoryUsedMB: m,
    temperatureC: m,
    coreClockMHz: m,
    memoryClockMHz: m,
    powerW: m,
    powerLimitW: m,
    fanPct: m,
    limitedByTemperature: f,
    limitedByPower: f,
    sources: []
  };
}

function applyCounters(gpu: GpuSample, c: GpuCounters): GpuSample {
  const out = { ...gpu, sources: [...gpu.sources, 'contadores de GPU do Windows'] };
  out.busyPct = c.busyPct === null ? missing('O Windows não informou a atividade dos motores desta GPU.') : live(round(clamp(c.busyPct, 0, 100)));
  out.engine3dPct = c.engine3dPct === null ? missing('Nenhum motor 3D ativo foi listado pelo Windows para esta GPU.') : live(round(clamp(c.engine3dPct, 0, 100)));
  out.vramUsedMB = c.dedicatedBytes === null ? missing('O Windows não informou a memória dedicada em uso.') : live(round(c.dedicatedBytes / MIB, 0));
  out.sharedMemoryUsedMB = c.sharedBytes === null ? missing('O Windows não informou a memória compartilhada em uso.') : live(round(c.sharedBytes / MIB, 0));
  out.vramTotalMB = missing('Os contadores de memória do Windows informam só o uso, não o total.');
  return out;
}

function applyNvidia(gpu: GpuSample, row: NvidiaLiveRow): GpuSample {
  const orMissing = (v: number | null, what: string): Reading => (v === null ? missing(`O nvidia-smi não informou ${what} para esta GPU.`) : live(v));
  return {
    ...gpu,
    sources: [...gpu.sources, 'nvidia-smi'],
    vendorBusyPct: orMissing(row.utilizationPct === null ? null : round(clamp(row.utilizationPct, 0, 100)), 'o uso'),
    // O nvidia-smi dá o total e o uso na mesma conta; para NVIDIA ele é a fonte da VRAM.
    vramUsedMB: orMissing(row.memoryUsedMB, 'a memória em uso'),
    vramTotalMB: orMissing(row.memoryTotalMB, 'a memória total'),
    temperatureC: orMissing(row.temperatureC, 'a temperatura'),
    coreClockMHz: orMissing(row.coreClockMHz, 'o clock do núcleo'),
    memoryClockMHz: orMissing(row.memoryClockMHz, 'o clock da memória'),
    powerW: orMissing(row.powerW, 'o consumo'),
    powerLimitW: orMissing(row.powerLimitW, 'o limite de potência'),
    fanPct: orMissing(row.fanPct, 'a ventoinha (muitas placas e notebooks não a informam)'),
    limitedByTemperature: flag(row.thermalSlowdown, 'O driver não informou se há limitação por temperatura.'),
    limitedByPower: flag(row.powerCap, 'O driver não informou se há limitação por potência.')
  };
}

function buildGpus(raw: RawSample['gpu'], hello: MonitorHello | null, nvidia: NvidiaLiveResult | null): { gpus: GpuSample[]; unmatched: number } {
  const adapters = (hello?.adapters ?? []).filter((a) => a.vendor !== 'other' || a.id !== null);
  const counters = new Map<string, GpuCounters>();
  if (raw.ok) {
    for (const a of raw.adapters) {
      counters.set(a.luid, { dedicatedBytes: a.dedicatedBytes ?? null, sharedBytes: a.sharedBytes ?? null, busyPct: a.busyPct ?? null, engine3dPct: a.engine3dPct ?? null });
    }
  }
  const knownIds = new Set(adapters.map((a) => a.id).filter((id): id is string => id !== null));
  const unmatched = raw.ok ? [...counters.keys()].filter((luid) => !knownIds.has(luid)).length : 0;

  const gpus: GpuSample[] = [];
  const nvidiaAdapterIndexes: number[] = [];
  for (const a of adapters) {
    const id = a.id ?? `adapter:${gpus.length}`;
    let gpu = emptyGpu(id, a.name, a.vendor, 'Sem leitura.');
    if (!raw.ok) {
      gpu = emptyGpu(id, a.name, a.vendor, reasonOf(raw.error));
    } else {
      const c = a.id === null ? undefined : counters.get(a.id);
      if (c) gpu = applyCounters(gpu, c);
      else if (a.vendor === 'other') continue; // adaptador sem contadores nem fabricante conhecido (ex.: exibição remota)
      else gpu = emptyGpu(id, a.name, a.vendor, 'O Windows não listou contadores para este adaptador.');
    }
    // Valores que só o nvidia-smi dá: para as demais GPUs, dizem claramente que não são lidos.
    const reason = noVendorSensor(a.vendor);
    gpu = {
      ...gpu,
      vendorBusyPct: missing(reason),
      temperatureC: missing(reason),
      coreClockMHz: missing(reason),
      memoryClockMHz: missing(reason),
      powerW: missing(reason),
      powerLimitW: missing(reason),
      fanPct: missing(reason),
      limitedByTemperature: { ok: false, reason },
      limitedByPower: { ok: false, reason },
      vramTotalMB: gpu.vramTotalMB
    };
    if (a.vendor === 'nvidia') nvidiaAdapterIndexes.push(gpus.length);
    gpus.push(gpu);
  }

  // Liga as linhas do nvidia-smi às GPUs NVIDIA do Windows (pela ordem; com uma só de cada, é exato).
  if (nvidia?.found) {
    nvidia.rows.forEach((row, i) => {
      const at = nvidiaAdapterIndexes[i];
      if (at !== undefined) {
        gpus[at] = applyNvidia(gpus[at]!, row);
      } else {
        gpus.push(applyNvidia(emptyGpu(`nvidia:${row.index}`, row.name, 'nvidia', 'Sem leitura dos contadores do Windows para esta GPU.'), row));
      }
    });
  } else {
    const reason = nvidia ? nvidia.reason : 'O nvidia-smi ainda não foi consultado.';
    for (const at of nvidiaAdapterIndexes) {
      const g = gpus[at]!;
      const m = missing(reason);
      gpus[at] = {
        ...g,
        vendorBusyPct: m,
        vramTotalMB: m,
        temperatureC: m,
        coreClockMHz: m,
        memoryClockMHz: m,
        powerW: m,
        powerLimitW: m,
        fanPct: m,
        limitedByTemperature: { ok: false, reason },
        limitedByPower: { ok: false, reason }
      };
    }
  }
  return { gpus, unmatched };
}

function buildDisks(raw: RawSample['disks'], hello: MonitorHello | null): DiskSample[] {
  if (!raw.ok) return [];
  const names = new Map((hello?.disks ?? []).map((d) => [d.id, d.name]));
  return raw.items.map((d) => {
    const temp: Reading =
      d.tempC === null || d.tempC === undefined
        ? missing(raw.tempError ? `Falha ao ler a temperatura: ${raw.tempError.slice(0, 120)}` : 'O disco não informou a temperatura ao Windows (Get-StorageReliabilityCounter sem valor).')
        : live(d.tempC);
    return {
      id: d.id,
      name: names.get(d.id) ?? `Disco ${d.id}`,
      volumes: d.volumes,
      busyPct: live(round(clamp(d.busyPct, 0, 100))),
      readMBps: live(round(d.readBps / MIB, 2)),
      writeMBps: live(round(d.writeBps / MIB, 2)),
      queueLength: live(round(d.queue, 1)),
      temperatureC: temp
    };
  });
}

function buildFans(gpus: GpuSample[], hello: MonitorHello | null): FanSample {
  return {
    gpus: gpus.map((g) => ({ gpuId: g.id, name: g.name, pct: g.fanPct })),
    system: missing(systemFansReason(hello))
  };
}

/** Junta a leitura do script, o que o nvidia-smi informou e o que se sabe do computador numa amostra da interface. */
export function buildSample(raw: RawSample, hello: MonitorHello | null, nvidia: NvidiaLiveResult | null): MonitorSample {
  const { gpus, unmatched } = buildGpus(raw.gpu, hello, nvidia);
  return {
    at: raw.t,
    cpu: buildCpu(raw.cpu, hello),
    memory: buildMemory(raw.memory),
    gpus,
    disks: buildDisks(raw.disks, hello),
    fans: buildFans(gpus, hello),
    readerCpuPct: raw.readerCpuPct === null || raw.readerCpuPct === undefined ? missing('Ainda sem ciclo anterior para medir.') : live(raw.readerCpuPct),
    unmatchedGpuCounters: unmatched
  };
}
