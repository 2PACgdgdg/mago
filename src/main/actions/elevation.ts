import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ScriptName } from '../scan/runner';
import { powershellPath, ScriptError } from '../scan/runner';

/**
 * Elevação por UAC para uma única etapa (um script de ação).
 *
 * Como a elevação é segura:
 *  1. o processo elevado NÃO executa um arquivo: ele lê os bytes do script UMA vez, confere o SHA-256 contra o
 *     valor registrado no build e executa exatamente esses bytes, a partir da memória. Quem trocar o arquivo
 *     entre a conferência e a execução só consegue fazer a etapa falhar, nunca executar outro código;
 *  2. a linha de comando elevada é montada aqui, nunca pela interface, e só aceita argumentos de uma lista
 *     fechada (`assertSafeArgs`);
 *  3. o pedido usa o diálogo padrão do Windows (UAC). O Mago não sabe nem guarda senha de administrador;
 *  4. a saída do processo elevado só serve de registro: o resultado de verdade é conferido depois por uma
 *     nova leitura, feita sem privilégios (ver executor.ts).
 *
 * Limites conhecidos (documentados em docs/arquitetura.md): enquanto o Mago não tiver um executável assinado
 * e instalado, o diálogo do UAC mostra "Windows PowerShell" como programa; e um processo elevado não pode ser
 * encerrado por um processo sem privilégios, então "cancelar" só vale entre as etapas.
 */

export const ELEVATION_EXIT = { ok: 0, integrity: 90, error: 91, declined: 223, startFailed: 224 } as const;

/**
 * Tudo o que pode aparecer na linha de comando elevada, além do nome do script e do caminho do resultado.
 * Inclui os argumentos do Modo Extremo (extreme-tweaks.ps1): o flag -Tweak e seu id (lista fixa), e os valores
 * de -Expect/-Restore codificados com "_" (nunca vírgula, que o PowerShell leria como array na linha elevada).
 * Um valor de varios itens exige ao menos um "_", então um inteiro solto grande (ex.: 1000) continua recusado.
 * Os serviços do Windows (action-services.ps1) passam -Group <grupo fixo> e pares "Nome:Tipo[:0|1]" unidos por "_"
 * (só letras, dois-pontos, 0/1 e "_": nada que o PowerShell interprete como comando, lista ou variável).
 * A Limpeza passa: os alvos fixos da limpeza (-Targets), chaves de 16 dígitos hexadecimais (-Key/-Keys, unidas por "_"),
 * -All, e textos livres (nome, editora e pasta de um programa) SÓ em hexadecimal (-NameHex etc.), que nada interpreta.
 */
const TEMP_TARGET = '(temp-user|temp-win|prefetch|recent|nv-dxcache|nv-glcache|recycle-bin)';
const SAFE_ARG = new RegExp(
  '^(' +
    [
      '-Mode|-SchemeGuid|-ExpectedGuid|-PreviousGuid|-PreviousValue|-DryRun|-Tweak|-Expect|-Restore|-Group',
      '-Targets|-Keys|-Key|-All|-NameHex|-PublisherHex|-LocationHex',
      'apply|revert|check|remove|clean|telemetry|fax|xbox|gpu-lock-pstate|cpu-mitigations-off|uac-off|mpo-off|paging-executive-off|none',
      '(none|\\d{1,10})(_(none|\\d{1,10}))+',
      '[A-Za-z]{1,30}:(Auto|Manual|Disabled)(:[01])?(_[A-Za-z]{1,30}:(Auto|Manual|Disabled)(:[01])?)*',
      `${TEMP_TARGET}(_${TEMP_TARGET}){0,6}`,
      '[0-9a-f]{16}(_[0-9a-f]{16}){0,59}',
      '([0-9a-f]{2}){3,300}',
      '[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}',
      '\\d{1,3}'
    ].join('|') +
    ')$'
);

export function assertSafeArgs(args: readonly string[]): void {
  for (const arg of args) {
    if (!SAFE_ARG.test(arg)) throw new ScriptError('integrity', `Argumento não permitido para um script elevado: ${arg.slice(0, 30)}`);
  }
}

/** Aspas simples do PowerShell: a única mudança necessária é dobrar as aspas simples. */
const psq = (value: string): string => `'${value.replaceAll("'", "''")}'`;

/**
 * Texto que o processo elevado executa. Compacto de propósito (vai pela linha de comando).
 * Etapa 2: confere o hash dos bytes e executa esses mesmos bytes; grava a saída no arquivo de resultado.
 */
export function buildElevatedCommand(input: { scriptPath: string; sha256: string; args: readonly string[]; resultPath: string }): string {
  assertSafeArgs(input.args);
  if (!/^[0-9a-f]{64}$/.test(input.sha256)) throw new ScriptError('integrity', 'Hash inválido.');
  return [
    `$p=${psq(input.scriptPath)}`,
    `$o=${psq(input.resultPath)}`,
    '$b=[IO.File]::ReadAllBytes($p)',
    "$h=([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($b))-replace'-','').ToLower()",
    `if($h -ne ${psq(input.sha256)}){exit ${ELEVATION_EXIT.integrity}}`,
    `try{$r=(& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b))) ${input.args.join(' ')} | Out-String);[IO.File]::WriteAllText($o,$r)}catch{exit ${ELEVATION_EXIT.error}}`,
    `exit ${ELEVATION_EXIT.ok}`
  ].join(';');
}

/** Etapa 1 (sem privilégios): pede a elevação ao Windows e devolve o código de saída da etapa 2. */
export function buildLauncherCommand(stage2: string, powershell: string): string {
  const encoded = encodePowerShell(stage2);
  return [
    'try{',
    `$x=Start-Process -FilePath ${psq(powershell)} -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',${psq(encoded)} -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ErrorAction Stop;`,
    'exit $x.ExitCode',
    '}catch{',
    '$c=0;$e=$_.Exception;while($e){if($e -is [ComponentModel.Win32Exception]){$c=$e.NativeErrorCode;break};$e=$e.InnerException};',
    `if($c -eq 1223){exit ${ELEVATION_EXIT.declined}};exit ${ELEVATION_EXIT.startFailed}`,
    '}'
  ].join('');
}

/** -EncodedCommand do PowerShell: Base64 do texto em UTF-16 little-endian. */
export function encodePowerShell(command: string): string {
  return Buffer.from(command, 'utf16le').toString('base64');
}

export type ElevatedOutcome =
  | { kind: 'done'; json: unknown }
  | { kind: 'declined' }
  | { kind: 'failed'; message: string }
  | { kind: 'cancelled' };

export interface ElevatedLauncherConfig {
  scriptsDir: string;
  hashes: Readonly<Record<string, string>>;
  /** Tempo máximo para o usuário responder ao UAC e a etapa terminar. */
  timeoutMs?: number;
}

/** Lança o processo da etapa 1. Injetável nos testes. */
export type LaunchFn = (powershell: string, args: string[], timeoutMs: number, signal: AbortSignal | undefined) => Promise<{ code: number }>;

const launchWithExecFile: LaunchFn = (powershell, args, timeoutMs, signal) =>
  new Promise((resolve, reject) => {
    execFile(
      powershell,
      args,
      { windowsHide: true, timeout: timeoutMs, ...(signal ? { signal } : {}) },
      (error) => {
        if (!error) return resolve({ code: 0 });
        const e = error as NodeJS.ErrnoException & { killed?: boolean; code?: number | string };
        if (signal?.aborted) return reject(new ScriptError('cancelled', 'Cancelado.'));
        if (e.killed) return reject(new ScriptError('timeout', 'A etapa elevada excedeu o tempo limite.'));
        if (typeof e.code === 'number') return resolve({ code: e.code });
        reject(new ScriptError('spawn', 'Windows PowerShell não pôde ser iniciado.'));
      }
    );
  });

export class ElevatedLauncher {
  constructor(
    private readonly config: ElevatedLauncherConfig,
    private readonly launch: LaunchFn = launchWithExecFile
  ) {}

  async run(script: ScriptName, args: readonly string[], signal?: AbortSignal): Promise<ElevatedOutcome> {
    const scriptPath = path.join(this.config.scriptsDir, script);
    const expected = this.config.hashes[script];
    if (!expected) return { kind: 'failed', message: `O script ${script} não está registrado no build.` };

    // Conferência antecipada (a definitiva acontece dentro do processo elevado): falha rápido e sem pedir UAC.
    let content: Buffer;
    try {
      content = await readFile(scriptPath);
    } catch {
      return { kind: 'failed', message: `O script ${script} não foi encontrado.` };
    }
    if (createHash('sha256').update(content).digest('hex') !== expected) {
      return { kind: 'failed', message: `O script ${script} foi alterado e não será executado.` };
    }
    if (signal?.aborted) return { kind: 'cancelled' };

    const workDir = await mkdtemp(path.join(os.tmpdir(), 'mago-run-'));
    const resultPath = path.join(workDir, 'result.json');
    try {
      const stage2 = buildElevatedCommand({ scriptPath, sha256: expected, args, resultPath });
      const ps = powershellPath();
      const stage1 = buildLauncherCommand(stage2, ps);
      let code: number;
      try {
        ({ code } = await this.launch(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodePowerShell(stage1)], this.config.timeoutMs ?? 10 * 60_000, signal));
      } catch (error) {
        if (error instanceof ScriptError) {
          if (error.kind === 'cancelled') return { kind: 'cancelled' };
          return { kind: 'failed', message: error.message };
        }
        throw error;
      }

      if (code === ELEVATION_EXIT.declined) return { kind: 'declined' };
      if (code === ELEVATION_EXIT.startFailed) return { kind: 'failed', message: 'O Windows não conseguiu iniciar a etapa com privilégios de administrador.' };
      if (code === ELEVATION_EXIT.integrity) return { kind: 'failed', message: `O script ${script} não passou na conferência de integridade dentro do processo elevado e não foi executado.` };
      if (code !== ELEVATION_EXIT.ok) return { kind: 'failed', message: 'A etapa com privilégios de administrador terminou com erro.' };

      let text: string;
      try {
        text = (await readFile(resultPath, 'utf8')).replace(/^﻿/, '').trim();
      } catch {
        return { kind: 'failed', message: 'A etapa com privilégios de administrador não devolveu resultado.' };
      }
      try {
        return { kind: 'done', json: JSON.parse(text) as unknown };
      } catch {
        return { kind: 'failed', message: 'A etapa com privilégios de administrador devolveu um resultado ilegível.' };
      }
    } finally {
      await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
    }
  }
}
