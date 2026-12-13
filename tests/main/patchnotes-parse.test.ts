import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAME_IDS } from '../../src/shared/games';
import { SOURCES } from '../../src/main/engine/sources';
import { FeedFormatError, MAX_ENTRIES, parseDiscourseTopics, parseSteamNews, steamContentsToLines } from '../../src/main/patchnotes/parse';
import { PATCH_GAMES, PATCH_SOURCES, isEntryUrl, requestUrl } from '../../src/main/patchnotes/sources';

const fixture = (name: string): unknown => JSON.parse(readFileSync(path.resolve(import.meta.dirname, '..', 'fixtures', 'patchnotes', name), 'utf8'));

describe('texto das publicações da Steam (BBCode → linhas)', () => {
  it('CS2: a lista de mudanças vira uma linha por item, na ordem, sem as marcas', () => {
    const raw = fixture('steam-730.json') as { appnews: { newsitems: Array<{ contents: string }> } };
    const lines = steamContentsToLines(raw.appnews.newsitems[0]!.contents);
    expect(lines[0]).toBe('[ MISC ]'); // o colchete escapado da Steam (\[ MISC ]) volta a ser o texto
    expect(lines).toContain('• Added a ping icon for dropped defuse kits');
    expect(lines).toContain('• Reduced the time for AUG reload by half second');
    expect(lines.join('\n')).not.toMatch(/\[\/?(p|list|\*)\]/);
  });

  it('ARC Raiders: parágrafos e traços viram linhas; nada de marcas', () => {
    const raw = fixture('steam-1808500.json') as { appnews: { newsitems: Array<{ contents: string }> } };
    const lines = steamContentsToLines(raw.appnews.newsitems[0]!.contents);
    expect(lines[0]).toBe('Raiders!');
    expect(lines.some((l) => /^- Fixed an issue where weapon meshes became partially invisible/.test(l))).toBe(true);
    for (const l of lines) expect(l).not.toMatch(/\[\/?[a-z]+\]/i);
  });

  it('mostra só o começo: no máximo 8 linhas de 200 caracteres', () => {
    const many = '[list]' + Array.from({ length: 30 }, (_, i) => `[*]item ${i} ${'x'.repeat(300)}`).join('') + '[/list]';
    const lines = steamContentsToLines(many);
    expect(lines).toHaveLength(8);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(200);
    expect(lines[0]!.endsWith('…')).toBe(true);
    expect(steamContentsToLines(many, 3)).toHaveLength(3);
  });

  it('tira imagens, vídeos, links (ficam só com o texto), formatação e referências de imagem da Steam', () => {
    const text =
      '[h2]Novidades[/h2][img]{STEAM_CLAN_IMAGE}/1234/abc.png[/img][previewyoutube=xyz;full][/previewyoutube][p]Leia [url=https://exemplo.invalido/x]a nota completa[/url] e [b]atenção[/b] ao [i]aviso[/i].[/p]{STEAM_CLAN_IMAGE}/9/z.jpg';
    expect(steamContentsToLines(text)).toEqual(['Novidades', 'Leia a nota completa e atenção ao aviso.']);
  });

  it('decodifica entidades, remove caracteres de controle e colapsa espaços', () => {
    expect(steamContentsToLines('[p]Tom &amp; Jerry &quot;juntos&quot;\u0000\u0007   \t felizes[/p]')).toEqual(['Tom & Jerry "juntos" felizes']);
  });

  it('texto vazio ou só de marcas não vira linha', () => {
    expect(steamContentsToLines('')).toEqual([]);
    expect(steamContentsToLines('[p][/p][list][*][/*][/list]')).toEqual([]);
  });
});

describe('Steam: publicações do desenvolvedor', () => {
  it('lê a resposta real do CS2: título, data em ms, link da publicação na Steam e linhas', () => {
    const entries = parseSteamNews(fixture('steam-730.json'), 730);
    expect(entries).toHaveLength(3);
    const [first] = entries;
    expect(first!.title).toBe('Counter-Strike 2 Update');
    expect(first!.id).toMatch(/^\d+$/);
    expect(first!.publishedAt).toBe(1791499009 * 1000);
    expect(first!.url).toBe(`https://store.steampowered.com/news/app/730/view/${first!.id}`);
    expect(first!.lines.length).toBeGreaterThan(3);
    for (let i = 1; i < entries.length; i++) expect(entries[i - 1]!.publishedAt).toBeGreaterThanOrEqual(entries[i]!.publishedAt);
  });

  it('lê as respostas reais do ARC Raiders e do GTA V, cada uma com o link do SEU jogo', () => {
    const arc = parseSteamNews(fixture('steam-1808500.json'), 1808500);
    expect(arc[0]!.title).toBe('Hotfix 2.0.2');
    expect(arc.every((e) => isEntryUrl(PATCH_SOURCES['steam-arc-raiders']!, e.url))).toBe(true);
    const gta = parseSteamNews(fixture('steam-271590.json'), 271590);
    expect(gta).toHaveLength(3);
    expect(gta.every((e) => isEntryUrl(PATCH_SOURCES['steam-gta-v']!, e.url))).toBe(true);
    expect(arc.every((e) => isEntryUrl(PATCH_SOURCES['steam-gta-v']!, e.url))).toBe(false);
  });

  it('descarta o que não é do desenvolvedor (feeds de sites de terceiros misturam opinião e tradução)', () => {
    const raw = fixture('steam-730.json') as { appnews: { appid: number; newsitems: Array<Record<string, unknown>> } };
    raw.appnews.newsitems.unshift({ gid: '999', title: 'Matéria de um site', contents: 'x', date: 9_999_999_999, feedname: 'PlayGround.ru - grupo' });
    const entries = parseSteamNews(raw, 730);
    expect(entries.map((e) => e.id)).not.toContain('999');
    expect(entries).toHaveLength(3);
  });

  it('mostra no máximo 6 publicações, da mais recente para a mais antiga', () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ gid: String(100 + i), title: `Nota ${i}`, contents: '', date: 1_700_000_000 + i * 60, feedname: 'steam_community_announcements' }));
    const entries = parseSteamNews({ appnews: { appid: 730, newsitems: items } }, 730);
    expect(entries).toHaveLength(MAX_ENTRIES);
    expect(entries[0]!.title).toBe('Nota 11');
  });

  it('recusa uma resposta que é de outro jogo, que mudou de formato ou que traz identificadores estranhos', () => {
    expect(() => parseSteamNews(fixture('steam-730.json'), 1808500)).toThrow(FeedFormatError);
    expect(() => parseSteamNews({ appnews: {} }, 730)).toThrow(FeedFormatError);
    expect(() => parseSteamNews(null, 730)).toThrow(FeedFormatError);
    expect(() => parseSteamNews('texto', 730)).toThrow(FeedFormatError);
    const evil = { appnews: { appid: 730, newsitems: [{ gid: '1/../../x', title: 't', contents: '', date: 1, feedname: 'steam_community_announcements' }] } };
    expect(() => parseSteamNews(evil, 730)).toThrow(FeedFormatError);
  });

  it('título gigante ou cheio de caracteres de controle é limpo e cortado', () => {
    const raw = { appnews: { appid: 730, newsitems: [{ gid: '5', title: `  Oi\u0000\u0001 ${'a'.repeat(500)}`, contents: '', date: 1, feedname: 'steam_community_announcements' }] } };
    const [e] = parseSteamNews(raw, 730);
    expect(e!.title.length).toBeLessThanOrEqual(200);
    expect(e!.title).toMatch(/^Oi a+…$/);
  });
});

describe('fórum da Cfx.re (Discourse)', () => {
  it('lê a resposta real: sem o tópico fixado, do mais recente para o mais antigo, com o link do tópico', () => {
    const entries = parseDiscourseTopics(fixture('cfx-releases.json'));
    expect(entries.map((e) => e.title)).toEqual([
      "Game Clients Release Notes - Winter '25/26",
      'Game Clients Release Notes – Fall 2025',
      'Game Clients Release Notes – June and July 2025',
      'Game Clients Release Notes - May 2025'
    ]);
    expect(entries[0]!.url).toBe('https://forum.cfx.re/t/game-clients-release-notes-winter-25-26/5396677');
    expect(entries[0]!.publishedAt).toBe(Date.parse('2026-04-10T18:34:12.579Z'));
    expect(entries.every((e) => isEntryUrl(PATCH_SOURCES['cfx-fivem']!, e.url))).toBe(true);
  });

  it('o excerto, quando existe, perde as marcas HTML e entidades; sem excerto, não inventa texto', () => {
    const raw = { topic_list: { topics: [{ id: 1, title: 'A', slug: 'a', created_at: '2026-01-01T00:00:00Z', excerpt: '<p>Novo &amp; <b>melhor</b> &hellip;</p>' }, { id: 2, title: 'B', slug: 'b', created_at: '2026-01-02T00:00:00Z' }] } };
    const entries = parseDiscourseTopics(raw);
    expect(entries.find((e) => e.id === '1')!.lines).toEqual(['Novo & melhor …']);
    expect(entries.find((e) => e.id === '2')!.lines).toEqual([]);
  });

  it('ignora tópicos ocultos, com data inválida ou com slug fora do padrão (que poderia levar a outro endereço)', () => {
    const raw = {
      topic_list: {
        topics: [
          { id: 1, title: 'oculto', slug: 'oculto', created_at: '2026-01-01T00:00:00Z', visible: false },
          { id: 2, title: 'data ruim', slug: 'data', created_at: 'ontem' },
          { id: 3, title: 'slug ruim', slug: '../../admin', created_at: '2026-01-01T00:00:00Z' },
          { id: 4, title: 'bom', slug: 'bom', created_at: '2026-01-01T00:00:00Z' }
        ]
      }
    };
    expect(parseDiscourseTopics(raw).map((e) => e.id)).toEqual(['4']);
  });

  it('recusa uma resposta de formato diferente', () => {
    expect(() => parseDiscourseTopics({})).toThrow(FeedFormatError);
    expect(() => parseDiscourseTopics({ topic_list: { topics: [{ id: 'x' }] } })).toThrow(FeedFormatError);
    expect(() => parseDiscourseTopics(null)).toThrow(FeedFormatError);
  });
});

describe('tabela de fontes por jogo', () => {
  it('todo jogo do app está na tabela; "jogos offline" não tem fonte e diz por quê', () => {
    expect(PATCH_GAMES.map((g) => g.gameId).sort()).toEqual([...GAME_IDS].sort());
    const offline = PATCH_GAMES.find((g) => g.gameId === 'single-player')!;
    expect(offline.sources).toEqual([]);
    expect(offline.noSourceNote).toMatch(/não têm uma fonte única/);
  });

  it('quem o Mago lê sozinho e quem só abre link', () => {
    const auto = Object.values(PATCH_SOURCES).filter((s) => s.auto).map((s) => s.id).sort();
    expect(auto).toEqual(['cfx-fivem', 'steam-arc-raiders', 'steam-cs2', 'steam-gta-v']);
    const linkOnly = Object.values(PATCH_SOURCES).filter((s) => !s.auto).map((s) => s.id).sort();
    expect(linkOnly).toEqual(['activision-warzone', 'epic-fortnite', 'riot-valorant']);
  });

  it('toda fonte que só abre o link diz o motivo; as que o Mago lê não têm motivo de bloqueio', () => {
    for (const s of Object.values(PATCH_SOURCES)) {
      if (s.auto) expect(s.linkOnlyReason, s.id).toBeNull();
      else expect(s.linkOnlyReason!.length, s.id).toBeGreaterThan(60);
    }
    expect(PATCH_SOURCES['riot-valorant']!.linkOnlyReason).toMatch(/programas de automação/);
    expect(PATCH_SOURCES['epic-fortnite']!.linkOnlyReason).toMatch(/403/);
  });

  it('o link "ver tudo" de cada fonte é uma página do catálogo de fontes oficiais', () => {
    const catalog = new Set(Object.values(SOURCES).map((s) => s.url));
    for (const s of Object.values(PATCH_SOURCES)) expect(catalog.has(s.official.url), s.id).toBe(true);
  });

  it('o aviso de que os anúncios não são só notas de atualização está nas fontes que misturam (ARC Raiders e GTA V)', () => {
    expect(PATCH_SOURCES['steam-arc-raiders']!.kind).toBe('announcements');
    expect(PATCH_SOURCES['steam-arc-raiders']!.note).toMatch(/eventos e avisos/);
    expect(PATCH_SOURCES['steam-gta-v']!.kind).toBe('announcements');
    expect(PATCH_SOURCES['steam-gta-v']!.note).toMatch(/não são notas de atualização/);
    expect(PATCH_SOURCES['steam-cs2']!.kind).toBe('patch-notes');
  });

  it('o endereço consultado na Steam pede o texto COMPLETO (maxlength=0) e só o feed do desenvolvedor', () => {
    const url = requestUrl(PATCH_SOURCES['steam-cs2']!);
    expect(url).toContain('appid=730');
    expect(url).toContain('maxlength=0');
    expect(url).toContain('feeds=steam_community_announcements');
    expect(url).toMatch(/^https:\/\/api\.steampowered\.com\/ISteamNews\/GetNewsForApp\/v2\/\?/);
  });

  it('o endereço de uma publicação só vale se for da fonte (jogo e formato certos)', () => {
    const cs2 = PATCH_SOURCES['steam-cs2']!;
    expect(isEntryUrl(cs2, 'https://store.steampowered.com/news/app/730/view/1846018067931597')).toBe(true);
    for (const bad of [
      'https://store.steampowered.com/news/app/570/view/1',
      'https://store.steampowered.com/news/app/730/view/abc',
      'https://store.steampowered.com.evil.example/news/app/730/view/1',
      'http://store.steampowered.com/news/app/730/view/1',
      'https://store.steampowered.com/news/app/730/view/1?x=1',
      'https://evil.example/',
      'javascript:alert(1)'
    ]) {
      expect(isEntryUrl(cs2, bad), bad).toBe(false);
    }
    const cfx = PATCH_SOURCES['cfx-fivem']!;
    expect(isEntryUrl(cfx, 'https://forum.cfx.re/t/game-clients-release-notes-winter-25-26/5396677')).toBe(true);
    expect(isEntryUrl(cfx, 'https://forum.cfx.re/t/../admin/1')).toBe(false);
    expect(isEntryUrl(PATCH_SOURCES['riot-valorant']!, 'https://playvalorant.com/x')).toBe(false); // fonte sem publicações individuais
  });
});
