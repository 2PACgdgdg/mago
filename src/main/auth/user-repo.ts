import type { PublicUser } from '@shared/auth';
import { transaction, type Db } from '../db/database';

export interface UserRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  recovery_hash: string;
  created_at: number;
  last_login_at: number | null;
  failed_attempts: number;
  locked_until: number | null;
}

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at
  };
}

export class UserRepo {
  constructor(private readonly db: Db) {}

  findByEmail(email: string): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
  }

  findById(id: string): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  }

  /** O cadastro já inicia a sessão, então o primeiro "último acesso" é a própria criação. */
  insert(row: Pick<UserRow, 'id' | 'email' | 'display_name' | 'password_hash' | 'recovery_hash' | 'created_at'>): void {
    this.db
      .prepare(
        `INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at, last_login_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(row.id, row.email, row.display_name, row.password_hash, row.recovery_hash, row.created_at, row.created_at);
  }

  /** Incrementa o contador de falhas de forma atômica e devolve o novo valor. */
  registerFailure(
    id: string,
    now: number,
    lockFor: (failures: number) => number
  ): { failures: number; lockedUntil: number | null } {
    return transaction(this.db, () => {
      const row = this.db
        .prepare('UPDATE users SET failed_attempts = failed_attempts + 1 WHERE id = ? RETURNING failed_attempts')
        .get(id) as { failed_attempts: number } | undefined;
      const failures = row?.failed_attempts ?? 0;
      const lockMs = lockFor(failures);
      const lockedUntil = lockMs > 0 ? now + lockMs : null;
      if (lockedUntil !== null) {
        this.db.prepare('UPDATE users SET locked_until = ? WHERE id = ?').run(lockedUntil, id);
      }
      return { failures, lockedUntil };
    });
  }

  registerSuccess(id: string, at: number): void {
    this.db
      .prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?')
      .run(at, id);
  }

  updatePasswordHash(id: string, passwordHash: string): void {
    this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
  }

  updateRecoveryHash(id: string, recoveryHash: string): void {
    this.db.prepare('UPDATE users SET recovery_hash = ? WHERE id = ?').run(recoveryHash, id);
  }

  /** Troca senha e código de recuperação juntos e zera o bloqueio. */
  updateCredentials(id: string, passwordHash: string, recoveryHash: string): void {
    this.db
      .prepare(
        `UPDATE users SET password_hash = ?, recovery_hash = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?`
      )
      .run(passwordHash, recoveryHash, id);
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
  }

  /** Revoga todas as sessões mantidas da conta (troca ou redefinição de senha). */
  revokeRememberedSessions(id: string): void {
    this.db.prepare('DELETE FROM remembered_sessions WHERE user_id = ?').run(id);
  }
}

export class AuditLog {
  constructor(private readonly db: Db) {}

  /** Nunca registre e-mail, senha ou código de recuperação aqui. */
  add(userId: string, event: string, at: number, detail?: string): void {
    this.db
      .prepare('INSERT INTO audit_log (user_id, at, event, detail) VALUES (?, ?, ?, ?)')
      .run(userId, at, event, detail ?? null);
  }

  count(userId: string): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM audit_log WHERE user_id = ?').get(userId) as { n: number };
    return row.n;
  }

  list(userId: string): Array<{ at: number; event: string; detail: string | null }> {
    return this.db
      .prepare('SELECT at, event, detail FROM audit_log WHERE user_id = ? ORDER BY at, id')
      .all(userId) as Array<{ at: number; event: string; detail: string | null }>;
  }
}
