import { measurementSchema, type Measurement } from '@shared/monitor';
import type { Db } from '../db/database';

/** Quantas medições ficam guardadas por conta; as mais antigas saem quando entra uma nova. */
export const MAX_MEASUREMENTS = 30;

interface Row {
  payload: string;
}

/** Medições de desempenho pedidas pela pessoa (resumos: médias, mínimos e máximos). As leituras ao vivo NÃO são gravadas. */
export class MeasurementRepo {
  constructor(private readonly db: Db) {}

  save(userId: string, m: Measurement): void {
    this.db
      .prepare('INSERT INTO monitor_measurements (id, user_id, created_at, label, payload) VALUES (?, ?, ?, ?, ?)')
      .run(m.id, userId, m.createdAt, m.label, JSON.stringify(m));
    this.db
      .prepare(
        `DELETE FROM monitor_measurements WHERE user_id = ? AND id NOT IN (
           SELECT id FROM monitor_measurements WHERE user_id = ? ORDER BY created_at DESC LIMIT ?)`
      )
      .run(userId, userId, MAX_MEASUREMENTS);
  }

  /** Da mais recente para a mais antiga. Linhas ilegíveis são ignoradas. */
  list(userId: string): Measurement[] {
    const rows = this.db
      .prepare('SELECT payload FROM monitor_measurements WHERE user_id = ? ORDER BY created_at DESC')
      .all(userId) as unknown as Row[];
    return rows.flatMap((r) => this.parse(r.payload));
  }

  get(userId: string, id: string): Measurement | null {
    const row = this.db.prepare('SELECT payload FROM monitor_measurements WHERE user_id = ? AND id = ?').get(userId, id) as Row | undefined;
    return row ? (this.parse(row.payload)[0] ?? null) : null;
  }

  delete(userId: string, id: string): boolean {
    return Number(this.db.prepare('DELETE FROM monitor_measurements WHERE user_id = ? AND id = ?').run(userId, id).changes) > 0;
  }

  count(userId: string): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM monitor_measurements WHERE user_id = ?').get(userId) as { n: number };
    return row.n;
  }

  private parse(payload: string): Measurement[] {
    try {
      const parsed = measurementSchema.safeParse(JSON.parse(payload));
      return parsed.success ? [parsed.data] : [];
    } catch {
      return [];
    }
  }
}
