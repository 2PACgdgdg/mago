/**
 * Tabelas de conhecimento usadas para INTERPRETAR dados lidos do computador.
 * Tudo que sai daqui é uma dedução e sempre vira "estimado" para o usuário.
 *
 * Regras para editar este arquivo:
 *  - só entra o que tem fonte pública verificável (cada tabela cita a sua);
 *  - o que não está na tabela não é adivinhado: devolvemos null e a análise mostra "não catalogado".
 */

/* ───────── Processadores ───────── */

/**
 * Microarquitetura AMD por família/modelo do CPUID.
 * Fontes: documentação pública compilada em wiki de CPUID (TechInfoDepot), cpuid do kernel Linux
 * e AMD Processor Programming Reference (PPR) das famílias 17h/19h. Os intervalos 2x/5x/6x/7x da
 * família 19h foram conferidos nessas fontes; modelos fora deles não são catalogados.
 */
export function amdArchitecture(family: number, model: number): string | null {
  if (family === 23) {
    const exact: Record<number, string> = {
      0x01: 'Zen (Summit Ridge)',
      0x08: 'Zen+ (Pinnacle Ridge)',
      0x11: 'Zen (Raven Ridge)',
      0x18: 'Zen+ (Picasso)',
      0x31: 'Zen 2 (Rome)',
      0x60: 'Zen 2 (Renoir)',
      0x68: 'Zen 2 (Lucienne)',
      0x71: 'Zen 2 (Matisse)'
    };
    return exact[model] ?? null;
  }
  if (family === 25) {
    if (model >= 0x20 && model <= 0x2f) return 'Zen 3 (Vermeer)';
    if (model >= 0x50 && model <= 0x5f) return 'Zen 3 (Cezanne/Barcelo)';
    if (model >= 0x60 && model <= 0x6f) return 'Zen 4 (Raphael)';
    if (model >= 0x70 && model <= 0x7f) return 'Zen 4 (Phoenix/Hawk Point)';
    return null;
  }
  return null;
}

/**
 * Microarquitetura Intel (família 6) por modelo.
 * Fonte: arch/x86/include/asm/intel-family.h do kernel Linux. Só entram modelos confirmados;
 * o modelo 0xB7 é compartilhado pela 13ª e pela 14ª geração (Raptor Lake e Raptor Lake Refresh).
 */
export function intelArchitecture(family: number, model: number): string | null {
  if (family !== 6) return null;
  const table: Record<number, string> = {
    0x97: 'Alder Lake-S/HX (12ª geração)',
    0x9a: 'Alder Lake-P/H (12ª geração, móvel)',
    0xb7: 'Raptor Lake-S (13ª ou 14ª geração)',
    0xba: 'Raptor Lake-P (13ª geração, móvel)',
    0xa7: 'Rocket Lake (11ª geração)'
  };
  return table[model] ?? null;
}

/** "12th Gen Intel Core i7-12700K" → "12ª geração"; i7-8700K → "8ª geração"; Core Ultra → série. */
export function intelGenerationFromName(name: string): string | null {
  const gen = /(\d{1,2})(?:st|nd|rd|th)\s+Gen/i.exec(name);
  if (gen) return `${gen[1]}ª geração`;
  const ultra = /Core\(TM\)\s+Ultra\s+[3579]\s+(\d)\d{2}/i.exec(name) ?? /Core\s+Ultra\s+[3579]\s+(\d)\d{2}/i.exec(name);
  if (ultra) return `Core Ultra (série ${ultra[1]})`;
  const classic = /\bi[3579]-(\d{4,5})/i.exec(name);
  if (classic) {
    const digits = classic[1] ?? '';
    return `${digits.length === 4 ? digits.slice(0, 1) : digits.slice(0, 2)}ª geração`;
  }
  return null;
}

/** "Ryzen 9 7900X" → "Ryzen 7000". A série não define sozinha a arquitetura (há renomeações em móveis). */
export function amdSeriesFromName(name: string): string | null {
  const m = /Ryzen\s+(?:[3579]|Threadripper)\s+(?:PRO\s+)?(\d)\d{3}/i.exec(name);
  return m ? `Ryzen ${m[1]}000` : null;
}

export function cpuVendor(manufacturer: string | null, name: string | null): 'Intel' | 'AMD' | 'Outro' | null {
  const text = `${manufacturer ?? ''} ${name ?? ''}`;
  if (/GenuineIntel|Intel/i.test(text)) return 'Intel';
  if (/AuthenticAMD|AMD/i.test(text)) return 'AMD';
  return text.trim() === '' ? null : 'Outro';
}

/** Extrai família, modelo e stepping de "AMD64 Family 25 Model 97 Stepping 2". */
export function parseCpuDescription(description: string | null): { family: number; model: number; stepping: number } | null {
  if (!description) return null;
  const m = /Family\s+(\d+)\s+Model\s+(\d+)\s+Stepping\s+(\d+)/i.exec(description);
  if (!m) return null;
  return { family: Number(m[1]), model: Number(m[2]), stepping: Number(m[3]) };
}

/* ───────── Equipamento (chassi) ───────── */

/**
 * Tipos de chassi do SMBIOS (DMTF DSP0134, "System Enclosure or Chassis Types"), agrupados.
 * Placas de montagem própria costumam informar o padrão do fabricante da placa, por isso um
 * "desktop" sem bateria é tratado como dedução, e não como leitura.
 */
const CHASSIS_NAMES: Record<number, string> = {
  1: 'Outro',
  2: 'Desconhecido',
  3: 'Desktop',
  4: 'Desktop de perfil baixo',
  5: 'Caixa de pizza',
  6: 'Mini torre',
  7: 'Torre',
  8: 'Portátil',
  9: 'Laptop',
  10: 'Notebook',
  11: 'Handheld',
  13: 'Tudo em um',
  14: 'Sub-notebook',
  15: 'Compacto',
  16: 'Lunch box',
  30: 'Tablet',
  31: 'Conversível',
  32: 'Destacável',
  35: 'Mini PC',
  36: 'Stick PC'
};
const PORTABLE_CHASSIS = new Set([8, 9, 10, 11, 14, 30, 31, 32]);
const DESKTOP_CHASSIS = new Set([3, 4, 5, 6, 7, 13, 15, 16, 35, 36]);

export function chassisName(code: number): string | null {
  return CHASSIS_NAMES[code] ?? null;
}

export function chassisKind(code: number): 'portable' | 'desktop' | 'unknown' {
  if (PORTABLE_CHASSIS.has(code)) return 'portable';
  if (DESKTOP_CHASSIS.has(code)) return 'desktop';
  return 'unknown';
}

/* ───────── Microcódigo ───────── */

/**
 * Interpreta os bytes de "Update Revision" do registro do Windows.
 * AMD: 4 bytes, little-endian, é a revisão (ex.: 0C 12 60 0A → 0x0A60120C; formato observado em um
 * Ryzen 9 7900X). Intel: 8 bytes, com a revisão na segunda metade. A Microsoft não documenta esse
 * formato, então o resultado é sempre apresentado como estimado.
 */
export function parseMicrocode(vendor: string | null, bytes: readonly number[] | null): { value: number; layout: string } | null {
  if (!bytes || bytes.length < 4 || bytes.some((b) => !Number.isInteger(b) || b < 0 || b > 255)) return null;
  const word = (offset: number) =>
    (bytes[offset + 3] ?? 0) * 2 ** 24 + ((bytes[offset + 2] ?? 0) << 16) + ((bytes[offset + 1] ?? 0) << 8) + (bytes[offset] ?? 0);
  if (vendor === 'AMD') return { value: word(0), layout: '4 bytes little-endian (layout observado em Ryzen)' };
  if (vendor === 'Intel' && bytes.length >= 8) {
    const high = word(4);
    return high !== 0 ? { value: high, layout: 'segunda metade de 8 bytes (layout não validado em hardware Intel por este projeto)' } : null;
  }
  return null;
}

/* ───────── Placa-mãe ───────── */

const PLACEHOLDERS = new Set([
  'system product name',
  'system manufacturer',
  'system version',
  'to be filled by o.e.m.',
  'to be filled by oem',
  'default string',
  'not applicable',
  'not specified',
  'o.e.m.',
  'oem',
  'none',
  'unknown',
  'base board'
]);

/** Texto genérico que fabricantes deixam em montagens próprias: não é informação real. */
export function isPlaceholder(value: string | null): boolean {
  return value !== null && PLACEHOLDERS.has(value.trim().toLowerCase());
}

const CHIPSET_PATTERN =
  /(?<![A-Z0-9])(A620|B650E?|X670E?|X870E?|B840|B850|A520|B550|X570|B450|X470|A320|B350|X370|Z890|B860|H810|Z790|H770|B760|H610|Z690|B660|H670|Z590|B560|H510|Z490|B460|H410|Z390|B365|B360|H370|H310|Z370)(?![0-9])/i;

/** Chipset lido no NOME da placa (ex.: "TUF GAMING B650M-E WIFI" → B650). Nunca é lido do hardware. */
export function chipsetFromBoardName(name: string | null): string | null {
  if (!name) return null;
  const m = CHIPSET_PATTERN.exec(name);
  return m ? (m[1] ?? '').toUpperCase() : null;
}

/* ───────── GPU ───────── */

export const PCI_VENDORS: Record<string, string> = {
  '10DE': 'NVIDIA',
  '1002': 'AMD',
  '1022': 'AMD',
  '8086': 'Intel'
};

export function parsePciIds(pnpDeviceId: string | null): { vendor: string; device: string } | null {
  if (!pnpDeviceId) return null;
  const m = /VEN_([0-9A-F]{4})&DEV_([0-9A-F]{4})/i.exec(pnpDeviceId);
  return m ? { vendor: (m[1] ?? '').toUpperCase(), device: (m[2] ?? '').toUpperCase() } : null;
}

/** Classifica a GPU pelo nome. Devolve null quando o nome não permite concluir. */
export function gpuKind(vendor: string | null, name: string): 'dedicada' | 'integrada' | null {
  if (vendor === 'NVIDIA') return 'dedicada';
  if (vendor === 'Intel') {
    if (/\bArc\b/i.test(name)) return 'dedicada';
    if (/UHD|Iris|HD Graphics|Xe Graphics/i.test(name)) return 'integrada';
    return null;
  }
  if (vendor === 'AMD') {
    // Integradas primeiro: "Radeon RX Vega 11 Graphics" (APU) contém "RX", mas é integrada;
    // já as placas "Radeon RX Vega 56/64" não terminam em "Graphics".
    if (/Radeon\(TM\)\s+(\d{3}M\s+)?Graphics|Radeon\s+Graphics|Vega\s+\d{1,2}\s+Graphics|Radeon\(TM\)\s+Vega/i.test(name)) {
      return 'integrada';
    }
    if (/Radeon\s+(RX|PRO\s+W|VII|R9|R7)|Instinct/i.test(name)) return 'dedicada';
    return null;
  }
  return null;
}

/* ───────── Energia ───────── */

export const POWER_PLANS: Record<string, { kind: string }> = {
  '381b4222-f694-41f0-9685-ff5bb260df2e': { kind: 'equilibrado' },
  '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c': { kind: 'alto desempenho' },
  'a1841308-3541-4fab-bc81-f71556f20b4a': { kind: 'economia de energia' },
  'e9a42b02-d5df-448d-aa00-03f14749eb61': { kind: 'desempenho máximo' }
};

/* ───────── Memória ───────── */

/** Tipos de memória do SMBIOS (DMTF DSP0134, "Memory Device - Type"). */
export const SMBIOS_MEMORY_TYPES: Record<number, string> = {
  20: 'DDR',
  21: 'DDR2',
  24: 'DDR3',
  26: 'DDR4',
  27: 'LPDDR',
  28: 'LPDDR2',
  29: 'LPDDR3',
  30: 'LPDDR4',
  34: 'DDR5',
  35: 'LPDDR5'
};

/* ───────── Caminhos e identificadores pessoais ───────── */

/** Troca a pasta pessoal pelo nome genérico: "C:\Users\ana\AppData" → "%USERPROFILE%\AppData". */
export function scrubUserPath(value: string, homeDir: string): string {
  if (!homeDir) return value;
  const index = value.toLowerCase().indexOf(homeDir.toLowerCase());
  return index === -1 ? value : `${value.slice(0, index)}%USERPROFILE%${value.slice(index + homeDir.length)}`;
}

/** Esconde o SID da conta nos locais de registro: "HKU\S-1-5-21-…-1001\…" → "HKCU\…". */
export function scrubRegistryLocation(location: string): string {
  return location
    .replace(/^HKU\\S-1-5-21-[\d-]+\\/i, 'HKCU\\')
    .replace(/^HKU\\S-1-5-(18|19|20)\\/i, 'HKU\\(conta de sistema)\\');
}
