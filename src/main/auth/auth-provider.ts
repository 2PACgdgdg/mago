import type { z } from 'zod';
import type {
  changePasswordSchema,
  confirmPasswordSchema,
  loginSchema,
  PublicUser,
  registerSchema,
  resetPasswordSchema
} from '@shared/auth';
import type { Result } from '@shared/result';

export type RegisterData = z.output<typeof registerSchema>;
/** O provedor só precisa do e-mail e da senha: "manter conectado" é decisão do processo principal, não da autenticação. */
export type LoginData = Pick<z.output<typeof loginSchema>, 'email' | 'password'>;
export type ResetPasswordData = z.output<typeof resetPasswordSchema>;
export type ChangePasswordData = z.output<typeof changePasswordSchema>;
export type ConfirmPasswordData = z.output<typeof confirmPasswordSchema>;

/**
 * Fronteira de autenticação. Hoje só existe a implementação local (SQLite no
 * próprio PC). Um provedor de nuvem futuro implementa esta mesma interface, sem
 * mudar a interface do usuário nem o restante do processo principal.
 */
export interface AuthProvider {
  readonly kind: 'local';
  register(input: RegisterData): Promise<Result<{ user: PublicUser; recoveryCode: string }>>;
  login(input: LoginData): Promise<Result<PublicUser>>;
  resetPassword(input: ResetPasswordData): Promise<Result<{ recoveryCode: string }>>;
  changePassword(userId: string, input: ChangePasswordData): Promise<Result<null>>;
  /** Gera um novo código de recuperação (o anterior deixa de valer). */
  regenerateRecoveryCode(userId: string, input: ConfirmPasswordData): Promise<Result<{ recoveryCode: string }>>;
  deleteAccount(userId: string, input: ConfirmPasswordData): Promise<Result<null>>;
  getUser(userId: string): PublicUser | null;
}
