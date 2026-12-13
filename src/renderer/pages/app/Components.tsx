import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BOARD_FIELDS,
  CPU_FIELDS,
  DISK_FIELDS,
  GPU_FIELDS,
  MEMORY_FIELDS,
  type ScanResult
} from '@shared/scan';
import { PageHeader, Pill } from '../../components/ui';
import { FactTable, rowsFrom } from '../../scan/FactTable';
import { formatAgo, formatFact, formatValue } from '../../scan/format';
import { NoScan } from '../../scan/NoScan';
import { useScan } from '../../scan/ScanContext';

const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

export function Components() {
  const { scan, loaded } = useScan();
  const [showSources, setShowSources] = useState(false);

  if (!loaded || !scan) {
    return (
      <div className="page">
        <PageHeader title="Componentes" subtitle="Os componentes identificados no seu computador." />
        <NoScan what="Aqui ficam a placa-mãe, o processador, as placas de vídeo, a memória e os discos, cada dado com o seu selo de confiança." />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        title="Componentes"
        subtitle={`Resultado da análise feita ${formatAgo(scan.finishedAt)}.`}
        actions={
          <Link className="btn btn-secondary btn-sm" to="/app/diagnostico">
            Ver diagnóstico
          </Link>
        }
      />

      <section className="card legend">
        <div className="legend-row">
          <span className="legend-item">
            <Pill tone="ok">Verificado</Pill> lido direto do Windows ou de uma ferramenta oficial
          </span>
          <span className="legend-item">
            <Pill tone="warn">Estimado</Pill> deduzido de outros dados (a nota explica como)
          </span>
          <span className="legend-item">
            <Pill tone="muted">Indisponível</Pill> não foi possível obter (a nota explica por quê)
          </span>
        </div>
        <label className="check toggle">
          <input type="checkbox" checked={showSources} onChange={(e) => setShowSources(e.target.checked)} />
          <span>Mostrar a origem de cada dado</span>
        </label>
      </section>

      <nav className="chips" aria-label="Ir para">
        {[
          ['placa-mae', 'Placa-mãe'],
          ['cpu', 'Processador'],
          ['gpu', 'Placas de vídeo'],
          ['memoria', 'Memória'],
          ['disco', 'Armazenamento']
        ].map(([id, label]) => (
          <button key={id} type="button" className="chip" onClick={() => jump(id as string)}>
            {label}
          </button>
        ))}
      </nav>

      <section className="card" id="placa-mae">
        <h3>Placa-mãe e BIOS/UEFI</h3>
        <FactTable rows={rowsFrom(scan.board, BOARD_FIELDS)} showSources={showSources} />
      </section>

      <section className="card" id="cpu">
        <h3>Processador</h3>
        <FactTable rows={rowsFrom(scan.cpu, CPU_FIELDS)} showSources={showSources} />
      </section>

      <div id="gpu" className="stack">
        {scan.gpus.map((gpu) => (
          <section className="card" key={gpu.id}>
            <h3>
              Placa de vídeo{scan.gpus.length > 1 ? ` ${Number(gpu.id.replace('gpu', '')) + 1}` : ''}:{' '}
              {formatFact(gpu.name)}
            </h3>
            <FactTable rows={rowsFrom(gpu, GPU_FIELDS)} showSources={showSources} />
          </section>
        ))}
      </div>

      <MemorySection scan={scan} showSources={showSources} />
      <StorageSection scan={scan} showSources={showSources} />
    </div>
  );
}

function MemorySection({ scan, showSources }: { scan: ScanResult; showSources: boolean }) {
  const { memory } = scan;
  return (
    <section className="card" id="memoria">
      <h3>Memória RAM</h3>
      <FactTable rows={rowsFrom(memory, MEMORY_FIELDS)} showSources={showSources} />
      {memory.modules.length > 0 ? (
        <div className="table-wrap spaced">
          <table className="table">
            <thead>
              <tr>
                <th>Módulo</th>
                <th>Capacidade</th>
                <th>Fabricante</th>
                <th>Código do módulo</th>
                <th>Tipo</th>
                <th>Nominal (MT/s)</th>
                <th>Configurada (MT/s)</th>
              </tr>
            </thead>
            <tbody>
              {memory.modules.map((m) => (
                <tr key={m.slot}>
                  <td>{m.slot}</td>
                  <td>{formatValue(m.capacityGB, 'GB')}</td>
                  <td>{m.manufacturer}</td>
                  <td className="mono">{m.partNumber}</td>
                  <td>{formatFact(m.type)}</td>
                  <td>{formatFact(m.ratedSpeedMHz)}</td>
                  <td>{formatFact(m.configuredSpeedMHz)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

function StorageSection({ scan, showSources }: { scan: ScanResult; showSources: boolean }) {
  const { storage } = scan;
  return (
    <div id="disco" className="stack">
      {storage.disks.length === 0 ? (
        <section className="card">
          <h3>Armazenamento</h3>
          <p>Nenhum disco foi listado pelo Windows nesta análise.</p>
        </section>
      ) : (
        storage.disks.map((disk, i) => (
          <section className="card" key={disk.id}>
            <h3>
              Disco {i + 1}: {formatFact(disk.name)}
            </h3>
            <FactTable rows={rowsFrom(disk, DISK_FIELDS)} showSources={showSources} />
          </section>
        ))
      )}
      <section className="card">
        <h3>Volumes e TRIM</h3>
        <FactTable rows={[{ label: 'TRIM (NTFS)', fact: storage.trim }]} showSources={showSources} />
        {storage.volumes.length > 0 ? (
          <div className="table-wrap spaced">
            <table className="table">
              <thead>
                <tr>
                  <th>Unidade</th>
                  <th>Sistema de arquivos</th>
                  <th>Tamanho</th>
                  <th>Livre</th>
                  <th>Saúde</th>
                </tr>
              </thead>
              <tbody>
                {storage.volumes.map((v) => (
                  <tr key={v.letter}>
                    <td>{v.letter}:</td>
                    <td>{v.fileSystem}</td>
                    <td>{formatValue(v.sizeGB, 'GB')}</td>
                    <td>
                      {formatValue(v.freeGB, 'GB')} ({formatValue(v.freePct, '%')})
                    </td>
                    <td>{v.health}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </div>
  );
}
