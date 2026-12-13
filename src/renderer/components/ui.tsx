import { useEffect, useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { estimatePasswordStrength } from '@shared/auth';
import { BRAND } from '@shared/brand';
import { BRAND_COLORS, MARK, WORDMARK_NAME, WORDMARK_SUB } from '@shared/brand-mark';
import { formatWait } from '../lib/format';

/* ───────── Marca ───────── */
/**
 * O mago de perfil em traço branco, com o olho vermelho aceso. A geometria vem de shared/brand-mark.ts, a mesma do ícone do app
 * (build/icon.svg), vetorizada das imagens oficiais da marca. O traço usa `currentColor`; o olho é sempre vermelho.
 */
export function MagoMark({ className = 'logo-mark' }: { className?: string }) {
  const id = useId().replaceAll(':', '');
  return (
    <svg className={className} viewBox={MARK.viewBox} aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${id}-eye`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ff1e1e" stopOpacity="0.75" />
          <stop offset="1" stopColor="#ff1e1e" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse className="mark-glow" cx={MARK.glow.cx} cy={MARK.glow.cy} rx={MARK.glow.rx} ry={MARK.glow.ry} fill={`url(#${id}-eye)`} />
      <path className="mark-stroke" d={MARK.white} fill="currentColor" fillRule="evenodd" />
      <path className="mark-eye" d={MARK.eye} fill={BRAND_COLORS.eye} />
    </svg>
  );
}

/** O nome "MAGO" (e, se pedido, "PC OPTIMIZATION") na letra da marca, em `currentColor`. As duas linhas têm a mesma largura, como na marca. */
export function Wordmark({ sub = false }: { sub?: boolean }) {
  return (
    <span className="wordmark" aria-hidden="true">
      <svg className="wordmark-name" viewBox={WORDMARK_NAME.viewBox} focusable="false">
        <path d={WORDMARK_NAME.d} fill="currentColor" fillRule="evenodd" />
      </svg>
      {sub ? (
        <svg className="wordmark-sub" viewBox={WORDMARK_SUB.viewBox} focusable="false">
          <path d={WORDMARK_SUB.d} fill="currentColor" fillRule="evenodd" />
        </svg>
      ) : null}
    </span>
  );
}

/** Logotipo: o mago e o nome. `size` é a altura do nome, em px; `sub` mostra a linha "PC OPTIMIZATION". */
export function Logo({ size = 18, sub = false }: { size?: number; sub?: boolean }) {
  return (
    <span className="logo" role="img" aria-label={`${BRAND.name} ${BRAND.subtitle}`} style={{ fontSize: size }} data-sub={sub || undefined}>
      <MagoMark />
      <Wordmark sub={sub} />
    </span>
  );
}

/* ───────── Alertas e pílulas ───────── */
export function Alert({
  variant = 'info',
  children,
  role
}: {
  variant?: 'info' | 'warn' | 'danger' | 'ok';
  children: ReactNode;
  role?: 'alert' | 'status';
}) {
  return (
    <div className={`alert alert-${variant}`} role={role ?? (variant === 'danger' ? 'alert' : undefined)}>
      <div>{children}</div>
    </div>
  );
}

export function Pill({ tone = 'muted', children }: { tone?: 'ok' | 'warn' | 'muted' | 'accent'; children: ReactNode }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

/* ───────── Campos ───────── */
interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  error?: string | undefined;
  hint?: string;
}

export function TextField({ label, error, hint, ...input }: TextFieldProps) {
  const id = useId();
  const describedBy = [error ? `${id}-err` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="input" aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...input} />
      {hint && !error ? (
        <span className="hint" id={`${id}-hint`}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span className="field-error" id={`${id}-err`}>
          {error}
        </span>
      ) : null}
    </div>
  );
}

const STRENGTH_LABEL = ['Muito curta', 'Fraca', 'Boa', 'Forte'] as const;

export function PasswordField({
  label,
  error,
  hint,
  showStrength,
  value,
  ...input
}: TextFieldProps & { showStrength?: boolean }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const text = typeof value === 'string' ? value : '';
  const level = estimatePasswordStrength(text);
  const describedBy = [error ? `${id}-err` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-wrap">
        <input
          id={id}
          className="input"
          type={visible ? 'text' : 'password'}
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          {...input}
        />
        <button
          type="button"
          className="reveal"
          onClick={() => setVisible((v) => !v)}
          aria-pressed={visible}
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
        >
          {visible ? 'Ocultar' : 'Mostrar'}
        </button>
      </div>
      {showStrength && text.length > 0 ? (
        <div className="strength" data-level={level} aria-hidden="true">
          <i />
          <i />
          <i />
          <span>{STRENGTH_LABEL[level]}</span>
        </div>
      ) : null}
      {hint && !error ? (
        <span className="hint" id={`${id}-hint`}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span className="field-error" id={`${id}-err`}>
          {error}
        </span>
      ) : null}
    </div>
  );
}

/* ───────── Bloqueio temporário ───────── */
/** Conta regressiva até `until` (epoch ms). Devolve os ms restantes, ou 0 quando liberou. */
export function useCountdown(until: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [until]);
  return until === null ? 0 : Math.max(0, until - now);
}

export function LockNotice({ until }: { until: number | null }) {
  const remaining = useCountdown(until);
  if (until === null || remaining <= 0) return null;
  return (
    <Alert variant="warn" role="status">
      Muitas tentativas incorretas. Tente de novo em <strong>{formatWait(remaining)}</strong>.
    </Alert>
  );
}

/* ───────── Estrutura de página ───────── */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  );
}
