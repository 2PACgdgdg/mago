import type { RecommendationDraft } from '../types';

type Required =
  | 'category'
  | 'priority'
  | 'title'
  | 'component'
  | 'what'
  | 'why'
  | 'benefit'
  | 'risks'
  | 'restart'
  | 'reversible'
  | 'revert'
  | 'sources'
  | 'evidence';

/** Preenche os campos opcionais com valores neutros; os obrigatórios o compilador exige. */
export function draft(d: Pick<RecommendationDraft, Required> & Partial<RecommendationDraft>): RecommendationDraft {
  return {
    requiresAdmin: false,
    compat: [],
    items: [],
    caveats: [],
    measure: [],
    action: null,
    manual: null,
    ...d
  };
}

/** Texto padrão para quando um ganho não foi quantificado: o projeto não promete resultados. */
export const NOT_MEASURED =
  'O ganho não é garantido e não foi medido neste computador; ele só será afirmado depois de comparar as medições antes e depois.';
