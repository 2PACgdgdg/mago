import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PURPOSES, PURPOSE_GOAL, GAME_BY_ID, purposeOf } from '@shared/games';
import type { RememberInfo } from '@shared/auth';
import type { AdminStatus } from '@shared/admin';
import type { PrivacySummary } from '@shared/privacy';
import { useAuth, useUser } from '../../auth/AuthContext';
import { Alert, LockNotice, PageHeader, PasswordField, Pill, TextField, useCountdown } from '../../components/ui';
import { GameChoices } from '../../components/GameChoices';
import { usePrefs } from '../../engine/hooks';
import { call } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { useFormErrors } from '../../lib/useFormErrors';
import { NetworkConsent, NetworkLog, ToolsConsent } from '../../network/NetworkConsent';
import { useNetwork, type NetworkView } from '../../network/useNetwork';
import { RecoveryCodeCard } from '../auth/RecoveryCodeCard';

export function Settings() {
  // A chave da consulta à internet e o resumo de privacidade ficam na mesma página: o resumo é relido quando a chave muda.
  const network = useNetwork();
  return (
    <div className="page">
      <PageHeader title="Configurações e privacidade" subtitle="Sua conta, o que é armazenado e como apagar tudo." />
      <AccountSection />
      <RememberSection />
      <GameSection />
      <IntroSection />
      <ChangePasswordSection />
      <RecoveryCodeSection />
      <AdminSection />
      <NetworkSection network={network} />
      <PrivacySection networkKey={`${network.state?.enabled ?? ''}-${network.state?.tools.enabled ?? ''}`} />
      <DangerSection />
    </div>
  );
}

function NetworkSection({ network }: { network: NetworkView }) {
  return (
    <>
      <NetworkConsent view={network} />
      <ToolsConsent view={network} />
      <section className="card">
        <h3>Consultas que o Mago fez nesta sessão</h3>
        <p className="muted">O registro fica só na memória e some ao fechar o app.</p>
        <NetworkLog view={network} />
      </section>
    </>
  );
}

/** "Manter-me conectado": mostra se a sessão deste computador está mantida e deixa a pessoa esquecê-la. */
function RememberSection() {
  const [info, setInfo] = useState<RememberInfo | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void call('auth:remember-info').then((r) => {
      if (alive && r.ok) setInfo(r.data);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function forget() {
    setBusy(true);
    const result = await call('auth:remember-revoke');
    setBusy(false);
    if (result.ok) setInfo(result.data);
  }

  return (
    <section className="card" data-testid="remember-section" data-active={info === null ? 'loading' : String(info.active)}>
      <h3>Sessão neste computador</h3>
      {info === null ? (
        <p className="muted">Consultando…</p>
      ) : !info.supported ? (
        <p>O Windows não ofereceu o cofre de credenciais neste computador, então o Mago não consegue manter a sessão. Você entra com a senha cada vez que abre o app.</p>
      ) : info.active ? (
        <>
          <p>
            A sua sessão está mantida neste computador desde {formatDateTime(info.since)}. Ela vale até {formatDateTime(info.expiresAt)} se você não abrir o app antes, e cada abertura renova esse prazo, até 90 dias no total.
          </p>
          <p className="muted spaced">
            A sessão termina quando você sai da conta, troca a senha ou usa o botão abaixo. O que a mantém fica cifrado pelo Windows, só para o seu usuário, e o Mago nunca guarda a sua senha.
          </p>
          <div className="spaced">
            <button type="button" className="btn btn-secondary" onClick={() => void forget()} disabled={busy} data-testid="remember-revoke">
              {busy ? 'Esquecendo…' : 'Esquecer este computador'}
            </button>
          </div>
        </>
      ) : (
        <p>A sessão não está mantida: ao fechar o app, você entra de novo com a senha. Para mudar isso, marque "Manter-me conectado" na próxima vez que entrar.</p>
      )}
    </section>
  );
}

/** O jogo que direciona as recomendações: pode ser trocado a qualquer momento, sem refazer a configuração inicial. */
function GameSection() {
  const { prefs, loaded, saving, error, save } = usePrefs();
  const purpose = purposeOf(prefs.goal);
  const game = purpose === 'gaming' && prefs.game ? GAME_BY_ID[prefs.game] : null;
  const purposeTitle = PURPOSES.find((p) => p.id === purpose)?.title ?? '';
  return (
    <section className="card" data-testid="game-setting">
      <h3>Jogo das recomendações</h3>
      <p>
        Jogo atual:{' '}
        <strong data-testid="game-current">{game ? game.name : purpose === 'gaming' ? 'nenhum jogo escolhido' : `nenhum (perfil ${purposeTitle})`}</strong>
      </p>
      <p className="muted">
        As recomendações levam em conta os requisitos, as tecnologias oficiais e a prioridade do jogo. Ao escolher outro, as recomendações passam a considerar o novo jogo e a escolha fica salva para os próximos acessos.
        {purpose !== 'gaming' ? ' Escolher um jogo muda o seu perfil para Jogos; dá para voltar ao Trabalho ou ao Uso geral em Perfil e nível.' : ''}
      </p>
      {error ? <Alert variant="danger">{error}</Alert> : null}
      <fieldset className="choice-set spaced" disabled={!loaded}>
        <legend className="sr-only">Escolha o jogo</legend>
        <GameChoices value={game ? prefs.game : null} onChange={(id) => void save({ goal: PURPOSE_GOAL.gaming, game: id })} name="settings-game" disabled={!loaded} />
      </fieldset>
      <p className="muted spaced" role="status" aria-live="polite">
        {saving ? 'Salvando…' : 'Salvo automaticamente, só neste computador.'}
      </p>
      <div className="row">
        <Link className="btn btn-secondary btn-sm" to="/app/recomendacoes">
          Ver as recomendações
        </Link>
        <Link className="btn btn-ghost btn-sm" to="/app/objetivo">
          Perfil e nível
        </Link>
      </div>
    </section>
  );
}

function IntroSection() {
  const navigate = useNavigate();
  return (
    <section className="card">
      <h3>Apresentação inicial</h3>
      <p className="muted">Reveja os seis passos sobre o que o Mago faz. Rever não muda nenhuma escolha sua.</p>
      <div className="spaced">
        <button type="button" className="btn btn-secondary" onClick={() => navigate('/boas-vindas', { state: { replay: true } })} data-testid="replay-onboarding">
          Ver a apresentação de novo
        </button>
      </div>
    </section>
  );
}

function AccountSection() {
  const user = useUser();
  return (
    <section className="card">
      <h3>Conta</h3>
      <dl className="kv">
        <dt>Nome</dt>
        <dd>{user.displayName}</dd>
        <dt>E-mail</dt>
        <dd>{user.email}</dd>
        <dt>Criada em</dt>
        <dd>{formatDateTime(user.createdAt)}</dd>
        <dt>Último acesso</dt>
        <dd>{formatDateTime(user.lastLoginAt)}</dd>
      </dl>
    </section>
  );
}

function ChangePasswordSection() {
  const errors = useFormErrors();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const lockRemaining = useCountdown(errors.lockedUntil);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setDone(false);
    errors.reset();
    const result = await call('auth:change-password', { currentPassword, newPassword });
    setBusy(false);
    if (result.ok) {
      setCurrentPassword('');
      setNewPassword('');
      setDone(true);
    } else {
      errors.apply(result.error);
    }
  }

  return (
    <section className="card">
      <h3>Trocar senha</h3>
      <form onSubmit={onSubmit} noValidate className="narrow">
        <PasswordField
          label="Senha atual"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          error={errors.fields['currentPassword']}
        />
        <PasswordField
          label="Nova senha"
          autoComplete="new-password"
          showStrength
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          error={errors.fields['newPassword']}
          hint="Mínimo de 10 caracteres."
        />
        <div className="form-stack">
          <LockNotice until={errors.lockedUntil} />
          {errors.message ? <Alert variant="danger">{errors.message}</Alert> : null}
          {done ? <Alert variant="ok" role="status">Senha alterada.</Alert> : null}
          <div>
            <button className="btn btn-secondary" type="submit" disabled={busy || lockRemaining > 0}>
              {busy ? 'Salvando…' : 'Trocar senha'}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}

function RecoveryCodeSection() {
  const errors = useFormErrors();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const lockRemaining = useCountdown(errors.lockedUntil);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    errors.reset();
    const result = await call('auth:new-recovery-code', { password });
    setBusy(false);
    setPassword('');
    if (result.ok) setCode(result.data.recoveryCode);
    else errors.apply(result.error);
  }

  return (
    <section className="card">
      <h3>Código de recuperação</h3>
      <p>
        O código gerado no cadastro permite redefinir a senha. Se você o perdeu ou suspeita que alguém o viu, gere outro:
        o anterior deixa de valer.
      </p>
      {code ? (
        <div className="narrow spaced">
          <RecoveryCodeCard
            code={code}
            actionLabel="Concluir"
            onDone={() => {
              setCode(null);
              setOpen(false);
            }}
          />
        </div>
      ) : open ? (
        <form onSubmit={onSubmit} noValidate className="narrow spaced">
          <PasswordField
            label="Confirme a sua senha"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={errors.fields['password']}
          />
          <div className="form-stack">
            <LockNotice until={errors.lockedUntil} />
            {errors.message ? <Alert variant="danger">{errors.message}</Alert> : null}
            <div className="row">
              <button className="btn btn-secondary" type="submit" disabled={busy || lockRemaining > 0}>
                {busy ? 'Gerando…' : 'Gerar novo código'}
              </button>
              <button className="btn btn-ghost" type="button" onClick={() => setOpen(false)}>
                Cancelar
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="spaced">
          <button className="btn btn-secondary" type="button" onClick={() => setOpen(true)}>
            Gerar novo código
          </button>
        </div>
      )}
    </section>
  );
}

/**
 * Acesso de administrador (o dono do Mago). Só aparece se esta versão tem um acesso definido (npm run admin:definir).
 * Libera, nesta conta e neste PC, a receita exata do Mago Tweaks no Modo Extremo.
 */
function AdminSection() {
  const errors = useFormErrors();
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const lockRemaining = useCountdown(errors.lockedUntil);

  useEffect(() => {
    let alive = true;
    void call('admin:status').then((r) => {
      if (alive && r.ok) setStatus(r.data);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!status?.configured) return null;

  async function unlock(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    errors.reset();
    const result = await call('admin:unlock', { user, password });
    setBusy(false);
    setPassword('');
    if (result.ok) {
      setStatus(result.data);
      setUser('');
      window.dispatchEvent(new Event('mago:admin'));
    } else errors.apply(result.error);
  }

  async function lock() {
    const result = await call('admin:lock');
    if (result.ok) {
      setStatus(result.data);
      window.dispatchEvent(new Event('mago:admin'));
    }
  }

  async function ownerOn() {
    const result = await call('admin:owner-on');
    if (result.ok) {
      setStatus(result.data);
      window.dispatchEvent(new Event('mago:admin'));
    }
  }

  return (
    <section className="card" data-testid="admin-section" data-active={String(status.active)}>
      <h3>Acesso de administrador</h3>
      {status.active ? (
        <>
          <p>
            <Pill tone="ok">Administrador</Pill>{' '}
            {status.via === 'owner'
              ? 'Esta é a conta do dono: tem todos os privilégios neste PC, sem senha.'
              : `Esta conta libera, neste PC, a receita exata do Mago Tweaks no Modo Extremo${status.since ? ` (desde ${formatDateTime(status.since)})` : ''}.`}
          </p>
          <div className="row spaced">
            <Link className="btn btn-secondary" to="/app/privilegios" data-testid="admin-privileges">
              Ver os privilégios
            </Link>
            <button className="btn btn-ghost" type="button" onClick={() => void lock()} data-testid="admin-lock">
              Desligar o acesso de administrador
            </button>
          </div>
        </>
      ) : status.owner ? (
        <>
          <p>Esta é a conta do dono, e o acesso de administrador está desligado. Ligue de novo quando quiser, sem senha.</p>
          <div className="spaced">
            <button className="btn btn-secondary" type="button" onClick={() => void ownerOn()} data-testid="admin-owner-on">
              Ligar o acesso de administrador
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            Só para o dono do Mago. Libera, nesta conta e neste PC, a receita exata do Mago Tweaks no Modo Extremo, incluindo o que o Mago não
            faz em outros computadores (tirar o antivírus, desligar o UAC e as proteções do processador).
          </p>
          <form onSubmit={unlock} noValidate className="narrow spaced">
            <TextField
              label="Usuário de administrador"
              autoComplete="username"
              spellCheck={false}
              value={user}
              onChange={(e) => setUser(e.target.value)}
              error={errors.fields['user']}
            />
            <PasswordField
              label="Senha de administrador"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={errors.fields['password']}
            />
            <div className="form-stack">
              <LockNotice until={errors.lockedUntil} />
              {errors.message ? <Alert variant="danger">{errors.message}</Alert> : null}
              <div>
                <button className="btn btn-secondary" type="submit" disabled={busy || lockRemaining > 0} data-testid="admin-unlock">
                  {busy ? 'Conferindo…' : 'Liberar nesta conta'}
                </button>
              </div>
            </div>
          </form>
        </>
      )}
    </section>
  );
}

function PrivacySection({ networkKey }: { networkKey: string }) {
  const [summary, setSummary] = useState<PrivacySummary | null>(null);
  const [exported, setExported] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void call('privacy:summary').then((r) => {
      if (r.ok) setSummary(r.data);
      else setError(r.error.message);
    });
  }, [networkKey]);

  async function exportData() {
    setBusy(true);
    setExported(null);
    setError(null);
    const result = await call('privacy:export');
    setBusy(false);
    if (!result.ok) setError(result.error.message);
    else if (result.data.saved) setExported(result.data.path);
  }

  return (
    <section className="card">
      <h3>Privacidade e dados armazenados</h3>
      <p>
        Esta é a lista completa do que o Mago guarda no seu computador, para que serve e como é protegido.
      </p>
      {error ? <Alert variant="danger">{error}</Alert> : null}
      {summary ? (
        <>
          <dl className="kv spaced">
            <dt>Telemetria</dt>
            <dd>Nenhuma. O app não envia dados de uso.</dd>
            <dt>Conexões de rede</dt>
            <dd data-testid="privacy-network">
              {summary.networkRequests === 'off'
                ? 'Nenhuma. As duas permissões de rede estão desligadas (o padrão).'
                : summary.networkRequests === 'official-sources-only'
                  ? 'Só aos endereços oficiais listados acima, porque você ligou a consulta às notas dos jogos. Nenhum dado seu é enviado.'
                  : summary.networkRequests === 'microsoft-tools-only'
                    ? 'O Mago não se conecta por conta própria. Você deixou ele acionar o winget e o Windows Update, que se conectam à Microsoft para consultar versões.'
                    : 'Aos endereços oficiais das notas dos jogos e, pelo winget e pelo Windows Update (que você liberou), à Microsoft. Nenhum dado seu é enviado pelo Mago.'}
            </dd>
            <dt>Pasta de dados</dt>
            <dd className="mono">{summary.dataDir}</dd>
            <dt>Banco de dados</dt>
            <dd className="mono">{summary.databaseFile}</dd>
            <dt>Eventos de segurança</dt>
            <dd>{summary.auditEventCount} registrados na sua conta</dd>
          </dl>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Dado</th>
                  <th>Para quê</th>
                  <th>Como é protegido</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {summary.inventory.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.label}</strong>
                    </td>
                    <td>{item.purpose}</td>
                    <td>{item.protection}</td>
                    <td>{item.active ? <Pill tone="ok">Em uso</Pill> : <Pill tone="muted">Ainda não coleta</Pill>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      <div className="row spaced">
        <button className="btn btn-secondary" type="button" onClick={exportData} disabled={busy}>
          {busy ? 'Exportando…' : 'Exportar meus dados (JSON)'}
        </button>
        {exported ? <span className="muted">Salvo em {exported}</span> : null}
      </div>
    </section>
  );
}

function DangerSection() {
  const navigate = useNavigate();
  const { signedOut } = useAuth();
  const errors = useFormErrors();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const lockRemaining = useCountdown(errors.lockedUntil);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    errors.reset();
    const result = await call('privacy:delete-account', { password });
    setBusy(false);
    if (result.ok) {
      // A sessão já foi encerrada no processo principal.
      signedOut();
      navigate('/', { replace: true });
    } else {
      setPassword('');
      errors.apply(result.error);
    }
  }

  return (
    <section className="card danger-zone">
      <h3>Excluir conta</h3>
      <p>
        Apaga a sua conta, as configurações e o registro de eventos deste computador. Não há como desfazer, e o código de
        recuperação deixa de existir.
      </p>
      {open ? (
        <form onSubmit={onSubmit} noValidate className="narrow spaced">
          <PasswordField
            label="Confirme a sua senha"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={errors.fields['password']}
          />
          <label className="check">
            <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
            <span>Entendo que isso apaga a conta permanentemente.</span>
          </label>
          <div className="form-stack">
            <LockNotice until={errors.lockedUntil} />
            {errors.message ? <Alert variant="danger">{errors.message}</Alert> : null}
            <div className="row">
              <button className="btn btn-danger" type="submit" disabled={busy || !sure || lockRemaining > 0}>
                {busy ? 'Excluindo…' : 'Excluir minha conta'}
              </button>
              <button className="btn btn-ghost" type="button" onClick={() => setOpen(false)}>
                Cancelar
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="spaced">
          <button className="btn btn-danger" type="button" onClick={() => setOpen(true)}>
            Excluir conta…
          </button>
        </div>
      )}
    </section>
  );
}
