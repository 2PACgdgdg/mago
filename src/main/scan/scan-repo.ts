import type { ScanResult, ScanSummary } from '@shared/scan';
import { transaction, type Db } from '../db/database';
import { log } from '../log';

/** Quantas análises guardar por usuário; as mais antigas são descartadas. */
export const SCANS_KEPT = 20;

export function summarize(scan: ScanResult): ScanSummary {
  const memory = scan.memory.totalGB.value;
  return {
    id: scan.id,
    createdAt: scan.finishedAt,
    durationMs: scan.durationMs,
    cpu: typeof scan.cpu.name.value === 'string' ? scan.cpu.name.value : null,
    gpus: scan.gpus.map((g) => g.name.value).filter((n): n is string => typeof n === 'string'),
    memoryGB: typeof memory === 'number' ? memory : null,
    completeness: {
      verified: scan.completeness.verified,
      estimated: scan.completeness.estimated,
      unavailable: scan.completeness.unavailable
    },
    attentionCount: scan.observations.filter((o) => o.severity === 'attention').length
  };
}

export class ScanRepo {
  constructor(private readonly db: Db) {}

  save(userId: string, scan: ScanResult): void {
    transaction(this.db, () => {
      this.db
        .prepare(
          'INSERT INTO scans (id, user_id, created_at, duration_ms, summary, payload) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(scan.id, userId, scan.finishedAt, scan.durationMs, JSON.stringify(summarize(scan)), JSON.stringify(scan));
      this.db
        .prepare(
          `DELETE FROM scans WHERE user_id = ? AND id NOT IN (
             SELECT id FROM scans WHERE user_id = ? ORDER BY created_at DESC LIMIT ?)`
        )
        .run(userId, userId, SCANS_KEPT);
    });
  }

  latest(userId: string): ScanResult | null {
    const row = this.db
      .prepare('SELECT payload FROM scans WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(userId) as { payload: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.payload) as ScanResult;
    } catch (error) {
      log.error('Análise salva ilegível; ignorada.', error);
      return null;
    }
  }

  list(userId: string): ScanSummary[] {
    const rows = this.db
      .prepare('SELECT summary FROM scans WHERE user_id = ? ORDER BY created_at DESC')
      .all(userId) as Array<{ summary: string }>;
    const out: ScanSummary[] = [];
    for (const row of rows) {
      try {
        out.push(JSON.parse(row.summary) as ScanSummary);
      } catch {
        /* resumo corrompido: pula */
      }
    }
    return out;
  }

  /** Todas as análises guardadas (no máximo SCANS_KEPT), da mais nova para a mais antiga. */
  all(userId: string): ScanResult[] {
    const rows = this.db
      .prepare('SELECT payload FROM scans WHERE user_id = ? ORDER BY created_at DESC')
      .all(userId) as Array<{ payload: string }>;
    const out: ScanResult[] = [];
    for (const row of rows) {
      try {
        out.push(JSON.parse(row.payload) as ScanResult);
      } catch {
        /* análise corrompida: pula */
      }
    }
    return out;
  }

  count(userId: string): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM scans WHERE user_id = ?').get(userId) as { n: number };
    return row.n;
  }
}
