import type { OnboardingState } from '@shared/onboarding';
import type { Db } from '../db/database';

const KEY = 'onboarding.done';

export interface OnboardingApi {
  get(userId: string): OnboardingState;
  finish(userId: string, skipped: boolean): OnboardingState;
}

/**
 * Se a apresentação inicial já foi concluída, por conta, em `user_settings` (JSON com a data e se foi pulada).
 * Ausente ou ilegível = ainda não concluída, então a conta volta a vê-la uma vez (nunca fica sem ver por causa de um valor corrompido).
 */
export class OnboardingRepo implements OnboardingApi {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now
  ) {}

  get(userId: string): OnboardingState {
    const row = this.db.prepare('SELECT value FROM user_settings WHERE user_id = ? AND key = ?').get(userId, KEY) as { value: string } | undefined;
    if (!row) return { done: false, doneAt: null, skipped: false };
    try {
      const parsed = JSON.parse(row.value) as { at?: unknown; skipped?: unknown };
      if (typeof parsed.at === 'number' && Number.isFinite(parsed.at)) return { done: true, doneAt: parsed.at, skipped: parsed.skipped === true };
    } catch {
      /* valor ilegível */
    }
    return { done: false, doneAt: null, skipped: false };
  }

  finish(userId: string, skipped: boolean): OnboardingState {
    const at = this.now();
    this.db
      .prepare('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value')
      .run(userId, KEY, JSON.stringify({ at, skipped }));
    return { done: true, doneAt: at, skipped };
  }
}
