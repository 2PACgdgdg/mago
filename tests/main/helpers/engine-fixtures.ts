import { buildPlan } from '../../../src/main/engine/engine';
import type { GameId } from '../../../src/shared/games';
import { RULES } from '../../../src/main/engine/rules';
import type { Goal, Level, Recommendation, RecommendationPlan } from '../../../src/shared/recommendations';
import type { ScanResult } from '../../../src/shared/scan';
import type { NvidiaResult } from '../../../src/main/scan/nvidia-smi';
import { NOW, runFixtureScan, type Mutations, type Raw } from './scan-fixtures';

export interface Variant {
  mutations?: Mutations;
  mutateCsv?: (csv: string) => string;
  mutateXml?: (xml: string) => string;
  result?: NvidiaResult;
}

/** Roda a análise (com dados simulados sobre o fixture real) e monta o plano. */
export async function planFor(
  variant: Variant = {},
  goal: Goal = 'general',
  level: Level = 'advanced',
  game: GameId | null = null
): Promise<{ scan: ScanResult; plan: RecommendationPlan }> {
  const { scan } = await runFixtureScan(variant);
  return { scan, plan: buildPlan(scan, { goal, level, game }, RULES, NOW) };
}

export const rec = (plan: RecommendationPlan, ruleId: string): Recommendation | undefined =>
  plan.recommendations.find((r) => r.ruleId === ruleId);
export const recs = (plan: RecommendationPlan, ruleId: string): Recommendation[] =>
  plan.recommendations.filter((r) => r.ruleId === ruleId);
export const checkedIds = (plan: RecommendationPlan): string[] => plan.checked.map((c) => c.ruleId);
export const limitedIds = (plan: RecommendationPlan): string[] => plan.limitations.map((l) => l.ruleId);

/* ───────── Variantes de hardware (editam o JSON cru do fixture) ───────── */
export const hw = (fn: (raw: Raw) => void): Mutations => ({ 'collect-hardware.ps1': fn });
export const sys = (fn: (raw: Raw) => void): Mutations => ({ 'collect-system.ps1': fn });
export const both = (h: (raw: Raw) => void, s: (raw: Raw) => void): Mutations => ({ 'collect-hardware.ps1': h, 'collect-system.ps1': s });

/** Intel Core i9 de 13ª geração desktop (Raptor Lake-S), placa Z790. */
export function intelRaptorDesktop(microcodeBytes: number[] | null): (raw: Raw) => void {
  return (raw) => {
    raw['board'] = { manufacturer: 'ASUSTeK COMPUTER INC.', product: 'ROG STRIX Z790-E GAMING WIFI', version: 'Rev 1.xx', biosVendor: 'American Megatrends Inc.', biosVersion: '1663', biosReleaseDate: '2023-06-01T00:00:00Z', systemManufacturer: 'System manufacturer', systemModel: 'System Product Name', firmwareType: 2, secureBoot: 1 };
    raw['cpu'] = { name: '13th Gen Intel(R) Core(TM) i9-13900K', manufacturer: 'GenuineIntel', description: 'Intel64 Family 6 Model 183 Stepping 1', cores: 24, logical: 32, maxClockMHz: 3000, l2KB: 32768, l3KB: 36864, socket: 'LGA1700', virtualization: true, microcodeBytes };
  };
}

/** AMD Ryzen 5 5600X (AM4) em placa B550. */
export function amdAm4(chipsetName = 'MAG B550 TOMAHAWK', cpuName = 'AMD Ryzen 5 5600X 6-Core Processor', description = 'AMD64 Family 25 Model 33 Stepping 2'): (raw: Raw) => void {
  return (raw) => {
    raw['board'] = { manufacturer: 'Micro-Star International Co., Ltd.', product: chipsetName, version: '1.0', biosVendor: 'American Megatrends International, LLC.', biosVersion: 'A.D0', biosReleaseDate: '2023-01-10T00:00:00Z', systemManufacturer: 'Micro-Star International Co., Ltd.', systemModel: 'MS-7C91', firmwareType: 2, secureBoot: 1 };
    raw['cpu'] = { name: cpuName, manufacturer: 'AuthenticAMD', description, cores: 6, logical: 12, maxClockMHz: 3700, l2KB: 3072, l3KB: 32768, socket: 'AM4', virtualization: true, microcodeBytes: [1, 2, 3, 10] };
  };
}

/** Define as velocidades da memória (modelo DDR4 para plataformas Intel/AM4 quando `type` = 26). */
export function memory(rated: number, configured: number, type = 34): (raw: Raw) => void {
  return (raw) => {
    for (const m of raw['memory']['modules']) {
      m['speed'] = rated;
      m['configuredSpeed'] = configured;
      m['smbiosType'] = type;
    }
  };
}

/** Troca o conjunto de GPUs do fixture. Cada item é parcial: o que falta vem de um modelo padrão. */
export function gpus(...list: Array<{ name: string; vendorId: string; deviceId?: string; vramBytes?: number; driverDate?: string; driverVersion?: string }>): (raw: Raw) => void {
  return (raw) => {
    raw['gpu'] = list.map((g) => ({
      name: g.name,
      pnpDeviceId: `PCI\\VEN_${g.vendorId}&DEV_${g.deviceId ?? '0000'}&SUBSYS_00000000&REV_A1\\0000000000`,
      driverVersion: g.driverVersion ?? '31.0.15.0001',
      driverDate: g.driverDate ?? '2026-09-01T00:00:00Z',
      adapterRamBytes: 4293918720,
      registryVramBytes: g.vramBytes ?? 8 * 1024 ** 3,
      horizontal: null,
      vertical: null,
      refreshRate: null
    }));
  };
}

/** CSV do nvidia-smi para uma GPU com o nome dado. */
export const renameNvidia = (name: string) => (csv: string) => csv.replace('NVIDIA GeForce RTX 5060', name);

/** Ajusta os tamanhos de FB e BAR1 no XML de memória do nvidia-smi. */
export const bar1 = (fbMiB: number, bar1MiB: number) => (xml: string) =>
  xml.replace(/(<fb_memory_usage>\s*<total>)[\d.]+/, `$1${fbMiB}`).replace(/(<bar1_memory_usage>\s*<total>)[\d.]+/, `$1${bar1MiB}`);

export const NO_NVIDIA: NvidiaResult = { found: false, reason: 'nvidia-smi não encontrado (driver NVIDIA não instalado ou sem o utilitário).' };
