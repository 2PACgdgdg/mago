import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PowerShellRunner, ScriptError, type ScriptName } from '../../src/main/scan/runner';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

describe.skipIf(process.platform !== 'win32')('executor de scripts PowerShell (de verdade, com scripts de brinquedo)', () => {
  let dir: string;
  const files: Record<string, string> = {};
  const hashes: Record<string, string> = {};

  const add = (name: ScriptName, body: string) => {
    const content = `[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)\r\n${body}\r\n`;
    files[name] = content;
    hashes[name] = sha(content);
    writeFileSync(path.join(dir, name), content, 'utf8');
  };

  beforeAll(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'mago-runner-'));
    // O PowerShell 5.1 lê scripts sem BOM no codepage do sistema: o texto acentuado é montado por código (ASCII puro).
    add('collect-hardware.ps1', `$t = 'a' + [char]0xE7 + [char]0xE3 + 'o'; '{"ok":true,"texto":"' + $t + '"}'`);
    add('collect-system.ps1', `Start-Sleep -Seconds 20; '{"ok":true}'`);
    add('collect-drivers.ps1', `'isto nao e json'`);
    // param() precisa ser a primeira instrução do script.
    files['collect-sensors.ps1'] = `param([int]$Seconds = 1)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Write-Output ('{"seconds":' + $Seconds + '}')
`;
    hashes['collect-sensors.ps1'] = sha(files['collect-sensors.ps1']);
    writeFileSync(path.join(dir, 'collect-sensors.ps1'), files['collect-sensors.ps1'], 'utf8');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const runner = () => new PowerShellRunner({ scriptsDir: dir, hashes });

  it('executa um script íntegro e decodifica JSON em UTF-8 (acentos preservados)', async () => {
    const result = await runner().run('collect-hardware.ps1');
    expect(result.json).toEqual({ ok: true, texto: 'ação' });
    expect(result.durationMs).toBeGreaterThan(0);
  });

  it('repassa argumentos fixos e validados pelo próprio script', async () => {
    const result = await runner().run('collect-sensors.ps1', { args: ['-Seconds', '4'] });
    expect(result.json).toEqual({ seconds: 4 });
  });

  it('RECUSA executar um script adulterado e não o executa de fato', async () => {
    const marker = path.join(dir, 'executou.txt').replaceAll('\\', '/');
    const evil = `New-Item -ItemType File -Path '${marker}' -Force | Out-Null; '{"ok":true}'`;
    // o hash registrado é do script bom; o arquivo em disco é trocado por outro
    const goodHash = hashes['collect-hardware.ps1']!;
    writeFileSync(path.join(dir, 'collect-hardware.ps1'), evil, 'utf8');
    const tampered = new PowerShellRunner({ scriptsDir: dir, hashes: { 'collect-hardware.ps1': goodHash } });
    await expect(tampered.run('collect-hardware.ps1')).rejects.toMatchObject({ kind: 'integrity' });
    expect(existsSync(marker)).toBe(false);
    // restaura o arquivo bom para os demais testes
    writeFileSync(path.join(dir, 'collect-hardware.ps1'), files['collect-hardware.ps1']!, 'utf8');
  });

  it('recusa script que não está registrado no build', async () => {
    const r = new PowerShellRunner({ scriptsDir: dir, hashes: {} });
    await expect(r.run('collect-hardware.ps1')).rejects.toMatchObject({ kind: 'integrity' });
  });

  it('recusa script ausente', async () => {
    const r = new PowerShellRunner({ scriptsDir: path.join(dir, 'nao-existe'), hashes });
    await expect(r.run('collect-hardware.ps1')).rejects.toMatchObject({ kind: 'integrity' });
  });

  it('interrompe um script que passa do tempo limite', async () => {
    await expect(runner().run('collect-system.ps1', { timeoutMs: 800 })).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('cancela um script em andamento', async () => {
    const controller = new AbortController();
    const pending = runner().run('collect-system.ps1', { signal: controller.signal });
    setTimeout(() => controller.abort(), 600);
    const error = await pending.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ScriptError);
    expect((error as ScriptError).kind).toBe('cancelled');
  });

  it('saída que não é JSON vira erro de leitura, não exceção solta', async () => {
    await expect(runner().run('collect-drivers.ps1')).rejects.toMatchObject({ kind: 'parse' });
  });

  it('stream: entrega cada linha escrita assim que sai, e stop encerra o processo', async () => {
    add('monitor-sampler.ps1', `for ($i = 1; $i -le 1000; $i++) { [Console]::Out.WriteLine('{"n":' + $i + '}'); [Console]::Out.Flush(); Start-Sleep -Milliseconds 100 }`);
    const received: string[] = [];
    let exited: { code: number | null; stderr: string; requested: boolean } | null = null;
    const handle = await runner().stream('monitor-sampler.ps1', { onLine: (l) => received.push(l), onExit: (i) => (exited = i) });
    await vi.waitFor(() => expect(received.length).toBeGreaterThanOrEqual(3), { timeout: 20_000 });
    handle.stop();
    await vi.waitFor(() => expect(exited).not.toBeNull(), { timeout: 10_000 });
    expect(received[0]).toBe('{"n":1}');
    expect((JSON.parse(received[1]!) as { n: number }).n).toBe(2);
    expect(exited!.requested).toBe(true);
    const countAtExit = received.length;
    await new Promise((r) => setTimeout(r, 400));
    expect(received.length).toBe(countAtExit); // depois do stop, nada mais chega
  }, 40_000);

  it('stream: recusa um script adulterado ou não registrado ANTES de iniciar qualquer processo', async () => {
    add('monitor-sampler.ps1', `'a'`);
    let lines = 0;
    const handlers = { onLine: () => void lines++, onExit: () => undefined };
    const wrong = new PowerShellRunner({ scriptsDir: dir, hashes: { 'monitor-sampler.ps1': 'a'.repeat(64) } });
    await expect(wrong.stream('monitor-sampler.ps1', handlers)).rejects.toMatchObject({ kind: 'integrity' });
    const unregistered = new PowerShellRunner({ scriptsDir: dir, hashes: {} });
    await expect(unregistered.stream('monitor-sampler.ps1', handlers)).rejects.toMatchObject({ kind: 'integrity' });
    expect(lines).toBe(0);
  });

  it('stream: um script que termina sozinho avisa com o código de saída e o erro (e não é "pedido" pelo Mago)', async () => {
    add('action-trim.ps1', `[Console]::Error.WriteLine('falhou de proposito'); [Console]::Out.WriteLine('antes de cair'); exit 3`);
    const received: string[] = [];
    let exited: { code: number | null; stderr: string; requested: boolean } | null = null;
    await runner().stream('action-trim.ps1', { onLine: (l) => received.push(l), onExit: (i) => (exited = i) });
    await vi.waitFor(() => expect(exited).not.toBeNull(), { timeout: 20_000 });
    expect(received).toEqual(['antes de cair']);
    expect(exited).toMatchObject({ code: 3, requested: false });
    expect(exited!.stderr).toMatch(/falhou de proposito/);
  }, 30_000);

  it('o executável do PowerShell é buscado em caminho fixo do sistema, não pelo PATH', async () => {
    const { powershellPath } = await import('../../src/main/scan/runner');
    expect(powershellPath({ SystemRoot: 'C:\\Windows' })).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  });
});

describe('scripts do projeto', () => {
  it('os 6 scripts de coleta, o leitor do monitoramento, os 13 de ação, os 3 do Modo Extremo e as 3 ferramentas estão registrados no build (hash embutido)', () => {
    expect(Object.keys(__SCRIPT_HASHES__).sort()).toEqual([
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
      'action-wallpaper.ps1',
      'collect-drivers.ps1',
      'collect-hardware.ps1',
      'collect-sensors.ps1',
      'collect-system.ps1',
      'collect-updates.ps1',
      'collect-windows-update.ps1',
      'extreme-clean.ps1',
      'extreme-defender.ps1',
      'extreme-facts.ps1',
      'extreme-tweaks.ps1',
      'monitor-sampler.ps1',
      'tool-apps.ps1',
      'tool-close-apps.ps1',
      'tool-devices.ps1',
      'tool-programs.ps1'
    ]);
    for (const hash of Object.values(__SCRIPT_HASHES__)) expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('os scripts de COLETA são somente leitura: nenhum cmdlet que altera o sistema aparece neles', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const scriptsDir = path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts');
    const forbidden = /\b(Set-|New-Item|Remove-|Stop-|Start-Process|Restart-|Disable-|Enable-|Install-|Uninstall-|Invoke-WebRequest|Invoke-RestMethod|Out-File|Add-Content|Clear-|Rename-|Move-|Copy-|Format-Volume|reg\s+add|reg\s+delete|netsh|sc\.exe\s+(config|stop|delete)|bcdedit|powercfg\s+\/(s|change|setactive|import|delete))/i;
    const all = readdirSync(scriptsDir).filter((f) => f.endsWith('.ps1'));
    // Todo script é de coleta ou de monitoramento (somente leitura, verificados aqui), de ação (que altera o Windows, com regras
    // próprias em actions-scripts.test.ts), do Modo Extremo (extreme-*, com regras em extreme.test.ts) ou uma ferramenta (tool-*: Modo
    // Jogo e Limpeza, com regras em tools.test.ts). Um script novo que não seja de nenhum desses grupos precisa de uma decisão explícita.
    expect(all.filter((f) => !f.startsWith('collect-') && !f.startsWith('monitor-') && !f.startsWith('action-') && !f.startsWith('extreme-') && !f.startsWith('tool-'))).toEqual([]);
    for (const file of all.filter((f) => f.startsWith('collect-') || f.startsWith('monitor-'))) {
      const source = readFileSync(path.join(scriptsDir, file), 'utf8')
        .split(/\r?\n/)
        .filter((line) => !line.trim().startsWith('#')) // comentários explicam o que o script NÃO faz
        .join('\n');
      expect(source.match(forbidden), `${file} usa um comando que altera o sistema`).toBeNull();
    }
  });

  it('são só ASCII (o PowerShell 5.1 lê scripts sem BOM no codepage do sistema)', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const scriptsDir = path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts');
    for (const file of readdirSync(scriptsDir).filter((f) => f.endsWith('.ps1'))) {
      const bytes = readFileSync(path.join(scriptsDir, file));
      expect(bytes.every((b) => b < 128), `${file} contém caracteres não ASCII`).toBe(true);
    }
  });
});
