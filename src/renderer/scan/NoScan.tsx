import { useNavigate } from 'react-router-dom';
import { Alert } from '../components/ui';
import { useScan } from './ScanContext';

/** Estado vazio: ainda não há análise. Nenhum dado de exemplo é mostrado no lugar. */
export function NoScan({ what }: { what: string }) {
  const { start, running, loaded } = useScan();
  const navigate = useNavigate();

  if (!loaded) return <div className="card" role="status">Carregando…</div>;

  return (
    <section className="card noscan">
      <h3>Ainda não há uma análise deste computador</h3>
      <p>
        {what} Para que apareçam, o Mago precisa analisar o seu computador. A análise só lê informações:
        não altera nada no Windows e leva cerca de 10 segundos.
      </p>
      <div className="spaced row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={running}
          onClick={() => {
            navigate('/app/diagnostico');
            void start();
          }}
        >
          Analisar este computador
        </button>
      </div>
      <div className="spaced">
        <Alert variant="info">
          Nada é enviado para a internet. O resultado fica guardado só neste computador e pode ser apagado junto com a sua conta.
        </Alert>
      </div>
    </section>
  );
}
