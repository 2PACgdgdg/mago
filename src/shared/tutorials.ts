/**
 * Tutoriais (Fase 5): passo a passo para o que o Mago não aplica sozinho.
 *
 * Regra central: NUNCA inventar caminho de menu, comando ou valor. Todo passo cita uma página oficial; nomes de menu,
 * botão e opção ficam em `ui`, exatamente como a fonte os escreve, e `npm run check-sources` confere que cada um aparece
 * de fato na página citada. O que não vem de uma fonte aparece como "observação do Mago", rotulada como tal.
 */
import { z } from 'zod';
import type { EvidenceItem, SourceRef } from './recommendations';
import type { SettingsPageId } from './settings-pages';

export type TutorialArea = 'windows' | 'drivers' | 'gpu' | 'bios';

export const TUTORIAL_AREA_LABEL: Record<TutorialArea, string> = {
  windows: 'Windows',
  drivers: 'Drivers e utilitários',
  gpu: 'Painéis e jogos (placa de vídeo)',
  bios: 'BIOS/UEFI'
};

export const TUTORIAL_AREA_ORDER: readonly TutorialArea[] = ['windows', 'drivers', 'gpu', 'bios'];

export interface ResolvedStep {
  text: string;
  source: SourceRef;
  /** Nomes de menu, botão ou opção como a fonte oficial os escreve (em inglês, quando a fonte é em inglês). */
  ui: string[];
}

export interface ResolvedNote {
  kind: 'warning' | 'info';
  text: string;
  /** null = observação do próprio Mago, que NÃO vem de uma página oficial. */
  source: SourceRef | null;
}

export interface ResolvedVariant {
  id: string;
  label: string;
  /** Principal para este computador. As demais ficam recolhidas como "passo a passo geral". */
  primary: boolean;
  /** Por que esta variante foi escolhida para este computador (ex.: "placa-mãe ASUS"); null se vale para qualquer um. */
  matchedBy: string | null;
  steps: ResolvedStep[];
  verify: ResolvedStep[];
  undo: ResolvedStep[];
  notes: ResolvedNote[];
}

export interface RelatedRecommendation {
  id: string;
  title: string;
}

export interface ResolvedTutorial {
  id: string;
  title: string;
  area: TutorialArea;
  summary: string;
  /** Página das Configurações do Windows que o ▶ "Abrir no Windows" abre, ou null. */
  settingsPage: SettingsPageId | null;
  computer: {
    hasScan: boolean;
    /** Ex.: "ASUSTeK COMPUTER INC. TUF GAMING B650M-E WIFI". */
    board: string | null;
    boardVendor: string | null;
    /** O Mago tem passo a passo próprio do fabricante desta placa? (só se a página oficial foi lida por inteiro). */
    boardVendorHasSteps: boolean;
  };
  /** O que o Mago leu deste computador e ajuda no passo a passo, com o selo de confiança. */
  context: EvidenceItem[];
  variants: ResolvedVariant[];
  relatedRecommendations: RelatedRecommendation[];
}

export interface TutorialSummary {
  id: string;
  title: string;
  area: TutorialArea;
  summary: string;
  /** Aparece em uma recomendação do plano atual deste computador. */
  relevant: boolean;
  relatedRecommendations: RelatedRecommendation[];
}

export interface TutorialList {
  hasScan: boolean;
  boardLabel: string | null;
  tutorials: TutorialSummary[];
}

export const tutorialIdSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/, 'Identificador inválido.').max(60)
});
