import { useMemo, useState } from 'react';
import {
  GPU_SENSOR_FIELDS,
  OS_FIELDS,
  POWER_FIELDS,
  SCAN_STEP_LABELS,
  SCAN_STEP_ORDER,
  SECURITY_FIELDS,
  SENSOR_FIELDS,
  type Observation,
  type ScanResult,
  type SectionStatus
} from '@shared/scan';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { CompletenessBar, FactTable, rowsFrom } from '../../scan/FactTable';
import { formatAge, formatAgo, formatDuration, formatFact, formatValue } from '../../scan/format';
import { useScan } from '../../scan/ScanContext';

const AREA_LABEL: Record<Observation['area'], string> = {
  'placa-mae': 'Placa-mãe',
  cpu: 'Processador',
  gpu: 'Placa de vídeo',
  memoria: 'Memória',
  armazenamento: 'Armazenamento',
  windows: 'Windows',
  energia: 'Energia',
  seguranca: 'Segurança',
  inicializacao: 'Inicialização',
  analise: 'Condições da análise'
};

const STATUS_LABEL: Record<SectionStatus['status'], string> = {
  ok: 'Concluída',
  partial: 'Parcial',
  failed: 'Falhou',
  skipped: 'Não se aplica'
};

export function Diagnostics() {
  const { scan, loaded, running, steps, progress, error, cancelled, start, cancel } = useScan();
  const [showSources, setShowSources] = useState(false);

  return (
    <div className="page">
      <PageHeader
        title="Diagnóstico"
        subtitle="O que o Mago leu do hardware, do Windows e da configuração. A análise só lê; nada é alterado."
        actions={
          running ? (
            <button type="button" className="btn btn-secondary" onClick={() => void cancel()}>
              Cancelar análise
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => void start()} disabled={!loaded}>
              {scan ? 'Analisar de novo' : 'Analisar este computador'}
            </button>
          )
        }
      />

      {running ? <Progress steps={steps} progress={progress} /> : null}
      {error ? <Alert variant="danger">{error}</Alert> : null}
      {cancelled && !running ? <Alert variant="info">Análise cancelada. Nada foi salvo.</Alert> : null}

      {!scan && loaded && !running && !error ? (
        <section className="card noscan">
          <h3>Pronto para analisar</h3>
          <p>
            A análise lê placa-mãe, processador, placas de vídeo, memória, discos, versão do Windows, drivers, programas de
            inicialização, energia, segurança e uso atual, e marca cada dado como verificado, estimado ou indisponível.
            Leva cerca de 10 segundos e nada do que ela lê sai do seu computador.
          </p>
        </section>
      ) : null}

      {scan ? (
        <>
          <Summary scan={scan} />
          <Completeness scan={scan} />
          <ObservationsCard observations={scan.observations} />

          <label className="check toggle">
            <input type="checkbox" checked={showSources} onChange={(e) => setShowSources(e.target.checked)} />
            <span>Mostrar a origem de cada dado</span>
          </label>

          <SystemSection scan={scan} showSources={showSources} />
          <UsageSection scan={scan} showSources={showSources} />
          <StartupSection scan={scan} />
          <ServicesSection scan={scan} />
          <DriversSection scan={scan} />
          <DetailsSection scan={scan} />
        </>
      ) : null}
    </div>
  );
}

/* ───────── Andamento ───────── */
function Progress({ steps, progress }: { steps: ReturnType<typeof useScan>['steps']; progress: number }) {
  return (
    <section className="card" aria-live="polite">
      <h3>Analisando…</h3>
      <div className="pbar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
        <i style={{ width: `${Math.max(4, progress * 100)}%` }} />
      </div>
      <ul className="steps-list">
        {SCAN_STEP_ORDER.map((id) => {
          const p = steps[id];
          const state = p?.state ?? 'pending';
          return (
            <li key={id} data-state={state}>
              <span className="step-dot" aria-hidden="true" />
              <span>{SCAN_STEP_LABELS[id]}</span>
              <span className="step-state">
                {state === 'pending' ? 'aguardando' : state === 'running' ? 'lendo…' : state === 'done' ? 'concluída' : state === 'skipped' ? 'não se aplica' : 'falhou'}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ───────── Resumo e completude ───────── */
function Summary({ scan }: { scan: ScanResult }) {
  return (
    <section className="card">
      <h3>Última análise</h3>
      <dl className="kv">
        <dt>Quando</dt>
        <dd>
          {formatValue(new Date(scan.finishedAt).toISOString())} ({formatAgo(scan.finishedAt)})
        </dd>
        <dt>Duração</dt>
        <dd>{formatDuration(scan.durationMs)}</dd>
        <dt>Executada como</dt>
        <dd>{scan.context.isElevated ? 'Administrador' : 'Usuário padrão (sem administrador)'}</dd>
      </dl>
      {!scan.context.isElevated ? (
        <div className="spaced">
          <Alert variant="info">
            Sem privilégios de administrador, o Windows esconde alguns dados (por exemplo, TPM, contadores de saúde de alguns
            discos). Eles aparecem como indisponíveis, com o motivo, e o Mago não faz alterações baseadas neles.
          </Alert>
        </div>
      ) : null}
    </section>
  );
}

function Completeness({ scan }: { scan: ScanResult }) {
  const c = scan.completeness;
  return (
    <section className="card">
      <h3>Quanto desta análise é confiável</h3>
      <p>
        {c.verified + c.estimated + c.unavailable} dados avaliados. O Mago só recomenda alterações com base em dados
        verificados e avisa o que não conseguiu confirmar.
      </p>
      <div className="spaced">
        <CompletenessBar verified={c.verified} estimated={c.estimated} unavailable={c.unavailable} />
      </div>
      {c.unavailableItems.length > 0 ? (
        <details className="spaced">
          <summary>Ver os {c.unavailable} dados indisponíveis e por quê</summary>
          <div className="table-wrap spaced">
            <table className="table">
              <thead>
                <tr>
                  <th>Área</th>
                  <th>Dado</th>
                  <th>Motivo</th>
                </tr>
              </thead>
              <tbody>
                {c.unavailableItems.map((item, i) => (
                  <tr key={`${item.area}-${item.field}-${i}`}>
                    <td>{item.area}</td>
                    <td>{item.field}</td>
                    <td>{item.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </section>
  );
}

/* ───────── Observações ───────── */
function ObservationsCard({ observations }: { observations: Observation[] }) {
  const ordered = useMemo(
    () => [...observations].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'attention' ? -1 : 1)),
    [observations]
  );
  return (
    <section className="card">
      <h3>O que a análise observou</h3>
      <p>
        São fatos sobre o estado atual do computador. As recomendações, com justificativa e verificação de compatibilidade,
        ficam na página Recomendações. “Atenção” marca um estado objetivamente notável.
      </p>
      {ordered.length === 0 ? (
        <p className="spaced muted">Nada notável foi observado.</p>
      ) : (
        <ul className="obs-list spaced">
          {ordered.map((o) => (
            <li key={o.id} data-severity={o.severity}>
              <div className="obs-head">
                <Pill tone={o.severity === 'attention' ? 'warn' : 'muted'}>{o.severity === 'attention' ? 'Atenção' : 'Informação'}</Pill>
                <span className="obs-area">{AREA_LABEL[o.area]}</span>
              </div>
              <strong>{o.title}</strong>
              <p>{o.detail}</p>
              {o.evidence.length > 0 ? (
                <ul className="obs-evidence">
                  {o.evidence.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ───────── Windows, energia e segurança ───────── */
function SystemSection({ scan, showSources }: { scan: ScanResult; showSources: boolean }) {
  return (
    <>
      <section className="card">
        <h3>Windows</h3>
        <FactTable rows={rowsFrom(scan.os, OS_FIELDS)} showSources={showSources} />
      </section>
      <section className="card">
        <h3>Energia e jogos</h3>
        <FactTable rows={rowsFrom(scan.power, POWER_FIELDS)} showSources={showSources} />
      </section>
      <section className="card">
        <h3>Segurança</h3>
        <FactTable rows={rowsFrom(scan.security, SECURITY_FIELDS)} showSources={showSources} />
      </section>
    </>
  );
}

/* ───────── Uso durante a análise ───────── */
function UsageSection({ scan, showSources }: { scan: ScanResult; showSources: boolean }) {
  const { sensors } = scan;
  return (
    <section className="card">
      <h3>Uso do computador durante a análise</h3>
      <p>
        Média de {sensors.sampleSeconds} amostras de 1 segundo. Para comparar antes e depois de uma alteração, as condições
        precisam ser parecidas.
      </p>
      <div className="spaced">
        <FactTable rows={rowsFrom(sensors, SENSOR_FIELDS)} showSources={showSources} />
      </div>
      {sensors.gpus.map((g) => {
        const gpu = scan.gpus.find((x) => x.id === g.gpuId);
        return (
          <div className="spaced" key={g.gpuId}>
            <h4 className="sub">Sensores: {gpu ? formatFact(gpu.name) : g.gpuId}</h4>
            <FactTable rows={rowsFrom(g, GPU_SENSOR_FIELDS)} showSources={showSources} />
          </div>
        );
      })}
      {sensors.topCpu.length > 0 ? (
        <div className="spaced">
          <h4 className="sub">Processos que mais usaram CPU</h4>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Processo</th>
                  <th>Uso médio da CPU</th>
                </tr>
              </thead>
              <tbody>
                {sensors.topCpu.map((p) => (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td>{formatValue(p.cpuPct, '%')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
      {scan.processes.topMemory.length > 0 ? (
        <div className="spaced">
          <h4 className="sub">
            Processos que mais usam memória ({formatFact(scan.processes.count)} em execução)
          </h4>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Processo</th>
                  <th>Instâncias</th>
                  <th>Memória</th>
                </tr>
              </thead>
              <tbody>
                {scan.processes.topMemory.map((p) => (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td>{p.instances}</td>
                    <td>{formatValue(p.memoryMB, 'MB')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/* ───────── Inicialização, serviços e drivers ───────── */
function StartupSection({ scan }: { scan: ScanResult }) {
  const enabled = scan.startup.filter((s) => s.enabled).length;
  return (
    <section className="card">
      <h3>Programas que iniciam com o Windows</h3>
      <p>
        {scan.startup.length} entradas nos locais de inicialização do registro e das pastas de inicialização ({enabled}{' '}
        habilitadas). Tarefas agendadas e serviços não entram nesta lista.
      </p>
      {scan.startup.length > 0 ? (
        <div className="table-wrap spaced">
          <table className="table">
            <thead>
              <tr>
                <th>Estado</th>
                <th>Nome</th>
                <th>Fabricante</th>
                <th>Executável</th>
                <th>Onde está registrado</th>
              </tr>
            </thead>
            <tbody>
              {scan.startup.map((s) => (
                <tr key={`${s.name}|${s.location}`}>
                  <td>{s.enabled ? <Pill tone="ok">Habilitado</Pill> : <Pill tone="muted">Desabilitado</Pill>}</td>
                  <td>{s.name}</td>
                  <td>{s.publisher ?? '—'}</td>
                  <td className="mono wrap">{s.exePath || '—'}</td>
                  <td className="mono wrap">{s.location}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

function ServicesSection({ scan }: { scan: ScanResult }) {
  const { services } = scan;
  return (
    <section className="card">
      <h3>Serviços</h3>
      <dl className="kv">
        <dt>Serviços instalados</dt>
        <dd>{formatFact(services.total)}</dd>
        <dt>Iniciam automaticamente</dt>
        <dd>{formatFact(services.autoStart)}</dd>
        <dt>Automáticos em execução</dt>
        <dd>{formatFact(services.autoStartRunning)}</dd>
      </dl>
      {services.thirdParty.length > 0 ? (
        <details className="spaced">
          <summary>Serviços automáticos de terceiros ({services.thirdParty.length})</summary>
          <p className="muted spaced">
            Serviços automáticos cujo executável está fora da pasta do Windows. Listar não significa que possam ser
            desativados: isso depende de o equipamento precisar deles.
          </p>
          <div className="table-wrap spaced">
            <table className="table">
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>Estado</th>
                  <th>Executável</th>
                </tr>
              </thead>
              <tbody>
                {services.thirdParty.map((s) => (
                  <tr key={s.name}>
                    <td>{s.displayName || s.name}</td>
                    <td>{s.state}</td>
                    <td className="mono wrap">{s.exePath}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </section>
  );
}

function DriversSection({ scan }: { scan: ScanResult }) {
  const [category, setCategory] = useState('todos');
  const categories = useMemo(() => ['todos', ...[...new Set(scan.drivers.map((d) => d.category))].sort()], [scan.drivers]);
  const list = category === 'todos' ? scan.drivers : scan.drivers.filter((d) => d.category === category);

  return (
    <section className="card">
      <h3>Drivers instalados</h3>
      <p>
        Versão e data do pacote de cada driver. O Mago não consulta a versão mais nova dos drivers e, por isso, não sabe se existe uma.
        A página Atualizações leva ao site do fabricante e, se você liberar, lista os drivers que o Windows Update tem pendentes. Drivers padrão do Windows costumam ter data de 2006.
      </p>
      <div className="spaced row">
        <label htmlFor="drv-cat" className="muted">
          Categoria
        </label>
        <select id="drv-cat" className="input select" value={category} onChange={(e) => setCategory(e.target.value)}>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c === 'todos' ? 'Todas' : c}
            </option>
          ))}
        </select>
      </div>
      <div className="table-wrap spaced">
        <table className="table">
          <thead>
            <tr>
              <th>Dispositivo</th>
              <th>Categoria</th>
              <th>Fabricante</th>
              <th>Versão</th>
              <th>Data do pacote</th>
              <th>Idade</th>
            </tr>
          </thead>
          <tbody>
            {list.map((d, i) => (
              <tr key={`${d.device}-${d.version}-${i}`}>
                <td>{d.device}</td>
                <td>{d.category}</td>
                <td>{d.manufacturer}</td>
                <td className="mono">{d.version}</td>
                <td>{d.dateISO ? formatValue(d.dateISO.slice(0, 10)) : '—'}</td>
                <td>{formatAge(d.ageDays)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ───────── Detalhes técnicos da coleta ───────── */
function DetailsSection({ scan }: { scan: ScanResult }) {
  return (
    <section className="card">
      <h3>Detalhes da coleta</h3>
      <div className="table-wrap spaced">
        <table className="table">
          <thead>
            <tr>
              <th>Etapa</th>
              <th>Resultado</th>
              <th>Tempo</th>
              <th>Observação</th>
            </tr>
          </thead>
          <tbody>
            {scan.sections.map((s) => (
              <tr key={s.id}>
                <td>{s.label}</td>
                <td>
                  <Pill tone={s.status === 'ok' ? 'ok' : s.status === 'skipped' ? 'muted' : 'warn'}>{STATUS_LABEL[s.status]}</Pill>
                </td>
                <td>{formatDuration(s.durationMs)}</td>
                <td>{s.message ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted spaced">
        Versão do app {scan.context.appVersion}, Windows PowerShell {scan.context.powershellVersion ?? 'desconhecido'}. Os scripts
        usados são somente leitura, ficam em <span className="mono">resources/scripts</span> e têm o conteúdo conferido por
        hash antes de cada execução.
      </p>
    </section>
  );
}
