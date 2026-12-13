/**
 * Leitores tolerantes para o JSON bruto dos scripts PowerShell.
 * O PowerShell devolve null para o que não existe, desembrulha listas de um item
 * e mistura 0/1 com true/false; estes helpers escondem essas diferenças.
 */
export type RawObj = Record<string, unknown>;

export function isObj(value: unknown): value is RawObj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function obj(value: unknown): RawObj | null {
  return isObj(value) ? value : null;
}

/** Lista de objetos; um objeto solto vira lista de um item e null vira lista vazia. */
export function arr(value: unknown): RawObj[] {
  if (Array.isArray(value)) return value.filter(isObj);
  return isObj(value) ? [value] : [];
}

export function str(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

export function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Aceita true/false, 0/1 e "0"/"1"; qualquer outra coisa é desconhecida (null). */
export function flag(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (value === 0 || value === '0') return false;
  if (value === 1 || value === '1') return true;
  return null;
}

/** Mensagem do primeiro erro registrado pelo script para uma seção, se houver. */
export function sectionError(root: RawObj | null, section: string): string | null {
  if (!root) return null;
  for (const e of arr(root['errors'])) {
    if (str(e['section']) === section) return str(e['message']);
  }
  return null;
}
