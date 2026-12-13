import { describe, expect, it } from 'vitest';
import { AdminAccess, adminUserHash, credentialFingerprint, isAdminCredential, type AdminCredential } from '../../src/main/auth/admin';
import { hashSecret, type ScryptParams } from '../../src/main/auth/password';
import { openDatabase } from '../../src/main/db/database';

const FAST: ScryptParams = { N: 2 ** 10, r: 8, p: 1, keylen: 32 };

async function setup(now = { t: 1_000 }) {
  const db = openDatabase(':memory:');
  db.prepare(`INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES ('u1','ana@exemplo.com','Ana','x','y',1)`).run();
  const cred: AdminCredential = { v: 1, user: adminUserHash('dono'), password: await hashSecret('uma senha longa do dono', FAST) };
  return { db, cred, now, access: new AdminAccess(db, cred, { params: FAST, now: () => now.t }) };
}

describe('acesso de administrador', () => {
  it('sem credencial no build: não configurado, nunca ativo, e o desbloqueio é recusado', async () => {
    const db = openDatabase(':memory:');
    const a = new AdminAccess(db, null, { params: FAST });
    expect(a.status('u1')).toEqual({ configured: false, active: false, since: null, owner: false, via: null });
    expect((await a.unlock('u1', { user: 'dono', password: 'x' })).ok).toBe(false);
  });

  it('libera a conta com o usuário e a senha certos (o usuário ignora maiúsculas e espaços) e grava só a marca, nunca a senha', async () => {
    const { db, access } = await setup();
    expect(access.isAdmin('u1')).toBe(false);
    const r = await access.unlock('u1', { user: ' Dono ', password: 'uma senha longa do dono' });
    expect(r).toMatchObject({ ok: true, data: { configured: true, active: true, since: 1_000 } });
    expect(access.isAdmin('u1')).toBe(true);
    const saved = JSON.stringify(db.prepare('SELECT * FROM user_settings').all());
    expect(saved).not.toContain('uma senha longa do dono');
    expect(saved).not.toContain('scrypt$');
  });

  it('usuário ou senha errados: mesma mensagem, e o bloqueio progressivo depois de 5 tentativas', async () => {
    const { access, now } = await setup();
    const a = await access.unlock('u1', { user: 'outro', password: 'uma senha longa do dono' });
    const b = await access.unlock('u1', { user: 'dono', password: 'errada' });
    expect(!a.ok && !b.ok && a.error.message === b.error.message).toBe(true);
    for (let i = 0; i < 3; i++) await access.unlock('u1', { user: 'dono', password: 'errada' });
    const locked = await access.unlock('u1', { user: 'dono', password: 'uma senha longa do dono' });
    expect(!locked.ok && locked.error.code).toBe('AUTH_LOCKED');
    now.t += 61_000;
    expect((await access.unlock('u1', { user: 'dono', password: 'uma senha longa do dono' })).ok).toBe(true);
  });

  it('trocar a credencial no build (nova senha) invalida o acesso já liberado; desligar remove', async () => {
    const { db, access } = await setup();
    await access.unlock('u1', { user: 'dono', password: 'uma senha longa do dono' });
    const other: AdminCredential = { v: 1, user: adminUserHash('dono'), password: await hashSecret('outra senha do dono', FAST) };
    expect(credentialFingerprint(other)).not.toBe(credentialFingerprint((access as unknown as { credential: AdminCredential }).credential));
    expect(new AdminAccess(db, other, { params: FAST }).isAdmin('u1')).toBe(false);
    expect(access.lock('u1').active).toBe(false);
    expect(access.isAdmin('u1')).toBe(false);
  });

  it('confere o formato da credencial embutida', () => {
    expect(isAdminCredential({ v: 1, user: 'a'.repeat(64), password: 'scrypt$1$2$3$x$y' })).toBe(true);
    expect(isAdminCredential({ v: 1, user: 'dono', password: 'scrypt$...' })).toBe(false);
    expect(isAdminCredential(null)).toBe(false);
  });
});

describe('conta do dono (instalador pessoal)', () => {
  async function ownerSetup() {
    const db = openDatabase(':memory:');
    db.prepare(`INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES ('dono','dono@exemplo.com','Dono','x','y',100)`).run();
    db.prepare(`INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES ('visita','visita@exemplo.com','Visita','x','y',200)`).run();
    const cred: AdminCredential = { v: 1, user: adminUserHash('dono'), password: await hashSecret('uma senha longa do dono', FAST), owner: true };
    return { db, access: new AdminAccess(db, cred, { params: FAST, now: () => 1_000 }) };
  }

  it('a primeira conta criada já tem todos os privilégios, sem senha; as outras não', async () => {
    const { access } = await ownerSetup();
    expect(access.status('dono')).toEqual({ configured: true, active: true, since: 100, owner: true, via: 'owner' });
    expect(access.status('visita')).toMatchObject({ active: false, owner: false, via: null });
    expect(access.isAdmin('visita')).toBe(false);
  });

  it('o dono desliga e religa sem senha; outra conta não usa o "religar"', async () => {
    const { access } = await ownerSetup();
    expect(access.lock('dono')).toMatchObject({ active: false, owner: true });
    expect(access.isAdmin('dono')).toBe(false);
    expect(access.ownerOn('dono')).toMatchObject({ ok: true, data: { active: true, via: 'owner' } });
    expect(access.ownerOn('visita').ok).toBe(false);
  });

  it('sem a marca de instalador pessoal, ninguém vira administrador sozinho (é preciso a senha)', async () => {
    const { db } = await ownerSetup();
    const cred: AdminCredential = { v: 1, user: adminUserHash('dono'), password: await hashSecret('uma senha longa do dono', FAST) };
    const access = new AdminAccess(db, cred, { params: FAST });
    expect(access.isAdmin('dono')).toBe(false);
    expect((await access.unlock('visita', { user: 'dono', password: 'uma senha longa do dono' })).ok).toBe(true);
    expect(access.status('visita')).toMatchObject({ active: true, via: 'password' });
  });

  it('a credencial com a marca "owner" tem o formato aceito; outros tipos na marca, não', () => {
    expect(isAdminCredential({ v: 1, user: 'a'.repeat(64), password: 'scrypt$1$2$3$x$y', owner: true })).toBe(true);
    expect(isAdminCredential({ v: 1, user: 'a'.repeat(64), password: 'scrypt$1$2$3$x$y', owner: 'sim' })).toBe(false);
  });
});
