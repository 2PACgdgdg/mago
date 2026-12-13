import { describe, expect, it } from 'vitest';
import { openDatabase } from '../../src/main/db/database';
import { UserDataService } from '../../src/main/privacy/user-data';
import { UpgradeRunRepo } from '../../src/main/updates/upgrade-repo';
import {
  ACCEPT_AGREEMENTS_ARG,
  LOG_MAX_CHARS,
  LOG_MAX_LINES,
  SpawnUpgradeProcess,
  UPGRADE_ARGS,
  UpgradeTracker,
  explain,
  upgradeArgs,
  upgradeCommand,
  upgradeOneArgs,
  type PlannedPackage
} from '../../src/main/updates/winget-upgrade';
import type { UpgradeRun } from '../../src/shared/updates';

const planned = (...ids: string[]): PlannedPackage[] => ids.map((id) => ({ id, name: id.toUpperCase(), installed: '1.0', available: '2.0' }));
const feedAll = (t: UpgradeTracker, lines: string[]): void => {
  for (const l of lines) t.feed(l);
  t.end();
};

describe('argumentos do winget', () => {
  it('são sempre "upgrade --all" do catálogo winget, sem interação; contratos de licença só quando a pessoa aceitou', () => {
    expect(UPGRADE_ARGS).toEqual(['upgrade', '--all', '--source', 'winget', '--disable-interactivity']);
    expect(upgradeArgs(false)).toEqual([...UPGRADE_ARGS]);
    expect(upgradeArgs(true)).toEqual([...UPGRADE_ARGS, ACCEPT_AGREEMENTS_ARG]);
    expect(ACCEPT_AGREEMENTS_ARG).toBe('--accept-package-agreements');
    expect(upgradeCommand(true)).toBe('winget upgrade --all --source winget --disable-interactivity --accept-package-agreements');
  });

  it('nunca desinstala, força, aceita termos de fonte, inclui programas desconhecidos nem instala em silêncio', () => {
    for (const accept of [false, true]) {
      const args = upgradeArgs(accept).join(' ');
      expect(args).not.toMatch(/uninstall|--force|--include-unknown|--accept-source-agreements|--silent|--ignore-security-hash|--override/);
    }
  });

  it('a lista devolvida é uma cópia: ninguém altera a constante', () => {
    upgradeArgs(false).push('--force');
    expect(UPGRADE_ARGS).not.toContain('--force');
  });

  it('um programa só (o ▶ da linha): "--id <id> --exact" no lugar de "--all", com o mesmo catálogo e sem interação', () => {
    expect(upgradeOneArgs('7zip.7zip', false)).toEqual(['upgrade', '--id', '7zip.7zip', '--exact', '--source', 'winget', '--disable-interactivity']);
    expect(upgradeOneArgs('7zip.7zip', true)).toEqual(['upgrade', '--id', '7zip.7zip', '--exact', '--source', 'winget', '--disable-interactivity', ACCEPT_AGREEMENTS_ARG]);
    expect(upgradeArgs(true, '7zip.7zip')).toEqual(upgradeOneArgs('7zip.7zip', true));
    expect(upgradeArgs(false, null)).toEqual([...UPGRADE_ARGS]);
    expect(upgradeCommand(false, 'Microsoft.PowerToys')).toBe('winget upgrade --id Microsoft.PowerToys --exact --source winget --disable-interactivity');
    for (const accept of [false, true]) {
      const args = upgradeOneArgs('a.b', accept).join(' ');
      expect(args).not.toMatch(/--all|uninstall|--force|--include-unknown|--accept-source-agreements|--silent|--ignore-security-hash|--override/);
    }
  });

  it('o identificador é conferido de novo: nada que pareça opção, caminho ou comando vira argumento', () => {
    for (const bad of ['', '--all', '-e', '--force', 'a b', 'a;calc', 'a&b', 'a|b', '../x', 'C:\\x', 'a"b', "a'b", 'a\nb', 'x'.repeat(130)]) {
      expect(() => upgradeOneArgs(bad, false), JSON.stringify(bad)).toThrow();
      expect(() => upgradeArgs(false, bad), JSON.stringify(bad)).toThrow();
    }
  });
});

describe('explain: mensagens reais do winget viram orientação em português', () => {
  it.each([
    [['Installer failed with exit code: 1603'], true, /código 1603/],
    [['Installer failed with exit code: 0x80070005'], true, /código 0x80070005/],
    [['Installer failed security check'], true, /verificação de segurança/],
    [['The installer hash does not match; this cannot be overridden when running as admin'], true, /verificação de segurança/],
    [['This package cannot be upgraded using WinGet. Please use the method provided by the publisher for upgrading this package.'], false, /fabricante não permite atualizar/],
    [['Package agreements were not agreed to. Operation cancelled.'], true, /contrato de licença/],
    [['A newer version was found, but the install technology is different from the current version installed. Please uninstall the package and install the newer version.'], false, /outro tipo de instalação/],
    [['An upgrade is available but uses a different install technology than the current installation'], false, /outro tipo de instalação/],
    [["The package is pinned and cannot be upgraded. Use the 'winget pin' command to view and edit pins."], false, /fixado/],
    [['No applicable installer found; see logs for more details.'], false, /instalador aplicável/],
    [['Installation abandoned'], true, /interrompida/],
    [['Failed to download https://x.example/y.exe'], true, /baixar o instalador/]
  ])('%j → falha=%s', (block, failure, message) => {
    const e = explain(block);
    expect(e.failure).toBe(failure);
    expect(e.message).toMatch(message);
  });

  it('uma saída sem problema não ganha explicação inventada', () => {
    expect(explain(['Downloading https://x.example/y.exe', 'Successfully verified installer hash', 'Starting package install...', 'Successfully installed'])).toEqual({ message: null, failure: false, needsRestart: false });
  });

  it('um pedido de reinício do instalador é detectado', () => {
    expect(explain(['Successfully installed', 'Restart your PC to finish installation.']).needsRestart).toBe(true);
  });

  it('o código de saída vai para a tela sem controle nem texto enorme', () => {
    const message = explain([`Installer failed with exit code: ${'9'.repeat(100)}`]).message!;
    expect(message.length).toBeLessThan(300);
  });
});

describe('UpgradeTracker: acompanha a saída do winget', () => {
  const block = (i: number, n: number, name: string, id: string) => [
    `(${i}/${n}) Found ${name} [${id}] Version 9.9`,
    'This application is licensed to you by its owner.',
    'Downloading https://x.example/pacote.exe',
    '  ██████████████████████████████  1.00 MB / 2.00 MB',
    'Successfully verified installer hash',
    'Starting package install...',
    'Successfully installed'
  ];

  it('um programa só: a saída inteira é dele, com ou sem o cabeçalho "(n/N)" (o winget não numera um programa isolado)', () => {
    const t = new UpgradeTracker(planned('a.a'), { single: true });
    expect(t.packages[0]).toMatchObject({ id: 'a.a', status: 'running' });
    expect(t.current).toBe('a.a');
    feedAll(t, ['Found A.A [a.a] Version 9.9', 'This application is licensed to you by its owner.', 'Downloading https://x.example/pacote.exe', 'Successfully verified installer hash', 'Starting package install...', 'Successfully installed']);
    expect(t.packages[0]?.status).toBe('updated');
    t.finalize(new Set());
    expect(t.packages[0]).toMatchObject({ status: 'updated', message: null });
    expect(t.summary()).toEqual({ updated: 1, failed: 0, skipped: 0 });
  });

  it('um programa só, mesmo que o winget numere o cabeçalho "(1/1)": o resultado é o mesmo', () => {
    const t = new UpgradeTracker(planned('a.a'), { single: true });
    feedAll(t, ['(1/1) Found A.A [a.a] Version 9.9', 'Downloading https://x.example/pacote.exe', 'Starting package install...', 'Successfully installed']);
    expect(t.packages[0]?.status).toBe('updated');
    t.finalize(new Set());
    expect(t.packages).toHaveLength(1);
    expect(t.packages[0]).toMatchObject({ id: 'a.a', status: 'updated', message: null });
  });

  it('um programa só que falha: o motivo vem da saída dele, e o que continua na lista não é dado como atualizado', () => {
    const t = new UpgradeTracker(planned('a.a'), { single: true });
    feedAll(t, ['Found A.A [a.a] Version 9.9', 'Starting package install...', 'Installer failed with exit code: 1603']);
    t.finalize(new Set(['a.a']));
    expect(t.packages[0]?.status).toBe('failed');
    expect(t.packages[0]?.message).toMatch(/1603/);
    expect(t.summary()).toEqual({ updated: 0, failed: 1, skipped: 0 });
  });

  it('um programa só sem conferência: vale só o que a saída disse, sem afirmar mais', () => {
    const t = new UpgradeTracker(planned('a.a'), { single: true });
    feedAll(t, ['Found A.A [a.a] Version 9.9', 'Successfully installed']);
    t.finalize(null);
    expect(t.packages[0]?.status).toBe('updated');
    const none = new UpgradeTracker(planned('b.b'), { single: true });
    feedAll(none, []);
    none.finalize(null);
    expect(none.packages[0]?.status).toBe('skipped');
  });

  it('"single" só vale para uma lista de um programa; com mais de um, continua pelo cabeçalho "(n/N)"', () => {
    const t = new UpgradeTracker(planned('a.a', 'b.b'), { single: true });
    expect(t.packages.every((p) => p.status === 'pending')).toBe(true);
    expect(t.current).toBeNull();
  });

  it('começa com todos "pendentes" e a lista na ordem confirmada', () => {
    const t = new UpgradeTracker(planned('a.a', 'b.b'));
    expect(t.packages.map((p) => [p.id, p.status, p.from, p.to])).toEqual([
      ['a.a', 'pending', '1.0', '2.0'],
      ['b.b', 'pending', '1.0', '2.0']
    ]);
    expect(t.current).toBeNull();
  });

  it('marca o programa em andamento, o que ele está fazendo e o tamanho do download', () => {
    const t = new UpgradeTracker(planned('a.a', 'b.b'));
    t.feed('(1/2) Found A.A [a.a] Version 9.9');
    expect(t.current).toBe('a.a');
    expect(t.packages[0]!.status).toBe('running');
    expect(t.activity).toBe('Processando A.A');
    t.feed('  ██████████████████████████████  1.00 MB / 2.00 MB');
    expect(t.activity).toBe('Baixando A.A: 1.00 MB de 2.00 MB');
    t.feed('Starting package install...');
    expect(t.activity).toBe('Instalando: A.A');
  });

  it('barras de progresso, "girador" e linhas vazias não entram no registro', () => {
    const t = new UpgradeTracker(planned('a.a'));
    feedAll(t, ['', '   ', '-', '\\', '|', '/', ' - ', '██████████████████ 100%', '▒▒▒▒▒▒', ...block(1, 1, 'A', 'a.a')]);
    expect(t.log.some((l) => /[█▒░]/.test(l))).toBe(false);
    expect(t.log.some((l) => l === '' || /^[-\\|/ ]+$/.test(l))).toBe(false);
    expect(t.log).toContain('Successfully installed');
  });

  it('um cabeçalho de outro idioma ("Encontrado") é lido pela estrutura "(n/N) ... [id]"', () => {
    const t = new UpgradeTracker(planned('a.a'));
    t.feed('(1/1) Encontrado Ferramenta Útil [a.a] Versão 9.9');
    expect(t.current).toBe('a.a');
    expect(t.packages[0]!.status).toBe('running');
  });

  it('um id que não é de pacote não vira programa em andamento', () => {
    const t = new UpgradeTracker(planned('a.a'));
    t.feed('(1/1) Found Coisa [não é id] Version 9.9');
    expect(t.current).toBeNull();
    expect(t.packages).toHaveLength(1);
    expect(t.packages[0]!.status).toBe('pending');
  });

  it('programa que o winget processou e que não estava na lista confirmada entra no resultado, dito como tal', () => {
    const t = new UpgradeTracker(planned('a.a'));
    feedAll(t, [...block(1, 2, 'A', 'a.a'), ...block(2, 2, 'Novo Programa', 'novo.programa')]);
    t.finalize(new Set());
    const extra = t.packages.find((p) => p.id === 'novo.programa')!;
    expect(extra).toMatchObject({ from: '—', to: '9.9', status: 'updated' });
  });

  it('resultado final: o que saiu da lista foi atualizado; o que continua nela não', () => {
    const t = new UpgradeTracker(planned('a.a', 'b.b', 'c.c'));
    feedAll(t, [
      ...block(1, 3, 'A', 'a.a'),
      '(2/3) Found B [b.b] Version 9.9',
      'Starting package install...',
      'Installer failed with exit code: 1603',
      ...block(3, 3, 'C', 'c.c')
    ]);
    t.finalize(new Set(['b.b', 'c.c'])); // c.c a saída diz "instalado", mas a listagem ainda o traz
    const status = Object.fromEntries(t.packages.map((p) => [p.id, p.status]));
    expect(status['a.a']).toBe('updated');
    expect(status['b.b']).toBe('failed');
    expect(status['c.c']).not.toBe('updated');
    expect(t.summary()).toEqual({ updated: 1, failed: 1, skipped: 1 });
  });

  it('sem conferência (nova listagem falhou): vale só o que a saída disse, e o que nem começou fica "ignorado" com a explicação', () => {
    const t = new UpgradeTracker(planned('a.a', 'b.b'));
    feedAll(t, block(1, 2, 'A', 'a.a'));
    t.finalize(null);
    expect(t.packages[0]!.status).toBe('updated');
    expect(t.packages[1]!.status).toBe('skipped');
    expect(t.packages[1]!.message).toMatch(/não deu para conferir/);
  });

  it('pedido de reinício aparece no programa atualizado', () => {
    const t = new UpgradeTracker(planned('a.a'));
    feedAll(t, [...block(1, 1, 'A', 'a.a'), 'Restart your PC to finish installation.']);
    t.finalize(new Set());
    expect(t.packages[0]).toMatchObject({ status: 'updated', needsRestart: true });
    expect(t.packages[0]!.message).toMatch(/reiniciar/);
  });

  it('o registro guarda no máximo 400 linhas de 200 caracteres, sem caracteres de controle', () => {
    const t = new UpgradeTracker(planned('a.a'));
    for (let i = 0; i < LOG_MAX_LINES + 50; i++) t.feed(`linha ${i}`);
    t.feed(`${'x'.repeat(500)}\u0007\u001b[31m`);
    expect(t.log).toHaveLength(LOG_MAX_LINES);
    expect(t.log.at(-1)!.length).toBeLessThanOrEqual(LOG_MAX_CHARS);
    expect(t.log.join('')).not.toMatch(/[\u0000-\u001f]/);
    expect(t.log[0]).toBe('linha 51');
  });

  it('saída vazia (o winget não escreveu nada): nenhum programa é dado como atualizado sem a conferência', () => {
    const t = new UpgradeTracker(planned('a.a', 'b.b'));
    t.end();
    t.finalize(new Set(['a.a', 'b.b']));
    expect(t.summary()).toEqual({ updated: 0, failed: 0, skipped: 2 });
  });
});

describe('SpawnUpgradeProcess: o processo real (aqui, o Node faz o papel do winget)', () => {
  const node = () => process.execPath;
  const collect = async (script: string, timeoutMs = 20_000) => {
    const lines: string[] = [];
    const result = await new SpawnUpgradeProcess(node, timeoutMs).run(['-e', script], (l) => lines.push(l));
    return { lines, result };
  };

  it('lê a saída linha a linha, separando por \\r, \\n e \\r\\n, e devolve o código de saída', async () => {
    const { lines, result } = await collect(`process.stdout.write('um\\rdois\\r\\ntres\\nquatro'); process.exit(3)`);
    expect(lines).toEqual(['um', 'dois', 'tres', 'quatro']);
    expect(result).toEqual({ exitCode: 3, timedOut: false, spawnError: null });
  });

  it('lê também o erro padrão', async () => {
    const { lines } = await collect(`process.stderr.write('falhou\\n')`);
    expect(lines).toContain('falhou');
  });

  it('mantém acentos mesmo quando o texto chega partido no meio de um caractere', async () => {
    const { lines } = await collect(`const b = Buffer.from('ação concluída\\n', 'utf8'); process.stdout.write(b.subarray(0, 2)); setTimeout(() => process.stdout.write(b.subarray(2)), 30)`);
    expect(lines).toEqual(['ação concluída']);
  });

  it('passou do prazo: o processo é interrompido e o resultado diz que foi por tempo', async () => {
    const { result } = await collect(`setTimeout(() => {}, 60000)`, 300);
    expect(result.timedOut).toBe(true);
    expect(result.spawnError).toBeNull();
  });

  it('winget ausente: erro claro, sem iniciar nada', async () => {
    const result = await new SpawnUpgradeProcess(() => null).run(['upgrade'], () => undefined);
    expect(result).toEqual({ exitCode: null, timedOut: false, spawnError: 'O winget não foi encontrado neste computador.' });
  });

  it('arquivo que não abre: erro sem vazar nada além da mensagem curta', async () => {
    const result = await new SpawnUpgradeProcess(() => 'C:\\nao\\existe\\winget.exe').run(['upgrade'], () => undefined);
    expect(result.exitCode).toBeNull();
    expect(result.spawnError).toBeTruthy();
    expect(result.spawnError!.length).toBeLessThanOrEqual(160);
  });
});

describe('UpgradeRunRepo: o resultado da última atualização, na conta', () => {
  const run = (over: Partial<UpgradeRun> = {}): UpgradeRun => ({
    id: 'r1',
    status: 'finished',
    startedAt: 1000,
    finishedAt: 2000,
    acceptedAgreements: false,
    command: upgradeCommand(false),
    target: null,
    packages: [{ id: 'a.a', name: 'A', from: '1.0', to: '2.0', status: 'updated', message: null, needsRestart: false }],
    currentId: null,
    activity: null,
    exitCode: 0,
    error: null,
    verified: true,
    log: ['Successfully installed'],
    summary: { updated: 1, failed: 0, skipped: 0 },
    ...over
  });

  const setup = () => {
    const db = openDatabase(':memory:');
    const insert = db.prepare('INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    insert.run('u1', 'a@x.com', 'A', 'h', 'h', 1);
    insert.run('u2', 'b@x.com', 'B', 'h', 'h', 1);
    return { db, repo: new UpgradeRunRepo(db) };
  };

  it('guarda e devolve; só a última operação de cada conta fica', () => {
    const { repo } = setup();
    expect(repo.latest('u1')).toBeNull();
    repo.save('u1', run());
    repo.save('u1', run({ id: 'r2', finishedAt: 3000 }));
    repo.save('u2', run({ id: 'outra' }));
    expect(repo.latest('u1')?.id).toBe('r2');
    expect(repo.latest('u2')?.id).toBe('outra');
    expect(repo.all('u1')).toHaveLength(1);
  });

  it('guarda o programa de uma atualização de um programa só, e lê sem erro um registro antigo (sem "target")', () => {
    const { db, repo } = setup();
    repo.save('u1', run({ target: 'a.a', command: upgradeCommand(false, 'a.a') }));
    expect(repo.latest('u1')).toMatchObject({ target: 'a.a', command: 'winget upgrade --id a.a --exact --source winget --disable-interactivity' });
    const { target: _omitted, ...old } = run();
    db.prepare('INSERT OR REPLACE INTO winget_upgrade_runs (user_id, finished_at, payload) VALUES (?, ?, ?)').run('u1', 1, JSON.stringify(old));
    expect(repo.latest('u1')).toMatchObject({ id: 'r1', target: null });
  });

  it('ignora registro corrompido, adulterado ou "em andamento"', () => {
    const { db, repo } = setup();
    const put = (payload: string) => db.prepare('INSERT OR REPLACE INTO winget_upgrade_runs (user_id, finished_at, payload) VALUES (?, ?, ?)').run('u1', 1, payload);
    put('{ não é json');
    expect(repo.latest('u1')).toBeNull();
    put(JSON.stringify({ ...run(), status: 'finished', packages: 'x' }));
    expect(repo.latest('u1')).toBeNull();
    put(JSON.stringify(run({ status: 'running', finishedAt: null })));
    expect(repo.latest('u1')).toBeNull();
    put(JSON.stringify(run({ command: 'x'.repeat(1000) })));
    expect(repo.latest('u1')).toBeNull();
  });

  it('entra na exportação dos dados da conta e some junto com a conta', () => {
    const { db, repo } = setup();
    repo.save('u1', run());
    const data = new UserDataService(db, { dataDir: 'C:\\x', databaseFile: 'C:\\x\\mago.db' });
    const exported = data.exportData('u1') as { lastProgramUpdate: UpgradeRun | null };
    expect(exported.lastProgramUpdate?.id).toBe('r1');
    expect((data.exportData('u2') as { lastProgramUpdate: UpgradeRun | null }).lastProgramUpdate).toBeNull();
    db.prepare('DELETE FROM users WHERE id = ?').run('u1');
    expect(repo.latest('u1')).toBeNull();
    expect(db.prepare('SELECT COUNT(*) AS n FROM winget_upgrade_runs').get()).toEqual({ n: 0 });
  });
});
