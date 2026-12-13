import { fileURLToPath } from 'node:url';
import path from 'node:path';

export interface TrustConfig {
  /** URL do servidor de desenvolvimento (Vite), presente só no `npm run dev`. */
  devUrl?: string | undefined;
  /** Caminho absoluto do index.html empacotado. */
  indexFile: string;
}

/**
 * Só a nossa própria interface pode falar com o processo principal.
 * Qualquer outra página (por exemplo, uma navegação inesperada) é recusada.
 */
export function isTrustedUrl(rawUrl: string | undefined, config: TrustConfig): boolean {
  if (!rawUrl) return false;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (config.devUrl) {
    const dev = new URL(config.devUrl);
    return url.origin === dev.origin && url.protocol === dev.protocol;
  }
  if (url.protocol !== 'file:') return false;
  try {
    return path.resolve(fileURLToPath(url)) === path.resolve(config.indexFile);
  } catch {
    return false;
  }
}
