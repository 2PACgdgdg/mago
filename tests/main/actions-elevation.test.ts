import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { ACTION_CATALOG } from '../../src/main/actions/catalog';
import {
  assertSafeArgs,
  buildElevatedCommand,
  buildLauncherCommand,
  ELEVATION_EXIT,
  ElevatedLauncher,
  encodePowerShell,
  type LaunchFn
} from '../../src/main/actions/elevation';
import { powershellPath, PowerShellRunner } from '../../src/main/scan/runner';

const scriptsDir = path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts');
const hashes = __SCRIPT_HASHES__;
const decode = (b64: string) => Buffer.from(b64, 'base64').toString('utf16le');
const GUID = '6a93ec26-284d-4943-9fc4-c9616def55c6';

describe('argumentos da linha de comando elevada', () => {
  it('aceita exatamente os argumentos que o catálogo gera', () => {
    const trim = ACTION_CATALOG['storage.enable-trim'];
    const power = ACTION_CATALOG['power.set-max-processor-state'];
    const lists = [
      trim.applyArgs({ ntfsDisableDeleteNotify: 1 }),
      trim.revertArgs({ previousValue: 1, leftValue: 0 }),
      power.applyArgs({ schemeGuid: GUID, maxProcessorStateAC: 70 }),
      power.revertArgs({ schemeGuid: GUID, previousValue: 70, leftValue: 100 }),
      power.revertArgs({ schemeGuid: GUID, previousValue: 0, leftValue: 100 }),
      ACTION_CATALOG['power.set-balanced-plan'].applyArgs({ activeGuid: GUID, saverGuid: GUID, balancedGuid: '381b4222-f694-41f0-9685-ff5bb260df2e' }),
      ACTION_CATALOG['power.set-balanced-plan'].revertArgs({ previousGuid: GUID, leftGuid: '381b4222-f694-41f0-9685-ff5bb260df2e' }),
      ['-Mode', 'apply', '-DryRun'],
      ['-Mode', 'check']
    ];
    for (const args of lists) {
      expect(args).not.toBeNull();
      expect(() => assertSafeArgs(args!)).not.toThrow();
    }
  });

  /**
   * Guarda contra o defeito que só aparece com o UAC LIGADO (neste PC ele está desligado e tudo roda já elevado, sem passar por
   * aqui): toda ação que pede administrador precisa gerar argumentos que a linha elevada aceita, no apply E no revert.
   * Uma ação de administrador nova sem estado de exemplo abaixo faz este teste falhar de propósito.
   */
  it('TODA ação que pede administrador gera argumentos aceitos pela linha elevada (apply e revert)', () => {
    const BAL = '381b4222-f694-41f0-9685-ff5bb260df2e';
    const HIGH = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
    const SAVER = 'a1841308-3541-4fab-bc81-f71556f20b4a';
    const svc = (name: string, startType: string, status: string) => ({ name, exists: true, startType, status });
    const states: Record<string, Record<string, unknown>> = {
      'storage.enable-trim': { ntfsDisableDeleteNotify: 1 },
      'power.set-max-processor-state': { schemeGuid: GUID, maxProcessorStateAC: 70 },
      'power.set-balanced-plan': { activeGuid: SAVER, saverGuid: SAVER, balancedGuid: BAL },
      'power.set-high-performance-plan': { activeGuid: BAL, balancedGuid: BAL, highGuid: HIGH, saverGuid: SAVER, highExists: true },
      'input.disable-usb-selective-suspend': { schemeGuid: GUID, usbSelectiveSuspendAC: 1 },
      'services.disable-telemetry': { services: [svc('DiagTrack', 'Auto', 'Running')] },
      'services.disable-fax': { services: [svc('Fax', 'Manual', 'Stopped')] },
      'services.disable-xbox': {
        services: [svc('XblAuthManager', 'Manual', 'Stopped'), svc('XblGameSave', 'Manual', 'Running'), svc('XboxNetApiSvc', 'Auto', 'Running'), svc('XboxGipSvc', 'Manual', 'Stopped')]
      }
    };
    for (const spec of Object.values(ACTION_CATALOG).filter((s) => s.requiresAdmin)) {
      const state = states[spec.id];
      expect(state, `${spec.id}: ação de administrador sem estado de exemplo neste teste`).toBeDefined();
      const apply = spec.applyArgs(state!);
      expect(apply, `${spec.id}: applyArgs`).not.toBeNull();
      expect(() => assertSafeArgs(apply!), `${spec.id} apply: ${apply!.join(' ')}`).not.toThrow();
      const undo = spec.undoData(state!);
      if (undo) {
        const revert = spec.revertArgs(undo);
        expect(revert, `${spec.id}: revertArgs`).not.toBeNull();
        expect(() => assertSafeArgs(revert!), `${spec.id} revert: ${revert!.join(' ')}`).not.toThrow();
      }
    }
  });

  it('serviços: um registro antigo (com vírgula) ainda pode ser desfeito, e é reenviado com "_"', () => {
    const xbox = ACTION_CATALOG['services.disable-xbox'];
    const args = xbox.revertArgs({ restore: 'XblAuthManager:Manual:0,XboxNetApiSvc:Auto:1' });
    expect(args).toEqual(['-Mode', 'revert', '-Group', 'xbox', '-Restore', 'XblAuthManager:Manual:0_XboxNetApiSvc:Auto:1']);
    expect(() => assertSafeArgs(args!)).not.toThrow();
    // nomes fora do grupo continuam recusados, em qualquer formato
    expect(xbox.revertArgs({ restore: 'DiagTrack:Auto:1' })).toBeNull();
    expect(xbox.revertArgs({ restore: 'XblAuthManager:Manual:0;calc' })).toBeNull();
  });

  it('recusa tentativas de injetar comandos', () => {
    const evil = [
      'apply; calc.exe',
      '$(calc)',
      '`calc`',
      'apply|more',
      'a&b',
      '"x"',
      "'x'",
      'apply\ncalc',
      '..\\..\\x',
      '-File',
      '-Command',
      '1000',
      '-1',
      '',
      ' ',
      GUID + ';x',
      'C:\\Windows\\System32\\calc.exe'
    ];
    for (const arg of evil) expect(() => assertSafeArgs([arg]), JSON.stringify(arg)).toThrow();
  });
});

describe('texto executado no processo elevado', () => {
  const base = { scriptPath: 'C:\\Program Files\\Mago\\resources\\scripts\\action-trim.ps1', sha256: 'ab'.repeat(32), args: ['-Mode', 'apply'], resultPath: 'C:\\Temp\\mago-run-x\\result.json' };

  it('lê o arquivo UMA vez, confere o hash dos bytes lidos e executa esses mesmos bytes', () => {
    const text = buildElevatedCommand(base);
    expect(text).toContain("$b=[IO.File]::ReadAllBytes($p)");
    expect(text).toContain('SHA256');
    expect(text).toContain(`if($h -ne '${'ab'.repeat(32)}'){exit ${ELEVATION_EXIT.integrity}}`);
    // executa a partir da memória (os bytes já conferidos), e não relendo o arquivo
    expect(text).toContain('[Text.Encoding]::UTF8.GetString($b)');
    expect(text.match(/ReadAllBytes/g)).toHaveLength(1);
    expect(text).not.toMatch(/-File|dot-source|\. \$p|Invoke-Expression|iex/i);
    // a conferência vem antes da execução
    expect(text.indexOf('exit 90')).toBeLessThan(text.indexOf('[scriptblock]::Create'));
  });

  it('caminhos com aspas simples não quebram a linha de comando nem permitem injeção', () => {
    const text = buildElevatedCommand({ ...base, scriptPath: "C:\\Users\\O'Brien'; calc; '\\x.ps1" });
    expect(text).toContain("$p='C:\\Users\\O''Brien''; calc; ''\\x.ps1'");
  });

  it('a linha de comando é compacta (limite do Windows para argumentos)', () => {
    expect(encodePowerShell(buildElevatedCommand(base)).length).toBeLessThan(2400);
    const stage1 = buildLauncherCommand(buildElevatedCommand(base), 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(encodePowerShell(stage1).length).toBeLessThan(8000);
  });

  it('recusa hash malformado e argumento fora da lista fechada', () => {
    expect(() => buildElevatedCommand({ ...base, sha256: 'xyz' })).toThrow();
    expect(() => buildElevatedCommand({ ...base, args: ['-Mode', 'apply; calc'] })).toThrow();
  });

  it('o lançador pede RunAs, trata o "Não" do UAC (erro 1223) e usa a etapa 2 em Base64', () => {
    const stage2 = buildElevatedCommand(base);
    const launcher = buildLauncherCommand(stage2, 'C:\\ps.exe');
    expect(launcher).toContain('-Verb RunAs');
    expect(launcher).toContain('-Wait');
    expect(launcher).toContain('1223');
    expect(launcher).toContain(`exit ${ELEVATION_EXIT.declined}`);
    expect(launcher).toContain(encodePowerShell(stage2));
    expect(decode(encodePowerShell(stage2))).toBe(stage2);
  });
});

describe('ElevatedLauncher (com um lançador falso)', () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

  /** Extrai o caminho do arquivo de resultado do comando que seria executado com administrador. */
  function resultPathOf(launchArgs: string[]): string {
    const stage1 = decode(launchArgs.at(-1)!);
    const stage2 = decode(/'-EncodedCommand',\s*'([^']+)'/.exec(stage1)![1]!);
    return /\$o='([^']+)'/.exec(stage2)![1]!.replaceAll("''", "'");
  }

  function make(code: number, writeResult?: string | null) {
    const seen: { resultPath?: string; stage2?: string } = {};
    const launch = vi.fn<LaunchFn>(async (_ps, args) => {
      seen.resultPath = resultPathOf(args);
      seen.stage2 = decode(/'-EncodedCommand',\s*'([^']+)'/.exec(decode(args.at(-1)!))![1]!);
      if (writeResult !== undefined && writeResult !== null) await (await import('node:fs/promises')).writeFile(seen.resultPath, writeResult, 'utf8');
      return { code };
    });
    return { launcher: new ElevatedLauncher({ scriptsDir, hashes }, launch), launch, seen };
  }

  const OK = JSON.stringify({ ok: true, mode: 'check', dryRun: false, commands: [] });

  it('sucesso: lê o resultado gravado pelo processo elevado e apaga a pasta de trabalho', async () => {
    const { launcher, seen } = make(0, OK);
    const out = await launcher.run('action-trim.ps1', ['-Mode', 'check']);
    expect(out).toEqual({ kind: 'done', json: JSON.parse(OK) });
    expect(seen.stage2).toContain(hashes['action-trim.ps1']!);
    expect(existsSync(path.dirname(seen.resultPath!))).toBe(false);
  });

  it('"Não" no UAC vira "recusado", não erro', async () => {
    const { launcher, seen } = make(ELEVATION_EXIT.declined);
    expect(await launcher.run('action-trim.ps1', ['-Mode', 'apply'])).toEqual({ kind: 'declined' });
    expect(existsSync(path.dirname(seen.resultPath!))).toBe(false);
  });

  it.each([
    [ELEVATION_EXIT.startFailed, /não conseguiu iniciar/],
    [ELEVATION_EXIT.integrity, /integridade/],
    [ELEVATION_EXIT.error, /terminou com erro/],
    [77, /terminou com erro/]
  ])('código de saída %i vira falha explicada', async (code, message) => {
    const { launcher } = make(code);
    const out = await launcher.run('action-trim.ps1', ['-Mode', 'apply']);
    expect(out.kind).toBe('failed');
    expect(out.kind === 'failed' && out.message).toMatch(message);
  });

  it('sem resultado ou com resultado ilegível, não afirma sucesso', async () => {
    expect((await make(0, null).launcher.run('action-trim.ps1', ['-Mode', 'check'])).kind).toBe('failed');
    const garbled = await make(0, '{isso não é json').launcher.run('action-trim.ps1', ['-Mode', 'check']);
    expect(garbled).toMatchObject({ kind: 'failed', message: expect.stringMatching(/ilegível/) });
  });

  it('script com hash diferente do registrado no build NÃO chega a pedir elevação', async () => {
    const launch = vi.fn<LaunchFn>(async () => ({ code: 0 }));
    const launcher = new ElevatedLauncher({ scriptsDir, hashes: { ...hashes, 'action-trim.ps1': 'f'.repeat(64) } }, launch);
    expect(await launcher.run('action-trim.ps1', ['-Mode', 'check'])).toMatchObject({ kind: 'failed', message: expect.stringMatching(/alterado/) });
    expect(launch).not.toHaveBeenCalled();
    const unregistered = new ElevatedLauncher({ scriptsDir, hashes: {} }, launch);
    expect((await unregistered.run('action-trim.ps1', ['-Mode', 'check'])).kind).toBe('failed');
    expect(launch).not.toHaveBeenCalled();
  });

  it('argumento fora da lista fechada é recusado antes de lançar qualquer coisa', async () => {
    const { launcher, launch } = make(0, OK);
    await expect(launcher.run('action-trim.ps1', ['-Mode', 'apply; calc'])).rejects.toThrow(/não permitido/);
    expect(launch).not.toHaveBeenCalled();
  });

  it('cancelado antes de lançar: não pede elevação', async () => {
    const { launcher, launch } = make(0, OK);
    const controller = new AbortController();
    controller.abort();
    expect(await launcher.run('action-trim.ps1', ['-Mode', 'check'], controller.signal)).toEqual({ kind: 'cancelled' });
    expect(launch).not.toHaveBeenCalled();
  });
});

/* ───────── Cadeia real, apenas com scripts em modo de leitura ───────── */

const runner = new PowerShellRunner({ scriptsDir, hashes });
const elevatedNow = process.platform === 'win32' && (await runner.run('action-trim.ps1', { args: ['-Mode', 'check'] }).then((r) => (r.json as { isElevated?: boolean }).isElevated === true, () => false));

describe.skipIf(process.platform !== 'win32')('processo elevado real (somente leitura)', () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

  function stage2Run(scriptPath: string, sha256: string, resultPath: string, args: readonly string[] = ['-Mode', 'check']) {
    const text = buildElevatedCommand({ scriptPath, sha256, args, resultPath });
    return spawnSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodePowerShell(text)], { encoding: 'utf8', windowsHide: true });
  }

  it('serviços com vários itens passam pela linha elevada de verdade (simulação: nada é alterado)', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mago-el-'));
    dirs.push(dir);
    const result = path.join(dir, 'r.json');
    const args = ['-Mode', 'apply', '-Group', 'xbox', '-Expect', 'XblAuthManager:Manual_XblGameSave:Manual', '-DryRun'];
    const run = stage2Run(path.join(scriptsDir, 'action-services.ps1'), hashes['action-services.ps1']!, result, args);
    expect(run.status).toBe(ELEVATION_EXIT.ok);
    const out = JSON.parse(readFileSync(result, 'utf8')) as { ok: boolean; kind?: string; mode: string };
    expect(out.mode).toBe('apply');
    // o parâmetro chegou inteiro ao script: ou a simulação passou, ou o script recusou pelo ESTADO (nunca por formato)
    if (!out.ok) expect(['state-changed', 'service-missing', 'not-eligible']).toContain(out.kind);
  });

  it('hash correto: executa o script e grava o resultado', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mago-el-'));
    dirs.push(dir);
    const result = path.join(dir, 'r.json');
    const run = stage2Run(path.join(scriptsDir, 'action-trim.ps1'), hashes['action-trim.ps1']!, result);
    expect(run.status).toBe(ELEVATION_EXIT.ok);
    expect(JSON.parse(readFileSync(result, 'utf8'))).toMatchObject({ ok: true, mode: 'check' });
  });

  it('arquivo adulterado depois da conferência antecipada: o processo recusa (código 90) e não grava resultado', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mago-el-'));
    dirs.push(dir);
    const copy = path.join(dir, 'action-trim.ps1');
    copyFileSync(path.join(scriptsDir, 'action-trim.ps1'), copy);
    const trusted = hashes['action-trim.ps1']!;
    writeFileSync(copy, readFileSync(copy, 'utf8') + '\n# adulterado\n');
    const result = path.join(dir, 'r.json');
    const run = stage2Run(copy, trusted, result);
    expect(run.status).toBe(ELEVATION_EXIT.integrity);
    expect(existsSync(result)).toBe(false);
    await mkdir(dir, { recursive: true });
  });

  // Só roda se o app JÁ está com privilégios de administrador: assim o Windows não mostra nenhum diálogo.
  it.skipIf(!elevatedNow)('cadeia completa com RunAs (sem diálogo, pois já é administrador): ponto de restauração em modo "check"', async () => {
    const launcher = new ElevatedLauncher({ scriptsDir, hashes });
    const out = await launcher.run('action-restore-point.ps1', ['-Mode', 'check']);
    expect(out.kind).toBe('done');
    if (out.kind === 'done') expect(out.json).toMatchObject({ ok: true, mode: 'check', isElevated: true });
  }, 60_000);
});
