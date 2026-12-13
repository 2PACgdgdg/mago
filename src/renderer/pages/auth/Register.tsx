import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import type { PublicUser } from '@shared/auth';
import { useAuth } from '../../auth/AuthContext';
import { Alert, PasswordField, TextField } from '../../components/ui';
import { call } from '../../lib/api';
import { useFormErrors } from '../../lib/useFormErrors';
import { AuthLayout } from './AuthLayout';
import { RecoveryCodeCard } from './RecoveryCodeCard';

export function Register() {
  const { state, signedIn } = useAuth();
  const navigate = useNavigate();
  const errors = useFormErrors();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  // Enquanto o código de recuperação não for confirmado, a tela não redireciona.
  const [created, setCreated] = useState<{ user: PublicUser; recoveryCode: string } | null>(null);

  if (state.status === 'authed' && !created) return <Navigate to="/app" replace />;

  if (created) {
    return (
      <AuthLayout title="Conta criada" subtitle={`Bem-vindo(a), ${created.user.displayName}.`}>
        <RecoveryCodeCard
          code={created.recoveryCode}
          actionLabel="Entrar no Mago"
          onDone={() => {
            signedIn(created.user);
            navigate('/app', { replace: true });
          }}
        />
      </AuthLayout>
    );
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    errors.reset();
    const result = await call('auth:register', { email, displayName, password });
    setBusy(false);
    if (result.ok) {
      setPassword('');
      setCreated(result.data);
    } else {
      errors.apply(result.error);
    }
  }

  return (
    <AuthLayout title="Criar conta" subtitle="A conta fica guardada apenas neste computador.">
      <form onSubmit={onSubmit} noValidate>
        <TextField
          label="Nome"
          name="name"
          autoComplete="name"
          autoFocus
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          error={errors.fields['displayName']}
        />
        <TextField
          label="E-mail"
          type="email"
          name="email"
          autoComplete="username"
          spellCheck={false}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors.fields['email']}
          hint="Usado só para identificar a conta no login. Não enviamos e-mails."
        />
        <PasswordField
          label="Senha"
          name="password"
          autoComplete="new-password"
          showStrength
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.fields['password']}
          hint="Mínimo de 10 caracteres. Uma frase longa funciona bem."
        />
        <div className="form-stack">
          {errors.message ? <Alert variant="danger">{errors.message}</Alert> : null}
          <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy}>
            {busy ? 'Criando conta…' : 'Criar conta'}
          </button>
        </div>
      </form>
      <div className="auth-links">
        <span>
          Já tem conta? <Link to="/entrar">Entrar</Link>
        </span>
      </div>
    </AuthLayout>
  );
}
