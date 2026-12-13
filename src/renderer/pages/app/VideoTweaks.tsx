import { useEffect, useState } from 'react';
import { EXTREME_TWEAKS, type ExtremeState } from '@shared/extreme';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { PlayButton } from '../../components/PlayButton';
import { call } from '../../lib/api';
import { useScan } from '../../scan/ScanContext';

/**
 * Ajustes de vídeo: os ajustes do Mago Tweaks que NÃO mexem na segurança e têm desfazer, fora do portão do Modo Extremo.
 * Hoje, o MPO. Usa o mesmo motor auditado do Modo Extremo; para um ajuste só de risco baixo e reversível o serviço não exige a
 * frase de confirmação, só o ponto de restauração.
 */
const MPO = EXTREME_TWEAKS.find((t) => t.id === 'mpo-off')!;

export function VideoTweaks() {
  const { scan } = useScan();
  const [state, setState] = useState<ExtremeState | null>(null);
  const [restorePoint, setRestorePoint] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void call('extreme:refresh-recipe').then((r) => {
      if (!alive) return;
      if (r.ok) setState(r.data);
      else setError(r.error.message);
    });
    const off = window.mago?.on('extreme:progress', (next) => setState(next));
    return () => {
      alive = false;
      off?.();
    };
  }, []);

  const st = state?.tweaks.find((t) => t.id === 'mpo-off');
  const applied = st?.status === 'done';
  const busy = state?.busy === true;
  const gpus = (scan?.gpus ?? []).map((g) => g.name.value).filter((n): n is string => typeof n === 'string');

  async function apply(dryRun: boolean) {
    setError(null);
    setNote(null);
    const r = await call('extreme:apply-tweaks', { tweakIds: ['mpo-off'], restorePoint, confirmPhrase: '', dryRun });
    if (!r.ok) return setError(r.error.message);
    setState(r.data);
    const after = r.data.tweaks.find((t) => t.id === 'mpo-off');
    if (!dryRun && after?.status === 'done') setNote('Pronto. Reinicie o computador para valer.');
    else if (after?.detail) setNote(after.detail);
  }

  async function revert() {
    setError(null);
    const r = await call('extreme:revert-tweak', { tweakId: 'mpo-off' });
    if (!r.ok) return setError(r.error.message);
    setState(r.data);
    setNote('Desfeito. Reinicie o computador para valer.');
  }

  return (
    <div className="page tool-page" data-testid="video-page">
      <PageHeader title="Ajustes de vídeo" subtitle="Ajustes de imagem do Mago Tweaks que não mexem na segurança do Windows e têm desfazer." />
      {error ? <Alert variant="danger">{error}</Alert> : null}

      <section className="tool-group" aria-labelledby="mpo-title" data-testid="mpo">
        <header className="tool-group-head">
          <div className="row">
            <h2 id="mpo-title">{MPO.label}</h2>
            {state ? (
              <span data-testid="mpo-state">
                <Pill tone={applied ? 'ok' : 'muted'}>{applied ? 'Desativado neste PC' : 'Ligado (padrão do Windows)'}</Pill>
              </span>
            ) : null}
          </div>
          {!state && !error ? (
            <p className="muted" role="status">
              Lendo o estado deste PC…
            </p>
          ) : null}
        </header>
        <div className="step-body">
          <p>{MPO.does}</p>
          <p>
            Ajuda quando a imagem pisca, fica preta por um instante ou dá travadinhas ao trocar de janela, principalmente com dois monitores ou com taxa de atualização variável (G-SYNC ou FreeSync).
            Se a sua imagem está normal, não precisa mexer.
          </p>
          <p className="muted">{MPO.why}</p>
          {gpus.length > 0 ? <p className="muted">Placa de vídeo deste PC: {gpus.join(', ')}.</p> : null}
        </div>
        <div className="row">
          <Pill tone="muted">Risco baixo</Pill>
          <Pill tone="muted">Pede administrador</Pill>
          <Pill tone="muted">Reinicie para valer</Pill>
        </div>
        {!applied ? (
          <label className="check">
            <input type="checkbox" checked={restorePoint} onChange={(e) => setRestorePoint(e.target.checked)} />
            <span>Criar um ponto de restauração do Windows antes (recomendado).</span>
          </label>
        ) : null}
        <div className="row">
          {!applied ? (
            <>
              <PlayButton label="Desativar o MPO" onClick={() => void apply(false)} disabled={busy || !state} data-testid="mpo-apply" />
              <button type="button" className="btn btn-ghost" onClick={() => void apply(true)} disabled={busy || !state}>
                Simular
              </button>
            </>
          ) : st?.canRevert ? (
            <button type="button" className="btn btn-secondary" onClick={() => void revert()} disabled={busy} data-testid="mpo-revert">
              Desfazer (voltar a ligar o MPO)
            </button>
          ) : null}
        </div>
        {note ? (
          <p className="muted" role="status">
            {note}
          </p>
        ) : null}
      </section>
    </div>
  );
}
