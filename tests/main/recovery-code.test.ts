import { describe, expect, it } from 'vitest';
import { generateRecoveryCode, normalizeRecoveryCode } from '../../src/main/auth/recovery-code';

describe('código de recuperação', () => {
  it('tem 4 grupos de 5 caracteres, sem símbolos confundíveis', () => {
    for (let i = 0; i < 200; i++) {
      expect(generateRecoveryCode()).toMatch(/^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/);
    }
  });

  it('não repete (100 bits de entropia)', () => {
    const codes = new Set(Array.from({ length: 500 }, generateRecoveryCode));
    expect(codes.size).toBe(500);
  });

  it('normaliza hífens, espaços e caixa', () => {
    expect(normalizeRecoveryCode(' abcde-fghjk  lmnpq-rstuv ')).toBe('ABCDEFGHJKLMNPQRSTUV');
  });
});
