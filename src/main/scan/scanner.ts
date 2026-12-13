import { randomUUID } from 'node:crypto';
import os from 'node:os';
import {
  SCAN_SCHEMA,
  SCAN_STEP_LABELS,
  type ScanProgress,
  type ScanResult,
  type ScanStepId,
  type SectionStatus
} from '@shared/scan';
import { computeCompleteness } from './completeness';
import {
  normalizeBoard,
  normalizeCpu,
  normalizeGpus,
  normalizeMemory,
  normalizePlatform,
  normalizeStorage,
  normalizeTemp
} from './normalize-hardware';
import {
  normalizeDrivers,
  normalizeOs,
  normalizePower,
  normalizeProcesses,
  normalizeSecurity,
  normalizeSensors,
  normalizeServices,
  normalizeSoftware,
  normalizeStartup
} from './normalize-system';
import type { NvidiaProbe, NvidiaResult } from './nvidia-smi';
import { buildObservations } from './observations';
import { arr, isObj, num, obj, str, type RawObj } from './raw';
import { ScriptError, type ScriptName, type ScriptRunner } from './runner';

export interface ScannerDeps {
  runner: ScriptRunner;
  nvidia: NvidiaProbe;
  appVersion: string;
  now?: () => number;
  homeDir?: string;
  newId?: () => string;
}

interface StepOutcome {
  data: RawObj | null;
  error: string | null;
  durationMs: number;
}

const STEPS: ReadonlyArray<{ id: ScanStepId; label: string; script: ScriptName | null; weight: number; timeoutMs: number }> = [
  { id: 'hardware', label: SCAN_STEP_LABELS.hardware, script: 'collect-hardware.ps1', weight: 3, timeoutMs: 60_000 },
  { id: 'system', label: SCAN_STEP_LABELS.system, script: 'collect-system.ps1', weight: 3, timeoutMs: 60_000 },
  { id: 'drivers', label: SCAN_STEP_LABELS.drivers, script: 'collect-drivers.ps1', weight: 2, timeoutMs: 60_000 },
  { id: 'sensors', label: SCAN_STEP_LABELS.sensors, script: 'collect-sensors.ps1', weight: 3, timeoutMs: 40_000 },
  { id: 'nvidia', label: SCAN_STEP_LABELS.nvidia, script: null, weight: 1, timeoutMs: 25_000 }
];

const SENSOR_SECONDS = 3;

/**
 * Orquestra uma análise completa: executa as coletas em paralelo, normaliza tudo em fatos com selo
 * de confiança e monta o resultado. Uma coleta que falha NÃO derruba a análise: ela vira
 * "indisponível" nos campos afetados, com o motivo.
 */
export class Scanner {
  constructor(private readonly deps: ScannerDeps) {}

  async run(onProgress: (progress: ScanProgress) => void = () => undefined, signal?: AbortSignal): Promise<ScanResult> {
    const now = this.deps.now ?? Date.now;
    const scanId = (this.deps.newId ?? randomUUID)();
    const startedAt = now();
    const totalWeight = STEPS.reduce((sum, s) => sum + s.weight, 0);
    let doneWeight = 0;

    const emit = (step: ScanStepId, state: ScanProgress['state'], label: string, weight = 0) => {
      if (state !== 'running') doneWeight += weight;
      onProgress({ scanId, step, label, state, progress: Math.min(1, doneWeight / totalWeight) });
    };

    const outcomes = new Map<ScanStepId, StepOutcome>();
    let nvidia: NvidiaResult = { found: false, reason: 'A consulta ao nvidia-smi não foi executada.' };

    const jobs = STEPS.map(async (step) => {
      emit(step.id, 'running', step.label);
      const started = now();
      try {
        if (step.id === 'nvidia') {
          nvidia = await this.deps.nvidia.query(signal);
          const ok = nvidia.found;
          outcomes.set(step.id, { data: null, error: ok ? null : nvidia.reason, durationMs: now() - started });
          emit(step.id, ok ? 'done' : 'skipped', step.label, step.weight);
          return;
        }
        const { json } = await this.deps.runner.run(step.script as ScriptName, {
          timeoutMs: step.timeoutMs,
          signal,
          ...(step.id === 'sensors' ? { args: ['-Seconds', String(SENSOR_SECONDS)] } : {})
        });
        if (!isObj(json)) throw new ScriptError('parse', 'O script devolveu um formato inesperado.');
        outcomes.set(step.id, { data: json, error: null, durationMs: now() - started });
        emit(step.id, 'done', step.label, step.weight);
      } catch (error) {
        if (error instanceof ScriptError && error.kind === 'cancelled') throw error;
        const message = error instanceof Error ? error.message : 'Falha desconhecida.';
        outcomes.set(step.id, { data: null, error: message, durationMs: now() - started });
        emit(step.id, 'failed', step.label, step.weight);
      }
    });
    await Promise.all(jobs);
    if (signal?.aborted) throw new ScriptError('cancelled', 'Análise cancelada.');

    return this.assemble(scanId, startedAt, now(), outcomes, nvidia);
  }

  private assemble(
    id: string,
    startedAt: number,
    finishedAt: number,
    outcomes: Map<ScanStepId, StepOutcome>,
    nvidia: NvidiaResult
  ): ScanResult {
    const homeDir = this.deps.homeDir ?? os.homedir();
    const hardware = outcomes.get('hardware') ?? { data: null, error: 'Coleta não executada.', durationMs: 0 };
    const system = outcomes.get('system') ?? { data: null, error: 'Coleta não executada.', durationMs: 0 };
    const drivers = outcomes.get('drivers') ?? { data: null, error: 'Coleta não executada.', durationMs: 0 };
    const sensors = outcomes.get('sensors') ?? { data: null, error: 'Coleta não executada.', durationMs: 0 };
    const nvidiaOutcome = outcomes.get('nvidia') ?? { data: null, error: null, durationMs: 0 };
    const why = (o: StepOutcome) => o.error ?? 'Dado não informado.';

    const board = normalizeBoard(hardware.data, why(hardware));
    const cpu = normalizeCpu(hardware.data, why(hardware));
    const gpus = normalizeGpus(hardware.data, why(hardware), nvidia);
    const memory = normalizeMemory(hardware.data, why(hardware));
    const storage = normalizeStorage(hardware.data, why(hardware), normalizeTemp(system.data, why(system)));
    const platform = normalizePlatform(hardware.data, why(hardware));
    const software = normalizeSoftware(system.data, why(system));
    const nowMs = finishedAt;
    const osInfo = normalizeOs(system.data, why(system), nowMs);
    const power = normalizePower(system.data, why(system));
    const security = normalizeSecurity(system.data, why(system));
    const startup = normalizeStartup(system.data, homeDir);
    const services = normalizeServices(system.data, why(system), homeDir);
    const processes = normalizeProcesses(system.data, why(system));
    const driverList = normalizeDrivers(drivers.data, nowMs);
    const memoryRaw = obj(hardware.data?.['memory']);
    const sensorInfo = normalizeSensors(sensors.data, why(sensors), num(memoryRaw?.['totalVisibleKB']), gpus, nvidia);

    const sections = this.buildSections(hardware, system, drivers, sensors, nvidiaOutcome, gpus.some((g) => g.vendor.value === 'NVIDIA'));

    const measured = {
      board,
      platform,
      software,
      cpu,
      gpus,
      memory,
      storage,
      os: osInfo,
      power,
      security,
      sensors: sensorInfo,
      startup,
      drivers: driverList
    };
    const context = obj(hardware.data?.['context']) ?? obj(system.data?.['context']);

    return {
      schema: SCAN_SCHEMA,
      id,
      startedAt,
      finishedAt,
      durationMs: finishedAt - startedAt,
      context: {
        appVersion: this.deps.appVersion,
        isElevated: context?.['isElevated'] === true,
        powershellVersion: str(context?.['powershellVersion'])
      },
      ...measured,
      services,
      processes,
      observations: buildObservations(measured, sections, nowMs),
      sections,
      completeness: computeCompleteness(measured)
    };
  }

  private buildSections(
    hardware: StepOutcome,
    system: StepOutcome,
    drivers: StepOutcome,
    sensors: StepOutcome,
    nvidia: StepOutcome,
    hasNvidiaGpu: boolean
  ): SectionStatus[] {
    const fromScript = (id: ScanStepId, label: string, o: StepOutcome): SectionStatus => {
      if (o.data === null) {
        return { id, label, status: 'failed', durationMs: o.durationMs, message: o.error ?? 'A coleta falhou.', errors: o.error ? [o.error] : [] };
      }
      const errors = arr(o.data['errors']).map((e) => `${str(e['section']) ?? '?'}: ${str(e['message']) ?? 'erro'}`);
      return errors.length === 0
        ? { id, label, status: 'ok', durationMs: o.durationMs, errors }
        : { id, label, status: 'partial', durationMs: o.durationMs, message: 'Parte dos dados não pôde ser lida.', errors };
    };
    const label = (id: ScanStepId) => STEPS.find((s) => s.id === id)?.label ?? id;

    let nvidiaSection: SectionStatus;
    if (!hasNvidiaGpu) {
      nvidiaSection = { id: 'nvidia', label: label('nvidia'), status: 'skipped', durationMs: nvidia.durationMs, message: 'Nenhuma GPU NVIDIA detectada.', errors: [] };
    } else if (nvidia.error) {
      nvidiaSection = { id: 'nvidia', label: label('nvidia'), status: 'failed', durationMs: nvidia.durationMs, message: nvidia.error, errors: [nvidia.error] };
    } else {
      nvidiaSection = { id: 'nvidia', label: label('nvidia'), status: 'ok', durationMs: nvidia.durationMs, errors: [] };
    }

    return [
      fromScript('hardware', label('hardware'), hardware),
      fromScript('system', label('system'), system),
      fromScript('drivers', label('drivers'), drivers),
      fromScript('sensors', label('sensors'), sensors),
      nvidiaSection
    ];
  }
}
