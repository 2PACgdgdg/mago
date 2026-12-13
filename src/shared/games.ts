/**
 * Perfil de uso (Fase 7): a FINALIDADE da otimização (Trabalho, Jogos ou Uso geral) e, em Jogos, qual jogo.
 * O NÍVEL (Básico, Intermediário, Avançado) continua definindo a intensidade e o alcance; a finalidade define o que
 * faz sentido otimizar. Os dois se combinam: o nível nunca libera algo que a finalidade exclui.
 */
import type { Goal } from './recommendations';

export const GAME_IDS = ['valorant', 'fortnite', 'warzone', 'arc-raiders', 'gta-fivem', 'cs2', 'single-player'] as const;
export type GameId = (typeof GAME_IDS)[number];

/**
 * Prioridade adotada pelo Mago para o jogo. É uma classificação do próprio Mago (não vem de uma fonte oficial) e só decide
 * quais famílias de regras entram; os fatos de cada jogo (requisitos, anti-cheat, Reflex) vêm de páginas oficiais.
 */
export type GameFocus = 'latency' | 'smoothness' | 'fidelity';

export const FOCUS_LABEL: Record<GameFocus, string> = {
  latency: 'Prioridade: menor latência',
  smoothness: 'Prioridade: fluidez e estabilidade',
  fidelity: 'Prioridade: qualidade visual e estabilidade'
};

export interface GameInfo {
  id: GameId;
  name: string;
  /** null = não se aplica (jogos de história em geral). */
  publisher: string | null;
  kind: string;
  focus: GameFocus;
  summary: string;
  /**
   * Emblema do Mago para o jogo: monograma e matiz (0-360) próprios. Os logotipos oficiais são marcas registradas dos donos e
   * NÃO são reproduzidos aqui.
   */
  badge: { mark: string; hue: number };
}

export const GAMES: readonly GameInfo[] = [
  {
    id: 'valorant',
    name: 'VALORANT',
    publisher: 'Riot Games',
    kind: 'Tiro tático competitivo',
    focus: 'latency',
    summary: 'Resposta rápida entre o clique e a tela. No Windows 11, a Riot exige TPM 2.0 e Secure Boot.',
    badge: { mark: 'V', hue: 352 }
  },
  {
    id: 'cs2',
    name: 'Counter-Strike 2',
    publisher: 'Valve',
    kind: 'Tiro tático competitivo',
    focus: 'latency',
    summary: 'Menor latência possível. É um dos jogos listados para o AMD Anti-Lag 2 e para o NVIDIA Reflex.',
    badge: { mark: 'CS2', hue: 38 }
  },
  {
    id: 'fortnite',
    name: 'Fortnite',
    publisher: 'Epic Games',
    kind: 'Battle royale',
    focus: 'smoothness',
    summary: 'Fluidez e estabilidade; para torneios no PC a Epic exige recursos de segurança da plataforma.',
    badge: { mark: 'F', hue: 262 }
  },
  {
    id: 'warzone',
    name: 'Call of Duty: Warzone',
    publisher: 'Activision',
    kind: 'Battle royale',
    focus: 'smoothness',
    summary: 'Fluidez em um jogo pesado. A Activision exige TPM 2.0 e Secure Boot para jogar.',
    badge: { mark: 'WZ', hue: 140 }
  },
  {
    id: 'arc-raiders',
    name: 'ARC Raiders',
    publisher: 'Embark Studios',
    kind: 'Tiro de extração',
    focus: 'smoothness',
    summary: 'Fluidez e estabilidade; os requisitos da loja Steam pedem 12 GB de RAM no mínimo.',
    badge: { mark: 'AR', hue: 24 }
  },
  {
    id: 'gta-fivem',
    name: 'GTA V / FiveM',
    publisher: 'Rockstar Games / Cfx.re',
    kind: 'Mundo aberto',
    focus: 'smoothness',
    summary: 'Estabilidade e memória: pela documentação do Cfx.re, o FiveM pede 8 GB de RAM no mínimo e cache extra em disco.',
    badge: { mark: 'GTA', hue: 150 }
  },
  {
    id: 'single-player',
    name: 'Jogos de história e para um jogador',
    publisher: null,
    kind: 'Um jogador',
    focus: 'fidelity',
    summary: 'Qualidade visual e estabilidade. Ajustes de latência para jogos competitivos não entram.',
    badge: { mark: '1P', hue: 200 }
  }
];

export const GAME_BY_ID: Readonly<Record<GameId, GameInfo>> = Object.fromEntries(GAMES.map((g) => [g.id, g])) as Record<GameId, GameInfo>;

/* ───────── Finalidade (perfil) ───────── */
export type Purpose = 'work' | 'gaming' | 'general';

export const PURPOSES: ReadonlyArray<{ id: Purpose; title: string; description: string }> = [
  {
    id: 'work',
    title: 'Trabalho',
    description: 'Estudo, escritório, produtividade e tarefas do dia a dia. Prioriza segurança, estabilidade e um Windows mais responsivo.'
  },
  {
    id: 'gaming',
    title: 'Jogos',
    description: 'Você escolhe o jogo, e as recomendações consideram os requisitos e as tecnologias oficiais dele.'
  },
  {
    id: 'general',
    title: 'Uso geral',
    description: 'Um Windows leve e equilibrado, sem foco em trabalho nem em jogos.'
  }
];

/** Objetivo interno que cada finalidade usa (as regras continuam falando em objetivos). */
export const PURPOSE_GOAL: Record<Purpose, Goal> = { work: 'work', gaming: 'gaming-fps', general: 'general' };

export function purposeOf(goal: Goal): Purpose {
  if (goal === 'work') return 'work';
  if (goal === 'general') return 'general';
  return 'gaming';
}

/** Objetivos que valem para um jogo, conforme a prioridade dele. */
export function gamingGoals(focus: GameFocus | null): Goal[] {
  return focus === 'latency' ? ['competitive', 'gaming-fps', 'stutter'] : ['gaming-fps', 'stutter'];
}

/**
 * Objetivos "ativos" de um perfil: uma regra aparece se alguma lista dela cruza com estes. Trabalho e Uso geral valem só para
 * si mesmos; em Jogos, vale o conjunto do jogo (ou, sem jogo escolhido, o que a pessoa já tinha escolhido antes).
 */
export function activeGoals(goal: Goal, game: GameId | null): Goal[] {
  if (goal === 'work') return ['work'];
  if (goal === 'general') return ['general'];
  const info = game ? GAME_BY_ID[game] : null;
  const base = gamingGoals(info?.focus ?? null);
  return info ? base : [...new Set<Goal>([goal, ...base])];
}

/** Texto curto do perfil, para cabeçalhos e relatórios. */
export function profileLabel(goal: Goal, game: GameId | null): string {
  const purpose = purposeOf(goal);
  if (purpose === 'work') return 'Trabalho';
  if (purpose === 'general') return 'Uso geral';
  return game ? `Jogos: ${GAME_BY_ID[game].name}` : 'Jogos (nenhum jogo escolhido)';
}

/** O que o modo Trabalho nunca faz. Cada linha é conferida por testes automatizados (tests/main/work-mode.test.ts). */
export const WORK_GUARANTEES: readonly string[] = [
  'Não desativa as atualizações do Windows: as atualizações de segurança continuam funcionando.',
  'Não desliga o Microsoft Defender, o firewall nem o controle de contas (UAC). Se algum estiver desligado, o Mago recomenda religar.',
  'Não desativa serviços do Windows nem propõe isso: rede, áudio, impressão e periféricos continuam como estão.',
  'Não fecha programas nem encerra processos sozinho. O que é do Windows, de segurança ou de driver fica fora das listas.',
  'Não altera navegadores, pacotes de escritório, videoconferência nem outros programas de trabalho.',
  'Todo ajuste é explicado, aprovado por você, registrado no histórico e, quando possível, desfeito com um clique.'
];
