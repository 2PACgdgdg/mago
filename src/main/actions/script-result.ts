import { z } from 'zod';

/** Formato que todo script de ação devolve na saída padrão (uma linha de JSON). */
export const scriptResultSchema = z.object({
  ok: z.boolean(),
  mode: z.string(),
  dryRun: z.boolean(),
  isElevated: z.boolean().optional(),
  /** Quando ok = false: classe da falha (needs-admin, scheme-changed, unsafe-root, ...). */
  kind: z.string().optional(),
  message: z.string().optional(),
  /** Só no ponto de restauração. */
  created: z.boolean().optional(),
  detail: z.string().nullable().optional(),
  state: z.record(z.string(), z.unknown()).optional(),
  commands: z.array(z.string()).default([])
});

export type ScriptResult = z.infer<typeof scriptResultSchema>;

export function parseScriptResult(json: unknown): ScriptResult | null {
  const parsed = scriptResultSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** Texto em português para as classes de falha conhecidas; o resto usa a mensagem do próprio script. */
const FAILURE_TEXT: Record<string, string> = {
  'needs-admin': 'Esta alteração exige privilégios de administrador.',
  'scheme-changed': 'O plano de energia ativo mudou desde a leitura; nada foi alterado.',
  'scheme-missing': 'O plano de energia que foi alterado não existe mais.',
  'unsafe-root': 'A pasta temporária não passou nas verificações de segurança; nada foi apagado.',
  'unsupported-os': 'Pontos de restauração só existem nas edições de cliente do Windows (10 e 11).',
  'no-active-scheme': 'Não foi possível identificar o plano de energia ativo.'
};

export function failureText(result: ScriptResult): string {
  return (result.kind ? FAILURE_TEXT[result.kind] : undefined) ?? result.message ?? 'A operação falhou sem detalhes.';
}
