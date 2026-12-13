/**
 * PLACAR DE FPS: mede o FPS de verdade enquanto a pessoa joga, com o PresentMon (Intel, código aberto, licença MIT), e
 * compara medições (ex.: antes de formatar, Windows novo, depois do Mago). Puro e testável: as contas e os tipos.
 *
 * Como o Mago mede: o PresentMon grava, para cada quadro, o tempo desde o quadro anterior (MsBetweenPresents). O Mago fica
 * com o programa que mais gerou quadros na janela de medição (o jogo) e calcula:
 *  - FPS médio = quadros / soma dos tempos;
 *  - 1% baixo e 0,1% baixo = 1000 / o tempo de quadro do percentil 99 e 99,9 (os piores quadros: é o que dá a sensação de
 *    travadinha, mesmo com a média alta).
 * Ressalva dita na tela: só vale comparar o mesmo jogo, na mesma cena e com as mesmas configurações; até ~3% de diferença é
 * variação normal entre uma medição e outra.
 */
import { z } from 'zod';
import type { PinnedDownload } from './extreme';

/** PresentMon 2.6.1 (console, x64), do GitHub oficial da Intel (GameTechDev/PresentMon). Hash = digest publicado no release. */
export const PRESENTMON_DOWNLOAD: PinnedDownload & { version: string } = {
  id: 'presentmon',
  version: '2.6.1',
  fileName: 'PresentMon-2.6.1-x64.exe',
  url: 'https://github.com/GameTechDev/PresentMon/releases/download/v2.6.1/PresentMon-2.6.1-x64.exe',
  allowedHosts: ['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'],
  sha256: '809c339627136cb618b1c702a330045614d90bed42a9a4c74f0d817d8142845a',
  sizeBytes: 980_320,
  note: 'PresentMon 2.6.1, da Intel, código aberto (MIT). Mede o tempo de cada quadro que o jogo mostra.'
};

/** Programas que nunca são "o jogo" (o Windows desenha a área de trabalho, o próprio Mago e navegadores comuns). */
export const NOT_A_GAME = ['dwm.exe', 'mago.exe', 'explorer.exe', 'msedgewebview2.exe', 'presentmon-2.6.1-x64.exe', 'searchhost.exe', 'startmenuexperiencehost.exe', 'textinputhost.exe'];

export interface FpsSummary {
  /** Programa medido (o que mais gerou quadros). */
  app: string;
  frames: number;
  seconds: number;
  avgFps: number;
  low1Fps: number;
  low01Fps: number;
  /** Tempo de quadro típico (mediana) e o dos piores 1%, em ms. */
  medianMs: number;
  p99Ms: number;
}

export interface FpsResult extends FpsSummary {
  id: string;
  /** Nome que a pessoa deu (ex.: "Antes de formatar"). */
  label: string;
  at: number;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Resume os tempos de quadro (ms) de um programa. Ignora valores inválidos (≤ 0, NaN ou absurdos acima de 1 s). */
export function summarizeFrames(app: string, frameTimesMs: readonly number[]): FpsSummary | null {
  const ms = frameTimesMs.filter((v) => Number.isFinite(v) && v > 0 && v < 1000);
  if (ms.length < 30) return null; // menos de 30 quadros não é uma medição
  const total = ms.reduce((a, b) => a + b, 0);
  const sorted = [...ms].sort((a, b) => a - b);
  const p99 = percentile(sorted, 99);
  const p999 = percentile(sorted, 99.9);
  return {
    app,
    frames: ms.length,
    seconds: round1(total / 1000),
    avgFps: round1((ms.length * 1000) / total),
    low1Fps: round1(1000 / p99),
    low01Fps: round1(1000 / p999),
    medianMs: round1(percentile(sorted, 50)),
    p99Ms: round1(p99)
  };
}

export interface FpsComparison {
  avgPct: number;
  low1Pct: number;
  /** A diferença passa da variação normal (~3%)? */
  meaningful: boolean;
  sameApp: boolean;
}

export function compareFps(before: FpsSummary, after: FpsSummary): FpsComparison {
  const pct = (a: number, b: number) => (a > 0 ? round1(((b - a) / a) * 100) : 0);
  const avgPct = pct(before.avgFps, after.avgFps);
  const low1Pct = pct(before.low1Fps, after.low1Fps);
  return { avgPct, low1Pct, meaningful: Math.abs(avgPct) > 3 || Math.abs(low1Pct) > 3, sameApp: before.app.toLowerCase() === after.app.toLowerCase() };
}

export const fpsMeasureSchema = z.object({
  label: z.string().trim().min(1, 'Dê um nome à medição (ex.: Antes de formatar).').max(60, 'Use no máximo 60 caracteres.'),
  /** Quanto tempo medir e quanto esperar antes (para a pessoa voltar ao jogo). */
  seconds: z.number().int().min(10).max(300).default(60),
  delay: z.number().int().min(0).max(60).default(10)
});
export type FpsMeasureInput = z.input<typeof fpsMeasureSchema>;

export const fpsIdSchema = z.object({ id: z.string().regex(/^[0-9a-f-]{8,64}$/) });

/** Arquivo do placar (para levar para depois da formatação): só os resultados, sem dados pessoais. */
export const fpsFileSchema = z.object({
  mago: z.literal('placar-fps'),
  v: z.literal(1),
  results: z
    .array(
      z.object({
        id: z.string().regex(/^[0-9a-f-]{8,64}$/),
        label: z.string().max(60),
        at: z.number(),
        app: z.string().max(120),
        frames: z.number(),
        seconds: z.number(),
        avgFps: z.number(),
        low1Fps: z.number(),
        low01Fps: z.number(),
        medianMs: z.number(),
        p99Ms: z.number()
      })
    )
    .max(200)
});
export type FpsFile = z.infer<typeof fpsFileSchema>;

export interface FpsState {
  /** idle; downloading = baixando o PresentMon; waiting = contagem para voltar ao jogo; measuring; processing. */
  phase: 'idle' | 'downloading' | 'waiting' | 'measuring' | 'processing';
  /** Quando a fase atual termina (para a tela mostrar a contagem). */
  until: number | null;
  presentMonReady: boolean;
  results: FpsResult[];
  error: string | null;
}
