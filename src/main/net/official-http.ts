import type { NetworkAllowedEndpoint, NetworkLogEntry } from '@shared/network';
import { NetLog } from './net-log';

/**
 * Única porta de saída de rede do Mago (Fase 9). Garantias, todas testadas:
 *  - só HTTPS, só GET, sem credenciais nem cookies, sem dado nenhum da pessoa nos pedidos (só o endereço e um User-Agent fixo);
 *  - só endereços EXATOS da lista (host + caminho + parâmetros), montados pelo processo principal; a interface nunca escolhe;
 *  - redirecionamentos só são seguidos se o destino também estiver na lista;
 *  - a permissão da pessoa é conferida imediatamente ANTES de cada pedido (se foi revogada no meio, nada sai);
 *  - tempo máximo e tamanho máximo da resposta; só JSON.
 */
export interface AllowRule {
  /** Nome do servidor, exato e em minúsculas. */
  host: string;
  /** Caminho exato. */
  path: string;
  /** A parte depois do "?" precisa casar por inteiro; null = nenhum parâmetro permitido. */
  query: RegExp | null;
  purpose: string;
}

export interface FetchInit {
  method: 'GET';
  headers: Record<string, string>;
  redirect: 'manual';
  credentials: 'omit';
  signal: AbortSignal;
}

export interface ResponseLike {
  status: number;
  headers: { get(name: string): string | null };
  body: ReadableStream<Uint8Array> | null;
}

export type FetchLike = (url: string, init: FetchInit) => Promise<ResponseLike>;

export type NetErrorCode = 'blocked' | 'consent' | 'timeout' | 'network' | 'http' | 'type' | 'size' | 'parse';

export class NetError extends Error {
  constructor(
    readonly code: NetErrorCode,
    message: string,
    readonly status: number | null = null
  ) {
    super(message);
    this.name = 'NetError';
  }
}

export interface OfficialHttpConfig {
  fetch: FetchLike;
  rules: readonly AllowRule[];
  userAgent: string;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  now?: () => number;
  /** Registro compartilhado com as chamadas às ferramentas da Microsoft; sem ele, o cliente tem o seu. */
  log?: NetLog;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 1024 * 1024;

export class OfficialHttp {
  private readonly netLog: NetLog;

  constructor(private readonly config: OfficialHttpConfig) {
    this.netLog = config.log ?? new NetLog(config.now ?? Date.now);
  }

  /** Os endereços a que este cliente pode se conectar, para mostrar à pessoa. */
  allowed(): NetworkAllowedEndpoint[] {
    return this.config.rules.map((r) => ({ host: r.host, path: r.path, purpose: r.purpose }));
  }

  /** As consultas feitas (e as recusadas) nesta sessão, da mais recente para a mais antiga. */
  log(): NetworkLogEntry[] {
    return this.netLog.list();
  }

  /** O endereço está na lista? (https, sem usuário/senha/porta/fragmento, host e caminho exatos, parâmetros no formato.) */
  isAllowed(raw: string): boolean {
    return this.match(raw) !== null;
  }

  private match(raw: string): URL | null {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '' || url.hash !== '') return null;
    const host = url.hostname.toLowerCase();
    const rule = this.config.rules.find((r) => r.host === host && r.path === url.pathname);
    if (!rule) return null;
    const query = url.search.startsWith('?') ? url.search.slice(1) : url.search;
    if (rule.query === null ? query !== '' : !rule.query.test(query)) return null;
    return url;
  }

  private record(entry: Omit<NetworkLogEntry, 'at' | 'kind'>): void {
    this.netLog.record({ kind: 'http', ...entry });
  }

  /**
   * Lê um JSON de um endereço da lista. `allowed` é a permissão da pessoa: é conferida imediatamente antes de cada pedido.
   */
  async getJson(raw: string, allowed: () => boolean): Promise<unknown> {
    if (!this.match(raw)) {
      this.record({ url: raw.slice(0, 200), outcome: 'blocked', status: null, bytes: null, error: 'Endereço fora da lista oficial do Mago.' });
      throw new NetError('blocked', 'Endereço fora da lista oficial do Mago (recusado).');
    }
    let status: number | null = null;
    let bytes: number | null = null;
    try {
      const result = await this.request(raw, allowed);
      status = result.status;
      bytes = result.bytes;
      let json: unknown;
      try {
        json = JSON.parse(result.text);
      } catch {
        throw new NetError('parse', 'A resposta da fonte não é um JSON válido.', status);
      }
      this.record({ url: raw, outcome: 'ok', status, bytes, error: null });
      return json;
    } catch (error) {
      const e = error instanceof NetError ? error : new NetError('network', 'Não foi possível consultar a fonte.');
      // Pedidos que a permissão impediu não saíram do computador: não entram no registro.
      if (e.code !== 'consent') this.record({ url: raw, outcome: 'error', status: e.status ?? status, bytes, error: e.message });
      throw e;
    }
  }

  private async request(raw: string, allowed: () => boolean): Promise<{ status: number; bytes: number; text: string }> {
    let current = raw;
    const maxRedirects = this.config.maxRedirects ?? 2;
    for (let hop = 0; ; hop++) {
      if (!allowed()) throw new NetError('consent', 'A consulta à internet está desligada.');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.config.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      try {
        let response: ResponseLike;
        try {
          response = await this.config.fetch(current, {
            method: 'GET',
            headers: { Accept: 'application/json', 'User-Agent': this.config.userAgent },
            redirect: 'manual',
            credentials: 'omit',
            signal: controller.signal
          });
        } catch (error) {
          if (controller.signal.aborted) throw new NetError('timeout', 'A fonte não respondeu a tempo.');
          const detail = error instanceof Error ? error.message.split('\n')[0]?.slice(0, 120) : '';
          throw new NetError('network', `Não foi possível conectar à fonte (sem internet ou bloqueio de rede)${detail ? `: ${detail}` : '.'}`);
        }

        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location');
          if (!location || hop >= maxRedirects) throw new NetError('http', `A fonte respondeu com um redirecionamento que o Mago não segue (${response.status}).`, response.status);
          let next: string;
          try {
            next = new URL(location, current).toString();
          } catch {
            throw new NetError('http', 'A fonte indicou um redirecionamento inválido.', response.status);
          }
          // O destino do redirecionamento precisa estar na lista: senão a fonte poderia nos levar a qualquer lugar.
          if (!this.match(next)) {
            this.record({ url: next.slice(0, 200), outcome: 'blocked', status: null, bytes: null, error: 'Redirecionamento para fora da lista oficial.' });
            throw new NetError('blocked', 'A fonte redirecionou para um endereço fora da lista oficial; o Mago recusou seguir.', response.status);
          }
          current = next;
          continue;
        }
        if (response.status === 403) throw new NetError('http', 'A fonte recusou a consulta (403). O Mago não tenta contornar bloqueios.', 403);
        if (response.status === 429) throw new NetError('http', 'A fonte pediu menos consultas (429). Tente mais tarde.', 429);
        if (response.status !== 200) throw new NetError('http', `A fonte respondeu com o erro ${response.status}.`, response.status);

        const type = response.headers.get('content-type') ?? '';
        if (!/^application\/json\b/i.test(type)) throw new NetError('type', 'A fonte respondeu em um formato inesperado (não é JSON).', 200);

        const max = this.config.maxBytes ?? DEFAULT_MAX_BYTES;
        const declared = Number(response.headers.get('content-length'));
        if (Number.isFinite(declared) && declared > max) throw new NetError('size', 'A resposta da fonte passa do limite de 1 MB e foi descartada.', 200);
        const body = await this.readLimited(response, max, controller.signal);
        return { status: 200, bytes: body.bytes, text: body.text };
      } finally {
        clearTimeout(timer);
      }
    }
  }

  private async readLimited(response: ResponseLike, max: number, signal: AbortSignal): Promise<{ bytes: number; text: string }> {
    if (!response.body) return { bytes: 0, text: '' };
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        let chunk: { done: boolean; value?: Uint8Array | undefined };
        try {
          chunk = await reader.read();
        } catch {
          if (signal.aborted) throw new NetError('timeout', 'A fonte não respondeu a tempo.');
          throw new NetError('network', 'A conexão com a fonte caiu no meio da resposta.');
        }
        if (chunk.done || !chunk.value) break;
        total += chunk.value.byteLength;
        if (total > max) {
          void reader.cancel().catch(() => undefined);
          throw new NetError('size', 'A resposta da fonte passa do limite de 1 MB e foi descartada.', 200);
        }
        chunks.push(chunk.value);
      }
    } finally {
      reader.releaseLock?.();
    }
    const joined = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) {
      joined.set(c, at);
      at += c.byteLength;
    }
    return { bytes: total, text: new TextDecoder('utf-8').decode(joined) };
  }
}
