import { activeGoals, GAME_BY_ID, profileLabel, purposeOf } from '@shared/games';
import {
  LEVEL_ORDER,
  type CheckedItem,
  type Goal,
  type Level,
  type Limitation,
  type NotApplicableItem,
  type Preferences,
  type Recommendation,
  type RecommendationPlan
} from '@shared/recommendations';
import { SCAN_SCHEMA, type ScanResult } from '@shared/scan';
import { isExecutableAction } from '../actions/catalog';
import { applyGameOverlay, buildGameCompatibility } from './games';
import { RULES } from './rules';
import { SOURCES } from './sources';
import type { RuleDefinition } from './types';

/** Por que um plano não pôde ser montado. A interface mostra a mensagem e oferece uma nova análise. */
export class PlanError extends Error {
  constructor(
    readonly kind: 'no-scan' | 'stale-scan',
    message: string
  ) {
    super(message);
    this.name = 'PlanError';
  }
}

const CATEGORY_ORDER = { automatic: 0, manual: 1, 'not-recommended': 2 } as const;
const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

/** A regra vale se alguma lista de objetivos dela cruza com os objetivos ativos do perfil. */
function appliesToGoals(rule: RuleDefinition, active: readonly Goal[]): boolean {
  return rule.goals === 'all' || rule.goals.some((g) => active.includes(g));
}

/**
 * Avalia as regras sobre uma análise, para um objetivo e um nível.
 * É uma função pura: mesma entrada, mesma saída (o relógio vem de `scan.finishedAt`).
 *
 *  - regras de objetivo irrelevante são ignoradas em silêncio;
 *  - recomendações de nível acima do escolhido não somem: viram "hiddenByLevel", para a pessoa saber que existem;
 *  - o que não pôde ser avaliado por falta de dados confiáveis vira "limitação", nunca um palpite;
 *  - o que foi verificado e está bem vira "checked".
 */
export function buildPlan(
  scan: ScanResult | null,
  prefs: Preferences,
  rules: readonly RuleDefinition[] = RULES,
  generatedAt = Date.now()
): RecommendationPlan {
  if (!scan) throw new PlanError('no-scan', 'Ainda não há uma análise do computador. Faça uma análise para gerar recomendações.');
  if ((scan.schema ?? 1) < SCAN_SCHEMA) {
    throw new PlanError(
      'stale-scan',
      'A última análise foi feita por uma versão anterior e não tem todos os dados que as recomendações usam. Faça uma nova análise.'
    );
  }

  const recommendations: Recommendation[] = [];
  const hiddenByLevel: RecommendationPlan['hiddenByLevel'] = [];
  const checked: CheckedItem[] = [];
  const limitations: Limitation[] = [];
  const notApplicable: NotApplicableItem[] = [];
  const visible = LEVEL_ORDER[prefs.level];
  // O jogo só vale no perfil Jogos; nos outros perfis ele fica guardado, mas não influencia nada.
  const purpose = purposeOf(prefs.goal);
  const game = purpose === 'gaming' ? prefs.game : null;
  const active = activeGoals(prefs.goal, game);

  for (const rule of rules) {
    if (!appliesToGoals(rule, active)) continue;
    const withinLevel = LEVEL_ORDER[rule.level] <= visible;

    for (const result of rule.evaluate({ scan, goal: prefs.goal, game })) {
      const id = result.key ? `${rule.id}:${result.key}` : rule.id;

      if (result.kind === 'recommend') {
        const { sources, ...rest } = result.draft;
        const recommendation: Recommendation = {
          ...rest,
          id,
          ruleId: rule.id,
          level: rule.level,
          area: rule.area,
          goals: rule.goals === 'all' ? [] : [...rule.goals],
          gameNote: null,
          sources: sources.map((s) => SOURCES[s]),
          // Executável de verdade só se o catálogo fixo de ações (Fase 3) conhece o ID.
          action: rest.action ? { id: rest.action.id, executable: isExecutableAction(rest.action.id) } : null
        };
        // Sobreposição do jogo: acrescenta o que a fonte oficial diz dele e retira o que não vale para ele, dizendo o motivo.
        const overlay = game ? applyGameOverlay(recommendation, game) : { recommendation, notApplicable: null };
        if (overlay.notApplicable && withinLevel) notApplicable.push(overlay.notApplicable);
        if (!overlay.recommendation) continue;
        if (withinLevel) recommendations.push(overlay.recommendation);
        else hiddenByLevel.push({ id, title: overlay.recommendation.title, level: rule.level });
        continue;
      }

      if (!withinLevel) continue;
      if (result.kind === 'ok') checked.push({ ruleId: rule.id, area: rule.area, title: rule.title, detail: result.detail });
      else limitations.push({ ruleId: rule.id, area: rule.area, title: rule.title, reason: result.reason });
    }
  }

  recommendations.sort(
    (a, b) =>
      CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category] ||
      PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
      LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] ||
      a.title.localeCompare(b.title, 'pt-BR')
  );

  return {
    scanId: scan.id,
    scanAt: scan.finishedAt,
    goal: prefs.goal,
    level: prefs.level,
    profile: {
      purpose,
      goal: prefs.goal,
      activeGoals: active,
      game: game ? { id: game, name: GAME_BY_ID[game].name } : null,
      label: profileLabel(prefs.goal, game),
      needsGame: purpose === 'gaming' && game === null
    },
    game: game ? buildGameCompatibility(scan, game) : null,
    generatedAt,
    recommendations,
    hiddenByLevel,
    notApplicable,
    checked,
    limitations
  };
}

