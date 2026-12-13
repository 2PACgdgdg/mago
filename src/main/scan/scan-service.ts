import type { ScanProgress, ScanResult } from '@shared/scan';
import { fail, ok, type Result } from '@shared/result';
import { log } from '../log';
import type { ScanRepo } from './scan-repo';
import { ScriptError } from './runner';
import type { Scanner } from './scanner';

/** Interface usada pelos handlers de IPC (os testes injetam um falso). */
export interface ScanApi {
  start(userId: string): Promise<Result<ScanResult>>;
  cancel(): boolean;
  latest(userId: string): ScanResult | null;
  /** Há uma análise em andamento. */
  isRunning(): boolean;
}

/**
 * Uma análise por vez. Só salva no banco o que terminou: análise cancelada ou que falhou por
 * completo não vira "resultado" nem aparece no histórico.
 */
export class ScanService implements ScanApi {
  private running: AbortController | null = null;

  constructor(
    private readonly scanner: Pick<Scanner, 'run'>,
    private readonly repo: ScanRepo,
    private readonly emit: (progress: ScanProgress) => void
  ) {}

  async start(userId: string): Promise<Result<ScanResult>> {
    if (this.running) return fail('BUSY', 'Já existe uma análise em andamento.');
    const controller = new AbortController();
    this.running = controller;
    try {
      const scan = await this.scanner.run(this.emit, controller.signal);
      const allFailed = scan.sections.filter((s) => s.id !== 'nvidia').every((s) => s.status === 'failed');
      if (allFailed) {
        return fail('INTERNAL', 'Nenhuma coleta funcionou, então não há o que registrar. Veja os detalhes e tente de novo.');
      }
      this.emit({ scanId: scan.id, step: 'saving', label: 'Salvando o resultado', state: 'running', progress: 1 });
      this.repo.save(userId, scan);
      this.emit({ scanId: scan.id, step: 'saving', label: 'Salvando o resultado', state: 'done', progress: 1 });
      return ok(scan);
    } catch (error) {
      if (error instanceof ScriptError && error.kind === 'cancelled') return fail('CANCELLED', 'Análise cancelada.');
      log.error('A análise falhou', error);
      return fail('INTERNAL', 'A análise falhou de forma inesperada. Tente novamente.');
    } finally {
      this.running = null;
    }
  }

  isRunning(): boolean {
    return this.running !== null;
  }

  cancel(): boolean {
    if (!this.running) return false;
    this.running.abort();
    return true;
  }

  latest(userId: string): ScanResult | null {
    return this.repo.latest(userId);
  }
}
