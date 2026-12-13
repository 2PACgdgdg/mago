import type { GameId } from '@shared/games';
import type {
  Goal,
  Level,
  Recommendation,
  RecommendationArea
} from '@shared/recommendations';
import type { ScanResult } from '@shared/scan';
import type { SourceId } from './sources';

/** Tudo o que uma regra pode consultar: somente leitura, sem relógio nem rede. */
export interface RuleContext {
  scan: ScanResult;
  goal: Goal;
  /** Jogo escolhido (só no perfil Jogos); null nos demais perfis ou sem jogo escolhido. */
  game: GameId | null;
}

/** O que a regra preenche; o motor completa id, nível, área, objetivos e resolve as fontes. */
export type RecommendationDraft = Omit<Recommendation, 'id' | 'ruleId' | 'level' | 'area' | 'goals' | 'sources' | 'gameNote'> & {
  sources: SourceId[];
};

export type RuleResult =
  /** Há algo a recomendar (ou a explicar como não recomendado). */
  | { kind: 'recommend'; draft: RecommendationDraft; key?: string }
  /** Foi verificado e está tudo bem: aparece em "verificações sem ação". */
  | { kind: 'ok'; detail: string; key?: string }
  /** Não foi possível avaliar com dados confiáveis. */
  | { kind: 'insufficient'; reason: string; key?: string };

export interface RuleDefinition {
  id: string;
  /** Título curto usado em "verificado" e em "não foi possível avaliar". */
  title: string;
  area: RecommendationArea;
  /** Menor nível em que a regra aparece. */
  level: Level;
  /** Objetivos em que a regra é relevante; 'all' = qualquer um. */
  goals: readonly Goal[] | 'all';
  /** Lista vazia = a regra não se aplica a este computador (silencioso). */
  evaluate(ctx: RuleContext): RuleResult[];
}
