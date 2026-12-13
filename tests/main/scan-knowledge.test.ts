import { describe, expect, it } from 'vitest';
import {
  amdArchitecture,
  amdSeriesFromName,
  chassisKind,
  chassisName,
  chipsetFromBoardName,
  cpuVendor,
  gpuKind,
  intelArchitecture,
  intelGenerationFromName,
  isPlaceholder,
  parseCpuDescription,
  parseMicrocode,
  parsePciIds,
  scrubRegistryLocation,
  scrubUserPath
} from '../../src/main/scan/knowledge';

describe('arquitetura AMD por família/modelo', () => {
  it('reconhece o Ryzen 7000 (família 25, modelo 97 = 0x61)', () => {
    expect(amdArchitecture(25, 97)).toBe('Zen 4 (Raphael)');
  });
  it('reconhece Zen 3 (Vermeer) e Zen 2 (Matisse)', () => {
    expect(amdArchitecture(25, 0x21)).toBe('Zen 3 (Vermeer)');
    expect(amdArchitecture(23, 0x71)).toBe('Zen 2 (Matisse)');
  });
  it('não adivinha o que não está catalogado', () => {
    expect(amdArchitecture(25, 0x10)).toBeNull(); // servidor Genoa: fora da tabela
    expect(amdArchitecture(26, 0x44)).toBeNull(); // Zen 5: ainda não catalogado
    expect(amdArchitecture(15, 1)).toBeNull();
  });
});

describe('arquitetura Intel por modelo', () => {
  it('reconhece os modelos confirmados', () => {
    expect(intelArchitecture(6, 0x97)).toMatch(/Alder Lake/);
    expect(intelArchitecture(6, 0x9a)).toMatch(/móvel/);
    expect(intelArchitecture(6, 0xb7)).toMatch(/13ª ou 14ª/);
    expect(intelArchitecture(6, 0xa7)).toMatch(/Rocket Lake/);
  });
  it('não cataloga o modelo 0xBF (fonte sem confirmação) nem outras famílias', () => {
    expect(intelArchitecture(6, 0xbf)).toBeNull();
    expect(intelArchitecture(15, 0x97)).toBeNull();
  });
});

describe('geração e série pelo nome', () => {
  it.each([
    ['12th Gen Intel(R) Core(TM) i7-12700K', '12ª geração'],
    ['13th Gen Intel(R) Core(TM) i9-13900KF', '13ª geração'],
    ['Intel(R) Core(TM) i7-8700K CPU @ 3.70GHz', '8ª geração'],
    ['Intel(R) Core(TM) i5-10400 CPU @ 2.90GHz', '10ª geração'],
    ['Intel(R) Core(TM) Ultra 7 155H', 'Core Ultra (série 1)']
  ])('Intel: %s → %s', (name, expected) => {
    expect(intelGenerationFromName(name)).toBe(expected);
  });

  it.each([
    ['AMD Ryzen 9 7900X 12-Core Processor', 'Ryzen 7000'],
    ['AMD Ryzen 7 5800X3D 8-Core Processor', 'Ryzen 5000'],
    ['AMD Ryzen 5 3600 6-Core Processor', 'Ryzen 3000'],
    ['AMD Ryzen 9 PRO 7945', 'Ryzen 7000']
  ])('AMD: %s → %s', (name, expected) => {
    expect(amdSeriesFromName(name)).toBe(expected);
  });

  it('devolve null quando o nome não permite concluir', () => {
    expect(intelGenerationFromName('Pentium(R) Gold G5400')).toBeNull();
    expect(amdSeriesFromName('AMD Athlon 3000G')).toBeNull();
  });
});

describe('fabricante e descrição do CPUID', () => {
  it('identifica o fabricante', () => {
    expect(cpuVendor('AuthenticAMD', 'AMD Ryzen 9 7900X')).toBe('AMD');
    expect(cpuVendor('GenuineIntel', 'Intel(R) Core(TM) i7')).toBe('Intel');
    expect(cpuVendor('Qualcomm', 'Snapdragon X Elite')).toBe('Outro');
    expect(cpuVendor(null, null)).toBeNull();
  });
  it('extrai família, modelo e stepping', () => {
    expect(parseCpuDescription('AMD64 Family 25 Model 97 Stepping 2')).toEqual({ family: 25, model: 97, stepping: 2 });
    expect(parseCpuDescription('Intel64 Family 6 Model 154 Stepping 3')).toEqual({ family: 6, model: 154, stepping: 3 });
    expect(parseCpuDescription('texto qualquer')).toBeNull();
    expect(parseCpuDescription(null)).toBeNull();
  });
});

describe('placa-mãe', () => {
  it.each([
    ['TUF GAMING B650M-E WIFI', 'B650'],
    ['ROG STRIX X670E-E GAMING WIFI', 'X670E'],
    ['PRIME Z790-P WIFI', 'Z790'],
    ['MAG B550 TOMAHAWK', 'B550'],
    ['B450M DS3H', 'B450']
  ])('chipset de "%s" → %s', (name, expected) => {
    expect(chipsetFromBoardName(name)).toBe(expected);
  });
  it('não inventa chipset', () => {
    expect(chipsetFromBoardName('System Product Name')).toBeNull();
    expect(chipsetFromBoardName('Placa genérica 1234')).toBeNull();
    expect(chipsetFromBoardName(null)).toBeNull();
  });
  it('reconhece textos genéricos de firmware como não informativos', () => {
    expect(isPlaceholder('System Product Name')).toBe(true);
    expect(isPlaceholder('To Be Filled By O.E.M.')).toBe(true);
    expect(isPlaceholder('  default string ')).toBe(true);
    expect(isPlaceholder('TUF GAMING B650M-E WIFI')).toBe(false);
    expect(isPlaceholder(null)).toBe(false);
  });
});

describe('placas de vídeo', () => {
  it('extrai os IDs PCI', () => {
    expect(parsePciIds('PCI\\VEN_10DE&DEV_2D05&SUBSYS_41A21458&REV_A1\\X')).toEqual({ vendor: '10DE', device: '2D05' });
    expect(parsePciIds('USB\\VID_1234')).toBeNull();
    expect(parsePciIds(null)).toBeNull();
  });
  it.each([
    ['NVIDIA', 'NVIDIA GeForce RTX 5060', 'dedicada'],
    ['AMD', 'AMD Radeon RX 7800 XT', 'dedicada'],
    ['AMD', 'AMD Radeon(TM) Graphics', 'integrada'],
    ['AMD', 'AMD Radeon(TM) 780M Graphics', 'integrada'],
    ['AMD', 'AMD Radeon RX Vega 11 Graphics', 'integrada'], // APU, apesar do "RX" no nome
    ['AMD', 'AMD Radeon RX Vega 56', 'dedicada'],
    ['Intel', 'Intel(R) UHD Graphics 770', 'integrada'],
    ['Intel', 'Intel(R) Arc(TM) A770 Graphics', 'dedicada']
  ])('%s "%s" → %s', (vendor, name, expected) => {
    expect(gpuKind(vendor, name)).toBe(expected);
  });
  it('devolve null quando não dá para concluir', () => {
    expect(gpuKind('AMD', 'AMD Misteriosa 9000')).toBeNull();
    expect(gpuKind(null, 'Microsoft Basic Display Adapter')).toBeNull();
  });
});

describe('chassi e microcódigo', () => {
  it('classifica os tipos de chassi do SMBIOS', () => {
    expect(chassisKind(3)).toBe('desktop');
    expect(chassisKind(7)).toBe('desktop');
    expect(chassisKind(10)).toBe('portable');
    expect(chassisKind(9)).toBe('portable');
    expect(chassisKind(1)).toBe('unknown'); // "Outro"
    expect(chassisKind(2)).toBe('unknown'); // "Desconhecido"
    expect(chassisName(3)).toBe('Desktop');
    expect(chassisName(999)).toBeNull();
  });

  it('AMD: 4 bytes little-endian (0C 12 60 0A → 0x0A60120C)', () => {
    expect(parseMicrocode('AMD', [0x0c, 0x12, 0x60, 0x0a])?.value).toBe(0x0a60120c);
    expect(parseMicrocode('AMD', [0xff, 0xff, 0xff, 0xff])?.value).toBe(0xffffffff); // sem estouro de sinal
  });

  it('Intel: revisão na segunda metade dos 8 bytes', () => {
    expect(parseMicrocode('Intel', [0, 0, 0, 0, 0x2f, 0x01, 0, 0])?.value).toBe(0x12f);
    expect(parseMicrocode('Intel', [0x2f, 0x01, 0, 0, 0, 0, 0, 0])).toBeNull(); // formato não reconhecido: não chuta
    expect(parseMicrocode('Intel', [1, 2, 3, 4])).toBeNull();
  });

  it('entradas inválidas ou fabricante desconhecido não produzem número', () => {
    expect(parseMicrocode('AMD', null)).toBeNull();
    expect(parseMicrocode('AMD', [1, 2])).toBeNull();
    expect(parseMicrocode('AMD', [1, 2, 3, 300])).toBeNull();
    expect(parseMicrocode('Outro', [1, 2, 3, 4])).toBeNull();
    expect(parseMicrocode(null, [1, 2, 3, 4])).toBeNull();
  });
});

describe('anonimização', () => {
  it('troca a pasta pessoal por %USERPROFILE% sem diferenciar maiúsculas', () => {
    expect(scrubUserPath('C:\\Users\\Ana\\AppData\\Local\\X\\x.exe', 'C:\\Users\\Ana')).toBe('%USERPROFILE%\\AppData\\Local\\X\\x.exe');
    expect(scrubUserPath('c:\\users\\ana\\x.exe', 'C:\\Users\\Ana')).toBe('%USERPROFILE%\\x.exe');
    expect(scrubUserPath('C:\\Program Files\\X\\x.exe', 'C:\\Users\\Ana')).toBe('C:\\Program Files\\X\\x.exe');
    expect(scrubUserPath('qualquer', '')).toBe('qualquer');
  });
  it('esconde o SID da conta nos locais de registro', () => {
    expect(scrubRegistryLocation('HKU\\S-1-5-21-111-222-333-1001\\SOFTWARE\\Run')).toBe('HKCU\\SOFTWARE\\Run');
    expect(scrubRegistryLocation('HKU\\S-1-5-19\\SOFTWARE\\Run')).toBe('HKU\\(conta de sistema)\\SOFTWARE\\Run');
    expect(scrubRegistryLocation('HKLM\\SOFTWARE\\Run')).toBe('HKLM\\SOFTWARE\\Run');
  });
});
