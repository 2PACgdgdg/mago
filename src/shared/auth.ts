import { z } from 'zod';

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** Senhas comuns com 10+ caracteres que o comprimento mínimo sozinho não barra. */
const COMMON_PASSWORDS = new Set([
  '1234567890',
  '0123456789',
  '12345678910',
  '1234567891',
  'qwertyuiop',
  'qwertyuiop123',
  'abcdefghij',
  'password123',
  'password1234',
  'password12345',
  'senha12345',
  'senha123456',
  'senha1234567',
  'minhasenha',
  'minhasenha123',
  'iloveyou123',
  'brasil12345',
  'administrador',
  'passw0rd123'
]);

/** Devolve a mensagem de erro da política de senha, ou null se a senha é aceitável. */
export function checkPasswordPolicy(password: string, email?: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use pelo menos ${PASSWORD_MIN} caracteres.`;
  if (password.length > PASSWORD_MAX) return `Use no máximo ${PASSWORD_MAX} caracteres.`;
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return 'Essa senha é muito comum. Escolha outra.';
  if (new Set(password).size < 5) return 'Use mais variedade de caracteres.';
  const local = email?.split('@')[0]?.toLowerCase();
  if (local && local.length >= 4 && password.toLowerCase().includes(local)) {
    return 'A senha não deve conter o seu e-mail.';
  }
  return null;
}

/**
 * Estimativa grosseira da força de uma senha, só para o indicador visual do cadastro.
 * A decisão de aceitar ou não a senha é sempre de `checkPasswordPolicy`.
 */
export function estimatePasswordStrength(password: string): 0 | 1 | 2 | 3 {
  if (password.length < PASSWORD_MIN) return 0;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (password.length >= 16 && classes >= 3) return 3;
  if (password.length >= 12 && classes >= 2) return 2;
  return 1;
}

export const emailSchema = z
  .string({ error: 'Informe o e-mail.' })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: 'Informe um e-mail válido.' }).max(254, { error: 'E-mail longo demais.' }));

export const displayNameSchema = z
  .string({ error: 'Informe o seu nome.' })
  .trim()
  .min(2, { error: 'Use pelo menos 2 caracteres.' })
  .max(60, { error: 'Use no máximo 60 caracteres.' });

export const newPasswordSchema = z
  .string({ error: 'Informe a senha.' })
  .min(PASSWORD_MIN, { error: `Use pelo menos ${PASSWORD_MIN} caracteres.` })
  .max(PASSWORD_MAX, { error: `Use no máximo ${PASSWORD_MAX} caracteres.` });

/** Senha existente (login): sem política, só limites para não alimentar o hash com lixo. */
const existingPasswordSchema = z
  .string({ error: 'Informe a senha.' })
  .min(1, { error: 'Informe a senha.' })
  .max(PASSWORD_MAX, { error: 'Senha inválida.' });

export const recoveryCodeSchema = z
  .string({ error: 'Informe o código de recuperação.' })
  .min(1, { error: 'Informe o código de recuperação.' })
  .max(64, { error: 'Código de recuperação inválido.' });

export const registerSchema = z
  .object({ email: emailSchema, displayName: displayNameSchema, password: newPasswordSchema })
  .superRefine((value, ctx) => {
    const problem = checkPasswordPolicy(value.password, value.email);
    if (problem) ctx.addIssue({ code: 'custom', path: ['password'], message: problem });
  });

/** `rememberMe`: "Manter-me conectado". Sem a opção, a sessão vale só enquanto o app está aberto. */
export const loginSchema = z.object({ email: emailSchema, password: existingPasswordSchema, rememberMe: z.boolean().default(false) });

export const resetPasswordSchema = z
  .object({ email: emailSchema, recoveryCode: recoveryCodeSchema, newPassword: newPasswordSchema })
  .superRefine((value, ctx) => {
    const problem = checkPasswordPolicy(value.newPassword, value.email);
    if (problem) ctx.addIssue({ code: 'custom', path: ['newPassword'], message: problem });
  });

export const changePasswordSchema = z.object({
  currentPassword: existingPasswordSchema,
  newPassword: newPasswordSchema
});

/** Ações sensíveis de quem já está logado pedem a senha de novo. */
export const confirmPasswordSchema = z.object({ password: existingPasswordSchema });

export type RegisterInput = z.input<typeof registerSchema>;
export type LoginInput = z.input<typeof loginSchema>;
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;
export type ConfirmPasswordInput = z.input<typeof confirmPasswordSchema>;

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: number;
  lastLoginAt: number | null;
}

/** O estado da sessão mantida ("Manter-me conectado") neste computador. */
export interface RememberInfo {
  /** O Windows oferece o cofre de credenciais (DPAPI) para guardar o token com segurança? */
  supported: boolean;
  /** Esta conta tem uma sessão mantida válida neste computador? */
  active: boolean;
  since: number | null;
  expiresAt: number | null;
}

/** O resultado de um login: a conta e se a sessão foi mantida (só é true quando a pessoa pediu e deu certo). */
export type LoginResult = PublicUser & { remembered: boolean };
