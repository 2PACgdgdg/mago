import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { Alert, LockNotice, PasswordField, TextField, useCountdown } from '../../components/ui';
import { call } from '../../lib/api';
import { useFormErrors } from '../../lib/useFormErrors';
import { AuthLayout } from './AuthLayout';

export function Login() {
  const { state, signedIn } = useAuth();
  const navigate = useNavigate();
  const errors = useFormErrors();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [remember, setRemember] = useState(false);
  // null = ainda consultando; false = o Windows não ofereceu o cofre de credenciais neste computador
  const [rememberSupported, setRememberSupported] = useState<boolean | null>(null);
  const lockRemaining = useCountdown(errors.lockedUntil);

  useEffect(() => {
    let alive = true;
    void call('auth:remember-info').then((r) => {
      if (alive) setRememberSupported(r.ok ? r.data.supported : false);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (state.status === 'authed') return <Navigate to="/app" replace />;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    errors.reset();
    const result = await call('auth:login', { email, password, rememberMe: remember && rememberSupported === true });
    setBusy(false);
    if (result.ok) {
      signedIn(result.data);
      navigate('/app', { replace: true });
    } else {
      setPassword('');
      errors.apply(result.error);
    }
  }

  return (
    <AuthLayout title="Entrar" subtitle="Acesse a sua conta local do Mago.">
      <form onSubmit={onSubmit} noValidate>
        <TextField
          label="E-mail"
          type="email"
          name="email"
          autoComplete="username"
          spellCheck={false}
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors.fields['email']}
        />
        <PasswordField
          label="Senha"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.fields['password']}
        />
        <label className="check remember-check">
          <input
            type="checkbox"
            name="rememberMe"
            checked={remember}
            disabled={rememberSupported === false}
            onChange={(e) => setRemember(e.target.checked)}
          />
          <span>
            Manter-me conectado neste computador
            <span className="hint">
              {rememberSupported === false
                ? 'O Windows não ofereceu o cofre de credenciais neste computador, então não dá para manter a sessão.'
                : 'Você continua conectado ao fechar o app e ao desligar o computador, até sair da conta. Não use em um computador compartilhado.'}
            </span>
          </span>
        </label>
        <div className="form-stack">
          <LockNotice until={errors.lockedUntil} />
          {errors.message ? <Alert variant="danger">{errors.message}</Alert> : null}
          <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy || lockRemaining > 0}>
            {busy ? 'Entrando…' : 'Entrar'}
          </button>
        </div>
      </form>
      <div className="auth-links">
        <Link to="/recuperar">Esqueci minha senha</Link>
        <span>
          Não tem conta? <Link to="/cadastro">Criar conta</Link>
        </span>
      </div>
    </AuthLayout>
  );
}
