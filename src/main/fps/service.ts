import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { PRESENTMON_DOWNLOAD, fpsFileSchema, type FpsFile, type FpsMeasureInput, type FpsResult, type FpsState } from '@shared/fps';
import type { PinnedDownload } from '@shared/extreme';
import { fail, ok, type Result } from '@shared/result';
import type { Db } from '../db/database';
import type { DownloadOutcome } from '../extreme/download';
import { summarizePresentMonCsv } from './presentmon';

/**
 * PLACAR DE FPS (processo principal). Baixa o PresentMon fixado (tamanho e SHA-256 conferidos, e o hash de novo antes de cada
 * uso), roda uma medição com administrador (o PresentMon lê os eventos de quadro do Windows, que exigem isso) e guarda o resumo
 * por conta. O PresentMon só LÊ: não muda nada no Windows nem no jogo.
 */

export interface FpsDeps {
  downloadOne: (spec: PinnedDownload, destDir: string, onProgress: (bytes: number) => void) => Promise<DownloadOutcome>;
  sha256Of: (file: string) => Promise<string | null>;
  /** Roda o PresentMon com administrador e espera terminar (no máximo timeoutMs). '' = rodou; senão a mensagem (ex.: permissão recusada). */
  runElevated: (exe: string, args: readonly string[], timeoutMs: number) => Promise<string>;
  readText: (file: string) => Promise<string | null>;
  removeFile: (file: string) => Promise<void>;
  /** Pasta interna (PresentMon e o CSV da medição, apagado depois de ler). */
  dir: string;
  now?: () => number;
  emit: (userId: string, state: FpsState) => void;
}

const KEY = 'fps.results';
const MAX = 200;

export interface FpsApi {
  state(userId: string): Promise<FpsState>;
  measure(userId: string, input: Required<FpsMeasureInput>): Promise<Result<FpsResult>>;
  remove(userId: string, id: string): Promise<FpsState>;
  exportFile(userId: string): FpsFile;
  importFile(userId: string, data: unknown): Promise<Result<{ added: number; state: FpsState }>>;
}

export class FpsService implements FpsApi {
  private phase: FpsState['phase'] = 'idle';
  private until: number | null = null;
  private error: string | null = null;
  /** O PresentMon baixado confere com o oficial (lido do disco em state() e depois de baixar). */
  private ready = false;

  constructor(
    private readonly db: Db,
    private readonly deps: FpsDeps
  ) {}

  private get exe(): string {
    return path.join(this.deps.dir, PRESENTMON_DOWNLOAD.fileName);
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  async state(userId: string): Promise<FpsState> {
    if (this.phase === 'idle') this.ready = await this.checkExe();
    return this.snapshot(userId);
  }

  async measure(userId: string, input: Required<FpsMeasureInput>): Promise<Result<FpsResult>> {
    if (this.phase !== 'idle') return fail('BUSY', 'Já há uma medição em andamento.');
    this.error = null;
    try {
      // 1. o PresentMon conferido
      this.ready = await this.checkExe();
      if (!this.ready) {
        await this.set(userId, 'downloading', null);
        try {
          await this.deps.downloadOne(PRESENTMON_DOWNLOAD, this.deps.dir, () => undefined);
        } catch (error) {
          return this.fail(userId, `Não deu para baixar o PresentMon: ${error instanceof Error ? error.message : 'erro'}`);
        }
        this.ready = await this.checkExe();
        if (!this.ready) return this.fail(userId, 'O PresentMon baixado não confere com o oficial. Nada foi medido.');
      }
      // 2. a medição: espera a pessoa voltar ao jogo, mede N segundos e termina sozinho
      const csv = path.join(this.deps.dir, `medicao-${randomUUID()}.csv`);
      const args = ['--output_file', csv, '--delay', String(input.delay), '--timed', String(input.seconds), '--terminate_after_timed', '--no_console_stats', '--session_name', 'Mago', '--stop_existing_session', '--no_track_input'];
      await this.set(userId, 'waiting', this.now() + input.delay * 1000);
      const timer = setTimeout(() => void this.set(userId, 'measuring', this.now() + input.seconds * 1000), input.delay * 1000);
      const error = await this.deps.runElevated(this.exe, args, (input.delay + input.seconds + 120) * 1000);
      clearTimeout(timer);
      if (error) return this.fail(userId, /cancel|1223|recus/i.test(error) ? 'Você recusou a permissão de administrador. O PresentMon precisa dela para ler os quadros do jogo.' : `O PresentMon não rodou: ${error}`);
      // 3. o resumo
      await this.set(userId, 'processing', null);
      const text = await this.deps.readText(csv);
      await this.deps.removeFile(csv).catch(() => undefined);
      const summary = text ? summarizePresentMonCsv(text) : null;
      if (!summary) return this.fail(userId, 'Nenhum jogo mostrou quadros durante a medição. Volte para o jogo durante a contagem e jogue até o fim.');
      const result: FpsResult = { ...summary, id: randomUUID(), label: input.label.trim(), at: this.now() };
      this.save(userId, [result, ...this.list(userId)]);
      await this.set(userId, 'idle', null);
      return ok(result);
    } catch (error) {
      return this.fail(userId, error instanceof Error ? error.message : 'A medição falhou.');
    }
  }

  async remove(userId: string, id: string): Promise<FpsState> {
    this.save(userId, this.list(userId).filter((r) => r.id !== id));
    return this.snapshot(userId);
  }

  exportFile(userId: string): FpsFile {
    return { mago: 'placar-fps', v: 1, results: this.list(userId) };
  }

  async importFile(userId: string, data: unknown): Promise<Result<{ added: number; state: FpsState }>> {
    const parsed = fpsFileSchema.safeParse(data);
    if (!parsed.success) return fail('VALIDATION', 'Este arquivo não é um placar do Mago.');
    const current = this.list(userId);
    const fresh = parsed.data.results.filter((r) => !current.some((c) => c.id === r.id));
    this.save(userId, [...current, ...fresh].sort((a, b) => b.at - a.at));
    return ok({ added: fresh.length, state: this.snapshot(userId) });
  }

  /* ───────── internos ───────── */

  private snapshot(userId: string): FpsState {
    return { phase: this.phase, until: this.until, presentMonReady: this.ready, results: this.list(userId), error: this.error };
  }

  private async checkExe(): Promise<boolean> {
    return (await this.deps.sha256Of(this.exe).catch(() => null)) === PRESENTMON_DOWNLOAD.sha256;
  }

  private async set(userId: string, phase: FpsState['phase'], until: number | null): Promise<void> {
    this.phase = phase;
    this.until = until;
    this.deps.emit(userId, this.snapshot(userId));
  }

  private async fail(userId: string, message: string): Promise<Result<never>> {
    this.error = message;
    await this.set(userId, 'idle', null);
    return fail('INTERNAL', message);
  }

  private list(userId: string): FpsResult[] {
    const row = this.db.prepare('SELECT value FROM user_settings WHERE user_id = ? AND key = ?').get(userId, KEY) as { value: string } | undefined;
    if (!row) return [];
    try {
      const parsed = fpsFileSchema.shape.results.safeParse(JSON.parse(row.value));
      return parsed.success ? parsed.data : [];
    } catch {
      return [];
    }
  }

  private save(userId: string, results: readonly FpsResult[]): void {
    if (results.length === 0) {
      this.db.prepare('DELETE FROM user_settings WHERE user_id = ? AND key = ?').run(userId, KEY);
      return;
    }
    this.db
      .prepare('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value')
      .run(userId, KEY, JSON.stringify(results.slice(0, MAX)));
  }
}
