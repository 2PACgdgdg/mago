import type { ScriptName } from '../scan/runner';
import { PowerShellRunner, ScriptError } from '../scan/runner';
import { ElevatedLauncher } from './elevation';
import { parseScriptResult, type ScriptResult } from './script-result';

export type ChangeOutcome =
  | { kind: 'done'; result: ScriptResult; elevated: boolean }
  /** A pessoa recusou o pedido de administrador do Windows. */
  | { kind: 'declined' }
  | { kind: 'failed'; message: string }
  | { kind: 'cancelled' };

/**
 * Como o executor fala com o Windows. Duas operações, de propósito bem diferentes:
 *  - `read` nunca altera nada nem eleva: roda o script em modo `check`;
 *  - `change` altera o Windows e é a única que pode pedir administrador.
 * Os testes injetam um falso que simula o Windows em memória.
 */
export interface StepRunner {
  read(script: ScriptName, args: readonly string[], signal?: AbortSignal): Promise<ScriptResult>;
  change(script: ScriptName, args: readonly string[], options: { elevate: boolean; signal?: AbortSignal }): Promise<ChangeOutcome>;
  /** SHA-256 registrado no build, para o registro de auditoria. */
  hashOf(script: ScriptName): string | null;
}

export class ScriptStepRunner implements StepRunner {
  constructor(
    private readonly runner: PowerShellRunner,
    private readonly elevator: ElevatedLauncher,
    private readonly hashes: Readonly<Record<string, string>>
  ) {}

  hashOf(script: ScriptName): string | null {
    return this.hashes[script] ?? null;
  }

  async read(script: ScriptName, args: readonly string[], signal?: AbortSignal): Promise<ScriptResult> {
    // Defesa em profundidade: este caminho nunca altera o Windows, então só aceita o modo de leitura ou a simulação.
    if (!args.includes('check') && !args.includes('-DryRun')) {
      throw new ScriptError('integrity', 'O caminho de leitura só aceita o modo "check" ou "-DryRun".');
    }
    const { json } = await this.runner.run(script, { args, timeoutMs: 120_000, signal });
    const parsed = parseScriptResult(json);
    if (!parsed) throw new ScriptError('parse', `O script ${script} devolveu um formato inesperado.`);
    return parsed;
  }

  async change(script: ScriptName, args: readonly string[], options: { elevate: boolean; signal?: AbortSignal }): Promise<ChangeOutcome> {
    if (options.signal?.aborted) return { kind: 'cancelled' };

    if (options.elevate) {
      const outcome = await this.elevator.run(script, args, options.signal);
      if (outcome.kind === 'declined') return { kind: 'declined' };
      if (outcome.kind === 'cancelled') return { kind: 'cancelled' };
      if (outcome.kind === 'failed') return { kind: 'failed', message: outcome.message };
      const parsed = parseScriptResult(outcome.json);
      return parsed ? { kind: 'done', result: parsed, elevated: true } : { kind: 'failed', message: `O script ${script} devolveu um formato inesperado.` };
    }

    try {
      const { json } = await this.runner.run(script, { args, timeoutMs: 10 * 60_000, signal: options.signal });
      const parsed = parseScriptResult(json);
      return parsed ? { kind: 'done', result: parsed, elevated: false } : { kind: 'failed', message: `O script ${script} devolveu um formato inesperado.` };
    } catch (error) {
      if (error instanceof ScriptError) return error.kind === 'cancelled' ? { kind: 'cancelled' } : { kind: 'failed', message: error.message };
      throw error;
    }
  }
}
