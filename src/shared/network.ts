import { z } from 'zod';

/**
 * Consulta à internet (Fase 9). Por padrão o Mago NÃO faz nenhuma conexão. Só depois que a pessoa liga a chave, o processo
 * principal (nunca a interface) pode consultar os endereços oficiais listados em `allowed`, e nenhum dado dela é enviado.
 */
export interface NetworkAllowedEndpoint {
  host: string;
  /** Caminho consultado (fixo no código). */
  path: string;
  /** Para que o Mago consulta este endereço. */
  purpose: string;
}

/** Uma ferramenta da Microsoft que o Mago pode acionar (Fase 10). Quem se conecta é a ferramenta, não o Mago. */
export interface NetworkToolInfo {
  id: 'winget' | 'winget-upgrade' | 'windows-update';
  name: string;
  command: string;
  whatItDoes: string;
  contacts: string;
}

export interface NetworkToolsState {
  enabled: boolean;
  /** Quando a permissão foi ligada (ms), ou null se está desligada. */
  since: number | null;
  tools: NetworkToolInfo[];
}

export interface NetworkState {
  /** Permissão para o Mago ler as fontes oficiais de notas dos jogos (Fase 9). */
  enabled: boolean;
  /** Quando a chave foi ligada (ms desde 1970), ou null se está desligada. */
  since: number | null;
  /** Os únicos endereços a que o Mago pode se conectar quando a chave está ligada. */
  allowed: NetworkAllowedEndpoint[];
  /** Permissão, separada, para o Mago acionar o winget e o Windows Update (Fase 10). */
  tools: NetworkToolsState;
}

/** Uma consulta que o Mago fez (ou recusou fazer). Fica só na memória, nesta sessão do app. */
export interface NetworkLogEntry {
  at: number;
  /** "http": pedido do cliente oficial do Mago. "tool": chamada a uma ferramenta da Microsoft (winget, Windows Update). */
  kind: 'http' | 'tool';
  /** O endereço (http) ou o comando/operação (tool). */
  url: string;
  outcome: 'ok' | 'error' | 'blocked';
  status: number | null;
  bytes: number | null;
  error: string | null;
}

export const networkSetSchema = z
  .object({ enabled: z.boolean().optional(), tools: z.boolean().optional() })
  .refine((v) => v.enabled !== undefined || v.tools !== undefined, { message: 'Informe o que ligar ou desligar.' });
export type NetworkSetRequest = z.infer<typeof networkSetSchema>;
