import { NOT_A_GAME, summarizeFrames, type FpsSummary } from '@shared/fps';

/**
 * Lê o CSV do PresentMon e devolve o resumo do programa que mais gerou quadros (o jogo), ignorando o que nunca é jogo
 * (a área de trabalho do Windows, o próprio Mago...). A coluna usada é MsBetweenPresents (o tempo entre um quadro e o anterior).
 */
export function summarizePresentMonCsv(csv: string): FpsSummary | null {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return null;
  const header = splitCsv(lines[0]!).map((h) => h.trim());
  const appCol = header.indexOf('Application');
  const msCol = header.indexOf('MsBetweenPresents');
  if (appCol < 0 || msCol < 0) return null;
  const byApp = new Map<string, number[]>();
  for (const line of lines.slice(1)) {
    const cells = splitCsv(line);
    const app = (cells[appCol] ?? '').trim();
    if (!app || NOT_A_GAME.includes(app.toLowerCase())) continue;
    const ms = Number(cells[msCol]);
    if (!Number.isFinite(ms)) continue;
    const list = byApp.get(app) ?? [];
    list.push(ms);
    byApp.set(app, list);
  }
  let best: [string, number[]] | null = null;
  for (const entry of byApp) if (!best || entry[1].length > best[1].length) best = entry;
  return best ? summarizeFrames(best[0], best[1]) : null;
}

/**
 * Argumentos para o Start-Process numa string só: o PowerShell 5.1 junta a lista com espaços SEM aspas, e uma pasta de usuário
 * com espaço (ex.: C:\Users\Ana Maria) quebraria o caminho do CSV. Caminhos do Windows não têm aspas, então basta envolver.
 */
export function joinArgs(args: readonly string[]): string {
  return args.map((a) => (/[\s"]/.test(a) ? `"${a.replaceAll('"', '')}"` : a)).join(' ');
}

/** CSV simples do PresentMon (campos sem vírgula dentro; aspas opcionais). */
function splitCsv(line: string): string[] {
  return line.split(',').map((c) => c.replace(/^"(.*)"$/, '$1'));
}
