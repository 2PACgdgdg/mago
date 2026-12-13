import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WINGET_ID } from '../../src/shared/updates';
import { UpdatesFormatError, parseLocalState, parseWindowsUpdate } from '../../src/main/updates/parse';
import { WINGET_ARGS, WINGET_NO_PACKAGE_EXIT, interpretWinget, parseWingetUpgrade, wingetPath } from '../../src/main/updates/winget';

const fx = (name: string): string => readFileSync(path.resolve(import.meta.dirname, '..', 'fixtures', 'updates', name), 'utf8');
const json = (name: string): unknown => JSON.parse(fx(name));

describe('tabela do winget upgrade (formato real, colunas por posição)', () => {
  it('lê a tabela: nome, id, versão instalada e versão disponível, sem as linhas de resumo', () => {
    const t = parseWingetUpgrade(fx('winget-upgrade.txt'));
    expect(t.headerFound).toBe(true);
    expect(t.skipped).toBe(0);
    expect(t.items).toHaveLength(10);
    expect(t.items[0]).toEqual({ name: '7-Zip 23.01 (x64)', id: '7zip.7zip', installed: '23.01', available: '26.04' });
    expect(t.items.find((i) => i.id === 'Microsoft.DotNet.DesktopRuntime.8')).toEqual({
      name: 'Microsoft Windows Desktop Runtime - 8.0.19 (x64)',
      id: 'Microsoft.DotNet.DesktopRuntime.8',
      installed: '8.0.19',
      available: '8.0.31'
    });
    for (const i of t.items) expect(i.id).toMatch(WINGET_ID);
  });

  it('a versão instalada marcada com "<" é mostrada exatamente como o winget a informa (sem interpretação)', () => {
    const t = parseWingetUpgrade(fx('winget-upgrade.txt'));
    expect(t.items.find((i) => i.id === 'Python.Launcher')).toMatchObject({ installed: '< 3.14.7', available: '3.14.7' });
  });

  it('cabeçalhos em outro idioma e coluna de origem: as POSIÇÕES mandam, não os nomes', () => {
    const t = parseWingetUpgrade(fx('winget-upgrade-pt-source.txt'));
    expect(t.headerFound).toBe(true);
    expect(t.items).toHaveLength(4);
    expect(t.items[1]).toEqual({ name: 'App Installer', id: 'Microsoft.AppInstaller', installed: '1.29.379.0', available: '1.29.380' });
    // a origem não vaza para a versão disponível
    for (const i of t.items) expect(i.available).not.toMatch(/winget/);
  });

  it('funciona com quebras de linha LF e CRLF', () => {
    const lf = fx('winget-upgrade.txt').replace(/\r\n/g, '\n');
    expect(parseWingetUpgrade(lf).items).toHaveLength(10);
  });

  it('sem tabela (mensagem "nenhum pacote", texto qualquer, vazio) não inventa programa nenhum', () => {
    for (const text of [fx('winget-none.txt'), '', 'qualquer coisa\nsem tabela', '-----------------------------------\n-----------------------------------', '\u0000\u0001\u0002']) {
      const t = parseWingetUpgrade(text);
      expect(t.items).toEqual([]);
      expect(t.headerFound).toBe(false);
    }
  });

  it('linha cujo identificador não é um id de pacote válido é descartada e contada (nada é aceito "meio certo")', () => {
    const evil = fx('winget-upgrade.txt').replace('7zip.7zip                               23.01', 'Evil.App; calc.exe                      23.01');
    const t = parseWingetUpgrade(evil);
    expect(t.items.find((i) => i.name.startsWith('7-Zip'))).toBeUndefined();
    expect(t.skipped).toBe(1);
    expect(t.items).toHaveLength(9);
  });

  it('caracteres de controle no nome são removidos (sem mudar o alinhamento das colunas)', () => {
    const dirty = 'Prog\u0007ram\u0001 Name!!X'; // 17 caracteres, como "7-Zip 23.01 (x64)"
    expect(dirty).toHaveLength('7-Zip 23.01 (x64)'.length);
    const t = parseWingetUpgrade(fx('winget-upgrade.txt').replace('7-Zip 23.01 (x64)', dirty));
    expect(t.items[0]!.name).toBe('Prog ram Name!!X');
    expect(t.items[0]!.id).toBe('7zip.7zip');
  });

  it('nomes enormes são cortados em 100 caracteres', () => {
    const cell = (s: string, w: number) => s.padEnd(w, ' ');
    const text = [cell('Name', 150) + cell('Id', 20) + cell('Version', 10) + 'Available', '-'.repeat(190), cell('N'.repeat(130), 150) + cell('Big.App', 20) + cell('1.0', 10) + '2.0', ''].join('\r\n');
    const t = parseWingetUpgrade(text);
    expect(t.items).toHaveLength(1);
    expect(t.items[0]!.name).toHaveLength(100);
    expect(t.items[0]!.name.endsWith('…')).toBe(true);
    expect(t.items[0]).toMatchObject({ id: 'Big.App', installed: '1.0', available: '2.0' });
  });

  it('é rápida mesmo com milhares de linhas', () => {
    const header = fx('winget-upgrade.txt').split('\r\n').slice(0, 2).join('\r\n');
    const row = '7-Zip 23.01 (x64)                                7zip.7zip                               23.01           26.04';
    const text = `${header}\r\n${Array.from({ length: 5000 }, () => row).join('\r\n')}\r\n`;
    const t0 = Date.now();
    expect(parseWingetUpgrade(text).items).toHaveLength(5000);
    expect(Date.now() - t0).toBeLessThan(500);
  });
});

describe('o que o Mago conclui do resultado do winget', () => {
  const real = fx('winget-upgrade.txt');

  it('com a tabela: lista os programas (mesmo que o código de saída não seja 0)', () => {
    expect(interpretWinget({ stdout: real, stderr: '', exitCode: 0, bytes: 100 })).toMatchObject({ kind: 'ok' });
    expect(interpretWinget({ stdout: real, stderr: '', exitCode: 1, bytes: 100 })).toMatchObject({ kind: 'ok' });
  });

  it('"nenhum pacote" com o código 0x8A150014 vira "nenhum" (interpretação do Mago); com outro código, vira erro', () => {
    const none = fx('winget-none.txt');
    expect(interpretWinget({ stdout: none, stderr: '', exitCode: WINGET_NO_PACKAGE_EXIT, bytes: 53 })).toMatchObject({
      kind: 'no-package',
      exitCode: 0x8a150014,
      message: 'No installed package found matching input criteria.'
    });
    // o código assinado (como alguns programas o mostram) vale o mesmo
    expect(interpretWinget({ stdout: none, stderr: '', exitCode: WINGET_NO_PACKAGE_EXIT - 2 ** 32, bytes: 53 }).kind).toBe('no-package');
    expect(interpretWinget({ stdout: none, stderr: '', exitCode: 1, bytes: 53 }).kind).toBe('error');
    expect(interpretWinget({ stdout: none, stderr: '', exitCode: 0, bytes: 53 }).kind).toBe('error');
  });

  it('qualquer outra saída é um erro explicado com o começo do que o winget disse, nunca "nada a atualizar"', () => {
    const r = interpretWinget({ stdout: '', stderr: 'Falha ao abrir a fonte.\nmais coisa', exitCode: 2316632065, bytes: 0 });
    expect(r.kind).toBe('error');
    if (r.kind === 'error') expect(r.message).toMatch(/^Falha ao abrir a fonte\./);
    expect(interpretWinget({ stdout: '', stderr: '', exitCode: null, bytes: 0 })).toMatchObject({ kind: 'error', message: 'O winget não devolveu resultado.' });
  });
});

describe('estado local do Windows Update (collect-updates.ps1)', () => {
  it('lê a saída real: versão, últimas atualizações (data em ms), serviços e políticas', () => {
    const { state, errors } = parseLocalState(json('local-state.json'));
    expect(errors).toEqual([]);
    expect(state.displayVersion).toBe('25H2');
    expect(state.build).toBe('26200');
    expect(state.ubr).toBe(8457);
    expect(state.installedUpdates[0]).toEqual({ hotfixId: 'KB5092762', installedAt: Date.parse('2026-06-06T03:00:00Z'), description: 'Security Update' });
    expect(state.services.map((s) => `${s.name}:${s.status}:${s.startType}`)).toEqual(['wuauserv:Stopped:Manual', 'UsoSvc:Running:Automatic', 'BITS:Stopped:Manual']);
    expect(state.policies).toEqual({ excludeDrivers: 1, noAutoUpdate: null, auOptions: null, useWuServer: null, wsusConfigured: false });
  });

  it('data inválida vira "não informada", e erros parciais do script são devolvidos (não escondidos)', () => {
    const raw = json('local-state.json') as Record<string, unknown>;
    (raw['installedUpdates'] as Array<Record<string, unknown>>)[0]!['installedOn'] = 'ontem';
    raw['errors'] = [{ section: 'services', message: 'Acesso negado' }];
    const { state, errors } = parseLocalState(raw);
    expect(state.installedUpdates[0]!.installedAt).toBeNull();
    expect(errors).toEqual(['services: Acesso negado']);
  });

  it('formato inesperado é recusado com mensagem clara', () => {
    expect(() => parseLocalState({})).toThrow(UpdatesFormatError);
    expect(() => parseLocalState(null)).toThrow(UpdatesFormatError);
    expect(() => parseLocalState('texto')).toThrow(UpdatesFormatError);
    const bad = json('local-state.json') as Record<string, unknown>;
    bad['policies'] = { excludeDrivers: 'sim' };
    expect(() => parseLocalState(bad)).toThrow(/formato inesperado/);
  });
});

describe('busca do Windows Update (collect-windows-update.ps1)', () => {
  it('lê a resposta: drivers (tipo 2) com fabricante, classe e data; atualizações do Windows (tipo 1) com KB, tamanho e reinício', () => {
    const r = parseWindowsUpdate(json('wua-search.json'));
    expect(r).toMatchObject({ ok: true, error: null, hresult: null, resultCode: 2 });
    expect(r.items).toHaveLength(3);
    const [realtek, amd, cumulative] = r.items;
    expect(realtek).toMatchObject({ kind: 'driver', kb: [], categories: ['Drivers'], sizeMB: 0.3, downloaded: false, rebootRequired: false });
    expect(realtek!.driver).toEqual({ class: 'Networking', manufacturer: 'Realtek', provider: 'Realtek', versionDate: Date.parse('2024-09-03T03:00:00Z') });
    expect(amd!.sizeMB).toBe(727.1);
    expect(cumulative).toMatchObject({ kind: 'software', kb: ['5099999'], sizeMB: 1024, downloaded: true, rebootRequired: true, driver: null });
  });

  it('erro do Windows (ex.: serviço desativado): vem com a mensagem e o código, sem itens', () => {
    const r = parseWindowsUpdate({ ok: false, error: 'O serviço não pode ser iniciado.', hresult: '0x80070422', resultCode: null, updates: [] });
    expect(r).toMatchObject({ ok: false, error: 'O serviço não pode ser iniciado.', hresult: '0x80070422', items: [] });
    expect(parseWindowsUpdate({ ok: false, error: 'x', hresult: 'qualquer coisa', updates: [] }).hresult).toBeNull();
  });

  it('KBs fora do padrão (não numéricos) e textos de controle são descartados ou limpos', () => {
    const raw = json('wua-search.json') as { updates: Array<Record<string, unknown>> };
    raw.updates[2]!['kb'] = ['5099999', 'KB; calc', '../x', '123'];
    raw.updates[2]!['title'] = 'Título\u0000\u0007 com controle';
    const r = parseWindowsUpdate(raw);
    expect(r.items[2]!.kb).toEqual(['5099999']);
    expect(r.items[2]!.title).toBe('Título com controle');
  });

  it('mostra no máximo 100 itens e recusa formato inesperado', () => {
    const many = { ok: true, updates: Array.from({ length: 150 }, (_, i) => ({ title: `U${i}`, kb: [], type: 1, categories: [], sizeBytes: 0, downloaded: false, rebootRequired: false, driver: null })) };
    expect(parseWindowsUpdate(many).items).toHaveLength(100);
    expect(() => parseWindowsUpdate({})).toThrow(UpdatesFormatError);
    expect(() => parseWindowsUpdate(null)).toThrow(UpdatesFormatError);
    expect(() => parseWindowsUpdate({ ok: true, updates: [{ title: 5 }] })).toThrow(UpdatesFormatError);
  });
});

describe('onde o winget fica (o apelido do Windows não pode ser aberto pelo Node)', () => {
  const withLocalAppData = (fn: (base: string, dir: string) => void): void => {
    const base = mkdtempSync(path.join(os.tmpdir(), 'mago-winget-'));
    try {
      const dir = path.join(base, 'Microsoft', 'WindowsApps');
      mkdirSync(dir, { recursive: true });
      fn(base, dir);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  };

  it('sem LOCALAPPDATA ou sem o arquivo, o winget não existe (nunca procura pelo PATH)', () => {
    expect(wingetPath({})).toBeNull();
    withLocalAppData((base) => expect(wingetPath({ LOCALAPPDATA: base })).toBeNull());
  });

  it('com o arquivo no caminho fixo, devolve esse caminho', () => {
    withLocalAppData((base, dir) => {
      writeFileSync(path.join(dir, 'winget.exe'), '');
      expect(wingetPath({ LOCALAPPDATA: base })).toBe(path.join(base, 'Microsoft', 'WindowsApps', 'winget.exe'));
    });
  });

  it('um apelido que não pode ser aberto (aponta para lugar nenhum) conta como existente: é assim que o winget aparece neste Windows', () => {
    withLocalAppData((base, dir) => {
      try {
        symlinkSync(path.join(base, 'nao-existe.exe'), path.join(dir, 'winget.exe'), 'file');
      } catch {
        return; // criar link simbólico exige privilégio neste Windows; o teste real (integração) cobre o apelido de verdade
      }
      expect(wingetPath({ LOCALAPPDATA: base })).toBe(path.join(base, 'Microsoft', 'WindowsApps', 'winget.exe'));
    });
  });
});

describe('o que o Mago pede ao winget (só a listagem, só o catálogo winget, nunca instala nem aceita termos)', () => {
  const source = readFileSync(path.resolve(import.meta.dirname, '..', '..', 'src', 'main', 'updates', 'winget.ts'), 'utf8');

  it('os argumentos são exatamente: upgrade --source winget --disable-interactivity', () => {
    expect([...WINGET_ARGS]).toEqual(['upgrade', '--source', 'winget', '--disable-interactivity']);
  });

  it('nenhum argumento instala, desinstala, atualiza tudo, aceita termos ou lê o catálogo da loja', () => {
    expect(WINGET_ARGS.join(' ')).not.toMatch(/install|uninstall|--all|--accept|msstore|--silent|--force|--include-unknown/i);
  });

  it('o código só executa o winget com esses argumentos (uma única chamada a execFile)', () => {
    expect(source.match(/execFile\(/g)).toHaveLength(1);
    expect(source).toMatch(/exe,\s*\[\.\.\.WINGET_ARGS\]/);
    expect(source).not.toMatch(/--accept|msstore|'install'|'uninstall'|shell:\s*true/);
  });

  it('o executável é procurado só no caminho fixo do usuário, nunca pelo PATH', () => {
    expect(source).toMatch(/path\.join\(base, 'Microsoft', 'WindowsApps', 'winget\.exe'\)/);
    expect(wingetPath({ LOCALAPPDATA: undefined, PATH: process.env['PATH'] })).toBeNull();
  });
});
