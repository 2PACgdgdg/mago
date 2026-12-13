import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TWEAK_IDS } from '../../src/main/extreme/tweaks';

/**
 * Roda o extreme-tweaks.ps1 DE VERDADE neste Windows, só em `check` e `-DryRun` (nada é gravado no registro).
 * Guarda o defeito de 2026-11-30: com UM alvo só, o PowerShell desembrulhava a lista de -Expect/-Restore e o script
 * lia o primeiro caractere ("none" -> "n", "0" -> 48). O desfazer do MPO gravaria 110 em vez de apagar o valor.
 */
const script = path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts', 'extreme-tweaks.ps1');

interface Out {
  ok: boolean;
  kind?: string;
  commands: string[];
  state?: { values?: Array<{ name: string; present: boolean; value: number | null }> };
}

const run = (...args: string[]): Out =>
  JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, ...args], { encoding: 'utf8' })) as Out;

describe.skipIf(process.platform !== 'win32')('extreme-tweaks.ps1 neste Windows (só leitura e simulação)', () => {
  it('desfazer com um alvo só: "none" apaga o valor e um número grava aquele número', () => {
    expect(run('-Mode', 'revert', '-Tweak', 'mpo-off', '-Restore', 'none', '-DryRun').commands).toEqual(['reg: remover HKLM:\\SOFTWARE\\Microsoft\\Windows\\Dwm\\OverlayTestMode']);
    const paging = run('-Mode', 'revert', '-Tweak', 'paging-executive-off', '-Restore', '0', '-DryRun').commands;
    expect(paging).toHaveLength(1);
    expect(paging[0]).toMatch(/\\DisablePagingExecutive = 0$/);
    expect(run('-Mode', 'revert', '-Tweak', 'paging-executive-off', '-Restore', '48', '-DryRun').commands[0]).toMatch(/= 48$/);
  });

  it('aplicar com um alvo só confere o valor lido como TEXTO inteiro (o -Expect atual passa, um diferente é recusado)', () => {
    for (const id of TWEAK_IDS) {
      const check = run('-Mode', 'check', '-Tweak', id);
      expect(check.ok, id).toBe(true);
      const values = check.state?.values ?? [];
      if (values.length === 0) continue; // GPU sem NVIDIA
      const current = values.map((v) => (v.present && v.value !== null ? String(v.value) : 'none')).join('_');
      const same = run('-Mode', 'apply', '-Tweak', id, '-Expect', current, '-DryRun');
      expect(same.ok, `${id} -Expect ${current}`).toBe(true);
      expect(same.commands.length, id).toBe(values.length);
      const other = values.map((v) => (v.present ? 'none' : '7')).join('_');
      expect(run('-Mode', 'apply', '-Tweak', id, '-Expect', other, '-DryRun').kind, `${id} -Expect ${other}`).toBe('state-changed');
    }
  });

  it('desfazer com vários alvos e contagem errada', () => {
    expect(run('-Mode', 'revert', '-Tweak', 'uac-off', '-Restore', '1_5', '-DryRun').commands).toHaveLength(2);
    expect(run('-Mode', 'revert', '-Tweak', 'uac-off', '-Restore', '1', '-DryRun').kind).toBe('restore-mismatch');
  });
});
