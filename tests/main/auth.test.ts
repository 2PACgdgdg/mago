import { beforeEach, describe, expect, it } from 'vitest';
import { LocalAuthProvider, lockDurationMs } from '../../src/main/auth/local-auth-provider';
import type { ScryptParams } from '../../src/main/auth/password';
import { AuditLog } from '../../src/main/auth/user-repo';
import { openDatabase, type Db } from '../../src/main/db/database';

const FAST: ScryptParams = { N: 2 ** 10, r: 8, p: 1, keylen: 32 };
const PASSWORD = 'correct horse battery';
const NEW_PASSWORD = 'another long passphrase';

let db: Db;
let clock: number;
let auth: LocalAuthProvider;

beforeEach(() => {
  db = openDatabase(':memory:');
  clock = 1_700_000_000_000;
  auth = new LocalAuthProvider(db, { params: FAST, now: () => clock });
});

async function registerAna(): Promise<{ id: string; recoveryCode: string }> {
  const result = await auth.register({ email: 'ana@exemplo.com', displayName: 'Ana', password: PASSWORD });
  if (!result.ok) throw new Error(`cadastro falhou: ${result.error.message}`);
  return { id: result.data.user.id, recoveryCode: result.data.recoveryCode };
}

describe('cadastro', () => {
  it('cria a conta, devolve o código de recuperação e não grava segredos em texto puro', async () => {
    const { id, recoveryCode } = await registerAna();
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
    expect(row['password_hash']).toMatch(/^scrypt\$/);
    expect(row['recovery_hash']).toMatch(/^scrypt\$/);
    const dump = JSON.stringify(row);
    expect(dump).not.toContain(PASSWORD);
    expect(dump).not.toContain(recoveryCode.replaceAll('-', ''));
  });

  it('o cadastro já conta como primeiro acesso', async () => {
    const result = await auth.register({ email: 'ana@exemplo.com', displayName: 'Ana', password: PASSWORD });
    expect(result.ok && result.data.user.lastLoginAt).toBe(clock);
  });

  it('recusa e-mail repetido, ignorando maiúsculas', async () => {
    await registerAna();
    const again = await auth.register({ email: 'ANA@exemplo.com', displayName: 'Outra', password: NEW_PASSWORD });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe('EMAIL_TAKEN');
  });
});

describe('login', () => {
  it('entra com a senha certa e registra o último acesso', async () => {
    await registerAna();
    clock += 5000;
    const result = await auth.login({ email: 'ana@exemplo.com', password: PASSWORD });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.lastLoginAt).toBe(clock);
  });

  it('não revela se o e-mail existe: mesma mensagem para e-mail desconhecido e senha errada', async () => {
    await registerAna();
    const wrong = await auth.login({ email: 'ana@exemplo.com', password: 'senha errada aqui' });
    const unknown = await auth.login({ email: 'ninguem@exemplo.com', password: 'senha errada aqui' });
    expect(wrong.ok || unknown.ok).toBe(false);
    if (!wrong.ok && !unknown.ok) {
      expect(wrong.error.code).toBe('AUTH_INVALID');
      expect(wrong.error.message).toBe(unknown.error.message);
    }
  });

  it('bloqueia depois de 5 senhas erradas e libera quando o tempo passa', async () => {
    await registerAna();
    for (let i = 1; i <= 4; i++) {
      const r = await auth.login({ email: 'ana@exemplo.com', password: `errada-numero-${i}` });
      expect(r.ok === false && r.error.code).toBe('AUTH_INVALID');
    }
    const fifth = await auth.login({ email: 'ana@exemplo.com', password: 'errada-numero-5' });
    expect(fifth.ok === false && fifth.error.code).toBe('AUTH_LOCKED');

    // mesmo com a senha certa, continua bloqueada durante a janela
    const during = await auth.login({ email: 'ana@exemplo.com', password: PASSWORD });
    expect(during.ok === false && during.error.code).toBe('AUTH_LOCKED');
    if (!during.ok) expect(during.error.retryAfterMs).toBeGreaterThan(0);

    clock += 61_000;
    const after = await auth.login({ email: 'ana@exemplo.com', password: PASSWORD });
    expect(after.ok).toBe(true);

    // o sucesso zera o contador
    const row = db.prepare('SELECT failed_attempts, locked_until FROM users').get() as {
      failed_attempts: number;
      locked_until: number | null;
    };
    expect(row).toMatchObject({ failed_attempts: 0, locked_until: null });
  });

  it('aplica um freio global contra varredura de e-mails', async () => {
    let last: Awaited<ReturnType<typeof auth.login>> | undefined;
    for (let i = 0; i < 16; i++) {
      last = await auth.login({ email: `alvo${i}@exemplo.com`, password: 'qualquer senha aqui' });
    }
    expect(last?.ok === false && last.error.code).toBe('RATE_LIMITED');
    clock += 61_000;
    const later = await auth.login({ email: 'alvo@exemplo.com', password: 'qualquer senha aqui' });
    expect(later.ok === false && later.error.code).toBe('AUTH_INVALID');
  });

  it('o bloqueio progressivo dobra até o teto de 30 minutos', () => {
    expect([4, 5, 6, 7].map(lockDurationMs)).toEqual([0, 60_000, 120_000, 240_000]);
    expect(lockDurationMs(50)).toBe(30 * 60_000);
  });
});

describe('redefinição de senha', () => {
  it('troca a senha com o código, gira o código e invalida o antigo', async () => {
    const { recoveryCode } = await registerAna();
    // aceita o código digitado em minúsculas e sem hífens
    const typed = recoveryCode.toLowerCase().replaceAll('-', ' ');
    const reset = await auth.resetPassword({ email: 'ana@exemplo.com', recoveryCode: typed, newPassword: NEW_PASSWORD });
    expect(reset.ok).toBe(true);
    if (!reset.ok) return;
    expect(reset.data.recoveryCode).not.toBe(recoveryCode);

    expect((await auth.login({ email: 'ana@exemplo.com', password: PASSWORD })).ok).toBe(false);
    expect((await auth.login({ email: 'ana@exemplo.com', password: NEW_PASSWORD })).ok).toBe(true);

    const reuse = await auth.resetPassword({
      email: 'ana@exemplo.com',
      recoveryCode,
      newPassword: 'mais uma senha longa'
    });
    expect(reuse.ok).toBe(false);
  });

  it('recusa código errado e e-mail desconhecido com a mesma mensagem', async () => {
    await registerAna();
    const badCode = await auth.resetPassword({
      email: 'ana@exemplo.com',
      recoveryCode: 'AAAAA-BBBBB-CCCCC-DDDDD',
      newPassword: NEW_PASSWORD
    });
    const unknown = await auth.resetPassword({
      email: 'ninguem@exemplo.com',
      recoveryCode: 'AAAAA-BBBBB-CCCCC-DDDDD',
      newPassword: NEW_PASSWORD
    });
    expect(badCode.ok || unknown.ok).toBe(false);
    if (!badCode.ok && !unknown.ok) expect(badCode.error.message).toBe(unknown.error.message);
  });

  it('o bloqueio também vale para a redefinição, até o tempo passar', async () => {
    const { recoveryCode } = await registerAna();
    for (let i = 0; i < 5; i++) await auth.login({ email: 'ana@exemplo.com', password: `errada-${i}-xxxxxxx` });
    const locked = await auth.resetPassword({ email: 'ana@exemplo.com', recoveryCode, newPassword: NEW_PASSWORD });
    // enquanto bloqueada, nem a redefinição passa: o bloqueio vale para qualquer tentativa de credencial
    expect(locked.ok === false && locked.error.code).toBe('AUTH_LOCKED');
    clock += 61_000;
    const ok = await auth.resetPassword({ email: 'ana@exemplo.com', recoveryCode, newPassword: NEW_PASSWORD });
    expect(ok.ok).toBe(true);
    expect((await auth.login({ email: 'ana@exemplo.com', password: NEW_PASSWORD })).ok).toBe(true);
  });
});

describe('ações sensíveis da conta', () => {
  it('troca a senha só com a senha atual correta', async () => {
    const { id } = await registerAna();
    const bad = await auth.changePassword(id, { currentPassword: 'não é essa senha', newPassword: NEW_PASSWORD });
    expect(bad.ok === false && bad.error.fields?.['password']).toBeTruthy();
    const good = await auth.changePassword(id, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    expect(good.ok).toBe(true);
    expect((await auth.login({ email: 'ana@exemplo.com', password: NEW_PASSWORD })).ok).toBe(true);
  });

  it('gera outro código de recuperação e o anterior para de valer', async () => {
    const { id, recoveryCode } = await registerAna();
    const next = await auth.regenerateRecoveryCode(id, { password: PASSWORD });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const withOld = await auth.resetPassword({ email: 'ana@exemplo.com', recoveryCode, newPassword: NEW_PASSWORD });
    expect(withOld.ok).toBe(false);
    const withNew = await auth.resetPassword({
      email: 'ana@exemplo.com',
      recoveryCode: next.data.recoveryCode,
      newPassword: NEW_PASSWORD
    });
    expect(withNew.ok).toBe(true);
  });

  it('exclui a conta e todos os seus registros, mas só com a senha certa', async () => {
    const { id } = await registerAna();
    const refused = await auth.deleteAccount(id, { password: 'senha errada mesmo' });
    expect(refused.ok).toBe(false);
    expect(auth.getUser(id)).not.toBeNull();

    const done = await auth.deleteAccount(id, { password: PASSWORD });
    expect(done.ok).toBe(true);
    expect(auth.getUser(id)).toBeNull();
    expect(new AuditLog(db).count(id)).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 0 });
  });

  it('o registro de eventos nunca contém e-mail, senha ou código de recuperação', async () => {
    const { id, recoveryCode } = await registerAna();
    await auth.login({ email: 'ana@exemplo.com', password: 'errada de propósito' });
    await auth.login({ email: 'ana@exemplo.com', password: PASSWORD });
    const dump = JSON.stringify(new AuditLog(db).list(id));
    expect(dump).toContain('register');
    expect(dump).toContain('login_failed');
    for (const secret of ['ana@exemplo.com', PASSWORD, recoveryCode, 'errada de propósito']) {
      expect(dump).not.toContain(secret);
    }
  });
});
