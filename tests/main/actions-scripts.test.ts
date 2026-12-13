import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  rmdirSync,
  symlinkSync,
  utimesSync,
  writeFileSync
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACTION_CATALOG } from '../../src/main/actions/catalog';
import { parseScriptResult, type ScriptResult } from '../../src/main/actions/script-result';
import { powershellPath } from '../../src/main/scan/runner';

const scriptsDir = path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts');
const allScripts = readdirSync(scriptsDir).filter((f) => f.endsWith('.ps1')).sort();
const actionScripts = allScripts.filter((f) => f.startsWith('action-'));
// Os scripts de monitoramento (Fase 8) leem sem parar, mas valem as mesmas regras de somente leitura dos de coleta.
const collectScripts = allScripts.filter((f) => f.startsWith('collect-') || f.startsWith('monitor-'));
const onWindows = process.platform === 'win32';
/**
 * Windows de desktop (ProductType 1) ou servidor (2/3), lido por fora do script. Ponto de restauração só existe no desktop: num
 * Windows Server (como as máquinas do GitHub Actions) o script diz isClientOs=false e não oferece o comando.
 */
const isClientWindows = onWindows
  ? execFileSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_OperatingSystem).ProductType'], { encoding: 'utf8', windowsHide: true }).trim() === '1'
  : false;
const src = (file: string) => readFileSync(path.join(scriptsDir, file), 'utf8');
/** Código sem os comentários (linhas que começam com #). */
const code = (file: string) =>
  src(file)
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');

function runScript(file: string, args: string[], env: NodeJS.ProcessEnv = process.env): ScriptResult {
  const out = execFileSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(scriptsDir, file), ...args], {
    encoding: 'utf8',
    env,
    windowsHide: true
  });
  const parsed = parseScriptResult(JSON.parse(out));
  if (!parsed) throw new Error('formato inesperado: ' + out.slice(0, 200));
  return parsed;
}

describe('política estática de TODOS os scripts', () => {
  it('há scripts de coleta e de ação', () => {
    // 6 de coleta (2 da Fase 10) + 1 leitor de monitoramento (Fase 8), todos somente leitura
    expect(collectScripts.sort()).toEqual(['collect-drivers.ps1', 'collect-hardware.ps1', 'collect-sensors.ps1', 'collect-system.ps1', 'collect-updates.ps1', 'collect-windows-update.ps1', 'monitor-sampler.ps1']);
    expect(actionScripts.sort()).toEqual([
      'action-clean-temp.ps1',
      'action-empty-recycle-bin.ps1',
      'action-game-mode.ps1',
      'action-mouse-accel.ps1',
      'action-power-high-performance.ps1',
      'action-power-max-cpu.ps1',
      'action-power-plan.ps1',
      'action-restore-point.ps1',
      'action-services.ps1',
      'action-trim.ps1',
      'action-usb-suspend.ps1',
      'action-visual-effects.ps1',
      'action-wallpaper.ps1'
    ]);
  });

  it.each(allScripts)('%s: só ASCII e sem BOM (o hash e o bloco de script elevado dependem disso)', (file) => {
    const bytes = readFileSync(path.join(scriptsDir, file));
    expect(bytes[0] === 0xef && bytes[1] === 0xbb, 'BOM').toBe(false);
    for (const b of bytes) {
      if (b > 0x7e || (b < 0x20 && b !== 0x0a && b !== 0x0d && b !== 0x09)) throw new Error(`byte não ASCII (${b}) em ${file}`);
    }
  });

  it.each(allScripts)('%s: nada de execução dinâmica, download, rede nem código embutido', (file) => {
    const text = code(file);
    // Add-Type só existe nos scripts da aceleração do mouse e dos efeitos visuais (chamadas fixas conferidas nos testes de cada etapa), no
    // do papel de parede (a interface COM IDesktopWallpaper documentada e uma chamada fixa a SystemParametersInfo, conferidas abaixo) e,
    // no desinstalador, só para CARREGAR o assembly do Visual Basic (que manda pastas para a Lixeira): nenhum código novo é compilado ali.
    const addTypeAllowed = file === 'action-mouse-accel.ps1' || file === 'action-visual-effects.ps1' || file === 'action-wallpaper.ps1';
    if (file === 'tool-programs.ps1') {
      const addTypes = [...text.matchAll(/Add-Type\b/gi)].length;
      expect(addTypes, file).toBe([...text.matchAll(/Add-Type -AssemblyName Microsoft\.VisualBasic\b/g)].length);
      expect(addTypes, file).toBe(1);
    }
    const addTypeOnlyAssembly = file === 'tool-programs.ps1';
    for (const banned of [
      /Invoke-Expression/i,
      /\biex\b/i,
      /Invoke-WebRequest|Invoke-RestMethod|\biwr\b|\birm\b/i,
      /Start-BitsTransfer|DownloadString|DownloadFile|Net\.WebClient|System\.Net\./i,
      /-EncodedCommand|FromBase64String/i,
      /Set-ExecutionPolicy/i,
      ...(addTypeAllowed || addTypeOnlyAssembly ? [] : [/Add-Type/i]),
      /\[scriptblock\]::Create/i
    ]) {
      expect(text, `${file}: ${banned}`).not.toMatch(banned);
    }
  });

  it.each(collectScripts)('%s: script de COLETA é somente leitura (nenhum cmdlet ou comando que altere o sistema)', (file) => {
    const text = code(file);
    for (const mutating of [
      /\bRemove-Item\b/i,
      /\b(Set|New|Remove)-ItemProperty\b/i,
      /\b(Stop|Start|Restart)-(Process|Service)\b/i,
      /\bSet-Service\b/i,
      /\b(Disable|Enable)-\w+/i,
      /\bCheckpoint-Computer\b/i,
      /\[System\.IO\.File\]::(Delete|WriteAll|Move|Copy)/i,
      /powercfg(\.exe)?['"]?\s+\/?(set|change|duplicate|delete|import)/i,
      /fsutil(\.exe)?['"]?\s+behavior\s+set/i,
      /\breg(\.exe)?\s+(add|delete|import)/i
    ]) {
      expect(text, `${file}: ${mutating}`).not.toMatch(mutating);
    }
  });

  /**
   * Os ÚNICOS scripts de ação que gravam no registro. Cada um só pode tocar numa chave e num valor que a Microsoft documenta (a página
   * está na própria fonte do script e é conferida por "npm run check-sources"), sempre em HKCU (sem administrador). O gancho de teste
   * (variável MAGO_TEST_GAMEBAR_KEY) só aceita chaves descartáveis dentro de HKCU:\Software\MagoTest\.
   */
  const REGISTRY_ACTIONS: Record<string, { key: string; name: string; doc: RegExp }> = {
    'action-game-mode.ps1': { key: 'HKCU:\\Software\\Microsoft\\GameBar', name: 'AutoGameModeEnabled', doc: /learn\.microsoft\.com\/en-us\/windows\/apps\/develop\/settings\/settings-windows-11/ }
  };

  it.each(actionScripts)('%s: só chama programas conhecidos, só toca no registro onde a Microsoft documenta e cita a documentação oficial', (file) => {
    const text = code(file);
    const exes = new Set([...text.matchAll(/[\w-]+\.exe\b/gi)].map((m) => m[0].toLowerCase()));
    const allowed = new Set(['fsutil.exe', 'powercfg.exe']);
    for (const exe of exes) expect(allowed.has(exe), `${file}: executável não permitido ${exe}`).toBe(true);
    expect(text, file).not.toMatch(/Start-Process/i);
    expect(text, file).not.toMatch(/\breg(\.exe)?\s|New-ItemProperty|Remove-ItemProperty|Remove-Item\b.*HK|Registry::|\bHKLM\b|HKEY_LOCAL_MACHINE/i);
    const registry = REGISTRY_ACTIONS[file];
    if (!registry) {
      expect(text, file).not.toMatch(/\b(Set|New|Remove)-ItemProperty\b/i);
      expect(text, file).not.toMatch(/\bHK(CU|CR|U|CC)\b[:\\]/i);
    } else {
      // toda gravação é no valor documentado, pela variável da chave (nunca por um caminho escrito na chamada)
      const writes = [...text.matchAll(/Set-ItemProperty[^\r\n]*/g)].map((m) => m[0]);
      expect(writes.length, file).toBeGreaterThan(0);
      for (const w of writes) {
        expect(w, `${file}: gravação fora da chave documentada`).toContain('$keyPath');
        expect(w, file).toContain('$valueName');
      }
      // o caminho da chave aparece uma única vez no código, mais o padrão do gancho de teste (chaves descartáveis)
      const literals = [...text.matchAll(/HK[A-Z]{1,4}:\\[^'"\s)]*/g)].map((m) => m[0]);
      expect(literals.filter((l) => !l.startsWith('HKCU:\\\\Software\\\\MagoTest\\\\')), file).toEqual([registry.key]);
      expect(text, file).toContain(`'${registry.name}'`);
      expect(src(file), file).toMatch(registry.doc);
    }
    expect(src(file), file).toMatch(/https:\/\/(learn|support)\.microsoft\.com\//);
  });

  it('papel de parede: um único Add-Type, e a única chamada nativa fora do IDesktopWallpaper é SPI_SETDESKWALLPAPER com opções fixas, só no revert', () => {
    const text = code('action-wallpaper.ps1');
    expect([...text.matchAll(/Add-Type/g)]).toHaveLength(1);
    expect([...text.matchAll(/DllImport/g)]).toHaveLength(1);
    expect(text).toContain('[DllImport("user32.dll", EntryPoint = "SystemParametersInfoW", CharSet = CharSet.Unicode, SetLastError = true)]');
    expect(text).toContain('static extern bool SystemParametersInfo(uint uiAction, uint uiParam, string pvParam, uint fWinIni);');
    // a ação e as opções são constantes do C#: nada que venha da linha de comando escolhe outra ação do SystemParametersInfo
    expect(text).toContain('const uint SPI_SETDESKWALLPAPER = 0x14;');
    expect(text).toContain('const uint SPIF_UPDATEINIFILE = 0x01;');
    expect(text).toContain('const uint SPIF_SENDCHANGE = 0x02;');
    expect(text).toContain('return SystemParametersInfo(SPI_SETDESKWALLPAPER, 0, path, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE) ? 0 : Marshal.GetLastWin32Error();');
    for (const m of text.matchAll(/SystemParametersInfo\((?!uint )[^)]*\)/g)) expect(m[0]).toMatch(/^SystemParametersInfo\(SPI_SETDESKWALLPAPER\b/);
    // chamada uma vez só, no ramo do revert (depois do -RestoreHex), e nunca no apply
    const calls = [...text.matchAll(/\[MagoWallpaper\.Profile\]::SetDeskWallpaper\(/g)];
    expect(calls).toHaveLength(1);
    expect(calls[0]!.index!).toBeGreaterThan(text.indexOf("kind = 'missing-restore'"));
  });

  it.each(actionScripts)('%s: os parâmetros são validados e o modo "check" existe', (file) => {
    const text = src(file);
    expect(text).toMatch(/\[ValidateSet\('check'/);
    expect(text).toMatch(/\[switch\]\$DryRun/);
    // "param" é a primeira instrução (só comentários antes), exigência do bloco de script
    const firstStatement = text.split(/\r?\n/).find((l) => l.trim() && !l.trim().startsWith('#'));
    expect(firstStatement?.trim()).toBe('param(');
    // sem "exit": o script roda como bloco de script no processo elevado
    expect(code(file), file).not.toMatch(/\bexit\b/);
  });

  describe.skipIf(!onWindows)('sintaxe', () => {
    it.each(allScripts)('%s: o analisador do PowerShell não encontra erros de sintaxe', (file) => {
      const target = path.join(scriptsDir, file).replaceAll("'", "''");
      const out = execFileSync(
        powershellPath(),
        ['-NoProfile', '-NonInteractive', '-Command', `$e=$null;$t=$null;[void][System.Management.Automation.Language.Parser]::ParseFile('${target}',[ref]$t,[ref]$e);$e.Count`],
        { encoding: 'utf8', windowsHide: true }
      );
      expect(Number(out.trim()), file).toBe(0);
    });
  });

  it('todos os scripts têm hash registrado no build', () => {
    for (const file of allScripts) expect(__SCRIPT_HASHES__[file], file).toMatch(/^[0-9a-f]{64}$/);
  });

  it('o catálogo e os scripts de ação correspondem um a um', () => {
    // as três ações de serviços (telemetria, Fax e Xbox) compartilham o mesmo script, que recebe o grupo como parâmetro
    const fromCatalog = [...new Set(Object.values(ACTION_CATALOG).map((s) => s.script))];
    const withoutRestore = actionScripts.filter((f) => f !== 'action-restore-point.ps1');
    expect([...fromCatalog].sort()).toEqual(withoutRestore);
  });
});

describe.skipIf(!onWindows)('leitura real deste computador (somente leitura)', () => {
  it('trim: o estado lido é um número e o catálogo o interpreta', () => {
    const r = runScript('action-trim.ps1', ['-Mode', 'check']);
    expect(r.ok).toBe(true);
    expect([0, 1, null]).toContain(r.state?.['ntfsDisableDeleteNotify'] ?? null);
    expect(ACTION_CATALOG['storage.enable-trim'].interpret(r.state ?? {}).items.length).toBeGreaterThan(0);
    expect(r.commands).toEqual([]);
  });

  it('energia: plano ativo com GUID válido e estado máximo entre 0 e 100', () => {
    const r = runScript('action-power-max-cpu.ps1', ['-Mode', 'check']);
    expect(r.ok).toBe(true);
    expect(r.state?.['schemeGuid']).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    const v = r.state?.['maxProcessorStateAC'];
    expect(typeof v === 'number' && v >= 0 && v <= 100).toBe(true);
  });

  it('temporários: contagens coerentes e nenhum caminho de arquivo na resposta', () => {
    const r = runScript('action-clean-temp.ps1', ['-Mode', 'check']);
    if (!r.ok) {
      // pasta temporária fora do padrão (ex.: nome de 8.3): a recusa é um resultado válido e seguro
      expect(r.kind).toBe('unsafe-root');
      return;
    }
    const s = r.state as Record<string, number>;
    expect(s['eligibleFiles']).toBeLessThanOrEqual(s['totalFiles']!);
    expect(s['eligibleBytes']).toBeLessThanOrEqual(s['totalBytes']!);
    expect(JSON.stringify(r)).not.toContain(os.userInfo().username);
    expect(JSON.stringify(r)).not.toMatch(/[A-Za-z]:\\/);
  });

  it('ponto de restauração: informa privilégio e o ponto mais recente, sem criar nada', () => {
    const r = runScript('action-restore-point.ps1', ['-Mode', 'check']);
    expect(r.ok).toBe(true);
    expect(typeof r.isElevated).toBe('boolean');
    expect(r.state?.['isClientOs']).toBe(isClientWindows);
  });
});

describe.skipIf(!onWindows)('-DryRun: mostra o comando exato e NÃO altera o Windows', () => {
  it('trim: apply e revert imprimem exatamente os comandos do catálogo, e o estado fica igual', () => {
    const before = runScript('action-trim.ps1', ['-Mode', 'check']).state;
    const apply = runScript('action-trim.ps1', ['-Mode', 'apply', '-DryRun']);
    expect(apply.dryRun).toBe(true);
    expect(apply.commands).toEqual(ACTION_CATALOG['storage.enable-trim'].commands);
    const revert = runScript('action-trim.ps1', ['-Mode', 'revert', '-PreviousValue', '1', '-DryRun']);
    expect(revert.commands).toEqual(['fsutil.exe behavior set DisableDeleteNotify 1']);
    expect(runScript('action-trim.ps1', ['-Mode', 'check']).state).toEqual(before);
  });

  it('energia: apply e revert imprimem os comandos do catálogo para o plano ativo; o estado fica igual', () => {
    const before = runScript('action-power-max-cpu.ps1', ['-Mode', 'check']).state!;
    const guid = before['schemeGuid'] as string;

    const apply = runScript('action-power-max-cpu.ps1', ['-Mode', 'apply', '-SchemeGuid', guid, '-DryRun']);
    expect(apply.ok).toBe(true);
    expect(apply.commands).toEqual(ACTION_CATALOG['power.set-max-processor-state'].commands.map((c) => c.replaceAll('{scheme}', guid)));

    const revert = runScript('action-power-max-cpu.ps1', ['-Mode', 'revert', '-SchemeGuid', guid, '-PreviousValue', '55', '-DryRun']);
    expect(revert.commands).toEqual([`powercfg.exe /setacvalueindex ${guid} SUB_PROCESSOR PROCTHROTTLEMAX 55`, `powercfg.exe /setactive ${guid}`]);

    expect(runScript('action-power-max-cpu.ps1', ['-Mode', 'check']).state).toEqual(before);
  });

  it('plano de energia: apply e revert imprimem os comandos do catálogo; o estado fica igual', () => {
    const before = runScript('action-power-plan.ps1', ['-Mode', 'check']).state!;
    const active = before['activeGuid'] as string;
    expect(before['saverGuid']).toBe('a1841308-3541-4fab-bc81-f71556f20b4a'); // alias SCHEME_MAX lido do próprio Windows
    expect(before['balancedGuid']).toBe('381b4222-f694-41f0-9685-ff5bb260df2e'); // alias SCHEME_BALANCED
    const apply = runScript('action-power-plan.ps1', ['-Mode', 'apply', '-ExpectedGuid', active, '-DryRun']);
    expect(apply.ok).toBe(true);
    expect(apply.commands).toEqual(ACTION_CATALOG['power.set-balanced-plan'].commands);
    const revert = runScript('action-power-plan.ps1', ['-Mode', 'revert', '-PreviousGuid', active, '-DryRun']);
    expect(revert.commands).toEqual(['powercfg.exe /setactive ' + active]);
    expect(runScript('action-power-plan.ps1', ['-Mode', 'check']).state).toEqual(before);
  });

  it('plano de energia: plano esperado diferente do ativo, plano anterior inexistente e falta de argumento são recusados', () => {
    const other = '11111111-2222-3333-4444-555555555555';
    expect(runScript('action-power-plan.ps1', ['-Mode', 'apply', '-ExpectedGuid', other, '-DryRun'])).toMatchObject({ ok: false, kind: 'scheme-changed', commands: [] });
    expect(runScript('action-power-plan.ps1', ['-Mode', 'revert', '-PreviousGuid', other, '-DryRun'])).toMatchObject({ ok: false, kind: 'scheme-missing', commands: [] });
    expect(runScript('action-power-plan.ps1', ['-Mode', 'apply', '-DryRun'])).toMatchObject({ ok: false, kind: 'missing-scheme' });
    expect(runScript('action-power-plan.ps1', ['-Mode', 'revert', '-DryRun'])).toMatchObject({ ok: false, kind: 'missing-scheme' });
  });

  it('energia: um plano que não é o ativo é recusado (nada seria alterado)', () => {
    const r = runScript('action-power-max-cpu.ps1', ['-Mode', 'apply', '-SchemeGuid', '11111111-2222-3333-4444-555555555555', '-DryRun']);
    expect(r).toMatchObject({ ok: false, kind: 'scheme-changed' });
    expect(r.commands).toEqual([]);
    const gone = runScript('action-power-max-cpu.ps1', ['-Mode', 'revert', '-SchemeGuid', '11111111-2222-3333-4444-555555555555', '-PreviousValue', '40', '-DryRun']);
    expect(gone).toMatchObject({ ok: false, kind: 'scheme-missing' });
  });

  it('parâmetros fora do formato são rejeitados pelo próprio PowerShell, antes de qualquer comando', () => {
    const attempts: string[][] = [
      ['action-trim.ps1', '-Mode', 'apply', '-PreviousValue', '7', '-DryRun'],
      ['action-trim.ps1', '-Mode', 'format', '-DryRun'],
      ['action-power-max-cpu.ps1', '-Mode', 'apply', '-SchemeGuid', 'x; calc.exe', '-DryRun'],
      ['action-power-max-cpu.ps1', '-Mode', 'revert', '-SchemeGuid', '6a93ec26-284d-4943-9fc4-c9616def55c6', '-PreviousValue', '250', '-DryRun'],
      ['action-power-plan.ps1', '-Mode', 'apply', '-ExpectedGuid', 'x; calc.exe', '-DryRun'],
      ['action-power-plan.ps1', '-Mode', 'revert', '-PreviousGuid', '..\\..\\x', '-DryRun'],
      ['action-power-plan.ps1', '-Mode', 'format', '-DryRun'],
      ['action-clean-temp.ps1', '-Mode', 'revert'],
      ['action-restore-point.ps1', '-Mode', 'revert']
    ];
    for (const [file, ...args] of attempts) {
      const r = spawnSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(scriptsDir, file!), ...args], { encoding: 'utf8', windowsHide: true });
      expect(r.status, `${file} ${args.join(' ')}`).not.toBe(0);
      expect(r.stdout.trim(), `${file} ${args.join(' ')}`).toBe('');
    }
  });

  describe('papel de parede: o revert só grava o perfil (SystemParametersInfo) quando todos os monitores tinham o mesmo arquivo', () => {
    const SPI = 'SystemParametersInfo(SPI_SETDESKWALLPAPER, 0, papel de parede anterior, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)';
    const ALL = 'IDesktopWallpaper.SetWallpaper(todos os monitores, papel de parede anterior)';
    // ids que nenhum monitor real tem: o script pula o SetWallpaper deles (monitor desconectado), o resultado não depende deste PC
    const M1 = '\\\\?\\DISPLAY#MAGOTEST1#0&0&UID1';
    const M2 = '\\\\?\\DISPLAY#MAGOTEST2#0&0&UID2';
    let dir = '';
    let a = '';
    let b = '';
    let transcoded = '';
    beforeAll(() => {
      dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'mago-wall-')));
      a = path.join(dir, 'fundo a.png');
      b = path.join(dir, 'fundo b.png');
      transcoded = path.join(dir, 'TranscodedWallpaper');
      for (const f of [a, b, transcoded]) writeFileSync(f, 'x');
    });
    afterAll(() => {
      if (dir.includes('mago-wall-')) rmSync(dir, { recursive: true, force: true });
    });

    /** Sempre com -DryRun: nenhum papel de parede é aplicado de verdade neste teste. */
    const dryRevert = (prev: { position: number | null; monitors: Array<{ monitor: string; wallpaper: string }> }) => {
      const hex = Buffer.from(JSON.stringify(prev), 'utf8').toString('hex');
      const r = runScript('action-wallpaper.ps1', ['-Mode', 'revert', '-RestoreHex', hex, '-DryRun']);
      expect(r.dryRun).toBe(true);
      expect(r.ok).toBe(true);
      return r.commands;
    };

    it('mesmo arquivo em todos os monitores (ou o comum a todos): IDesktopWallpaper e, por último, SystemParametersInfo', () => {
      const before = runScript('action-wallpaper.ps1', ['-Mode', 'check']).state;
      expect(dryRevert({ position: 4, monitors: [{ monitor: M1, wallpaper: a }, { monitor: M2, wallpaper: a }] })).toEqual(['IDesktopWallpaper.SetPosition(4)', SPI]);
      expect(dryRevert({ position: 2, monitors: [{ monitor: '', wallpaper: a }] })).toEqual([ALL, 'IDesktopWallpaper.SetPosition(2)', SPI]);
      expect(runScript('action-wallpaper.ps1', ['-Mode', 'check']).state).toEqual(before);
    });

    it('um papel de parede por monitor, cor sólida, arquivo apagado ou a cópia do Windows: só o IDesktopWallpaper', () => {
      expect(dryRevert({ position: 4, monitors: [{ monitor: M1, wallpaper: a }, { monitor: M2, wallpaper: b }] })).toEqual(['IDesktopWallpaper.SetPosition(4)']);
      expect(dryRevert({ position: 4, monitors: [{ monitor: '', wallpaper: '' }] })).toEqual([ALL, 'IDesktopWallpaper.SetPosition(4)']);
      const gone = path.join(dir, 'apagado.png');
      expect(dryRevert({ position: 4, monitors: [{ monitor: M1, wallpaper: gone }, { monitor: M2, wallpaper: gone }] })).toEqual(['IDesktopWallpaper.SetPosition(4)']);
      expect(dryRevert({ position: null, monitors: [{ monitor: '', wallpaper: transcoded }] })).toEqual([ALL]);
      expect(dryRevert({ position: null, monitors: [{ monitor: '', wallpaper: 'fundo a.png' }] })).toEqual([ALL]); // caminho relativo
    });
  });

  it('ponto de restauração: o comando é o documentado e nenhum ponto é criado', () => {
    const before = runScript('action-restore-point.ps1', ['-Mode', 'check']).state;
    const r = runScript('action-restore-point.ps1', ['-Mode', 'apply', '-DryRun']);
    expect(r.commands).toEqual(isClientWindows ? ['Checkpoint-Computer -Description "Mago - antes de otimizar" -RestorePointType MODIFY_SETTINGS'] : []);
    // no servidor o script recusa antes e nem informa "created": o que importa é que nenhum ponto foi criado
    expect(r.created === true).toBe(false);
    expect(runScript('action-restore-point.ps1', ['-Mode', 'check']).state).toEqual(before);
  });
});

/* ───────── Limpeza REAL, mas SOMENTE dentro de um perfil falso criado só para o teste ───────── */

describe.skipIf(!onWindows)('limpeza de temporários, num perfil falso isolado', () => {
  const created: string[] = [];
  const day = 86_400_000;

  /** Cria um "perfil de usuário" descartável. Nada fora dele é visível para o script. */
  function makeSandbox(): { root: string; profile: string; temp: string; outside: string; env: NodeJS.ProcessEnv } {
    const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'mago-sbx-')));
    created.push(root);
    const profile = path.join(root, 'user');
    const temp = path.join(profile, 'AppData', 'Local', 'Temp');
    const outside = path.join(root, 'outside');
    mkdirSync(path.join(temp, 'sub', 'deep'), { recursive: true });
    mkdirSync(outside, { recursive: true });
    const env = { ...process.env, USERPROFILE: profile, TEMP: temp, TMP: temp, LOCALAPPDATA: path.join(profile, 'AppData', 'Local') };
    return { root, profile, temp, outside, env };
  }

  /** Trava: a limpeza só roda com o ambiente 100% dentro do perfil falso. */
  function assertIsolated(sbx: ReturnType<typeof makeSandbox>): void {
    const inside = (p: string | undefined) => !!p && p.toLowerCase().startsWith(sbx.root.toLowerCase() + path.sep);
    if (!inside(sbx.env['TEMP']) || !inside(sbx.env['USERPROFILE']) || !sbx.root.includes('mago-sbx-')) {
      throw new Error('ABORTADO: o teste de limpeza não está isolado do TEMP real.');
    }
  }

  const make = (file: string, bytes: number, ageDays: number) => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, Buffer.alloc(bytes, 1));
    const t = new Date(Date.now() - ageDays * day);
    utimesSync(file, t, t);
  };
  const tree = (dir: string): string[] => {
    const out: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isSymbolicLink()) out.push(path.relative(dir, p) + ' [atalho]');
        else if (e.isDirectory()) walk(p);
        else out.push(path.relative(dir, p));
      }
    };
    walk(dir);
    return out.sort();
  };

  afterAll(() => {
    for (const root of created) {
      // remove os atalhos primeiro, para a remoção recursiva nunca seguir um deles
      try {
        for (const link of ['user/AppData/Local/Temp/link-to-outside']) {
          const p = path.join(root, link);
          if (existsSync(p)) rmdirSync(p);
        }
      } catch {
        /* ok */
      }
      // o arquivo somente-leitura criado de propósito precisa voltar a ser gravável, senão algumas versões do Node não o apagam
      try {
        chmodSync(path.join(root, 'user/AppData/Local/Temp/readonly-old.tmp'), 0o666);
      } catch {
        /* não existe neste teste */
      }
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('apaga só o que tem mais de 7 dias, ignora protegidos e atalhos, e preserva tudo fora da pasta', () => {
    const sbx = makeSandbox();
    make(path.join(sbx.temp, 'old1.tmp'), 1000, 10);
    make(path.join(sbx.temp, 'sub', 'old2.tmp'), 2000, 30);
    make(path.join(sbx.temp, 'sub', 'deep', 'old3.tmp'), 3000, 9);
    make(path.join(sbx.temp, 'new1.tmp'), 500, 1);
    make(path.join(sbx.temp, 'edge.tmp'), 700, 6); // 6 dias: preservado
    make(path.join(sbx.temp, 'readonly-old.tmp'), 400, 12);
    chmodSync(path.join(sbx.temp, 'readonly-old.tmp'), 0o444); // protegido: o Windows recusa apagar
    make(path.join(sbx.outside, 'precious-old.txt'), 9999, 400); // antigo, mas FORA do temp
    symlinkSync(sbx.outside, path.join(sbx.temp, 'link-to-outside'), 'junction'); // atalho apontando para fora
    assertIsolated(sbx);

    const check = runScript('action-clean-temp.ps1', ['-Mode', 'check'], sbx.env);
    expect(check.ok).toBe(true);
    expect(check.state).toMatchObject({ totalFiles: 6, totalBytes: 7600, eligibleFiles: 4, eligibleBytes: 6400, truncated: false });
    expect(typeof check.state?.['freeBytes']).toBe('number');

    // simulação: conta, mas não apaga
    const dry = runScript('action-clean-temp.ps1', ['-Mode', 'apply', '-DryRun'], sbx.env);
    expect(dry.ok).toBe(true);
    expect(dry.state).toMatchObject({ eligibleFiles: 4, deletedFiles: 0, deletedBytes: 0 });
    expect(tree(sbx.temp)).toHaveLength(7);

    // aplicação real
    const applied = runScript('action-clean-temp.ps1', ['-Mode', 'apply'], sbx.env);
    expect(applied.ok).toBe(true);
    expect(applied.state).toMatchObject({ deletedFiles: 3, deletedBytes: 6000, skipped: 1, truncated: false });
    expect(tree(sbx.temp)).toEqual(['edge.tmp', 'link-to-outside [atalho]', 'new1.tmp', 'readonly-old.tmp']);
    expect(existsSync(path.join(sbx.outside, 'precious-old.txt')), 'o atalho foi seguido!').toBe(true);

    // o critério da conferência do app: depois da limpeza só restam os protegidos
    const after = runScript('action-clean-temp.ps1', ['-Mode', 'check'], sbx.env);
    expect(after.state).toMatchObject({ eligibleFiles: 1, eligibleBytes: 400 });
    const verdict = ACTION_CATALOG['storage.clean-user-temp'].verifyApply(check.state ?? {}, after.state ?? {});
    expect(verdict.ok).toBe(true);
  });

  it('a resposta nunca traz nomes de arquivos nem caminhos', () => {
    const sbx = makeSandbox();
    make(path.join(sbx.temp, 'segredo-do-usuario.docx'), 100, 20);
    assertIsolated(sbx);
    const applied = runScript('action-clean-temp.ps1', ['-Mode', 'apply'], sbx.env);
    const text = JSON.stringify(applied);
    expect(text).not.toContain('segredo');
    expect(text).not.toContain('mago-sbx');
    expect(text).not.toMatch(/[A-Za-z]:\\/);
  });

  it('um arquivo modificado depois da listagem (mais novo que 7 dias) nunca é apagado', () => {
    const sbx = makeSandbox();
    make(path.join(sbx.temp, 'ainda-usado.tmp'), 100, 3);
    assertIsolated(sbx);
    runScript('action-clean-temp.ps1', ['-Mode', 'apply'], sbx.env);
    expect(tree(sbx.temp)).toEqual(['ainda-usado.tmp']);
  });

  it('recusa e não apaga NADA quando a pasta temporária não passa nas verificações de segurança', () => {
    const sbx = makeSandbox();
    assertIsolated(sbx);
    const cases: Array<{ why: string; temp: string; mkdir?: boolean }> = [
      { why: 'fora da pasta do usuário', temp: path.join(sbx.root, 'elsewhere', 'Temp') },
      { why: 'raso demais (um nível dentro do perfil)', temp: path.join(sbx.profile, 'Temp') },
      { why: 'nome sem "temp"/"tmp" (Documentos)', temp: path.join(sbx.profile, 'Documents', 'Trabalho', 'Projetos') },
      { why: 'a própria pasta do usuário', temp: sbx.profile }
    ];
    for (const c of cases) {
      make(path.join(c.temp, 'precioso.txt'), 10, 100);
      const r = runScript('action-clean-temp.ps1', ['-Mode', 'apply'], { ...sbx.env, TEMP: c.temp, TMP: c.temp });
      expect(r, c.why).toMatchObject({ ok: false, kind: 'unsafe-root' });
      expect(existsSync(path.join(c.temp, 'precioso.txt')), `${c.why}: arquivo apagado!`).toBe(true);
    }
  });

  it('recusa quando a pasta temporária é um atalho (junction) para outro lugar', () => {
    const sbx = makeSandbox();
    const target = path.join(sbx.root, 'alvo');
    make(path.join(target, 'precioso.txt'), 10, 100);
    const junction = path.join(sbx.profile, 'AppData', 'Local', 'Temp2');
    symlinkSync(target, junction, 'junction');
    assertIsolated(sbx);
    try {
      const r = runScript('action-clean-temp.ps1', ['-Mode', 'apply'], { ...sbx.env, TEMP: junction, TMP: junction });
      expect(r).toMatchObject({ ok: false, kind: 'unsafe-root' });
      expect(existsSync(path.join(target, 'precioso.txt'))).toBe(true);
    } finally {
      rmdirSync(junction);
    }
  });
});

describe('scripts de atualização (Fase 10): só buscam e leem', () => {
  const wua = code('collect-windows-update.ps1');
  const local = code('collect-updates.ps1');

  it('a busca do Windows Update NÃO baixa, instala, desinstala, oculta nem muda configuração', () => {
    for (const banned of [
      /\.Download\(/i,
      /\.Install\(/i,
      /\.Uninstall\(/i,
      /CreateUpdateDownloader/i,
      /CreateUpdateInstaller/i,
      /\bInstallUpdates\b/i,
      /\.IsHidden\s*=/i,
      /Install-WindowsUpdate|Get-WindowsUpdate/i,
      /Start-Process/i,
      /\b(Start|Stop|Restart|Set)-Service\b/i,
      /\b(Set|New|Remove)-ItemProperty\b/i,
      /ServerSelection\s*=/i,
      /\.Online\s*=/i
    ]) {
      expect(wua, String(banned)).not.toMatch(banned);
    }
  });

  it('a busca usa o critério padrão documentado pela Microsoft e só o método Search', () => {
    expect(wua).toMatch(/\.Search\('IsInstalled=0 and IsHidden=0'\)/);
    expect([...wua.matchAll(/\.(Search|Download|Install|Uninstall)\(/g)].map((m) => m[1])).toEqual(['Search']);
  });

  it('a leitura local não procura atualizações, não acessa a API do Windows Update, não inicia nem para serviço e só lê o registro', () => {
    expect(local).not.toMatch(/Microsoft\.Update\.Session|CreateUpdateSearcher/i);
    expect(local).not.toMatch(/\b(Start|Stop|Restart|Set)-Service\b/i);
    expect(local).not.toMatch(/\b(Set|New|Remove)-ItemProperty\b/i);
    expect(local).not.toMatch(/Invoke-WebRequest|Net\.WebClient/i);
    // do endereço de um servidor da organização só se sabe se existe: o valor não é lido nem devolvido
    expect(local).toMatch(/wsusConfigured = \(\$null -ne \(Read-RegValue \$wuPolicy 'WUServer'\)\)/);
    expect([...local.matchAll(/'WUServer'/g)]).toHaveLength(1); // a única leitura é a de existência, dentro de "$null -ne (...)"
  });
});

/* ───────── Ações da Fase 11: plano Alto desempenho, Modo de Jogo e Lixeira ───────── */

describe.skipIf(!onWindows)('ações da Fase 11: leitura real (somente leitura) e simulação (-DryRun)', () => {
  it('plano Alto desempenho: o alias SCHEME_MIN vem do próprio Windows e a leitura não altera nada', () => {
    const r = runScript('action-power-high-performance.ps1', ['-Mode', 'check']);
    expect(r.ok).toBe(true);
    const state = r.state!;
    expect(state['highGuid']).toBe('8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c'); // alias SCHEME_MIN
    expect(state['balancedGuid']).toBe('381b4222-f694-41f0-9685-ff5bb260df2e');
    expect(state['saverGuid']).toBe('a1841308-3541-4fab-bc81-f71556f20b4a');
    expect(typeof state['highExists']).toBe('boolean');
    expect(state['activeGuid']).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(r.commands).toEqual([]);
    expect(ACTION_CATALOG['power.set-high-performance-plan'].interpret(state).items.length).toBeGreaterThan(0);
  });

  it('plano Alto desempenho: apply e revert simulados imprimem os comandos do catálogo; o estado fica igual', () => {
    const before = runScript('action-power-high-performance.ps1', ['-Mode', 'check']).state!;
    const active = before['activeGuid'] as string;
    if (before['highExists'] === true) {
      const apply = runScript('action-power-high-performance.ps1', ['-Mode', 'apply', '-ExpectedGuid', active, '-DryRun']);
      expect(apply.ok).toBe(true);
      expect(apply.commands).toEqual(ACTION_CATALOG['power.set-high-performance-plan'].commands);
    } else {
      expect(runScript('action-power-high-performance.ps1', ['-Mode', 'apply', '-ExpectedGuid', active, '-DryRun'])).toMatchObject({ ok: false, kind: 'no-high-plan', commands: [] });
    }
    const revert = runScript('action-power-high-performance.ps1', ['-Mode', 'revert', '-PreviousGuid', active, '-DryRun']);
    expect(revert.commands).toEqual(['powercfg.exe /setactive ' + active]);
    expect(runScript('action-power-high-performance.ps1', ['-Mode', 'check']).state).toEqual(before);
  });

  it('plano Alto desempenho: plano esperado diferente do ativo, plano anterior inexistente e falta de argumento são recusados', () => {
    const other = '11111111-2222-3333-4444-555555555555';
    expect(runScript('action-power-high-performance.ps1', ['-Mode', 'apply', '-ExpectedGuid', other, '-DryRun'])).toMatchObject({ ok: false, kind: 'scheme-changed', commands: [] });
    expect(runScript('action-power-high-performance.ps1', ['-Mode', 'revert', '-PreviousGuid', other, '-DryRun'])).toMatchObject({ ok: false, kind: 'scheme-missing', commands: [] });
    expect(runScript('action-power-high-performance.ps1', ['-Mode', 'apply', '-DryRun'])).toMatchObject({ ok: false, kind: 'missing-scheme' });
  });

  it('Modo de Jogo: a leitura devolve o valor do usuário (0, 1 ou ausente) e o catálogo o interpreta; a simulação grava nada', () => {
    const r = runScript('action-game-mode.ps1', ['-Mode', 'check']);
    expect(r.ok).toBe(true);
    expect(r.commands).toEqual([]);
    const state = r.state!;
    expect(typeof state['exists']).toBe('boolean');
    expect([0, 1, null]).toContain(state['autoGameModeEnabled'] ?? null);
    ACTION_CATALOG['gaming.enable-game-mode'].interpret(state);
    if (state['exists'] === true) {
      const apply = runScript('action-game-mode.ps1', ['-Mode', 'apply', '-ExpectedValue', String(state['autoGameModeEnabled']), '-DryRun']);
      expect(apply.ok).toBe(true);
      expect(apply.commands).toEqual(ACTION_CATALOG['gaming.enable-game-mode'].commands);
    }
    expect(runScript('action-game-mode.ps1', ['-Mode', 'check']).state).toEqual(state);
  });

  it('Lixeira: a leitura conta os itens sem mexer em nada, e a simulação mostra o comando e não apaga', () => {
    const r = runScript('action-empty-recycle-bin.ps1', ['-Mode', 'check']);
    expect(r.ok).toBe(true);
    expect(r.commands).toEqual([]);
    const state = r.state!;
    expect(state['available']).toBe(true);
    expect(Number.isInteger(state['items'])).toBe(true);
    ACTION_CATALOG['storage.empty-recycle-bin'].interpret(state);
    const dry = runScript('action-empty-recycle-bin.ps1', ['-Mode', 'apply', '-ExpectedItems', String(state['items']), '-DryRun']);
    expect(dry.ok).toBe(true);
    expect(dry.commands).toEqual(ACTION_CATALOG['storage.empty-recycle-bin'].commands);
    expect(runScript('action-empty-recycle-bin.ps1', ['-Mode', 'check']).state).toEqual(state); // nada saiu da Lixeira
  });

  it('Lixeira: quantidade esperada diferente da lida e falta de argumento são recusadas antes de qualquer comando', () => {
    const items = Number(runScript('action-empty-recycle-bin.ps1', ['-Mode', 'check']).state!['items']);
    expect(runScript('action-empty-recycle-bin.ps1', ['-Mode', 'apply', '-ExpectedItems', String(items + 1), '-DryRun'])).toMatchObject({ ok: false, kind: 'content-changed', commands: [] });
    expect(runScript('action-empty-recycle-bin.ps1', ['-Mode', 'apply', '-DryRun'])).toMatchObject({ ok: false, kind: 'missing-items', commands: [] });
  });

  it('parâmetros fora do formato são rejeitados pelo PowerShell, antes de qualquer comando', () => {
    const attempts: string[][] = [
      ['action-power-high-performance.ps1', '-Mode', 'apply', '-ExpectedGuid', 'x; calc.exe', '-DryRun'],
      ['action-power-high-performance.ps1', '-Mode', 'revert', '-PreviousGuid', '..\\..\\x', '-DryRun'],
      ['action-power-high-performance.ps1', '-Mode', 'format', '-DryRun'],
      ['action-game-mode.ps1', '-Mode', 'apply', '-ExpectedValue', '7', '-DryRun'],
      ['action-game-mode.ps1', '-Mode', 'revert', '-PreviousValue', '-5', '-DryRun'],
      ['action-game-mode.ps1', '-Mode', 'format', '-DryRun'],
      ['action-empty-recycle-bin.ps1', '-Mode', 'revert'],
      ['action-empty-recycle-bin.ps1', '-Mode', 'apply', '-ExpectedItems', 'muitos', '-DryRun']
    ];
    for (const [file, ...args] of attempts) {
      const r = spawnSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(scriptsDir, file!), ...args], { encoding: 'utf8', windowsHide: true });
      expect(r.status, `${file} ${args.join(' ')}`).not.toBe(0);
      expect(r.stdout.trim(), `${file} ${args.join(' ')}`).toBe('');
    }
  });
});

/* ───────── Modo de Jogo: escrita REAL, mas SOMENTE numa chave descartável do teste ───────── */

describe.skipIf(!onWindows)('Modo de Jogo: grava e desfaz de verdade numa chave descartável (HKCU\\Software\\MagoTest\\...)', () => {
  const testKey = 'HKCU:\\Software\\MagoTest\\gamemode-' + process.pid;
  const reg = (script: string) =>
    execFileSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true }).trim();
  const env = { ...process.env, MAGO_TEST_GAMEBAR_KEY: testKey };
  const readValue = () => reg(`$i = Get-ItemProperty -LiteralPath '${testKey}' -Name AutoGameModeEnabled -ErrorAction SilentlyContinue; if ($null -eq $i) { 'ausente' } else { [string]$i.AutoGameModeEnabled }`);

  afterAll(() => {
    // Só apaga a chave do teste: o caminho tem que ser exatamente o descartável.
    if (testKey.startsWith('HKCU:\\Software\\MagoTest\\')) reg(`Remove-Item -LiteralPath '${testKey}' -Recurse -Force -ErrorAction SilentlyContinue`);
    // A pasta-mãe MagoTest também some, se ficou vazia (nenhum rastro no registro do usuário).
    reg(
      `if ((Get-ChildItem 'HKCU:\\Software\\MagoTest' -ErrorAction SilentlyContinue | Measure-Object).Count -eq 0) { Remove-Item -LiteralPath 'HKCU:\\Software\\MagoTest' -Force -ErrorAction SilentlyContinue }`
    );
  });

  it('liga (0 → 1), confere pela leitura, desfaz (1 → 0) e recusa quando o valor mudou ou não existe', () => {
    expect(testKey.startsWith('HKCU:\\Software\\MagoTest\\')).toBe(true);
    reg(`New-Item -Path '${testKey}' -Force | Out-Null; New-ItemProperty -LiteralPath '${testKey}' -Name AutoGameModeEnabled -Value 0 -PropertyType DWord -Force | Out-Null`);
    expect(readValue()).toBe('0');

    const check = runScript('action-game-mode.ps1', ['-Mode', 'check'], env);
    expect(check.state).toEqual({ exists: true, autoGameModeEnabled: 0 });
    expect(ACTION_CATALOG['gaming.enable-game-mode'].interpret(check.state!).applicable).toBe(true);

    // valor esperado diferente do lido: nada é gravado
    expect(runScript('action-game-mode.ps1', ['-Mode', 'apply', '-ExpectedValue', '1'], env)).toMatchObject({ ok: false, kind: 'value-changed' });
    expect(readValue()).toBe('0');

    // simulação: imprime o comando e não grava
    const dry = runScript('action-game-mode.ps1', ['-Mode', 'apply', '-ExpectedValue', '0', '-DryRun'], env);
    expect(dry.commands).toEqual(['Set-ItemProperty -LiteralPath ' + testKey + ' -Name AutoGameModeEnabled -Value 1 -Type DWord']);
    expect(readValue()).toBe('0');

    // aplicação real
    const applied = runScript('action-game-mode.ps1', ['-Mode', 'apply', '-ExpectedValue', '0'], env);
    expect(applied.ok).toBe(true);
    expect(applied.state).toEqual({ exists: true, autoGameModeEnabled: 1 });
    expect(readValue()).toBe('1'); // leitura independente do próprio PowerShell, fora do script
    const spec = ACTION_CATALOG['gaming.enable-game-mode'];
    const after = runScript('action-game-mode.ps1', ['-Mode', 'check'], env).state!;
    expect(spec.verifyApply(check.state!, after).ok).toBe(true);

    // desfazer
    const undo = spec.undoData(check.state!)!;
    expect(undo).toEqual({ previousValue: 0, leftValue: 1 });
    const reverted = runScript('action-game-mode.ps1', spec.revertArgs(undo)!, env);
    expect(reverted.ok).toBe(true);
    expect(readValue()).toBe('0');

    // sem valor registrado: nada é criado
    reg(`Remove-ItemProperty -LiteralPath '${testKey}' -Name AutoGameModeEnabled`);
    expect(runScript('action-game-mode.ps1', ['-Mode', 'apply', '-ExpectedValue', '0'], env)).toMatchObject({ ok: false, kind: 'value-changed' });
    expect(readValue()).toBe('ausente');
  });

  it('uma variável de ambiente fora do padrão MagoTest é IGNORADA: o script não toca em nenhuma outra chave', () => {
    const outside = 'HKCU:\\Software\\MagoOutro\\x';
    reg(`New-Item -Path '${outside}' -Force | Out-Null; New-ItemProperty -LiteralPath '${outside}' -Name AutoGameModeEnabled -Value 0 -PropertyType DWord -Force | Out-Null`);
    try {
      const r = runScript('action-game-mode.ps1', ['-Mode', 'apply', '-ExpectedValue', '0', '-DryRun'], { ...process.env, MAGO_TEST_GAMEBAR_KEY: outside });
      // o script ignorou a variável e leu a chave REAL (ou nenhuma): em qualquer caso, a chave "de fora" continua 0 e o comando mostrado é o da chave real
      if (r.commands.length > 0) expect(r.commands[0]).toContain('HKCU:\\Software\\Microsoft\\GameBar');
      expect(reg(`[string](Get-ItemProperty -LiteralPath '${outside}' -Name AutoGameModeEnabled).AutoGameModeEnabled`)).toBe('0');
    } finally {
      reg(`Remove-Item -LiteralPath 'HKCU:\\Software\\MagoOutro' -Recurse -Force -ErrorAction SilentlyContinue`);
    }
  });
});
