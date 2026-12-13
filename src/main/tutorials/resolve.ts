import type { RecommendationPlan, SourceRef } from '@shared/recommendations';
import type { ScanResult } from '@shared/scan';
import {
  TUTORIAL_AREA_ORDER,
  type RelatedRecommendation,
  type ResolvedNote,
  type ResolvedStep,
  type ResolvedTutorial,
  type ResolvedVariant,
  type TutorialList,
  type TutorialSummary
} from '@shared/tutorials';
import { cpuVendorOf, discreteGpus, gpuVendorOf, stringOf } from '../engine/helpers';
import { SOURCES } from '../engine/sources';
import { TUTORIALS } from './catalog';
import type { BoardVendor, NoteDef, StepDef, TutorialDef, VariantDef, VariantWhen } from './types';

const VENDOR_LABEL: Record<BoardVendor, string> = { asus: 'ASUS', msi: 'MSI', gigabyte: 'Gigabyte', asrock: 'ASRock' };

/** Fabricante da placa-mãe, a partir do nome lido do Windows. */
export function boardVendorOf(scan: ScanResult | null): BoardVendor | 'other' | null {
  if (!scan) return null;
  const maker = stringOf(scan.board.manufacturer);
  if (!maker) return null;
  if (/asus/i.test(maker)) return 'asus';
  if (/micro-?star|\bmsi\b/i.test(maker)) return 'msi';
  if (/gigabyte/i.test(maker)) return 'gigabyte';
  if (/asrock/i.test(maker)) return 'asrock';
  return 'other';
}

/** Fabricantes de placa-mãe para os quais existe ao menos uma variante própria (de qualquer tutorial). */
export const VENDORS_WITH_STEPS: ReadonlySet<BoardVendor> = new Set(TUTORIALS.flatMap((t) => t.variants.flatMap((v) => v.when?.board ?? [])));

export function matchesWhen(when: VariantWhen, scan: ScanResult): boolean {
  if (when.board) {
    const vendor = boardVendorOf(scan);
    if (vendor === null || vendor === 'other' || !when.board.includes(vendor)) return false;
  }
  if (when.cpu && cpuVendorOf(scan) !== when.cpu) return false;
  if (when.gpu && !scan.gpus.some((g) => gpuVendorOf(g) === when.gpu)) return false;
  if (when.dgpu && !discreteGpus(scan).some((g) => gpuVendorOf(g) === when.dgpu)) return false;
  return true;
}

export const specificity = (when: VariantWhen | undefined): number => (when ? Object.values(when).filter((v) => v !== undefined).length : 0);

function describeWhen(when: VariantWhen): string {
  const parts: string[] = [];
  if (when.board) parts.push(`placa-mãe ${when.board.map((b) => VENDOR_LABEL[b]).join('/')}`);
  if (when.cpu) parts.push(`processador ${when.cpu}`);
  if (when.gpu) parts.push(`placa de vídeo ${when.gpu}`);
  if (when.dgpu) parts.push(`placa de vídeo dedicada ${when.dgpu}`);
  return parts.join(' e ');
}

const source = (id: string): SourceRef => {
  const found = (SOURCES as Record<string, SourceRef>)[id];
  if (!found) throw new Error(`Fonte desconhecida no tutorial: ${id}`);
  return found;
};

const resolveStep = (s: StepDef): ResolvedStep => ({ text: s.text, source: source(s.source), ui: [...(s.ui ?? [])] });
const resolveNote = (n: NoteDef): ResolvedNote => ({ kind: n.kind, text: n.text, source: n.source === null ? null : source(n.source) });

function resolveVariant(v: VariantDef, primary: boolean, matchedBy: string | null): ResolvedVariant {
  return {
    id: v.id,
    label: v.label,
    primary,
    matchedBy,
    steps: v.steps.map(resolveStep),
    verify: (v.verify ?? []).map(resolveStep),
    undo: (v.undo ?? []).map(resolveStep),
    notes: (v.notes ?? []).map(resolveNote)
  };
}

/**
 * Escolhe quais variantes aparecem e quais são as principais para este computador.
 *  - sem análise: todas aparecem como principais (não dá para saber qual vale);
 *  - "alternatives": todas são métodos válidos e aparecem como principais;
 *  - "pick-best": entre as que batem, as mais específicas são as principais, as demais batidas ficam recolhidas, e as que
 *    não batem (outro fabricante, outro processador) não aparecem. Se nenhuma bater, valem as variantes sem condição.
 */
function pickVariants(def: TutorialDef, scan: ScanResult | null): ResolvedVariant[] {
  if (scan === null || def.mode === 'alternatives') {
    return def.variants.map((v) => resolveVariant(v, true, null));
  }
  const matched = def.variants.filter((v) => v.when && matchesWhen(v.when, scan));
  const generic = def.variants.filter((v) => !v.when);
  const best = matched.length > 0 ? Math.max(...matched.map((v) => specificity(v.when))) : 0;
  const primaryIds = new Set(matched.length > 0 ? matched.filter((v) => specificity(v.when) === best).map((v) => v.id) : generic.map((v) => v.id));

  const shown = def.variants.filter((v) => (v.when ? matched.includes(v) : true));
  const out = shown.map((v) => resolveVariant(v, primaryIds.has(v.id), v.when ? describeWhen(v.when) : null));
  // Nada bateu e nada é genérico: mostra tudo como principal, em vez de uma tela vazia.
  return out.length > 0 && out.some((v) => v.primary) ? out : def.variants.map((v) => resolveVariant(v, true, null));
}

function relatedTo(plan: RecommendationPlan | null, tutorialId: string): RelatedRecommendation[] {
  if (!plan) return [];
  return plan.recommendations.filter((r) => r.manual?.tutorialId === tutorialId).map((r) => ({ id: r.id, title: r.title }));
}

export function boardLabel(scan: ScanResult | null): string | null {
  if (!scan) return null;
  const maker = stringOf(scan.board.manufacturer);
  const model = stringOf(scan.board.model);
  return maker || model ? [maker, model].filter(Boolean).join(' ') : null;
}

export function resolveTutorial(def: TutorialDef, scan: ScanResult | null, plan: RecommendationPlan | null): ResolvedTutorial {
  const vendor = boardVendorOf(scan);
  return {
    id: def.id,
    title: def.title,
    area: def.area,
    summary: def.summary,
    settingsPage: def.settingsPage ?? null,
    computer: {
      hasScan: scan !== null,
      board: boardLabel(scan),
      boardVendor: vendor === null ? null : vendor === 'other' ? (stringOf(scan!.board.manufacturer) ?? null) : VENDOR_LABEL[vendor],
      boardVendorHasSteps: vendor !== null && vendor !== 'other' && VENDORS_WITH_STEPS.has(vendor)
    },
    context: scan && def.context ? def.context(scan) : [],
    variants: pickVariants(def, scan),
    relatedRecommendations: relatedTo(plan, def.id)
  };
}

export function listTutorials(scan: ScanResult | null, plan: RecommendationPlan | null): TutorialList {
  const summaries: TutorialSummary[] = TUTORIALS.map((t) => {
    const related = relatedTo(plan, t.id);
    return { id: t.id, title: t.title, area: t.area, summary: t.summary, relevant: related.length > 0, relatedRecommendations: related };
  });
  summaries.sort(
    (a, b) =>
      Number(b.relevant) - Number(a.relevant) ||
      TUTORIAL_AREA_ORDER.indexOf(a.area) - TUTORIAL_AREA_ORDER.indexOf(b.area) ||
      a.title.localeCompare(b.title, 'pt-BR')
  );
  return { hasScan: scan !== null, boardLabel: boardLabel(scan), tutorials: summaries };
}
