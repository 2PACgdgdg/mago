import type { SourceRef } from './recommendations';

/** Cuidados com o PC (Fase 11): o que fazer depois dos ajustes, o que usar com cautela e o que costuma não fazer diferença. */
export type CareCategoryId = 'practices' | 'caution' | 'low-impact';

export interface CareItem {
  id: string;
  title: string;
  /** Por que importa (ou por que merece atenção). */
  why: string;
  /** O que fazer (boas práticas) ou quando pode fazer sentido (as demais categorias). */
  action: string | null;
  actionLabel: string;
  /** O que NÃO vem de página oficial: dito como observação do Mago, para ninguém confundir com uma fonte. */
  mago: string | null;
  /** Páginas oficiais que sustentam o texto (cada frase atribuída a elas é conferida por `npm run check-sources`). */
  sources: SourceRef[];
  /** Atalho para uma página do próprio app. */
  link: { to: string; label: string } | null;
}

export interface CareCategory {
  id: CareCategoryId;
  title: string;
  intro: string;
  items: CareItem[];
}

export interface CareContent {
  categories: CareCategory[];
  /** Vale para a aba inteira: o benefício de qualquer ferramenta depende do computador e do problema. */
  footer: string;
}
