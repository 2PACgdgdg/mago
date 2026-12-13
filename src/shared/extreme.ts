/**
 * MODO EXTREMO (Etapa 5) — aplica, em um fluxo guiado, a receita MAGO TWEAKS (a otimizacao "pesada"): o
 * playbook ReviOS pelo motor AME e, por cima, um punhado de ajustes manuais e uma limpeza.
 *
 * Este modulo e PURO (sem Node, sem Electron): descreve O QUE o Modo Extremo faz, de onde vem cada arquivo e
 * qual o hash fixado de cada um. O processo principal (src/main/extreme) e a interface (pages/app/Extremo.tsx)
 * leem daqui; os testes conferem a lista. Nada aqui baixa, executa ou altera o Windows.
 *
 * DIFERENCA DE PROPOSITO para o catalogo de acoes (src/main/actions/catalog.ts): aquelas acoes sao de baixo
 * risco, conferidas e REVERSIVEIS uma a uma. O Modo Extremo e o oposto: ele roda codigo de TERCEIROS (ReviOS +
 * AME, codigo aberto e auditavel) com o maior privilegio do Windows (TrustedInstaller), REMOVE o antivirus e
 * outros componentes, exige reinicios e NAO tem botao de desfazer. Por isso vive separado, atras de um aviso
 * forte e de uma confirmacao digitada, e nunca entra no plano automatico nem no perfil Trabalho.
 *
 * O QUE E COPIADO DO PC DO USUARIO: a selecao exata do ReviOS 26.04 (REVIOS_OPTIONS) e os ajustes extras
 * (EXTREME_TWEAKS) foram lidos do proprio computador, onde a receita Mago Tweaks ja
 * tinha sido aplicada (registro AME em C:\ProgramData\AME e chaves do Windows). O arquivo do playbook fixado abaixo confere, byte a
 * byte, com o que ficou guardado nesse PC e com o release oficial no GitHub.
 */

import { z } from 'zod';
import type { ExtremeFacts, PlaybookVersion } from './extreme-recipe';

/* ───────── Downloads fixados (hash conferido por humano em 2026-11-29) ───────── */

/** 'rufus' e 'fido' são da Instalação limpa (shared/install-media.ts) e 'presentmon' do Placar de FPS (shared/fps.ts): o mesmo baixador com hash fixado. */
export type DownloadId = 'ame-cli' | 'revios-playbook' | 'revios-source' | 'revision-tool' | 'sevenzip' | 'rufus' | 'fido' | 'presentmon';

export interface PinnedDownload {
  id: DownloadId;
  /** Nome do arquivo salvo em disco. */
  fileName: string;
  /** URL oficial. So estas sao aceitas; qualquer redirecionamento para fora delas aborta o download. */
  url: string;
  /** Host(s) oficiais que o redirecionamento pode alcancar (GitHub serve os releases a partir de outro dominio). */
  allowedHosts: readonly string[];
  /** SHA-256 em minusculas. O arquivo baixado SO e usado se o hash bater exatamente. */
  sha256: string;
  /** Tamanho exato em bytes (confere antes mesmo do hash, para abortar cedo um download trocado). */
  sizeBytes: number;
  /** De onde vem e para que serve, em linguagem simples. */
  note: string;
}

/**
 * As tres pecas. Versoes CONGELADAS de proposito: sao exatamente as da receita Mago Tweaks aplicada neste PC
 * (AME 0.8.4 + ReviOS 26.04). Atualizar qualquer uma exige reconferir o hash a mao e rever a lista de opcoes.
 */
export const EXTREME_DOWNLOADS: readonly PinnedDownload[] = [
  {
    id: 'ame-cli',
    fileName: 'CLI-Standalone.zip',
    url: 'https://github.com/Ameliorated-LLC/trusted-uninstaller-cli/releases/download/0.8.4/CLI-Standalone.zip',
    allowedHosts: ['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'],
    sha256: '70e4946b52c9384ca88730c0dd25646defc63affdef7acadd69cb6317f21825a',
    sizeBytes: 9_548_697,
    note: 'Motor do AME Wizard (projeto Ameliorated, codigo aberto, licenca MIT), versao de linha de comando 0.8.4. E ele que aplica o playbook ReviOS, sem a janela do assistente.'
  },
  {
    id: 'revios-playbook',
    fileName: 'Revi-PB-26.04.apbx',
    url: 'https://github.com/meetrevision/playbook/releases/download/26.04/Revi-PB-26.04.apbx',
    allowedHosts: ['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'],
    sha256: '03c74cf3baecb869e4300b65d6340246a494d135c4f5d081a3abdc055ddd32c1',
    sizeBytes: 1_179_888,
    note: 'Playbook ReviOS 26.04 (grupo Revision, licenca CC BY-SA 4.0). E a lista de alteracoes que o AME executa. Este arquivo confere, byte a byte, com o que o Mago Tweaks aplicou neste PC.'
  },
  {
    id: 'sevenzip',
    fileName: '7za.exe',
    url: 'https://raw.githubusercontent.com/Ameliorated-LLC/trusted-uninstaller-cli/0.8.4/TrustedUninstaller.CLI/Properties/resources/7za.exe',
    allowedHosts: ['raw.githubusercontent.com'],
    sha256: '22709ad7f3ec4c27517fc360194e174394bfa3f09ccff5e013521ec306dc2df9',
    sizeBytes: 1_269_760,
    note: 'Descompactador 7-Zip (7za.exe) que acompanha o AME. Abre o pacote do playbook, que vem protegido pela senha "malte".'
  },
  {
    id: 'revios-source',
    fileName: 'ReviOS-26.10-src.zip',
    url: 'https://codeload.github.com/meetrevision/playbook/zip/refs/tags/26.10',
    allowedHosts: ['codeload.github.com'],
    sha256: 'a43c13fd4dbce68e8fb4dd108dcca6314b1e3f9c9a9a9ce3366b736963578861',
    sizeBytes: 1_493_168,
    note: 'Codigo-fonte oficial do ReviOS 26.10 (tag 26.10, commit 3c2c973c, no GitHub do projeto). O Mago monta o playbook a partir dele do mesmo jeito que o workflow oficial do projeto, porque o arquivo pronto do 26.10 so e publicado fora do GitHub, atras de verificacao anti-robo.'
  },
  {
    id: 'revision-tool',
    fileName: 'RevisionTool-Setup.exe',
    url: 'https://github.com/meetrevision/revision-tool/releases/download/2.13.0/RevisionTool-Setup.exe',
    allowedHosts: ['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'],
    sha256: '776d79a087705cd1125f675321e5e08996c7a1d6bcd44eed2c6b217d0e941bda',
    sizeBytes: 33_091_897,
    note: 'Revision Tool 2.13.0, a ferramenta do ReviOS que o playbook 26.10 usa (a mesma versao que acompanha o arquivo oficial do 26.10, com o mesmo SHA-256 publicado nas notas da versao).'
  }
];

/**
 * ReviOS 26.10 (aceita o Windows 11 26H1 e 26H2, que o 26.04 recusa). O projeto nao publica o arquivo pronto no GitHub (o
 * link oficial passa por verificacao anti-robo, que o Mago nao contorna). Por isso o Mago MONTA a pasta do playbook igual ao
 * workflow oficial (.github/workflows/main.yml do projeto): a pasta src/ da tag 26.10, a versao "26.10" no playbook.conf e
 * no FINALIZE.cmd, e o RevisionTool-Setup.exe em Executables. As opcoes do 26.10 sao as mesmas do 26.04 (conferido em
 * 2026-12-13); muda a lista de versoes do Windows aceitas. O AME recebe uma PASTA, entao o .apbx nao e necessario.
 */
export const REVIOS_2610 = {
  version: '26.10',
  /** Pasta de topo dentro do zip da tag. */
  zipRoot: 'playbook-26.10',
  /** SHA-256 do arquivo pronto publicado pelo projeto (fora do GitHub), para referencia. */
  officialApbxSha256: '7698b591b0b2d46bc99b3ffe9dbd7ec560a3fbee3ec8dee2731caead5546c74a',
  releaseUrl: 'https://github.com/meetrevision/playbook/releases/tag/26.10'
} as const;

/** Os arquivos que cada versao do ReviOS precisa (alem do AME e do 7za, comuns as duas). */
export const PLAYBOOK_DOWNLOADS: Readonly<Record<'26.04' | '26.10', readonly DownloadId[]>> = {
  '26.04': ['revios-playbook', 'ame-cli', 'sevenzip'],
  '26.10': ['revios-source', 'revision-tool', 'ame-cli', 'sevenzip']
};

export const getDownload = (id: DownloadId): PinnedDownload => {
  const d = EXTREME_DOWNLOADS.find((x) => x.id === id);
  if (!d) throw new Error(`Download desconhecido: ${id}`);
  return d;
};

/** Senha fixa do pacote .apbx, documentada no README do proprio AME (publica, nao e segredo). */
export const PLAYBOOK_PASSWORD = 'malte';

/** Nome do executavel dentro do CLI-Standalone.zip, chamado como `TrustedUninstaller.CLI.exe "<pasta>" <opcoes...>`. */
export const AME_CLI_EXE = 'TrustedUninstaller.CLI.exe';

/* ───────── Opcoes do ReviOS (a selecao EXATA do Mago Tweaks, lida deste PC) ───────── */

export interface ReviosOption {
  /** Nome interno que o AME recebe na linha de comando. */
  name: string;
  label: string;
  /** O que essa opcao faz, em uma frase. */
  does: string;
  /** Reduz a seguranca do Windows de forma relevante. */
  weakensSecurity?: boolean;
}

/**
 * As 15 opcoes que o Mago Tweaks marcou neste PC (lidas do registro AME: HKLM\SOFTWARE\AME\Playbooks\Applied).
 * O ReviOS aplica MUITO alem disto por padrao (plano de energia Ultra Performance, dezenas de servicos e tarefas,
 * telemetria, Game DVR, VBS/HVCI, agendador, etc.); essas partes nao sao opcionais e vem sempre. Estas 15 sao as
 * escolhas que o assistente oferece, e aqui elas ficam iguais ao que foi feito neste computador.
 */
export const REVIOS_OPTIONS: readonly ReviosOption[] = [
  { name: 'disable-defender', label: 'Remover o Windows Defender', does: 'Desativa e remove o antivírus do Windows (Microsoft Defender). O PC fica sem antivírus até você instalar outro.', weakensSecurity: true },
  { name: 'disable-hibernate', label: 'Desativar a hibernação', does: 'Desliga a hibernação e a Inicialização Rápida e libera o espaço do arquivo de hibernação.' },
  { name: 'remove-edge', label: 'Remover o Microsoft Edge', does: 'Desinstala o navegador Edge e seus componentes.' },
  { name: 'remove-onedrive', label: 'Remover o OneDrive', does: 'Desinstala o OneDrive. Arquivos já sincronizados na nuvem não são apagados, mas o app sai.' },
  { name: 'remove-winsxs-ai', label: 'Remover a IA (Recall e Copilot)', does: 'Remove os componentes de IA do Windows (Recall e Copilot).' },
  { name: 'remove-teams', label: 'Remover o Microsoft Teams', does: 'Desinstala o Teams que vem com o Windows.' },
  { name: 'remove-appx-photos', label: 'Remover o app Fotos', does: 'Remove o aplicativo Microsoft Fotos.' },
  { name: 'remove-appx-devhome', label: 'Remover o Dev Home', does: 'Remove o aplicativo Dev Home.' },
  { name: 'remove-appx-xbox', label: 'Remover os apps do Xbox', does: 'Remove os aplicativos do Xbox (loja, Game Bar e afins).' },
  { name: 'remove-appx-yourphone', label: "Remover o 'Vincular ao Celular'", does: 'Remove o aplicativo Vincular ao Celular (Your Phone).' },
  { name: 'configure-darkmode', label: 'Ativar o tema escuro', does: 'Liga o tema escuro do Windows.' },
  { name: 'configure-lcm', label: 'Menu de contexto clássico', does: 'Volta o menu do botão direito ao formato antigo (Windows 10).' },
  { name: 'configure-te', label: 'Desativar a transparência', does: 'Desliga os efeitos de transparência da interface.' },
  { name: 'remove-pinned-items-startmenu', label: 'Limpar o menu Iniciar', does: 'Remove os itens fixados no menu Iniciar.' },
  { name: 'disable-automatic-maintenance', label: 'Desativar a manutenção automática', does: 'Desliga a manutenção automática agendada do Windows.' }
];

/** As opcoes como o AME CLI as recebe: `TrustedUninstaller.CLI.exe "<pasta>" disable-defender disable-hibernate ...`. */
export const REVIOS_OPTION_NAMES: readonly string[] = REVIOS_OPTIONS.map((o) => o.name);

/* ───────── Ajustes extras (o que o Mago Tweaks faz ALEM do ReviOS) ───────── */

export type TweakRisk = 'alto' | 'medio' | 'baixo';

export interface ExtremeTweak {
  id: string;
  label: string;
  /** O que muda, em linguagem simples. */
  does: string;
  /** Por que o Mago Tweaks faz isso (o ganho alegado). */
  why: string;
  risk: TweakRisk;
  /** O Mago sabe guardar o valor anterior e desfazer este ajuste? */
  reversible: boolean;
  /** Precisa de administrador. */
  requiresAdmin: boolean;
  /** Reiniciar para valer. */
  needsRestart: boolean;
}

/**
 * Ajustes que NAO vieram do playbook ReviOS (nao aparecem no log do AME deste PC), feitos a mao ou por outra
 * ferramenta. Cada um e aplicado por um script proprio do Mago (resources/scripts/extreme-*.ps1), com leitura
 * antes/depois e com o valor anterior guardado quando da para desfazer. A limpeza de cache e a unica irreversivel.
 */
export const EXTREME_TWEAKS: readonly ExtremeTweak[] = [
  {
    id: 'gpu-lock-pstate',
    label: 'Travar a placa de vídeo no desempenho máximo',
    does: 'Escreve DisableDynamicPState = 1 na chave da GeForce no registro, impedindo a placa de baixar o clock quando está ociosa. Ela passa a ficar sempre no estado de desempenho (P0).',
    why: 'Evita a micro-oscilação de clock ao abrir o jogo. Em troca, a placa gasta mais energia e esquenta mais mesmo parada.',
    risk: 'medio',
    reversible: true,
    requiresAdmin: true,
    needsRestart: true
  },
  {
    id: 'cpu-mitigations-off',
    label: 'Desligar as proteções do processador (Spectre/Meltdown)',
    does: 'Escreve FeatureSettingsOverride = 3 e FeatureSettingsOverrideMask = 3 no Gerenciamento de Memória, desativando as atenuações de segurança da CPU.',
    why: 'Remove uma pequena perda de desempenho dessas proteções. Em troca, reabre falhas de segurança conhecidas (Spectre, Meltdown e parentes).',
    risk: 'alto',
    reversible: true,
    requiresAdmin: true,
    needsRestart: true
  },
  {
    id: 'uac-off',
    label: 'Desligar o UAC (Controle de Conta de Usuário)',
    does: 'Escreve EnableLUA = 0 e ConsentPromptBehaviorAdmin = 0 no registro, desligando o aviso "Deseja permitir que este app faça alterações?". Todo programa passa a rodar como administrador sem pedir.',
    why: 'Acaba com os avisos de permissão. Em troca, qualquer programa (inclusive um malicioso) ganha acesso total ao sistema sem aviso nenhum. Não dá FPS.',
    risk: 'alto',
    reversible: true,
    requiresAdmin: true,
    needsRestart: true
  },
  {
    id: 'mpo-off',
    label: 'Desativar o MPO (Multiplane Overlay)',
    does: 'Escreve OverlayTestMode = 5 na chave do DWM, desligando o Multiplane Overlay.',
    why: 'Costuma corrigir piscadas e artefatos de tela em alguns PCs. Não é ganho de FPS; é mais estabilidade de imagem.',
    risk: 'baixo',
    reversible: true,
    requiresAdmin: true,
    needsRestart: true
  },
  {
    id: 'paging-executive-off',
    label: 'Manter o núcleo do Windows na memória',
    does: 'Escreve DisablePagingExecutive = 1 no Gerenciamento de Memória: os drivers e o núcleo do Windows ficam sempre na RAM, sem ir para o arquivo de paginação.',
    why: 'Evita que o Windows busque partes de si mesmo no disco depois de um tempo parado. O efeito costuma ser pequeno e só aparece quando a RAM está quase cheia; em troca, essa parte da memória fica sempre ocupada.',
    risk: 'baixo',
    reversible: true,
    requiresAdmin: true,
    needsRestart: true
  },
  {
    id: 'clean-caches',
    label: 'Limpar Prefetch, cache de shaders e temporários',
    does: 'Apaga o Prefetch do Windows, o cache de shaders da NVIDIA (DXCache e GLCache), os temporários e a Lixeira.',
    why: 'Libera espaço. Atenção: não dá FPS; pelo contrário, apagar o cache de shaders faz os primeiros minutos de jogo engasgarem enquanto a placa recompila, e apagar o Prefetch deixa os programas abrirem mais devagar nas primeiras vezes.',
    risk: 'baixo',
    reversible: false,
    requiresAdmin: true,
    needsRestart: false
  }
];

/* ───────── Fases do fluxo (o que a tela mostra, em ordem) ───────── */

export type ExtremePhaseId =
  | 'intro'
  | 'confirm'
  | 'download'
  | 'prepare-defender'
  | 'apply-revios'
  | 'reboot'
  | 'apply-tweaks'
  | 'clean'
  | 'done';

export interface ExtremePhase {
  id: ExtremePhaseId;
  title: string;
  summary: string;
}

export const EXTREME_PHASES: readonly ExtremePhase[] = [
  { id: 'intro', title: 'O que o Modo Extremo faz', summary: 'A lista completa de tudo o que será feito, com os riscos.' },
  { id: 'confirm', title: 'Confirmação', summary: 'Ponto de restauração, aviso de segurança e a frase que você digita para liberar.' },
  { id: 'download', title: 'Baixar as ferramentas', summary: 'ReviOS, AME e o descompactador, dos sites oficiais, com o hash conferido.' },
  { id: 'prepare-defender', title: 'Preparar o Windows', summary: 'Desligar as quatro chaves da Segurança do Windows (passo manual exigido pela Microsoft).' },
  { id: 'apply-revios', title: 'Aplicar o ReviOS', summary: 'O AME aplica o playbook. O PC vai reiniciar sozinho uma ou mais vezes.' },
  { id: 'reboot', title: 'Reinícios', summary: 'O processo continua sozinho depois de cada reinício.' },
  { id: 'apply-tweaks', title: 'Ajustes extras', summary: 'Os ajustes que o Mago Tweaks faz além do ReviOS.' },
  { id: 'clean', title: 'Limpeza', summary: 'Prefetch, cache de shaders, temporários e Lixeira.' },
  { id: 'done', title: 'Pronto', summary: 'Resumo do que foi feito e do que ficou diferente.' }
];

/** A frase exata que a pessoa precisa digitar para liberar a execucao real (a interface compara sem diferenciar maiusculas e espacos nas pontas). */
export const EXTREME_CONFIRM_PHRASE = 'EU ENTENDO OS RISCOS';

/* ───────── Estado que a tela e o processo trocam ───────── */

export type ExtremeStepStatus = 'pending' | 'running' | 'done' | 'skipped' | 'failed' | 'declined' | 'simulated' | 'reverted';

export interface ExtremeDownloadState {
  id: DownloadId;
  label: string;
  status: 'pending' | 'downloading' | 'done' | 'failed';
  /** Bytes baixados ate agora e o total esperado (do manifesto fixado). */
  bytes: number;
  totalBytes: number;
  detail: string;
}

export interface ExtremeToggleState {
  id: 'realtime' | 'cloud' | 'samples' | 'tamper';
  label: string;
  /** Ainda ligada (a pessoa precisa desligar na Seguranca do Windows). */
  on: boolean;
}

export interface ExtremeTweakState {
  id: string;
  label: string;
  status: ExtremeStepStatus;
  detail: string;
  /** O Mago consegue desfazer este ajuste (foi aplicado e ha valor anterior guardado). */
  canRevert: boolean;
  irreversible: boolean;
}

export interface ExtremeState {
  phase: ExtremePhaseId;
  /** O processo ja roda como administrador? (se nao, os ajustes pedem o UAC). */
  isElevated: boolean | null;
  downloads: ExtremeDownloadState[];
  /** Ha um Windows Defender ativo neste PC? (num PC ja "ameliorado" nao ha). */
  defenderPresent: boolean | null;
  toggles: ExtremeToggleState[];
  tweaks: ExtremeTweakState[];
  /** Mensagem geral do momento (o que esta acontecendo, ou por que parou). */
  note: string | null;
  /** Uma operacao (download, aplicar, desfazer) esta em andamento. */
  busy: boolean;
  /**
   * A receita Mago Tweaks NESTE PC, lida (nunca aplicada) ao abrir a tela: o ReviOS que o AME registrou e quais ajustes de
   * registro estão valendo. Serve para manter a otimização "fixa": se algo saiu (ex.: atualizar o driver da NVIDIA recria a
   * chave da placa), a tela mostra e oferece reaplicar. null = ainda não lida.
   */
  recipe: ExtremeRecipe | null;
  /** O que foi lido deste PC para montar a receita adaptada (somente leitura). null = ainda não lido. */
  facts: ExtremeFacts | null;
  /** Qual ReviOS este Windows aceita (pelo build); null = nenhum, ou o build ainda não foi lido. */
  playbook: PlaybookVersion | null;
}

export interface ExtremeRecipe {
  /** O ReviOS aplicado pelo AME; null se não há playbook registrado. */
  revios: { version: string; options: number; identical: boolean } | null;
  /** Ajustes de registro aplicados agora, de quantos. */
  tweaksApplied: number;
  tweaksTotal: number;
  /** Ids dos ajustes de registro que NÃO estão valendo (os que "saíram"). */
  missing: string[];
  checkedAt: number;
}

export const EXTREME_TOGGLE_LABEL: Record<ExtremeToggleState['id'], string> = {
  realtime: 'Proteção em tempo real',
  cloud: 'Proteção fornecida pela nuvem',
  samples: 'Envio automático de amostras',
  tamper: 'Proteção contra adulteração'
};

/* ───────── Validacao dos pedidos da interface ───────── */

/** Compara a frase digitada com a de confirmacao, ignorando maiusculas/minusculas e espacos nas pontas. */
export function confirmPhraseMatches(typed: string): boolean {
  return typed.trim().toLocaleUpperCase('pt-BR') === EXTREME_CONFIRM_PHRASE.toLocaleUpperCase('pt-BR');
}

const TWEAK_IDS_ALL = EXTREME_TWEAKS.map((t) => t.id) as [string, ...string[]];

/** Pedido para aplicar os ajustes extras (nunca o ReviOS): quais ajustes, se cria ponto de restauracao, e a frase. */
export const extremeApplyTweaksSchema = z.object({
  tweakIds: z.array(z.enum(TWEAK_IDS_ALL)).min(1, 'Escolha ao menos um ajuste.').max(EXTREME_TWEAKS.length),
  restorePoint: z.boolean(),
  confirmPhrase: z.string().max(200),
  /** Simulacao: le e mostra os comandos, sem alterar nada. */
  dryRun: z.boolean().default(false)
});
export type ExtremeApplyTweaksInput = z.infer<typeof extremeApplyTweaksSchema>;

/**
 * Pedido para preparar/aplicar o ReviOS (a parte que exige um PC novo): a frase, a receita ("exact" so para administrador) e as
 * opcoes do ReviOS marcadas na tela. O processo principal confere a escolha contra a receita deste PC (itens travados nao mudam).
 */
export const extremeReviosSchema = z.object({
  confirmPhrase: z.string().max(200),
  mode: z.enum(['adapted', 'exact']).default('adapted'),
  options: z.array(z.enum(REVIOS_OPTION_NAMES as [string, ...string[]])).max(REVIOS_OPTION_NAMES.length).default([])
});
export type ExtremeReviosInput = z.infer<typeof extremeReviosSchema>;

export const extremeRevertSchema = z.object({ tweakId: z.enum(TWEAK_IDS_ALL) });
export type ExtremeRevertInput = z.infer<typeof extremeRevertSchema>;

/** Avisos de seguranca que a tela mostra em destaque, sempre, antes de qualquer execucao. */
export const EXTREME_WARNINGS: readonly string[] = [
  'Isto não pode ser desfeito com um botão. O Modo Extremo reinstala partes do Windows e remove componentes; voltar atrás exige reinstalar o Windows ou restaurar um backup.',
  'O seu PC fica sem antivírus: o Windows Defender é removido, junto com o SmartScreen e a Central de Segurança. Se quiser, instale outro antivírus depois; até lá, o PC fica mais exposto.',
  'As proteções do processador contra falhas conhecidas (Spectre/Meltdown) e a segurança por virtualização (VBS/Integridade de memória) são desligadas.',
  'Isto usa o ReviOS e o AME, programas de terceiros com código aberto, baixados dos sites oficiais. O Mago confere o hash de cada arquivo antes de usar, mas quem assume o resultado é você.',
  'O computador vai reiniciar sozinho uma ou mais vezes durante o processo. Salve o que estiver aberto antes de começar.',
  'Faça um backup dos seus arquivos importantes antes. O ponto de restauração do Windows ajuda a voltar alguns ajustes, mas não desfaz a remoção de componentes.'
];
