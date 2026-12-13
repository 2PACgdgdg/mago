import { useCallback, useState } from 'react';
import type { AppError } from '@shared/result';

/** Estado de erros de um formulário: por campo, mensagem geral e bloqueio temporário. */
export function useFormErrors() {
  const [fields, setFields] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);

  const reset = useCallback(() => {
    setFields({});
    setMessage(null);
  }, []);

  const apply = useCallback((error: AppError) => {
    setFields(error.fields ?? {});
    const hasFieldErrors = error.fields !== undefined && Object.keys(error.fields).length > 0;
    // Erro de validação já aparece junto aos campos; os demais viram aviso geral.
    setMessage(error.code === 'VALIDATION' || (hasFieldErrors && error.code !== 'INTERNAL') ? null : error.message);
    if ((error.code === 'AUTH_LOCKED' || error.code === 'RATE_LIMITED') && error.retryAfterMs) {
      setLockedUntil(Date.now() + error.retryAfterMs);
      setMessage(null);
    }
  }, []);

  return { fields, message, lockedUntil, reset, apply };
}
