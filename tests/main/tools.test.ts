import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { BOOST_APPS, BOOST_PROTECTED, boostCloseSchema } from '../../src/shared/game-boost';
import { TEMP_TARGETS, tempCleanSchema } from '../../src/shared/cleanup';
import { FIDO_DOWNLOAD, MEDIA_LINKS, RUFUS_DOWNLOADS, bootMenuKey, isMicrosoftIsoUrl, isoLanguageFor, msIsoHash } from '../../src/shared/install-media';
import type { InstallMediaDeps } from '../../src/main/tools/install-media';
import { GameBoostService, reopenablePath } from '../../src/main/tools/game-boost';
import { CleanupService, toHex } from '../../src/main/tools/cleanup';
import { InstallMediaService, detectArch, releaseOf } from '../../src/main/tools/install-media';
import type { ChangeOutcome, StepRunner } from '../../src/main/actions/step-runner';
import type { ScriptResult } from '../../src/main/actions/script-result';
import { parseScriptResult } from '../../src/main/actions/script-result';
import { assertSafeArgs, buildElevatedCommand, ELEVATION_EXIT, encodePowerShell } from '../../src/main/actions/elevation';
import { ACTION_CATALOG } from '../../src/main/actions/catalog';
import { powershellPath, type ScriptName, type ScriptRunner } from '../../src/main/scan/runner';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const SCRIPTS = path.join(ROOT, 'resources', 'scripts');
const TOOL_SCRIPTS = readdirSync(SCRIPTS).filter((f) => f.startsWith('tool-')).sort();
const src = (f: string) => readFileSync(path.join(SCRIPTS, f), 'utf8');
const code = (f: string) =>
  src(f)
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');
const onWindows = process.platform === 'win32';

/* ───────── Modo Jogo ───────── */

describe('Modo Jogo: catálogo fixo', () => {
  it('ids únicos e só com letras, números e hífen (vão para a linha de comando separados por "_")', () => {
    const ids = BOOST_APPS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]{1,30}$/);
  });

  it('apps de conversa (Discord, TeamSpeak e afins) NUNCA estão entre os que fecham', () => {
    const closing = new Set(BOOST_APPS.flatMap((a) => a.processes.map((p) => p.toLowerCase())));
    for (const p of BOOST_PROTECTED.flatMap((x) => x.processes)) expect(closing.has(p.toLowerCase()), p).toBe(false);
    for (const label of ['Discord', 'TeamSpeak', 'Mumble', 'Microsoft Teams', 'WhatsApp', 'Telegram']) expect(BOOST_PROTECTED.map((x) => x.label)).toContain(label);
    // nem launchers de jogos, nem nada do Windows, de segurança ou de driver
    for (const p of ['steam', 'EpicGamesLauncher', 'Battle.net', 'RiotClientServices', 'explorer', 'svchost', 'MsMpEng', 'NVDisplay.Container', 'audiodg', 'msedgewebview2']) {
      expect(closing.has(p.toLowerCase()), p).toBe(false);
    }
  });

  it('navegadores vêm marcados e fecham à força o que sobrar; Office nunca é fechado à força e vem desmarcado', () => {
    for (const a of BOOST_APPS.filter((x) => x.category === 'browsers')) expect(a).toMatchObject({ force: true, defaultOn: true });
    for (const a of BOOST_APPS.filter((x) => x.category === 'office')) expect(a).toMatchObject({ force: false, defaultOn: false });
    for (const name of ['chrome', 'msedge', 'firefox', 'brave', 'opera']) expect(BOOST_APPS.some((a) => a.processes.includes(name)), name).toBe(true);
  });

  it('a tabela do script é IGUAL à do app (mesmos ids, processos e "força")', () => {
    const text = src('tool-close-apps.ps1');
    const block = /\$table = \[ordered\]@\{([\s\S]*?)\n\}/.exec(text)![1]!;
    const rows = [...block.matchAll(/'([a-z0-9-]+)'\s*=\s*@\(([01]),\s*([^)]*)\)/g)].map((m) => ({
      id: m[1],
      force: m[2] === '1',
      processes: [...m[3]!.matchAll(/'([^']+)'/g)].map((x) => x[1])
    }));
    expect(rows).toEqual(BOOST_APPS.map((a) => ({ id: a.id, force: a.force, processes: [...a.processes] })));
    const prot = /\$protected = \[ordered\]@\{([\s\S]*?)\n\}/.exec(text)![1]!;
    const protRows = [...prot.matchAll(/'([^']+)'\s*=\s*@\(([^)]*)\)/g)].map((m) => ({ label: m[1], processes: [...m[2]!.matchAll(/'([^']+)'/g)].map((x) => x[1]) }));
    expect(protRows).toEqual(BOOST_PROTECTED.map((p) => ({ label: p.label, processes: [...p.processes] })));
  });

  it('o pedido exige a confirmação e só aceita ids do catálogo', () => {
    expect(boostCloseSchema.safeParse({ appIds: ['chrome'], confirm: true }).success).toBe(true);
    expect(boostCloseSchema.safeParse({ appIds: ['chrome'], confirm: false }).success).toBe(false);
    expect(boostCloseSchema.safeParse({ appIds: ['discord'], confirm: true }).success).toBe(false);
    expect(boostCloseSchema.safeParse({ appIds: ['chrome; calc'], confirm: true }).success).toBe(false);
  });

  it('só reabre pelo caminho do programa PRINCIPAL do app, absoluto e fora da pasta protegida da Store', () => {
    expect(reopenablePath('chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')).not.toBeNull();
    expect(reopenablePath('brave', 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\BraveCrashHandler.exe')).toBeNull();
    expect(reopenablePath('chrome', 'C:\\Temp\\..\\x\\chrome.exe')).toBeNull();
    expect(reopenablePath('chrome', 'chrome.exe')).toBeNull();
    expect(reopenablePath('chrome', 'C:\\x\\calc.exe')).toBeNull();
    expect(reopenablePath('widgets', 'C:\\Program Files\\WindowsApps\\MicrosoftWindows.Client.WebExperience\\Widgets.exe')).toBeNull();
    expect(reopenablePath('discord', 'C:\\x\\Discord.exe')).toBeNull();
  });
});

function fakeRunner(responses: Record<string, unknown>): ScriptRunner & { calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    async run(_script: ScriptName, options = {}) {
      const args = [...(options.args ?? [])];
      calls.push(args);
      const mode = args[args.indexOf('-Mode') + 1] ?? '';
      return { json: responses[mode], durationMs: 1 };
    }
  };
}

describe('Modo Jogo: serviço', () => {
  it('lista o que está aberto (só ids do catálogo), fecha, soma a memória liberada e reabre pelo caminho lido antes', async () => {
    const runner = fakeRunner({
      check: {
        ok: true,
        state: {
          running: [
            { id: 'chrome', processCount: 30, memoryBytes: 2_000_000_000, windows: 2 },
            { id: 'word', processCount: 1, memoryBytes: 100_000_000, windows: 1 },
            { id: 'malicioso', processCount: 1, memoryBytes: 1, windows: 1 }
          ],
          protectedRunning: ['Discord']
        }
      },
      close: {
        ok: true,
        state: {
          items: [
            { id: 'chrome', before: 30, remaining: 0, memoryBytes: 2_000_000_000, path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', force: true },
            { id: 'word', before: 1, remaining: 1, memoryBytes: 100_000_000, path: 'C:\\Office\\WINWORD.EXE', force: false }
          ]
        }
      }
    });
    const openProgram = vi.fn(async () => '');
    const svc = new GameBoostService({ runner, openProgram, now: () => 1 });
    const scan = await svc.scan();
    expect(scan.ok && scan.data.running.map((a) => a.id)).toEqual(['chrome', 'word']); // o id desconhecido é ignorado
    expect(scan.ok && scan.data.running.find((a) => a.id === 'word')).toMatchObject({ defaultOn: false, force: false });
    expect(scan.ok && scan.data.protectedRunning).toEqual(['Discord']);

    const closed = await svc.close({ appIds: ['chrome', 'word'], confirm: true });
    expect(runner.calls.at(-1)).toEqual(['-Mode', 'close', '-Apps', 'chrome_word']);
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    expect(closed.data.items.map((i) => [i.id, i.status])).toEqual([
      ['chrome', 'closed'],
      ['word', 'asked']
    ]);
    expect(closed.data.freedBytes).toBe(2_000_000_000);
    expect(closed.data.reopenable).toEqual([{ id: 'chrome', label: 'Google Chrome' }]);

    const re = await svc.reopen({ appIds: ['chrome', 'word'] });
    expect(openProgram).toHaveBeenCalledWith('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
    expect(re.ok && re.data).toEqual({ reopened: ['Google Chrome'], failed: ['Word'] });
  });
});

/* ───────── Limpeza ───────── */

/** Executor de passos falso: guarda as chamadas e responde por script/modo. */
class Steps implements StepRunner {
  calls: Array<{ kind: 'read' | 'change'; script: string; args: string[]; elevate?: boolean }> = [];
  elevated = false;
  declineElevation = false;
  constructor(private readonly reply: (script: string, args: string[]) => Partial<ScriptResult>) {}
  hashOf(): string {
    return 'a'.repeat(64);
  }
  async read(script: ScriptName, args: readonly string[]): Promise<ScriptResult> {
    this.calls.push({ kind: 'read', script, args: [...args] });
    return { ok: true, mode: 'check', dryRun: false, isElevated: this.elevated, commands: [], ...this.reply(script, [...args]) };
  }
  async change(script: ScriptName, args: readonly string[], options: { elevate: boolean }): Promise<ChangeOutcome> {
    this.calls.push({ kind: 'change', script, args: [...args], elevate: options.elevate });
    if (options.elevate) assertSafeArgs(args); // tudo o que sobe para administrador tem que passar na lista de argumentos
    if (options.elevate && this.declineElevation) return { kind: 'declined' };
    return { kind: 'done', elevated: options.elevate, result: { ok: true, mode: 'apply', dryRun: false, isElevated: this.elevated, commands: [], ...this.reply(script, [...args]) } };
  }
}

describe('Limpeza: temporários', () => {
  it('os alvos são os 7 do "Limpar Arquivos Temporarios.bat", e só Temp do Windows e Prefetch pedem administrador', () => {
    expect(TEMP_TARGETS.map((t) => t.id)).toEqual(['temp-user', 'temp-win', 'prefetch', 'recent', 'nv-dxcache', 'nv-glcache', 'recycle-bin']);
    expect(TEMP_TARGETS.filter((t) => t.needsAdmin).map((t) => t.id)).toEqual(['temp-win', 'prefetch']);
    expect(tempCleanSchema.safeParse({ targets: ['temp-user'], confirm: true }).success).toBe(true);
    expect(tempCleanSchema.safeParse({ targets: ['temp-user'], confirm: false }).success).toBe(false);
  });

  it('só pede administrador quando um alvo escolhido exige; o pedido elevado passa na lista de argumentos', async () => {
    const steps = new Steps((script, args) =>
      script === 'extreme-clean.ps1' && args.includes('apply')
        ? { state: { targets: [{ id: 'temp-user', status: 'ok', deletedFiles: 10, deletedBytes: 1000, skipped: 1 }, { id: 'recycle-bin', status: 'ok', emptied: true }] } }
        : { state: { targets: [{ id: 'temp-user', status: 'ok', files: 10, bytes: 1000 }, { id: 'recycle-bin', status: 'ok', files: 3, bytes: 500 }] } }
    );
    const svc = new CleanupService({ steps });
    const user = await svc.tempClean({ targets: ['temp-user', 'recycle-bin'], confirm: true });
    expect(steps.calls.at(-1)).toMatchObject({ kind: 'change', elevate: false, args: ['-Mode', 'apply', '-Targets', 'temp-user_recycle-bin'] });
    expect(user.ok && user.data).toMatchObject({ freedBytes: 1500, recycleEmptied: true, declined: false });
    await svc.tempClean({ targets: ['temp-win', 'prefetch'], confirm: true });
    expect(steps.calls.at(-1)).toMatchObject({ kind: 'change', elevate: true, args: ['-Mode', 'apply', '-Targets', 'temp-win_prefetch'] });
  });
});

describe('Limpeza: dispositivos', () => {
  const devices = Array.from({ length: 130 }, (_, i) => ({ key: i.toString(16).padStart(16, '0'), name: `Controle ${i}`, class: 'HIDClass', enumerator: 'HID', instanceId: `HID\\X\\${i}`, lastSeen: null }));
  it('remove "todos" com -All e uma seleção em lotes de até 60 chaves, sempre elevando (e passando na lista)', async () => {
    const steps = new Steps((_s, args) => (args.includes('remove') ? { state: { results: [{ key: 'x', removed: true }], remainingKeys: [] } } : { state: { devices, canRemove: true } }));
    const svc = new CleanupService({ steps });
    const scan = await svc.deviceScan();
    expect(scan.ok && scan.data.devices).toHaveLength(130);
    await svc.deviceRemove({ keys: [], all: true, restorePoint: false });
    expect(steps.calls.at(-1)).toMatchObject({ kind: 'change', elevate: true, args: ['-Mode', 'remove', '-All'] });
    steps.calls = [];
    await svc.deviceRemove({ keys: devices.map((d) => d.key), all: false, restorePoint: true });
    const removes = steps.calls.filter((c) => c.script === 'tool-devices.ps1' && c.kind === 'change');
    expect(removes.map((c) => c.args[3]!.split('_').length)).toEqual([60, 60, 10]);
    expect(steps.calls.some((c) => c.script === 'action-restore-point.ps1')).toBe(true);
  });
  it('recusar o administrador não remove nada e avisa', async () => {
    const steps = new Steps(() => ({ state: { devices, canRemove: true } }));
    steps.declineElevation = true;
    const r = await new CleanupService({ steps }).deviceRemove({ keys: [], all: true, restorePoint: false });
    expect(r.ok && r.data.declined).toBe(true);
  });
});

describe('Limpeza: programas', () => {
  const programs = [
    { key: 'aaaaaaaaaaaaaaaa', kind: 'exe', name: '7-Zip 23.01 (x64)', publisher: 'Igor Pavlov', version: '23.01', installed: '2024-01-01', sizeKB: 5000, location: 'C:\\Program Files\\7-Zip\\', scope: 'machine', broken: false },
    { key: 'bbbbbbbbbbbbbbbb', kind: 'store', name: 'Spotify', publisher: null, version: '1.0', installed: null, sizeKB: null, location: null, scope: 'user', broken: false }
  ];
  it('o texto livre (nome, editora, pasta) só vai para a linha de comando em hexadecimal; a limpeza de sobras da máquina eleva e passa na lista', async () => {
    const leftovers = [
      { key: 'cccccccccccccccc', kind: 'folder', path: 'C:\\Program Files\\7-Zip', bytes: 100, tooBig: false, machine: true },
      { key: 'dddddddddddddddd', kind: 'registry', path: 'HKCU:\\Software\\7-Zip', bytes: null, tooBig: false, machine: false }
    ];
    const steps = new Steps((_s, args) =>
      args.includes('check') ? { state: { programs } } : args.includes('leftovers') ? { state: { leftovers } } : args.includes('clean') ? { state: { results: [{ key: 'cccccccccccccccc', removed: true }, { key: 'dddddddddddddddd', removed: false, note: 'em uso' }] } } : { state: { launched: true } }
    );
    const svc = new CleanupService({ steps });
    await svc.programList();
    const left = await svc.leftovers({ key: 'aaaaaaaaaaaaaaaa' });
    expect(left.ok && left.data.map((l) => l.kind)).toEqual(['folder', 'registry']);
    const args = steps.calls.at(-1)!.args;
    expect(args).toEqual(['-Mode', 'leftovers', '-Key', 'aaaaaaaaaaaaaaaa', '-NameHex', toHex('7-Zip 23.01 (x64)'), '-PublisherHex', toHex('Igor Pavlov'), '-LocationHex', toHex('C:\\Program Files\\7-Zip\\')]);
    expect(args.join(' ')).not.toMatch(/7-Zip|Program Files/); // nada de texto livre
    const clean = await svc.cleanLeftovers({ key: 'aaaaaaaaaaaaaaaa', keys: ['cccccccccccccccc', 'dddddddddddddddd'] });
    expect(steps.calls.at(-1)).toMatchObject({ kind: 'change', elevate: true });
    expect(clean.ok && clean.data).toEqual({ removed: 1, failed: [{ path: 'HKCU:\\Software\\7-Zip', note: 'em uso' }], declined: false });
  });
  it('apps da Store não têm sobras para limpar; programa fora da lista é recusado', async () => {
    const steps = new Steps(() => ({ state: { programs } }));
    const svc = new CleanupService({ steps });
    await svc.programList();
    expect((await svc.leftovers({ key: 'bbbbbbbbbbbbbbbb' })).ok).toBe(true);
    expect((await svc.uninstall({ key: 'ffffffffffffffff' })).ok).toBe(false);
  });
});

/* ───────── Instalação limpa ───────── */

describe('Instalação limpa', () => {
  it('o Rufus fixado vem só do GitHub oficial, com hash e tamanho; as páginas abertas são as oficiais', () => {
    for (const d of Object.values(RUFUS_DOWNLOADS)) {
      expect(new URL(d.url).hostname).toBe('github.com');
      expect(d.url).toMatch(/^https:\/\/github\.com\/pbatard\/rufus\/releases\/download\//);
      expect(d.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(d.sizeBytes).toBeGreaterThan(1_000_000);
    }
    // só páginas oficiais: Microsoft, Rufus, o GitHub do Mago e os fabricantes de chipset e placa de vídeo
    for (const url of Object.values(MEDIA_LINKS)) expect(new URL(url).hostname).toMatch(/(^|\.)(microsoft|amd|intel|nvidia)\.com$|^rufus\.ie$|^github\.com$/);
  });

  it('a tecla do menu de boot sai da marca da placa-mãe; ARM64 é detectado pelo processador, não pelo Electron', () => {
    expect(bootMenuKey('ASUSTeK COMPUTER INC.')).toEqual({ vendor: 'ASUS', key: 'F8' });
    expect(bootMenuKey('Micro-Star International Co., Ltd.')).toEqual({ vendor: 'MSI', key: 'F11' });
    expect(bootMenuKey('Desconhecida')).toBeNull();
    expect(detectArch({ PROCESSOR_IDENTIFIER: 'ARMv8 (64-bit) Family 8', PROCESSOR_ARCHITECTURE: 'AMD64' })).toBe('arm64');
    expect(detectArch({ PROCESSOR_IDENTIFIER: 'AMD64 Family 25 Model 97', PROCESSOR_ARCHITECTURE: 'AMD64' })).toBe('x64');
  });

  it('baixa e só abre o Rufus se o arquivo em disco confere com o hash oficial', async () => {
    const spec = RUFUS_DOWNLOADS.x64;
    let onDisk: string | null = null;
    const openPath = vi.fn(async () => '');
    const svc = new InstallMediaService({
      ...mediaDeps(),
      downloadOne: vi.fn(async () => {
        onDisk = spec.sha256;
        return { path: 'C:\\dl\\rufus.exe', sha256: spec.sha256, bytes: spec.sizeBytes };
      }),
      folder: 'C:\\dl',
      sha256Of: async () => onDisk,
      openPath
    });
    expect((await svc.openRufus()).ok).toBe(false); // ainda não baixou
    const r = await svc.downloadRufus();
    expect(r.ok && r.data.rufus.status).toBe('done');
    expect((await svc.openRufus()).ok).toBe(true);
    expect(openPath).toHaveBeenCalledWith(path.join('C:\\dl', spec.fileName));
    onDisk = 'f'.repeat(64); // alguém trocou o arquivo
    expect((await svc.openRufus()).ok).toBe(false);
    expect(openPath).toHaveBeenCalledTimes(1);
  });
});

/* ───────── Política dos scripts de ferramenta ───────── */

describe('scripts de ferramenta (tool-*): política', () => {
  it('são quatro, com "check" e simulação, parâmetros validados e sem "exit"', () => {
    expect(TOOL_SCRIPTS).toEqual(['tool-apps.ps1', 'tool-close-apps.ps1', 'tool-devices.ps1', 'tool-programs.ps1']);
    for (const f of TOOL_SCRIPTS) {
      const text = src(f);
      expect(text, f).toMatch(/\[ValidateSet\('check'/);
      expect(text, f).toMatch(/\[switch\]\$DryRun/);
      expect(text.split(/\r?\n/).find((l) => l.trim() && !l.trim().startsWith('#'))?.trim(), f).toBe('param(');
      expect(code(f), f).not.toMatch(/\bexit\b/);
      expect(src(f), f).toMatch(/https:\/\/learn\.microsoft\.com\//);
    }
  });

  it('cada um só faz o que é dele: fechar processos (Modo Jogo), pnputil (dispositivos), desinstalador/reg export (programas)', () => {
    const close = code('tool-close-apps.ps1');
    const dev = code('tool-devices.ps1');
    const prog = code('tool-programs.ps1');
    expect(close).toMatch(/Stop-Process -Id \$p\.Id -Force/);
    expect(close).not.toMatch(/Start-Process|Set-ItemProperty|Remove-Item|Remove-ItemProperty|New-ItemProperty|pnputil|reg\.exe/i);
    expect(dev).toMatch(/pnputil\.exe/);
    expect(dev).not.toMatch(/Stop-Process|Start-Process|Remove-Item|Set-ItemProperty|reg\.exe/i);
    expect(prog).toMatch(/Start-Process -FilePath \$file/);
    expect(prog).not.toMatch(/Stop-Process|pnputil|Set-ItemProperty|New-ItemProperty/i);
    // o único Remove-Item do desinstalador é o das chaves de sobra, DEPOIS da cópia de segurança
    expect([...prog.matchAll(/Remove-Item\b[^\r\n]*/g)].map((m) => m[0].trim())).toEqual(['Remove-Item -LiteralPath $it.path -Recurse -Force -ErrorAction Stop }']);
    expect(prog).toMatch(/\[void\]\(Backup-Key \$it\.path\); Remove-Item/);
    // pastas de sobra vão para a Lixeira, nunca são apagadas direto
    expect(prog).toMatch(/RecycleOption\]::SendToRecycleBin/);
    expect(prog).not.toMatch(/\[System\.IO\.Directory\]::Delete|DeleteDirectory\([^)]*DeletePermanently/);
  });
});

/* ───────── Papel de parede ───────── */

describe('papel de parede do Mago (ação do catálogo)', () => {
  const spec = ACTION_CATALOG['personalize.mago-wallpaper'];
  it('roda por último, não pede administrador, e o desfazer guarda o papel de parede de antes (em hexadecimal)', () => {
    expect(spec).toMatchObject({ runLast: true, requiresAdmin: false, irreversible: false });
    const before = { monitors: [{ monitor: '', wallpaper: 'C:\\Users\\Ana Lúcia\\Fotos\\praia "nova".jpg' }], position: 2, imageReady: true, isMago: false };
    expect(spec.interpret(before).applicable).toBe(true);
    const undo = spec.undoData(before)!;
    const args = spec.revertArgs(undo)!;
    expect(args.slice(0, 3)).toEqual(['-Mode', 'revert', '-RestoreHex']);
    expect(args[3]).toMatch(/^([0-9a-f]{2})+$/);
    expect(JSON.parse(Buffer.from(args[3]!, 'hex').toString('utf8'))).toEqual({ position: 2, monitors: before.monitors });
    expect(spec.verifyRevert(undo, { ...before, isMago: false }).ok).toBe(true);
    expect(spec.interpret({ ...before, isMago: true }).applicable).toBe(false);
    expect(spec.interpret({ ...before, imageReady: false }).applicable).toBe(false);
  });
});

/* ───────── Leituras reais (somente leitura) e a linha elevada de verdade ───────── */

function runScript(file: string, args: string[], env: NodeJS.ProcessEnv = process.env): ScriptResult {
  const out = execFileSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(SCRIPTS, file), ...args], { encoding: 'utf8', env, windowsHide: true });
  const parsed = parseScriptResult(JSON.parse(out));
  if (!parsed) throw new Error('formato inesperado: ' + out.slice(0, 200));
  return parsed;
}

describe.skipIf(!onWindows)('leitura real deste computador (nada é alterado)', () => {
  it('Modo Jogo: lista o que está aberto e simular fechar não fecha nada', () => {
    const r = runScript('tool-close-apps.ps1', ['-Mode', 'check']);
    expect(r.ok).toBe(true);
    expect(Array.isArray(r.state?.['running'])).toBe(true);
    const sim = runScript('tool-close-apps.ps1', ['-Mode', 'close', '-Apps', 'chrome_spotify', '-DryRun']);
    expect(sim.ok).toBe(true);
    expect(runScript('tool-close-apps.ps1', ['-Mode', 'close', '-Apps', 'discord', '-DryRun'])).toMatchObject({ ok: false, kind: 'app-not-allowed' });
  });

  it('dispositivos e programas: as leituras devolvem chaves de 16 dígitos hexadecimais', () => {
    const dev = runScript('tool-devices.ps1', ['-Mode', 'check']);
    expect(dev.ok).toBe(true);
    for (const d of (dev.state?.['devices'] as Array<{ key: string }>) ?? []) expect(d.key).toMatch(/^[0-9a-f]{16}$/);
    const prog = runScript('tool-programs.ps1', ['-Mode', 'check']);
    expect(prog.ok).toBe(true);
    const list = (prog.state?.['programs'] as Array<{ key: string; name: string }>) ?? [];
    expect(list.length).toBeGreaterThan(0);
    for (const p of list) expect(p.key).toMatch(/^[0-9a-f]{16}$/);
  }, 60_000);

  it('papel de parede: a leitura não muda nada e a simulação mostra as chamadas do catálogo', () => {
    const env = { ...process.env, MAGO_WALLPAPER: path.join(ROOT, 'resources', 'brand', 'mago-wallpaper.jpg') };
    const before = runScript('action-wallpaper.ps1', ['-Mode', 'check'], env);
    expect(before.ok).toBe(true);
    expect(before.state?.['imageReady']).toBe(true);
    const sim = runScript('action-wallpaper.ps1', ['-Mode', 'apply', '-DryRun'], env);
    expect(sim.commands).toEqual(ACTION_CATALOG['personalize.mago-wallpaper'].commands);
    expect(runScript('action-wallpaper.ps1', ['-Mode', 'check'], env).state).toEqual(before.state);
  }, 60_000);

  const dirs: string[] = [];
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

  it('textos em hexadecimal e chaves passam INTACTOS pela linha elevada (o que o UAC ligado usa), lendo as sobras', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mago-tools-'));
    dirs.push(dir);
    const result = path.join(dir, 'r.json');
    // nomes que, sem cuidado, o PowerShell poderia ler como número (hexadecimal só com dígitos e "e"/"d")
    // o modo que realmente sobe para administrador é "clean"; aqui em simulação, para um programa que não existe
    const args = ['-Mode', 'clean', '-Key', '123456789012345d', '-NameHex', toHex('NVIDIA Mago Teste 4e5'), '-LocationHex', toHex('C:\\Program Files\\Mago Inexistente'), '-Keys', '1234567890abcdef_00000000000000dd', '-DryRun'];
    const text = buildElevatedCommand({ scriptPath: path.join(SCRIPTS, 'tool-programs.ps1'), sha256: __SCRIPT_HASHES__['tool-programs.ps1']!, args, resultPath: result });
    const run = spawnSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodePowerShell(text)], { encoding: 'utf8', windowsHide: true });
    expect(run.status).toBe(ELEVATION_EXIT.ok);
    const out = JSON.parse(readFileSync(result, 'utf8')) as { ok: boolean; mode: string; dryRun: boolean; state?: { results: unknown[] } };
    // chegou inteiro: o script reconheceu o modo, a simulação e as chaves (nenhuma sobra com esse nome existe; nada foi tocado)
    expect(out).toMatchObject({ ok: true, mode: 'clean', dryRun: true });
    expect(out.state?.results).toEqual([]);
  }, 60_000);
});

/* ───────── Instalação limpa: a ISO oficial, automática e conferida ───────── */

// o formato que a Microsoft devolveu num pedido real (2026-12-13)
const ISO_URL = 'https://software.download.prss.microsoft.com/dbazure/Windows11_Client_x64_pt-br_26300_9457.iso?t=abc&e=123&P1=x';
const ISO_FILE = 'Windows11_Client_x64_pt-br_26300_9457.iso';
const MS_HASH = 'd9ac87c1e9e47e0eb34eed443e5691c31781074e67608a51aee50d7c7039f684';
const MS_PAGE = `<table><tr><td>English 64-bit</td><td>${'A'.repeat(64)}</td></tr><tr><td>Brazilian Portuguese 64-bit</td><td>${MS_HASH.toUpperCase()}</td></tr></table>`;

/** Dependências falsas da Instalação limpa (nada acessa a rede nem o disco). */
function mediaDeps(over: Partial<InstallMediaDeps> = {}): InstallMediaDeps {
  return {
    downloadOne: vi.fn(async (spec) => ({ path: `C:\\tools\\${spec.fileName}`, sha256: spec.sha256, bytes: spec.sizeBytes })),
    downloadLarge: vi.fn(async (spec) => ({ path: `C:\\dl\\${spec.fileName}`, sha256: spec.expectedSha256 ?? 'x', bytes: 7_000_000_000 })),
    folder: 'C:\\dl',
    toolsDir: 'C:\\tools',
    arch: 'x64',
    locale: 'pt-BR',
    sha256Of: async () => null,
    runFido: vi.fn(async () => ({ ok: true, out: `${ISO_URL}\n`, message: '' })),
    fetchText: vi.fn(async () => MS_PAGE),
    freeBytes: async () => 100 * 1024 ** 3,
    listIsos: async () => [],
    openPath: vi.fn(async () => ''),
    launch: vi.fn(async () => ''),
    openExternal: vi.fn(async () => undefined),
    emit: vi.fn(),
    ...over
  };
}

describe('Instalação limpa: ISO do Windows', () => {
  it('Fido fixado no GitHub; só aceita link https de servidor da Microsoft terminando em .iso', () => {
    expect(new URL(FIDO_DOWNLOAD.url).hostname).toBe('raw.githubusercontent.com');
    expect(FIDO_DOWNLOAD.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(isMicrosoftIsoUrl(ISO_URL)).toBe(true);
    expect(isMicrosoftIsoUrl('http://software.download.prss.microsoft.com/a/Win11.iso')).toBe(false);
    expect(isMicrosoftIsoUrl('https://microsoft.com.evil.example/Win11.iso')).toBe(false);
    expect(isMicrosoftIsoUrl('https://software.download.prss.microsoft.com/a/Win11.exe')).toBe(false);
  });

  it('o idioma da ISO segue o do Windows, e o hash oficial é lido da tabela da Microsoft pelo mesmo nome', () => {
    expect(isoLanguageFor('pt-BR').name).toBe('Brazilian Portuguese');
    expect(isoLanguageFor('es-MX').name).toBe('Spanish (Mexico)');
    expect(isoLanguageFor('xx-YY').name).toBe('English International');
    expect(msIsoHash(MS_PAGE, 'Brazilian Portuguese')).toBe(MS_HASH);
    expect(msIsoHash(MS_PAGE, 'Spanish (Mexico)')).toBeNull();
  });

  it('pede o link à Microsoft pelo Fido (Windows 11, mais nova, Home/Pro, idioma, x64) e baixa conferindo o SHA-256 publicado', async () => {
    const deps = mediaDeps();
    const svc = new InstallMediaService(deps);
    const r = await svc.downloadIso();
    expect(r.ok && r.data.iso).toMatchObject({ status: 'done', verified: true, release: '26H2', fileName: ISO_FILE });
    const args = (deps.runFido as ReturnType<typeof vi.fn>).mock.calls[0]![1] as string[];
    expect(args).toEqual(['-Win', 'Windows 11', '-Rel', 'Latest', '-Ed', 'Home/Pro', '-Lang', 'Brazilian Portuguese', '-Arch', 'x64', '-GetUrl']);
    const spec = (deps.downloadLarge as ReturnType<typeof vi.fn>).mock.calls[0]![0];
    expect(spec).toMatchObject({ url: ISO_URL, fileName: ISO_FILE, expectedSha256: MS_HASH });
    expect(spec.isAllowed('https://example.com/x.iso')).toBe(false);
    // com a ISO pronta, o Rufus abre com ela escolhida
    const rufusHash = RUFUS_DOWNLOADS.x64.sha256;
    const svc2 = new InstallMediaService({ ...deps, sha256Of: async (f: string) => (f.endsWith(RUFUS_DOWNLOADS.x64.fileName) ? rufusHash : null) });
    await svc2.downloadIso();
    expect((await svc2.openRufus()).ok).toBe(true);
    expect(deps.launch).toHaveBeenCalledWith(path.join('C:\\dl', RUFUS_DOWNLOADS.x64.fileName), `--iso "${path.join('C:\\dl', ISO_FILE)}"`);
  });

  it('entende os dois formatos de nome da ISO (o antigo com a versão e o atual com o build)', () => {
    expect(releaseOf('Win11_26H2_BrazilianPortuguese_x64.iso')).toBe('26H2');
    expect(releaseOf(ISO_FILE)).toBe('26H2');
    expect(releaseOf('Windows11_Client_x64_en-us_26200_8457.iso')).toBe('25H2');
    expect(releaseOf('Windows11_Client_x64_en-us_29999_1.iso')).toBe('build 29999');
  });

  it('se a Microsoft recusar o pedido automático, diz isso e não baixa nada (o Mago não contorna)', async () => {
    const deps = mediaDeps({ runFido: vi.fn(async () => ({ ok: false, out: 'Error: message code 715-123130 and session ID', message: '' })) });
    const r = await new InstallMediaService(deps).downloadIso();
    expect(!r.ok && r.error.message).toMatch(/Microsoft recusou/);
    expect(deps.downloadLarge).not.toHaveBeenCalled();
  });

  it('recusa um link que não é da Microsoft e falta de espaço; reaproveita uma ISO já baixada que confere', async () => {
    const evil = mediaDeps({ runFido: vi.fn(async () => ({ ok: true, out: 'https://example.com/Win11_x.iso', message: '' })) });
    expect((await new InstallMediaService(evil).downloadIso()).ok).toBe(false);
    expect(evil.downloadLarge).not.toHaveBeenCalled();
    const full = mediaDeps({ freeBytes: async () => 2 * 1024 ** 3 });
    const r = await new InstallMediaService(full).downloadIso();
    expect(!r.ok && r.error.message).toMatch(/espaço livre/);
    const have = mediaDeps({ sha256Of: async (f: string) => (f.endsWith('.iso') ? MS_HASH : null) });
    const again = await new InstallMediaService(have).downloadIso();
    expect(again.ok && again.data.iso.status).toBe('done');
    expect(have.downloadLarge).not.toHaveBeenCalled();
  });
});
