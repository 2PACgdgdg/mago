export type ErrorCode =
  | 'VALIDATION'
  | 'AUTH_REQUIRED'
  | 'AUTH_INVALID'
  | 'AUTH_LOCKED'
  | 'EMAIL_TAKEN'
  | 'RATE_LIMITED'
  | 'FORBIDDEN_SENDER'
  | 'NOT_FOUND'
  | 'BUSY'
  /** A permissão de acionar o winget e o Windows Update está desligada. */
  | 'CONSENT_REQUIRED'
  | 'CANCELLED'
  | 'NO_SCAN'
  | 'STALE_SCAN'
  /** O recurso pertence a um nível de otimização mais alto que o escolhido. */
  | 'LEVEL_REQUIRED'
  /** Só o administrador (dono) pode fazer isto. */
  | 'FORBIDDEN'
  | 'INTERNAL';

export interface AppError {
  code: ErrorCode;
  message: string;
  /** Mensagens por campo, quando o erro é de validação de formulário. */
  fields?: Record<string, string>;
  /** Tempo até uma nova tentativa ser aceita (bloqueio temporário). */
  retryAfterMs?: number;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: AppError };

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

export function fail(
  code: ErrorCode,
  message: string,
  extra: Partial<Pick<AppError, 'fields' | 'retryAfterMs'>> = {}
): Result<never> {
  return { ok: false, error: { code, message, ...extra } };
}
