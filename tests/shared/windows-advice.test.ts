import { describe, expect, it } from 'vitest';
import { adviseWindows, cpuSupportsWindows11, type WindowsAdviceInput } from '../../src/shared/windows-advice';

const pc: WindowsAdviceInput = {
  osName: 'Windows 11 Pro',
  edition: 'Professional',
  language: 'pt-BR',
  tpm: 'TPM 2.0',
  firmware: 'UEFI',
  secureBoot: true,
  cpuName: 'AMD Ryzen 9 7900X 12-Core Processor',
  cpuVendor: 'AMD',
  arm: false,
  goal: 'games'
};

describe('processador na lista do Windows 11 (pelo nome)', () => {
  it('Intel de 8ª geração em diante e Core Ultra; AMD Ryzen 2000 em diante (menos os 2200G/2400G); o resto o Mago não afirma', () => {
    expect(cpuSupportsWindows11('Intel(R) Core(TM) i7-8700K CPU @ 3.70GHz')).toBe(true);
    expect(cpuSupportsWindows11('Intel(R) Core(TM) i5-7600K CPU @ 3.80GHz')).toBe(false);
    expect(cpuSupportsWindows11('13th Gen Intel(R) Core(TM) i9-13900K')).toBe(true);
    expect(cpuSupportsWindows11('Intel(R) Core(TM) Ultra 7 265K')).toBe(true);
    expect(cpuSupportsWindows11('AMD Ryzen 9 7900X 12-Core Processor')).toBe(true);
    expect(cpuSupportsWindows11('AMD Ryzen 7 1700X Eight-Core Processor')).toBe(false);
    expect(cpuSupportsWindows11('AMD Ryzen 5 2400G with Radeon Vega Graphics')).toBe(false);
    expect(cpuSupportsWindows11('AMD Ryzen 5 2600 Six-Core Processor')).toBe(true);
    expect(cpuSupportsWindows11('Intel(R) Pentium(R) Gold G5400')).toBeNull();
    expect(cpuSupportsWindows11(null)).toBeNull();
  });
});

describe('qual Windows instalar', () => {
  it('neste PC (Pro, Ryzen 7000, UEFI, TPM 2.0): Windows 11 Pro 26H2, sem avisos, com o ReviOS 26.10', () => {
    const a = adviseWindows(pc);
    expect(a.title).toBe('Windows 11 Pro 26H2');
    expect(a.meetsRequirements).toBe(true);
    expect(a.warnings).toEqual([]);
    expect(a.reviosVersion).toBe('26.10');
    expect(a.reasons.join(' ')).toMatch(/licença deste PC é Pro/);
  });

  it('licença Home: fica no Home (mesmo desempenho em jogos); no perfil Trabalho, diz quando o Pro faz diferença', () => {
    const home = adviseWindows({ ...pc, osName: 'Windows 11 Home', edition: 'Core' });
    expect(home.edition).toBe('Home');
    expect(home.reasons.join(' ')).toMatch(/mesmo desempenho em jogos/);
    expect(adviseWindows({ ...pc, osName: 'Windows 11 Home', edition: 'Core', goal: 'work' }).reasons.join(' ')).toMatch(/BitLocker/);
  });

  it('PC sem os requisitos: avisa o que falta, a opção do Rufus e que o Windows 10 só tem atualização pelo ESU até 12/10/2027', () => {
    const old = adviseWindows({ ...pc, tpm: 'TPM 1.2', cpuName: 'Intel(R) Core(TM) i5-6500 CPU' });
    expect(old.meetsRequirements).toBe(false);
    expect(old.warnings.join(' ')).toMatch(/TPM 2\.0/);
    expect(old.warnings.join(' ')).toMatch(/Rufus/);
    expect(old.warnings.join(' ')).toMatch(/12\/10\/2027/);
  });

  it('Secure Boot desligado num PC UEFI pede para ligar; ARM vira ARM64; sem dados, não afirma', () => {
    expect(adviseWindows({ ...pc, secureBoot: false }).warnings.join(' ')).toMatch(/Secure Boot está desligado/);
    expect(adviseWindows({ ...pc, arm: true, cpuName: 'Snapdragon X Elite' }).arch).toBe('ARM64');
    const unknown = adviseWindows({ ...pc, tpm: null, firmware: null, cpuName: null, edition: null, osName: null });
    expect(unknown.meetsRequirements).toBeNull();
    expect(unknown.edition).toBe('mesma de hoje');
  });
});
