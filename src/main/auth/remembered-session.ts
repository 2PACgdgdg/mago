import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { RememberInfo } from '@shared/auth';
import type { Db } from '../db/database';
import { log } from '../log';
import { AuditLog } from './user-repo';

const DAY_MS = 86_400_000;
/** Sem abrir o app por este tempo, a sessão mantida expira e a pessoa volta a entrar com a senha. */
export const REMEMBER_IDLE_MS = 30 * DAY_MS;
/** Limite absoluto, mesmo usando o app todo dia: depois disso a senha é pedida de novo. */
export const REMEMBER_MAX_MS = 90 * DAY_MS;

/** O cofre do Windows (DPAPI, pelo `safeStorage` do Electron): só o mesmo usuário do Windows, neste computador, decifra. */
export interface SecretVault {
  available(): boolean;
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

/** O arquivo que guarda o token cifrado, fora do banco. */
export interface TokenFile {
  read(): Buffer | null;
  write(data: Buffer): void;
  remove(): void;
}

export interface RememberedSessionsApi {
  supported(): boolean;
  /** Cria a sessão mantida para a pessoa que acabou de entrar (substitui a anterior deste computador). */
  remember(userId: string): { ok: true; expiresAt: number } | { ok: false; reason: string };
  /** Lê a sessão mantida ao abrir o app. Devolve a conta, ou null (sem sessão, expirada, adulterada ou revogada). */
  restore(): string | null;
  /** Apaga a sessão mantida deste computador (sair da conta, entrar sem a opção, "esquecer este computador"). */
  forget(): void;
  info(userId: string | null): RememberInfo;
}

const fileSchema = z.object({ v: z.literal(1), id: z.string().min(8).max(64), token: z.string().min(32).max(128) });

interface Row {
  id: string;
  user_id: string;
  token_hash: string;
  created_at: number;
  last_used_at: number;
  expires_at: number;
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/**
 * "Manter-me conectado". O token é aleatório (32 bytes) e só existe cifrado pelo Windows no arquivo; o banco guarda só o SHA-256 dele.
 * A sessão vale por 30 dias sem uso (renovados a cada abertura) e no máximo 90 dias; trocar a senha, redefini-la ou excluir a conta a
 * revoga. Quem copiar a pasta de dados para outro usuário ou computador não consegue decifrar o token.
 */
export class RememberedSessions implements RememberedSessionsApi {
  private readonly audit: AuditLog;

  constructor(
    private readonly db: Db,
    private readonly vault: SecretVault,
    private readonly file: TokenFile,
    private readonly now: () => number = Date.now
  ) {
    this.audit = new AuditLog(db);
  }

  supported(): boolean {
    try {
      return this.vault.available();
    } catch {
      return false;
    }
  }

  remember(userId: string): { ok: true; expiresAt: number } | { ok: false; reason: string } {
    if (!this.supported()) return { ok: false, reason: 'O Windows não ofereceu o cofre de credenciais neste computador.' };
    const now = this.now();
    this.purgeExpired(now);
    const token = randomBytes(32).toString('base64url');
    const id = randomUUID();
    const expiresAt = now + REMEMBER_IDLE_MS;
    try {
      const previous = this.fileContent();
      this.file.write(this.vault.encrypt(JSON.stringify({ v: 1, id, token })));
      this.db
        .prepare('INSERT INTO remembered_sessions (id, user_id, token_hash, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, userId, sha256(token), now, now, expiresAt);
      if (previous) this.db.prepare('DELETE FROM remembered_sessions WHERE id = ?').run(previous.id);
      this.audit.add(userId, 'session_remembered', now);
      return { ok: true, expiresAt };
    } catch (error) {
      log.error('Falha ao guardar a sessão mantida', error);
      this.safeRemoveFile();
      return { ok: false, reason: 'Não foi possível guardar a sessão neste computador.' };
    }
  }

  restore(): string | null {
    try {
      if (!this.supported()) return null;
      const now = this.now();
      this.purgeExpired(now);
      const content = this.fileContent();
      if (!content) return null;
      const row = this.db.prepare('SELECT * FROM remembered_sessions WHERE id = ?').get(content.id) as Row | undefined;
      if (!row) {
        this.safeRemoveFile(); // revogada (senha trocada, conta excluída) ou apagada do banco
        return null;
      }
      const given = Buffer.from(sha256(content.token), 'hex');
      const stored = Buffer.from(row.token_hash, 'hex');
      if (given.length !== stored.length || !timingSafeEqual(given, stored)) {
        // O arquivo diz uma coisa e o banco outra: não é confiável, então some dos dois lugares.
        this.db.prepare('DELETE FROM remembered_sessions WHERE id = ?').run(row.id);
        this.safeRemoveFile();
        this.audit.add(row.user_id, 'session_rejected', now);
        return null;
      }
      const user = this.db.prepare('SELECT id FROM users WHERE id = ?').get(row.user_id) as { id: string } | undefined;
      if (!user) {
        this.db.prepare('DELETE FROM remembered_sessions WHERE id = ?').run(row.id);
        this.safeRemoveFile();
        return null;
      }
      const expiresAt = Math.min(now + REMEMBER_IDLE_MS, row.created_at + REMEMBER_MAX_MS);
      this.db.prepare('UPDATE remembered_sessions SET last_used_at = ?, expires_at = ? WHERE id = ?').run(now, expiresAt, row.id);
      this.audit.add(row.user_id, 'session_restored', now);
      return row.user_id;
    } catch (error) {
      log.warn(`Não foi possível restaurar a sessão mantida: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  forget(): void {
    try {
      const content = this.fileContent();
      if (content) {
        const row = this.db.prepare('SELECT user_id FROM remembered_sessions WHERE id = ?').get(content.id) as { user_id: string } | undefined;
        this.db.prepare('DELETE FROM remembered_sessions WHERE id = ?').run(content.id);
        if (row) this.audit.add(row.user_id, 'session_forgotten', this.now());
      }
    } catch (error) {
      log.warn(`Falha ao esquecer a sessão mantida: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.safeRemoveFile();
  }

  info(userId: string | null): RememberInfo {
    const supported = this.supported();
    const none: RememberInfo = { supported, active: false, since: null, expiresAt: null };
    if (!supported || userId === null) return none;
    try {
      const content = this.fileContent();
      if (!content) return none;
      const row = this.db.prepare('SELECT * FROM remembered_sessions WHERE id = ? AND user_id = ?').get(content.id, userId) as Row | undefined;
      if (!row || row.expires_at <= this.now()) return none;
      return { supported, active: true, since: row.created_at, expiresAt: row.expires_at };
    } catch {
      return none;
    }
  }

  /** O conteúdo do arquivo (já decifrado e conferido no formato), ou null se não existe ou não decifra. */
  private fileContent(): { id: string; token: string } | null {
    const raw = this.file.read();
    if (!raw) return null;
    try {
      const parsed = fileSchema.safeParse(JSON.parse(this.vault.decrypt(raw)));
      if (parsed.success) return { id: parsed.data.id, token: parsed.data.token };
    } catch {
      /* arquivo de outro usuário do Windows, corrompido ou adulterado */
    }
    this.safeRemoveFile();
    return null;
  }

  private purgeExpired(now: number): void {
    this.db.prepare('DELETE FROM remembered_sessions WHERE expires_at <= ? OR created_at + ? <= ?').run(now, REMEMBER_MAX_MS, now);
  }

  private safeRemoveFile(): void {
    try {
      this.file.remove();
    } catch (error) {
      log.warn(`Não foi possível apagar o arquivo da sessão mantida: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
