import type { EvidenceItem } from '@shared/recommendations';
import type { ScanResult } from '@shared/scan';
import type { SettingsPageId } from '@shared/settings-pages';
import type { TutorialArea } from '@shared/tutorials';
import type { SourceId } from '../engine/sources';

/** Fabricantes de placa-mãe reconhecidos pelo nome lido do computador. */
export type BoardVendor = 'asus' | 'msi' | 'gigabyte' | 'asrock';

/**
 * Quando uma variante vale para um computador. Todas as chaves informadas precisam bater.
 * `dgpu` = placa de vídeo dedicada; `gpu` = qualquer placa de vídeo (inclusive a integrada).
 */
export interface VariantWhen {
  board?: readonly BoardVendor[];
  cpu?: 'AMD' | 'Intel';
  gpu?: 'NVIDIA' | 'AMD' | 'Intel';
  dgpu?: 'NVIDIA' | 'AMD' | 'Intel';
}

export interface StepDef {
  text: string;
  /** Página oficial em que o passo se apoia. Obrigatória em todo passo. */
  source: SourceId;
  /** Nomes de menu, botão ou opção exatamente como a fonte os escreve. Conferidos contra a página. */
  ui?: readonly string[];
}

export interface NoteDef {
  kind: 'warning' | 'info';
  text: string;
  /** null = observação do próprio Mago (aparece rotulada como tal). */
  source: SourceId | null;
}

export interface VariantDef {
  id: string;
  label: string;
  when?: VariantWhen;
  steps: readonly StepDef[];
  verify?: readonly StepDef[];
  undo?: readonly StepDef[];
  notes?: readonly NoteDef[];
}

export interface TutorialDef {
  id: string;
  title: string;
  area: TutorialArea;
  summary: string;
  /**
   * pick-best: mostra como principal a variante mais específica para este computador (as outras recolhidas).
   * alternatives: as variantes são métodos diferentes para o mesmo fim e todas aparecem.
   */
  mode: 'pick-best' | 'alternatives';
  variants: readonly VariantDef[];
  /** Página das Configurações do Windows (da lista fixa do Mago) que o ▶ "Abrir no Windows" abre; só para o que a Microsoft documenta. */
  settingsPage?: SettingsPageId;
  /** Dados lidos deste computador que ajudam a seguir o passo a passo. */
  context?: (scan: ScanResult) => EvidenceItem[];
}

export const step = (source: SourceId, text: string, ui: readonly string[] = []): StepDef => ({ source, text, ui });
export const note = (kind: NoteDef['kind'], source: SourceId, text: string): NoteDef => ({ kind, source, text });
/** Observação do próprio Mago: não vem de uma página oficial e é exibida como tal. */
export const mago = (kind: NoteDef['kind'], text: string): NoteDef => ({ kind, source: null, text });
