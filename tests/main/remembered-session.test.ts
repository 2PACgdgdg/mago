import { beforeEach, describe, expect, it } from 'vitest';
import { LocalAuthProvider } from '../../src/main/auth/local-auth-provider';
import type { ScryptParams } from '../../src/main/auth/password';
import { REMEMBER_IDLE_MS, REMEMBER_MAX_MS, RememberedSessions, type SecretVault, type TokenFile } from '../../src/main/auth/remembered-session';
import { AuditLog } from '../../src/main/auth/user-repo';
import { openDatabase, type Db } from '../../src/main/db/database';
import { OnboardingRepo } from '../../src/main/onboarding/repo';

const FAST: ScryptParams = { N: 2 ** 10, r: 8, p: 1, keylen: 32 };
const PASSWORD = 'correct horse battery';
const DAY = 86_400_000;

/** Cofre falso: "cifra" prefixando o texto, e recusa o que não foi cifrado por ele (como o DPAPI recusa o de outro usuário). */
function fakeVault(available = true): SecretVault {
  return {
    available: () => available,
    encrypt: (text) => Buffer.from(`enc:${text}`, 'utf8'),
    decrypt: (data) => {
      const text = data.toString('utf8');
      if (!text.startsWith('enc:')) throw new Error('não decifra');
      return text.slice(4);
    }
  };
}

function memoryFile(): TokenFile & { content: Buffer | null } {
  const file = {
    content: null as Buffer | null,
    read: () => file.content,
    write: (data: Buffer) => {
      file.content = data;
    },
    remove: () => {
      file.content = null;
    }
  };
  return file;
}

let db: Db;
let clock: number;
let file: ReturnType<typeof memoryFile>;
let sessions: RememberedSessions;
let auth: LocalAuthProvider;

async function newUser(email = 'ana@exemplo.com'): Promise<{ id: string; recoveryCode: string }> {
  const result = await auth.register({ email, displayName: 'Ana', password: PASSWORD });
  if (!result.ok) throw new Error(result.error.message);
  return { id: result.data.user.id, recoveryCode: result.data.recoveryCode };
}

const rows = () => db.prepare('SELECT * FROM remembered_sessions').all() as Array<Record<string, string | number>>;
const tokenInFile = (): string => (JSON.parse(file.content!.toString('utf8').slice(4)) as { token: string }).token;

beforeEach(() => {
  db = openDatabase(':memory:');
  clock = 1_800_000_000_000;
  file = memoryFile();
  sessions = new RememberedSessions(db, fakeVault(), file, () => clock);
  auth = new LocalAuthProvider(db, { params: FAST, now: () => clock });
});

describe('manter-me conectado: guardar e restaurar', () => {
  it('guarda a sessão e a restaura ao abrir o app (a conta certa volta)', async () => {
    const { id } = await newUser();
    const kept = sessions.remember(id);
    expect(kept.ok && kept.expiresAt).toBe(clock + REMEMBER_IDLE_MS);
    expect(sessions.restore()).toBe(id);
    expect(sessions.restore()).toBe(id); // abrir de novo continua valendo
  });

  it('o banco guarda só o hash do token; o token puro só existe cifrado no arquivo', async () => {
    const { id } = await newUser();
    sessions.remember(id);
    const token = tokenInFile();
    expect(token.length).toBeGreaterThanOrEqual(43); // 32 bytes em base64url
    expect(JSON.stringify(rows())).not.toContain(token);
    expect(String(rows()[0]!['token_hash'])).toMatch(/^[0-9a-f]{64}$/);
    // nem o registro de eventos guarda o token
    expect(JSON.stringify(new AuditLog(db).list(id))).not.toContain(token);
  });

  it('cada sessão tem um token novo, e uma nova substitui a anterior (uma só linha por computador)', async () => {
    const { id } = await newUser();
    sessions.remember(id);
    const first = tokenInFile();
    sessions.remember(id);
    expect(tokenInFile()).not.toBe(first);
    expect(rows()).toHaveLength(1);
    expect(sessions.restore()).toBe(id);
  });

  it('registra no histórico de segurança que a sessão foi mantida, restaurada e esquecida (sem dados pessoais)', async () => {
    const { id } = await newUser();
    sessions.remember(id);
    sessions.restore();
    sessions.forget();
    const events = new AuditLog(db).list(id).map((e) => e.event);
    expect(events).toEqual(expect.arrayContaining(['session_remembered', 'session_restored', 'session_forgotten']));
  });
});

describe('manter-me conectado: validade', () => {
  it('vale 30 dias sem uso, e cada abertura renova o prazo', async () => {
    const { id } = await newUser();
    sessions.remember(id);
    clock += 20 * DAY;
    expect(sessions.restore()).toBe(id); // renova: passa a valer até +30 dias a partir de hoje
    clock += 29 * DAY;
    expect(sessions.restore()).toBe(id);
  });

  it('30 dias sem abrir o app e a sessão expira: a senha é pedida de novo (e o arquivo some)', async () => {
    const { id } = await newUser();
    sessions.remember(id);
    clock += REMEMBER_IDLE_MS + 1;
    expect(sessions.restore()).toBeNull();
    expect(rows()).toHaveLength(0);
    expect(file.content).toBeNull();
  });

  it('mesmo usando o app sempre, depois de 90 dias a senha é pedida de novo', async () => {
    const { id } = await newUser();
    sessions.remember(id);
    for (let day = 25; day <= 75; day += 25) {
      clock = 1_800_000_000_000 + day * DAY;
      expect(sessions.restore(), `dia ${day}`).toBe(id);
    }
    clock = 1_800_000_000_000 + REMEMBER_MAX_MS + 1;
    expect(sessions.restore()).toBeNull();
  });

  it('o prazo renovado nunca passa do limite de 90 dias', async () => {
    const { id } = await newUser();
    sessions.remember(id);
    for (const day of [25, 50, 75]) {
      clock = 1_800_000_000_000 + day * DAY;
      expect(sessions.restore(), `dia ${day}`).toBe(id);
    }
    // aos 75 dias o prazo de 30 dias passaria dos 90: fica exatamente no limite absoluto
    expect(Number(rows()[0]!['expires_at'])).toBe(1_800_000_000_000 + REMEMBER_MAX_MS);
  });
});

describe('manter-me conectado: adulteração e revogação', () => {
  it('um token diferente do registrado é recusado e apaga a sessão (arquivo e banco)', async () => {
    const { id } = await newUser();
    sessions.remember(id);
    const content = JSON.parse(file.content!.toString('utf8').slice(4)) as { v: number; id: string; token: string };
    file.content = Buffer.from(`enc:${JSON.stringify({ ...content, token: 'x'.repeat(43) })}`, 'utf8');
    expect(sessions.restore()).toBeNull();
    expect(rows()).toHaveLength(0);
    expect(file.content).toBeNull();
    expect(new AuditLog(db).list(id).map((e) => e.event)).toContain('session_rejected');
  });

  it('um arquivo que o Windows não decifra (de outro usuário ou corrompido) é ignorado e removido', async () => {
    const { id } = await newUser();
    sessions.remember(id);
    file.content = Buffer.from('lixo qualquer', 'utf8');
    expect(sessions.restore()).toBeNull();
    expect(file.content).toBeNull();
  });

  it('um arquivo com o formato errado é recusado', async () => {
    file.content = Buffer.from(`enc:${JSON.stringify({ v: 2, id: 'abc', token: 'curto' })}`, 'utf8');
    expect(sessions.restore()).toBeNull();
    expect(file.content).toBeNull();
  });

  it('um arquivo que aponta para uma sessão que não existe mais é removido', async () => {
    const { id } = await newUser();
    sessions.remember(id);
    db.prepare('DELETE FROM remembered_sessions').run();
    expect(sessions.restore()).toBeNull();
    expect(file.content).toBeNull();
  });

  it('esquecer o computador apaga o arquivo e a linha, e a sessão não volta mais', async () => {
    const { id } = await newUser();
    sessions.remember(id);
    sessions.forget();
    expect(file.content).toBeNull();
    expect(rows()).toHaveLength(0);
    expect(sessions.restore()).toBeNull();
  });

  it('trocar a senha revoga a sessão mantida', async () => {
    const { id } = await newUser();
    sessions.remember(id);
    const changed = await auth.changePassword(id, { currentPassword: PASSWORD, newPassword: 'another long passphrase' });
    expect(changed.ok).toBe(true);
    expect(sessions.restore()).toBeNull();
  });

  it('redefinir a senha pelo código de recuperação revoga a sessão mantida', async () => {
    const { id, recoveryCode } = await newUser();
    sessions.remember(id);
    const reset = await auth.resetPassword({ email: 'ana@exemplo.com', recoveryCode, newPassword: 'another long passphrase' });
    expect(reset.ok).toBe(true);
    expect(sessions.restore()).toBeNull();
  });

  it('excluir a conta apaga as sessões mantidas dela', async () => {
    const { id } = await newUser();
    sessions.remember(id);
    const deleted = await auth.deleteAccount(id, { password: PASSWORD });
    expect(deleted.ok).toBe(true);
    expect(rows()).toHaveLength(0);
    expect(sessions.restore()).toBeNull();
  });

  it('uma conta nunca restaura a sessão de outra, e "info" só vale para a conta dona', async () => {
    const ana = await newUser();
    const bia = await newUser('bia@exemplo.com');
    sessions.remember(ana.id);
    expect(sessions.restore()).toBe(ana.id);
    expect(sessions.info(ana.id).active).toBe(true);
    expect(sessions.info(bia.id).active).toBe(false);
    expect(sessions.info(null)).toEqual({ supported: true, active: false, since: null, expiresAt: null });
  });

  it('"info" mostra desde quando e até quando, e deixa de ser ativa quando expira', async () => {
    const { id } = await newUser();
    sessions.remember(id);
    expect(sessions.info(id)).toEqual({ supported: true, active: true, since: clock, expiresAt: clock + REMEMBER_IDLE_MS });
    clock += REMEMBER_IDLE_MS + 1;
    expect(sessions.info(id).active).toBe(false);
  });
});

describe('manter-me conectado: sem o cofre do Windows', () => {
  it('não guarda nada, diz que não é suportado e não restaura', async () => {
    const unsupported = new RememberedSessions(db, fakeVault(false), file, () => clock);
    const { id } = await newUser();
    const result = unsupported.remember(id);
    expect(result.ok).toBe(false);
    expect(file.content).toBeNull();
    expect(rows()).toHaveLength(0);
    expect(unsupported.restore()).toBeNull();
    expect(unsupported.info(id)).toEqual({ supported: false, active: false, since: null, expiresAt: null });
  });

  it('se gravar o arquivo falha, a sessão não fica pela metade (nem arquivo, nem linha)', async () => {
    const broken: TokenFile = {
      read: () => null,
      write: () => {
        throw new Error('disco cheio');
      },
      remove: () => undefined
    };
    const failing = new RememberedSessions(db, fakeVault(), broken, () => clock);
    const { id } = await newUser();
    expect(failing.remember(id).ok).toBe(false);
    expect(rows()).toHaveLength(0);
  });

  it('um erro inesperado ao restaurar nunca derruba o app: devolve null', async () => {
    const exploding: TokenFile = {
      read: () => {
        throw new Error('arquivo travado');
      },
      write: () => undefined,
      remove: () => undefined
    };
    expect(new RememberedSessions(db, fakeVault(), exploding, () => clock).restore()).toBeNull();
  });
});

describe('apresentação inicial (primeiro acesso)', () => {
  it('começa como não concluída; concluir guarda a data e se foi pulada, só para aquela conta', async () => {
    const ana = await newUser();
    const bia = await newUser('bia@exemplo.com');
    const repo = new OnboardingRepo(db, () => clock);
    expect(repo.get(ana.id)).toEqual({ done: false, doneAt: null, skipped: false });
    expect(repo.finish(ana.id, true)).toEqual({ done: true, doneAt: clock, skipped: true });
    expect(repo.get(ana.id)).toEqual({ done: true, doneAt: clock, skipped: true });
    expect(repo.get(bia.id).done).toBe(false);
  });

  it('o que foi guardado vale nos próximos acessos (um novo repositório sobre o mesmo banco lê o mesmo)', async () => {
    const { id } = await newUser();
    new OnboardingRepo(db, () => clock).finish(id, false);
    expect(new OnboardingRepo(db).get(id)).toEqual({ done: true, doneAt: clock, skipped: false });
  });

  it('um valor corrompido no banco conta como "ainda não vista" (a pessoa vê a apresentação, nunca fica presa)', async () => {
    const { id } = await newUser();
    db.prepare("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'onboarding.done', 'não é json')").run(id);
    expect(new OnboardingRepo(db).get(id).done).toBe(false);
    db.prepare("UPDATE user_settings SET value = '{\"at\":\"ontem\"}' WHERE user_id = ? AND key = 'onboarding.done'").run(id);
    expect(new OnboardingRepo(db).get(id).done).toBe(false);
  });

  it('concluir de novo só atualiza o registro (uma linha por conta) e apagar a conta apaga o registro', async () => {
    const { id } = await newUser();
    const repo = new OnboardingRepo(db, () => clock);
    repo.finish(id, true);
    repo.finish(id, false);
    expect(db.prepare("SELECT COUNT(*) AS n FROM user_settings WHERE user_id = ? AND key = 'onboarding.done'").get(id)).toEqual({ n: 1 });
    await auth.deleteAccount(id, { password: PASSWORD });
    expect(db.prepare("SELECT COUNT(*) AS n FROM user_settings WHERE key = 'onboarding.done'").get()).toEqual({ n: 0 });
  });
});
