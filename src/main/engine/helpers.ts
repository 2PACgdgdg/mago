import type { CompatCheck, EvidenceItem } from '@shared/recommendations';
import type { Fact, GpuInfo, ScanResult } from '@shared/scan';

/* ───────── Apresentação de dados em evidências ───────── */
export function show(fact: Fact<unknown>, unit?: string): string {
  const v = fact.value;
  if (v === null || v === undefined) return 'indisponível';
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  if (typeof v === 'number') return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(v)}${unit ? ` ${unit}` : ''}`;
  return String(v);
}

/** Dado da análise citado como evidência, com o selo de confiança original. */
export function ev(label: string, fact: Fact<unknown>, unit?: string): EvidenceItem {
  return { label, value: show(fact, unit), confidence: fact.confidence, source: fact.source };
}

export const pass = (description: string, basis: string): CompatCheck => ({ description, result: 'pass', basis });
export const fail = (description: string, basis: string): CompatCheck => ({ description, result: 'fail', basis });
export const unknown = (description: string, basis: string): CompatCheck => ({ description, result: 'unknown', basis });

/* ───────── Componentes ───────── */
export type Vendor = 'Intel' | 'AMD' | 'NVIDIA';

export function cpuVendorOf(scan: ScanResult): 'Intel' | 'AMD' | null {
  const v = scan.cpu.vendor.value;
  return v === 'Intel' || v === 'AMD' ? v : null;
}

export function gpuVendorOf(gpu: GpuInfo): Vendor | null {
  const v = gpu.vendor.value;
  return v === 'Intel' || v === 'AMD' || v === 'NVIDIA' ? v : null;
}

/** GPUs dedicadas. Quando só existe uma GPU e ela não é classificada, ela não entra aqui. */
export function discreteGpus(scan: ScanResult): GpuInfo[] {
  return scan.gpus.filter((g) => g.kind.value === 'dedicada');
}

export function gpuName(gpu: GpuInfo): string {
  return typeof gpu.name.value === 'string' ? gpu.name.value : gpu.id;
}

/** "NVIDIA GeForce RTX 5060" → { line: 'RTX', series: 50 }; "GTX 1060" → { line: 'GTX', series: 10 }. */
export function nvidiaModel(name: string): { line: 'RTX' | 'GTX' | 'GT'; series: number } | null {
  const m = /\b(RTX|GTX|GT)\s*(\d{3,4})/i.exec(name);
  if (!m) return null;
  return { line: (m[1] ?? '').toUpperCase() as 'RTX' | 'GTX' | 'GT', series: Math.floor(Number(m[2]) / 100) };
}

/** NVIDIA Reflex: "GeForce GTX 900 e mais novas". true/false para GTX e RTX; null para GT (não coberto pela fonte). */
export function reflexSupport(name: string): boolean | null {
  const model = nvidiaModel(name);
  if (!model || model.line === 'GT') return null;
  return model.series >= 9;
}

/** "AMD Radeon RX 6800 XT" → série 6; "RX 580" → 5; "RX 9070" → 9. */
export function radeonRxSeries(name: string): number | null {
  const m = /\bRX\s*(\d{3,4})/i.exec(name);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1000 ? Math.floor(n / 1000) : Math.floor(n / 100);
}

/** Geração do Intel Core, a partir do campo "12ª geração". */
export function intelGeneration(scan: ScanResult): number | null {
  const g = scan.cpu.generation.value;
  const m = typeof g === 'string' ? /^(\d+)ª/.exec(g) : null;
  return m ? Number(m[1]) : null;
}

/** Série Ryzen a partir do campo "Ryzen 7000" → 7000. */
export function ryzenSeries(scan: ScanResult): number | null {
  const g = scan.cpu.generation.value;
  const m = typeof g === 'string' ? /^Ryzen (\d{4})$/.exec(g) : null;
  return m ? Number(m[1]) : null;
}

/** Chipsets AMD de série 500 ou mais nova (requisito de SAM descrito pela AMD). */
const AMD_500_OR_NEWER = new Set(['A520', 'B550', 'X570', 'A620', 'B650', 'B650E', 'X670', 'X670E', 'B840', 'B850', 'X870', 'X870E']);
const AMD_400_OR_OLDER = new Set(['A320', 'B350', 'X370', 'B450', 'X470']);

export function amdBoardGeneration(chipset: string | null): 'newer-or-500' | 'older' | null {
  if (!chipset) return null;
  if (AMD_500_OR_NEWER.has(chipset)) return 'newer-or-500';
  if (AMD_400_OR_OLDER.has(chipset)) return 'older';
  return null;
}

/** "Série H" da Intel (H610, H770...): a Intel documenta o XMP em placas Z e B. */
export function intelChipsetClass(chipset: string | null): 'Z' | 'B' | 'H' | 'other' | null {
  if (!chipset) return null;
  const letter = chipset[0];
  if (letter === 'Z') return 'Z';
  if (letter === 'B') return 'B';
  if (letter === 'H') return 'H';
  return 'other';
}

/* ───────── Windows ───────── */
/** Número de build (26200 de "26200.8457"). */
export function windowsBuild(scan: ScanResult): number | null {
  const b = scan.os.build.value;
  const m = typeof b === 'string' ? /^(\d+)/.exec(b) : null;
  return m ? Number(m[1]) : null;
}

/** Valor numérico de um Fact, ou null. */
export function numberOf(fact: Fact<unknown>): number | null {
  return typeof fact.value === 'number' ? fact.value : null;
}

export function boolOf(fact: Fact<unknown>): boolean | null {
  return typeof fact.value === 'boolean' ? fact.value : null;
}

export function stringOf(fact: Fact<unknown>): string | null {
  return typeof fact.value === 'string' ? fact.value : null;
}

/** Dado que sustenta uma recomendação "automática": só vale se foi lido (não deduzido). */
export function isVerified(fact: Fact<unknown>): boolean {
  return fact.confidence === 'verified' && fact.value !== null;
}
