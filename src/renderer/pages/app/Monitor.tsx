import { useEffect, useState, type CSSProperties } from 'react';
import type { DiskSample, GpuSample, GpuVendor, MonitorSample, Reading } from '@shared/monitor';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { ExternalLink } from '../../engine/ExternalLink';
import { FlagMetric, Metric } from '../../monitor/Metric';
import { Measurements } from '../../monitor/Measurements';
import { Sparkline } from '../../monitor/Sparkline';
import { useMonitor, type SeriesMap } from '../../monitor/useMonitor';

const VENDOR: Record<GpuVendor, string> = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel', other: 'Outro fabricante' };

function average(values: readonly number[] | undefined): number | null {
  if (!values || values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function uniqueReasons(readings: readonly (Reading | { ok: boolean; reason?: string })[]): string[] {
  const reasons = new Set<string>();
  for (const r of readings) if (!r.ok && 'reason' in r && r.reason) reasons.add(r.reason);
  return [...reasons];
}

function CpuCard({ sample, series }: { sample: MonitorSample; series: SeriesMap }) {
  const { cpu } = sample;
  return (
    <section className="card monitor-card" data-testid="card-cpu">
      <header>
        <h2>Processador (CPU)</h2>
        <Pill tone="muted">{cpu.threads.length} processadores lógicos</Pill>
      </header>
      <div className="metric-grid">
        <Metric id="cpu.usagePct" label="Uso total" reading={cpu.usagePct} unit="%">
          <Sparkline values={series['cpu.usage'] ?? []} max={100} label="Uso da CPU" />
        </Metric>
        <Metric id="cpu.effectiveMHz" label="Frequência" reading={cpu.effectiveMHz} unit="MHz" note="estimada: nominal × desempenho do processador">
          <Sparkline values={series['cpu.mhz'] ?? []} label="Frequência estimada da CPU" />
        </Metric>
        <Metric id="cpu.nominalMHz" label="Frequência nominal" reading={cpu.nominalMHz} unit="MHz" note="informada pelo Windows" />
        <Metric id="cpu.temperatureC" label="Temperatura" reading={cpu.temperatureC} unit="°C" />
      </div>
      {cpu.threads.length > 0 ? (
        <div className="thread-block">
          <h3>Uso de cada processador lógico</h3>
          <div className="thread-grid" data-testid="cpu-threads">
            {cpu.threads.map((pct, i) => (
              <span key={i} className="thread-cell" style={{ '--v': pct / 100 } as CSSProperties} title={`Processador lógico ${i}: ${pct} %`}>
                {Math.round(pct)}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function MemoryCard({ sample, series }: { sample: MonitorSample; series: SeriesMap }) {
  const m = sample.memory;
  return (
    <section className="card monitor-card" data-testid="card-memory">
      <header>
        <h2>Memória (RAM)</h2>
        {m.totalMB.ok ? <Pill tone="muted">{Math.round(m.totalMB.value / 1024)} GB visíveis ao Windows</Pill> : null}
      </header>
      <div className="metric-grid">
        <Metric id="memory.usedPct" label="Em uso" reading={m.usedPct} unit="%">
          <Sparkline values={series['memory.usedPct'] ?? []} max={100} label="Uso da memória" />
        </Metric>
        <Metric id="memory.usedMB" label="Usada" reading={m.usedMB} unit="MB" />
        <Metric id="memory.availableMB" label="Disponível" reading={m.availableMB} unit="MB" />
        <Metric id="memory.virtualUsedMB" label="Memória virtual em uso" reading={m.virtualUsedMB} unit="MB" note="RAM + arquivo de paginação" />
      </div>
    </section>
  );
}

function GpuCard({ gpu, series }: { gpu: GpuSample; series: SeriesMap }) {
  const vendorReadings = [gpu.vendorBusyPct, gpu.temperatureC, gpu.coreClockMHz, gpu.memoryClockMHz, gpu.powerW, gpu.powerLimitW, gpu.fanPct, gpu.limitedByTemperature, gpu.limitedByPower];
  const reasons = uniqueReasons(vendorReadings);
  const p = `gpu:${gpu.id}`;
  return (
    <section className="card monitor-card" data-testid="card-gpu" data-gpu-id={gpu.id} data-vendor={gpu.vendor}>
      <header>
        <h2>{gpu.name}</h2>
        <Pill tone={gpu.vendor === 'nvidia' ? 'accent' : 'muted'}>{VENDOR[gpu.vendor]}</Pill>
      </header>
      <p className="muted">Fonte das leituras: {gpu.sources.length > 0 ? gpu.sources.join(' + ') : 'nenhuma'}.</p>
      <div className="metric-grid">
        <Metric id={`${p}.busyPct`} label="Uso (motor mais ocupado)" reading={gpu.busyPct} unit="%">
          <Sparkline values={series[`${p}.busy`] ?? []} max={100} label={`Uso de ${gpu.name}`} />
        </Metric>
        <Metric id={`${p}.engine3dPct`} label="Uso do motor 3D" reading={gpu.engine3dPct} unit="%" />
        <Metric id={`${p}.vramUsedMB`} label="Memória de vídeo em uso" reading={gpu.vramUsedMB} unit="MB">
          <Sparkline values={series[`${p}.vram`] ?? []} label={`Memória de vídeo de ${gpu.name}`} />
        </Metric>
        <Metric id={`${p}.vramTotalMB`} label="Memória de vídeo total" reading={gpu.vramTotalMB} unit="MB" />
        <Metric id={`${p}.sharedMemoryUsedMB`} label="Memória compartilhada em uso" reading={gpu.sharedMemoryUsedMB} unit="MB" note="parte da RAM usada pela GPU" />
        <Metric id={`${p}.temperatureC`} label="Temperatura" reading={gpu.temperatureC} unit="°C" hideReason>
          <Sparkline values={series[`${p}.temp`] ?? []} label={`Temperatura de ${gpu.name}`} />
        </Metric>
        <Metric id={`${p}.coreClockMHz`} label="Clock do núcleo" reading={gpu.coreClockMHz} unit="MHz" hideReason />
        <Metric id={`${p}.memoryClockMHz`} label="Clock da memória" reading={gpu.memoryClockMHz} unit="MHz" hideReason />
        <Metric id={`${p}.powerW`} label="Consumo" reading={gpu.powerW} unit="W" hideReason note={gpu.powerLimitW.ok ? `limite de ${gpu.powerLimitW.value} W` : undefined} />
        <Metric id={`${p}.fanPct`} label="Ventoinha (velocidade pretendida)" reading={gpu.fanPct} unit="%" hideReason note="% do máximo; não é RPM" />
        <FlagMetric id={`${p}.limitedByTemperature`} label="Limitação por temperatura" reading={gpu.limitedByTemperature} onText="Ativa" offText="Inativa" hideReason />
        <FlagMetric id={`${p}.limitedByPower`} label="Limitação por potência" reading={gpu.limitedByPower} onText="Ativa" offText="Inativa" hideReason />
      </div>
      {reasons.length > 0 ? (
        <p className="metric-reason gpu-reasons" data-testid="gpu-reasons">
          {reasons.join(' ')}
        </p>
      ) : null}
    </section>
  );
}

function DiskBlock({ disk, series }: { disk: DiskSample; series: SeriesMap }) {
  const p = `disk:${disk.id}`;
  return (
    <div className="disk-block" data-testid="disk" data-disk-id={disk.id}>
      <h3>
        {disk.name} <span className="muted">· disco {disk.id}{disk.volumes ? ` · ${disk.volumes}` : ''}</span>
      </h3>
      <div className="metric-grid">
        <Metric id={`${p}.busyPct`} label="Atividade" reading={disk.busyPct} unit="%">
          <Sparkline values={series[`${p}.busy`] ?? []} max={100} label={`Atividade de ${disk.name}`} />
        </Metric>
        <Metric id={`${p}.readMBps`} label="Leitura" reading={disk.readMBps} unit="MB/s" />
        <Metric id={`${p}.writeMBps`} label="Gravação" reading={disk.writeMBps} unit="MB/s" />
        <Metric id={`${p}.temperatureC`} label="Temperatura" reading={disk.temperatureC} unit="°C" />
      </div>
    </div>
  );
}

export function Monitor() {
  const view = useMonitor();
  const { state, sample, series, sources } = view;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const running = state?.running === true && !view.paused;
  const interval = state?.intervalMs ?? 2000;
  const staleMs = sample ? now - sample.at : 0;
  const stale = running && sample !== null && staleMs > 3 * interval + 2000;
  const readerCost = average(series['reader.cpu']);

  const status = view.paused ? 'Pausado' : view.starting ? 'Iniciando…' : running ? (stale ? 'Sem leituras novas' : 'Ao vivo') : 'Parado';
  const tone = view.paused || !running ? 'muted' : stale ? 'warn' : 'ok';

  return (
    <div className="page monitor-page" data-testid="monitor-page" data-running={String(running)}>
      <PageHeader
        title="Monitoramento"
        subtitle={`Leituras ao vivo a cada ${interval / 1000} s, só enquanto esta página está aberta.`}
        actions={
          <>
            <Pill tone={tone}>
              <span data-testid="monitor-status">{status}</span>
            </Pill>
            {view.paused ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={view.resume} data-testid="monitor-resume">
                Retomar
              </button>
            ) : (
              <button type="button" className="btn btn-secondary btn-sm" onClick={view.pause} data-testid="monitor-pause">
                Pausar
              </button>
            )}
          </>
        }
      />

      <Alert variant="info">
        Cada número vem do Windows ou do <code>nvidia-smi</code> da NVIDIA. O que o Mago não consegue ler aparece como Indisponível, com o motivo: ele nunca preenche o espaço com
        um valor inventado nem copiado de outro sensor. As leituras ficam só na memória e somem ao sair da página; só as medições que você pedir são guardadas.
      </Alert>

      {view.error ? (
        <Alert variant="danger" role="alert">
          Não foi possível iniciar o monitoramento. {view.error}{' '}
          <button type="button" className="btn btn-secondary btn-sm" onClick={view.retry} data-testid="monitor-retry">
            Tentar de novo
          </button>
        </Alert>
      ) : null}
      {state?.error ? (
        <Alert variant="danger" role="alert">
          {state.error}{' '}
          <button type="button" className="btn btn-secondary btn-sm" onClick={view.retry}>
            Tentar de novo
          </button>
        </Alert>
      ) : null}
      {stale ? <Alert variant="warn">Nenhuma leitura nova chegou nos últimos {Math.round(staleMs / 1000)} s. Os números abaixo são da última leitura.</Alert> : null}

      {!sample ? (
        <p className="muted" data-testid="monitor-waiting">
          {view.paused ? 'Monitoramento pausado.' : view.starting || running ? 'Iniciando o leitor… a primeira leitura leva alguns segundos.' : 'Sem leituras.'}
        </p>
      ) : (
        <>
          <CpuCard sample={sample} series={series} />
          <MemoryCard sample={sample} series={series} />
          {sample.gpus.map((g) => (
            <GpuCard key={g.id} gpu={g} series={series} />
          ))}
          {sample.unmatchedGpuCounters > 0 ? (
            <p className="muted" data-testid="unmatched-gpu">
              O Windows também tem contadores de {sample.unmatchedGpuCounters} adaptador(es) gráfico(s) que não correspondem a nenhuma GPU listada (por exemplo, renderizadores por software); o Mago os
              ignora.
            </p>
          ) : null}

          <section className="card monitor-card" data-testid="card-storage">
            <header>
              <h2>Armazenamento</h2>
              <Pill tone="muted">{sample.disks.length} disco(s) físico(s)</Pill>
            </header>
            {sample.disks.length === 0 ? <p className="muted">O Windows não listou discos físicos.</p> : sample.disks.map((d) => <DiskBlock key={d.id} disk={d} series={series} />)}
          </section>

          <section className="card monitor-card" data-testid="card-fans">
            <header>
              <h2>Ventoinhas</h2>
            </header>
            <div className="metric-grid">
              {sample.fans.gpus.map((f) => (
                <Metric key={f.gpuId} id={`fan:${f.gpuId}`} label={`${f.name} (velocidade pretendida)`} reading={f.pct} unit="%" note="% do máximo; não é RPM" hideReason />
              ))}
              <Metric id="fan.system" label="Placa-mãe e CPU" reading={sample.fans.system} unit="%" />
            </div>
            {sample.fans.gpus.some((f) => !f.pct.ok) ? <p className="metric-reason">{uniqueReasons(sample.fans.gpus.map((f) => f.pct)).join(' ')}</p> : null}
          </section>

          <p className="muted" data-testid="reader-cost">
            {readerCost === null
              ? 'Custo do monitoramento: ainda medindo.'
              : `Custo do monitoramento: o leitor do Mago usa em média ${readerCost.toFixed(1).replace('.', ',')}% de UM núcleo do processador. Esse valor não inclui o trabalho do serviço WMI do Windows nem o do nvidia-smi, que também respondem a cada leitura.`}
          </p>
        </>
      )}

      <Measurements state={state} active={running} />

      <details className="card monitor-sources" data-testid="monitor-sources">
        <summary>De onde vêm os números e o que as fontes oficiais dizem</summary>
        <ul>
          <li>
            <strong>Frequência da CPU é estimativa do Mago:</strong> frequência nominal informada pelo Windows × desempenho do processador (contador “% Processor Performance”). Pode passar da nominal quando o processador sobe de
            frequência.
          </li>
          <li>
            <strong>Temperatura da CPU e ventoinhas da placa-mãe:</strong> o Mago só mostra o que o Windows informa de forma confiável; o motivo exato de cada “Indisponível” aparece no cartão.
          </li>
          <li>
            <strong>GPU que não é NVIDIA:</strong> os contadores do Windows dão uso e memória em uso; temperatura, clock, consumo e ventoinha não são lidos.
          </li>
          <li>
            <strong>Duas leituras de GPU NVIDIA:</strong> “Uso (motor mais ocupado)” vem do Windows; o uso que o próprio driver informa (<code>utilization.gpu</code>) tem outra definição e não aparece misturado.
          </li>
        </ul>
        {sources.length > 0 ? (
          <ul className="source-list">
            {sources.map((n) => (
              <li key={n.source.id}>
                {n.topic}.{' '}
                <ExternalLink url={n.source.url}>
                  {n.source.publisher}: {n.source.title}
                </ExternalLink>{' '}
                <span className="muted">(conferida em {n.source.verifiedAt})</span>
              </li>
            ))}
          </ul>
        ) : null}
      </details>
    </div>
  );
}
