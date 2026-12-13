import { patchCacheSchema, type PatchEntry } from '@shared/patchnotes';
import type { Db } from '../db/database';

export interface CachedNotes {
  entries: PatchEntry[];
  fetchedAt: number;
}

interface Row {
  fetched_at: number;
  payload: string;
}

/** Notas já lidas das fontes oficiais (dados públicos), por conta e por fonte. */
export class PatchCacheRepo {
  constructor(private readonly db: Db) {}

  get(userId: string, sourceId: string): CachedNotes | null {
    const row = this.db.prepare('SELECT fetched_at, payload FROM patch_notes_cache WHERE user_id = ? AND source_id = ?').get(userId, sourceId) as Row | undefined;
    if (!row) return null;
    try {
      const parsed = patchCacheSchema.safeParse(JSON.parse(row.payload));
      return parsed.success ? { entries: parsed.data.entries, fetchedAt: row.fetched_at } : null;
    } catch {
      return null;
    }
  }

  save(userId: string, sourceId: string, entries: PatchEntry[], fetchedAt: number): void {
    this.db
      .prepare(
        `INSERT INTO patch_notes_cache (user_id, source_id, fetched_at, payload) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, source_id) DO UPDATE SET fetched_at = excluded.fetched_at, payload = excluded.payload`
      )
      .run(userId, sourceId, fetchedAt, JSON.stringify({ entries }));
  }

  clear(userId: string): void {
    this.db.prepare('DELETE FROM patch_notes_cache WHERE user_id = ?').run(userId);
  }

  /** Para a exportação dos dados da conta. */
  all(userId: string): Array<{ sourceId: string; fetchedAt: string; entries: PatchEntry[] }> {
    const rows = this.db.prepare('SELECT source_id, fetched_at, payload FROM patch_notes_cache WHERE user_id = ? ORDER BY source_id').all(userId) as unknown as Array<Row & { source_id: string }>;
    return rows.flatMap((r) => {
      try {
        const parsed = patchCacheSchema.safeParse(JSON.parse(r.payload));
        return parsed.success ? [{ sourceId: r.source_id, fetchedAt: new Date(r.fetched_at).toISOString(), entries: parsed.data.entries }] : [];
      } catch {
        return [];
      }
    });
  }
}
