import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MonitorSample, MonitorSnapshot, MonitorState, Reading } from '../../src/shared/monitor';
import { openDatabase } from '../../src/main/db/database';
import { MeasurementRepo } from '../../src/main/monitor/measurement-repo';
import { NvidiaSmiLiveProbe } from '../../src/main/monitor/nvidia-live';
import { locateNvidiaSmi } from '../../src/main/scan/nvidia-smi';
import { parseMonitorLine, type RawSample } from '../../src/main/monitor/parse';
import { MonitorService } from '../../src/main/monitor/service';
import { PowerShellMonitorSource, type MonitorSource } from '../../src/main/monitor/source';
import { PowerShellRunner, powershellPath } from '../../src/main/scan/runner';

const scriptsDir = path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts');

/** Lê algo do Windows POR FORA do leitor do Mago (outro processo, outro comando), para comparar com o que a tela mostraria. */
function powershell(command: string): string {
  return execFileSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false); ${command}`], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60_000
  }).trim();
}
function jsonList<T>(command: string): T[] {
  const text = powershell(`${command} | ConvertTo-Json -Compress -Depth 4`);
  if (text === '') return [];
  const parsed = JSON.parse(text) as T | T[];
  return Array.isArray(parsed) ? parsed : [parsed];
}

/** Guarda as linhas cruas do leitor real, para conferir também o que o Mago converte. */
class TeeSource implements MonitorSource {
  readonly lines: string[] = [];
  constructor(private readonly inner: MonitorSource) {}
  start(handlers: Parameters<MonitorSource['start']>[0]) {
    return this.inner.start({ ...handlers, onLine: (line) => (this.lines.push(line), handlers.onLine(line)) });
  }
}

const val = (r: Reading): number => {
  if (!r.ok) throw new Error(`indisponível: ${r.reason}`);
  return r.value;
};

function cpuTimes(): { idle: number; total: number } {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    idle += c.times.idle;
    total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
  }
  return { idle, total };
}

describe.skipIf(process.platform !== 'win32')('monitoramento real deste computador (somente leitura)', () => {
  const samples: MonitorSample[] = [];
  const states: MonitorState[] = [];
  let tee: TeeSource;
  let service: MonitorService;
  let snapshot: MonitorSnapshot;
  let cpuBefore: { idle: number; total: number };
  let cpuAfter: { idle: number; total: number };
  let freeMemoryAtEnd = 0;

  beforeAll(async () => {
    tee = new TeeSource(new PowerShellMonitorSource(new PowerShellRunner({ scriptsDir, hashes: __SCRIPT_HASHES__ })));
    service = new MonitorService({
      source: tee,
      nvidia: new NvidiaSmiLiveProbe(),
      repo: new MeasurementRepo(openDatabase(':memory:')),
      runs: () => [],
      emitSample: (s) => samples.push(s),
      emitState: (s) => states.push(s)
    });
    cpuBefore = cpuTimes();
    const started = await service.start();
    if (!started.ok) throw new Error(started.error.message);
    snapshot = started.data;
    await vi.waitFor(() => expect(samples.length).toBeGreaterThanOrEqual(4), { timeout: 60_000, interval: 250 });
    cpuAfter = cpuTimes();
    freeMemoryAtEnd = os.freemem();
  }, 90_000);

  afterAll(() => service.stop());

  it('o leitor sobe, apresenta o computador e entrega leituras a cada ~2 s', () => {
    expect(states.some((s) => s.hello !== null)).toBe(true);
    const gaps = samples.slice(1).map((s, i) => s.at - samples[i]!.at);
    for (const gap of gaps) {
      expect(gap).toBeGreaterThan(1200);
      expect(gap).toBeLessThan(6000);
    }
  });

  it('processadores lógicos: a quantidade bate com a que o Node enxerga por fora (os.cpus)', () => {
    const hello = states.find((s) => s.hello)!.hello!;
    expect(hello.logicalProcessors).toBe(os.cpus().length);
    for (const s of samples) expect(s.cpu.threads).toHaveLength(os.cpus().length);
  });

  it('uso da CPU: tem a mesma ordem de grandeza do que o Node mede por fora no mesmo intervalo (e nunca passa de 100)', () => {
    const busyOutside = 100 * (1 - (cpuAfter.idle - cpuBefore.idle) / (cpuAfter.total - cpuBefore.total));
    const avgInside = samples.reduce((a, s) => a + val(s.cpu.usagePct), 0) / samples.length;
    expect(Math.abs(avgInside - busyOutside), `por dentro ${avgInside.toFixed(1)} % × por fora ${busyOutside.toFixed(1)} %`).toBeLessThan(25);
    for (const s of samples) {
      expect(val(s.cpu.usagePct)).toBeLessThanOrEqual(100);
      for (const t of s.cpu.threads) expect(t).toBeLessThanOrEqual(100);
    }
  });

  it('frequência: a estimada é nominal × desempenho e fica numa faixa plausível em torno da nominal', () => {
    for (const s of samples) {
      const nominal = val(s.cpu.nominalMHz);
      const effective = val(s.cpu.effectiveMHz);
      expect(effective).toBeGreaterThan(nominal * 0.1);
      expect(effective).toBeLessThan(nominal * 2);
    }
    const raw = tee.lines.map(parseMonitorLine).find((l) => l?.kind === 'sample');
    if (raw?.kind === 'sample' && raw.sample.cpu.ok) {
      expect(val(samples[0]!.cpu.effectiveMHz)).toBe(Math.round((raw.sample.cpu.frequency * raw.sample.cpu.performance) / 100));
    }
  });

  it('memória: o total e a disponível batem com o que o Node lê por fora (os.totalmem / os.freemem)', () => {
    const totalOutside = os.totalmem() / 1048576;
    const last = samples.at(-1)!;
    expect(Math.abs(val(last.memory.totalMB) - totalOutside) / totalOutside).toBeLessThan(0.02);
    const freeOutside = freeMemoryAtEnd / 1048576;
    expect(Math.abs(val(last.memory.availableMB) - freeOutside) / val(last.memory.totalMB), 'disponível por dentro × por fora').toBeLessThan(0.08);
    expect(val(last.memory.usedMB) + val(last.memory.availableMB)).toBeCloseTo(val(last.memory.totalMB), -1);
  });

  it('temperatura da CPU e ventoinhas da placa-mãe: indisponíveis, com motivo (nada foi inventado)', () => {
    for (const s of samples) {
      expect(s.cpu.temperatureC.ok).toBe(false);
      expect(s.fans.system.ok).toBe(false);
    }
    const hello = states.find((s) => s.hello)!.hello!;
    const fansOutside = jsonList<{ Name: string }>('Get-CimInstance Win32_Fan | Select-Object Name').length;
    expect(hello.fanDevices).toBe(fansOutside);
    const zonesOutside = jsonList<{ Name: string }>('Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation | Select-Object Name').length;
    expect(hello.thermalZones).toBe(zonesOutside);
  });

  it('GPUs: os nomes batem com os que o Windows lista por fora (Win32_VideoController)', () => {
    const outside = jsonList<{ Name: string; PNPDeviceID: string }>('Get-CimInstance Win32_VideoController | Select-Object Name, PNPDeviceID')
      .filter((v) => /VEN_(10DE|1002|8086)/i.test(v.PNPDeviceID))
      .map((v) => v.Name)
      .sort();
    const inside = samples.at(-1)!.gpus.map((g) => g.name).sort();
    expect(inside).toEqual(outside);
    for (const g of samples.at(-1)!.gpus) {
      expect(g.busyPct.ok, `${g.name}: uso`).toBe(true);
      expect(g.vramUsedMB.ok, `${g.name}: memória de vídeo`).toBe(true);
    }
  });

  it('GPU não NVIDIA: temperatura, clocks, consumo e ventoinha NÃO são lidos (e dizem por quê)', () => {
    for (const g of samples.at(-1)!.gpus.filter((x) => x.vendor !== 'nvidia')) {
      for (const r of [g.temperatureC, g.coreClockMHz, g.powerW, g.fanPct]) {
        expect(r.ok, g.name).toBe(false);
        expect(!r.ok && r.reason).toMatch(/só consegue ler isso de GPUs NVIDIA/);
      }
    }
  });

  const hasNvidia = () => samples.at(-1)!.gpus.some((g) => g.vendor === 'nvidia');

  it('GPU NVIDIA: temperatura, memória e clock batem com o nvidia-smi lido por fora', () => {
    const exe = locateNvidiaSmi();
    if (!hasNvidia() || !exe) return;
    const nv = samples.at(-1)!.gpus.find((g) => g.vendor === 'nvidia')!;
    const smi = execFileSync(exe, ['--query-gpu=temperature.gpu,memory.total,memory.used,clocks.gr', '--format=csv,noheader,nounits'], { encoding: 'utf8', windowsHide: true }).trim().split(/\s*,\s*/).map(Number);
    const [temp, total, used, clock] = smi as [number, number, number, number];
    expect(Math.abs(val(nv.temperatureC) - temp), 'temperatura').toBeLessThanOrEqual(8);
    expect(val(nv.vramTotalMB)).toBe(total);
    expect(Math.abs(val(nv.vramUsedMB) - used) / total, 'memória usada').toBeLessThan(0.1);
    expect(Math.abs(val(nv.coreClockMHz) - clock), 'clock').toBeLessThan(1500);
    expect(val(nv.fanPct)).toBeGreaterThanOrEqual(0);
  });

  it('a ligação contador do Windows ↔ GPU está certa: a memória de vídeo do contador do adaptador NVIDIA bate com a do nvidia-smi', () => {
    if (!hasNvidia()) return;
    const hello = states.find((s) => s.hello)!.hello!;
    const nvAdapter = hello.adapters.find((a) => a.vendor === 'nvidia');
    expect(nvAdapter?.id, 'o adaptador NVIDIA precisa ter LUID').toBeTruthy();
    const raws = tee.lines.map(parseMonitorLine).flatMap((l) => (l?.kind === 'sample' ? [l.sample] : [])) as RawSample[];
    const last = raws.at(-1)!;
    if (!last.gpu.ok) throw new Error('contadores de GPU falharam');
    const counter = last.gpu.adapters.find((a) => a.luid === nvAdapter!.id);
    expect(counter, 'contador do LUID do adaptador NVIDIA').toBeDefined();
    const fromCounter = (counter!.dedicatedBytes ?? 0) / 1048576;
    const fromSmi = val(samples.at(-1)!.gpus.find((g) => g.vendor === 'nvidia')!.vramUsedMB);
    const total = val(samples.at(-1)!.gpus.find((g) => g.vendor === 'nvidia')!.vramTotalMB);
    expect(Math.abs(fromCounter - fromSmi) / total, `contador ${fromCounter.toFixed(0)} MB × nvidia-smi ${fromSmi} MB`).toBeLessThan(0.12);
  });

  it('discos: os mesmos discos físicos que o Windows lista por fora, e a temperatura bate com Get-StorageReliabilityCounter', () => {
    const outside = jsonList<{ DeviceId: string; FriendlyName: string; Temperature: number | null }>(
      'Get-PhysicalDisk | ForEach-Object { $c = $_ | Get-StorageReliabilityCounter; [pscustomobject]@{ DeviceId = [string]$_.DeviceId; FriendlyName = $_.FriendlyName; Temperature = $c.Temperature } }'
    );
    const inside = samples.at(-1)!.disks;
    expect(inside.map((d) => d.id).sort()).toEqual(outside.map((d) => d.DeviceId).sort());
    for (const d of inside) {
      const o = outside.find((x) => x.DeviceId === d.id)!;
      expect(d.name).toBe(o.FriendlyName);
      if (o.Temperature === null || o.Temperature === undefined) expect(d.temperatureC.ok, `${d.name} sem temperatura`).toBe(false);
      else expect(Math.abs(val(d.temperatureC) - o.Temperature), `${d.name}: temperatura`).toBeLessThanOrEqual(6);
      expect(val(d.busyPct)).toBeGreaterThanOrEqual(0);
      expect(val(d.busyPct)).toBeLessThanOrEqual(100);
    }
  });

  it('o custo do leitor é medido (a partir do 2º ciclo) e é pequeno', () => {
    const costs = samples.flatMap((s) => (s.readerCpuPct.ok ? [s.readerCpuPct.value] : []));
    expect(costs.length).toBeGreaterThanOrEqual(2);
    expect(samples[0]!.readerCpuPct.ok).toBe(false);
    for (const c of costs) expect(c).toBeLessThan(60);
  });

  it('as fontes oficiais vêm junto do estado', () => {
    expect(snapshot.sources.length).toBe(6);
  });

  it('stop encerra o processo do leitor de verdade (nenhum monitor-sampler.ps1 sobra rodando)', async () => {
    const alive = () =>
      jsonList<{ ProcessId: number }>("Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.CommandLine -like '*monitor-sampler.ps1*' -and $_.ProcessId -ne $PID } | Select-Object ProcessId").length;
    expect(alive(), 'enquanto monitora, há um leitor').toBeGreaterThanOrEqual(1);
    service.stop();
    await vi.waitFor(() => expect(alive()).toBe(0), { timeout: 15_000, interval: 500 });
  }, 40_000);
});
