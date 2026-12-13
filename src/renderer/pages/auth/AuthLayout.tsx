import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BRAND } from '@shared/brand';
import { MagoDraw } from '../../components/MagoDraw';
import { Wordmark } from '../../components/ui';

const POINTS = [
  'Seus dados ficam no seu computador. O app não envia nenhum dado seu para servidores.',
  'Senhas protegidas com scrypt e sal próprio; nunca guardadas em texto puro.',
  'Se você esquecer a senha, o código de recuperação gerado no cadastro resolve, sem e-mail.'
];

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="auth-shell">
      <aside className="auth-brand">
        <Link to="/" className="auth-home" aria-label={`${BRAND.name} ${BRAND.subtitle}: voltar à apresentação`}>
          <MagoDraw className="auth-mark" />
          <Wordmark sub />
        </Link>
        <div>
          <h2>Sua conta, só no seu PC.</h2>
          <ul>
            {POINTS.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
        <p className="muted">As contas são locais: criar uma aqui não cria cadastro em nenhum serviço online.</p>
      </aside>
      <main className="auth-main">
        <div className="auth-card">
          <h1>{title}</h1>
          {subtitle ? <p className="auth-sub">{subtitle}</p> : null}
          {children}
        </div>
      </main>
    </div>
  );
}
