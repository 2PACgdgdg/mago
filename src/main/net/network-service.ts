import type { NetworkLogEntry, NetworkState } from '@shared/network';
import type { Db } from '../db/database';
import { NETWORK_TOOLS } from './tools-info';
import type { OfficialHttp } from './official-http';

export const CONSENT_KEY = 'net.consent';
export const TOOLS_CONSENT_KEY = 'net.tools';

/**
 * As permissões de rede, por conta, em `user_settings`. Ausente = desligada (o padrão). São DUAS e independentes:
 *  - `net.consent`: o Mago lê as fontes oficiais de notas dos jogos (Fase 9);
 *  - `net.tools`: o Mago aciona o winget e o Windows Update só para consultar versões (Fase 10).
 */
export class ConsentRepo {
  constructor(private readonly db: Db) {}

  private read(userId: string, key: string): number | null {
    const row = this.db.prepare('SELECT value FROM user_settings WHERE user_id = ? AND key = ?').get(userId, key) as { value: string } | undefined;
    if (!row) return null;
    const n = Number(row.value);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  private write(userId: string, key: string, enabled: boolean, now: number): void {
    if (enabled) {
      this.db
        .prepare('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value')
        .run(userId, key, String(now));
    } else {
      this.db.prepare('DELETE FROM user_settings WHERE user_id = ? AND key = ?').run(userId, key);
    }
  }

  /** Quando a leitura das fontes oficiais foi ligada (ms), ou null se está desligada. */
  since(userId: string): number | null {
    return this.read(userId, CONSENT_KEY);
  }

  enabled(userId: string): boolean {
    return this.since(userId) !== null;
  }

  set(userId: string, enabled: boolean, now: number): void {
    this.write(userId, CONSENT_KEY, enabled, now);
  }

  toolsSince(userId: string): number | null {
    return this.read(userId, TOOLS_CONSENT_KEY);
  }

  toolsEnabled(userId: string): boolean {
    return this.toolsSince(userId) !== null;
  }

  setTools(userId: string, enabled: boolean, now: number): void {
    this.write(userId, TOOLS_CONSENT_KEY, enabled, now);
  }
}

export interface NetworkChange {
  enabled?: boolean | undefined;
  tools?: boolean | undefined;
}

export interface NetworkApi {
  state(userId: string): NetworkState;
  set(userId: string, change: NetworkChange): NetworkState;
  log(): NetworkLogEntry[];
  /** A leitura das fontes oficiais está permitida agora? (conferida imediatamente antes de cada pedido) */
  isEnabled(userId: string): boolean;
  /** O Mago pode acionar o winget e o Windows Update agora? (conferida imediatamente antes de cada chamada) */
  toolsEnabled(userId: string): boolean;
}

export class NetworkService implements NetworkApi {
  constructor(
    private readonly consent: ConsentRepo,
    private readonly http: Pick<OfficialHttp, 'allowed' | 'log'>,
    private readonly now: () => number = Date.now
  ) {}

  state(userId: string): NetworkState {
    const since = this.consent.since(userId);
    const toolsSince = this.consent.toolsSince(userId);
    return {
      enabled: since !== null,
      since,
      allowed: this.http.allowed(),
      tools: { enabled: toolsSince !== null, since: toolsSince, tools: [...NETWORK_TOOLS] }
    };
  }

  set(userId: string, change: NetworkChange): NetworkState {
    // Ligar de novo não muda a data original; desligar apaga a permissão (e qualquer pedido seguinte é recusado).
    if (change.enabled !== undefined && !(change.enabled && this.consent.enabled(userId))) this.consent.set(userId, change.enabled, this.now());
    if (change.tools !== undefined && !(change.tools && this.consent.toolsEnabled(userId))) this.consent.setTools(userId, change.tools, this.now());
    return this.state(userId);
  }

  log(): NetworkLogEntry[] {
    return this.http.log();
  }

  isEnabled(userId: string): boolean {
    return this.consent.enabled(userId);
  }

  toolsEnabled(userId: string): boolean {
    return this.consent.toolsEnabled(userId);
  }
}
