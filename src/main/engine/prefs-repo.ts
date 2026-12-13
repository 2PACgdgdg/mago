import { GAME_IDS } from '@shared/games';
import { DEFAULT_PREFERENCES, preferencesSchema, type Preferences } from '@shared/recommendations';
import type { Db } from '../db/database';

const GOAL_KEY = 'pref.goal';
const LEVEL_KEY = 'pref.level';
const GAME_KEY = 'pref.game';

/** Objetivos de versões anteriores: "produtividade" virou Trabalho e "equilíbrio", Uso geral. */
const LEGACY_GOALS: Readonly<Record<string, string>> = { productivity: 'work', balanced: 'general' };

/** Perfil (objetivo, jogo) e nível por usuário, na tabela user_settings. Valor inválido no banco volta ao padrão. */
export class PrefsRepo {
  constructor(private readonly db: Db) {}

  get(userId: string): Preferences {
    const rows = this.db
      .prepare('SELECT key, value FROM user_settings WHERE user_id = ? AND key IN (?, ?, ?)')
      .all(userId, GOAL_KEY, LEVEL_KEY, GAME_KEY) as Array<{ key: string; value: string }>;
    const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const storedGoal = stored[GOAL_KEY];
    const goal = storedGoal === undefined ? DEFAULT_PREFERENCES.goal : (LEGACY_GOALS[storedGoal] ?? storedGoal);
    const storedGame = stored[GAME_KEY];
    const game = storedGame !== undefined && (GAME_IDS as readonly string[]).includes(storedGame) ? storedGame : null;
    const parsed = preferencesSchema.safeParse({ goal, level: stored[LEVEL_KEY] ?? DEFAULT_PREFERENCES.level, game });
    return parsed.success ? parsed.data : { ...DEFAULT_PREFERENCES };
  }

  set(userId: string, prefs: Preferences): Preferences {
    const upsert = this.db.prepare(
      'INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value'
    );
    upsert.run(userId, GOAL_KEY, prefs.goal);
    upsert.run(userId, LEVEL_KEY, prefs.level);
    // sem jogo escolhido = sem linha (o valor ausente já significa "nenhum")
    if (prefs.game === null) this.db.prepare('DELETE FROM user_settings WHERE user_id = ? AND key = ?').run(userId, GAME_KEY);
    else upsert.run(userId, GAME_KEY, prefs.game);
    return prefs;
  }
}
