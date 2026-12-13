/**
 * Execução das otimizações (Fase 3): modelo compartilhado entre o processo principal e a interface.
 *
 * Regra central: a interface nunca descreve o que será executado. Ela só envia IDs de recomendações
 * e confirmações; o processo principal reconstrói tudo a partir do plano atual e do catálogo fixo
 * de ações (src/main/actions/catalog.ts).
 */
import { z } from 'zod';
import type { Recommendation } from './recommendations';

/** Ações que o Mago sabe executar. Cada uma corresponde a um script auditável em resources/scripts. */
export const ACTION_IDS = [
  'storage.enable-trim',
  'storage.clean-user-temp',
  'power.set-max-processor-state',
  'power.set-balanced-plan',
  'power.set-high-performance-plan',
  'gaming.enable-game-mode',
  'storage.empty-recycle-bin',
  'services.disable-telemetry',
  'services.disable-fax',
  'services.disable-xbox',
  'input.disable-mouse-acceleration',
  'input.disable-usb-selective-suspend',
  'visual.reduce-effects',
  'personalize.mago-wallpaper'
] as const;
export type ActionId = (typeof ACTION_IDS)[number];

export interface StateItem {
  label: string;
  value: string | number | boolean | null;
  unit?: string;
}

/** Leitura (somente leitura) do estado real do Windows para uma ação. */
export interface ActionCheck {
  /** A condição que motivou a recomendação ainda existe, então a ação faz sentido agora. */
  applicable: boolean;
  /** Em linguagem simples: por que é (ou não é) aplicável. */
  reason: string;
  /** O processo que fez a leitura já tem privilégios de administrador. */
  isElevated: boolean;
  state: StateItem[];
  /** Linhas do que seria feito, mostradas na simulação. */
  preview: string[];
}

export interface ActionInfo {
  id: ActionId;
  title: string;
  requiresAdmin: boolean;
  irreversible: boolean;
  /** O ponto de restauração é obrigatório antes desta ação: a interface o mostra marcado e bloqueado. */
  restorePointRequired: boolean;
  /** Pergunta que a pessoa precisa marcar antes de executar de verdade (ex.: "não uso o Xbox"); null = nenhuma. */
  caution: string | null;
  script: { file: string; sha256: string };
  /** Os comandos que o script executa, exatamente como na simulação. */
  commands: string[];
  /** O que o relatório mede de verdade depois da alteração. */
  measured: string[];
  /** O que a recomendação cita como forma de conferir, mas o Mago não mede sozinho. */
  notMeasured: string[];
}

export interface ExecutionItem {
  recommendation: Recommendation;
  action: ActionInfo;
  /** null se a leitura falhou; nesse caso `checkError` explica. */
  check: ActionCheck | null;
  checkError: string | null;
}

export interface ExecutionPreview {
  generatedAt: number;
  scanId: string;
  items: ExecutionItem[];
  /** Estado de privilégios do app agora: se for false, ações que exigem administrador pedem o UAC. */
  isElevated: boolean | null;
  /** Outra operação (análise ou execução) está em andamento. */
  busy: boolean;
}

/* ───────── Registro de uma execução ───────── */

export type ChangeStatus =
  | 'pending'
  | 'running'
  /** Aplicada e conferida por uma leitura independente. */
  | 'applied'
  /** Não aplicada: a condição não existe mais. */
  | 'skipped'
  /** Simulação: nada foi alterado. */
  | 'simulated'
  /** Você recusou o pedido de administrador do Windows. */
  | 'declined'
  /** Não funcionou (ou a conferência não bateu e a alteração foi desfeita). */
  | 'failed'
  | 'cancelled'
  | 'reverted'
  | 'revert-failed';

export type RunStatus = 'running' | 'completed' | 'partial' | 'failed' | 'cancelled' | 'interrupted';

export interface LogLine {
  at: number;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface ChangeRecord {
  id: string;
  actionId: ActionId;
  recommendationId: string;
  title: string;
  status: ChangeStatus;
  startedAt: number | null;
  finishedAt: number | null;
  /** Frase final em linguagem simples. */
  summary: string;
  before: StateItem[] | null;
  after: StateItem[] | null;
  /** O Mago consegue desfazer (a alteração foi aplicada e há valor anterior guardado). */
  canRevert: boolean;
  /** Nunca pode ser desfeita (ex.: arquivos apagados). */
  irreversible: boolean;
  requiresAdmin: boolean;
  revertedAt: number | null;
  /** Valores anteriores que permitem desfazer. Só o processo principal os usa. */
  undo: Record<string, string | number | null> | null;
  log: LogLine[];
}

export type RestorePointStatus =
  | 'not-requested'
  | 'not-needed'
  | 'simulated'
  | 'created'
  /** Já existe um ponto recente: o Windows só permite um por dia. */
  | 'recent-exists'
  | 'not-created'
  | 'declined'
  | 'failed';

export interface RestorePointOutcome {
  status: RestorePointStatus;
  message: string;
}

export interface RunRecord {
  id: string;
  startedAt: number;
  finishedAt: number | null;
  status: RunStatus;
  /** Simulação: leituras reais, nenhuma alteração. */
  dryRun: boolean;
  goal: string;
  level: string;
  scanId: string;
  restorePoint: RestorePointOutcome;
  changes: ChangeRecord[];
  /** Mensagem geral (ex.: o motivo de uma execução ter parado antes de alterar algo). */
  note: string | null;
}

export interface RunSummary {
  id: string;
  startedAt: number;
  finishedAt: number | null;
  status: RunStatus;
  dryRun: boolean;
  titles: string[];
  counts: Partial<Record<ChangeStatus, number>>;
}

/* ───────── Validação dos pedidos da interface ───────── */

const recommendationId = z.string().min(1).max(120).regex(/^[A-Za-z0-9._:-]+$/, 'Identificador inválido.');
const uuid = z.string().regex(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, 'Identificador inválido.');

export const startExecutionSchema = z.object({
  items: z
    .array(
      z.object({
        recommendationId,
        /** Só tem efeito nas ações irreversíveis, que exigem uma confirmação própria. */
        confirmIrreversible: z.boolean(),
        /** Só tem efeito nas ações com uma pergunta de cautela (ActionInfo.caution): a pessoa marcou que leu e concorda. */
        confirmCaution: z.boolean().default(false)
      })
    )
    .min(1, 'Aprove ao menos uma alteração.')
    .max(20),
  restorePoint: z.boolean(),
  dryRun: z.boolean()
});
export type StartExecutionInput = z.infer<typeof startExecutionSchema>;

export const runIdSchema = z.object({ runId: uuid });
export const changeIdSchema = z.object({ runId: uuid, changeId: uuid });
export const scriptSourceSchema = z.object({ actionId: z.enum(ACTION_IDS) });

export interface ScriptSource {
  file: string;
  sha256: string;
  source: string;
}

/* ───────── Rótulos ───────── */

export const CHANGE_STATUS_LABEL: Record<ChangeStatus, string> = {
  pending: 'Na fila',
  running: 'Em andamento',
  applied: 'Aplicada e conferida',
  skipped: 'Não era mais necessária',
  simulated: 'Simulada (nada foi alterado)',
  declined: 'Você recusou a permissão',
  failed: 'Não foi aplicada',
  cancelled: 'Cancelada antes de começar',
  reverted: 'Desfeita',
  'revert-failed': 'Não foi possível desfazer'
};

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  running: 'Em andamento',
  completed: 'Concluída',
  partial: 'Concluída em parte',
  failed: 'Não concluída',
  cancelled: 'Cancelada',
  interrupted: 'Interrompida'
};

export const RESTORE_POINT_LABEL: Record<RestorePointStatus, string> = {
  'not-requested': 'Não solicitado',
  'not-needed': 'Não necessário',
  simulated: 'Simulado',
  created: 'Criado',
  'recent-exists': 'Já existia um recente',
  'not-created': 'Não foi criado',
  declined: 'Permissão recusada',
  failed: 'Falhou'
};
