import { z } from 'zod';
import { GAME_IDS, type GameId } from './games';
import type { SourceRef } from './recommendations';

/**
 * Notas de atualização dos jogos (Fase 9). Cada jogo tem fontes oficiais; algumas o Mago lê sozinho (com a sua permissão
 * para consultar a internet) e outras ele só abre como link, dizendo o motivo.
 */

/** O que a fonte publica: notas de atualização de verdade, ou anúncios do desenvolvedor (que misturam notas, eventos e avisos). */
export type NoteKind = 'patch-notes' | 'announcements';

export interface PatchEntry {
  /** Identificador da publicação na fonte (só dígitos). */
  id: string;
  title: string;
  /** Data de publicação (ms desde 1970). */
  publishedAt: number;
  /** Primeiras linhas do texto oficial (curto, sem formatação); pode ser vazio. */
  lines: string[];
  /** Endereço da publicação completa (a interface não o abre sozinha: pede ao processo principal). */
  url: string;
}

export interface PatchSource {
  id: string;
  /** Quem publica (ex.: "Valve (anúncios do desenvolvedor na Steam)"). */
  label: string;
  kind: NoteKind;
  /** true: o Mago consegue ler sozinho (com a consulta à internet ligada). false: só abre o link. */
  auto: boolean;
  /** Quando `auto` é false: por que o Mago não lê esta fonte sozinho. */
  linkOnlyReason: string | null;
  /** Uma ressalva honesta sobre o que a fonte contém. */
  note: string | null;
  /** A página oficial com todas as notas (o link "ver tudo"). */
  official: SourceRef;
}

export interface PatchGame {
  gameId: GameId;
  name: string;
  sources: PatchSource[];
  /** Quando o jogo não tem fonte: por quê. */
  noSourceNote: string | null;
}

export type PatchSectionStatus =
  /** Há notas (lidas agora ou guardadas). */
  | 'ok'
  /** A fonte respondeu, mas sem nenhuma publicação. */
  | 'empty'
  /** A consulta à internet está desligada: mostra só o que já estava guardado, se houver. */
  | 'consent-required'
  /** O Mago só abre o link desta fonte. */
  | 'link-only'
  /** A leitura falhou: o motivo está em `error`; as notas guardadas antes, se houver, continuam aparecendo. */
  | 'unavailable';

export interface PatchSection {
  source: PatchSource;
  status: PatchSectionStatus;
  entries: PatchEntry[];
  /** Quando as notas foram lidas da fonte (ms), ou null. */
  fetchedAt: number | null;
  /** As notas mostradas vêm do que ficou guardado, não de uma leitura feita agora. */
  fromCache: boolean;
  error: string | null;
  /** Quando "Atualizar agora" volta a funcionar (ms), ou null se já funciona. */
  refreshableAt: number | null;
}

export interface PatchNotesView {
  game: PatchGame;
  sections: PatchSection[];
}

export const patchNotesGetSchema = z.object({ gameId: z.enum(GAME_IDS), refresh: z.boolean().optional() });
export const patchNotesOpenSchema = z.object({
  gameId: z.enum(GAME_IDS),
  sourceId: z.string().regex(/^[a-z0-9-]{1,40}$/, 'Identificador inválido.'),
  entryId: z.string().regex(/^\d{1,20}$/, 'Identificador inválido.')
});

export type PatchNotesGetRequest = z.infer<typeof patchNotesGetSchema>;
export type PatchNotesOpenRequest = z.infer<typeof patchNotesOpenSchema>;

/** Valida o que vem do banco: um cache ilegível é ignorado em vez de quebrar a página. */
export const patchEntrySchema = z.object({
  id: z.string().regex(/^\d{1,20}$/),
  title: z.string().min(1).max(300),
  publishedAt: z.number().finite(),
  lines: z.array(z.string().max(400)).max(12),
  url: z.string().max(300)
});
export const patchCacheSchema = z.object({ entries: z.array(patchEntrySchema).max(12) });
