import { useState } from 'react';
import { Alert } from '../../components/ui';

/** Mostra o código de recuperação uma única vez e só libera o avanço depois da confirmação. */
export function RecoveryCodeCard({
  code,
  actionLabel,
  onDone
}: {
  code: string;
  actionLabel: string;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');
  const [saved, setSaved] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied('ok');
    } catch {
      setCopied('failed');
    }
  }

  return (
    <div className="recovery">
      <Alert variant="warn">
        <strong>Guarde este código agora.</strong> Ele é a única forma de redefinir a sua senha se você a esquecer, e ele
        não será mostrado de novo. Quem tiver o código consegue redefinir a senha da conta.
      </Alert>
      <div className="recovery-code mono" aria-label="Código de recuperação" data-testid="recovery-code">
        {code}
      </div>
      <div className="recovery-actions">
        <button type="button" className="btn btn-secondary btn-sm" onClick={copy}>
          {copied === 'ok' ? 'Copiado' : 'Copiar código'}
        </button>
        {copied === 'failed' ? <span className="muted">Não foi possível copiar. Anote o código à mão.</span> : null}
      </div>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        <span>Guardei o código em um lugar seguro (gerenciador de senhas ou papel).</span>
      </label>
      <button type="button" className="btn btn-primary btn-block" disabled={!saved} onClick={onDone}>
        {actionLabel}
      </button>
    </div>
  );
}
