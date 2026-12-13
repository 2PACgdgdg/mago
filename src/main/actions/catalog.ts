/**
 * Catálogo FIXO das ações que o Mago executa. É a única fonte do que pode ser aplicado: a interface
 * só envia o ID de uma recomendação, e o ID da ação vem do motor de regras, nunca da interface.
 *
 * Este módulo é puro (sem Node, sem Electron), então o motor de recomendações e os testes podem usá-lo.
 * Cada ação corresponde a um script em resources/scripts, que tem os modos `check` (somente leitura),
 * `apply` e `revert`. A lógica de decisão (é aplicável? deu certo? o que guardar para desfazer?) fica
 * aqui, em TypeScript testável; os scripts só leem e executam.
 */
import { servicesOf, type ManagedServiceDef, type ServiceGroupId } from '@shared/managed-services';
import type { ActionId, StateItem } from '@shared/optimization';
import { VISUAL_EFFECTS, parseVisualList, visualEffectLabel, type VisualEffectId } from '@shared/visual-effects';
import { formatBytes, plural } from './format';

export type ActionScriptName =
  | 'action-trim.ps1'
  | 'action-clean-temp.ps1'
  | 'action-power-max-cpu.ps1'
  | 'action-power-plan.ps1'
  | 'action-power-high-performance.ps1'
  | 'action-game-mode.ps1'
  | 'action-empty-recycle-bin.ps1'
  | 'action-services.ps1'
  | 'action-mouse-accel.ps1'
  | 'action-usb-suspend.ps1'
  | 'action-visual-effects.ps1'
  | 'action-wallpaper.ps1';

export type Raw = Record<string, unknown>;
export type UndoData = Record<string, string | number | null>;

export interface Interpretation {
  /** A condição que motivou a recomendação ainda existe, então a ação faz sentido agora. */
  applicable: boolean;
  reason: string;
  items: StateItem[];
  /** O que a simulação diria que seria feito. */
  preview: string[];
}

export interface Verification {
  ok: boolean;
  message: string;
}

export interface ActionSpec {
  id: ActionId;
  title: string;
  script: ActionScriptName;
  /** Argumentos extras do modo `check` (por exemplo, o grupo de serviços de que a ação cuida). */
  checkArgs?: string[];
  /** O ponto de restauração do Windows é OBRIGATÓRIO antes desta ação (a pessoa não pode desmarcá-lo). */
  restorePointRequired?: boolean;
  /**
   * Tipos de falha (campo `kind` do script) que significam "recusei ANTES de alterar qualquer coisa". Nesses casos o executor
   * não desfaz automaticamente: o valor lido antes poderia sobrescrever o que a pessoa mudou nesse meio-tempo.
   */
  refusalKinds?: readonly string[];
  /** Pergunta que a pessoa precisa marcar para a execução real (risco que depende de como ela usa o PC, como "não uso o Xbox"). */
  caution?: string;
  requiresAdmin: boolean;
  irreversible: boolean;
  /** Roda depois de todas as outras alterações da execução (o papel de parede do Mago fecha a otimização). */
  runLast?: boolean;
  /** Comandos do script, iguais à saída da simulação. `{scheme}` é o GUID do plano de energia. */
  commands: string[];
  measured: string[];
  notMeasured: string[];

  interpret(state: Raw): Interpretation;
  /** Argumentos do modo `apply`, ou null se o estado lido não permite montar um pedido seguro. */
  applyArgs(state: Raw): string[] | null;
  /** Valores anteriores que permitem desfazer, ou null se a ação é irreversível. */
  undoData(before: Raw): UndoData | null;
  revertArgs(undo: UndoData): string[] | null;
  /** Conferência independente: `after` é uma NOVA leitura do estado, não a resposta do script. */
  verifyApply(before: Raw, after: Raw): Verification;
  verifyRevert(undo: UndoData, after: Raw): Verification;
  /** O valor atual ainda é o que o Mago deixou? Se não, desfazer sobrescreveria uma escolha posterior. */
  stillAsLeft(undo: UndoData, current: Raw): boolean;
  /** Frase final em linguagem simples. `applied` é o estado devolvido pelo script de aplicação. */
  summarize(before: Raw, after: Raw, applied: Raw | null): string;
}

/* ───────── utilitários ───────── */

export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/* ───────── TRIM ───────── */

const trim: ActionSpec = {
  id: 'storage.enable-trim',
  title: 'Ativar o TRIM do SSD',
  script: 'action-trim.ps1',
  requiresAdmin: true,
  irreversible: false,
  commands: ['fsutil.exe behavior set DisableDeleteNotify 0'],
  measured: ['Estado do TRIM (fsutil behavior query DisableDeleteNotify), lido antes e depois'],
  notMeasured: [],

  interpret(state) {
    const v = num(state['ntfsDisableDeleteNotify']);
    if (v === null) {
      return { applicable: false, reason: 'Não foi possível ler o estado do TRIM agora.', items: [{ label: 'TRIM do NTFS', value: 'Não foi possível ler' }], preview: [] };
    }
    const items: StateItem[] = [{ label: 'TRIM do NTFS', value: v === 0 ? 'Ativo (DisableDeleteNotify = 0)' : `Desativado (DisableDeleteNotify = ${v})` }];
    if (v === 1) {
      return { applicable: true, reason: 'O TRIM está desativado para volumes NTFS.', items, preview: ['Ativaria o TRIM: fsutil behavior set DisableDeleteNotify 0'] };
    }
    if (v === 0) return { applicable: false, reason: 'O TRIM já está ativo; não há nada a alterar.', items, preview: [] };
    return { applicable: false, reason: `Valor inesperado para o TRIM (${v}); por segurança nada será alterado.`, items, preview: [] };
  },

  applyArgs: (state) => (num(state['ntfsDisableDeleteNotify']) === 1 ? ['-Mode', 'apply'] : null),

  undoData: (before) => (num(before['ntfsDisableDeleteNotify']) === 1 ? { previousValue: 1, leftValue: 0 } : null),

  revertArgs: (undo) => (undo['previousValue'] === 1 ? ['-Mode', 'revert', '-PreviousValue', '1'] : null),

  verifyApply: (_before, after) =>
    num(after['ntfsDisableDeleteNotify']) === 0
      ? { ok: true, message: 'Conferido: o TRIM do NTFS está ativo.' }
      : { ok: false, message: 'Depois da alteração, o Windows ainda não informa o TRIM como ativo.' },

  verifyRevert: (undo, after) =>
    num(after['ntfsDisableDeleteNotify']) === num(undo['previousValue'])
      ? { ok: true, message: 'Conferido: o TRIM voltou ao valor anterior.' }
      : { ok: false, message: 'Depois de desfazer, o Windows não informa o valor anterior do TRIM.' },

  stillAsLeft: (undo, current) => num(current['ntfsDisableDeleteNotify']) === num(undo['leftValue']),

  summarize: () => 'O TRIM do NTFS foi ativado e a leitura seguinte do Windows confirmou. Não precisa reiniciar.'
};

/* ───────── Estado máximo do processador ───────── */

const powerMax: ActionSpec = {
  id: 'power.set-max-processor-state',
  title: 'Remover o limite do estado máximo do processador',
  script: 'action-power-max-cpu.ps1',
  requiresAdmin: true,
  irreversible: false,
  commands: [
    'powercfg.exe /setacvalueindex {scheme} SUB_PROCESSOR PROCTHROTTLEMAX 100',
    'powercfg.exe /setactive {scheme}'
  ],
  measured: ['Estado máximo do processador (na tomada) do plano ativo, lido antes e depois'],
  notMeasured: ['Frequência média da CPU sob carga e temperatura: dependem da carga; compare com a mesma carga antes e depois'],

  interpret(state) {
    const guid = str(state['schemeGuid']);
    const v = num(state['maxProcessorStateAC']);
    const name = str(state['schemeName']) ?? guid ?? 'desconhecido';
    const items: StateItem[] = [
      { label: 'Plano de energia ativo', value: name },
      { label: 'Estado máximo do processador (na tomada)', value: v, unit: '%' }
    ];
    if (guid === null || !GUID.test(guid) || v === null) {
      return { applicable: false, reason: 'Não foi possível ler o plano de energia ativo e o estado máximo do processador.', items, preview: [] };
    }
    if (v >= 100) return { applicable: false, reason: 'O estado máximo do processador já está em 100%; não há nada a alterar.', items, preview: [] };
    return {
      applicable: true,
      reason: `O plano ativo limita o processador a ${v}% na tomada.`,
      items,
      preview: [`Voltaria o estado máximo do processador do plano "${name}" de ${v}% para 100% (powercfg /setacvalueindex ... PROCTHROTTLEMAX 100)`]
    };
  },

  applyArgs(state) {
    const guid = str(state['schemeGuid']);
    const v = num(state['maxProcessorStateAC']);
    return guid !== null && GUID.test(guid) && v !== null && v < 100 ? ['-Mode', 'apply', '-SchemeGuid', guid.toLowerCase()] : null;
  },

  undoData(before) {
    const guid = str(before['schemeGuid']);
    const v = num(before['maxProcessorStateAC']);
    return guid !== null && GUID.test(guid) && v !== null && v >= 0 && v < 100 ? { schemeGuid: guid.toLowerCase(), previousValue: v, leftValue: 100 } : null;
  },

  revertArgs(undo) {
    const guid = undo['schemeGuid'];
    const v = undo['previousValue'];
    return typeof guid === 'string' && GUID.test(guid) && typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100
      ? ['-Mode', 'revert', '-SchemeGuid', guid, '-PreviousValue', String(v)]
      : null;
  },

  verifyApply: (before, after) =>
    str(after['schemeGuid']) === str(before['schemeGuid']) && num(after['maxProcessorStateAC']) === 100
      ? { ok: true, message: 'Conferido: o estado máximo do processador do plano ativo está em 100%.' }
      : { ok: false, message: 'Depois da alteração, o Windows não informa 100% para o plano ativo.' },

  verifyRevert: (undo, after) =>
    num(after['maxProcessorStateAC']) === num(undo['previousValue'])
      ? { ok: true, message: 'Conferido: o estado máximo do processador voltou ao valor anterior.' }
      : { ok: false, message: 'Depois de desfazer, o Windows não informa o valor anterior do estado máximo do processador.' },

  stillAsLeft: (undo, current) => str(current['schemeGuid']) === str(undo['schemeGuid']) && num(current['maxProcessorStateAC']) === num(undo['leftValue']),

  summarize: (before) =>
    `O estado máximo do processador do plano ativo passou de ${num(before['maxProcessorStateAC']) ?? '?'}% para 100% e a leitura seguinte do Windows confirmou. Não precisa reiniciar.`
};

/* ───────── Plano de energia: Economia de energia → Equilibrado ───────── */

const sameGuid = (a: unknown, b: unknown): boolean => {
  const x = str(a);
  const y = str(b);
  return x !== null && y !== null && GUID.test(x) && GUID.test(y) && x.toLowerCase() === y.toLowerCase();
};

const powerPlan: ActionSpec = {
  id: 'power.set-balanced-plan',
  title: 'Trocar o plano de Economia de energia pelo Equilibrado',
  script: 'action-power-plan.ps1',
  requiresAdmin: true,
  irreversible: false,
  commands: ['powercfg.exe /setactive SCHEME_BALANCED'],
  measured: ['Plano de energia ativo (código do plano), lido antes e depois'],
  notMeasured: ['Frequência média e temperatura da CPU sob carga: dependem da carga; compare com a mesma carga antes e depois'],

  interpret(state) {
    const active = str(state['activeGuid']);
    const name = str(state['activeName']) ?? active ?? 'desconhecido';
    const isSaver = sameGuid(active, state['saverGuid']);
    const items: StateItem[] = [
      { label: 'Plano de energia ativo', value: name },
      { label: 'Tipo do plano', value: isSaver ? 'Economia de energia' : 'Outro plano' }
    ];
    if (active === null || !GUID.test(active) || str(state['balancedGuid']) === null || str(state['saverGuid']) === null) {
      return { applicable: false, reason: 'Não foi possível identificar o plano ativo e os planos padrão do Windows.', items, preview: [] };
    }
    if (sameGuid(active, state['balancedGuid'])) {
      return { applicable: false, reason: 'O plano Equilibrado já está ativo; não há nada a alterar.', items, preview: [] };
    }
    if (!isSaver) {
      return { applicable: false, reason: 'O plano ativo não é o de Economia de energia; o Mago não troca outros planos.', items, preview: [] };
    }
    return {
      applicable: true,
      reason: 'O plano ativo é o de Economia de energia.',
      items,
      preview: [name + ' deixaria de ser o plano ativo e o Equilibrado seria ativado (powercfg /setactive SCHEME_BALANCED). Nenhum plano é editado ou apagado.']
    };
  },

  applyArgs(state) {
    const active = str(state['activeGuid']);
    return active !== null && sameGuid(active, state['saverGuid']) && !sameGuid(active, state['balancedGuid']) && str(state['balancedGuid']) !== null
      ? ['-Mode', 'apply', '-ExpectedGuid', active.toLowerCase()]
      : null;
  },

  undoData(before) {
    const active = str(before['activeGuid']);
    const balanced = str(before['balancedGuid']);
    return active !== null && balanced !== null && GUID.test(active) && GUID.test(balanced) && sameGuid(active, before['saverGuid'])
      ? { previousGuid: active.toLowerCase(), leftGuid: balanced.toLowerCase() }
      : null;
  },

  revertArgs(undo) {
    const guid = undo['previousGuid'];
    return typeof guid === 'string' && GUID.test(guid) ? ['-Mode', 'revert', '-PreviousGuid', guid] : null;
  },

  verifyApply: (before, after) =>
    sameGuid(after['activeGuid'], before['balancedGuid'])
      ? { ok: true, message: 'Conferido: o plano de energia Equilibrado está ativo.' }
      : { ok: false, message: 'Depois da alteração, o Windows não informa o plano Equilibrado como ativo.' },

  verifyRevert: (undo, after) =>
    sameGuid(after['activeGuid'], undo['previousGuid'])
      ? { ok: true, message: 'Conferido: o plano de energia anterior voltou a ser o ativo.' }
      : { ok: false, message: 'Depois de desfazer, o Windows não informa o plano anterior como ativo.' },

  stillAsLeft: (undo, current) => sameGuid(current['activeGuid'], undo['leftGuid']),

  summarize: (before) =>
    'O plano de energia ativo passou de "' + (str(before['activeName']) ?? 'Economia de energia') + '" para o Equilibrado e a leitura seguinte do Windows confirmou. Não precisa reiniciar.'
};

/* ───────── Limpeza dos temporários do usuário ───────── */

const cleanTemp: ActionSpec = {
  id: 'storage.clean-user-temp',
  title: 'Limpar arquivos temporários antigos do usuário',
  script: 'action-clean-temp.ps1',
  requiresAdmin: false,
  irreversible: true,
  commands: ['Apagar da pasta temporaria do usuario (%TEMP%) os arquivos modificados ha mais de 7 dias (sem seguir atalhos)'],
  measured: ['Arquivos e bytes com mais de 7 dias na pasta temporária', 'Espaço livre do volume, lido antes e depois'],
  notMeasured: [],

  interpret(state) {
    const files = num(state['eligibleFiles']);
    const bytes = num(state['eligibleBytes']);
    const total = num(state['totalBytes']);
    const free = num(state['freeBytes']);
    const items: StateItem[] = [
      { label: 'Arquivos com mais de 7 dias', value: files === null || bytes === null ? null : `${files.toLocaleString('pt-BR')} (${formatBytes(bytes)})` },
      { label: 'Pasta temporária do usuário (total)', value: total === null ? null : formatBytes(total) },
      { label: 'Espaço livre no volume', value: free === null ? null : formatBytes(free) }
    ];
    if (files === null || bytes === null) {
      return { applicable: false, reason: 'Não foi possível medir a pasta temporária agora.', items, preview: [] };
    }
    if (files === 0) return { applicable: false, reason: 'Não há arquivos com mais de 7 dias na pasta temporária; não há nada a apagar.', items, preview: [] };
    return {
      applicable: true,
      reason: `Há ${files.toLocaleString('pt-BR')} ${plural(files, 'arquivo', 'arquivos')} com mais de 7 dias (${formatBytes(bytes)}).`,
      items,
      preview: [`Apagaria ${files.toLocaleString('pt-BR')} ${plural(files, 'arquivo', 'arquivos')} (${formatBytes(bytes)}) da pasta temporária do usuário. Arquivos em uso seriam ignorados.`]
    };
  },

  applyArgs: (state) => ((num(state['eligibleFiles']) ?? 0) > 0 ? ['-Mode', 'apply'] : null),

  undoData: () => null,
  revertArgs: () => null,

  verifyApply(before, after) {
    const was = num(before['eligibleFiles']);
    const now = num(after['eligibleFiles']);
    if (was === null || now === null) return { ok: false, message: 'Não foi possível medir a pasta temporária depois da limpeza.' };
    return now < was
      ? { ok: true, message: `Conferido: restam ${now.toLocaleString('pt-BR')} de ${was.toLocaleString('pt-BR')} arquivos antigos (os que estavam em uso ou protegidos ficam).` }
      : { ok: false, message: 'Depois da limpeza, a quantidade de arquivos antigos não diminuiu.' };
  },

  verifyRevert: () => ({ ok: false, message: 'Arquivos apagados não podem ser restaurados.' }),
  stillAsLeft: () => false,

  summarize(before, after, applied) {
    const deleted = num(applied?.['deletedFiles']);
    const bytes = num(applied?.['deletedBytes']);
    const skipped = num(applied?.['skipped']) ?? 0;
    const truncated = applied?.['truncated'] === true;
    const parts: string[] = [];
    parts.push(
      deleted === null || bytes === null
        ? 'Os arquivos temporários antigos foram apagados.'
        : `Apagou ${deleted.toLocaleString('pt-BR')} ${plural(deleted, 'arquivo', 'arquivos')} (${formatBytes(bytes)}).`
    );
    if (skipped > 0) parts.push(`${skipped.toLocaleString('pt-BR')} ${plural(skipped, 'foi ignorado', 'foram ignorados')} (em uso, protegidos ou alterados no meio do caminho).`);
    if (truncated) parts.push('A limpeza parou no limite de tempo ou de quantidade; rode de novo para continuar.');
    const free0 = num(before['freeBytes']);
    const free1 = num(after['freeBytes']);
    if (free0 !== null && free1 !== null) {
      parts.push(`Espaço livre no volume: ${formatBytes(free0)} → ${formatBytes(free1)} (varia também com o que outros programas gravam no intervalo).`);
    }
    return parts.join(' ');
  }
};

/* ───────── Plano de energia: Equilibrado → Alto desempenho ───────── */

const powerHigh: ActionSpec = {
  id: 'power.set-high-performance-plan',
  title: 'Ativar o plano de energia Alto desempenho',
  script: 'action-power-high-performance.ps1',
  requiresAdmin: true,
  irreversible: false,
  commands: ['powercfg.exe /setactive SCHEME_MIN'],
  measured: ['Plano de energia ativo (código do plano), lido antes e depois'],
  notMeasured: ['Frequência média e temperatura da CPU sob carga, consumo e ruído: dependem da carga; compare com a mesma carga antes e depois'],

  interpret(state) {
    const active = str(state['activeGuid']);
    const name = str(state['activeName']) ?? active ?? 'desconhecido';
    const isBalanced = sameGuid(active, state['balancedGuid']);
    const isHigh = sameGuid(active, state['highGuid']);
    const kind = isBalanced ? 'Equilibrado' : isHigh ? 'Alto desempenho' : sameGuid(active, state['saverGuid']) ? 'Economia de energia' : 'Outro plano';
    const highExists = state['highExists'];
    const items: StateItem[] = [
      { label: 'Plano de energia ativo', value: name },
      { label: 'Tipo do plano', value: kind },
      { label: 'Plano Alto desempenho neste Windows', value: highExists === true ? 'Existe' : highExists === false ? 'Não existe' : null }
    ];
    if (active === null || !GUID.test(active) || str(state['highGuid']) === null || str(state['balancedGuid']) === null) {
      return { applicable: false, reason: 'Não foi possível identificar o plano ativo e os planos padrão do Windows.', items, preview: [] };
    }
    if (isHigh) return { applicable: false, reason: 'O plano Alto desempenho já está ativo; não há nada a alterar.', items, preview: [] };
    if (highExists !== true) {
      return { applicable: false, reason: 'O plano Alto desempenho não existe neste Windows (alguns computadores o escondem); o Mago não cria planos.', items, preview: [] };
    }
    if (!isBalanced) {
      return { applicable: false, reason: 'O plano ativo não é o Equilibrado; o Mago não troca outros planos.', items, preview: [] };
    }
    return {
      applicable: true,
      reason: 'O plano ativo é o Equilibrado, o padrão do Windows.',
      items,
      preview: [name + ' deixaria de ser o plano ativo e o Alto desempenho seria ativado (powercfg /setactive SCHEME_MIN). Nenhum plano é editado ou apagado.']
    };
  },

  applyArgs(state) {
    const active = str(state['activeGuid']);
    return active !== null && sameGuid(active, state['balancedGuid']) && str(state['highGuid']) !== null && state['highExists'] === true && !sameGuid(active, state['highGuid'])
      ? ['-Mode', 'apply', '-ExpectedGuid', active.toLowerCase()]
      : null;
  },

  undoData(before) {
    const active = str(before['activeGuid']);
    const high = str(before['highGuid']);
    return active !== null && high !== null && GUID.test(active) && GUID.test(high) && sameGuid(active, before['balancedGuid'])
      ? { previousGuid: active.toLowerCase(), leftGuid: high.toLowerCase() }
      : null;
  },

  revertArgs(undo) {
    const guid = undo['previousGuid'];
    return typeof guid === 'string' && GUID.test(guid) ? ['-Mode', 'revert', '-PreviousGuid', guid] : null;
  },

  verifyApply: (before, after) =>
    sameGuid(after['activeGuid'], before['highGuid'])
      ? { ok: true, message: 'Conferido: o plano de energia Alto desempenho está ativo.' }
      : { ok: false, message: 'Depois da alteração, o Windows não informa o plano Alto desempenho como ativo.' },

  verifyRevert: (undo, after) =>
    sameGuid(after['activeGuid'], undo['previousGuid'])
      ? { ok: true, message: 'Conferido: o plano de energia anterior voltou a ser o ativo.' }
      : { ok: false, message: 'Depois de desfazer, o Windows não informa o plano anterior como ativo.' },

  stillAsLeft: (undo, current) => sameGuid(current['activeGuid'], undo['leftGuid']),

  summarize: (before) =>
    'O plano de energia ativo passou de "' +
    (str(before['activeName']) ?? 'Equilibrado') +
    '" para o Alto desempenho e a leitura seguinte do Windows confirmou. Não precisa reiniciar. Ele usa mais energia e, sob carga, esquenta mais: se não gostar, desfaça.'
};

/* ───────── Modo de Jogo ───────── */

const gameMode: ActionSpec = {
  id: 'gaming.enable-game-mode',
  title: 'Ativar o Modo de Jogo do Windows',
  script: 'action-game-mode.ps1',
  requiresAdmin: false,
  irreversible: false,
  commands: ['Set-ItemProperty -LiteralPath HKCU:\\Software\\Microsoft\\GameBar -Name AutoGameModeEnabled -Value 1 -Type DWord'],
  measured: ['Valor AutoGameModeEnabled (HKCU\\Software\\Microsoft\\GameBar), lido antes e depois'],
  notMeasured: ['FPS médio, 1% low e tempo de quadro em jogos: dependem do jogo; compare com a mesma cena antes e depois'],

  interpret(state) {
    const exists = state['exists'] === true;
    const v = num(state['autoGameModeEnabled']);
    const items: StateItem[] = [{ label: 'Modo de Jogo (AutoGameModeEnabled)', value: !exists || v === null ? 'Sem escolha registrada' : v === 1 ? 'Ativado (1)' : v === 0 ? 'Desativado (0)' : `Valor inesperado (${v})` }];
    if (!exists || v === null) {
      return { applicable: false, reason: 'Não há escolha registrada para o Modo de Jogo, então vale o padrão do Windows; o Mago não cria o valor.', items, preview: [] };
    }
    if (v === 1) return { applicable: false, reason: 'O Modo de Jogo já está ativado; não há nada a alterar.', items, preview: [] };
    if (v !== 0) return { applicable: false, reason: `Valor inesperado para o Modo de Jogo (${v}); por segurança nada será alterado.`, items, preview: [] };
    return {
      applicable: true,
      reason: 'O Modo de Jogo está desativado para o seu usuário.',
      items,
      preview: ['Gravaria AutoGameModeEnabled = 1 em HKCU\\Software\\Microsoft\\GameBar (a chave que a Microsoft documenta para Jogos > Modo de Jogo). Só o seu usuário é afetado.']
    };
  },

  applyArgs: (state) => (state['exists'] === true && num(state['autoGameModeEnabled']) === 0 ? ['-Mode', 'apply', '-ExpectedValue', '0'] : null),

  undoData: (before) => (before['exists'] === true && num(before['autoGameModeEnabled']) === 0 ? { previousValue: 0, leftValue: 1 } : null),

  revertArgs: (undo) => (undo['previousValue'] === 0 ? ['-Mode', 'revert', '-PreviousValue', '0'] : null),

  verifyApply: (_before, after) =>
    num(after['autoGameModeEnabled']) === 1
      ? { ok: true, message: 'Conferido: o Modo de Jogo está ativado (AutoGameModeEnabled = 1).' }
      : { ok: false, message: 'Depois da alteração, o Windows não informa o Modo de Jogo como ativado.' },

  verifyRevert: (undo, after) =>
    num(after['autoGameModeEnabled']) === num(undo['previousValue'])
      ? { ok: true, message: 'Conferido: o Modo de Jogo voltou ao valor anterior.' }
      : { ok: false, message: 'Depois de desfazer, o Windows não informa o valor anterior do Modo de Jogo.' },

  stillAsLeft: (undo, current) => num(current['autoGameModeEnabled']) === num(undo['leftValue']),

  summarize: () =>
    'O Modo de Jogo foi ativado para o seu usuário e a leitura seguinte do Windows confirmou o valor. Não precisa reiniciar o computador; jogos já abertos podem precisar ser reabertos. O Mago não mede o efeito nos jogos.'
};

/* ───────── Lixeira ───────── */

const recycleBin: ActionSpec = {
  id: 'storage.empty-recycle-bin',
  title: 'Esvaziar a Lixeira',
  script: 'action-empty-recycle-bin.ps1',
  requiresAdmin: false,
  irreversible: true,
  commands: ['Clear-RecycleBin -Force'],
  measured: ['Quantidade de itens na Lixeira do usuário, lida antes e depois'],
  notMeasured: ['Espaço liberado em cada unidade: o Windows informa o tamanho dos itens de forma aproximada (pastas podem aparecer com 0)'],

  interpret(state) {
    const available = state['available'] === true;
    const items = num(state['items']);
    const bytes = num(state['bytes']);
    const rows: StateItem[] = [
      { label: 'Itens na Lixeira', value: available ? items : null },
      { label: 'Tamanho informado pelo Windows (aproximado)', value: available && bytes !== null ? formatBytes(bytes) : null }
    ];
    if (!available || items === null) {
      return { applicable: false, reason: 'O Windows não informou a Lixeira deste usuário agora.', items: rows, preview: [] };
    }
    if (items === 0) return { applicable: false, reason: 'A Lixeira está vazia; não há nada a apagar.', items: rows, preview: [] };
    return {
      applicable: true,
      reason: `Há ${items.toLocaleString('pt-BR')} ${plural(items, 'item', 'itens')} na Lixeira.`,
      items: rows,
      preview: [`Apagaria definitivamente ${items.toLocaleString('pt-BR')} ${plural(items, 'item', 'itens')} da Lixeira (Clear-RecycleBin -Force). O que sai da Lixeira não volta.`]
    };
  },

  applyArgs(state) {
    const items = num(state['items']);
    return state['available'] === true && items !== null && items > 0 ? ['-Mode', 'apply', '-ExpectedItems', String(items)] : null;
  },

  undoData: () => null,
  revertArgs: () => null,

  verifyApply(before, after) {
    const was = num(before['items']);
    const now = num(after['items']);
    if (was === null || now === null || after['available'] !== true) return { ok: false, message: 'Não foi possível ler a Lixeira depois de esvaziar.' };
    return now < was
      ? { ok: true, message: `Conferido: a Lixeira tinha ${was.toLocaleString('pt-BR')} ${plural(was, 'item', 'itens')} e agora tem ${now.toLocaleString('pt-BR')}.` }
      : { ok: false, message: 'Depois de esvaziar, a quantidade de itens na Lixeira não diminuiu.' };
  },

  verifyRevert: () => ({ ok: false, message: 'Itens apagados da Lixeira não podem ser restaurados.' }),
  stillAsLeft: () => false,

  summarize(before, after) {
    const was = num(before['items']);
    const now = num(after['items']);
    const gone = was !== null && now !== null ? Math.max(0, was - now) : null;
    return gone === null
      ? 'A Lixeira foi esvaziada.'
      : `Apagou ${gone.toLocaleString('pt-BR')} ${plural(gone, 'item', 'itens')} da Lixeira${now !== null && now > 0 ? `; ${now.toLocaleString('pt-BR')} ${plural(now, 'ficou', 'ficaram')} (em uso ou protegidos)` : ''}.`;
  }
};

/* ───────── Serviços do Windows (lista fixa, três grupos) ───────── */

const START_LABEL: Record<string, string> = {
  Auto: 'Automático',
  AutoDelayed: 'Automático (atrasado)',
  Manual: 'Manual',
  Disabled: 'Desativado',
  Boot: 'Do sistema (Boot)',
  System: 'Do sistema',
  Unknown: 'Desconhecido'
};
const STATUS_LABEL: Record<string, string> = { Running: 'em execução', Stopped: 'parado', Paused: 'pausado', StartPending: 'iniciando', StopPending: 'parando' };

interface ServiceRead {
  def: ManagedServiceDef;
  exists: boolean;
  startType: string | null;
  status: string | null;
}

/** Lê o estado devolvido pelo script, só para os serviços da lista fixa do grupo (qualquer outro nome é ignorado). */
function readGroup(state: Raw, group: ServiceGroupId): ServiceRead[] {
  const rows = Array.isArray(state['services']) ? (state['services'] as unknown[]) : [];
  return servicesOf(group).map((def) => {
    const row = rows.find((r) => typeof r === 'object' && r !== null && (r as Raw)['name'] === def.name) as Raw | undefined;
    const exists = row?.['exists'] === true;
    return { def, exists, startType: exists ? str(row?.['startType']) : null, status: exists ? str(row?.['status']) : null };
  });
}

/** Só serviços com início Automático ou Manual são desativados (e restaurados): o atraso do início automático o Windows PowerShell 5.1 não restaura. */
const eligible = (r: ServiceRead): boolean => r.exists && (r.startType === 'Auto' || r.startType === 'Manual');

const describeService = (r: ServiceRead): string =>
  !r.exists ? 'Não existe neste Windows' : `Início: ${START_LABEL[r.startType ?? 'Unknown'] ?? r.startType ?? 'desconhecido'} · ${STATUS_LABEL[r.status ?? ''] ?? r.status ?? 'estado desconhecido'}`;

/**
 * Separador dos itens de -Expect/-Restore: "_". A vírgula NÃO pode ir para a linha de comando elevada (com o UAC ligado o
 * PowerShell a lê como lista, e a lista de argumentos permitidos a recusa). Registros antigos, gravados com vírgula, ainda
 * são lidos e reenviados com "_".
 */
const SERVICE_SEP = '_';
const RESTORE_RE = /^[A-Za-z]{1,30}:(Auto|Manual):[01]([,_][A-Za-z]{1,30}:(Auto|Manual):[01])*$/;

function restoreEntries(group: ServiceGroupId, text: unknown): Array<{ name: string; type: 'Auto' | 'Manual'; running: boolean }> | null {
  if (typeof text !== 'string' || !RESTORE_RE.test(text)) return null;
  const allowed = new Set(servicesOf(group).map((s) => s.name));
  const out: Array<{ name: string; type: 'Auto' | 'Manual'; running: boolean }> = [];
  for (const part of text.split(/[,_]/)) {
    const [name, type, running] = part.split(':');
    if (!name || !allowed.has(name)) return null;
    out.push({ name, type: type === 'Auto' ? 'Auto' : 'Manual', running: running === '1' });
  }
  return out;
}

function serviceGroupSpec(opts: { id: ActionId; group: ServiceGroupId; title: string; effectNote: string; caution?: string }): ActionSpec {
  const { group } = opts;
  const defs = servicesOf(group);
  return {
    id: opts.id,
    title: opts.title,
    script: 'action-services.ps1',
    checkArgs: ['-Group', group],
    ...(opts.caution ? { caution: opts.caution } : {}),
    restorePointRequired: true,
    refusalKinds: ['state-changed', 'service-not-allowed', 'service-missing', 'not-eligible', 'missing-expect', 'needs-admin'],
    requiresAdmin: true,
    irreversible: false,
    commands: defs.flatMap((d) => [`Set-Service -Name ${d.name} -StartupType Disabled`, `Stop-Service -Name ${d.name} -Force`]),
    measured: ['Tipo de início e estado de cada serviço, lidos antes e depois'],
    notMeasured: [opts.effectNote],

    interpret(state) {
      const rows = readGroup(state, group);
      const items: StateItem[] = rows.map((r) => ({ label: `${r.def.display} (${r.def.name})`, value: describeService(r) }));
      if (rows.every((r) => !r.exists)) {
        return { applicable: false, reason: 'Este Windows não tem esse serviço; não há nada a alterar.', items, preview: [] };
      }
      const todo = rows.filter(eligible);
      if (todo.length === 0) {
        const allOff = rows.filter((r) => r.exists).every((r) => r.startType === 'Disabled');
        return {
          applicable: false,
          reason: allOff
            ? 'O serviço já está desativado; não há nada a alterar.'
            : 'O tipo de início deste serviço não é Automático nem Manual; por segurança o Mago não o altera.',
          items,
          preview: []
        };
      }
      const preview = todo.flatMap((r) => [
        `Desativaria o serviço ${r.def.name}: Set-Service -Name ${r.def.name} -StartupType Disabled`,
        ...(r.status === 'Running' ? [`E o pararia agora: Stop-Service -Name ${r.def.name} -Force`] : [])
      ]);
      const kinds = [...new Set(todo.map((r) => (START_LABEL[r.startType ?? ''] ?? '').toLowerCase()))].join(' / ');
      return { applicable: true, reason: `${todo.length === 1 ? 'O serviço está' : `${todo.length} serviços estão`} com início ${kinds}.`, items, preview };
    },

    applyArgs(state) {
      const todo = readGroup(state, group).filter(eligible);
      if (todo.length === 0) return null;
      return ['-Mode', 'apply', '-Group', group, '-Expect', todo.map((r) => `${r.def.name}:${r.startType}`).join(SERVICE_SEP)];
    },

    undoData(before) {
      const todo = readGroup(before, group).filter(eligible);
      if (todo.length === 0) return null;
      const restore = todo.map((r) => `${r.def.name}:${r.startType}:${r.status === 'Running' ? 1 : 0}`).join(SERVICE_SEP);
      return restoreEntries(group, restore) ? { restore } : null;
    },

    revertArgs(undo) {
      const entries = restoreEntries(group, undo['restore']);
      if (!entries) return null;
      // reescrito sempre com "_", mesmo quando o registro guardado é antigo (com vírgula)
      const restore = entries.map((e) => `${e.name}:${e.type}:${e.running ? 1 : 0}`).join(SERVICE_SEP);
      return ['-Mode', 'revert', '-Group', group, '-Restore', restore];
    },

    verifyApply(before, after) {
      const wanted = readGroup(before, group).filter(eligible).map((r) => r.def.name);
      const rows = readGroup(after, group).filter((r) => wanted.includes(r.def.name));
      const notOff = rows.filter((r) => r.startType !== 'Disabled');
      if (rows.length !== wanted.length || notOff.length > 0) {
        return { ok: false, message: `Depois da alteração, o Windows não informa como desativado: ${(notOff.length ? notOff : rows).map((r) => r.def.name).join(', ') || wanted.join(', ')}.` };
      }
      const running = rows.filter((r) => r.status === 'Running').map((r) => r.def.name);
      return {
        ok: true,
        message: `Conferido: ${rows.map((r) => r.def.name).join(', ')} ${rows.length === 1 ? 'está desativado' : 'estão desativados'}.${running.length ? ` ${running.join(', ')} ainda ${running.length === 1 ? 'está' : 'estão'} em execução e ${running.length === 1 ? 'para' : 'param'} quando o computador for reiniciado.` : ''}`
      };
    },

    verifyRevert(undo, after) {
      const entries = restoreEntries(group, undo['restore']);
      if (!entries) return { ok: false, message: 'O valor anterior guardado não é válido.' };
      const rows = readGroup(after, group);
      const wrong = entries.filter((e) => rows.find((r) => r.def.name === e.name)?.startType !== e.type);
      return wrong.length === 0
        ? { ok: true, message: 'Conferido: o tipo de início voltou ao que era antes.' }
        : { ok: false, message: `Depois de desfazer, o Windows não informa o tipo de início anterior de: ${wrong.map((w) => w.name).join(', ')}.` };
    },

    stillAsLeft(undo, current) {
      const entries = restoreEntries(group, undo['restore']);
      if (!entries) return false;
      const rows = readGroup(current, group);
      return entries.every((e) => rows.find((r) => r.def.name === e.name)?.startType === 'Disabled');
    },

    summarize(before, _after, _applied) {
      const names = readGroup(before, group).filter(eligible).map((r) => r.def.name);
      return `${names.join(', ')} ${names.length === 1 ? 'foi desativado' : 'foram desativados'} (início "Desativado") e a leitura seguinte do Windows confirmou. O que estava rodando foi parado agora. Não precisa reiniciar; o botão Desfazer devolve o tipo de início anterior.`;
    }
  };
}

const servicesTelemetry = serviceGroupSpec({
  id: 'services.disable-telemetry',
  group: 'telemetry',
  title: 'Desativar a telemetria do Windows (DiagTrack)',
  effectNote: 'O efeito no desempenho: o serviço é leve e o Mago não mede o ganho; o principal efeito é deixar de enviar dados de diagnóstico'
});

const servicesFax = serviceGroupSpec({
  id: 'services.disable-fax',
  group: 'fax',
  title: 'Desativar o serviço de Fax',
  effectNote: 'O efeito no desempenho: o serviço de Fax costuma ficar parado, então o ganho tende a ser nenhum'
});

const servicesXbox = serviceGroupSpec({
  id: 'services.disable-xbox',
  group: 'xbox',
  title: 'Desativar os serviços do Xbox',
  caution:
    'Confirmo que não uso o app Xbox, o Game Pass nem jogos e recursos que pedem o login do Xbox Live, e sei que desativar esses serviços pode fazê-los parar de funcionar.',
  effectNote: 'O efeito no desempenho: esses serviços ficam parados na maior parte do tempo, então o ganho tende a ser pequeno'
});

/* ───────── Input lag: aceleração do mouse e suspensão seletiva de USB ───────── */

const MOUSE_COMMAND = 'SystemParametersInfo(SPI_SETMOUSE, 0, { limiar 1, limiar 2, nivel de aceleracao }, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)';
const isLevel = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 2;
const isThreshold = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1000;
const sameThresholds = (a: Raw, b: Raw): boolean => num(a['threshold1']) === num(b['threshold1']) && num(a['threshold2']) === num(b['threshold2']);

const mouseAcceleration: ActionSpec = {
  id: 'input.disable-mouse-acceleration',
  title: 'Desligar a aceleração do mouse',
  script: 'action-mouse-accel.ps1',
  refusalKinds: ['state-changed', 'missing-expect', 'missing-previous', 'native-unavailable', 'read-failed'],
  requiresAdmin: false,
  irreversible: false,
  commands: [MOUSE_COMMAND],
  measured: ['Os três valores do mouse (limiar 1, limiar 2 e nível de aceleração), lidos pela função SystemParametersInfo antes e depois'],
  notMeasured: ['Sensação do ponteiro, precisão de mira e latência de entrada: dependem do jogo e da pessoa, e o Mago não mede latência de entrada'],

  interpret(state) {
    const level = num(state['accelerationLevel']);
    const t1 = num(state['threshold1']);
    const t2 = num(state['threshold2']);
    const items: StateItem[] = [
      { label: 'Nível de aceleração do mouse', value: level },
      { label: 'Limiar 1', value: t1 },
      { label: 'Limiar 2', value: t2 }
    ];
    if (!isLevel(level) || !isThreshold(t1) || !isThreshold(t2)) {
      return { applicable: false, reason: 'Não foi possível ler os valores do mouse agora.', items, preview: [] };
    }
    if (level === 0) return { applicable: false, reason: 'A aceleração do mouse já está desligada (nível 0); não há nada a alterar.', items, preview: [] };
    return {
      applicable: true,
      reason: `A aceleração do mouse está ligada (nível ${level}).`,
      items,
      preview: [`Desligaria a aceleração do mouse, do nível ${level} para 0, mantendo os limiares ${t1} e ${t2}: SystemParametersInfo(SPI_SETMOUSE, ...)`]
    };
  },

  applyArgs(state) {
    const level = num(state['accelerationLevel']);
    return isLevel(level) && level > 0 && isThreshold(num(state['threshold1'])) && isThreshold(num(state['threshold2'])) ? ['-Mode', 'apply', '-ExpectedLevel', String(level)] : null;
  },

  undoData(before) {
    const level = num(before['accelerationLevel']);
    const t1 = num(before['threshold1']);
    const t2 = num(before['threshold2']);
    return isLevel(level) && level > 0 && isThreshold(t1) && isThreshold(t2) ? { threshold1: t1, threshold2: t2, previousLevel: level, leftLevel: 0 } : null;
  },

  revertArgs(undo) {
    const t1 = undo['threshold1'];
    const t2 = undo['threshold2'];
    const level = undo['previousLevel'];
    return isThreshold(t1) && isThreshold(t2) && isLevel(level)
      ? ['-Mode', 'revert', '-PreviousThreshold1', String(t1), '-PreviousThreshold2', String(t2), '-PreviousLevel', String(level)]
      : null;
  },

  verifyApply: (before, after) =>
    num(after['accelerationLevel']) === 0 && sameThresholds(before, after)
      ? { ok: true, message: 'Conferido: o Windows informa o nível de aceleração do mouse em 0, com os mesmos limiares de antes.' }
      : { ok: false, message: 'Depois da alteração, o Windows não informa o nível de aceleração do mouse em 0 com os limiares de antes.' },

  verifyRevert: (undo, after) =>
    num(after['accelerationLevel']) === num(undo['previousLevel']) && num(after['threshold1']) === num(undo['threshold1']) && num(after['threshold2']) === num(undo['threshold2'])
      ? { ok: true, message: 'Conferido: os três valores do mouse voltaram ao que eram.' }
      : { ok: false, message: 'Depois de desfazer, o Windows não informa os valores anteriores do mouse.' },

  stillAsLeft: (undo, current) =>
    num(current['accelerationLevel']) === num(undo['leftLevel']) && num(current['threshold1']) === num(undo['threshold1']) && num(current['threshold2']) === num(undo['threshold2']),

  summarize: (before) =>
    `A aceleração do mouse passou do nível ${num(before['accelerationLevel']) ?? '?'} para 0 e a leitura seguinte do Windows confirmou. Vale para o seu usuário e não precisa reiniciar.`
};

const USB_COMMANDS = [
  'powercfg.exe /setacvalueindex {scheme} 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0',
  'powercfg.exe /setactive {scheme}'
];

const usbSelectiveSuspend: ActionSpec = {
  id: 'input.disable-usb-selective-suspend',
  title: 'Desligar a suspensão seletiva de USB (na tomada)',
  script: 'action-usb-suspend.ps1',
  restorePointRequired: true,
  refusalKinds: ['scheme-changed', 'missing-scheme', 'needs-admin', 'no-active-scheme'],
  requiresAdmin: true,
  irreversible: false,
  commands: USB_COMMANDS,
  measured: ['Suspensão seletiva de USB (na tomada) do plano ativo, lida antes e depois'],
  notMeasured: ['Latência de entrada dos dispositivos USB e consumo de energia: dependem dos dispositivos; o Mago não mede latência de entrada'],

  interpret(state) {
    const guid = str(state['schemeGuid']);
    const v = num(state['usbSelectiveSuspendAC']);
    const name = str(state['schemeName']) ?? guid ?? 'desconhecido';
    const items: StateItem[] = [
      { label: 'Plano de energia ativo', value: name },
      { label: 'Suspensão seletiva de USB (na tomada)', value: v === 1 ? 'Ativada' : v === 0 ? 'Desativada' : null }
    ];
    if (guid === null || !GUID.test(guid) || (v !== 0 && v !== 1)) {
      return { applicable: false, reason: 'Não foi possível ler o plano de energia ativo e a suspensão seletiva de USB.', items, preview: [] };
    }
    if (v === 0) return { applicable: false, reason: 'A suspensão seletiva de USB já está desativada na tomada; não há nada a alterar.', items, preview: [] };
    return {
      applicable: true,
      reason: 'A suspensão seletiva de USB está ativada na tomada, no plano ativo.',
      items,
      preview: [`Desativaria a suspensão seletiva de USB na tomada do plano "${name}" (powercfg /setacvalueindex ... 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0)`]
    };
  },

  applyArgs(state) {
    const guid = str(state['schemeGuid']);
    return guid !== null && GUID.test(guid) && num(state['usbSelectiveSuspendAC']) === 1 ? ['-Mode', 'apply', '-SchemeGuid', guid.toLowerCase()] : null;
  },

  undoData(before) {
    const guid = str(before['schemeGuid']);
    return guid !== null && GUID.test(guid) && num(before['usbSelectiveSuspendAC']) === 1 ? { schemeGuid: guid.toLowerCase(), previousValue: 1, leftValue: 0 } : null;
  },

  revertArgs(undo) {
    const guid = undo['schemeGuid'];
    return typeof guid === 'string' && GUID.test(guid) && undo['previousValue'] === 1 ? ['-Mode', 'revert', '-SchemeGuid', guid, '-PreviousValue', '1'] : null;
  },

  verifyApply: (before, after) =>
    str(after['schemeGuid']) === str(before['schemeGuid']) && num(after['usbSelectiveSuspendAC']) === 0
      ? { ok: true, message: 'Conferido: a suspensão seletiva de USB está desativada na tomada, no plano ativo.' }
      : { ok: false, message: 'Depois da alteração, o Windows não informa a suspensão seletiva de USB como desativada na tomada.' },

  verifyRevert: (undo, after) =>
    num(after['usbSelectiveSuspendAC']) === num(undo['previousValue'])
      ? { ok: true, message: 'Conferido: a suspensão seletiva de USB voltou ao valor anterior (ativada na tomada).' }
      : { ok: false, message: 'Depois de desfazer, o Windows não informa o valor anterior da suspensão seletiva de USB.' },

  stillAsLeft: (undo, current) => str(current['schemeGuid']) === str(undo['schemeGuid']) && num(current['usbSelectiveSuspendAC']) === num(undo['leftValue']),

  summarize: () => 'A suspensão seletiva de USB foi desativada na tomada, no plano de energia ativo, e a leitura seguinte do Windows confirmou. Não precisa reiniciar; na bateria nada mudou.'
};

/* ───────── Efeitos visuais: seis efeitos, um a um, só do seu usuário ───────── */

const EFFECT_CONSTANT: Record<VisualEffectId, string> = {
  minimizeRestore: 'SPI_SETANIMATION',
  menu: 'SPI_SETMENUANIMATION',
  tooltip: 'SPI_SETTOOLTIPANIMATION',
  comboBox: 'SPI_SETCOMBOBOXANIMATION',
  listBox: 'SPI_SETLISTBOXSMOOTHSCROLLING',
  selectionFade: 'SPI_SETSELECTIONFADE'
};
const effectCommand = (id: VisualEffectId): string =>
  id === 'minimizeRestore'
    ? 'SystemParametersInfo(SPI_SETANIMATION, 8, { 8, 0 }, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)'
    : `SystemParametersInfo(${EFFECT_CONSTANT[id]}, 0, FALSE, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)`;

/** Lê "effects" do estado: [{ id, enabled }], só com ids conhecidos (o que o script devolve fora da lista é ignorado). */
function readEffects(state: Raw): Map<VisualEffectId, boolean | null> {
  const out = new Map<VisualEffectId, boolean | null>();
  const list = Array.isArray(state['effects']) ? (state['effects'] as unknown[]) : [];
  for (const entry of list) {
    if (typeof entry !== 'object' || entry === null) continue;
    const id = (entry as Raw)['id'];
    const enabled = (entry as Raw)['enabled'];
    const known = VISUAL_EFFECTS.find((e) => e.id === id);
    if (known) out.set(known.id, typeof enabled === 'boolean' ? enabled : null);
  }
  return out;
}
const enabledIds = (state: Raw): VisualEffectId[] => VISUAL_EFFECTS.map((e) => e.id).filter((id) => readEffects(state).get(id) === true);

const visualEffects: ActionSpec = {
  id: 'visual.reduce-effects',
  title: 'Reduzir seis efeitos visuais do Windows',
  script: 'action-visual-effects.ps1',
  refusalKinds: ['state-changed', 'missing-list', 'native-unavailable'],
  requiresAdmin: false,
  irreversible: false,
  commands: VISUAL_EFFECTS.map((e) => effectCommand(e.id)),
  measured: ['O estado de cada um dos seis efeitos, lido pela função SystemParametersInfo antes e depois'],
  notMeasured: ['Fluidez da interface e uso de recursos: em computadores atuais o ganho tende a ser pequeno, e o Mago não o mede'],

  interpret(state) {
    const read = readEffects(state);
    const items: StateItem[] = VISUAL_EFFECTS.map((e) => {
      const v = read.get(e.id);
      return { label: e.label, value: v === true ? 'Ligado' : v === false ? 'Desligado' : 'Não foi possível ler' };
    });
    if (read.size === 0) return { applicable: false, reason: 'Não foi possível ler os efeitos visuais agora.', items, preview: [] };
    const on = enabledIds(state);
    if (on.length === 0) return { applicable: false, reason: 'Os seis efeitos já estão desligados; não há nada a alterar.', items, preview: [] };
    return {
      applicable: true,
      reason: `${on.length} dos seis efeitos estão ligados.`,
      items,
      preview: on.map((id) => `Desligaria: ${visualEffectLabel(id)} (${effectCommand(id)})`)
    };
  },

  applyArgs(state) {
    const on = enabledIds(state);
    return on.length > 0 ? ['-Mode', 'apply', '-Disable', on.join(',')] : null;
  },

  undoData(before) {
    const on = enabledIds(before);
    return on.length > 0 ? { restore: on.join(',') } : null;
  },

  revertArgs(undo) {
    const ids = parseVisualList(undo['restore']);
    return ids ? ['-Mode', 'revert', '-Restore', ids.join(',')] : null;
  },

  verifyApply(before, after) {
    const read = readEffects(after);
    const still = enabledIds(before).filter((id) => read.get(id) !== false);
    return still.length === 0
      ? { ok: true, message: 'Conferido: o Windows informa todos os efeitos escolhidos como desligados.' }
      : { ok: false, message: `Depois da alteração, o Windows não informa como desligado: ${still.map(visualEffectLabel).join(', ')}.` };
  },

  verifyRevert(undo, after) {
    const ids = parseVisualList(undo['restore']) ?? [];
    const read = readEffects(after);
    const missing = ids.filter((id) => read.get(id) !== true);
    return ids.length > 0 && missing.length === 0
      ? { ok: true, message: 'Conferido: os efeitos voltaram a ficar ligados, como eram.' }
      : { ok: false, message: 'Depois de desfazer, o Windows não informa todos os efeitos como ligados.' };
  },

  stillAsLeft(undo, current) {
    const ids = parseVisualList(undo['restore']) ?? [];
    const read = readEffects(current);
    return ids.length > 0 && ids.every((id) => read.get(id) === false);
  },

  summarize(before) {
    const on = enabledIds(before);
    return `${on.length} ${plural(on.length, 'efeito foi desligado', 'efeitos foram desligados')} (${on.map(visualEffectLabel).join('; ')}) e a leitura seguinte do Windows confirmou. Vale para o seu usuário e não precisa reiniciar.`;
  }
};

/* ───────── Papel de parede do Mago (fecha a otimização) ───────── */

const toHexUtf8 = (text: string): string => Array.from(new TextEncoder().encode(text), (b) => b.toString(16).padStart(2, '0')).join('');
function fromHexUtf8(hex: unknown): string | null {
  if (typeof hex !== 'string' || !/^([0-9a-f]{2}){2,8000}$/.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return new TextDecoder().decode(bytes);
}
interface WallMonitor {
  monitor: string;
  wallpaper: string;
}
function readWall(state: Raw): { monitors: WallMonitor[]; position: number | null; ready: boolean; isMago: boolean } {
  const monitors = (Array.isArray(state['monitors']) ? (state['monitors'] as unknown[]) : [])
    .filter((m): m is Raw => typeof m === 'object' && m !== null)
    .map((m) => ({ monitor: typeof m['monitor'] === 'string' ? m['monitor'] : '', wallpaper: typeof m['wallpaper'] === 'string' ? m['wallpaper'] : '' }));
  const pos = num(state['position']);
  return { monitors, position: pos !== null && Number.isInteger(pos) && pos >= 0 && pos <= 5 ? pos : null, ready: state['imageReady'] === true, isMago: state['isMago'] === true };
}
function readRestore(undo: UndoData): { monitors: WallMonitor[]; position: number | null } | null {
  const text = fromHexUtf8(undo['restoreHex']);
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text) as Raw;
    return readWall({ ...parsed, imageReady: false, isMago: false });
  } catch {
    return null;
  }
}
const wallFile = (p: string): string => (p ? (p.split(/[\\/]/).pop() ?? p) : 'sem imagem (cor sólida)');
const WALL_POSITION: Record<number, string> = { 0: 'Centralizar', 1: 'Lado a lado', 2: 'Ampliar', 3: 'Ajustar', 4: 'Preencher', 5: 'Estender' };

const wallpaper: ActionSpec = {
  id: 'personalize.mago-wallpaper',
  title: 'Aplicar o papel de parede do Mago',
  script: 'action-wallpaper.ps1',
  refusalKinds: ['missing-image', 'missing-restore'],
  requiresAdmin: false,
  irreversible: false,
  runLast: true,
  commands: ['IDesktopWallpaper.SetPosition(DWPOS_FILL)', 'IDesktopWallpaper.SetWallpaper(todos os monitores, mago-wallpaper.jpg)'],
  measured: ['O papel de parede e a posição de cada monitor, lidos pela interface IDesktopWallpaper do Windows antes e depois'],
  notMeasured: [],

  interpret(state) {
    const w = readWall(state);
    const items: StateItem[] = [
      ...w.monitors.map((m, i) => ({ label: w.monitors.length > 1 ? `Papel de parede (monitor ${i + 1})` : 'Papel de parede atual', value: wallFile(m.wallpaper) })),
      { label: 'Posição', value: w.position === null ? null : (WALL_POSITION[w.position] ?? String(w.position)) }
    ];
    if (!w.ready) return { applicable: false, reason: 'A imagem do Mago não foi encontrada nesta instalação.', items, preview: [] };
    if (w.monitors.length === 0) return { applicable: false, reason: 'O Windows não informou os monitores agora.', items, preview: [] };
    if (w.isMago) return { applicable: false, reason: 'O papel de parede do Mago já está aplicado.', items, preview: [] };
    return {
      applicable: true,
      reason: 'O papel de parede atual não é o do Mago.',
      items,
      preview: ['Trocaria o papel de parede de todos os monitores pela arte do Mago, preenchendo a tela (IDesktopWallpaper). O anterior fica guardado para o Desfazer.']
    };
  },

  applyArgs: (state) => {
    const w = readWall(state);
    return w.ready && !w.isMago && w.monitors.length > 0 ? ['-Mode', 'apply'] : null;
  },

  undoData(before) {
    const w = readWall(before);
    if (!w.ready || w.isMago || w.monitors.length === 0) return null;
    const hex = toHexUtf8(JSON.stringify({ position: w.position, monitors: w.monitors }));
    return hex.length <= 16000 ? { restoreHex: hex } : null;
  },

  revertArgs: (undo) => (readRestore(undo) ? ['-Mode', 'revert', '-RestoreHex', String(undo['restoreHex'])] : null),

  verifyApply: (_before, after) =>
    readWall(after).isMago
      ? { ok: true, message: 'Conferido: o Windows informa o papel de parede do Mago em todos os monitores.' }
      : { ok: false, message: 'Depois da alteração, o Windows não informa o papel de parede do Mago.' },

  verifyRevert(undo, after) {
    const prev = readRestore(undo);
    if (!prev) return { ok: false, message: 'O estado anterior guardado não é válido.' };
    const now = readWall(after);
    const same = prev.monitors.every((m) => (now.monitors.find((n) => n.monitor === m.monitor)?.wallpaper ?? null) === m.wallpaper);
    return same ? { ok: true, message: 'Conferido: o papel de parede voltou a ser o de antes.' } : { ok: false, message: 'Depois de desfazer, o Windows não informa o papel de parede de antes.' };
  },

  stillAsLeft: (_undo, current) => readWall(current).isMago,

  summarize(before) {
    const prev = readWall(before).monitors[0]?.wallpaper ?? '';
    return `O papel de parede do Mago foi aplicado, preenchendo a tela, e a leitura seguinte do Windows confirmou. O Desfazer devolve o anterior (${wallFile(prev)}).`;
  }
};

export const ACTION_CATALOG: Readonly<Record<ActionId, ActionSpec>> = {
  'storage.enable-trim': trim,
  'power.set-max-processor-state': powerMax,
  'power.set-balanced-plan': powerPlan,
  'storage.clean-user-temp': cleanTemp,
  'power.set-high-performance-plan': powerHigh,
  'gaming.enable-game-mode': gameMode,
  'storage.empty-recycle-bin': recycleBin,
  'services.disable-telemetry': servicesTelemetry,
  'services.disable-fax': servicesFax,
  'services.disable-xbox': servicesXbox,
  'input.disable-mouse-acceleration': mouseAcceleration,
  'input.disable-usb-selective-suspend': usbSelectiveSuspend,
  'visual.reduce-effects': visualEffects,
  'personalize.mago-wallpaper': wallpaper
};

export function getAction(id: string): ActionSpec | null {
  return Object.prototype.hasOwnProperty.call(ACTION_CATALOG, id) ? ACTION_CATALOG[id as ActionId] : null;
}

/** Usado pelo motor de recomendações: uma ação só é "executável" se o catálogo a conhece. */
export function isExecutableAction(id: string): boolean {
  return getAction(id) !== null;
}
