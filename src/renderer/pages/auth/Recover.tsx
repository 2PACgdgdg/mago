import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, LockNotice, PasswordField, TextField, useCountdown } from '../../components/ui';
import { call } from '../../lib/api';
import { useFormErrors } from '../../lib/useFormErrors';
import { AuthLayout } from './AuthLayout';
import { RecoveryCodeCard } from './RecoveryCodeCard';

export function Recover() {
  const navigate = useNavigate();
  const errors = useFormErrors();
  const [email, setEmail] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [newCode, setNewCode] = useState<string | null>(null);
  const lockRemaining = useCountdown(errors.lockedUntil);

  if (newCode) {
    return (
      <AuthLayout title="Senha redefinida" subtitle="O código antigo deixou de valer. Este é o novo.">
        <RecoveryCodeCard code={newCode} actionLabel="Ir para o login" onDone={() => navigate('/entrar', { replace: true })} />
      </AuthLayout>
    );
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    errors.reset();
    const result = await call('auth:reset-password', { email, recoveryCode, newPassword });
    setBusy(false);
    if (result.ok) {
      setNewPassword('');
      setRecoveryCode('');
      setNewCode(result.data.recoveryCode);
    } else {
      errors.apply(result.error);
    }
  }

  return (
    <AuthLayout
      title="Redefinir senha"
      subtitle="Use o código de recuperação que você recebeu ao criar a conta."
    >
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
        <TextField
          label="Código de recuperação"
          name="recoveryCode"
          autoComplete="off"
          spellCheck={false}
          className="input mono"
          placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
          value={recoveryCode}
          onChange={(e) => setRecoveryCode(e.target.value)}
          error={errors.fields['recoveryCode']}
        />
        <PasswordField
          label="Nova senha"
          name="newPassword"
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
          <Alert variant="info">
            Sem o código de recuperação não há como redefinir a senha: as contas são locais e não existe e-mail de
            recuperação.
          </Alert>
          <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy || lockRemaining > 0}>
            {busy ? 'Redefinindo…' : 'Redefinir senha'}
          </button>
        </div>
      </form>
      <div className="auth-links">
        <Link to="/entrar">Voltar ao login</Link>
      </div>
    </AuthLayout>
  );
}
