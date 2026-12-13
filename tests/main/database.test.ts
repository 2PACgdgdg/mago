import { describe, expect, it } from 'vitest';
import { migrate, openDatabase, SCHEMA_VERSION, transaction } from '../../src/main/db/database';

const version = (db: ReturnType<typeof openDatabase>) =>
  (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;

describe('banco de dados', () => {
  it('cria o esquema na versão atual e é idempotente', () => {
    const db = openDatabase(':memory:');
    expect(version(db)).toBe(SCHEMA_VERSION);
    migrate(db);
    expect(version(db)).toBe(SCHEMA_VERSION);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r) => (r as { name: string }).name);
    expect(tables).toEqual(expect.arrayContaining(['audit_log', 'user_settings', 'users']));
  });

  it('um banco da Fase 10 (esquema 5, sem as tabelas da Fase 11) é atualizado sem perder nada, e as tabelas novas funcionam', () => {
    const db = openDatabase(':memory:');
    db.prepare(`INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES ('u1','a@b.com','A','h','r',1)`).run();
    db.prepare(`INSERT INTO user_settings (user_id, key, value) VALUES ('u1','pref.goal','work')`).run();
    db.prepare(`INSERT INTO patch_notes_cache (user_id, source_id, fetched_at, payload) VALUES ('u1','steam-cs2',1,'{}')`).run();
    // volta ao que um app da Fase 10 deixaria: sem a sessão mantida (v6) e sem o resultado da atualização em lote (v7)
    db.exec('DROP TABLE remembered_sessions; DROP TABLE winget_upgrade_runs; PRAGMA user_version = 5');
    expect(version(db)).toBe(5);
    migrate(db);
    expect(version(db)).toBe(SCHEMA_VERSION);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r) => (r as { name: string }).name);
    expect(tables).toEqual(expect.arrayContaining(['remembered_sessions', 'winget_upgrade_runs']));
    // nada do que já existia se perdeu
    expect(db.prepare(`SELECT value FROM user_settings WHERE user_id = 'u1' AND key = 'pref.goal'`).get()).toEqual({ value: 'work' });
    expect(db.prepare('SELECT COUNT(*) AS n FROM patch_notes_cache').get()).toEqual({ n: 1 });
    // as tabelas novas aceitam dados e saem junto com a conta
    db.prepare(`INSERT INTO remembered_sessions (id, user_id, token_hash, created_at, last_used_at, expires_at) VALUES ('s','u1','h',1,1,2)`).run();
    db.prepare(`INSERT INTO winget_upgrade_runs (user_id, finished_at, payload) VALUES ('u1', 1, '{}')`).run();
    db.prepare(`DELETE FROM users WHERE id = 'u1'`).run();
    expect(db.prepare('SELECT COUNT(*) AS n FROM remembered_sessions').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM winget_upgrade_runs').get()).toEqual({ n: 0 });
  });

  it('recusa abrir um banco criado por uma versão mais nova do app', () => {
    const db = openDatabase(':memory:');
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    expect(() => migrate(db)).toThrow(/mais nova/);
  });

  it('apaga em cascata as linhas dependentes da conta', () => {
    const db = openDatabase(':memory:');
    db.prepare(
      `INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES ('u1','a@b.com','A','h','r',1)`
    ).run();
    db.prepare(`INSERT INTO user_settings (user_id, key, value) VALUES ('u1','k','v')`).run();
    db.prepare(`INSERT INTO audit_log (user_id, at, event) VALUES ('u1', 1, 'x')`).run();
    db.prepare(`DELETE FROM users WHERE id = 'u1'`).run();
    expect(db.prepare('SELECT COUNT(*) AS n FROM user_settings').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM audit_log').get()).toEqual({ n: 0 });
  });

  it('impede e-mails duplicados sem diferenciar maiúsculas', () => {
    const db = openDatabase(':memory:');
    const insert = (id: string, email: string) =>
      db
        .prepare(`INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES (?,?,?,?,?,?)`)
        .run(id, email, 'A', 'h', 'r', 1);
    insert('1', 'ana@exemplo.com');
    expect(() => insert('2', 'ANA@EXEMPLO.COM')).toThrow(/UNIQUE/);
  });

  it('transaction desfaz tudo quando algo falha no meio', () => {
    const db = openDatabase(':memory:');
    expect(() =>
      transaction(db, () => {
        db.prepare(
          `INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES ('u','a@b.com','A','h','r',1)`
        ).run();
        throw new Error('falha simulada');
      })
    ).toThrow('falha simulada');
    expect(db.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 0 });
  });
});
