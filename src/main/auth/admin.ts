import { createHash, timingSafeEqual } from 'node:crypto';
import type { AdminStatus } from '@shared/admin';
import { fail, ok, type Result } from '@shared/result';
import type { Db } from '../db/database';
import { verifySecret, type ScryptParams } from './password';
import { AuditLog } from './user-repo';

/**
 * O que o build embute (scripts/admin-credential.mjs lê `admin-credential.local.json`, gerado por `npm run admin:definir`).
 *  - `user`: SHA-256 (hex) de "mago-admin:" + usuário em minúsculas. O usuário não é segredo, mas assim não fica legível no app.
 *  - `password`: hash scrypt no mesmo formato das senhas das contas ("scrypt$N$r$p$sal$chave").
 */
export interface AdminCredential {
  v: 1;
  user: string;
  password: string;
}

const KEY = 'admin.access';
const FREE_FAILURES = 5;
const BASE_LOCK_MS = 60_000;
const MAX_LOCK_MS = 30 * 60_000;
const MSG_INVALID = 'Usuário ou senha de administrador incorretos.';

export function adminUserHash(user: string): string {
  return createHash('sha256').update(`mago-admin:${user.trim().toLowerCase()}`, 'utf8').digest('hex');
}

/** Identifica a credencial embutida: trocar a senha de administrador (novo build) invalida o acesso já liberado. */
export function credentialFingerprint(cred: AdminCredential): string {
  return createHash('sha256').update(`${cred.user}|${cred.password}`, 'utf8').digest('hex').slice(0, 32);
}

export function isAdminCredential(value: unknown): value is AdminCredential {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return v['v'] === 1 && typeof v['user'] === 'string' && /^[0-9a-f]{64}$/.test(v['user']) && typeof v['password'] === 'string' && v['password'].startsWith('scrypt$');
}

export interface AdminApi {
  status(userId: string): AdminStatus;
  isAdmin(userId: string): boolean;
  unlock(userId: string, input: { user: string; password: string }): Promise<Result<AdminStatus>>;
  lock(userId: string): AdminStatus;
}

/**
 * Libera e confere o acesso de administrador POR CONTA, neste PC (fica em `user_settings`, apagado com a conta).
 * As tentativas erradas contam para um bloqueio progressivo (5 livres, depois 1, 2, 4... até 30 min), como no login.
 * Limite honesto: quem edita o próprio banco local consegue se marcar como administrador no PRÓPRIO PC; isto é um
 * portão de produto (o que o Mago oferece a cada um), não uma barreira de segurança contra o dono da máquina.
 */
export class AdminAccess implements AdminApi {
  private readonly audit: AuditLog;
  private readonly failures = new Map<string, { count: number; lockedUntil: number }>();

  constructor(
    private readonly db: Db,
    private readonly credential: AdminCredential | null,
    private readonly options: { params?: ScryptParams; now?: () => number } = {}
  ) {
    this.audit = new AuditLog(db);
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  status(userId: string): AdminStatus {
    if (!this.credential) return { configured: false, active: false, since: null };
    const saved = this.read(userId);
    const active = saved !== null && saved.fp === credentialFingerprint(this.credential);
    return { configured: true, active, since: active ? saved.at : null };
  }

  isAdmin(userId: string): boolean {
    return this.status(userId).active;
  }

  async unlock(userId: string, input: { user: string; password: string }): Promise<Result<AdminStatus>> {
    if (!this.credential) return fail('NOT_FOUND', 'Esta versão do Mago não tem acesso de administrador definido.');
    const now = this.now();
    const f = this.failures.get(userId);
    if (f && f.lockedUntil > now) return fail('AUTH_LOCKED', 'Muitas tentativas incorretas. Aguarde antes de tentar de novo.', { retryAfterMs: f.lockedUntil - now });

    const want = Buffer.from(this.credential.user, 'hex');
    const got = Buffer.from(adminUserHash(input.user), 'hex');
    const userOk = want.length === got.length && timingSafeEqual(want, got);
    // A senha é sempre conferida (mesmo com o usuário errado), para o tempo de resposta não dizer qual dos dois errou.
    const check = await verifySecret(input.password, this.credential.password, this.options.params);
    if (!userOk || !check.valid) {
      const count = (f?.count ?? 0) + 1;
      const lockMs = count < FREE_FAILURES ? 0 : Math.min(BASE_LOCK_MS * 2 ** (count - FREE_FAILURES), MAX_LOCK_MS);
      this.failures.set(userId, { count, lockedUntil: lockMs ? now + lockMs : 0 });
      this.audit.add(userId, 'admin_unlock_failed', now);
      if (lockMs) return fail('AUTH_LOCKED', 'Muitas tentativas incorretas. Aguarde antes de tentar de novo.', { retryAfterMs: lockMs });
      return fail('AUTH_INVALID', MSG_INVALID);
    }
    this.failures.delete(userId);
    this.db
      .prepare('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value')
      .run(userId, KEY, JSON.stringify({ fp: credentialFingerprint(this.credential), at: now }));
    this.audit.add(userId, 'admin_unlocked', now);
    return ok(this.status(userId));
  }

  lock(userId: string): AdminStatus {
    this.db.prepare('DELETE FROM user_settings WHERE user_id = ? AND key = ?').run(userId, KEY);
    this.audit.add(userId, 'admin_locked', this.now());
    return this.status(userId);
  }

  private read(userId: string): { fp: string; at: number } | null {
    const row = this.db.prepare('SELECT value FROM user_settings WHERE user_id = ? AND key = ?').get(userId, KEY) as { value: string } | undefined;
    if (!row) return null;
    try {
      const parsed = JSON.parse(row.value) as { fp?: unknown; at?: unknown };
      if (typeof parsed.fp === 'string' && typeof parsed.at === 'number') return { fp: parsed.fp, at: parsed.at };
    } catch {
      /* valor ilegível = não liberado */
    }
    return null;
  }
}
