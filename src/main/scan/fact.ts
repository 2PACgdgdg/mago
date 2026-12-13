import type { Fact } from '@shared/scan';

/**
 * Dado lido diretamente da fonte. Se o valor não veio (null/undefined/vazio),
 * o fato vira "indisponível": nunca fingimos ter lido algo que não foi lido.
 */
export function verified<T extends string | number | boolean>(
  value: T | null | undefined,
  source: string,
  note?: string,
  whenMissing = 'O Windows não informou este valor.'
): Fact<T> {
  if (value === null || value === undefined || value === '') return unavailable<T>(source, whenMissing);
  return note ? { value, confidence: 'verified', source, note } : { value, confidence: 'verified', source };
}

/** Dado deduzido de outros: a nota é obrigatória e explica como e com que limite. */
export function estimated<T extends string | number | boolean>(
  value: T | null | undefined,
  source: string,
  note: string
): Fact<T> {
  if (value === null || value === undefined || value === '') return unavailable<T>(source, note);
  return { value, confidence: 'estimated', source, note };
}

export function unavailable<T extends string | number | boolean>(source: string, note: string): Fact<T> {
  return { value: null, confidence: 'unavailable', source, note };
}
