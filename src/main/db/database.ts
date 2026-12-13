import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

/**
 * Migrações em ordem. Nunca edite uma migração já publicada: acrescente outra.
 * A versão do esquema fica em PRAGMA user_version.
 */
const MIGRATIONS: readonly string[] = [
  // v1 — contas, configurações por usuário e registro de eventos
  `
  CREATE TABLE users (
    id              TEXT PRIMARY KEY,
    email           TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name    TEXT NOT NULL,
    password_hash   TEXT NOT NULL,
    recovery_hash   TEXT NOT NULL,
    created_at      INTEGER NOT NULL,
    last_login_at   INTEGER,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until    INTEGER
  ) STRICT;

  CREATE TABLE user_settings (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key     TEXT NOT NULL,
    value   TEXT NOT NULL,
    PRIMARY KEY (user_id, key)
  ) STRICT;

  CREATE TABLE audit_log (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    at      INTEGER NOT NULL,
    event   TEXT NOT NULL,
    detail  TEXT
  ) STRICT;
  CREATE INDEX idx_audit_user_at ON audit_log (user_id, at);
  `,
  // v2 — análises do computador (Fase 1). O resultado completo fica em JSON; o resumo serve às listas.
  `
  CREATE TABLE scans (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    summary     TEXT NOT NULL,
    payload     TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_scans_user_created ON scans (user_id, created_at DESC);
  `,
  // v3 — execuções de otimização (Fase 3). O registro completo (alterações, estados antes/depois, log) fica em JSON.
  `
  CREATE TABLE optimization_runs (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    started_at  INTEGER NOT NULL,
    finished_at INTEGER,
    status      TEXT NOT NULL,
    dry_run     INTEGER NOT NULL,
    payload     TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_runs_user_started ON optimization_runs (user_id, started_at DESC);
  `,
  // v4 — medições de desempenho (Fase 8): só os resumos que a pessoa pede (médias, mínimos e máximos). Leituras ao vivo não são gravadas.
  `
  CREATE TABLE monitor_measurements (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    label      TEXT NOT NULL,
    payload    TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_measurements_user_created ON monitor_measurements (user_id, created_at DESC);
  `,
  // v5 — notas de atualização dos jogos (Fase 9): cache de dados públicos das fontes oficiais, por conta e por fonte.
  `
  CREATE TABLE patch_notes_cache (
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source_id  TEXT NOT NULL,
    fetched_at INTEGER NOT NULL,
    payload    TEXT NOT NULL,
    PRIMARY KEY (user_id, source_id)
  ) STRICT;
  `,
  // v6 — sessão mantida ("Manter-me conectado"): só o hash do token fica no banco. O token em si fica num arquivo cifrado pelo Windows (DPAPI).
  `
  CREATE TABLE remembered_sessions (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash   TEXT NOT NULL,
    created_at   INTEGER NOT NULL,
    last_used_at INTEGER NOT NULL,
    expires_at   INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX idx_remembered_user ON remembered_sessions (user_id);
  `,
  // v7 — resultado da última atualização em lote de programas (winget): só nomes, versões e o resultado de cada programa. Uma por conta.
  `
  CREATE TABLE winget_upgrade_runs (
    user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    finished_at INTEGER NOT NULL,
    payload     TEXT NOT NULL
  ) STRICT;
  `
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export function openDatabase(file: string): Db {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  migrate(db);
  return db;
}

export function migrate(db: Db): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined;
  const current = row?.user_version ?? 0;
  if (current > SCHEMA_VERSION) {
    throw new Error(
      `O banco de dados é de uma versão mais nova do aplicativo (esquema ${current}, esperado até ${SCHEMA_VERSION}).`
    );
  }
  for (let version = current; version < SCHEMA_VERSION; version++) {
    const sql = MIGRATIONS[version];
    if (sql === undefined) throw new Error(`Migração ${version + 1} ausente.`);
    transaction(db, () => {
      db.exec(sql);
      // user_version não aceita parâmetros; o valor é uma constante inteira nossa.
      db.exec(`PRAGMA user_version = ${version + 1}`);
    });
  }
}

/** node:sqlite não traz helper de transação: BEGIN IMMEDIATE evita upgrade de lock no meio. */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
