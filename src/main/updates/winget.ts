import { execFile } from 'node:child_process';
import { lstatSync } from 'node:fs';
import path from 'node:path';
import { WINGET_ID } from '@shared/updates';

/**
 * Leitura dos programas com versão mais nova pelo winget (a ferramenta oficial da Microsoft), SÓ a listagem
 * (`winget upgrade --source winget --disable-interactivity`). O Mago nunca roda o comando de atualizar.
 */

export interface WingetRow {
  name: string;
  id: string;
  /** Versão instalada, exatamente como o winget a mostra (pode vir com "<"). */
  installed: string;
  available: string;
}

export interface WingetTable {
  headerFound: boolean;
  items: WingetRow[];
  /** Linhas que parecem de dados mas não puderam ser interpretadas com segurança. */
  skipped: number;
}

const MAX_NAME = 100;
const clean = (text: string): string => text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Interpreta a tabela do `winget upgrade`. As colunas são alinhadas pela POSIÇÃO do cabeçalho (os nomes dos cabeçalhos mudam
 * com o idioma, as posições não): nome, id, versão instalada, versão disponível e, às vezes, a origem. Linha que não vira
 * um id de pacote válido não é aceita.
 */
export function parseWingetUpgrade(text: string): WingetTable {
  const lines = text.split(/\r?\n/);
  const headerAt = lines.findIndex((l, i) => /\S/.test(l) && /^-{10,}\s*$/.test(lines[i + 1] ?? ''));
  if (headerAt < 0) return { headerFound: false, items: [], skipped: 0 };

  const header = lines[headerAt]!;
  const starts: number[] = [];
  for (const m of header.matchAll(/(?:^|\s{2,})(\S(?:\S| (?=\S))*)/g)) {
    starts.push((m.index ?? 0) + m[0].length - m[1]!.length);
  }
  if (starts.length < 4) return { headerFound: false, items: [], skipped: 0 };

  const slice = (line: string, col: number): string => line.slice(starts[col], starts[col + 1] ?? undefined).trim();
  const items: WingetRow[] = [];
  let skipped = 0;
  for (const line of lines.slice(headerAt + 2)) {
    if (!/\S/.test(line)) break; // a tabela termina na primeira linha em branco
    // Linha de tabela: os espaços de separação caem nas posições das colunas. Frases de resumo ("15 upgrades available.",
    // "2 package(s) have version numbers ...") não têm esse alinhamento e não são dados.
    if (line.length <= starts[3]! || [1, 2, 3].some((c) => line[starts[c]! - 1] !== ' ')) continue;
    const name = clean(slice(line, 0));
    const id = slice(line, 1);
    const installed = clean(slice(line, 2));
    const available = clean(slice(line, 3));
    if (name === '' || !WINGET_ID.test(id) || installed === '' || available === '') {
      skipped++;
      continue;
    }
    items.push({ name: name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1)}…` : name, id, installed, available });
  }
  return { headerFound: true, items, skipped };
}

/**
 * Onde o winget fica (o apelido de execução do Windows, em caminho fixo do usuário; nunca pelo PATH). O apelido é um ponto de
 * reanálise que o Node não consegue abrir (stat/existsSync falham com EACCES), então a existência é conferida SEM seguir o
 * apelido (lstat). Achado no teste real: com existsSync o Mago diria que o winget não existe num PC que o tem.
 */
export function wingetPath(env: NodeJS.ProcessEnv = process.env): string | null {
  const base = env['LOCALAPPDATA'];
  if (!base) return null;
  const exe = path.join(base, 'Microsoft', 'WindowsApps', 'winget.exe');
  try {
    lstatSync(exe);
    return exe;
  } catch {
    return null;
  }
}

export type WingetOutcome =
  | { kind: 'ok'; table: WingetTable; exitCode: 0; bytes: number }
  /** Sem tabela: o winget disse que não encontrou pacote (a interpretação "nada a atualizar" é do Mago). */
  | { kind: 'no-package'; message: string; exitCode: number; bytes: number }
  | { kind: 'missing' }
  | { kind: 'error'; message: string; exitCode: number | null; bytes: number }
  | { kind: 'timeout' }
  | { kind: 'cancelled' };

export interface WingetProbe {
  /** O arquivo do winget existe? (nada é executado) */
  available(): boolean;
  upgrades(signal?: AbortSignal): Promise<WingetOutcome>;
}

/** O código que o winget devolveu junto da mensagem "No installed package found matching input criteria." neste PC. */
export const WINGET_NO_PACKAGE_EXIT = 0x8a150014;

export const WINGET_ARGS = ['upgrade', '--source', 'winget', '--disable-interactivity'] as const;

const TIMEOUT_MS = 120_000;

/**
 * Transforma o que o winget devolveu em um resultado do Mago (função pura, testada com saídas reais). Com a tabela na saída, o que
 * vale é a tabela (o winget pode terminar com código diferente de 0 e ainda listar). Sem tabela: o código 0x8A150014 junto da
 * mensagem "nenhum pacote" é tratado como "nada a atualizar" (interpretação do Mago, dita na tela); qualquer outra coisa é erro.
 */
export function interpretWinget(input: { stdout: string; stderr: string; exitCode: number | null; bytes: number }): WingetOutcome {
  const table = parseWingetUpgrade(input.stdout);
  if (table.headerFound) return { kind: 'ok', table, exitCode: 0, bytes: input.bytes };
  const message = clean(input.stdout || input.stderr).slice(0, 200);
  if (input.exitCode !== null && input.exitCode >>> 0 === WINGET_NO_PACKAGE_EXIT) {
    return { kind: 'no-package', message: message || 'Nenhum pacote encontrado.', exitCode: WINGET_NO_PACKAGE_EXIT, bytes: input.bytes };
  }
  return { kind: 'error', message: message || 'O winget não devolveu resultado.', exitCode: input.exitCode, bytes: input.bytes };
}

export class ExecWingetProbe implements WingetProbe {
  constructor(
    private readonly exe: () => string | null = () => wingetPath(),
    private readonly timeoutMs: number = TIMEOUT_MS
  ) {}

  available(): boolean {
    return this.exe() !== null;
  }

  upgrades(signal?: AbortSignal): Promise<WingetOutcome> {
    const exe = this.exe();
    if (!exe) return Promise.resolve({ kind: 'missing' });
    return new Promise((resolve) => {
      execFile(
        exe,
        [...WINGET_ARGS],
        { windowsHide: true, timeout: this.timeoutMs, maxBuffer: 8 * 1024 * 1024, encoding: 'buffer', ...(signal ? { signal } : {}) },
        (error, stdout, stderr) => {
          if (signal?.aborted) return resolve({ kind: 'cancelled' });
          const failure = error as (NodeJS.ErrnoException & { killed?: boolean; code?: number | string }) | null;
          if (failure?.killed) return resolve({ kind: 'timeout' });
          const exitCode = failure ? (typeof failure.code === 'number' ? failure.code : null) : 0;
          resolve(interpretWinget({ stdout: stdout.toString('utf8'), stderr: stderr.toString('utf8'), exitCode, bytes: stdout.length }));
        }
      );
    });
  }
}
