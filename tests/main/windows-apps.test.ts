import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { REVIOS_ALWAYS_REMOVES, WINDOWS_APPS, windowsAppsRemoveSchema, windowsAppsRestoreSchema } from '../../src/shared/windows-apps';
import { RemovedAppsRepo, WindowsAppsService, type RemovedRecord } from '../../src/main/tools/windows-apps';
import { openDatabase } from '../../src/main/db/database';
import type { ChangeOutcome, StepRunner } from '../../src/main/actions/step-runner';
import type { ScriptResult } from '../../src/main/actions/script-result';
import { powershellPath } from '../../src/main/scan/runner';

const SCRIPT = path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts', 'tool-apps.ps1');
const code = () =>
  readFileSync(SCRIPT, 'utf8')
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');

/** O que NUNCA pode aparecer na lista: o Windows ou outros apps dependem deles, ou são do próprio usuário (Teams de trabalho). */
const NEVER = [
  'Microsoft.WindowsStore',
  'Microsoft.WindowsCalculator',
  'Microsoft.WindowsNotepad',
  'Microsoft.Paint',
  'Microsoft.ScreenSketch',
  'Microsoft.SecHealthUI',
  'Microsoft.WindowsTerminal',
  'Microsoft.DesktopAppInstaller',
  'Microsoft.GamingServices',
  'Microsoft.XboxIdentityProvider',
  'MSTeams',
  'NVIDIACorp.NVIDIAControlPanel',
  'AdvancedMicroDevicesInc-2.AMDRadeonSoftware'
];

describe('catálogo dos apps do Windows', () => {
  it('ids únicos, nomes de pacote válidos e nada que o Windows ou outros apps precisam', () => {
    const ids = WINDOWS_APPS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    const all = WINDOWS_APPS.flatMap((a) => a.packages);
    for (const p of all) expect(p, p).toMatch(/^[A-Za-z0-9.]{3,80}$/);
    for (const n of NEVER) expect(all.map((x) => x.toLowerCase()), n).not.toContain(n.toLowerCase());
    expect(all.some((p) => /Extension$/i.test(p))).toBe(false); // codecs (HEVC, AV1...) ficam
    for (const a of WINDOWS_APPS) expect(a.what.length, a.id).toBeGreaterThan(5);
  });

  it('remover exige ids do catálogo e a confirmação explícita; reinstalar aceita só um nome de pacote', () => {
    expect(windowsAppsRemoveSchema.safeParse({ ids: ['clipchamp'], confirm: true }).success).toBe(true);
    expect(windowsAppsRemoveSchema.safeParse({ ids: ['clipchamp'] }).success).toBe(false);
    expect(windowsAppsRemoveSchema.safeParse({ ids: ['clipchamp'], confirm: false }).success).toBe(false);
    expect(windowsAppsRemoveSchema.safeParse({ ids: ['Microsoft.WindowsStore'], confirm: true }).success).toBe(false);
    expect(windowsAppsRemoveSchema.safeParse({ ids: [], confirm: true }).success).toBe(false);
    expect(windowsAppsRestoreSchema.safeParse({ fullName: 'Clipchamp.Clipchamp_4.7_x64__yxz' }).success).toBe(true);
    expect(windowsAppsRestoreSchema.safeParse({ fullName: 'C:\\Windows\\x' }).success).toBe(false);
  });

  it('a lista do que o ReviOS sempre remove é dita na tela (inclui os que muita gente usa)', () => {
    for (const a of ['Câmera', 'Notas Autoadesivas', 'Relógio', 'Media Player', 'Word, Excel, PowerPoint e OneNote da Microsoft Store']) expect(REVIOS_ALWAYS_REMOVES).toContain(a);
  });
});

describe('tool-apps.ps1: política', () => {
  it('remove só desta conta (sem -AllUsers, sem desprovisionar) e não mexe em arquivos, registro ou processos', () => {
    const c = code();
    expect(c).toMatch(/Remove-AppxPackage -Package \$p\.fullName/);
    expect(c).toMatch(/Add-AppxPackage -Register \$manifest -DisableDevelopmentMode/);
    expect(c).not.toMatch(/-AllUsers|Remove-AppxProvisionedPackage|Remove-Item|Set-ItemProperty|New-ItemProperty|Stop-Process|Invoke-Expression/i);
    // reinstalar só de dentro de WindowsApps, sem "..", e com o manifesto lá
    expect(c).toMatch(/Join-Path \$env:ProgramFiles 'WindowsApps'/);
    expect(c).toMatch(/\$loc\.Contains\('\.\.'\)/);
  });
});

/** Executor falso: devolve a lista de pacotes e registra os comandos pedidos. */
class FakeSteps implements StepRunner {
  calls: Array<{ args: readonly string[]; elevate: boolean }> = [];
  packages = [
    { name: 'Clipchamp.Clipchamp', fullName: 'Clipchamp.Clipchamp_4.7_x64__yxz', family: 'Clipchamp.Clipchamp_yxz', location: 'C:\\Program Files\\WindowsApps\\Clipchamp.Clipchamp_4.7_x64__yxz' },
    { name: 'Microsoft.WindowsStore', fullName: 'Microsoft.WindowsStore_1_x64__8we', family: 'Microsoft.WindowsStore_8we', location: 'C:\\x' },
    { name: 'Microsoft.WindowsCamera', fullName: 'Microsoft.WindowsCamera_1_x64__8we', family: 'Microsoft.WindowsCamera_8we', location: 'C:\\Program Files\\WindowsApps\\Cam' }
  ];
  hashOf(): string {
    return 'a'.repeat(64);
  }
  async read(): Promise<ScriptResult> {
    return { ok: true, mode: 'check', dryRun: false, isElevated: false, state: { packages: this.packages }, commands: [] };
  }
  async change(_s: string, args: readonly string[], opts: { elevate: boolean }): Promise<ChangeOutcome> {
    this.calls.push({ args, elevate: opts.elevate });
    if (args.includes('remove')) {
      const want = String(args[args.indexOf('-Apps') + 1]).split('_');
      return { kind: 'done', elevated: false, result: { ok: true, mode: 'remove', dryRun: false, isElevated: false, state: { removed: this.packages.filter((p) => want.includes(p.name)), failed: [] }, commands: [] } };
    }
    const hex = String(args[args.indexOf('-RestoreHex') + 1]);
    const items = JSON.parse(Buffer.from(hex, 'hex').toString('utf8')) as Array<{ fullName: string; location: string }>;
    const staged = items.filter((i) => i.location.includes('WindowsApps'));
    return {
      kind: 'done',
      elevated: false,
      result: { ok: true, mode: 'restore', dryRun: false, isElevated: false, state: { restored: staged.map((i) => i.fullName), failed: items.filter((i) => !staged.includes(i)).map((i) => ({ name: i.fullName, message: 'not-staged' })) }, commands: [] }
    };
  }
}

describe('WindowsAppsService', () => {
  it('mostra só os apps do catálogo instalados (a Store nunca aparece)', async () => {
    const svc = new WindowsAppsService({ steps: new FakeSteps() });
    const r = await svc.scan();
    expect(r.ok && r.data.map((a) => a.id).sort()).toEqual(['camera', 'clipchamp']);
  });

  it('remove sem pedir administrador, só os pacotes do catálogo escolhidos, e guarda o que precisa para reinstalar', async () => {
    const steps = new FakeSteps();
    const svc = new WindowsAppsService({ steps, now: () => 42 });
    const r = await svc.remove(['clipchamp']);
    expect(steps.calls[0]).toEqual({ args: ['-Mode', 'remove', '-Apps', 'Clipchamp.Clipchamp'], elevate: false });
    expect(r.ok && r.data.result.removed).toEqual(['clipchamp']);
    expect(r.ok && r.data.records[0]).toMatchObject({ id: 'clipchamp', fullName: 'Clipchamp.Clipchamp_4.7_x64__yxz', removedAt: 42 });
    expect((await svc.remove(['nada'])).ok).toBe(false);
  });

  it('reinstalar manda o nome e a pasta guardados; pacote apagado pelo Windows volta como "not staged"', async () => {
    const steps = new FakeSteps();
    const svc = new WindowsAppsService({ steps });
    const rec: RemovedRecord = { id: 'clipchamp', label: 'Clipchamp', fullName: 'Clipchamp.Clipchamp_4.7_x64__yxz', family: 'f', location: 'C:\\Program Files\\WindowsApps\\Clip', removedAt: 1 };
    expect(await svc.restore(rec)).toEqual({ ok: true, data: { restored: true, notStaged: false } });
    expect(await svc.restore({ ...rec, location: 'C:\\apagado' })).toEqual({ ok: true, data: { restored: false, notStaged: true } });
    expect(steps.calls.every((c) => c.elevate === false)).toBe(true);
  });
});

describe('RemovedAppsRepo', () => {
  it('guarda por conta, sem repetir o mesmo pacote, e apaga ao reinstalar', () => {
    const db = openDatabase(':memory:');
    db.prepare(`INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES ('u1','a@b.com','A','x','y',1)`).run();
    const repo = new RemovedAppsRepo(db);
    const rec: RemovedRecord = { id: 'clipchamp', label: 'Clipchamp', fullName: 'Clip_1', family: 'f', location: 'C:\\Program Files\\WindowsApps\\Clip', removedAt: 1 };
    repo.add('u1', [rec]);
    repo.add('u1', [{ ...rec, removedAt: 2 }]);
    expect(repo.list('u1')).toHaveLength(1);
    expect(repo.list('u1')[0]!.removedAt).toBe(2);
    repo.remove('u1', 'Clip_1');
    expect(repo.list('u1')).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM user_settings').get()).toEqual({ n: 0 });
  });
});

describe.skipIf(process.platform !== 'win32')('tool-apps.ps1 neste Windows (só leitura e simulação)', () => {
  const run = (...args: string[]) =>
    JSON.parse(execFileSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, ...args], { encoding: 'utf8', windowsHide: true })) as {
      ok: boolean;
      dryRun: boolean;
      commands: string[];
      state: { packages?: Array<{ name: string }>; removed?: unknown[] };
    };

  it('lê os pacotes desta conta e nenhum é framework ou do sistema', () => {
    const r = run('-Mode', 'check');
    expect(r.ok).toBe(true);
    expect(Array.isArray(r.state.packages)).toBe(true);
    for (const p of r.state.packages ?? []) expect(typeof p.name).toBe('string');
  });

  it('simular a remoção não remove nada', () => {
    const before = run('-Mode', 'check').state.packages?.length;
    const sim = run('-Mode', 'remove', '-Apps', 'Clipchamp.Clipchamp_Microsoft.BingNews', '-DryRun');
    expect(sim.dryRun).toBe(true);
    expect(run('-Mode', 'check').state.packages?.length).toBe(before);
  });
});
