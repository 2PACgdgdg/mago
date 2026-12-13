import type { NetworkLogEntry } from '@shared/network';

const LOG_LIMIT = 50;

/**
 * Registro, só na memória, de tudo o que o Mago fez ou recusou fazer na rede: pedidos do cliente HTTP oficial e chamadas às
 * ferramentas da Microsoft (winget e Windows Update). Some ao fechar o app e nunca é gravado.
 */
export class NetLog {
  private readonly entries: NetworkLogEntry[] = [];

  constructor(private readonly now: () => number = Date.now) {}

  record(entry: Omit<NetworkLogEntry, 'at'>): void {
    this.entries.push({ at: this.now(), ...entry });
    if (this.entries.length > LOG_LIMIT) this.entries.splice(0, this.entries.length - LOG_LIMIT);
  }

  /** Da mais recente para a mais antiga. */
  list(): NetworkLogEntry[] {
    return [...this.entries].reverse();
  }
}
