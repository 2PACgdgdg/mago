import { execFile, spawn } from 'node:child_process';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export type ScriptName =
  | 'collect-hardware.ps1'
  | 'collect-system.ps1'
  | 'collect-drivers.ps1'
  | 'collect-sensors.ps1'
  | 'monitor-sampler.ps1'
  | 'collect-updates.ps1'
  | 'collect-windows-update.ps1'
  | 'action-trim.ps1'
  | 'action-clean-temp.ps1'
  | 'action-power-max-cpu.ps1'
  | 'action-power-plan.ps1'
  | 'action-power-high-performance.ps1'
  | 'action-game-mode.ps1'
  | 'action-empty-recycle-bin.ps1'
  | 'action-services.ps1'
  | 'action-mouse-accel.ps1'
  | 'action-usb-suspend.ps1'
  | 'action-visual-effects.ps1'
  | 'action-wallpaper.ps1'
  | 'action-restore-point.ps1'
  | 'extreme-tweaks.ps1'
  | 'extreme-clean.ps1'
  | 'extreme-defender.ps1'
  | 'extreme-facts.ps1'
  | 'tool-close-apps.ps1'
  | 'tool-devices.ps1'
  | 'tool-programs.ps1'
  | 'tool-apps.ps1';

export type ScriptErrorKind = 'integrity' | 'spawn' | 'timeout' | 'cancelled' | 'exit' | 'parse';

export class ScriptError extends Error {
  constructor(
    readonly kind: ScriptErrorKind,
    message: string
  ) {
    super(message);
    this.name = 'ScriptError';
  }
}

export interface ScriptRunOptions {
  args?: readonly string[];
  timeoutMs?: number;
  signal?: AbortSignal | undefined;
}

export interface ScriptRunResult {
  json: unknown;
  durationMs: number;
}

/** Processo de leitura contínua: cada linha escrita na saída padrão chega a `onLine`. */
export interface StreamHandlers {
  onLine(line: string): void;
  /** Chamado uma vez, quando o processo termina (por `stop()` ou por conta própria). */
  onExit(info: { code: number | null; stderr: string; requested: boolean }): void;
}

export interface StreamHandle {
  stop(): void;
}

/** Interface do executor: os testes injetam um falso que devolve JSON de fixtures. */
export interface ScriptRunner {
  run(script: ScriptName, options?: ScriptRunOptions): Promise<ScriptRunResult>;
}

export interface PowerShellRunnerConfig {
  /** Pasta com os .ps1 (resources/scripts em dev, resources/scripts dentro do app empacotado). */
  scriptsDir: string;
  /** SHA-256 esperado de cada script, calculado no build. */
  hashes: Readonly<Record<string, string>>;
}

const DEFAULT_TIMEOUT_MS = 90_000;

export function powershellPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/**
 * Executa os scripts de coleta (somente leitura) do Mago.
 *
 * Segurança:
 *  - só roda scripts cujo SHA-256 bate com o registrado no build (arquivo adulterado = recusado);
 *  - o executável do PowerShell é buscado em caminho fixo do sistema, nunca pelo PATH;
 *  - nenhum argumento vem da interface: os argumentos são fixos e validados no próprio script;
 *  - `-ExecutionPolicy Bypass` vale só para este processo e só porque o conteúdo foi verificado por hash;
 *  - residual conhecido: entre a verificação e a execução o arquivo poderia ser trocado por quem já tem
 *    permissão de escrita na pasta do app. No app instalado essa pasta exige administrador.
 */
export class PowerShellRunner implements ScriptRunner {
  constructor(private readonly config: PowerShellRunnerConfig) {}

  async run(script: ScriptName, options: ScriptRunOptions = {}): Promise<ScriptRunResult> {
    const file = path.join(this.config.scriptsDir, script);
    await this.verifyIntegrity(script, file);

    const started = Date.now();
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, ...(options.args ?? [])];
    const stdout = await new Promise<Buffer>((resolve, reject) => {
      execFile(
        powershellPath(),
        args,
        {
          windowsHide: true,
          timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
          maxBuffer: 32 * 1024 * 1024,
          encoding: 'buffer',
          ...(options.signal ? { signal: options.signal } : {})
        },
        (error, out, err) => {
          if (!error) return resolve(out);
          if (options.signal?.aborted) return reject(new ScriptError('cancelled', 'Análise cancelada.'));
          const e = error as NodeJS.ErrnoException & { killed?: boolean };
          if (e.killed) return reject(new ScriptError('timeout', `O script ${script} excedeu o tempo limite.`));
          if (e.code === 'ENOENT') return reject(new ScriptError('spawn', 'Windows PowerShell não encontrado.'));
          const detail = err.toString('utf8').trim().split(/\r?\n/)[0] ?? '';
          reject(new ScriptError('exit', `O script ${script} falhou${detail ? `: ${detail.slice(0, 200)}` : '.'}`));
        }
      );
    });

    const textOut = stdout.toString('utf8').replace(/^\uFEFF/, '').trim();
    try {
      return { json: JSON.parse(textOut) as unknown, durationMs: Date.now() - started };
    } catch {
      throw new ScriptError('parse', `O script ${script} não devolveu um JSON válido.`);
    }
  }

  /**
   * Inicia um script que fica rodando e escreve uma linha de JSON por leitura (o monitoramento da Fase 8).
   * Mesmas garantias de `run`: hash conferido antes, PowerShell em caminho fixo, argumentos fixos do Mago.
   */
  async stream(script: ScriptName, handlers: StreamHandlers, options: { args?: readonly string[] } = {}): Promise<StreamHandle> {
    const file = path.join(this.config.scriptsDir, script);
    await this.verifyIntegrity(script, file);
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, ...(options.args ?? [])];

    return new Promise<StreamHandle>((resolve, reject) => {
      const child = spawn(powershellPath(), args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let spawned = false;
      let exited = false;
      let requested = false;
      let pending = '';
      let stderr = '';

      child.once('error', (error: NodeJS.ErrnoException) => {
        if (spawned) return;
        exited = true;
        reject(new ScriptError('spawn', error.code === 'ENOENT' ? 'Windows PowerShell não encontrado.' : `Não foi possível iniciar o PowerShell: ${error.message}`));
      });
      child.once('spawn', () => {
        spawned = true;
        resolve({
          stop() {
            if (exited) return;
            requested = true;
            child.kill();
          }
        });
      });

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        pending += chunk;
        let newline = pending.indexOf('\n');
        while (newline >= 0) {
          const line = pending.slice(0, newline).replace(/\r$/, '').replace(/^\uFEFF/, '');
          pending = pending.slice(newline + 1);
          if (line.trim() !== '') handlers.onLine(line);
          newline = pending.indexOf('\n');
        }
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => {
        if (stderr.length < 4000) stderr += chunk;
      });
      child.once('close', (code) => {
        if (exited) return;
        exited = true;
        handlers.onExit({ code, stderr: stderr.trim(), requested });
      });
    });
  }

  private async verifyIntegrity(script: ScriptName, file: string): Promise<void> {
    const expected = this.config.hashes[script];
    if (!expected) throw new ScriptError('integrity', `O script ${script} não está registrado no build.`);
    let content: Buffer;
    try {
      content = await readFile(file);
    } catch {
      throw new ScriptError('integrity', `O script ${script} não foi encontrado em ${this.config.scriptsDir}.`);
    }
    const actual = createHash('sha256').update(content).digest();
    const wanted = Buffer.from(expected, 'hex');
    if (actual.length !== wanted.length || !timingSafeEqual(actual, wanted)) {
      throw new ScriptError('integrity', `O script ${script} foi alterado e não será executado.`);
    }
  }
}
