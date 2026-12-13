import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { openDatabase, type Db } from '../../src/main/db/database';
import { ConsentRepo, NetworkService } from '../../src/main/net/network-service';
import { NetError } from '../../src/main/net/official-http';
import { PatchCacheRepo } from '../../src/main/patchnotes/cache-repo';
import { CACHE_TTL_MS, PatchNotesService, REFRESH_COOLDOWN_MS } from '../../src/main/patchnotes/service';
import { PATCH_SOURCES, requestUrl } from '../../src/main/patchnotes/sources';
import { UserDataService } from '../../src/main/privacy/user-data';
import type { PatchSection } from '../../src/shared/patchnotes';

const fixture = (name: string): unknown => JSON.parse(readFileSync(path.resolve(import.meta.dirname, '..', 'fixtures', 'patchnotes', name), 'utf8'));
const FIXTURES: Record<string, unknown> = {
  'steam-cs2': fixture('steam-730.json'),
  'steam-arc-raiders': fixture('steam-1808500.json'),
  'steam-gta-v': fixture('steam-271590.json'),
  'cfx-fivem': fixture('cfx-releases.json')
};
const URL_TO_ID = new Map(Object.values(PATCH_SOURCES).filter((s) => s.auto).map((s) => [requestUrl(s), s.id]));

let db: Db;
let consent: ConsentRepo;
let clock: number;
let getJson: ReturnType<typeof vi.fn>;
let openUrl: Mock<(url: string) => Promise<void>>;
let service: PatchNotesService;

function addUser(id: string): void {
  db.prepare('INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, `${id}@exemplo.com`, id, 'x', 'y', 1);
}
const section = async (userId: string, game: Parameters<PatchNotesService['get']>[1], refresh = false, sourceId?: string): Promise<PatchSection> => {
  const view = await service.get(userId, game, refresh);
  return sourceId ? view.sections.find((s) => s.source.id === sourceId)! : view.sections[0]!;
};

beforeEach(() => {
  db = openDatabase(':memory:');
  addUser('u1');
  addUser('u2');
  consent = new ConsentRepo(db);
  clock = 1_791_820_000_000;
  getJson = vi.fn(async (url: string, allowed: () => boolean) => {
    if (!allowed()) throw new NetError('consent', 'A consulta à internet está desligada.');
    const id = URL_TO_ID.get(url);
    if (!id) throw new NetError('blocked', 'fora da lista');
    return FIXTURES[id];
  });
  openUrl = vi.fn(async (_url: string) => undefined);
  service = new PatchNotesService({
    http: { getJson } as never,
    cache: new PatchCacheRepo(db),
    isEnabled: (userId) => consent.enabled(userId),
    openUrl,
    now: () => clock
  });
});

describe('sem permissão: nenhuma conexão', () => {
  it('com a consulta desligada (o padrão), NENHUM jogo faz o serviço chamar a rede', async () => {
    for (const game of ['valorant', 'fortnite', 'warzone', 'arc-raiders', 'gta-fivem', 'cs2', 'single-player'] as const) {
      await service.get('u1', game, false);
      await service.get('u1', game, true); // nem pedindo para atualizar
    }
    expect(getJson).not.toHaveBeenCalled();
  });

  it('mostra "consulta desligada", sem notas, e diz como ligar', async () => {
    const s = await section('u1', 'cs2');
    expect(s).toMatchObject({ status: 'consent-required', entries: [], fetchedAt: null, fromCache: false, error: null });
  });

  it('o que já estava guardado continua aparecendo, marcado como guardado, mesmo depois de desligar a chave', async () => {
    consent.set('u1', true, clock);
    await section('u1', 'cs2');
    consent.set('u1', false, clock);
    const s = await section('u1', 'cs2');
    expect(s.status).toBe('consent-required');
    expect(s.fromCache).toBe(true);
    expect(s.entries.length).toBe(3);
    expect(s.fetchedAt).toBe(clock);
    expect(getJson).toHaveBeenCalledTimes(1);
  });

  it('a permissão é de cada conta: ligada para uma, a outra continua sem conexão', async () => {
    consent.set('u1', true, clock);
    await section('u1', 'cs2');
    const other = await section('u2', 'cs2');
    expect(other.status).toBe('consent-required');
    expect(getJson).toHaveBeenCalledTimes(1);
  });

  it('revogada NO MEIO da consulta: a leitura é recusada e a tela volta a "consulta desligada"', async () => {
    consent.set('u1', true, clock);
    getJson.mockImplementationOnce(async (_url: string, allowed: () => boolean) => {
      consent.set('u1', false, clock);
      if (!allowed()) throw new NetError('consent', 'A consulta à internet está desligada.');
      return FIXTURES['steam-cs2'];
    });
    const s = await section('u1', 'cs2');
    expect(s.status).toBe('consent-required');
    expect(s.entries).toEqual([]);
  });
});

describe('fontes que só abrem o link', () => {
  it.each(['valorant', 'fortnite', 'warzone'] as const)('%s: nunca chama a rede, nem com a chave ligada, e diz o motivo', async (game) => {
    consent.set('u1', true, clock);
    const s = await section('u1', game, true);
    expect(s).toMatchObject({ status: 'link-only', entries: [], fetchedAt: null });
    expect(s.source.auto).toBe(false);
    expect(s.source.linkOnlyReason!.length).toBeGreaterThan(60);
    expect(s.source.official.url).toMatch(/^https:\/\//);
    expect(getJson).not.toHaveBeenCalled();
  });

  it('jogos offline não têm fonte: nenhuma seção, só a explicação', async () => {
    consent.set('u1', true, clock);
    const view = await service.get('u1', 'single-player', false);
    expect(view.sections).toEqual([]);
    expect(view.game.noSourceNote).toMatch(/não têm uma fonte única/);
  });
});

describe('leitura, guarda e atualização', () => {
  beforeEach(() => consent.set('u1', true, clock));

  it('com a chave ligada e nada guardado: consulta UMA vez, mostra as notas reais e guarda', async () => {
    const s = await section('u1', 'cs2');
    expect(getJson).toHaveBeenCalledTimes(1);
    expect(getJson.mock.calls[0]![0]).toBe(requestUrl(PATCH_SOURCES['steam-cs2']!));
    expect(s).toMatchObject({ status: 'ok', fromCache: false, error: null, fetchedAt: clock });
    expect(s.entries.map((e) => e.title)).toEqual(['Counter-Strike 2 Update', 'Counter-Strike 2 Update', 'Counter-Strike 2 Update']);
    expect(s.entries[0]!.lines.length).toBeGreaterThan(3);
  });

  it('dentro de 1 hora não consulta de novo (mostra o guardado); depois de 1 hora, consulta', async () => {
    await section('u1', 'cs2');
    clock += CACHE_TTL_MS - 1000;
    const cached = await section('u1', 'cs2');
    expect(cached).toMatchObject({ status: 'ok', fromCache: true });
    expect(getJson).toHaveBeenCalledTimes(1);
    clock += 2000;
    const fresh = await section('u1', 'cs2');
    expect(fresh.fromCache).toBe(false);
    expect(getJson).toHaveBeenCalledTimes(2);
  });

  it('"Atualizar agora" consulta, mas não mais que uma vez por minuto (e diz quando volta a valer)', async () => {
    await section('u1', 'cs2');
    clock += 5_000;
    const tooSoon = await section('u1', 'cs2', true);
    expect(getJson).toHaveBeenCalledTimes(1);
    expect(tooSoon.refreshableAt).toBe(clock - 5_000 + REFRESH_COOLDOWN_MS);
    clock += REFRESH_COOLDOWN_MS;
    const refreshed = await section('u1', 'cs2', true);
    expect(getJson).toHaveBeenCalledTimes(2);
    expect(refreshed.fromCache).toBe(false);
  });

  it('duas leituras ao mesmo tempo da mesma fonte viram UMA consulta', async () => {
    const [a, b] = await Promise.all([service.get('u1', 'cs2', false), service.get('u1', 'cs2', false)]);
    expect(getJson).toHaveBeenCalledTimes(1);
    expect(a.sections[0]!.entries).toEqual(b.sections[0]!.entries);
  });

  it('GTA V / FiveM: duas fontes, cada uma com o seu rótulo, e as de anúncios dizem que não são só notas', async () => {
    const view = await service.get('u1', 'gta-fivem', false);
    expect(view.sections.map((s) => s.source.id)).toEqual(['cfx-fivem', 'steam-gta-v']);
    expect(view.sections[0]!.source.kind).toBe('patch-notes');
    expect(view.sections[1]!.source.kind).toBe('announcements');
    expect(view.sections[0]!.entries[0]!.title).toBe("Game Clients Release Notes - Winter '25/26");
    expect(getJson).toHaveBeenCalledTimes(2);
  });

  it('cada conta tem o seu cache', async () => {
    await section('u1', 'cs2');
    consent.set('u2', true, clock);
    const s = await section('u2', 'cs2');
    expect(s.fromCache).toBe(false);
    expect(getJson).toHaveBeenCalledTimes(2);
  });

  it('uma fonte que responde sem nenhuma publicação aparece como vazia (e isso também fica guardado)', async () => {
    getJson.mockResolvedValueOnce({ appnews: { appid: 730, newsitems: [] } });
    const s = await section('u1', 'cs2');
    expect(s.status).toBe('empty');
    expect(getJson).toHaveBeenCalledTimes(1);
    expect((await section('u1', 'cs2')).status).toBe('empty');
    expect(getJson).toHaveBeenCalledTimes(1);
  });
});

describe('quando a leitura falha', () => {
  beforeEach(() => consent.set('u1', true, clock));

  it('sem internet: diz o erro, sem notas inventadas, e não martela a fonte (1 consulta por minuto)', async () => {
    getJson.mockRejectedValue(new NetError('network', 'Não foi possível conectar à fonte (sem internet ou bloqueio de rede).'));
    const s = await section('u1', 'cs2');
    expect(s).toMatchObject({ status: 'unavailable', entries: [], fromCache: false });
    expect(s.error).toMatch(/sem internet/);
    clock += 10_000;
    const again = await section('u1', 'cs2');
    expect(again.status).toBe('unavailable'); // continua dizendo que falhou, em vez de mostrar "vazio"
    expect(again.error).toMatch(/sem internet/);
    expect(getJson).toHaveBeenCalledTimes(1);
  });

  it('com notas guardadas de antes, a falha mantém as notas (marcadas como guardadas) e mostra o erro', async () => {
    await section('u1', 'cs2');
    clock += CACHE_TTL_MS + 1;
    getJson.mockRejectedValueOnce(new NetError('http', 'A fonte respondeu com o erro 500.', 500));
    const s = await section('u1', 'cs2');
    expect(s.status).toBe('unavailable');
    expect(s.error).toMatch(/erro 500/);
    expect(s.fromCache).toBe(true);
    expect(s.entries).toHaveLength(3);
  });

  it('a fonte mudou de formato: o Mago não mostra nada que não consiga ler com segurança e aponta o link oficial', async () => {
    getJson.mockResolvedValueOnce({ outra: 'coisa' });
    const s = await section('u1', 'cs2');
    expect(s.status).toBe('unavailable');
    expect(s.error).toMatch(/não tem o formato esperado/);
    expect(s.error).toMatch(/não mostra o que não consegue ler com segurança/);
    expect(s.entries).toEqual([]);
  });

  it('uma resposta de OUTRO jogo é descartada (nunca mostra notas de um jogo no outro)', async () => {
    getJson.mockResolvedValueOnce(FIXTURES['steam-arc-raiders']);
    const s = await section('u1', 'cs2');
    expect(s.status).toBe('unavailable');
    expect(s.error).toMatch(/outro jogo/);
    expect(s.entries).toEqual([]);
  });

  it('erro inesperado vira mensagem genérica, sem detalhes internos', async () => {
    getJson.mockRejectedValueOnce(new Error('C:\\segredo\\mago.db travou'));
    const s = await section('u1', 'cs2');
    expect(s.status).toBe('unavailable');
    expect(JSON.stringify(s.error)).not.toMatch(/segredo|mago\.db/);
  });

  it('a falha de uma fonte não derruba a outra do mesmo jogo', async () => {
    getJson.mockImplementation(async (url: string, allowed: () => boolean) => {
      if (!allowed()) throw new NetError('consent', 'x');
      if (url.includes('forum.cfx.re')) throw new NetError('http', 'A fonte respondeu com o erro 500.', 500);
      return FIXTURES[URL_TO_ID.get(url)!];
    });
    const view = await service.get('u1', 'gta-fivem', false);
    expect(view.sections.find((s) => s.source.id === 'cfx-fivem')!.status).toBe('unavailable');
    expect(view.sections.find((s) => s.source.id === 'steam-gta-v')!.status).toBe('ok');
  });
});

describe('abrir uma publicação', () => {
  beforeEach(async () => {
    consent.set('u1', true, clock);
    await service.get('u1', 'cs2', false);
  });

  it('abre o endereço que o Mago guardou para aquela publicação (a interface só informa identificadores)', async () => {
    const [first] = (await section('u1', 'cs2')).entries;
    const result = await service.open('u1', { gameId: 'cs2', sourceId: 'steam-cs2', entryId: first!.id });
    expect(result.ok).toBe(true);
    expect(openUrl).toHaveBeenCalledWith(`https://store.steampowered.com/news/app/730/view/${first!.id}`);
  });

  it('recusa publicação desconhecida, fonte de outro jogo e fonte que só abre o link', async () => {
    const bad1 = await service.open('u1', { gameId: 'cs2', sourceId: 'steam-cs2', entryId: '1' });
    expect(!bad1.ok && bad1.error.code).toBe('NOT_FOUND');
    const bad2 = await service.open('u1', { gameId: 'valorant', sourceId: 'steam-cs2', entryId: '1' });
    expect(!bad2.ok && bad2.error.code).toBe('NOT_FOUND');
    const bad3 = await service.open('u1', { gameId: 'valorant', sourceId: 'riot-valorant', entryId: '1' });
    expect(!bad3.ok && bad3.error.code).toBe('VALIDATION');
    const bad4 = await service.open('u1', { gameId: 'cs2', sourceId: 'nao-existe', entryId: '1' });
    expect(!bad4.ok && bad4.error.code).toBe('NOT_FOUND');
    expect(openUrl).not.toHaveBeenCalled();
  });

  it('um endereço adulterado no banco NUNCA vai ao navegador', async () => {
    const [first] = (await section('u1', 'cs2')).entries;
    db.prepare("UPDATE patch_notes_cache SET payload = replace(payload, 'https://store.steampowered.com/news/app/730/view/', 'https://evil.example/') WHERE user_id = 'u1'").run();
    const result = await service.open('u1', { gameId: 'cs2', sourceId: 'steam-cs2', entryId: first!.id });
    expect(result.ok).toBe(false);
    expect(openUrl).not.toHaveBeenCalled();
  });

  it('não abre a publicação guardada por OUTRA conta', async () => {
    const [first] = (await section('u1', 'cs2')).entries;
    const result = await service.open('u2', { gameId: 'cs2', sourceId: 'steam-cs2', entryId: first!.id });
    expect(!result.ok && result.error.code).toBe('NOT_FOUND');
    expect(openUrl).not.toHaveBeenCalled();
  });
});

describe('apagar e exportar', () => {
  it('"apagar notas guardadas" remove o cache da conta, e só dela', async () => {
    consent.set('u1', true, clock);
    consent.set('u2', true, clock);
    await section('u1', 'cs2');
    await section('u2', 'cs2');
    service.clear('u1');
    const cache = new PatchCacheRepo(db);
    expect(cache.get('u1', 'steam-cs2')).toBeNull();
    expect(cache.get('u2', 'steam-cs2')).not.toBeNull();
  });

  it('as notas guardadas e a permissão entram na exportação dos dados, e somem com a conta', async () => {
    consent.set('u1', true, clock);
    await section('u1', 'cs2');
    const exported = new UserDataService(db, { dataDir: 'C:\\d', databaseFile: 'C:\\d\\mago.db' }).exportData('u1') as {
      patchNotesCache: Array<{ sourceId: string; entries: unknown[] }>;
      settings: Array<{ key: string }>;
    };
    expect(exported.patchNotesCache.map((c) => c.sourceId)).toEqual(['steam-cs2']);
    expect(exported.settings.map((s) => s.key)).toContain('net.consent');
    db.prepare('DELETE FROM users WHERE id = ?').run('u1');
    expect(new PatchCacheRepo(db).get('u1', 'steam-cs2')).toBeNull();
    expect(consent.enabled('u1')).toBe(false);
  });

  it('um cache corrompido no banco é ignorado (a tela refaz a leitura), nunca quebra', async () => {
    consent.set('u1', true, clock);
    db.prepare("INSERT INTO patch_notes_cache (user_id, source_id, fetched_at, payload) VALUES ('u1', 'steam-cs2', ?, 'não é json')").run(clock);
    const s = await section('u1', 'cs2');
    expect(s.status).toBe('ok');
    expect(getJson).toHaveBeenCalledTimes(1);
  });
});

describe('o resumo de privacidade acompanha a chave', () => {
  it('"off" por padrão; "official-sources-only" enquanto a chave está ligada; volta a "off" ao desligar', () => {
    const data = new UserDataService(db, { dataDir: 'C:\\d', databaseFile: 'C:\\d\\mago.db' });
    expect(data.summary('u1')).toMatchObject({ telemetry: 'none', networkRequests: 'off' });
    consent.set('u1', true, clock);
    expect(data.summary('u1')!.networkRequests).toBe('official-sources-only');
    expect(data.summary('u2')!.networkRequests).toBe('off'); // é por conta
    consent.set('u1', false, clock);
    expect(data.summary('u1')!.networkRequests).toBe('off');
  });
});

describe('a permissão (serviço de rede)', () => {
  it('vem DESLIGADA; ligar guarda a data; ligar de novo não muda a data; desligar apaga a permissão', () => {
    const net = new NetworkService(consent, { allowed: () => [], log: () => [] }, () => clock);
    expect(net.state('u1')).toMatchObject({ enabled: false, since: null });
    expect(net.set('u1', { enabled: true })).toMatchObject({ enabled: true, since: clock });
    clock += 5000;
    expect(net.set('u1', { enabled: true }).since).toBe(clock - 5000);
    expect(net.set('u1', { enabled: false })).toMatchObject({ enabled: false, since: null });
    expect(net.isEnabled('u1')).toBe(false);
    expect(net.state('u2').enabled).toBe(false);
  });
});

describe('a permissão das ferramentas da Microsoft (Fase 10): separada da das notas, por conta', () => {
  const net = () => new NetworkService(consent, { allowed: () => [], log: () => [] }, () => clock);

  it('vem DESLIGADA; ligar guarda a data; ligar de novo não muda a data; desligar apaga a permissão', () => {
    const service = net();
    expect(service.state('u1').tools).toMatchObject({ enabled: false, since: null });
    expect(service.set('u1', { tools: true }).tools).toMatchObject({ enabled: true, since: clock });
    clock += 5000;
    expect(service.set('u1', { tools: true }).tools.since).toBe(clock - 5000);
    expect(service.set('u1', { tools: false }).tools).toMatchObject({ enabled: false, since: null });
    expect(consent.toolsEnabled('u1')).toBe(false);
    expect(service.state('u2').tools.enabled).toBe(false); // é por conta
  });

  it('é independente da permissão das notas: ligar uma não liga a outra, e desligar uma não desliga a outra', () => {
    const service = net();
    service.set('u1', { tools: true });
    expect(service.state('u1')).toMatchObject({ enabled: false, tools: { enabled: true } });
    service.set('u1', { enabled: true });
    service.set('u1', { tools: false });
    expect(service.state('u1')).toMatchObject({ enabled: true, tools: { enabled: false } });
  });

  it('mudar as duas de uma vez vale para as duas', () => {
    const service = net();
    expect(service.set('u1', { enabled: true, tools: true })).toMatchObject({ enabled: true, tools: { enabled: true } });
    expect(service.set('u1', { enabled: false, tools: false })).toMatchObject({ enabled: false, tools: { enabled: false } });
  });

  it('o estado lista as ferramentas que o Mago aciona (e só elas), com o "Atualizar tudo" dito como a única que instala', () => {
    const tools = net().state('u1').tools.tools;
    expect(tools.map((t) => t.id)).toEqual(['winget', 'winget-upgrade', 'windows-update']);
    expect(tools.find((t) => t.id === 'winget-upgrade')!.whatItDoes).toMatch(/só depois do clique em "Atualizar tudo" e da confirmação/);
    expect(tools.find((t) => t.id === 'winget-upgrade')!.whatItDoes).toMatch(/--id <programa> --exact/);
    expect(tools.find((t) => t.id === 'winget')!.whatItDoes).toMatch(/não instala nada/);
  });
});

describe('o resumo de privacidade com as duas permissões', () => {
  it('descreve cada combinação: nenhuma, só notas, só ferramentas, as duas', () => {
    const data = new UserDataService(db, { dataDir: 'C:\\d', databaseFile: 'C:\\d\\mago.db' });
    expect(data.summary('u1')!.networkRequests).toBe('off');
    consent.setTools('u1', true, clock);
    expect(data.summary('u1')!.networkRequests).toBe('microsoft-tools-only');
    consent.set('u1', true, clock);
    expect(data.summary('u1')!.networkRequests).toBe('official-sources-and-microsoft-tools');
    consent.setTools('u1', false, clock);
    expect(data.summary('u1')!.networkRequests).toBe('official-sources-only');
    consent.set('u1', false, clock);
    expect(data.summary('u1')!.networkRequests).toBe('off');
    expect(data.summary('u2')!.networkRequests).toBe('off'); // é por conta
  });
});
