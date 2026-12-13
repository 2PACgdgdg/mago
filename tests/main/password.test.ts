import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS, hashSecret, verifySecret, type ScryptParams } from '../../src/main/auth/password';

const FAST: ScryptParams = { N: 2 ** 10, r: 8, p: 1, keylen: 32 };

describe('hash de senha (scrypt)', () => {
  it('confere a senha correta e recusa a errada', async () => {
    const stored = await hashSecret('uma senha bem longa 123', FAST);
    expect((await verifySecret('uma senha bem longa 123', stored, FAST)).valid).toBe(true);
    expect((await verifySecret('uma senha bem longa 124', stored, FAST)).valid).toBe(false);
  });

  it('nunca grava a senha e usa sal diferente a cada hash', async () => {
    const a = await hashSecret('mesma-senha-123', FAST);
    const b = await hashSecret('mesma-senha-123', FAST);
    expect(a).not.toContain('mesma-senha-123');
    expect(a).not.toBe(b);
    expect(a.startsWith('scrypt$1024$8$1$')).toBe(true);
  });

  it('trata a senha em Unicode normalizado (NFKC)', async () => {
    const composed = 'sençha-longa-1'; // ç em um único ponto de código
    const decomposed = 'sençha-longa-1'; // c + cedilha combinante
    const stored = await hashSecret(composed, FAST);
    expect((await verifySecret(decomposed, stored, FAST)).valid).toBe(true);
  });

  it('pede novo hash quando os parâmetros guardados são mais fracos que os atuais', async () => {
    const stored = await hashSecret('senha-antiga-123', FAST);
    const weaker = await verifySecret('senha-antiga-123', stored, { ...FAST, N: 2 ** 11 });
    expect(weaker).toEqual({ valid: true, needsRehash: true });
    const same = await verifySecret('senha-antiga-123', stored, FAST);
    expect(same).toEqual({ valid: true, needsRehash: false });
  });

  it('recusa registros malformados ou com parâmetros adulterados', async () => {
    expect((await verifySecret('x', 'texto-qualquer', FAST)).valid).toBe(false);
    expect((await verifySecret('x', 'bcrypt$1$2$3$aaaa$bbbb', FAST)).valid).toBe(false);
    // N enorme não pode ser aceito (evitaria um consumo absurdo de memória)
    const huge = `scrypt$${2 ** 30}$8$1$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(32).toString('base64')}`;
    expect((await verifySecret('x', huge, FAST)).valid).toBe(false);
    // N que não é potência de 2
    const odd = `scrypt$1000$8$1$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(32).toString('base64')}`;
    expect((await verifySecret('x', odd, FAST)).valid).toBe(false);
  });

  it('os parâmetros de produção seguem o mínimo recomendado (N=2^17, r=8, p=1)', () => {
    expect(DEFAULT_PARAMS).toEqual({ N: 131072, r: 8, p: 1, keylen: 32 });
  });
});
