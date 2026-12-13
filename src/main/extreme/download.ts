import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { PinnedDownload } from '@shared/extreme';

/**
 * Baixador do Modo Extremo. Baixa cada arquivo FIXADO (EXTREME_DOWNLOADS) e so o aceita se o tamanho E o
 * SHA-256 baterem exatamente com o valor congelado no app. Diferente do OfficialHttp (que le so JSON pequeno
 * de uma lista de enderecos), aqui o conteudo e um binario grande dos sites oficiais do ReviOS/AME.
 *
 * Garantias:
 *  - so https; o host precisa estar na lista `allowedHosts` do proprio arquivo (o GitHub serve o release a
 *    partir de outro dominio, por isso a lista tem mais de um host);
 *  - redirecionamento so e seguido se o destino tambem for https e de um host da lista;
 *  - para de baixar assim que passa do tamanho fixado (nao enche o disco com uma resposta trocada);
 *  - no fim, se o tamanho ou o hash nao batem, o arquivo e APAGADO e nada e usado;
 *  - nao manda cookie, credencial nem dado nenhum da pessoa (so o endereco e um User-Agent fixo).
 */

export type DownloadErrorCode = 'blocked' | 'http' | 'size' | 'hash' | 'network' | 'timeout' | 'io';

export class DownloadError extends Error {
  constructor(
    readonly code: DownloadErrorCode,
    message: string,
    readonly status: number | null = null
  ) {
    super(message);
    this.name = 'DownloadError';
  }
}

export interface DownloadInit {
  method: 'GET';
  headers: Record<string, string>;
  redirect: 'manual';
  credentials: 'omit';
  signal: AbortSignal;
}

export interface DownloadResponse {
  status: number;
  headers: { get(name: string): string | null };
  body: ReadableStream<Uint8Array> | null;
}

export type DownloadFetch = (url: string, init: DownloadInit) => Promise<DownloadResponse>;

export interface DownloadDeps {
  fetch: DownloadFetch;
  userAgent: string;
  timeoutMs?: number;
  maxRedirects?: number;
  /** Avisa o progresso (0..1) para a interface. Opcional. */
  onProgress?: (fraction: number) => void;
}

export interface DownloadOutcome {
  path: string;
  sha256: string;
  bytes: number;
}

const DEFAULT_TIMEOUT_MS = 120_000;

/** O endereco e https e de um host da lista do arquivo? */
export function isAllowedUrl(raw: string, allowedHosts: readonly string[]): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return false;
  return allowedHosts.includes(url.hostname.toLowerCase());
}

/** SHA-256 em minusculas de um Buffer. */
const hashHex = (hash: ReturnType<typeof createHash>): string => hash.digest('hex');

/**
 * Baixa um arquivo fixado para `destDir/<fileName>` e confere tamanho + hash. Em qualquer falha, o arquivo
 * parcial e apagado. `allowed` e conferido antes de cada pedido (se a pessoa cancelar o Modo Extremo no meio,
 * o download para).
 */
export async function downloadPinned(spec: PinnedDownload, destDir: string, deps: DownloadDeps, signal?: AbortSignal): Promise<DownloadOutcome> {
  if (!isAllowedUrl(spec.url, spec.allowedHosts)) {
    throw new DownloadError('blocked', `Endereco fora da lista oficial do Modo Extremo: ${spec.url.slice(0, 120)}`);
  }
  await mkdir(destDir, { recursive: true });
  const destPath = path.join(destDir, spec.fileName);
  const tempPath = `${destPath}.part`;
  await rm(tempPath, { force: true });

  let current = spec.url;
  const maxRedirects = deps.maxRedirects ?? 4;
  for (let hop = 0; ; hop++) {
    if (signal?.aborted) throw new DownloadError('network', 'Download cancelado.');
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    try {
      let response: DownloadResponse;
      try {
        response = await deps.fetch(current, {
          method: 'GET',
          headers: { Accept: '*/*', 'User-Agent': deps.userAgent },
          redirect: 'manual',
          credentials: 'omit',
          signal: controller.signal
        });
      } catch (error) {
        if (signal?.aborted) throw new DownloadError('network', 'Download cancelado.');
        if (controller.signal.aborted) throw new DownloadError('timeout', 'O servidor nao respondeu a tempo.');
        const detail = error instanceof Error ? error.message.split('\n')[0]?.slice(0, 120) : '';
        throw new DownloadError('network', `Nao foi possivel conectar (sem internet ou bloqueio de rede)${detail ? `: ${detail}` : '.'}`);
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop >= maxRedirects) throw new DownloadError('http', `Redirecionamento que o Mago nao segue (${response.status}).`, response.status);
        let next: string;
        try {
          next = new URL(location, current).toString();
        } catch {
          throw new DownloadError('http', 'O servidor indicou um redirecionamento invalido.', response.status);
        }
        if (!isAllowedUrl(next, spec.allowedHosts)) {
          throw new DownloadError('blocked', 'O servidor redirecionou para um endereco fora da lista oficial; o Mago recusou seguir.', response.status);
        }
        current = next;
        continue;
      }
      if (response.status !== 200) throw new DownloadError('http', `O servidor respondeu com o erro ${response.status}.`, response.status);

      const declared = Number(response.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > spec.sizeBytes) {
        throw new DownloadError('size', `O arquivo anunciado (${declared} bytes) nao tem o tamanho esperado (${spec.sizeBytes} bytes).`, 200);
      }

      const bytes = await streamToFile(response, tempPath, spec, deps, controller.signal, signal);
      if (bytes.total !== spec.sizeBytes) {
        await rm(tempPath, { force: true });
        throw new DownloadError('size', `O arquivo baixado tem ${bytes.total} bytes, mas o esperado sao ${spec.sizeBytes}. Nada sera usado.`, 200);
      }
      if (bytes.sha256 !== spec.sha256) {
        await rm(tempPath, { force: true });
        throw new DownloadError('hash', `O arquivo baixado nao confere com o hash oficial fixado. Nada sera usado.`, 200);
      }
      await rm(destPath, { force: true });
      const { rename } = await import('node:fs/promises');
      await rename(tempPath, destPath);
      return { path: destPath, sha256: bytes.sha256, bytes: bytes.total };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
}

async function streamToFile(
  response: DownloadResponse,
  tempPath: string,
  spec: PinnedDownload,
  deps: DownloadDeps,
  innerSignal: AbortSignal,
  outerSignal: AbortSignal | undefined
): Promise<{ total: number; sha256: string }> {
  if (!response.body) throw new DownloadError('network', 'O servidor nao enviou conteudo.');
  const hash = createHash('sha256');
  const file = createWriteStream(tempPath);
  const reader = response.body.getReader();
  let total = 0;
  try {
    for (;;) {
      let chunk: { done: boolean; value?: Uint8Array | undefined };
      try {
        chunk = await reader.read();
      } catch {
        if (outerSignal?.aborted) throw new DownloadError('network', 'Download cancelado.');
        if (innerSignal.aborted) throw new DownloadError('timeout', 'O servidor nao respondeu a tempo.');
        throw new DownloadError('network', 'A conexao caiu no meio do download.');
      }
      if (chunk.done || !chunk.value) break;
      total += chunk.value.byteLength;
      if (total > spec.sizeBytes) {
        void reader.cancel().catch(() => undefined);
        throw new DownloadError('size', `O download passou do tamanho esperado (${spec.sizeBytes} bytes) e foi interrompido.`, 200);
      }
      hash.update(chunk.value);
      if (!file.write(chunk.value)) {
        await new Promise<void>((resolve, reject) => {
          file.once('drain', resolve);
          file.once('error', reject);
        });
      }
      deps.onProgress?.(spec.sizeBytes > 0 ? total / spec.sizeBytes : 0);
    }
  } catch (error) {
    file.destroy();
    if (error instanceof DownloadError) throw error;
    throw new DownloadError('io', 'Falha ao gravar o arquivo baixado em disco.');
  } finally {
    reader.releaseLock?.();
  }
  await new Promise<void>((resolve, reject) => {
    file.end(() => resolve());
    file.once('error', reject);
  });
  return { total, sha256: hashHex(hash) };
}

/**
 * Arquivo GRANDE sem tamanho fixado (a ISO do Windows, ~7 GB). Mesmas garantias de rede do `downloadPinned` (https, host
 * aprovado a cada redirecionamento, sem cookie nem credencial), mais:
 *  - o hash é calculado enquanto baixa e comparado com `expectedSha256` (o publicado pela Microsoft), quando há;
 *  - o tempo limite é de INATIVIDADE (o servidor parar de mandar dados), não do download inteiro;
 *  - para se passar de `maxBytes`; em qualquer falha, o arquivo parcial é apagado.
 */
export interface LargeDownloadSpec {
  url: string;
  /** Só letras, números, ponto, hífen e sublinhado (vem do link oficial, mas é conferido). */
  fileName: string;
  isAllowed: (url: string) => boolean;
  maxBytes: number;
  expectedSha256: string | null;
}

export interface LargeDownloadDeps {
  fetch: DownloadFetch;
  userAgent: string;
  idleTimeoutMs?: number;
  maxRedirects?: number;
  /** Bytes baixados e o total anunciado (0 se o servidor não disse). */
  onProgress?: (bytes: number, total: number) => void;
}

export async function downloadLarge(spec: LargeDownloadSpec, destDir: string, deps: LargeDownloadDeps, signal?: AbortSignal): Promise<DownloadOutcome> {
  if (!/^[A-Za-z0-9._-]{1,120}$/.test(spec.fileName) || spec.fileName.startsWith('.')) throw new DownloadError('blocked', 'Nome de arquivo inesperado.');
  if (!spec.isAllowed(spec.url)) throw new DownloadError('blocked', 'Endereço fora dos servidores oficiais.');
  await mkdir(destDir, { recursive: true });
  const destPath = path.join(destDir, spec.fileName);
  const tempPath = `${destPath}.part`;
  await rm(tempPath, { force: true });
  const idleMs = deps.idleTimeoutMs ?? 60_000;
  let current = spec.url;
  for (let hop = 0; ; hop++) {
    if (signal?.aborted) throw new DownloadError('network', 'Download cancelado.');
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    let idle = setTimeout(() => controller.abort(), idleMs);
    const touch = () => {
      clearTimeout(idle);
      idle = setTimeout(() => controller.abort(), idleMs);
    };
    try {
      let response: DownloadResponse;
      try {
        response = await deps.fetch(current, { method: 'GET', headers: { Accept: '*/*', 'User-Agent': deps.userAgent }, redirect: 'manual', credentials: 'omit', signal: controller.signal });
      } catch {
        if (signal?.aborted) throw new DownloadError('network', 'Download cancelado.');
        if (controller.signal.aborted) throw new DownloadError('timeout', 'O servidor não respondeu a tempo.');
        throw new DownloadError('network', 'Não foi possível conectar (sem internet ou bloqueio de rede).');
      }
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop >= (deps.maxRedirects ?? 4)) throw new DownloadError('http', `Redirecionamento que o Mago não segue (${response.status}).`, response.status);
        const next = new URL(location, current).toString();
        if (!spec.isAllowed(next)) throw new DownloadError('blocked', 'O servidor redirecionou para fora dos servidores oficiais; o Mago recusou seguir.', response.status);
        current = next;
        continue;
      }
      if (response.status !== 200) throw new DownloadError('http', `O servidor respondeu com o erro ${response.status}.`, response.status);
      if (!response.body) throw new DownloadError('network', 'O servidor não enviou conteúdo.');
      const declared = Number(response.headers.get('content-length'));
      const total = Number.isFinite(declared) && declared > 0 ? declared : 0;
      if (total > spec.maxBytes) throw new DownloadError('size', 'O arquivo anunciado é maior do que o esperado para uma ISO do Windows.', 200);

      const hash = createHash('sha256');
      const file = createWriteStream(tempPath);
      const reader = response.body.getReader();
      let got = 0;
      try {
        for (;;) {
          let chunk: { done: boolean; value?: Uint8Array | undefined };
          try {
            chunk = await reader.read();
          } catch {
            if (signal?.aborted) throw new DownloadError('network', 'Download cancelado.');
            if (controller.signal.aborted) throw new DownloadError('timeout', 'O servidor parou de enviar dados.');
            throw new DownloadError('network', 'A conexão caiu no meio do download.');
          }
          if (chunk.done || !chunk.value) break;
          touch();
          got += chunk.value.byteLength;
          if (got > spec.maxBytes) {
            void reader.cancel().catch(() => undefined);
            throw new DownloadError('size', 'O download passou do tamanho esperado e foi interrompido.', 200);
          }
          hash.update(chunk.value);
          if (!file.write(chunk.value)) {
            await new Promise<void>((resolve, reject) => {
              file.once('drain', resolve);
              file.once('error', reject);
            });
          }
          deps.onProgress?.(got, total);
        }
      } catch (error) {
        file.destroy();
        await rm(tempPath, { force: true });
        if (error instanceof DownloadError) throw error;
        throw new DownloadError('io', 'Falha ao gravar o arquivo em disco (o disco pode estar cheio).');
      }
      await new Promise<void>((resolve, reject) => {
        file.end(() => resolve());
        file.once('error', reject);
      });
      if (total > 0 && got !== total) {
        await rm(tempPath, { force: true });
        throw new DownloadError('size', 'O download terminou antes do fim do arquivo.', 200);
      }
      const sha256 = hash.digest('hex');
      if (spec.expectedSha256 && sha256 !== spec.expectedSha256.toLowerCase()) {
        await rm(tempPath, { force: true });
        throw new DownloadError('hash', 'A ISO baixada não confere com o SHA-256 publicado pela Microsoft. Nada será usado.', 200);
      }
      await rm(destPath, { force: true });
      const { rename } = await import('node:fs/promises');
      await rename(tempPath, destPath);
      return { path: destPath, sha256, bytes: got };
    } finally {
      clearTimeout(idle);
      signal?.removeEventListener('abort', onAbort);
    }
  }
}
