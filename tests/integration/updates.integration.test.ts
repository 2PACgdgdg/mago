import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PowerShellRunner, powershellPath } from '../../src/main/scan/runner';
import { parseLocalState } from '../../src/main/updates/parse';
import { ExecWingetProbe, WINGET_ARGS, wingetPath } from '../../src/main/updates/winget';

const scriptsDir = path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts');

/** Lê algo do Windows POR FORA dos scripts do Mago (outro processo, outro comando). */
function powershell(command: string): string {
  return execFileSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false); ${command}`], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60_000
  }).trim();
}
const reg = (key: string, name: string): string | null => {
  try {
    const out = execFileSync(path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'reg.exe'), ['query', key, '/v', name], { encoding: 'utf8', windowsHide: true });
    const m = new RegExp(`${name}\\s+REG_\\w+\\s+(.+)`, 'i').exec(out);
    return m ? m[1]!.trim() : null;
  } catch {
    return null; // o valor não existe
  }
};

describe.skipIf(process.platform !== 'win32')('atualizações: leitura local real deste computador (somente leitura)', () => {
  const runner = new PowerShellRunner({ scriptsDir, hashes: __SCRIPT_HASHES__ });

  it('o estado local do Windows Update bate com leituras independentes (registro, Get-Service, Get-HotFix)', async () => {
    const { json } = await runner.run('collect-updates.ps1', { timeoutMs: 60_000 });
    const { state, errors } = parseLocalState(json);
    expect(errors).toEqual([]);

    const cv = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion';
    expect(state.build).toBe(reg(cv, 'CurrentBuild'));
    expect(state.displayVersion).toBe(reg(cv, 'DisplayVersion'));
    expect(String(state.ubr)).toBe(String(Number(reg(cv, 'UBR'))));

    // política "não incluir drivers": o valor lido pelo Mago é o do registro
    const policy = reg('HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate', 'ExcludeWUDriversInQualityUpdate');
    expect(state.policies.excludeDrivers).toBe(policy === null ? null : Number.parseInt(policy, 16));
    const wsus = reg('HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate', 'WUServer');
    expect(state.policies.wsusConfigured).toBe(wsus !== null);

    // serviços: só consulta (o estado pode mudar entre as duas leituras, então compara o tipo de início, que é estável)
    const outside = JSON.parse(powershell("@(Get-Service -Name wuauserv, UsoSvc, BITS | ForEach-Object { [pscustomobject]@{ n = $_.Name; t = [string]$_.StartType } }) | ConvertTo-Json -Compress")) as Array<{ n: string; t: string }>;
    for (const s of state.services) expect(s.startType, s.name).toBe(outside.find((o) => o.n === s.name)!.t);

    // as 3 últimas atualizações instaladas são as mesmas que o Get-HotFix lista
    const latest = powershell('@(Get-HotFix | Sort-Object InstalledOn -Descending | Select-Object -First 3 | ForEach-Object { $_.HotFixID }) -join ","').split(',');
    expect(new Set(state.installedUpdates.slice(0, 3).map((u) => u.hotfixId))).toEqual(new Set(latest));
  }, 90_000);

  it('o script de leitura local NÃO inicia o serviço do Windows Update (só consulta o estado)', async () => {
    const before = powershell('(Get-Service wuauserv).Status.ToString()');
    await runner.run('collect-updates.ps1', { timeoutMs: 60_000 });
    const after = powershell('(Get-Service wuauserv).Status.ToString()');
    // se estava parado, continua parado (a busca, essa sim, pode iniciá-lo; este script não faz busca)
    if (before === 'Stopped') expect(after).toBe('Stopped');
  }, 90_000);
});

describe.skipIf(process.platform !== 'win32')('winget: onde fica (nunca pulado: a conferência vale nos dois sentidos)', () => {
  it('o Mago acha o apelido do winget se e somente se o Windows o lista na pasta fixa (lido por outro programa; existsSync falhava com EACCES)', () => {
    const dir = path.join(process.env['LOCALAPPDATA'] ?? '', 'Microsoft', 'WindowsApps');
    const listed = powershell(`@(Get-ChildItem -LiteralPath '${dir}' -Filter winget.exe -Force -ErrorAction SilentlyContinue).Count`) === '1';
    expect(wingetPath() !== null).toBe(listed);
    if (listed) expect(wingetPath()).toMatch(/Microsoft\\WindowsApps\\winget\.exe$/i);
  });
});

describe.skipIf(process.platform !== 'win32' || wingetPath() === null)('winget real (só a listagem de upgrades)', () => {
  it('as linhas lidas pelo Mago batem com o texto bruto do winget e com a contagem que o próprio winget imprime', async () => {
    const outcome = await new ExecWingetProbe().upgrades();
    expect(['ok', 'no-package']).toContain(outcome.kind);
    const exe = wingetPath()!;
    const rawText = execFileSync(exe, [...WINGET_ARGS], { encoding: 'utf8', windowsHide: true, timeout: 120_000, stdio: ['ignore', 'pipe', 'ignore'] }).replace(/\r/g, '');
    const raw = rawText.split('\n');
    if (outcome.kind !== 'ok') {
      expect(raw.some((l) => /^-{10,}$/.test(l))).toBe(false); // sem tabela no texto bruto também
      return;
    }
    expect(outcome.table.skipped).toBe(0);
    expect(outcome.table.items.length).toBeGreaterThan(0);
    // Conferência por busca de texto (outro método, que não usa a posição das colunas): cada item aparece como UMA linha do texto bruto
    // que começa com o nome, tem o identificador entre espaços, contém a versão instalada e termina com a versão nova.
    for (const i of outcome.table.items) {
      const row = raw.find((l) => l.startsWith(i.name));
      expect(row, `linha de ${i.id}`).toBeDefined();
      expect(row!).toContain(` ${i.id} `);
      expect(row!).toContain(i.installed);
      expect(row!.trimEnd().endsWith(i.available), `versão nova de ${i.id}`).toBe(true);
    }
    // A contagem que o winget imprime ("N upgrades available.") é a prova independente de que nenhuma linha foi perdida.
    // O texto vem no idioma do Windows; só confere quando a frase está no formato em inglês que o Mago conhece.
    const printed = /^(\d+) upgrades? available\.$/m.exec(rawText);
    if (printed) expect(outcome.table.items.length).toBe(Number(printed[1]));
  }, 240_000);
});
