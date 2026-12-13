import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { AppInfo } from '@shared/ipc-channels';
import type { Fact } from '@shared/scan';
import { useUser } from '../../auth/AuthContext';
import { PageHeader } from '../../components/ui';
import { usePlan } from '../../engine/hooks';
import { call } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { CompletenessBar, ConfidencePill } from '../../scan/FactTable';
import { formatAgo, formatFact, formatValue } from '../../scan/format';
import { NoScan } from '../../scan/NoScan';
import { useScan } from '../../scan/ScanContext';

/** Valor com o selo ao lado quando o dado não é uma leitura direta. */
function Val({ fact, unit }: { fact: Fact<unknown>; unit?: string }) {
  return (
    <>
      {formatFact(fact, unit)} {fact.confidence !== 'verified' ? <ConfidencePill fact={fact} /> : null}
    </>
  );
}

function Stat({ title, to, children }: { title: string; to: string; children: ReactNode }) {
  return (
    <section className="card stat">
      <header>
        <h3>{title}</h3>
        <Link to={to} className="stat-link">
          detalhes
        </Link>
      </header>
      {children}
    </section>
  );
}

export function Dashboard() {
  const user = useUser();
  const navigate = useNavigate();
  const { scan, loaded, running, start } = useScan();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const { plan } = usePlan();

  useEffect(() => {
    void call('app:info').then((r) => r.ok && setInfo(r.data));
  }, []);

  const attention = scan?.observations.filter((o) => o.severity === 'attention') ?? [];
  const count = (category: 'automatic' | 'manual' | 'not-recommended') => plan?.recommendations.filter((r) => r.category === category).length ?? 0;
  const noun = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  return (
    <div className="page">
      <PageHeader
        title="Painel"
        subtitle={scan ? `Resumo do seu computador, com análise feita ${formatAgo(scan.finishedAt)}.` : 'Resumo do Mago neste computador.'}
        actions={
          scan ? (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={running}
              onClick={() => {
                navigate('/app/diagnostico');
                void start();
              }}
            >
              Analisar de novo
            </button>
          ) : null
        }
      />

      {!scan ? (
        <NoScan what="O painel mostra um resumo dos seus componentes e do Windows." />
      ) : (
        <>
          <div className="grid-3">
            <Stat title="Processador" to="/app/componentes">
              <p className="stat-main">{formatFact(scan.cpu.name)}</p>
              <p className="stat-sub">
                {formatFact(scan.cpu.cores)} núcleos · {formatFact(scan.cpu.threads)} threads
              </p>
              <p className="stat-sub">
                Arquitetura: <Val fact={scan.cpu.architecture} />
              </p>
            </Stat>

            <Stat title={scan.gpus.length > 1 ? 'Placas de vídeo' : 'Placa de vídeo'} to="/app/componentes">
              {scan.gpus.map((g) => (
                <div className="stat-gpu" key={g.id}>
                  <p className="stat-main">{formatFact(g.name)}</p>
                  <p className="stat-sub">
                    <Val fact={g.kind} /> · {formatFact(g.vramMB, 'MB')} · driver {formatFact(g.driverVersion)}
                  </p>
                </div>
              ))}
            </Stat>

            <Stat title="Memória RAM" to="/app/componentes">
              <p className="stat-main">
                {formatFact(scan.memory.totalGB, 'GB')} {formatFact(scan.memory.type)}
              </p>
              <p className="stat-sub">
                {formatFact(scan.memory.configuredSpeedMHz, 'MT/s')} configurados · {formatFact(scan.memory.slotsUsed)} de{' '}
                {formatFact(scan.memory.slotsTotal)} slots
              </p>
              <p className="stat-sub">
                Canais: <Val fact={scan.memory.channels} />
              </p>
            </Stat>

            <Stat title="Armazenamento" to="/app/componentes">
              {scan.storage.disks.map((d) => (
                <div className="stat-gpu" key={d.id}>
                  <p className="stat-main">{formatFact(d.name)}</p>
                  <p className="stat-sub">
                    {formatFact(d.mediaType)} {formatFact(d.bus)} · {formatFact(d.sizeGB, 'GB')} · {formatFact(d.health)}
                  </p>
                </div>
              ))}
              {scan.storage.disks.length === 0 ? <p className="stat-sub">Nenhum disco listado.</p> : null}
            </Stat>

            <Stat title="Placa-mãe" to="/app/componentes">
              <p className="stat-main">
                {formatFact(scan.board.manufacturer)} {formatFact(scan.board.model)}
              </p>
              <p className="stat-sub">
                BIOS/UEFI {formatFact(scan.board.biosVersion)} ({formatFact(scan.board.biosDate)})
              </p>
              <p className="stat-sub">
                Chipset: <Val fact={scan.board.chipset} />
              </p>
            </Stat>

            <Stat title="Windows" to="/app/diagnostico">
              <p className="stat-main">{formatFact(scan.os.name)}</p>
              <p className="stat-sub">
                Versão {formatFact(scan.os.displayVersion)} · build {formatFact(scan.os.build)}
              </p>
              <p className="stat-sub">Plano de energia: {formatFact(scan.power.planName)}</p>
            </Stat>
          </div>

          {plan ? (
            <section className="card dash-rec">
              <h3>Recomendações para o seu computador</h3>
              <p>
                {plan.recommendations.length === 0
                  ? 'Com o perfil e o nível escolhidos, o Mago não encontrou nada que valha a pena mudar.'
                  : `${noun(plan.recommendations.length, 'recomendação', 'recomendações')} (${noun(count('automatic'), 'automática', 'automáticas')}, ${noun(count('manual'), 'manual', 'manuais')}, ${noun(count('not-recommended'), 'não recomendada', 'não recomendadas')}) e ${noun(plan.checked.length, 'verificação', 'verificações')} sem necessidade de ação. Nada muda no Windows até você aprovar, na página Execução.`}
              </p>
              {plan.recommendations.length > 0 ? (
                <ul className="plain-list">
                  {plan.recommendations.slice(0, 3).map((r) => (
                    <li key={r.id}>{r.title}</li>
                  ))}
                </ul>
              ) : null}
              <div className="row">
                <Link className="btn btn-secondary btn-sm" to="/app/recomendacoes">
                  Ver as recomendações
                </Link>
                <Link className="btn btn-ghost btn-sm" to="/app/objetivo">
                  Perfil e nível
                </Link>
              </div>
            </section>
          ) : null}

          <div className="grid-2">
            <section className="card">
              <h3>Confiança da análise</h3>
              <p>Quanto dos dados foi lido, deduzido ou não pôde ser obtido.</p>
              <div className="spaced">
                <CompletenessBar
                  verified={scan.completeness.verified}
                  estimated={scan.completeness.estimated}
                  unavailable={scan.completeness.unavailable}
                />
              </div>
              <div className="spaced">
                <Link className="btn btn-secondary btn-sm" to="/app/diagnostico">
                  Ver o diagnóstico completo
                </Link>
              </div>
            </section>

            <section className="card">
              <h3>Pontos de atenção</h3>
              {attention.length === 0 ? (
                <p>Nenhum estado notável foi observado nesta análise.</p>
              ) : (
                <>
                  <p>
                    {attention.length} {attention.length === 1 ? 'estado notável' : 'estados notáveis'}. São fatos sobre o computador, não
                    recomendações:
                  </p>
                  <ul className="plain-list">
                    {attention.slice(0, 4).map((o) => (
                      <li key={o.id}>{o.title}</li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          </div>
        </>
      )}

      {!loaded ? null : (
        <section className="card about">
          <h3>Sobre esta instalação</h3>
          <dl className="kv">
            <dt>Versão</dt>
            <dd>{info?.version ?? '—'}</dd>
            <dt>Sua conta</dt>
            <dd>
              {user.email}, criada em {formatDateTime(user.createdAt)}
            </dd>
            <dt>Plataforma</dt>
            <dd>{info ? `${info.platform}, Electron ${info.electron}, Node ${info.node}` : '—'}</dd>
            <dt>Uso de memória</dt>
            <dd>{scan ? formatValue(scan.sensors.memoryUsedPct.value, '%') : '—'} (na última análise)</dd>
          </dl>
        </section>
      )}
    </div>
  );
}
