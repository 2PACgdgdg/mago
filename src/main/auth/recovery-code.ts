import { randomBytes } from 'node:crypto';

/** 32 símbolos sem I, O, 0 e 1 (confundíveis): cada caractere vale exatamente 5 bits. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LENGTH = 20; // 20 x 5 bits = 100 bits de entropia
const GROUP = 5;

export function generateRecoveryCode(): string {
  const bytes = randomBytes(LENGTH);
  let raw = '';
  for (const byte of bytes) raw += ALPHABET[byte & 31]; // 256 é múltiplo de 32: sem viés
  const groups: string[] = [];
  for (let i = 0; i < raw.length; i += GROUP) groups.push(raw.slice(i, i + GROUP));
  return groups.join('-');
}

/** Aceita o código com ou sem hífens, espaços e em qualquer caixa. */
export function normalizeRecoveryCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}
