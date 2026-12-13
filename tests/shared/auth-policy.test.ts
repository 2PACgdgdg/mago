import { describe, expect, it } from 'vitest';
import { checkPasswordPolicy, estimatePasswordStrength, registerSchema } from '../../src/shared/auth';

describe('política de senha', () => {
  it('exige o tamanho mínimo e máximo', () => {
    expect(checkPasswordPolicy('curta123')).toMatch(/pelo menos 10/);
    expect(checkPasswordPolicy('a1'.repeat(70))).toMatch(/no máximo 128/);
  });

  it('barra senhas comuns e pouco variadas', () => {
    expect(checkPasswordPolicy('Password123')).toMatch(/comum/);
    expect(checkPasswordPolicy('aaaaaaaaaaaa')).toMatch(/variedade/);
  });

  it('barra senha que contém a parte local do e-mail', () => {
    expect(checkPasswordPolicy('xxJoaoSilvaxx99', 'joaosilva@mail.com')).toMatch(/e-mail/);
    // partes locais curtas demais não geram falso positivo
    expect(checkPasswordPolicy('uma frase longa e boa', 'ab@mail.com')).toBeNull();
  });

  it('aceita frases longas sem exigir símbolos', () => {
    expect(checkPasswordPolicy('correct horse battery')).toBeNull();
  });

  it('o indicador de força é só uma estimativa e nunca aprova sozinho', () => {
    expect(estimatePasswordStrength('curta')).toBe(0);
    expect(estimatePasswordStrength('abcdefghijk')).toBe(1);
    expect(estimatePasswordStrength('Abcdefghij12')).toBe(2);
    expect(estimatePasswordStrength('Abcdefghij12345!x')).toBe(3);
  });
});

describe('schema de cadastro', () => {
  it('normaliza e-mail (minúsculas, sem espaços) e nome', () => {
    const parsed = registerSchema.parse({ email: '  Ana@Exemplo.COM ', displayName: '  Ana  ', password: 'correct horse battery' });
    expect(parsed.email).toBe('ana@exemplo.com');
    expect(parsed.displayName).toBe('Ana');
  });

  it('rejeita campos ausentes com mensagem em português', () => {
    const result = registerSchema.safeParse({});
    expect(result.success).toBe(false);
    if (!result.success) {
      const messages = result.error.issues.map((i) => i.message);
      expect(messages.every((m) => /Informe|Use/.test(m)), messages.join(' | ')).toBe(true);
    }
  });
});
