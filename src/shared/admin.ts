import { z } from 'zod';

/**
 * Acesso de administrador (o dono do Mago). Libera a receita EXATA do Mago Tweaks no Modo Extremo e os ajustes
 * que o Mago não aplica em outros PCs (tirar o antivírus, desligar o UAC e as proteções do processador, travar a GPU).
 *
 * O usuário e a senha de administrador NÃO são criados pelo app: o dono os define uma vez com `npm run admin:definir`,
 * que grava só o hash (scrypt) e o build embute. Sem isso, nenhuma conta vira administradora. Quem tem a senha digita
 * usuário e senha em Configurações, e a SUA conta (neste PC) passa a ser administradora até você desligar.
 */
export interface AdminStatus {
  /** Esta versão do app tem um acesso de administrador definido pelo dono? */
  configured: boolean;
  /** A conta atual é administradora neste PC? */
  active: boolean;
  /** Quando foi liberado nesta conta. */
  since: number | null;
}

export const ADMIN_USER_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export const adminUnlockSchema = z.object({
  user: z
    .string({ error: 'Informe o usuário de administrador.' })
    .trim()
    .toLowerCase()
    .min(1, { error: 'Informe o usuário de administrador.' })
    .max(64, { error: 'Usuário inválido.' }),
  password: z.string({ error: 'Informe a senha.' }).min(1, { error: 'Informe a senha.' }).max(128, { error: 'Senha inválida.' })
});
export type AdminUnlockInput = z.input<typeof adminUnlockSchema>;
