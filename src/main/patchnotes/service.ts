import type { GameId } from '@shared/games';
import type { PatchEntry, PatchGame, PatchNotesOpenRequest, PatchNotesView, PatchSection, PatchSource } from '@shared/patchnotes';
import { fail, ok, type Result } from '@shared/result';
import { log } from '../log';
import { NetError, type OfficialHttp } from '../net/official-http';
import type { PatchCacheRepo } from './cache-repo';
import { FeedFormatError, parseDiscourseTopics, parseSteamNews } from './parse';
import { PATCH_GAMES, PATCH_SOURCES, isEntryUrl, requestUrl, type PatchSourceDef } from './sources';

export interface PatchNotesApi {
  /** O catálogo de jogos e fontes. Não usa a internet. */
  catalog(): PatchGame[];
  /** As notas de um jogo. Só consulta a internet se a permissão está ligada e as notas guardadas estão velhas (ou foi pedida a atualização). */
  get(userId: string, gameId: GameId, refresh: boolean): Promise<PatchNotesView>;
  /** Abre uma publicação oficial no navegador (o endereço vem do que o Mago guardou, nunca da interface). */
  open(userId: string, request: PatchNotesOpenRequest): Promise<Result<null>>;
  clear(userId: string): void;
}

export interface PatchNotesServiceDeps {
  http: Pick<OfficialHttp, 'getJson'>;
  cache: PatchCacheRepo;
  /** A pessoa permitiu a consulta à internet? Conferido também imediatamente antes de cada pedido. */
  isEnabled: (userId: string) => boolean;
  openUrl: (url: string) => Promise<void>;
  now?: () => number;
}

/** Notas guardadas com menos que isso não são consultadas de novo. */
export const CACHE_TTL_MS = 60 * 60 * 1000;
/** Intervalo mínimo entre duas consultas à mesma fonte (também vale para "Atualizar agora"). */
export const REFRESH_COOLDOWN_MS = 60 * 1000;

const strip = ({ reader: _reader, ...source }: PatchSourceDef): PatchSource => source;

interface Failure {
  at: number;
  message: string;
}

export class PatchNotesService implements PatchNotesApi {
  /** Última tentativa de consulta, por conta e fonte (`usuário:fonte`). */
  private readonly lastAttempt = new Map<string, number>();
  private readonly lastFailure = new Map<string, Failure>();
  private readonly inflight = new Map<string, Promise<{ entries: PatchEntry[] } | { message: string; consent: boolean }>>();

  constructor(private readonly deps: PatchNotesServiceDeps) {}

  catalog(): PatchGame[] {
    return [...PATCH_GAMES];
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  async get(userId: string, gameId: GameId, refresh: boolean): Promise<PatchNotesView> {
    const game = PATCH_GAMES.find((g) => g.gameId === gameId);
    if (!game) throw new Error(`Jogo desconhecido: ${gameId}`);
    const sections = await Promise.all(game.sources.map((s) => this.section(userId, PATCH_SOURCES[s.id]!, refresh)));
    return { game, sections };
  }

  private async section(userId: string, def: PatchSourceDef, refresh: boolean): Promise<PatchSection> {
    const source = strip(def);
    if (!def.auto) {
      return { source, status: 'link-only', entries: [], fetchedAt: null, fromCache: false, error: null, refreshableAt: null };
    }
    const now = this.now();
    const cached = this.deps.cache.get(userId, def.id);
    const base = { source, entries: cached?.entries ?? [], fetchedAt: cached?.fetchedAt ?? null, fromCache: cached !== null };

    // Sem permissão, nenhuma conexão: mostra só o que já estava guardado (dados públicos lidos antes).
    if (!this.deps.isEnabled(userId)) {
      return { ...base, status: 'consent-required', error: null, refreshableAt: null };
    }

    // O intervalo mínimo é por conta e por fonte: quem troca de conta não fica sem notas por causa da consulta da outra.
    const key = `${userId}:${def.id}`;
    const cooldownUntil = (this.lastAttempt.get(key) ?? 0) + REFRESH_COOLDOWN_MS;
    const cooling = now < cooldownUntil;
    const stale = cached === null || now - cached.fetchedAt >= CACHE_TTL_MS;
    const wantsFetch = stale || refresh;

    // Uma consulta já em andamento para esta conta e fonte é compartilhada: duas leituras ao mesmo tempo viram uma só.
    let pending = this.inflight.get(key);
    if (!pending && wantsFetch && !cooling) {
      this.lastAttempt.set(key, now);
      pending = this.fetchSource(userId, def).finally(() => this.inflight.delete(key));
      this.inflight.set(key, pending);
    }
    if (pending) {
      const outcome = await pending;
      if ('entries' in outcome) {
        this.lastFailure.delete(key);
        return {
          source,
          status: outcome.entries.length > 0 ? 'ok' : 'empty',
          entries: outcome.entries,
          fetchedAt: this.now(),
          fromCache: false,
          error: null,
          refreshableAt: this.lastAttempt.get(key)! + REFRESH_COOLDOWN_MS
        };
      }
      if (outcome.consent) return { ...base, status: 'consent-required', error: null, refreshableAt: null };
      this.lastFailure.set(key, { at: this.now(), message: outcome.message });
      return { ...base, status: 'unavailable', error: outcome.message, refreshableAt: this.lastAttempt.get(key)! + REFRESH_COOLDOWN_MS };
    }

    // Dentro do intervalo mínimo: não consulta. Se a última tentativa falhou, o erro continua sendo dito.
    const failure = this.lastFailure.get(key);
    if (cooling && failure && stale) {
      return { ...base, status: 'unavailable', error: failure.message, refreshableAt: cooldownUntil };
    }
    return {
      ...base,
      status: base.entries.length > 0 ? 'ok' : 'empty',
      error: null,
      refreshableAt: cooling ? cooldownUntil : null
    };
  }

  private async fetchSource(userId: string, def: PatchSourceDef): Promise<{ entries: PatchEntry[] } | { message: string; consent: boolean }> {
    const reader = def.reader;
    if (!reader) return { message: 'Esta fonte não é lida por programa.', consent: false };
    try {
      const json = await this.deps.http.getJson(requestUrl(def), () => this.deps.isEnabled(userId));
      const entries = reader.type === 'steam' ? parseSteamNews(json, reader.appId) : parseDiscourseTopics(json);
      this.deps.cache.save(userId, def.id, entries, this.now());
      return { entries };
    } catch (error) {
      if (error instanceof NetError) {
        if (error.code === 'consent') return { message: error.message, consent: true };
        return { message: error.message, consent: false };
      }
      if (error instanceof FeedFormatError) {
        return { message: `${error.message} O Mago não mostra o que não consegue ler com segurança; use o link da página oficial.`, consent: false };
      }
      log.error(`Falha ao ler as notas de ${def.id}`, error);
      return { message: 'Não foi possível ler as notas desta fonte.', consent: false };
    }
  }

  async open(userId: string, request: PatchNotesOpenRequest): Promise<Result<null>> {
    const game = PATCH_GAMES.find((g) => g.gameId === request.gameId);
    const def = PATCH_SOURCES[request.sourceId];
    if (!game || !def || !game.sources.some((s) => s.id === def.id)) return fail('NOT_FOUND', 'Fonte de notas não encontrada para este jogo.');
    if (!def.reader) return fail('VALIDATION', 'Esta fonte não tem publicações individuais: abra a página oficial pelo link dela.');
    const entry = this.deps.cache.get(userId, def.id)?.entries.find((e) => e.id === request.entryId);
    if (!entry) return fail('NOT_FOUND', 'Publicação não encontrada nas notas guardadas. Atualize a lista e tente de novo.');
    // O endereço guardado precisa pertencer à fonte: nada que um dado adulterado no banco pudesse trocar vai ao navegador.
    if (!isEntryUrl(def, entry.url)) return fail('VALIDATION', 'O endereço guardado não pertence a esta fonte; o Mago não o abriu.');
    await this.deps.openUrl(entry.url);
    return ok(null);
  }

  clear(userId: string): void {
    this.deps.cache.clear(userId);
    for (const key of [...this.lastFailure.keys()]) if (key.startsWith(`${userId}:`)) this.lastFailure.delete(key);
  }
}
