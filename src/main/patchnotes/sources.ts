import { GAMES, type GameId } from '@shared/games';
import type { PatchGame, PatchSource } from '@shared/patchnotes';
import { SOURCES } from '../engine/sources';
import type { AllowRule } from '../net/official-http';

/**
 * As fontes oficiais de notas de atualização de cada jogo.
 *
 * O que o Mago LÊ sozinho (com a consulta à internet ligada):
 *  - a Steam Web API, `ISteamNews/GetNewsForApp` (documentada, sem chave), só o feed `steam_community_announcements`: o que o
 *    DESENVOLVEDOR publica na Steam (os outros feeds misturam sites de terceiros);
 *  - o fórum oficial da Cfx.re (Discourse), categoria "Release Notes", pela versão JSON da própria categoria.
 *
 * O que o Mago só ABRE como link, dizendo o motivo: o site da Riot (os termos proíbem "programas de automação"), o da
 * Activision (sem API ou feed oficial achado) e o da Epic (responde 403 com desafio anti-robô a programas).
 */
export type Reader = { type: 'steam'; appId: number } | { type: 'discourse'; path: string };

export interface PatchSourceDef extends PatchSource {
  reader: Reader | null;
}

const STEAM_ENDPOINT = { host: 'api.steampowered.com', path: '/ISteamNews/GetNewsForApp/v2/' } as const;
const CFX_RELEASES_PATH = '/c/cfxre-announcements/releases-notes/18.json';
/** Quantas publicações pedimos à fonte. */
export const FEED_COUNT = 8;

const def = (d: PatchSourceDef): PatchSourceDef => d;

export const PATCH_SOURCES: Readonly<Record<string, PatchSourceDef>> = {
  'riot-valorant': def({
    id: 'riot-valorant',
    label: 'Riot Games (site oficial do VALORANT)',
    kind: 'patch-notes',
    auto: false,
    linkOnlyReason:
      'Os termos da Riot proíbem "programas de automação" que interajam com os serviços dela (o que inclui o site), e ela não oferece uma API pública para as notas do VALORANT. O Mago não assume que ler a página por programa seja permitido, então só abre o link.',
    note: null,
    official: SOURCES.riotValorantPatchNotes,
    reader: null
  }),
  'epic-fortnite': def({
    id: 'epic-fortnite',
    label: 'Epic Games (site oficial do Fortnite)',
    kind: 'announcements',
    auto: false,
    linkOnlyReason:
      'O site do Fortnite recusa a leitura por programas (responde 403 com um desafio anti-robô), e o Mago não tenta contornar bloqueios nem achou uma API pública da Epic para isso. Ele só abre o link.',
    note: 'O Mago confirmou que essa página lista as notícias oficiais do Fortnite, mas não confirmou nela uma categoria só de notas de atualização.',
    official: SOURCES.epicFortniteNews,
    reader: null
  }),
  'activision-warzone': def({
    id: 'activision-warzone',
    label: 'Activision (site oficial do Call of Duty)',
    kind: 'patch-notes',
    auto: false,
    linkOnlyReason:
      'A Activision não publica as notas num formato feito para programas (o Mago não achou API nem feed oficial), e a página é montada para navegadores. Por isso o Mago só abre o link.',
    note: 'A página reúne as notas de todos os jogos Call of Duty; as do Warzone aparecem como "Warzone Season ... Patch Notes".',
    official: SOURCES.activisionCodPatchNotes,
    reader: null
  }),
  'steam-cs2': def({
    id: 'steam-cs2',
    label: 'Valve (anúncios do desenvolvedor na Steam)',
    kind: 'patch-notes',
    auto: true,
    linkOnlyReason: null,
    note: 'A Valve publica as notas de atualização do CS2 na Steam com o título "Counter-Strike 2 Update".',
    official: SOURCES.steamNewsCs2,
    reader: { type: 'steam', appId: 730 }
  }),
  'steam-arc-raiders': def({
    id: 'steam-arc-raiders',
    label: 'Embark Studios (anúncios do desenvolvedor na Steam)',
    kind: 'announcements',
    auto: true,
    linkOnlyReason: null,
    note: 'São os anúncios que o desenvolvedor publica na Steam: incluem atualizações e correções, mas também eventos e avisos.',
    official: SOURCES.steamNewsArcRaiders,
    reader: { type: 'steam', appId: 1808500 }
  }),
  'cfx-fivem': def({
    id: 'cfx-fivem',
    label: 'Cfx.re (fórum oficial, categoria Release Notes)',
    kind: 'patch-notes',
    auto: true,
    linkOnlyReason: null,
    note: 'A Cfx.re publica notas detalhadas só quando há uma atualização grande dos clientes de jogo; por isso há poucas por ano.',
    official: SOURCES.cfxReleaseNotes,
    reader: { type: 'discourse', path: CFX_RELEASES_PATH }
  }),
  'steam-gta-v': def({
    id: 'steam-gta-v',
    label: 'Rockstar Games (anúncios do desenvolvedor na Steam)',
    kind: 'announcements',
    auto: true,
    linkOnlyReason: null,
    note: 'Nas publicações mais recentes, a Rockstar usa a Steam para eventos e novidades do GTA Online; elas não são notas de atualização do jogo.',
    official: SOURCES.steamNewsGtaV,
    reader: { type: 'steam', appId: 271590 }
  })
};

const GAME_SOURCE_IDS: Readonly<Record<GameId, readonly string[]>> = {
  valorant: ['riot-valorant'],
  fortnite: ['epic-fortnite'],
  warzone: ['activision-warzone'],
  'arc-raiders': ['steam-arc-raiders'],
  'gta-fivem': ['cfx-fivem', 'steam-gta-v'],
  cs2: ['steam-cs2'],
  'single-player': []
};

const strip = ({ reader: _reader, ...source }: PatchSourceDef): PatchSource => source;

/** O catálogo de jogos com as fontes de cada um. Não usa a internet. */
export const PATCH_GAMES: readonly PatchGame[] = GAMES.map((g) => ({
  gameId: g.id,
  name: g.name,
  sources: GAME_SOURCE_IDS[g.id].map((id) => strip(PATCH_SOURCES[id]!)),
  noSourceNote:
    GAME_SOURCE_IDS[g.id].length === 0
      ? 'Jogos offline não têm uma fonte única de notas de atualização. Escolha um jogo específico ou veja as notícias na loja onde você o comprou.'
      : null
}));

/** Endereço que o Mago consulta para uma fonte que ele lê sozinho. Montado só aqui, com valores fixos do código. */
export function requestUrl(source: PatchSourceDef): string {
  const reader = source.reader;
  if (!reader) throw new Error(`A fonte ${source.id} não é lida por programa.`);
  if (reader.type === 'steam') {
    // maxlength=0 devolve o texto COMPLETO com as marcas de lista; com qualquer outro valor a Steam tira as marcas e cola os itens.
    return `https://${STEAM_ENDPOINT.host}${STEAM_ENDPOINT.path}?appid=${reader.appId}&count=${FEED_COUNT}&maxlength=0&feeds=steam_community_announcements&format=json`;
  }
  return `https://forum.cfx.re${reader.path}`;
}

/** As regras de endereço do cliente de rede: uma por fonte lida por programa, derivadas da tabela acima. */
export function allowRules(): AllowRule[] {
  const rules: AllowRule[] = [];
  const steamApps = new Set<number>();
  for (const s of Object.values(PATCH_SOURCES)) {
    if (s.reader?.type === 'steam') steamApps.add(s.reader.appId);
  }
  if (steamApps.size > 0) {
    const ids = [...steamApps].join('|');
    rules.push({
      host: STEAM_ENDPOINT.host,
      path: STEAM_ENDPOINT.path,
      query: new RegExp(`^appid=(${ids})&count=${FEED_COUNT}&maxlength=0&feeds=steam_community_announcements&format=json$`),
      purpose: 'Anúncios que os desenvolvedores publicam na Steam (CS2, ARC Raiders e GTA V): Steam Web API, ISteamNews/GetNewsForApp.'
    });
  }
  for (const s of Object.values(PATCH_SOURCES)) {
    if (s.reader?.type === 'discourse') {
      rules.push({
        host: 'forum.cfx.re',
        path: s.reader.path,
        query: null,
        purpose: 'Release Notes dos clientes de jogo (FiveM) no fórum oficial da Cfx.re, pela versão JSON da categoria.'
      });
    }
  }
  return rules;
}

/** O endereço de uma publicação pertence à fonte? (usado antes de abrir no navegador) */
export function isEntryUrl(source: PatchSourceDef, url: string): boolean {
  const reader = source.reader;
  if (!reader) return false;
  if (reader.type === 'steam') return new RegExp(`^https://store\\.steampowered\\.com/news/app/${reader.appId}/view/\\d{1,20}$`).test(url);
  return /^https:\/\/forum\.cfx\.re\/t\/[a-z0-9-]{1,200}\/\d{1,20}$/.test(url);
}
