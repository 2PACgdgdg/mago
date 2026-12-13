import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
  keylen: number;
}

/**
 * Valores de produção: scrypt N=2^17, r=8, p=1, uma das configurações mínimas
 * recomendadas pela OWASP (usa ~128 MiB por hash). Os testes passam parâmetros menores.
 */
export const DEFAULT_PARAMS: ScryptParams = { N: 2 ** 17, r: 8, p: 1, keylen: 32 };

const FORMAT_TAG = 'scrypt';
/** Limites para recusar parâmetros adulterados no banco (evita consumo absurdo de memória). */
const MAX_N = 2 ** 20;
const MAX_R = 16;
const MAX_P = 4;

function derive(secret: string, salt: Buffer, params: ScryptParams): Promise<Buffer> {
  const options: ScryptOptions = {
    N: params.N,
    r: params.r,
    p: params.p,
    maxmem: 128 * params.N * params.r + 64 * 1024 * 1024
  };
  return new Promise((resolve, reject) => {
    scrypt(secret.normalize('NFKC'), salt, params.keylen, options, (error, key) =>
      error ? reject(error) : resolve(key)
    );
  });
}

export async function hashSecret(secret: string, params: ScryptParams = DEFAULT_PARAMS): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(secret, salt, params);
  return [FORMAT_TAG, params.N, params.r, params.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export interface VerifyResult {
  valid: boolean;
  /** true quando o hash foi gerado com parâmetros mais fracos que os atuais. */
  needsRehash: boolean;
}

export async function verifySecret(
  secret: string,
  stored: string,
  current: ScryptParams = DEFAULT_PARAMS
): Promise<VerifyResult> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== FORMAT_TAG) return { valid: false, needsRehash: false };
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4] ?? '', 'base64');
  const expected = Buffer.from(parts[5] ?? '', 'base64');
  const sane =
    Number.isInteger(N) && N >= 2 && N <= MAX_N && (N & (N - 1)) === 0 &&
    Number.isInteger(r) && r >= 1 && r <= MAX_R &&
    Number.isInteger(p) && p >= 1 && p <= MAX_P &&
    salt.length >= 8 && expected.length >= 16;
  if (!sane) return { valid: false, needsRehash: false };

  const actual = await derive(secret, salt, { N, r, p, keylen: expected.length });
  const valid = actual.length === expected.length && timingSafeEqual(actual, expected);
  const needsRehash = valid && (N < current.N || r < current.r || p < current.p || expected.length < current.keylen);
  return { valid, needsRehash };
}
