import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { AME_CLI_EXE, PLAYBOOK_PASSWORD, REVIOS_2610, REVIOS_OPTION_NAMES } from '@shared/extreme';

/**
 * Monta a pasta do playbook ReviOS 26.10 a partir do código-fonte oficial (zip da tag 26.10 já extraído em `extractedDir`),
 * repetindo os passos do workflow oficial do projeto (.github/workflows/main.yml):
 *   1. a pasta src/ vira a pasta do playbook;
 *   2. a versão "26.10" entra no playbook.conf (<Version>) e no FINALIZE.cmd (set version=);
 *   3. o RevisionTool-Setup.exe (2.13.0, hash conferido) vai para Executables/.
 * Não executa nada: só copia e escreve arquivos na pasta de trabalho do Mago.
 */
export function assembleRevios2610(extractedDir: string, revisionToolExe: string, playbookDir: string): { ok: true } | { ok: false; message: string } {
  const src = path.join(extractedDir, REVIOS_2610.zipRoot, 'src');
  const conf = path.join(src, 'playbook.conf');
  const finalize = path.join(src, 'Executables', 'FINALIZE.cmd');
  if (!existsSync(conf) || !existsSync(finalize)) return { ok: false, message: 'O código-fonte do ReviOS 26.10 não tem a estrutura esperada (playbook.conf e Executables\\FINALIZE.cmd).' };
  if (!existsSync(revisionToolExe)) return { ok: false, message: 'O instalador do Revision Tool não foi baixado.' };
  rmSync(playbookDir, { recursive: true, force: true });
  mkdirSync(path.dirname(playbookDir), { recursive: true });
  cpSync(src, playbookDir, { recursive: true });
  const confOut = path.join(playbookDir, 'playbook.conf');
  const confText = readFileSync(confOut, 'utf8');
  if (!/<Version>.*<\/Version>/.test(confText)) return { ok: false, message: 'O playbook.conf do ReviOS 26.10 não tem a versão no lugar esperado.' };
  writeFileSync(confOut, confText.replace(/<Version>.*<\/Version>/, `<Version>${REVIOS_2610.version}</Version>`), 'utf8');
  const finOut = path.join(playbookDir, 'Executables', 'FINALIZE.cmd');
  const finText = readFileSync(finOut, 'utf8');
  writeFileSync(finOut, finText.replace(/set version=.+/g, `set version=${REVIOS_2610.version}`), 'utf8');
  copyFileSync(revisionToolExe, path.join(playbookDir, 'Executables', 'RevisionTool-Setup.exe'));
  return { ok: true };
}

/**
 * Montadores (puros, sem efeitos) do fluxo que aplica o playbook ReviOS pelo motor AME. Tudo o que decide
 * "qual comando rodar" fica aqui, testavel; quem executa de verdade (processo elevado, console visivel) e o
 * ExtremeService. NENHUMA string vem da interface: os caminhos sao montados pelo processo principal e as
 * opcoes do ReviOS sao a lista fixa de @shared/extreme.
 */

/** Argumentos do 7za.exe para extrair um .zip comum (o CLI do AME) para uma pasta. */
export function unzipCliArgs(zipPath: string, destDir: string): string[] {
  return ['x', zipPath, `-o${destDir}`, '-y'];
}

/**
 * Argumentos do 7za.exe para extrair o pacote do playbook (.apbx), que vem protegido pela senha publica
 * "malte" (documentada no README do AME). `-aoa` sobrescreve se ja existir.
 */
export function unpackPlaybookArgs(apbxPath: string, destDir: string): string[] {
  return ['x', apbxPath, `-p${PLAYBOOK_PASSWORD}`, `-o${destDir}`, '-y', '-aoa'];
}

/**
 * Argumentos do TrustedUninstaller.CLI.exe: a pasta do playbook extraido, seguida das opcoes marcadas (a
 * selecao EXATA do Mago Tweaks). Sem opcoes, o CLI aplicaria os padroes do playbook; aqui sempre
 * passamos a lista fixa para o resultado ser o mesmo deste PC.
 */
export function ameCliArgs(playbookFolder: string, options: readonly string[] = REVIOS_OPTION_NAMES): string[] {
  return [playbookFolder, ...options];
}

/** Caminho do executavel do CLI dentro da pasta onde o CLI-Standalone.zip foi extraido. */
export function ameCliPath(cliDir: string): string {
  return path.join(cliDir, AME_CLI_EXE);
}

/**
 * O AME CLI exige as QUATRO chaves da Seguranca do Windows desligadas antes de aplicar (fica em loop lendo
 * o teclado ate estarem). Lemos o mesmo que o codigo do AME le (GetDefenderToggles), para a tela do Mago
 * dizer exatamente o que ainda falta desligar. `true` = a chave ainda esta LIGADA (precisa desligar).
 *
 * Os quatro valores, na ordem que a tela mostra:
 *  1. Protecao em tempo real (DisableRealtimeMonitoring != 1)
 *  2. Protecao via nuvem / SpyNetReporting != 0
 *  3. Envio automatico de amostras / SubmitSamplesConsent nao e 0/2/4
 *  4. Protecao contra adulteracao / TamperProtection nao e 0/4  (a Microsoft so deixa a PESSOA desligar)
 */
export interface DefenderToggle {
  id: 'realtime' | 'cloud' | 'samples' | 'tamper';
  label: string;
  /** Pergunta/ajuda do que desligar na Seguranca do Windows. */
  help: string;
}

export const DEFENDER_TOGGLES: readonly DefenderToggle[] = [
  { id: 'realtime', label: 'Protecao em tempo real', help: 'Seguranca do Windows > Protecao contra virus e ameacas > Gerenciar configuracoes.' },
  { id: 'cloud', label: 'Protecao fornecida pela nuvem', help: 'Na mesma tela, logo abaixo da protecao em tempo real.' },
  { id: 'samples', label: 'Envio automatico de amostras', help: 'Na mesma tela, abaixo da protecao via nuvem.' },
  { id: 'tamper', label: 'Protecao contra adulteracao', help: 'Na mesma tela. So voce consegue desligar: a Microsoft nao deixa nenhum programa fazer isso.' }
];

/** Resultado da leitura das quatro chaves (somente leitura; o collect roda num script proprio). */
export interface DefenderToggleState {
  id: DefenderToggle['id'];
  on: boolean;
}

/** Ainda ha alguma chave ligada? Enquanto houver, o AME CLI nao avanca. */
export function anyToggleOn(states: readonly DefenderToggleState[]): boolean {
  return states.some((s) => s.on);
}

/** Etapas do processo de aplicar o ReviOS, em ordem, para a tela acompanhar. */
export type AmeStep = 'extract-cli' | 'extract-playbook' | 'await-toggles' | 'launch' | 'running' | 'rebooting' | 'resumed' | 'finished' | 'failed';

export interface AmePlan {
  cliZip: string;
  playbookApbx: string;
  sevenZip: string;
  workDir: string;
  cliDir: string;
  playbookDir: string;
  /** ReviOS 26.10: o zip do código-fonte, onde ele é extraído e o instalador do Revision Tool. */
  sourceZip: string;
  sourceDir: string;
  revisionTool: string;
  options: readonly string[];
}

/** Monta os caminhos de trabalho a partir da pasta onde os arquivos foram baixados. */
export function buildAmePlan(input: {
  downloadsDir: string;
  workDir: string;
  cliZipName: string;
  apbxName: string;
  sevenZipName: string;
  sourceZipName?: string;
  revisionToolName?: string;
  options?: readonly string[];
}): AmePlan {
  return {
    cliZip: path.join(input.downloadsDir, input.cliZipName),
    playbookApbx: path.join(input.downloadsDir, input.apbxName),
    sevenZip: path.join(input.downloadsDir, input.sevenZipName),
    workDir: input.workDir,
    cliDir: path.join(input.workDir, 'cli'),
    playbookDir: path.join(input.workDir, 'playbook'),
    sourceZip: path.join(input.downloadsDir, input.sourceZipName ?? 'ReviOS-26.10-src.zip'),
    sourceDir: path.join(input.workDir, 'revios-src'),
    revisionTool: path.join(input.downloadsDir, input.revisionToolName ?? 'RevisionTool-Setup.exe'),
    options: input.options ?? REVIOS_OPTION_NAMES
  };
}
