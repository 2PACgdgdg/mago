/**
 * Overclock e undervolt (Fase 4): SEPARADOS das recomendações e NUNCA automáticos.
 *
 * Decisão estrutural: nada aqui tem `action`, `executable` nem `tutorialId`, e o canal `oc:guide` só lê. O catálogo de
 * ações (src/main/actions/catalog.ts) não contém nenhuma ação desta área, e testes garantem isso. O guia avalia se o
 * hardware é compatível e resume os avisos OFICIAIS dos fabricantes; ele não sugere valores de frequência, tensão ou
 * offset (eles variam de unidade para unidade) e não promete ganho.
 */
import type { CompatCheck, EvidenceItem, SourceRef } from './recommendations';

export type OcVerdict =
  /** O hardware parece compatível com a ferramenta oficial do fabricante. Isso NÃO é uma recomendação. */
  | 'possible'
  /** O fabricante diz que o recurso não se aplica a este hardware (ou o Mago não orienta nesta categoria de equipamento). */
  | 'not-applicable'
  /** A orientação oficial do fabricante para este processador é usar as configurações padrão. */
  | 'not-recommended'
  /** Não dá para confirmar com a fonte catalogada. */
  | 'unknown'
  /** O Mago não tem fonte oficial catalogada para orientar. */
  | 'no-guidance';

export interface OcSection {
  id: 'cpu' | 'memory' | 'gpu';
  title: string;
  /** Componente avaliado, em linguagem simples. */
  component: string;
  verdict: OcVerdict;
  summary: string;
  /** Dados da análise em que a avaliação se baseia, com o selo de confiança. */
  facts: EvidenceItem[];
  checks: CompatCheck[];
  /** Avisos dos fabricantes, cada um com a fonte na lista `sources` da seção. */
  warnings: string[];
  /** Ferramentas oficiais citadas pelo fabricante (só nomes: o Mago não as executa). */
  tools: string[];
  sources: SourceRef[];
}

export interface OverclockGuide {
  scanId: string;
  scanAt: number;
  generatedAt: number;
  sections: OcSection[];
  /** O que o Mago não consegue verificar neste computador. */
  limitations: string[];
}

/** Princípios mostrados no topo da página e conferidos por testes. */
export const OC_PRINCIPLES: readonly string[] = [
  'O Mago nunca aplica overclock nem undervolt. Não existe botão, ação nem execução automática para isso: esta página é só leitura.',
  'O Mago não sugere valores de frequência, de tensão nem de offset. Eles variam de uma unidade de silício para outra, e só testes de estabilidade, com a ferramenta do fabricante, mostram o que é estável.',
  'Esta página avalia se o seu hardware é compatível e resume os avisos oficiais dos fabricantes. Ela não promete ganho de desempenho.',
  'Os fabricantes avisam que esse tipo de ajuste pode anular a garantia. Leia os avisos de cada seção antes de decidir qualquer coisa.'
];

export const OC_VERDICT_LABEL: Record<OcVerdict, string> = {
  possible: 'Compatível (não é uma recomendação)',
  'not-applicable': 'Não se aplica',
  'not-recommended': 'Não recomendado',
  unknown: 'Não confirmado',
  'no-guidance': 'Sem orientação'
};
