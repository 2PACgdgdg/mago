import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 1024 * 1024;
let logFile: string | null = null;

export function initLogger(dir: string): void {
  mkdirSync(dir, { recursive: true });
  logFile = path.join(dir, 'mago.log');
  if (existsSync(logFile) && statSync(logFile).size > MAX_BYTES) {
    renameSync(logFile, `${logFile}.1`);
  }
}

function write(level: 'INFO' | 'WARN' | 'ERROR', message: string, error?: unknown): void {
  const detail = error instanceof Error ? ` | ${error.stack ?? error.message}` : error ? ` | ${String(error)}` : '';
  const line = `${new Date().toISOString()} ${level} ${message}${detail}\n`;
  if (logFile) {
    try {
      appendFileSync(logFile, line);
    } catch {
      /* log nunca pode derrubar o app */
    }
  }
  if (level === 'ERROR') console.error(line.trimEnd());
}

/** Regra: nada de senha, e-mail ou código de recuperação nos logs. */
export const log = {
  info: (message: string) => write('INFO', message),
  warn: (message: string, error?: unknown) => write('WARN', message, error),
  error: (message: string, error?: unknown) => write('ERROR', message, error)
};
