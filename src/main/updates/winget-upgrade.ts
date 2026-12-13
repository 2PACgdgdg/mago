import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { WINGET_ID, type UpgradePackage } from '@shared/updates';
import { wingetPath } from './winget';

/**
 * "Atualizar tudo" (Fase 11): UM comando em lote do winget, depois que a pessoa viu a lista e confirmou.
 *  - `--source winget`: só o catálogo winget (o da Microsoft Store exige aceitar termos e atualiza pela própria loja);
 *  - `--disable-interactivity`: o winget nunca fica esperando uma resposta que ninguém vê;
 *  - `--accept-package-agreements`: SÓ se a pessoa marcou, na confirmação, que aceita os contratos de licença dos programas.
 * Nada aqui desinstala: não há `--uninstall-previous`, `--force` nem `--include-unknown`.
 * O ▶ de uma linha da tabela usa o mesmo comando, limitado a um programa: `--id <id> --exact` no lugar de `--all` (`--id` limita a atualização
 * ao identificador e `--exact` impede que ele case por pedaço do texto; as duas opções constam na página do comando `winget upgrade`).
 */
export const UPGRADE_ARGS = ['upgrade', '--all', '--source', 'winget', '--disable-interactivity'] as const;
export const ACCEPT_AGREEMENTS_ARG = '--accept-package-agreements';

/** Um programa só. O id só chega aqui depois de constar na listagem que o Mago acabou de fazer; mesmo assim, só passa o que a lista de ids do winget permite. */
export function upgradeOneArgs(id: string, acceptPackageAgreements: boolean): string[] {
  if (!WINGET_ID.test(id)) throw new Error('Identificador de programa inválido.');
  const args = ['upgrade', '--id', id, '--exact', '--source', 'winget', '--disable-interactivity'];
  return acceptPackageAgreements ? [...args, ACCEPT_AGREEMENTS_ARG] : args;
}

/** Os argumentos do winget: `target` = o id de UM programa (o ▶ da linha); null = "Atualizar tudo". */
export function upgradeArgs(acceptPackageAgreements: boolean, target: string | null = null): string[] {
  if (target !== null) return upgradeOneArgs(target, acceptPackageAgreements);
  return acceptPackageAgreements ? [...UPGRADE_ARGS, ACCEPT_AGREEMENTS_ARG] : [...UPGRADE_ARGS];
}

export const upgradeCommand = (acceptPackageAgreements: boolean, target: string | null = null): string =>
  `winget ${upgradeArgs(acceptPackageAgreements, target).join(' ')}`;

/** A operação inteira passou de 90 minutos: o winget é interrompido e o resultado é conferido por uma nova listagem. */
export const UPGRADE_TIMEOUT_MS = 90 * 60_000;

export const LOG_MAX_LINES = 400;
export const LOG_MAX_CHARS = 200;

/* ───────── Leitura da saída do winget ───────── */

// Barras de progresso (█▒░) e "girador" (- \ | /) que o winget escreve na saída.
const BAR = /[█▒░▓]/;
const SPINNER = /^[\s\-\\|/]*$/;
const SIZE = /(\d+(?:[.,]\d+)?\s*(?:[KMG]i?B|bytes?))\s*\/\s*(\d+(?:[.,]\d+)?\s*(?:[KMG]i?B|bytes?))/i;
// "(1/3) Found 7-Zip 23.01 (x64) [7zip.7zip] Version 26.04": só a estrutura "(n/N) ... [id]" é lida; a palavra "Found" pode vir traduzida.
const HEADER = /^\s*\((\d+)\/(\d+)\)\s+(.+?)\s+\[([^\]\s]+)\](.*)$/;
const CONTROL = /[\u0000-\u001f\u007f]+/g;

const FAILURE = /fail|abandon|cancel|not agreed|does not match|security check|exit code|error|blocked/i;
const SUCCESS = /Successfully installed/i;
const RESTART = /Restart your PC|PC will restart|Reboot required|Initiating reboot/i;

export const clean = (text: string, max = LOG_MAX_CHARS): string => {
  const flat = text.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

interface Explanation {
  /** Texto em português para a tela, com o que fazer; null quando não há nada a explicar. */
  message: string | null;
  failure: boolean;
  needsRestart: boolean;
}

/** Traduz as mensagens reais do winget (lidas dos recursos do winget 1.29) em orientação. O texto original continua no registro. */
export function explain(block: readonly string[]): Explanation {
  const text = block.join('\n');
  const restart = RESTART.test(text);
  const exit = /Installer failed with exit code:\s*(\S+)/i.exec(text);
  if (/install technology (?:is )?different|a different install technology/i.test(text)) {
    return { message: 'O winget não atualiza este programa porque a versão nova usa outro tipo de instalação. O Mago não desinstala programas: use o atualizador do próprio programa ou a página do fabricante.', failure: false, needsRestart: restart };
  }
  if (/agreements were not agreed|not agreed/i.test(text)) {
    return { message: 'O programa exige aceitar o contrato de licença. Atualize de novo marcando a opção de aceitar os contratos, ou use o atualizador do fabricante.', failure: true, needsRestart: restart };
  }
  if (/cannot be upgraded using WinGet|method provided by the publisher/i.test(text)) {
    return { message: 'O fabricante não permite atualizar este programa pelo winget. Use o atualizador do próprio programa.', failure: false, needsRestart: restart };
  }
  if (/package is pinned|pins? that prevent|pin that needs to be removed/i.test(text)) {
    return { message: 'Este programa está fixado ("pin") no winget e ele não o atualiza.', failure: false, needsRestart: restart };
  }
  if (/hash does not match|failed security check/i.test(text)) {
    return { message: 'O winget recusou instalar: o arquivo baixado não passou na verificação de segurança (hash).', failure: true, needsRestart: restart };
  }
  if (exit) {
    return { message: `O instalador do programa terminou com erro (código ${clean(exit[1] ?? '', 20)}). Feche o programa, se estiver aberto, e tente de novo, ou use o atualizador do fabricante.`, failure: true, needsRestart: restart };
  }
  if (/Failed to download|Downloading installer failed|Authentication failed/i.test(text)) {
    return { message: 'O winget não conseguiu baixar o instalador (sem internet ou o servidor do fabricante recusou). Tente de novo mais tarde ou use o atualizador do próprio programa.', failure: true, needsRestart: restart };
  }
  if (/No applicable (installer|upgrade)/i.test(text)) {
    return { message: 'O winget não encontrou um instalador aplicável a este computador.', failure: false, needsRestart: restart };
  }
  if (/Installation abandoned|Operation cancelled/i.test(text)) {
    return { message: 'A instalação foi interrompida.', failure: true, needsRestart: restart };
  }
  const bad = block.filter((l) => FAILURE.test(l)).at(-1);
  if (bad) return { message: `O winget não conseguiu atualizar este programa: ${clean(bad, 140)}. Use o atualizador do fabricante.`, failure: true, needsRestart: restart };
  return { message: null, failure: false, needsRestart: restart };
}

const ACTIVITY: ReadonlyArray<[RegExp, string]> = [
  [/Downloading/i, 'Baixando o instalador'],
  [/Successfully verified installer hash/i, 'Instalador verificado'],
  [/Starting package install/i, 'Instalando'],
  [/Successfully installed/i, 'Instalado']
];

export interface PlannedPackage {
  id: string;
  name: string;
  installed: string;
  available: string;
}

/**
 * Acompanha a saída do winget enquanto ele roda e, no fim, decide o resultado de cada programa. O que vale como resultado é a
 * nova listagem do winget depois da execução (um programa que saiu da lista foi atualizado); a saída só explica o porquê.
 */
export class UpgradeTracker {
  readonly packages: UpgradePackage[];
  readonly log: string[] = [];
  private readonly blocks = new Map<string, string[]>();
  current: string | null = null;
  activity: string | null = null;

  /**
   * `single`: a operação é de UM programa só (`--id`). Nesse caso o winget não numera o programa ("(1/3) ..."), então a saída inteira
   * pertence a ele desde o começo, com ou sem uma linha de cabeçalho.
   */
  constructor(planned: readonly PlannedPackage[], options: { single?: boolean } = {}) {
    this.packages = planned.map((p) => ({ id: p.id, name: p.name, from: p.installed, to: p.available, status: 'pending', message: null, needsRestart: false }));
    const only = options.single && this.packages.length === 1 ? this.packages[0] : undefined;
    if (only) {
      only.status = 'running';
      this.current = only.id;
      this.activity = `Processando ${only.name}`;
      this.blocks.set(only.id, []);
    }
  }

  /** Lê uma linha da saída. Devolve true quando algo que a tela mostra mudou. */
  feed(raw: string): boolean {
    if (BAR.test(raw)) {
      const size = SIZE.exec(raw);
      this.activity = size ? `Baixando ${this.currentName()}: ${size[1]} de ${size[2]}` : `Baixando ${this.currentName()}`;
      return true;
    }
    const line = clean(raw);
    if (line === '' || SPINNER.test(line)) return false;

    const header = HEADER.exec(line);
    if (header) {
      const id = header[4] ?? '';
      if (!WINGET_ID.test(id)) return this.record(line);
      this.closeCurrent();
      const name = clean((header[3] ?? '').replace(/^\S+\s+/, ''), 100) || id;
      const version = /(\S+)\s*$/.exec((header[5] ?? '').trim())?.[1] ?? '—';
      let pkg = this.packages.find((p) => p.id === id);
      if (!pkg) {
        // Um programa que apareceu depois da lista confirmada: entra no resultado, dito como tal.
        pkg = { id, name, from: '—', to: version, status: 'pending', message: null, needsRestart: false };
        this.packages.push(pkg);
      }
      pkg.status = 'running';
      this.current = id;
      this.activity = `Processando ${pkg.name}`;
      this.blocks.set(id, [line]);
      this.record(line);
      return true;
    }

    this.record(line);
    if (this.current) this.blocks.get(this.current)?.push(line);
    for (const [rx, text] of ACTIVITY) {
      if (rx.test(line)) {
        this.activity = `${text}: ${this.currentName()}`;
        break;
      }
    }
    return true;
  }

  /** O winget terminou: fecha o último programa (resultado provisório). */
  end(): void {
    this.closeCurrent();
    this.current = null;
    this.activity = null;
  }

  /**
   * Decide o resultado final. `listedAfter` = os ids que o winget ainda lista como atualizáveis DEPOIS da execução, ou null se não
   * foi possível conferir (então vale só o que a saída disse, sem afirmar mais).
   */
  finalize(listedAfter: ReadonlySet<string> | null): void {
    for (const pkg of this.packages) {
      const info = explain(this.blocks.get(pkg.id) ?? []);
      if (listedAfter === null) {
        if (pkg.status === 'pending' || pkg.status === 'running') {
          pkg.status = 'skipped';
          pkg.message = 'O winget não chegou a processar este programa, e não deu para conferir o resultado depois.';
        }
        pkg.needsRestart ||= info.needsRestart;
        continue;
      }
      if (!listedAfter.has(pkg.id)) {
        // A saída nunca mostrou este programa, mas ele já não aparece como atualizável: pode ter sido atualizado por outro caminho nesse meio-tempo.
        const unseen = pkg.status === 'pending';
        pkg.status = 'updated';
        pkg.message = info.needsRestart
          ? 'Atualizado. O instalador pede para reiniciar o computador para concluir.'
          : unseen
            ? 'Não apareceu na saída do winget, mas já não consta na lista de atualizações.'
            : null;
        pkg.needsRestart = info.needsRestart;
      } else if (pkg.status === 'pending' || pkg.status === 'running') {
        pkg.status = 'skipped';
        pkg.message = info.message ?? 'O winget não chegou a processar este programa nesta execução.';
      } else {
        pkg.status = info.failure ? 'failed' : 'skipped';
        pkg.message = info.message ?? (info.failure ? 'O winget não conseguiu atualizar este programa. Use o atualizador do fabricante.' : 'O winget não atualizou este programa nesta execução. Tente de novo ou use o atualizador do fabricante.');
        pkg.needsRestart = info.needsRestart;
      }
    }
  }

  summary(): { updated: number; failed: number; skipped: number } {
    const count = (s: UpgradePackage['status']) => this.packages.filter((p) => p.status === s).length;
    return { updated: count('updated'), failed: count('failed'), skipped: count('skipped') + count('pending') + count('running') };
  }

  private currentName(): string {
    return this.packages.find((p) => p.id === this.current)?.name ?? 'programa';
  }

  private record(line: string): boolean {
    this.log.push(line);
    if (this.log.length > LOG_MAX_LINES) this.log.splice(0, this.log.length - LOG_MAX_LINES);
    return true;
  }

  /** Resultado provisório do programa que acabou (a conferência final vem depois). */
  private closeCurrent(): void {
    if (!this.current) return;
    const pkg = this.packages.find((p) => p.id === this.current);
    const block = this.blocks.get(this.current) ?? [];
    if (pkg && pkg.status === 'running') {
      const info = explain(block);
      pkg.status = block.some((l) => SUCCESS.test(l)) && !info.failure ? 'updated' : info.failure ? 'failed' : 'skipped';
      if (pkg.status !== 'updated') pkg.message = info.message;
      pkg.needsRestart = info.needsRestart;
    }
  }
}

/* ───────── O processo do winget ───────── */

export interface UpgradeProcessResult {
  exitCode: number | null;
  timedOut: boolean;
  /** O winget não pôde ser iniciado (arquivo ausente, sem permissão...). */
  spawnError: string | null;
}

export interface UpgradeProcess {
  run(args: readonly string[], onLine: (line: string) => void): Promise<UpgradeProcessResult>;
}

/** Roda o winget real, lendo a saída linha a linha (o winget separa o progresso com "\r"). */
export class SpawnUpgradeProcess implements UpgradeProcess {
  constructor(
    private readonly exe: () => string | null = () => wingetPath(),
    private readonly timeoutMs: number = UPGRADE_TIMEOUT_MS
  ) {}

  run(args: readonly string[], onLine: (line: string) => void): Promise<UpgradeProcessResult> {
    const exe = this.exe();
    if (!exe) return Promise.resolve({ exitCode: null, timedOut: false, spawnError: 'O winget não foi encontrado neste computador.' });
    return new Promise((resolve) => {
      let finished = false;
      let timedOut = false;
      const done = (result: UpgradeProcessResult): void => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        resolve(result);
      };
      let child: ChildProcessByStdio<null, Readable, Readable>;
      try {
        child = spawn(exe, [...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (error) {
        resolve({ exitCode: null, timedOut: false, spawnError: error instanceof Error ? clean(error.message, 160) : 'Não foi possível iniciar o winget.' });
        return;
      }
      const decoders = { out: new StringDecoder('utf8'), err: new StringDecoder('utf8') };
      const pending = { out: '', err: '' };
      const feed = (which: 'out' | 'err', chunk: Buffer): void => {
        const parts = (pending[which] + decoders[which].write(chunk)).split(/\r\n|\n|\r/);
        pending[which] = parts.pop() ?? '';
        for (const part of parts) onLine(part);
      };
      child.stdout.on('data', (c: Buffer) => feed('out', c));
      child.stderr.on('data', (c: Buffer) => feed('err', c));
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, this.timeoutMs);
      child.on('error', (error) => done({ exitCode: null, timedOut: false, spawnError: clean(error.message, 160) }));
      child.on('close', (code) => {
        for (const which of ['out', 'err'] as const) {
          const rest = pending[which] + decoders[which].end();
          if (rest) onLine(rest);
        }
        done({ exitCode: code, timedOut, spawnError: null });
      });
    });
  }
}
