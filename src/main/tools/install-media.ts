import path from 'node:path';
import {
  FIDO_DOWNLOAD,
  MEDIA_LINKS,
  MS_ISO_HASH_PAGE,
  RUFUS_DOWNLOADS,
  isMicrosoftIsoUrl,
  isoLanguageFor,
  msIsoHash,
  type IsoState,
  type MediaLinkId,
  type MediaState,
  type RufusArch
} from '@shared/install-media';
import type { PinnedDownload } from '@shared/extreme';
import { fail, ok, type Result } from '@shared/result';
import type { DownloadOutcome, LargeDownloadSpec } from '../extreme/download';

/**
 * INSTALAÇÃO LIMPA (processo principal): baixa o Rufus fixado (tamanho e SHA-256 conferidos) e a ISO oficial do Windows, e abre
 * o Rufus já com a ISO escolhida. Antes de ABRIR o Rufus, o hash do arquivo em disco é conferido de novo: um arquivo trocado
 * nunca é executado.
 *
 * A ISO: o Fido (fixado por SHA-256) pede à Microsoft o link oficial e temporário; o download vem direto do servidor da Microsoft
 * e o SHA-256 é comparado com o que a Microsoft publica na página de download. Se a Microsoft recusar o pedido automático (ela
 * faz isso às vezes, por algumas horas), a tela diz isso e oferece a página oficial. O Mago não contorna esse bloqueio.
 */

export type MediaDownloadFn = (spec: PinnedDownload, destDir: string, onProgress: (bytes: number) => void, signal?: AbortSignal) => Promise<DownloadOutcome>;
export type LargeDownloadFn = (spec: LargeDownloadSpec, destDir: string, onProgress: (bytes: number, total: number) => void, signal?: AbortSignal) => Promise<DownloadOutcome>;

export interface InstallMediaDeps {
  downloadOne: MediaDownloadFn;
  downloadLarge: LargeDownloadFn;
  /** Pasta onde o Rufus e a ISO são salvos (no app: Downloads\Mago). */
  folder: string;
  /** Pasta interna onde o Fido fica (no app: pasta de dados\media). */
  toolsDir: string;
  arch: RufusArch;
  /** Idioma do Windows (ex.: pt-BR): decide o idioma da ISO. */
  locale: string | null;
  /** SHA-256 do arquivo em disco, ou null se ele não existe. */
  sha256Of: (file: string) => Promise<string | null>;
  /** Roda o Fido (já conferido) com os argumentos e devolve o que ele escreveu. */
  runFido: (fidoPath: string, args: readonly string[]) => Promise<{ ok: boolean; out: string; message: string }>;
  /** Lê uma página oficial (só a de hashes da Microsoft). */
  fetchText: (url: string) => Promise<string>;
  /** Espaço livre na pasta, em bytes (null se não deu para ler). */
  freeBytes: (dir: string) => Promise<number | null>;
  /** Lista os .iso que já estão na pasta (nome do arquivo). */
  listIsos: (dir: string) => Promise<string[]>;
  /** Abre um arquivo ou pasta (shell.openPath): '' quando abriu, senão a mensagem de erro. */
  openPath: (target: string) => Promise<string>;
  /** Abre um programa com argumentos (o Windows pede administrador se o programa exigir): '' quando abriu. */
  launch: (exe: string, args: string) => Promise<string>;
  openExternal: (url: string) => Promise<void>;
  emit: (state: MediaState) => void;
}

/** Uma ISO do Windows 11 tem ~7 GB; o Mago pede folga para o arquivo parcial e o sistema. */
const MIN_FREE_BYTES = 9 * 1024 ** 3;
const MAX_ISO_BYTES = 12 * 1024 ** 3;
/**
 * Nomes que a Microsoft usa para a ISO: o antigo (Win11_26H2_BrazilianPortuguese_x64.iso) e o atual, com o build
 * (Windows11_Client_x64_pt-br_26300_9457.iso, visto num pedido real em 2026-12-13).
 */
const ISO_NAME_RE = /^(Win1[01]|Windows1[01])_[A-Za-z0-9_.-]+\.iso$/i;

export class InstallMediaService {
  private busy = false;
  private isoBusy = false;
  private readonly st: MediaState;
  private isoController: AbortController | null = null;
  private lastIsoEmit = 0;

  constructor(private readonly deps: InstallMediaDeps) {
    const spec = RUFUS_DOWNLOADS[deps.arch];
    this.st = {
      arch: deps.arch,
      rufus: { status: 'pending', bytes: 0, totalBytes: spec.sizeBytes, version: spec.version, folder: null, detail: '' },
      iso: { status: 'pending', bytes: 0, totalBytes: 0, language: isoLanguageFor(deps.locale), fileName: null, release: null, verified: null, detail: '' }
    };
  }

  private get spec() {
    return RUFUS_DOWNLOADS[this.deps.arch];
  }

  private get file(): string {
    return path.join(this.deps.folder, this.spec.fileName);
  }

  /** O estado; se o Rufus já foi baixado antes (e o hash bate), já aparece como pronto. Uma ISO já na pasta aparece para conferir. */
  async state(): Promise<Result<MediaState>> {
    if (this.st.rufus.status !== 'downloading') {
      const hash = await this.deps.sha256Of(this.file).catch(() => null);
      if (hash === this.spec.sha256) {
        this.st.rufus = { ...this.st.rufus, status: 'done', bytes: this.spec.sizeBytes, folder: this.deps.folder, detail: 'Já baixado e conferido.' };
      } else if (this.st.rufus.status === 'done') {
        this.st.rufus = { ...this.st.rufus, status: 'pending', bytes: 0, folder: null, detail: '' };
      }
    }
    if (this.st.iso.status === 'pending' && !this.isoBusy) {
      const existing = (await this.deps.listIsos(this.deps.folder).catch(() => [])).filter((f) => ISO_NAME_RE.test(f)).sort().reverse()[0];
      if (existing) this.setIso({ fileName: existing, release: releaseOf(existing), detail: 'Já existe uma ISO na pasta. O Mago confere o hash antes de usar: clique em baixar para conferir (e baixar de novo só se precisar).' });
    }
    return ok(this.snapshot());
  }

  async downloadRufus(signal?: AbortSignal): Promise<Result<MediaState>> {
    if (this.busy) return fail('BUSY', 'O Rufus já está sendo baixado.');
    this.busy = true;
    this.st.rufus = { ...this.st.rufus, status: 'downloading', bytes: 0, detail: 'Baixando do GitHub oficial…' };
    this.emit();
    try {
      const outcome = await this.deps.downloadOne(
        this.spec,
        this.deps.folder,
        (bytes) => {
          this.st.rufus.bytes = bytes;
          this.emit();
        },
        signal
      );
      this.st.rufus = { ...this.st.rufus, status: 'done', bytes: outcome.bytes, folder: this.deps.folder, detail: 'Baixado e conferido (tamanho e SHA-256 iguais aos do release oficial).' };
      return ok(this.snapshot());
    } catch (error) {
      this.st.rufus = { ...this.st.rufus, status: 'failed', detail: error instanceof Error ? error.message : 'Falha no download.' };
      return fail('INTERNAL', `Não foi possível baixar o Rufus. ${this.st.rufus.detail}`);
    } finally {
      this.busy = false;
      this.emit();
    }
  }

  /**
   * Baixa a ISO oficial do Windows 11 (a versão mais nova) no idioma do Windows deste PC e confere o SHA-256 com o da Microsoft.
   * Se uma ISO com o mesmo nome já está na pasta e o hash bate, não baixa de novo.
   */
  async downloadIso(): Promise<Result<MediaState>> {
    if (this.isoBusy) return fail('BUSY', 'A ISO já está sendo baixada.');
    this.isoBusy = true;
    const controller = new AbortController();
    this.isoController = controller;
    try {
      this.setIso({ status: 'resolving', bytes: 0, totalBytes: 0, verified: null, detail: 'Pedindo à Microsoft o link oficial da ISO…' });
      const fido = await this.ensureFido(controller.signal);
      if (!fido.ok) return this.isoFail(fido.error.message);

      const lang = this.st.iso.language.name;
      const args = ['-Win', 'Windows 11', '-Rel', 'Latest', '-Ed', 'Home/Pro', '-Lang', lang, '-Arch', this.deps.arch === 'arm64' ? 'arm64' : 'x64', '-GetUrl'];
      const run = await this.deps.runFido(fido.data, args);
      const url = run.out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .reverse()
        .find((l) => /^https:\/\//i.test(l));
      if (!run.ok || !url || !isMicrosoftIsoUrl(url)) {
        const blocked = /715-123130|blocked|bloque|sentinel/i.test(`${run.out} ${run.message}`);
        return this.isoFail(
          blocked
            ? 'A Microsoft recusou o pedido automático (ela faz isso às vezes, por algumas horas). Tente de novo mais tarde ou baixe pela página oficial.'
            : `Não foi possível obter o link oficial da Microsoft.${run.message ? ` ${run.message}` : ''}`
        );
      }
      const fileName = path.posix.basename(new URL(url).pathname);
      if (!ISO_NAME_RE.test(fileName)) return this.isoFail('A Microsoft devolveu um arquivo com um nome inesperado; o Mago não baixou.');

      // O hash oficial (só a ISO de 64 bits tem hash publicado na página).
      let expected: string | null = null;
      if (this.deps.arch === 'x64') {
        try {
          expected = msIsoHash(await this.deps.fetchText(MS_ISO_HASH_PAGE), lang);
        } catch {
          expected = null;
        }
      }
      this.setIso({ fileName, release: releaseOf(fileName) });

      // Já baixada antes? Confere e reaproveita.
      const target = path.join(this.deps.folder, fileName);
      if (expected) {
        this.setIso({ status: 'verifying', detail: 'Conferindo a ISO que já está na pasta…' });
        const have = await this.deps.sha256Of(target).catch(() => null);
        if (have === expected) return this.isoDone(true, 'Já estava baixada; o SHA-256 confere com o publicado pela Microsoft.');
      }

      const free = await this.deps.freeBytes(this.deps.folder).catch(() => null);
      if (free !== null && free < MIN_FREE_BYTES) {
        return this.isoFail(`Pouco espaço livre: a ISO tem cerca de 7 GB e o disco tem ${(free / 1024 ** 3).toFixed(1)} GB livres. Libere espaço (a Limpeza ajuda) e tente de novo.`);
      }

      this.setIso({ status: 'downloading', detail: 'Baixando do servidor da Microsoft…' });
      const outcome = await this.deps.downloadLarge(
        { url, fileName, isAllowed: isMicrosoftIsoUrl, maxBytes: MAX_ISO_BYTES, expectedSha256: expected },
        this.deps.folder,
        (bytes, total) => {
          this.st.iso.bytes = bytes;
          this.st.iso.totalBytes = total;
          // a ISO tem milhões de pedaços: avisa a tela no máximo duas vezes por segundo
          const now = Date.now();
          if (now - this.lastIsoEmit > 500) {
            this.lastIsoEmit = now;
            this.emit();
          }
        },
        controller.signal
      );
      this.st.iso.bytes = outcome.bytes;
      return this.isoDone(
        expected ? true : null,
        expected ? 'Baixada e conferida: o SHA-256 é igual ao publicado pela Microsoft.' : 'Baixada direto do servidor da Microsoft (a Microsoft não publica hash para esta arquitetura).'
      );
    } catch (error) {
      return this.isoFail(error instanceof Error ? error.message : 'Falha no download.');
    } finally {
      this.isoBusy = false;
      this.isoController = null;
      this.emit();
    }
  }

  cancelIso(): Result<MediaState> {
    this.isoController?.abort();
    return ok(this.snapshot());
  }

  /** Abre o Rufus, depois de conferir de novo o hash do arquivo. Com a ISO pronta, ele já abre com ela escolhida (--iso). */
  async openRufus(): Promise<Result<{ opened: boolean }>> {
    const hash = await this.deps.sha256Of(this.file).catch(() => null);
    if (hash !== this.spec.sha256) {
      this.st.rufus = { ...this.st.rufus, status: hash === null ? 'pending' : 'failed', folder: null, detail: hash === null ? '' : 'O arquivo em disco não confere com o oficial; baixe de novo.' };
      this.emit();
      return fail('VALIDATION', hash === null ? 'Baixe o Rufus primeiro.' : 'O arquivo do Rufus não confere com o oficial. Baixe de novo.');
    }
    const iso = this.st.iso.status === 'done' && this.st.iso.fileName ? path.join(this.deps.folder, this.st.iso.fileName) : null;
    const error = iso && !iso.includes('"') ? await this.deps.launch(this.file, `--iso "${iso}"`) : await this.deps.openPath(this.file);
    return error ? fail('INTERNAL', `Não foi possível abrir o Rufus: ${error}`) : ok({ opened: true });
  }

  async openFolder(): Promise<Result<{ opened: boolean }>> {
    const error = await this.deps.openPath(this.deps.folder);
    return error ? fail('INTERNAL', 'Não foi possível abrir a pasta.') : ok({ opened: true });
  }

  /** Abre uma das páginas oficiais da lista fixa (a interface só escolhe a chave). */
  async openLink(id: MediaLinkId): Promise<Result<{ opened: boolean }>> {
    const url = MEDIA_LINKS[id];
    if (!url) return fail('VALIDATION', 'Link desconhecido.');
    await this.deps.openExternal(url);
    return ok({ opened: true });
  }

  /* ───────── internos ───────── */

  /** O Fido baixado e conferido (fica na pasta interna do app). */
  private async ensureFido(signal: AbortSignal): Promise<Result<string>> {
    const file = path.join(this.deps.toolsDir, FIDO_DOWNLOAD.fileName);
    if ((await this.deps.sha256Of(file).catch(() => null)) === FIDO_DOWNLOAD.sha256) return ok(file);
    try {
      const outcome = await this.deps.downloadOne(FIDO_DOWNLOAD, this.deps.toolsDir, () => undefined, signal);
      return ok(outcome.path);
    } catch (error) {
      return fail('INTERNAL', `Não foi possível baixar o Fido do GitHub oficial. ${error instanceof Error ? error.message : ''}`.trim());
    }
  }

  private setIso(patch: Partial<IsoState>): void {
    this.st.iso = { ...this.st.iso, ...patch };
    this.emit();
  }

  private isoDone(verified: boolean | null, detail: string): Result<MediaState> {
    this.setIso({ status: 'done', verified, detail });
    return ok(this.snapshot());
  }

  private isoFail(message: string): Result<MediaState> {
    this.setIso({ status: 'failed', detail: message });
    return fail('INTERNAL', message);
  }

  private snapshot(): MediaState {
    return { arch: this.st.arch, rufus: { ...this.st.rufus }, iso: { ...this.st.iso, language: { ...this.st.iso.language } } };
  }

  private emit(): void {
    this.deps.emit(this.snapshot());
  }
}

/** Build do Windows → versão (a ISO atual traz o build no nome, a antiga trazia a versão). */
const RELEASE_BY_BUILD: Readonly<Record<string, string>> = { '19045': '22H2', '22631': '23H2', '26100': '24H2', '26200': '25H2', '26300': '26H2', '28000': '26H1' };

/** "Win11_26H2_BrazilianPortuguese_x64.iso" → "26H2"; "Windows11_Client_x64_pt-br_26300_9457.iso" → "26H2". */
export function releaseOf(fileName: string): string | null {
  const named = /_(\d{2}H\d)_/i.exec(fileName)?.[1];
  if (named) return named.toUpperCase();
  const build = /_(\d{5})_\d+\.iso$/i.exec(fileName)?.[1];
  return build ? (RELEASE_BY_BUILD[build] ?? `build ${build}`) : null;
}

export interface InstallMediaApi {
  state(): Promise<Result<MediaState>>;
  downloadRufus(signal?: AbortSignal): Promise<Result<MediaState>>;
  downloadIso(): Promise<Result<MediaState>>;
  cancelIso(): Result<MediaState>;
  openRufus(): Promise<Result<{ opened: boolean }>>;
  openFolder(): Promise<Result<{ opened: boolean }>>;
  openLink(id: MediaLinkId): Promise<Result<{ opened: boolean }>>;
}

InstallMediaService satisfies new (deps: InstallMediaDeps) => InstallMediaApi;

/** Arquitetura do Windows (não do Electron, que pode rodar emulado): ARM64 se o processador for ARM. */
export function detectArch(env: NodeJS.ProcessEnv = process.env): RufusArch {
  const id = `${env['PROCESSOR_IDENTIFIER'] ?? ''} ${env['PROCESSOR_ARCHITEW6432'] ?? ''} ${env['PROCESSOR_ARCHITECTURE'] ?? ''}`;
  return /\bARM/i.test(id) ? 'arm64' : 'x64';
}
