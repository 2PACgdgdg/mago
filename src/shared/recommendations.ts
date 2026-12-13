import { z } from 'zod';
import { GAME_IDS, type GameId, type Purpose } from './games';
import type { Confidence } from './scan';
import type { SettingsPageId } from './settings-pages';

/**
 * Objetivo interno que as regras usam. A pessoa escolhe uma FINALIDADE (Trabalho, Jogos ou Uso geral; ver games.ts) e, em Jogos,
 * um jogo; o motor traduz isso em objetivos. 'competitive' e 'stutter' vêm da prioridade do jogo.
 */
export type Goal = 'gaming-fps' | 'stutter' | 'competitive' | 'general' | 'work';

/** Níveis cumulativos: Intermediário inclui o Básico; Avançado inclui os dois. */
export type Level = 'basic' | 'intermediate' | 'advanced';

export const GOALS: ReadonlyArray<{ id: Goal; title: string; description: string }> = [
  {
    id: 'gaming-fps',
    title: 'Jogos e estabilidade de FPS',
    description: 'Taxa de quadros mais estável e uso eficiente da placa de vídeo em jogos.'
  },
  {
    id: 'stutter',
    title: 'Menos travamentos e quedas de desempenho',
    description: 'Reduzir engasgos e quedas bruscas, em jogos e no uso diário.'
  },
  {
    id: 'competitive',
    title: 'Menor latência em jogos competitivos',
    description: 'Resposta mais rápida entre o clique e a tela, mesmo que custe consumo ou temperatura.'
  },
  {
    id: 'general',
    title: 'Uso geral do Windows',
    description: 'Um Windows leve e equilibrado no dia a dia, sem foco em jogos nem em trabalho.'
  },
  {
    id: 'work',
    title: 'Trabalho',
    description: 'Estudo, escritório e produtividade: prioriza segurança, estabilidade e responsividade do Windows.'
  }
];

export const LEVELS: ReadonlyArray<{ id: Level; title: string; tag: string; description: string }> = [
  {
    id: 'basic',
    title: 'Básica',
    tag: 'Máxima segurança',
    description:
      'Alterações de baixo risco: inicialização, temporários, drivers essenciais e correções de configuração. Nunca desativa recursos essenciais nem a segurança.'
  },
  {
    id: 'intermediate',
    title: 'Intermediária',
    tag: 'Mais profunda',
    description:
      'Tudo da Básica, mais energia, ajustes específicos de CPU e GPU, memória e recomendações para jogos, sempre com verificação de compatibilidade.'
  },
  {
    id: 'advanced',
    title: 'Avançada',
    tag: 'Controle avançado',
    description:
      'Tudo das anteriores, mais configurações mais profundas de drivers e plataforma. Mesmo aqui, o Mago avisa quando algo não é recomendado para o seu hardware. Overclock e undervolt ficam separados (só avaliação e avisos oficiais) e nunca são automáticos.'
  }
];

export const LEVEL_ORDER: Record<Level, number> = { basic: 0, intermediate: 1, advanced: 2 };

/**
 * - automatic: o Mago consegue aplicar com segurança, depois da sua autorização.
 * - manual: você faz; o Mago explica e (quando existir) leva ao tutorial.
 * - not-recommended: incompatível, desnecessária ou com risco desproporcional ao benefício.
 */
export type RecommendationCategory = 'automatic' | 'manual' | 'not-recommended';

export type RecommendationArea =
  | 'sistema'
  | 'seguranca'
  | 'armazenamento'
  | 'inicializacao'
  | 'energia'
  | 'cpu'
  | 'gpu'
  | 'memoria'
  | 'placa-mae'
  | 'input';

/** Dado da análise que motivou a recomendação. */
export interface EvidenceItem {
  label: string;
  value: string;
  confidence: Confidence;
  source: string;
}

/** Verificação de compatibilidade feita antes de recomendar. */
export interface CompatCheck {
  description: string;
  /** unknown = não foi possível confirmar; a recomendação traz isso como limitação. */
  result: 'pass' | 'fail' | 'unknown';
  basis: string;
}

export interface SourceRef {
  id: string;
  title: string;
  publisher: string;
  url: string;
  /** Data (AAAA-MM-DD) em que um humano conferiu que a página sustenta o que o app afirma. */
  verifiedAt: string;
}

export interface RecommendationItem {
  label: string;
  detail: string;
  /** Item que o Mago não propõe mexer (ex.: driver ou software de segurança). */
  protected: boolean;
}

export type Priority = 'high' | 'medium' | 'low';

export interface Recommendation {
  id: string;
  ruleId: string;
  category: RecommendationCategory;
  /** Menor nível em que a recomendação aparece. */
  level: Level;
  area: RecommendationArea;
  priority: Priority;
  title: string;
  /** Componente ou configuração que motivou a recomendação. */
  component: string;

  /* As sete informações exigidas antes de qualquer alteração. */
  what: string;
  why: string;
  benefit: string;
  risks: string;
  restart: 'no' | 'yes' | 'depends';
  reversible: 'yes' | 'partial' | 'no';
  revert: string;

  requiresAdmin: boolean;
  evidence: EvidenceItem[];
  compat: CompatCheck[];
  sources: SourceRef[];
  items: RecommendationItem[];
  /** Ressalvas: o que é dedução, o que não foi possível confirmar. */
  caveats: string[];
  /** Métricas que permitem conferir, depois, se a alteração teve efeito. */
  measure: string[];
  goals: Goal[];
  /** O que vale para o JOGO escolhido (ex.: "o jogo consta na lista oficial de Reflex da NVIDIA"), com a fonte; null = nada específico. */
  gameNote: { text: string; source: SourceRef | null } | null;

  /** Só nas automáticas: a ação do catálogo fixo (`executable` = o catálogo sabe executá-la, na página Execução). */
  action: { id: string; executable: boolean } | null;
  /** Só nas manuais: resumo, o id do tutorial passo a passo (catálogo em src/main/tutorials) e, quando a Microsoft documenta, a página das Configurações do Windows que o Mago abre com o ▶. */
  manual: { summary: string; tutorialId: string | null; settingsPage?: SettingsPageId } | null;
}

/** Verificação que foi feita e não exige nenhuma ação. */
export interface CheckedItem {
  ruleId: string;
  area: RecommendationArea;
  title: string;
  detail: string;
}

/** Regra que não pôde ser avaliada por falta de dados confiáveis. */
export interface Limitation {
  ruleId: string;
  area: RecommendationArea;
  title: string;
  reason: string;
}

/** Algo que o Mago deixou de recomendar PARA ESTE PERFIL, e por quê (nada some em silêncio). */
export interface NotApplicableItem {
  ruleId: string;
  title: string;
  reason: string;
  source: SourceRef | null;
}

/** pass = atende; below-recommended = atende o mínimo, não o recomendado; below-minimum = abaixo do mínimo oficial. */
export type GameCheckStatus = 'pass' | 'below-recommended' | 'below-minimum' | 'unknown' | 'info';

/** Um item do "seu PC × o que a fonte oficial do jogo publica". */
export interface GameCheck {
  id: string;
  label: string;
  /** O que o Mago leu deste computador (com o selo de confiança do dado de origem). */
  yours: string;
  confidence: Confidence;
  /** O que a fonte oficial publica, como ela escreve. */
  official: string;
  status: GameCheckStatus;
  /** Limite ou condição que a fonte informa, ou do próprio dado lido. */
  note: string | null;
  source: SourceRef;
}

export interface GameCompatibility {
  gameId: GameId;
  name: string;
  checks: GameCheck[];
  /** Processadores e placas de vídeo que a fonte oficial lista. O Mago NÃO compara modelos automaticamente. */
  listedHardware: Array<{ label: string; text: string; source: SourceRef }>;
  /** Fatos oficiais sobre o jogo (anti-cheat, tecnologias de latência), cada um com a sua fonte. */
  facts: Array<{ text: string; source: SourceRef }>;
  /** O que o Mago não consegue afirmar sobre este jogo (ex.: fonte oficial ilegível). */
  limits: string[];
}

export interface PlanProfile {
  purpose: Purpose;
  goal: Goal;
  /** Objetivos considerados para decidir quais regras valem. */
  activeGoals: Goal[];
  game: { id: GameId; name: string } | null;
  /** Texto do perfil, ex.: "Jogos: VALORANT". */
  label: string;
  /** Em Jogos, mas nenhum jogo foi escolhido ainda. */
  needsGame: boolean;
}

export interface RecommendationPlan {
  scanId: string;
  scanAt: number;
  goal: Goal;
  level: Level;
  profile: PlanProfile;
  /** Compatibilidade com o jogo escolhido; null fora do perfil Jogos ou sem jogo escolhido. */
  game: GameCompatibility | null;
  generatedAt: number;
  recommendations: Recommendation[];
  /** Recomendações que só aparecem em níveis mais altos que o escolhido. */
  hiddenByLevel: Array<{ id: string; title: string; level: Level }>;
  /** O que não vale para este perfil/jogo, com o motivo (ex.: o jogo não consta na lista oficial do Reflex). */
  notApplicable: NotApplicableItem[];
  checked: CheckedItem[];
  limitations: Limitation[];
}

export interface Preferences {
  goal: Goal;
  level: Level;
  /** Jogo escolhido. Fica guardado mesmo quando o perfil muda, mas só vale em Jogos. */
  game: GameId | null;
}

export const DEFAULT_PREFERENCES: Preferences = { goal: 'general', level: 'basic', game: null };

export const preferencesSchema = z.object({
  goal: z.enum(['gaming-fps', 'stutter', 'competitive', 'general', 'work'], { error: 'Escolha um perfil.' }),
  level: z.enum(['basic', 'intermediate', 'advanced'], { error: 'Escolha um nível.' }),
  game: z.enum(GAME_IDS, { error: 'Escolha um jogo da lista.' }).nullable()
});

export const openExternalSchema = z.object({ url: z.string().min(1).max(2048) });

export const CATEGORY_LABEL: Record<RecommendationCategory, string> = {
  automatic: 'Automáticas',
  manual: 'Manuais',
  'not-recommended': 'Não recomendadas'
};
