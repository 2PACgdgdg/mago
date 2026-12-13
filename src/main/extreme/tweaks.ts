import type { ExtremeTweak } from '@shared/extreme';

/**
 * Logica pura dos ajustes de registro do Modo Extremo (o que o extreme-tweaks.ps1 recebe e devolve). Fica
 * separada do script para ser testavel sem o Windows. O protocolo e o mesmo do script: valores de -Expect e
 * -Restore sao "none" (o valor nao existe) ou um inteiro, um por alvo, NA ORDEM, separados por "_".
 */

export type TweakId = 'gpu-lock-pstate' | 'cpu-mitigations-off' | 'uac-off' | 'mpo-off' | 'paging-executive-off';

export const TWEAK_IDS: readonly TweakId[] = ['gpu-lock-pstate', 'cpu-mitigations-off', 'uac-off', 'mpo-off', 'paging-executive-off'];

/**
 * O valor que cada tweak GRAVA, por nome de valor de registro. Espelha a tabela do extreme-tweaks.ps1
 * (um teste confere que o script referencia estes mesmos nomes e numeros). O GPU usa o mesmo nome em todas
 * as subchaves da NVIDIA, por isso e so um nome aqui.
 */
export const TWEAK_APPLIED: Readonly<Record<TweakId, Readonly<Record<string, number>>>> = {
  'gpu-lock-pstate': { DisableDynamicPState: 1 },
  'cpu-mitigations-off': { FeatureSettingsOverride: 3, FeatureSettingsOverrideMask: 3 },
  'uac-off': { EnableLUA: 0, ConsentPromptBehaviorAdmin: 0 },
  'mpo-off': { OverlayTestMode: 5 },
  'paging-executive-off': { DisablePagingExecutive: 1 }
};

export interface TweakValue {
  key: string;
  name: string;
  present: boolean;
  value: number | null;
}

/** Lê os `values` do estado devolvido pelo script (ignora o que nao reconhece). */
export function parseTweakValues(state: unknown): TweakValue[] | null {
  if (typeof state !== 'object' || state === null) return null;
  const raw = (state as Record<string, unknown>)['values'];
  if (!Array.isArray(raw)) return null;
  const out: TweakValue[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) return null;
    const e = entry as Record<string, unknown>;
    const key = typeof e['key'] === 'string' ? (e['key'] as string) : null;
    const name = typeof e['name'] === 'string' ? (e['name'] as string) : null;
    const present = e['present'] === true;
    const value = typeof e['value'] === 'number' ? (e['value'] as number) : null;
    if (key === null || name === null) return null;
    out.push({ key, name, present, value });
  }
  return out;
}

/** Codifica os valores atuais: "none" para ausente, ou o inteiro; um por alvo, na ordem, com "_". */
export function encodeValues(values: readonly TweakValue[]): string {
  return values.map((v) => (v.present && v.value !== null ? String(v.value) : 'none')).join('_');
}

/** O tweak ja esta aplicado? Todos os alvos presentes e no valor que o tweak grava. */
export function isApplied(id: TweakId, values: readonly TweakValue[]): boolean {
  if (values.length === 0) return false;
  const applied = TWEAK_APPLIED[id];
  return values.every((v) => v.present && applied[v.name] !== undefined && v.value === applied[v.name]);
}

/** Argumentos do modo `apply`, ou null se nao ha alvos (ex.: GPU sem NVIDIA) ou ja esta tudo aplicado. */
export function tweakApplyArgs(id: TweakId, values: readonly TweakValue[]): string[] | null {
  if (values.length === 0 || isApplied(id, values)) return null;
  return ['-Mode', 'apply', '-Tweak', id, '-Expect', encodeValues(values)];
}

/** O que guardar para desfazer: os valores de ANTES (para o revert recolocar, ou apagar os que eram "none"). */
export function tweakUndoData(values: readonly TweakValue[]): { restore: string } | null {
  if (values.length === 0) return null;
  return { restore: encodeValues(values) };
}

const RESTORE_RE = /^(none|\d{1,10})(_(none|\d{1,10}))*$/;

export function tweakRevertArgs(id: TweakId, undo: { restore?: unknown }): string[] | null {
  const restore = undo.restore;
  if (typeof restore !== 'string' || !RESTORE_RE.test(restore)) return null;
  return ['-Mode', 'revert', '-Tweak', id, '-Restore', restore];
}

/** Conferência independente depois de aplicar: uma nova leitura precisa mostrar todos os alvos no valor gravado. */
export function verifyTweakApplied(id: TweakId, afterValues: readonly TweakValue[]): boolean {
  return afterValues.length > 0 && isApplied(id, afterValues);
}

/** Conferência depois de desfazer: cada alvo voltou ao valor anterior (ou sumiu, se era "none"). */
export function verifyTweakReverted(restore: string, afterValues: readonly TweakValue[]): boolean {
  const parts = restore.split('_');
  if (parts.length !== afterValues.length) return false;
  return afterValues.every((v, i) => {
    const want = parts[i];
    if (want === 'none') return !v.present;
    return v.present && v.value === Number(want);
  });
}

/** Casa um id de tweak do catalogo compartilhado com os ids do registro (os reversiveis). */
export function isRegistryTweak(tweak: ExtremeTweak): tweak is ExtremeTweak & { id: TweakId } {
  return (TWEAK_IDS as readonly string[]).includes(tweak.id);
}
