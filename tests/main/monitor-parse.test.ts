import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MonitorHello, MonitorSample, Reading } from '../../src/shared/monitor';
import { parseNvidiaLive, BASE_FIELDS, THROTTLE_FIELDS, type NvidiaLiveResult, type NvidiaLiveRow } from '../../src/main/monitor/nvidia-live';
import { buildHello, buildSample, cpuTemperatureReason, parseMonitorLine, systemFansReason, vendorOf, type RawHello, type RawSample } from '../../src/main/monitor/parse';

/** Linhas escritas de verdade por monitor-sampler.ps1 neste computador (modelos de componentes; sem número de série). */
const lines = readFileSync(path.resolve(import.meta.dirname, '..', 'fixtures', 'monitor', 'real-sampler.ndjson'), 'utf8').split(/\r?\n/).filter(Boolean);

function load(): { hello: RawHello; first: RawSample; second: RawSample } {
  const parsed = lines.map((l) => parseMonitorLine(l));
  const hello = parsed[0];
  const first = parsed[1];
  const second = parsed[2];
  if (hello?.kind !== 'hello' || first?.kind !== 'sample' || second?.kind !== 'sample') throw new Error('fixture inválida');
  return { hello: hello.hello, first: first.sample, second: second.sample };
}

const NVIDIA_ROW: NvidiaLiveRow = {
  index: 0,
  name: 'NVIDIA GeForce RTX 5060',
  temperatureC: 39,
  utilizationPct: 6,
  memoryUsedMB: 3828,
  memoryTotalMB: 8151,
  powerW: 30.9,
  powerLimitW: 145,
  fanPct: 30,
  coreClockMHz: 2820,
  memoryClockMHz: 14001,
  thermalSlowdown: false,
  powerCap: true
};
const NVIDIA_OK: NvidiaLiveResult = { found: true, rows: [NVIDIA_ROW] };

const val = (r: Reading): number => {
  if (!r.ok) throw new Error(`esperava valor, veio indisponível: ${r.reason}`);
  return r.value;
};
const why = (r: Reading | { ok: boolean; reason?: string }): string => {
  if (r.ok) throw new Error('esperava indisponível');
  return (r as { reason: string }).reason;
};

describe('linhas do leitor (monitor-sampler.ps1)', () => {
  it('as linhas reais do leitor são aceitas: 1 de apresentação e as leituras', () => {
    const { hello, first, second } = load();
    expect(hello.logicalProcessors).toBe(24);
    expect(hello.adapters.map((a) => a.name)).toEqual(['AMD Radeon(TM) Graphics', 'NVIDIA GeForce RTX 5060']);
    expect(first.cpu.ok && first.cpu.threads.length).toBe(24);
    expect(second.t).toBeGreaterThan(first.t);
  });

  it('recusa o que não é uma linha do Mago: texto solto, JSON de outro formato, tipos errados', () => {
    expect(parseMonitorLine('Olá')).toBeNull();
    expect(parseMonitorLine('{}')).toBeNull();
    expect(parseMonitorLine('{"type":"sample"}')).toBeNull();
    expect(parseMonitorLine('{"type":"hello","logicalProcessors":"24"}')).toBeNull();
    const broken = JSON.parse(lines[1]!) as Record<string, unknown>;
    broken['cpu'] = { ok: true, utility: 'muito', performance: 1, frequency: 1, threads: [] };
    expect(parseMonitorLine(JSON.stringify(broken))).toBeNull();
    const nan = JSON.parse(lines[1]!) as Record<string, unknown>;
    nan['t'] = null;
    expect(parseMonitorLine(JSON.stringify(nan))).toBeNull();
  });

  it('o fabricante da GPU sai do identificador PCI (10DE NVIDIA, 1002 AMD, 8086 Intel)', () => {
    expect(vendorOf('10DE')).toBe('nvidia');
    expect(vendorOf('10de')).toBe('nvidia');
    expect(vendorOf('1002')).toBe('amd');
    expect(vendorOf('8086')).toBe('intel');
    expect(vendorOf('1414')).toBe('other');
    expect(vendorOf(null)).toBe('other');
  });
});

describe('CPU e memória', () => {
  const { hello: rawHello, first } = load();
  const hello: MonitorHello = buildHello(rawHello);
  const sample = buildSample(first, hello, NVIDIA_OK);

  it('uso total, uso de cada processador lógico e frequência nominal vêm do Windows', () => {
    expect(val(sample.cpu.usagePct)).toBe(34);
    expect(sample.cpu.threads).toHaveLength(24);
    expect(sample.cpu.threads[14]).toBe(67);
    expect(val(sample.cpu.nominalMHz)).toBe(4700);
  });

  it('a frequência atual é ESTIMATIVA = nominal × desempenho do processador (110 % de 4700 MHz = 5170 MHz)', () => {
    expect(val(sample.cpu.effectiveMHz)).toBe(5170);
  });

  it('sem frequência ou sem desempenho informados, a estimativa é "indisponível", não zero', () => {
    const noFreq = buildSample({ ...first, cpu: { ok: true, utility: 10, performance: 100, frequency: 0, threads: [] } }, hello, NVIDIA_OK);
    expect(noFreq.cpu.effectiveMHz.ok).toBe(false);
    expect(noFreq.cpu.nominalMHz.ok).toBe(false);
    const noPerf = buildSample({ ...first, cpu: { ok: true, utility: 10, performance: 0, frequency: 4700, threads: [] } }, hello, NVIDIA_OK);
    expect(noPerf.cpu.effectiveMHz.ok).toBe(false);
    expect(why(noPerf.cpu.effectiveMHz)).toMatch(/Processor Performance/);
  });

  it('o uso é limitado a 0–100 (o contador do Windows pode passar de 100 com frequência acima da nominal)', () => {
    const over = buildSample({ ...first, cpu: { ok: true, utility: 131, performance: 120, frequency: 3000, threads: [{ u: 140, p: 120 }, { u: -2, p: 120 }] } }, hello, NVIDIA_OK);
    expect(val(over.cpu.usagePct)).toBe(100);
    expect(over.cpu.threads).toEqual([100, 0]);
  });

  it('a temperatura da CPU NUNCA é inventada: sempre indisponível, com o motivo do que o Windows informou', () => {
    expect(sample.cpu.temperatureC.ok).toBe(false);
    expect(why(sample.cpu.temperatureC)).toMatch(/nenhuma zona térmica/);
    expect(why(sample.cpu.temperatureC)).toMatch(/não instala drivers de sensor nem estima/);
    // Com zonas ACPI listadas, elas ainda não viram "temperatura da CPU".
    const withZones = buildSample(first, { ...hello, thermalZones: 2 }, NVIDIA_OK);
    expect(withZones.cpu.temperatureC.ok).toBe(false);
    expect(why(withZones.cpu.temperatureC)).toMatch(/2 zona\(s\) térmica\(s\) ACPI/);
    expect(cpuTemperatureReason(null)).toMatch(/nenhuma zona térmica/);
  });

  it('memória: total, em uso, disponível e porcentagem são consistentes entre si (KB do Windows → MB)', () => {
    const m = sample.memory;
    expect(val(m.totalMB)).toBe(Math.round(32675180 / 1024));
    expect(val(m.availableMB)).toBe(Math.round(9683804 / 1024));
    expect(val(m.usedMB)).toBeCloseTo(val(m.totalMB) - val(m.availableMB), -1);
    expect(val(m.usedPct)).toBeCloseTo((100 * val(m.usedMB)) / val(m.totalMB), 0);
    expect(val(m.virtualTotalMB)).toBe(Math.round(38180204 / 1024));
    expect(val(m.virtualUsedMB)).toBe(Math.round((38180204 - 8578684) / 1024));
  });

  it('falha da seção inteira vira "indisponível" em todas as leituras dela, com o erro, e não zero', () => {
    const broken = buildSample(
      { ...first, cpu: { ok: false, error: 'Acesso negado' }, memory: { ok: false, error: 'WMI fora do ar' } },
      hello,
      NVIDIA_OK
    );
    expect(why(broken.cpu.usagePct)).toBe('Falha ao ler: Acesso negado');
    expect(broken.cpu.threads).toEqual([]);
    for (const r of Object.values(broken.memory)) expect((r as Reading).ok).toBe(false);
    expect(why(broken.memory.usedPct)).toBe('Falha ao ler: WMI fora do ar');
  });
});

describe('GPUs', () => {
  const { hello: rawHello, first } = load();
  const hello = buildHello(rawHello);
  const sample = buildSample(first, hello, NVIDIA_OK);
  const amd = sample.gpus.find((g) => g.vendor === 'amd')!;
  const nvidia = sample.gpus.find((g) => g.vendor === 'nvidia')!;

  it('cada contador do Windows vai para a GPU certa (pelo LUID), sem misturar as duas placas', () => {
    expect(sample.gpus.map((g) => g.name)).toEqual(['AMD Radeon(TM) Graphics', 'NVIDIA GeForce RTX 5060']);
    expect(val(amd.busyPct)).toBe(0);
    expect(val(nvidia.busyPct)).toBe(29);
    expect(val(nvidia.engine3dPct)).toBe(29);
    expect(val(amd.sharedMemoryUsedMB)).toBe(Math.round(29708288 / 1048576));
  });

  it('o contador sem GPU correspondente (renderizador por software) é ignorado e contado, não mostrado como GPU', () => {
    expect(sample.unmatchedGpuCounters).toBe(1);
    expect(sample.gpus).toHaveLength(2);
  });

  it('GPU NVIDIA: temperatura, clocks, consumo, ventoinha e limitações vêm do nvidia-smi', () => {
    expect(val(nvidia.temperatureC)).toBe(39);
    expect(val(nvidia.coreClockMHz)).toBe(2820);
    expect(val(nvidia.memoryClockMHz)).toBe(14001);
    expect(val(nvidia.powerW)).toBe(30.9);
    expect(val(nvidia.powerLimitW)).toBe(145);
    expect(val(nvidia.fanPct)).toBe(30);
    expect(nvidia.limitedByTemperature).toEqual({ ok: true, value: false });
    expect(nvidia.limitedByPower).toEqual({ ok: true, value: true });
    expect(val(nvidia.vendorBusyPct)).toBe(6);
    expect(nvidia.sources).toEqual(['contadores de GPU do Windows', 'nvidia-smi']);
  });

  it('para NVIDIA, a memória de vídeo (usada e total) vem do nvidia-smi, na mesma conta', () => {
    expect(val(nvidia.vramUsedMB)).toBe(3828);
    expect(val(nvidia.vramTotalMB)).toBe(8151);
  });

  it('GPU que não é NVIDIA: só uso e memória; temperatura, clock, consumo e ventoinha são "indisponíveis" com o motivo', () => {
    for (const r of [amd.temperatureC, amd.coreClockMHz, amd.memoryClockMHz, amd.powerW, amd.powerLimitW, amd.fanPct, amd.vendorBusyPct]) {
      expect(r.ok).toBe(false);
      expect(why(r)).toMatch(/só consegue ler isso de GPUs NVIDIA/);
    }
    expect(amd.limitedByTemperature.ok).toBe(false);
    expect(amd.limitedByPower.ok).toBe(false);
    expect(why(amd.vramTotalMB)).toMatch(/só o uso, não o total/);
    expect(amd.sources).toEqual(['contadores de GPU do Windows']);
  });

  it('sem nvidia-smi, a GPU NVIDIA mantém o que o Windows informa e o resto fica indisponível com o motivo da ferramenta', () => {
    const missing = buildSample(first, hello, { found: false, reason: 'nvidia-smi não encontrado.' });
    const g = missing.gpus.find((x) => x.vendor === 'nvidia')!;
    expect(val(g.busyPct)).toBe(29);
    expect(val(g.vramUsedMB)).toBe(Math.round(4094672896 / 1048576)); // contador do Windows
    expect(why(g.temperatureC)).toBe('nvidia-smi não encontrado.');
    expect(why(g.vramTotalMB)).toBe('nvidia-smi não encontrado.');
    expect(why(g.fanPct)).toBe('nvidia-smi não encontrado.');
  });

  it('campos que o nvidia-smi não informa (ex.: notebook sem ventoinha própria) ficam indisponíveis, não zero', () => {
    const row = { ...NVIDIA_ROW, fanPct: null, powerW: null, thermalSlowdown: null };
    const g = buildSample(first, hello, { found: true, rows: [row] }).gpus.find((x) => x.vendor === 'nvidia')!;
    expect(g.fanPct.ok).toBe(false);
    expect(why(g.fanPct)).toMatch(/não informou a ventoinha/);
    expect(g.powerW.ok).toBe(false);
    expect(g.limitedByTemperature.ok).toBe(false);
    expect(val(g.temperatureC)).toBe(39);
  });

  it('falha dos contadores de GPU do Windows: as GPUs continuam listadas, com tudo "indisponível" e o erro', () => {
    const broken = buildSample({ ...first, gpu: { ok: false, error: 'classe inexistente' } }, hello, NVIDIA_OK);
    expect(broken.gpus.map((g) => g.name)).toEqual(['AMD Radeon(TM) Graphics', 'NVIDIA GeForce RTX 5060']);
    const a = broken.gpus.find((g) => g.vendor === 'amd')!;
    expect(why(a.busyPct)).toBe('Falha ao ler: classe inexistente');
    const n = broken.gpus.find((g) => g.vendor === 'nvidia')!;
    expect(n.busyPct.ok).toBe(false);
    expect(val(n.temperatureC)).toBe(39); // o nvidia-smi continua valendo
  });

  it('uma GPU NVIDIA que só o nvidia-smi conhece (sem adaptador no Windows) aparece como tal', () => {
    const noAdapters = buildSample(first, { ...hello, adapters: [] }, NVIDIA_OK);
    expect(noAdapters.gpus).toHaveLength(1);
    expect(noAdapters.gpus[0]!.id).toBe('nvidia:0');
    expect(val(noAdapters.gpus[0]!.temperatureC)).toBe(39);
    expect(noAdapters.gpus[0]!.busyPct.ok).toBe(false);
  });
});

describe('discos e ventoinhas', () => {
  const { hello: rawHello, first, second } = load();
  const hello = buildHello(rawHello);

  it('cada disco leva o nome do Windows, as letras de unidade e a temperatura que o próprio disco informou', () => {
    const { disks } = buildSample(second, hello, NVIDIA_OK);
    expect(disks.map((d) => d.name)).toEqual(['ADATA LEGEND 860', 'NE-1TB 2280']);
    expect(disks[0]!.volumes).toBe('C: D:');
    expect(val(disks[0]!.temperatureC)).toBe(53);
    expect(val(disks[1]!.temperatureC)).toBe(49);
  });

  it('bytes por segundo viram MB/s (1 MB = 1024 × 1024 bytes)', () => {
    const d = buildSample(second, hello, NVIDIA_OK).disks[0]!;
    expect(val(d.readMBps)).toBeCloseTo(1554937 / 1048576, 2);
    expect(val(d.writeMBps)).toBeCloseTo(3595792 / 1048576, 2);
  });

  it('disco sem temperatura: "indisponível" com o motivo (e o erro, se houve), nunca 0 °C', () => {
    const noTemp = JSON.parse(JSON.stringify(first)) as RawSample;
    if (!noTemp.disks.ok) throw new Error('fixture');
    noTemp.disks.items[0]!.tempC = null;
    const d = buildSample(noTemp, hello, NVIDIA_OK).disks[0]!;
    expect(d.temperatureC.ok).toBe(false);
    expect(why(d.temperatureC)).toMatch(/não informou a temperatura/);
    noTemp.disks.tempError = 'Acesso negado';
    expect(why(buildSample(noTemp, hello, NVIDIA_OK).disks[0]!.temperatureC)).toMatch(/Falha ao ler a temperatura: Acesso negado/);
  });

  it('ventoinhas da placa-mãe e da CPU: NUNCA lidas; o motivo diz o que o Windows lista e que a classe só traz a velocidade pedida', () => {
    const fans = buildSample(first, hello, NVIDIA_OK).fans;
    expect(fans.system.ok).toBe(false);
    expect(why(fans.system)).toMatch(/Win32_Fan vazio/);
    expect(systemFansReason({ ...hello, fanDevices: 2 })).toMatch(/2 ventoinha\(s\).*DesiredSpeed.*não a medida/);
  });

  it('a ventoinha da GPU NVIDIA é a velocidade PRETENDIDA em %, e GPUs sem esse dado ficam indisponíveis', () => {
    const fans = buildSample(first, hello, NVIDIA_OK).fans;
    const nv = fans.gpus.find((f) => f.name.includes('NVIDIA'))!;
    expect(nv.pct).toEqual({ ok: true, value: 30 });
    const amd = fans.gpus.find((f) => f.name.includes('AMD'))!;
    expect(amd.pct.ok).toBe(false);
  });

  it('o consumo do próprio leitor: ausente no 1º ciclo, medido nos seguintes', () => {
    expect(buildSample(first, hello, NVIDIA_OK).readerCpuPct.ok).toBe(false);
    expect(val(buildSample(second, hello, NVIDIA_OK).readerCpuPct)).toBe(3.6);
  });
});

describe('invariante: nenhuma leitura é inventada', () => {
  it('em toda amostra possível desta fixture, leituras indisponíveis têm motivo e valores vivos são números finitos', () => {
    const { hello: rawHello, first, second } = load();
    const hello = buildHello(rawHello);
    const variants: Array<[RawSample, NvidiaLiveResult | null]> = [
      [first, NVIDIA_OK],
      [second, NVIDIA_OK],
      [first, null],
      [first, { found: false, reason: 'sem nvidia-smi' }],
      [{ ...first, gpu: { ok: false, error: 'x' } }, NVIDIA_OK]
    ];
    const check = (value: unknown, path: string): void => {
      if (value === null || typeof value !== 'object') return;
      const o = value as Record<string, unknown>;
      if (typeof o['ok'] === 'boolean') {
        if (o['ok']) {
          const v = o['value'];
          expect(typeof v === 'number' ? Number.isFinite(v) : typeof v === 'boolean', `${path}: valor vivo inválido`).toBe(true);
        } else {
          expect(typeof o['reason'] === 'string' && (o['reason'] as string).length > 10, `${path}: indisponível sem motivo`).toBe(true);
        }
        return;
      }
      for (const [k, v] of Object.entries(o)) check(v, `${path}.${k}`);
    };
    for (const [raw, nvidia] of variants) check(buildSample(raw, hello, nvidia) satisfies MonitorSample, 'amostra');
  });
});

describe('nvidia-smi (leitura ao vivo)', () => {
  it('lê a linha de consulta básica na ordem exata dos campos', () => {
    expect(BASE_FIELDS).toHaveLength(11);
    const csv = '0, NVIDIA GeForce RTX 5060, 39, 6, 3828, 8151, 30.92, 145.00, 30, 2820, 14001\n';
    const [row] = parseNvidiaLive(csv, false);
    expect(row).toMatchObject({ index: 0, name: 'NVIDIA GeForce RTX 5060', temperatureC: 39, utilizationPct: 6, memoryUsedMB: 3828, memoryTotalMB: 8151, powerW: 30.92, powerLimitW: 145, fanPct: 30, coreClockMHz: 2820, memoryClockMHz: 14001 });
    expect(row?.thermalSlowdown).toBeNull();
  });

  it('com os campos de limitação: térmica por hardware OU por software conta como limitação por temperatura', () => {
    expect(THROTTLE_FIELDS).toHaveLength(3);
    const base = '0, X, 39, 6, 1, 2, 3, 4, 5, 6, 7';
    expect(parseNvidiaLive(`${base}, Not Active, Not Active, Not Active`, true)[0]).toMatchObject({ thermalSlowdown: false, powerCap: false });
    expect(parseNvidiaLive(`${base}, Active, Not Active, Not Active`, true)[0]).toMatchObject({ thermalSlowdown: true });
    expect(parseNvidiaLive(`${base}, Not Active, Active, Active`, true)[0]).toMatchObject({ thermalSlowdown: true, powerCap: true });
    expect(parseNvidiaLive(`${base}, [N/A], [N/A], [Not Supported]`, true)[0]).toMatchObject({ thermalSlowdown: null, powerCap: null });
  });

  it('"[N/A]", "[Not Supported]" e vazio viram null, nunca 0; linhas curtas ou sem nome são ignoradas', () => {
    const [row] = parseNvidiaLive('0, X, [N/A], [Not Supported], , 8151, [N/A], [N/A], [N/A], 2820, 14001', false);
    expect(row).toMatchObject({ temperatureC: null, utilizationPct: null, memoryUsedMB: null, powerW: null, fanPct: null, memoryTotalMB: 8151 });
    expect(parseNvidiaLive('0, X, 1', false)).toEqual([]);
    expect(parseNvidiaLive('0, , 1, 2, 3, 4, 5, 6, 7, 8, 9', false)).toEqual([]);
    expect(parseNvidiaLive('', false)).toEqual([]);
  });
});
