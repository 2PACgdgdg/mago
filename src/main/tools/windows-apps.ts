import {
  WINDOWS_APPS,
  appByPackage,
  type InstalledWindowsApp,
  type RemovedWindowsApp,
  type WindowsAppsRemoveResult
} from '@shared/windows-apps';
import { fail, ok, type Result } from '@shared/result';
import type { Db } from '../db/database';
import { failureText } from '../actions/script-result';
import type { StepRunner } from '../actions/step-runner';
import { ScriptError } from '../scan/runner';

/**
 * APPS DO WINDOWS (Etapa 4): lista os apps do catálogo fixo instalados nesta conta, remove os que a pessoa escolheu (só desta
 * conta) e reinstala pelo registro do pacote que ficou no Windows. A interface só manda ids do catálogo (para remover) e o nome
 * completo de um app que ELA removeu (para reinstalar); a pasta do pacote vem do registro guardado aqui, nunca da interface.
 */

const SCRIPT = 'tool-apps.ps1' as const;
type Raw = Record<string, unknown>;
const rows = (v: unknown): Raw[] => (Array.isArray(v) ? (v.filter((x) => typeof x === 'object' && x !== null) as Raw[]) : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const toHex = (text: string): string => Buffer.from(text, 'utf8').toString('hex');
const FULL_NAME = /^[A-Za-z0-9._-]{3,200}$/;

/** O que o Mago guarda de cada app removido (inclui a pasta, que a tela nunca recebe). */
export interface RemovedRecord extends RemovedWindowsApp {
  location: string;
}

export interface WindowsAppsApi {
  scan(): Promise<Result<InstalledWindowsApp[]>>;
  remove(ids: readonly string[]): Promise<Result<{ result: WindowsAppsRemoveResult; records: RemovedRecord[] }>>;
  restore(record: RemovedRecord): Promise<Result<{ restored: boolean; notStaged: boolean }>>;
}

export class WindowsAppsService implements WindowsAppsApi {
  private busy = false;

  constructor(private readonly deps: { steps: StepRunner; now?: () => number }) {}

  async scan(): Promise<Result<InstalledWindowsApp[]>> {
    try {
      const r = await this.deps.steps.read(SCRIPT, ['-Mode', 'check']);
      if (!r.ok) return fail('INTERNAL', failureText(r));
      const names = new Set(rows(r.state?.['packages']).map((p) => (str(p['name']) ?? '').toLowerCase()));
      return ok(
        WINDOWS_APPS.filter((a) => a.packages.some((p) => names.has(p.toLowerCase()))).map((a) => ({ id: a.id, label: a.label, what: a.what, advice: a.advice, note: a.note ?? null }))
      );
    } catch (error) {
      return fail('INTERNAL', error instanceof ScriptError ? error.message : 'Não foi possível ler os apps do Windows.');
    }
  }

  async remove(ids: readonly string[]): Promise<Result<{ result: WindowsAppsRemoveResult; records: RemovedRecord[] }>> {
    if (this.busy) return fail('BUSY', 'Já há uma remoção em andamento.');
    const apps = WINDOWS_APPS.filter((a) => ids.includes(a.id));
    if (apps.length === 0) return fail('VALIDATION', 'Escolha ao menos um app.');
    this.busy = true;
    try {
      // só desta conta: o Windows não pede administrador para isso
      const outcome = await this.deps.steps.change(SCRIPT, ['-Mode', 'remove', '-Apps', apps.flatMap((a) => a.packages).join('_')], { elevate: false });
      if (outcome.kind !== 'done') return fail('INTERNAL', outcome.kind === 'failed' ? outcome.message : 'Cancelado.');
      if (!outcome.result.ok) return fail('INTERNAL', failureText(outcome.result));
      const at = (this.deps.now ?? Date.now)();
      const records: RemovedRecord[] = [];
      for (const row of rows(outcome.result.state?.['removed'])) {
        const app = appByPackage(str(row['name']) ?? '');
        const fullName = str(row['fullName']);
        if (!app || !fullName || !FULL_NAME.test(fullName)) continue;
        records.push({ id: app.id, label: app.label, fullName, family: str(row['family']) ?? '', location: str(row['location']) ?? '', removedAt: at });
      }
      const failed = rows(outcome.result.state?.['failed']).map((row) => ({ id: appByPackage(str(row['name']) ?? '')?.id ?? String(row['name'] ?? ''), message: str(row['message']) ?? 'falhou' }));
      return ok({ result: { removed: [...new Set(records.map((r) => r.id))], failed }, records });
    } catch (error) {
      return fail('INTERNAL', error instanceof ScriptError ? error.message : 'Não foi possível remover os apps.');
    } finally {
      this.busy = false;
    }
  }

  async restore(record: RemovedRecord): Promise<Result<{ restored: boolean; notStaged: boolean }>> {
    if (this.busy) return fail('BUSY', 'Já há uma operação em andamento.');
    this.busy = true;
    try {
      const hex = toHex(JSON.stringify([{ fullName: record.fullName, location: record.location }]));
      const outcome = await this.deps.steps.change(SCRIPT, ['-Mode', 'restore', '-RestoreHex', hex], { elevate: false });
      if (outcome.kind !== 'done') return fail('INTERNAL', outcome.kind === 'failed' ? outcome.message : 'Cancelado.');
      if (!outcome.result.ok) return fail('INTERNAL', failureText(outcome.result));
      const restored = (Array.isArray(outcome.result.state?.['restored']) ? (outcome.result.state['restored'] as unknown[]) : []).includes(record.fullName);
      const notStaged = rows(outcome.result.state?.['failed']).some((f) => f['message'] === 'not-staged');
      return ok({ restored, notStaged });
    } catch (error) {
      return fail('INTERNAL', error instanceof ScriptError ? error.message : 'Não foi possível reinstalar o app.');
    } finally {
      this.busy = false;
    }
  }
}

const KEY = 'apps.removed';
const MAX = 100;

/** Os apps que cada conta removeu pelo Mago (user_settings, apagado com a conta). */
export class RemovedAppsRepo {
  constructor(private readonly db: Db) {}

  list(userId: string): RemovedRecord[] {
    const row = this.db.prepare('SELECT value FROM user_settings WHERE user_id = ? AND key = ?').get(userId, KEY) as { value: string } | undefined;
    if (!row) return [];
    try {
      const parsed = JSON.parse(row.value) as unknown;
      return Array.isArray(parsed) ? (parsed.filter((r) => typeof r === 'object' && r !== null && typeof (r as RemovedRecord).fullName === 'string') as RemovedRecord[]) : [];
    } catch {
      return [];
    }
  }

  add(userId: string, records: readonly RemovedRecord[]): void {
    const merged = [...records, ...this.list(userId).filter((r) => !records.some((n) => n.fullName === r.fullName))].slice(0, MAX);
    this.save(userId, merged);
  }

  remove(userId: string, fullName: string): void {
    this.save(userId, this.list(userId).filter((r) => r.fullName !== fullName));
  }

  private save(userId: string, records: readonly RemovedRecord[]): void {
    if (records.length === 0) {
      this.db.prepare('DELETE FROM user_settings WHERE user_id = ? AND key = ?').run(userId, KEY);
      return;
    }
    this.db
      .prepare('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value')
      .run(userId, KEY, JSON.stringify(records));
  }
}
