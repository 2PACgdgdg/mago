import {
  BOOST_APPS,
  BOOST_CATEGORIES,
  getBoostApp,
  type BoostCloseInput,
  type BoostItemStatus,
  type BoostReopenInput,
  type BoostResult,
  type BoostResultItem,
  type BoostScan,
  type RunningBoostApp
} from '@shared/game-boost';
import { fail, ok, type Result } from '@shared/result';
import { ScriptError, type ScriptRunner } from '../scan/runner';

/**
 * MODO JOGO (processo principal). Lê o que está aberto (somente leitura), fecha o que a pessoa escolheu (só ids do catálogo
 * fixo de shared/game-boost.ts; o script tem a mesma tabela) e reabre o que foi fechado. Não precisa de administrador:
 * só toca em processos da sessão de quem usa o PC.
 */

const SCRIPT = 'tool-close-apps.ps1' as const;
const CATEGORY_ORDER = new Map(BOOST_CATEGORIES.map((c, i) => [c.id, i]));

/** Abre um programa pelo caminho (no app: shell.openPath). Devolve '' quando abriu, ou a mensagem de erro. */
export type OpenProgramFn = (exePath: string) => Promise<string>;

export interface GameBoostDeps {
  runner: ScriptRunner;
  openProgram: OpenProgramFn;
  now?: () => number;
}

type Raw = Record<string, unknown>;
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

/**
 * O caminho só serve para reabrir se for um .exe absoluto cujo nome é o do processo PRINCIPAL do app no catálogo, e fora da
 * pasta protegida dos apps da Microsoft Store (WindowsApps), que não abre por caminho.
 */
export function reopenablePath(appId: string, path: string | null): string | null {
  const app = getBoostApp(appId);
  if (!app || !path) return null;
  if (!/^[A-Za-z]:\\/.test(path) || path.includes('..') || /[\r\n"<>|*?]/.test(path)) return null;
  if (/\\WindowsApps\\/i.test(path)) return null;
  const main = app.processes[0]!.toLowerCase();
  return path.toLowerCase().endsWith('\\' + main + '.exe') ? path : null;
}

function statusOf(before: number, remaining: number, force: boolean): BoostItemStatus {
  if (before === 0) return 'not-running';
  if (remaining === 0) return 'closed';
  if (remaining < before) return 'partial';
  return force ? 'failed' : 'asked';
}

const DETAIL: Record<BoostItemStatus, string> = {
  closed: 'Fechado, com todos os processos.',
  partial: 'Fechou em parte. O que sobrou roda com outra permissão (por exemplo, como administrador); feche à mão se quiser.',
  asked: 'Pedimos para fechar, como um clique no X. Se havia algo não salvo, o próprio app está perguntando: responda na janela dele.',
  'not-running': 'Já estava fechado.',
  failed: 'Não fechou. Ele pode estar rodando como administrador; feche à mão.'
};

export class GameBoostService {
  private busy = false;
  /** Caminho do programa de cada app fechado nesta sessão (para o botão "Reabrir"). Só em memória. */
  private readonly closedPaths = new Map<string, string>();

  constructor(private readonly deps: GameBoostDeps) {}

  /** O que do catálogo está aberto agora. Somente leitura. */
  async scan(): Promise<Result<BoostScan>> {
    let json: unknown;
    try {
      ({ json } = await this.deps.runner.run(SCRIPT, { args: ['-Mode', 'check'], timeoutMs: 60_000 }));
    } catch (error) {
      return fail('INTERNAL', error instanceof ScriptError ? error.message : 'Não foi possível listar os apps abertos.');
    }
    const r = json as Raw;
    if (r?.['ok'] !== true) return fail('INTERNAL', str(r?.['message']) ?? 'Não foi possível listar os apps abertos.');
    const state = (r['state'] ?? {}) as Raw;
    const rows = Array.isArray(state['running']) ? (state['running'] as Raw[]) : [];
    const running: RunningBoostApp[] = [];
    for (const row of rows) {
      const app = getBoostApp(String(row['id']));
      if (!app) continue; // o script só devolve ids da tabela; qualquer outro é ignorado
      running.push({
        id: app.id,
        label: app.label,
        category: app.category,
        processCount: num(row['processCount']),
        memoryBytes: num(row['memoryBytes']),
        windows: num(row['windows']),
        force: app.force,
        defaultOn: app.defaultOn
      });
    }
    running.sort((a, b) => (CATEGORY_ORDER.get(a.category) ?? 9) - (CATEGORY_ORDER.get(b.category) ?? 9) || b.memoryBytes - a.memoryBytes);
    const protectedRunning = (Array.isArray(state['protectedRunning']) ? (state['protectedRunning'] as unknown[]) : []).filter((x): x is string => typeof x === 'string');
    return ok({ at: this.now(), running, protectedRunning });
  }

  /** Fecha os apps escolhidos. A interface só manda ids do catálogo (validados pelo schema e de novo pelo script). */
  async close(input: BoostCloseInput): Promise<Result<BoostResult>> {
    if (this.busy) return fail('BUSY', 'O Modo Jogo já está fechando apps.');
    const ids = [...new Set(input.appIds)].filter((id) => getBoostApp(id));
    if (ids.length === 0) return fail('VALIDATION', 'Escolha ao menos um app.');
    this.busy = true;
    try {
      let json: unknown;
      try {
        ({ json } = await this.deps.runner.run(SCRIPT, { args: ['-Mode', 'close', '-Apps', ids.join('_')], timeoutMs: 90_000 }));
      } catch (error) {
        return fail('INTERNAL', error instanceof ScriptError ? error.message : 'Não foi possível fechar os apps.');
      }
      const r = json as Raw;
      if (r?.['ok'] !== true) return fail('INTERNAL', str(r?.['message']) ?? 'Não foi possível fechar os apps.');
      const rows = Array.isArray((r['state'] as Raw)?.['items']) ? ((r['state'] as Raw)['items'] as Raw[]) : [];
      const items: BoostResultItem[] = [];
      let freed = 0;
      for (const id of ids) {
        const app = getBoostApp(id)!;
        const row = rows.find((x) => x['id'] === id);
        const before = num(row?.['before']);
        const remaining = num(row?.['remaining']);
        const status = row ? statusOf(before, remaining, app.force) : 'failed';
        if (before > 0) freed += Math.round(num(row?.['memoryBytes']) * ((before - remaining) / before));
        if (status === 'closed' || status === 'partial') {
          const path = reopenablePath(id, str(row?.['path']));
          if (path) this.closedPaths.set(id, path);
        }
        items.push({ id, label: app.label, status, remaining, detail: row ? DETAIL[status] : 'O script não informou este app.' });
      }
      const reopenable = [...this.closedPaths.keys()].map((id) => ({ id, label: getBoostApp(id)!.label }));
      return ok({ at: this.now(), items, freedBytes: freed, reopenable });
    } finally {
      this.busy = false;
    }
  }

  /** Reabre apps fechados nesta sessão, pelo caminho lido ANTES de fechar (e conferido de novo aqui). */
  async reopen(input: BoostReopenInput): Promise<Result<{ reopened: string[]; failed: string[] }>> {
    const reopened: string[] = [];
    const failed: string[] = [];
    for (const id of new Set(input.appIds)) {
      const path = reopenablePath(id, this.closedPaths.get(id) ?? null);
      const label = getBoostApp(id)?.label ?? id;
      if (!path) {
        failed.push(label);
        continue;
      }
      const error = await this.deps.openProgram(path).catch((e: unknown) => (e instanceof Error ? e.message : 'erro'));
      if (error) failed.push(label);
      else {
        reopened.push(label);
        this.closedPaths.delete(id);
      }
    }
    return ok({ reopened, failed });
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }
}

export interface GameBoostApi {
  scan(): Promise<Result<BoostScan>>;
  close(input: BoostCloseInput): Promise<Result<BoostResult>>;
  reopen(input: BoostReopenInput): Promise<Result<{ reopened: string[]; failed: string[] }>>;
}

GameBoostService satisfies new (deps: GameBoostDeps) => GameBoostApi;
