import { randomBytes, randomUUID } from 'node:crypto';
import type { PublicUser } from '@shared/auth';
import { fail, ok, type Result } from '@shared/result';
import type { Db } from '../db/database';
import type {
  AuthProvider,
  ChangePasswordData,
  ConfirmPasswordData,
  LoginData,
  RegisterData,
  ResetPasswordData
} from './auth-provider';
import { DEFAULT_PARAMS, hashSecret, verifySecret, type ScryptParams } from './password';
import { generateRecoveryCode, normalizeRecoveryCode } from './recovery-code';
import { AuditLog, toPublicUser, UserRepo, type UserRow } from './user-repo';

const FREE_FAILURES = 5;
const BASE_LOCK_MS = 60_000;
const MAX_LOCK_MS = 30 * 60_000;
const GLOBAL_WINDOW_MS = 60_000;
const GLOBAL_MAX_FAILURES = 15;

const MSG_INVALID_LOGIN = 'E-mail ou senha incorretos.';
const MSG_INVALID_RESET = 'E-mail ou código de recuperação incorretos.';
const MSG_LOCKED = 'Muitas tentativas incorretas. Aguarde antes de tentar de novo.';
const MSG_RATE = 'Muitas tentativas em pouco tempo. Aguarde um instante.';

/** Bloqueio progressivo: 5 falhas livres, depois 1 min, 2 min, 4 min... até 30 min. */
export function lockDurationMs(failures: number): number {
  if (failures < FREE_FAILURES) return 0;
  return Math.min(BASE_LOCK_MS * 2 ** (failures - FREE_FAILURES), MAX_LOCK_MS);
}

export interface LocalAuthOptions {
  params?: ScryptParams;
  now?: () => number;
}

export class LocalAuthProvider implements AuthProvider {
  readonly kind = 'local' as const;

  private readonly users: UserRepo;
  private readonly audit: AuditLog;
  private readonly params: ScryptParams;
  private readonly now: () => number;
  private dummyHash: Promise<string> | null = null;
  private recentFailures: number[] = [];

  constructor(db: Db, options: LocalAuthOptions = {}) {
    this.users = new UserRepo(db);
    this.audit = new AuditLog(db);
    this.params = options.params ?? DEFAULT_PARAMS;
    this.now = options.now ?? Date.now;
  }

  async register(input: RegisterData): Promise<Result<{ user: PublicUser; recoveryCode: string }>> {
    if (this.users.findByEmail(input.email)) {
      return fail('EMAIL_TAKEN', 'Já existe uma conta com esse e-mail.', {
        fields: { email: 'Já existe uma conta com esse e-mail.' }
      });
    }
    const recoveryCode = generateRecoveryCode();
    const [passwordHash, recoveryHash] = await Promise.all([
      hashSecret(input.password, this.params),
      hashSecret(normalizeRecoveryCode(recoveryCode), this.params)
    ]);
    const id = randomUUID();
    const createdAt = this.now();
    try {
      this.users.insert({
        id,
        email: input.email,
        display_name: input.displayName,
        password_hash: passwordHash,
        recovery_hash: recoveryHash,
        created_at: createdAt
      });
    } catch (error) {
      // Corrida entre dois cadastros simultâneos: a restrição UNIQUE do banco decide.
      if (error instanceof Error && /UNIQUE/i.test(error.message)) {
        return fail('EMAIL_TAKEN', 'Já existe uma conta com esse e-mail.', {
          fields: { email: 'Já existe uma conta com esse e-mail.' }
        });
      }
      throw error;
    }
    this.audit.add(id, 'register', createdAt);
    const row = this.users.findById(id);
    if (!row) throw new Error('Conta recém-criada não encontrada.');
    return ok({ user: toPublicUser(row), recoveryCode });
  }

  async login(input: LoginData): Promise<Result<PublicUser>> {
    const throttled = this.globalThrottle();
    if (throttled) return throttled;

    const row = this.users.findByEmail(input.email);
    if (!row) {
      await verifySecret(input.password, await this.getDummyHash(), this.params); // equaliza o tempo de resposta
      this.noteGlobalFailure();
      return fail('AUTH_INVALID', MSG_INVALID_LOGIN);
    }
    const locked = this.lockedResult(row);
    if (locked) return locked;

    const check = await verifySecret(input.password, row.password_hash, this.params);
    if (!check.valid) {
      this.noteGlobalFailure();
      return this.failureResult(row, 'login_failed', MSG_INVALID_LOGIN);
    }
    if (check.needsRehash) this.users.updatePasswordHash(row.id, await hashSecret(input.password, this.params));
    const at = this.now();
    this.users.registerSuccess(row.id, at);
    this.audit.add(row.id, 'login', at);
    const fresh = this.users.findById(row.id);
    return ok(toPublicUser(fresh ?? row));
  }

  async resetPassword(input: ResetPasswordData): Promise<Result<{ recoveryCode: string }>> {
    const throttled = this.globalThrottle();
    if (throttled) return throttled;

    const row = this.users.findByEmail(input.email);
    const code = normalizeRecoveryCode(input.recoveryCode);
    if (!row) {
      await verifySecret(code, await this.getDummyHash(), this.params);
      this.noteGlobalFailure();
      return fail('AUTH_INVALID', MSG_INVALID_RESET);
    }
    const locked = this.lockedResult(row);
    if (locked) return locked;

    const check = await verifySecret(code, row.recovery_hash, this.params);
    if (!check.valid) {
      this.noteGlobalFailure();
      return this.failureResult(row, 'reset_failed', MSG_INVALID_RESET);
    }
    const newRecoveryCode = generateRecoveryCode();
    const [passwordHash, recoveryHash] = await Promise.all([
      hashSecret(input.newPassword, this.params),
      hashSecret(normalizeRecoveryCode(newRecoveryCode), this.params)
    ]);
    this.users.updateCredentials(row.id, passwordHash, recoveryHash);
    this.users.revokeRememberedSessions(row.id); // por segurança, quem estava com a sessão mantida precisa entrar de novo
    this.audit.add(row.id, 'password_reset', this.now());
    return ok({ recoveryCode: newRecoveryCode });
  }

  async changePassword(userId: string, input: ChangePasswordData): Promise<Result<null>> {
    const row = this.users.findById(userId);
    if (!row) return fail('NOT_FOUND', 'Conta não encontrada.');
    const rejected = await this.confirmPassword(row, input.currentPassword, 'change_password_failed');
    if (rejected) return rejected;
    this.users.updatePasswordHash(row.id, await hashSecret(input.newPassword, this.params));
    this.users.revokeRememberedSessions(row.id); // as sessões mantidas (neste e em outros usos do app) deixam de valer
    this.audit.add(row.id, 'password_changed', this.now());
    return ok(null);
  }

  async regenerateRecoveryCode(
    userId: string,
    input: ConfirmPasswordData
  ): Promise<Result<{ recoveryCode: string }>> {
    const row = this.users.findById(userId);
    if (!row) return fail('NOT_FOUND', 'Conta não encontrada.');
    const rejected = await this.confirmPassword(row, input.password, 'recovery_code_failed');
    if (rejected) return rejected;
    const recoveryCode = generateRecoveryCode();
    this.users.updateRecoveryHash(row.id, await hashSecret(normalizeRecoveryCode(recoveryCode), this.params));
    this.audit.add(row.id, 'recovery_code_regenerated', this.now());
    return ok({ recoveryCode });
  }

  async deleteAccount(userId: string, input: ConfirmPasswordData): Promise<Result<null>> {
    const row = this.users.findById(userId);
    if (!row) return fail('NOT_FOUND', 'Conta não encontrada.');
    const rejected = await this.confirmPassword(row, input.password, 'delete_account_failed');
    if (rejected) return rejected;
    this.users.delete(row.id); // user_settings e audit_log saem junto (ON DELETE CASCADE)
    return ok(null);
  }

  getUser(userId: string): PublicUser | null {
    const row = this.users.findById(userId);
    return row ? toPublicUser(row) : null;
  }

  /** Reconfirma a senha de quem já está logado; falhas contam para o bloqueio. */
  private async confirmPassword(row: UserRow, password: string, failureEvent: string): Promise<Result<never> | null> {
    const locked = this.lockedResult(row);
    if (locked) return locked;
    const check = await verifySecret(password, row.password_hash, this.params);
    if (check.valid) return null;
    this.noteGlobalFailure();
    return this.failureResult(row, failureEvent, 'Senha incorreta.', 'password');
  }

  private failureResult(row: UserRow, event: string, message: string, field?: string): Result<never> {
    const now = this.now();
    const { lockedUntil } = this.users.registerFailure(row.id, now, lockDurationMs);
    this.audit.add(row.id, event, now);
    if (lockedUntil !== null) return fail('AUTH_LOCKED', MSG_LOCKED, { retryAfterMs: lockedUntil - now });
    return fail('AUTH_INVALID', message, field ? { fields: { [field]: message } } : {});
  }

  private lockedResult(row: UserRow): Result<never> | null {
    const now = this.now();
    if (row.locked_until !== null && row.locked_until > now) {
      return fail('AUTH_LOCKED', MSG_LOCKED, { retryAfterMs: row.locked_until - now });
    }
    return null;
  }

  /** Freio global contra varredura de e-mails: independe de a conta existir. */
  private globalThrottle(): Result<never> | null {
    const now = this.now();
    this.recentFailures = this.recentFailures.filter((t) => now - t < GLOBAL_WINDOW_MS);
    if (this.recentFailures.length >= GLOBAL_MAX_FAILURES) {
      const oldest = this.recentFailures[0] ?? now;
      return fail('RATE_LIMITED', MSG_RATE, { retryAfterMs: Math.max(1, GLOBAL_WINDOW_MS - (now - oldest)) });
    }
    return null;
  }

  private noteGlobalFailure(): void {
    this.recentFailures.push(this.now());
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= hashSecret(randomBytes(16).toString('hex'), this.params);
    return this.dummyHash;
  }
}
