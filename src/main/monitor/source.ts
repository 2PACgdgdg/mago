import { MONITOR_INTERVAL_MS } from '@shared/monitor';
import type { PowerShellRunner, StreamHandle } from '../scan/runner';

/** De onde vêm as leituras. Os testes injetam uma fonte falsa que emite linhas de fixtures. */
export interface MonitorSource {
  /** Inicia a leitura. Rejeita se o script não pôde ser iniciado (hash divergente, PowerShell ausente...). */
  start(handlers: {
    onLine(line: string): void;
    onExit(info: { code: number | null; stderr: string; requested: boolean }): void;
  }): Promise<MonitorSourceHandle>;
}

export interface MonitorSourceHandle {
  stop(): void;
}

/** O leitor real: `monitor-sampler.ps1`, somente leitura, com o SHA-256 conferido antes de rodar. */
export class PowerShellMonitorSource implements MonitorSource {
  constructor(private readonly runner: Pick<PowerShellRunner, 'stream'>) {}

  start(handlers: Parameters<MonitorSource['start']>[0]): Promise<StreamHandle> {
    return this.runner.stream('monitor-sampler.ps1', handlers, { args: ['-IntervalSeconds', String(MONITOR_INTERVAL_MS / 1000)] });
  }
}
