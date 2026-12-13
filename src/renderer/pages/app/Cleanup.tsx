import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  TEMP_TARGETS,
  type DeviceRemoveResult,
  type DeviceScan,
  type InstalledProgram,
  type Leftover,
  type LeftoversCleanResult,
  type TempCleanResult,
  type TempScan,
  type TempTargetId
} from '@shared/cleanup';
import type { WindowsAppsRemoveResult, WindowsAppsScan } from '@shared/windows-apps';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { CountUp, EASE_OUT, RevealItem, RevealList, Segmented } from '../../components/motion';
import { PlayButton } from '../../components/PlayButton';
import { call } from '../../lib/api';
import { formatBytes, plural } from '../../lib/format';

type Tab = 'temp' | 'devices' | 'programs' | 'apps';

const DEFAULT_TEMP: readonly TempTargetId[] = ['temp-user', 'temp-win', 'recent', 'recycle-bin'];
const dateFmt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' });

/** Limpeza: temporários, dispositivos desconectados e desinstalador com limpeza de sobras, cada um numa aba. */
export function Cleanup() {
  const [tab, setTab] = useState<Tab>('temp');
  return (
    <div className="page tool-page" data-testid="cleanup-page">
      <PageHeader title="Limpeza" subtitle="Arquivos temporários, dispositivos que não estão mais conectados e programas que você não usa, com as sobras que eles deixam." />
      <Segmented
        id="cleanup"
        label="Ferramentas de limpeza"
        value={tab}
        onChange={setTab}
        options={[
          { id: 'temp', label: 'Temporários' },
          { id: 'devices', label: 'Dispositivos' },
          { id: 'programs', label: 'Programas' },
          { id: 'apps', label: 'Apps do Windows' }
        ]}
      />
      <div id="cleanup-panel" role="tabpanel" aria-labelledby={`cleanup-tab-${tab}`}>
        {tab === 'temp' ? <TempTab /> : tab === 'devices' ? <DevicesTab /> : tab === 'programs' ? <ProgramsTab /> : <AppsTab />}
      </div>
    </div>
  );
}

/* ───────── Temporários (o "Limpar Arquivos Temporarios.bat") ───────── */

function TempTab() {
  const [scan, setScan] = useState<TempScan | null>(null);
  const [selected, setSelected] = useState<Set<TempTargetId>>(new Set(DEFAULT_TEMP));
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TempCleanResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setError(null);
    const r = await call('cleanup:temp-scan');
    if (r.ok) setScan(r.data);
    else setError(r.error.message);
  }
  useEffect(() => {
    void load();
  }, []);

  async function clean() {
    setBusy(true);
    setError(null);
    const r = await call('cleanup:temp-clean', { targets: [...selected], confirm: true });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    if (r.data.declined) return setError('Você recusou a permissão de administrador. Nada foi apagado.');
    setResult(r.data);
    setConfirmed(false);
    void load();
  }

  const total = (scan?.targets ?? []).filter((t) => selected.has(t.id)).reduce((s, t) => s + (t.bytes ?? 0), 0);
  const toggle = (id: TempTargetId) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <section className="tool-group" aria-labelledby="temp-title" data-testid="cleanup-temp">
      <header className="tool-group-head">
        <h2 id="temp-title">Arquivos temporários</h2>
        <p className="muted">Escolha o que apagar. Arquivos em uso são pulados.</p>
      </header>
      {error ? <Alert variant="danger">{error}</Alert> : null}
      {!scan ? (
        <p className="muted" role="status">
          Medindo as pastas…
        </p>
      ) : (
        <RevealList className="tool-rows">
          {TEMP_TARGETS.map((t) => {
            const st = scan.targets.find((x) => x.id === t.id);
            return (
              <RevealItem key={t.id} className="tool-row" data-testid="temp-target" data-id={t.id}>
                <label className="tool-row-main">
                  <input type="checkbox" checked={selected.has(t.id)} onChange={() => toggle(t.id)} disabled={busy} />
                  <span>
                    <span className="tool-row-title">{t.label}</span>
                    <span className="tool-row-sub">{t.caveat ?? t.where}</span>
                  </span>
                </label>
                <span className="tool-row-meta num">{st?.skipped ? st.skipped : st?.bytes != null ? formatBytes(st.bytes) : '—'}</span>
                {t.needsAdmin ? <Pill tone="muted">pede administrador</Pill> : null}
              </RevealItem>
            );
          })}
        </RevealList>
      )}
      <label className="check">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} data-testid="temp-confirm" />
        <span>Entendo que o que for apagado não volta.</span>
      </label>
      <div className="row">
        <PlayButton label={busy ? 'Limpando…' : `Limpar ${formatBytes(total)}`} disabled={!confirmed || selected.size === 0 || busy || !scan} onClick={() => void clean()} data-testid="temp-clean" />
        <button type="button" className="btn btn-ghost" onClick={() => void load()} disabled={busy}>
          Medir de novo
        </button>
      </div>
      <AnimatePresence>
        {result ? (
          <motion.div key="temp-result" className="tool-result" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.26, ease: EASE_OUT }} data-testid="temp-result">
            <p className="tool-big">
              <CountUp value={result.freedBytes} format={formatBytes} className="num tool-freed" /> liberados.
            </p>
            <ul className="tool-rows">
              {result.targets.map((t) => (
                <li key={t.id} className="tool-row">
                  <span className="tool-row-title">{t.label}</span>
                  <span className="tool-row-meta num">{plural(t.deletedFiles, 'arquivo', 'arquivos')}</span>
                  <span className="tool-row-meta num">{formatBytes(t.deletedBytes)}</span>
                  {t.skipped > 0 ? <span className="tool-row-meta">{plural(t.skipped, 'em uso, pulado', 'em uso, pulados')}</span> : null}
                </li>
              ))}
              {result.recycleEmptied !== null ? (
                <li className="tool-row">
                  <span className="tool-row-title">Lixeira</span>
                  <Pill tone={result.recycleEmptied ? 'ok' : 'warn'}>{result.recycleEmptied ? 'esvaziada' : 'não esvaziou'}</Pill>
                </li>
              ) : null}
            </ul>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}

/* ───────── Dispositivos fantasmas (o Device Cleanup) ───────── */

function DevicesTab() {
  const [scan, setScan] = useState<DeviceScan | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [restorePoint, setRestorePoint] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DeviceRemoveResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setError(null);
    const r = await call('cleanup:devices');
    if (!r.ok) return setError(r.error.message);
    setScan(r.data);
    setSelected(new Set(r.data.devices.map((d) => d.key)));
  }
  useEffect(() => {
    void load();
  }, []);

  async function remove() {
    if (!scan) return;
    setBusy(true);
    setError(null);
    const all = selected.size === scan.devices.length;
    const r = await call('cleanup:devices-remove', { keys: all ? [] : [...selected], all, restorePoint });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    if (r.data.declined) return setError('Você recusou a permissão de administrador. Nenhum dispositivo foi removido.');
    setResult(r.data);
    void load();
  }

  const groups = useMemo(() => {
    const map = new Map<string, DeviceScan['devices']>();
    for (const d of scan?.devices ?? []) map.set(d.className || 'Outros', [...(map.get(d.className || 'Outros') ?? []), d]);
    return [...map.entries()];
  }, [scan]);
  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <section className="tool-group" aria-labelledby="dev-title" data-testid="cleanup-devices">
      <header className="tool-group-head">
        <h2 id="dev-title">Dispositivos que não estão conectados</h2>
        <p className="muted">
          Pen drives, controles, fones e monitores que já foram ligados e continuam no Gerenciador de Dispositivos. Se você conectar o aparelho de novo, o Windows o reconhece e instala outra vez.
        </p>
      </header>
      {error ? <Alert variant="danger">{error}</Alert> : null}
      {scan && !scan.canRemove ? <Alert variant="warn">Remover dispositivos exige o Windows 10 versão 2004 ou mais novo. A lista fica só para consulta.</Alert> : null}
      {!scan ? (
        <p className="muted" role="status">
          Lendo o Gerenciador de Dispositivos…
        </p>
      ) : scan.devices.length === 0 ? (
        <p className="tool-big">Nenhum dispositivo desconectado ficou para trás.</p>
      ) : (
        <>
          <div className="tool-toolbar">
            <span className="muted num">{plural(scan.devices.length, 'dispositivo', 'dispositivos')}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set(scan.devices.map((d) => d.key)))} disabled={busy}>
              Marcar todos
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())} disabled={busy}>
              Desmarcar todos
            </button>
          </div>
          {groups.map(([cls, devices]) => (
            <div key={cls} className="tool-group">
              <h3 className="tool-group-head">{cls}</h3>
              <RevealList className="tool-rows">
                {devices.map((d) => (
                  <RevealItem key={d.key} className="tool-row" data-testid="device-row">
                    <label className="tool-row-main">
                      <input type="checkbox" checked={selected.has(d.key)} onChange={() => toggle(d.key)} disabled={busy} />
                      <span>
                        <span className="tool-row-title">{d.name}</span>
                        <span className="tool-row-sub">{d.enumerator}</span>
                      </span>
                    </label>
                    <span className="tool-row-meta">{d.lastSeen ? `visto em ${dateFmt.format(new Date(d.lastSeen))}` : 'sem data'}</span>
                  </RevealItem>
                ))}
              </RevealList>
            </div>
          ))}
          <label className="check">
            <input type="checkbox" checked={restorePoint} onChange={(e) => setRestorePoint(e.target.checked)} />
            <span>Criar um ponto de restauração do Windows antes (recomendado).</span>
          </label>
          <div className="row">
            <PlayButton
              label={busy ? 'Removendo…' : `Remover ${plural(selected.size, 'dispositivo', 'dispositivos')}`}
              disabled={busy || selected.size === 0 || !scan.canRemove}
              onClick={() => void remove()}
              data-testid="devices-remove"
            />
            <button type="button" className="btn btn-ghost" onClick={() => void load()} disabled={busy}>
              Ler de novo
            </button>
          </div>
        </>
      )}
      {result ? (
        <Alert variant={result.failed > 0 ? 'warn' : 'ok'} role="status">
          {plural(result.removed, 'dispositivo removido', 'dispositivos removidos')}
          {result.failed > 0 ? `; ${plural(result.failed, 'não saiu', 'não saíram')} (o Windows recusou).` : '.'}
        </Alert>
      ) : null}
    </section>
  );
}

/* ───────── Programas (o Geek Uninstaller) ───────── */

type Flow =
  | { step: 'idle' }
  | { step: 'confirm'; p: InstalledProgram }
  | { step: 'waiting'; p: InstalledProgram }
  | { step: 'leftovers'; p: InstalledProgram; items: Leftover[]; selected: Set<string> }
  | { step: 'done'; p: InstalledProgram; result: LeftoversCleanResult | null; note: string };

function ProgramsTab() {
  const [list, setList] = useState<InstalledProgram[] | null>(null);
  const [query, setQuery] = useState('');
  const [flow, setFlow] = useState<Flow>({ step: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const poll = useRef<number | null>(null);

  async function load() {
    setError(null);
    const r = await call('cleanup:programs');
    if (r.ok) setList(r.data);
    else setError(r.error.message);
  }
  useEffect(() => {
    void load();
    return () => {
      if (poll.current) window.clearInterval(poll.current);
    };
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('pt-BR');
    return (list ?? []).filter((p) => !q || p.name.toLocaleLowerCase('pt-BR').includes(q) || (p.publisher ?? '').toLocaleLowerCase('pt-BR').includes(q));
  }, [list, query]);

  function stopPoll() {
    if (poll.current) window.clearInterval(poll.current);
    poll.current = null;
  }

  async function findLeftovers(p: InstalledProgram, note: string) {
    stopPoll();
    setBusy(true);
    const r = await call('cleanup:leftovers', { key: p.key });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    if (r.data.length === 0) return setFlow({ step: 'done', p, result: null, note: `${note} Nenhuma sobra encontrada.` });
    setFlow({ step: 'leftovers', p, items: r.data, selected: new Set(r.data.filter((l) => !l.tooBig).map((l) => l.key)) });
  }

  async function uninstall(p: InstalledProgram) {
    setError(null);
    if (p.broken) return findLeftovers(p, 'O desinstalador deste programa não existe mais.');
    setBusy(true);
    const r = await call('cleanup:uninstall', { key: p.key });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    if (r.data.removed) {
      setFlow({ step: 'done', p, result: null, note: `${p.name} foi removido.` });
      return void load();
    }
    setFlow({ step: 'waiting', p });
    stopPoll();
    let ticks = 0;
    poll.current = window.setInterval(() => {
      ticks++;
      if (ticks > 300) return stopPoll(); // ~15 min: a pessoa pode conferir à mão
      void call('cleanup:program-status', { key: p.key }).then((s) => {
        if (s.ok && !s.data.installed) void findLeftovers(p, `${p.name} foi desinstalado.`).then(() => load());
      });
    }, 3000);
  }

  async function cleanLeftovers() {
    if (flow.step !== 'leftovers') return;
    setBusy(true);
    const r = await call('cleanup:leftovers-clean', { key: flow.p.key, keys: [...flow.selected] });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    if (r.data.declined) return setError('Você recusou a permissão de administrador. Nenhuma sobra foi removida.');
    setFlow({ step: 'done', p: flow.p, result: r.data, note: `${plural(r.data.removed, 'sobra removida', 'sobras removidas')}. As pastas foram para a Lixeira; as chaves do registro ganharam uma cópia de segurança em %LOCALAPPDATA%\\Mago\\backups\\registro.` });
    void load();
  }

  return (
    <section className="tool-group" aria-labelledby="prog-title" data-testid="cleanup-programs">
      <header className="tool-group-head">
        <h2 id="prog-title">Programas</h2>
        <p className="muted">Desinstale pelo desinstalador oficial de cada programa. Depois, o Mago procura as sobras (pastas e chaves com o nome exato do programa) e você escolhe o que remover.</p>
      </header>
      {error ? <Alert variant="danger">{error}</Alert> : null}

      {flow.step === 'waiting' ? (
        <Alert variant="info" role="status">
          O desinstalador de <strong>{flow.p.name}</strong> abriu numa janela própria. Siga nela; quando terminar, o Mago procura as sobras sozinho.{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void findLeftovers(flow.p, 'Procurando sobras.')}>
            Já terminei
          </button>
        </Alert>
      ) : null}

      {flow.step === 'leftovers' ? (
        <div className="tool-confirm" data-testid="leftovers">
          <h3>Sobras de {flow.p.name}</h3>
          <ul className="tool-rows">
            {flow.items.map((l) => (
              <li key={l.key} className="tool-row">
                <label className="tool-row-main">
                  <input
                    type="checkbox"
                    disabled={l.tooBig || busy}
                    checked={flow.selected.has(l.key)}
                    onChange={() =>
                      setFlow((f) => {
                        if (f.step !== 'leftovers') return f;
                        const next = new Set(f.selected);
                        if (next.has(l.key)) next.delete(l.key);
                        else next.add(l.key);
                        return { ...f, selected: next };
                      })
                    }
                  />
                  <span>
                    <span className="tool-row-title">{l.path}</span>
                    <span className="tool-row-sub">{l.kind === 'folder' ? 'Pasta (vai para a Lixeira)' : l.kind === 'registry' ? 'Chave do registro (com cópia de segurança)' : 'Entrada da lista de programas'}</span>
                  </span>
                </label>
                {l.bytes != null ? <span className="tool-row-meta num">{formatBytes(l.bytes)}</span> : null}
                {l.tooBig ? <Pill tone="warn">grande demais: apague à mão</Pill> : l.machine ? <Pill tone="muted">pede administrador</Pill> : null}
              </li>
            ))}
          </ul>
          <div className="row">
            <PlayButton label={busy ? 'Removendo…' : 'Remover as sobras marcadas'} disabled={busy || flow.selected.size === 0} onClick={() => void cleanLeftovers()} data-testid="leftovers-clean" />
            <button type="button" className="btn btn-ghost" onClick={() => setFlow({ step: 'idle' })} disabled={busy}>
              Deixar como está
            </button>
          </div>
        </div>
      ) : null}

      {flow.step === 'done' ? (
        <Alert variant={flow.result && flow.result.failed.length > 0 ? 'warn' : 'ok'} role="status">
          {flow.note}
          {flow.result && flow.result.failed.length > 0 ? ` Não saíram: ${flow.result.failed.map((f) => f.path).join(', ')}.` : ''}
        </Alert>
      ) : null}

      <div className="tool-toolbar">
        <input
          className="input tool-search"
          type="search"
          name="program-search"
          autoComplete="off"
          placeholder="Procurar programa…"
          aria-label="Procurar programa"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          spellCheck={false}
        />
        <span className="muted num">{list ? plural(shown.length, 'programa', 'programas') : 'Lendo a lista…'}</span>
      </div>

      {list ? (
        <ul className="tool-rows tool-rows-long" data-testid="program-list">
          {shown.map((p) => (
            <li key={p.key} className="tool-row" data-testid="program-row">
              <span className="tool-row-main">
                <span>
                  <span className="tool-row-title">{p.name}</span>
                  <span className="tool-row-sub">{[p.publisher, p.version ? `versão ${p.version}` : null].filter(Boolean).join(', ') || ' '}</span>
                </span>
              </span>
              {p.sizeKB ? <span className="tool-row-meta num">{formatBytes(p.sizeKB * 1024)}</span> : null}
              {p.kind === 'store' ? <Pill tone="muted">Microsoft Store</Pill> : null}
              {p.broken ? <Pill tone="warn">desinstalador sumiu</Pill> : null}
              <span className="tool-row-actions">
                {flow.step === 'confirm' && flow.p.key === p.key ? (
                  <>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => void uninstall(p)} disabled={busy} data-testid="uninstall-confirm">
                      {p.broken ? 'Forçar remoção' : 'Desinstalar agora'}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFlow({ step: 'idle' })}>
                      Cancelar
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFlow({ step: 'confirm', p })} disabled={busy || flow.step === 'waiting'} data-testid="uninstall">
                    {p.broken ? 'Forçar remoção' : 'Desinstalar'}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/* ───────── Apps do Windows (Etapa 4): os que vêm com o Windows, um por um ───────── */

function AppsTab() {
  const [scan, setScan] = useState<WindowsAppsScan | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<WindowsAppsRemoveResult | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setError(null);
    const r = await call('apps:scan');
    if (!r.ok) return setError(r.error.message);
    setScan(r.data);
    setSelected((prev) => new Set([...prev].filter((id) => r.data.installed.some((a) => a.id === id))));
  }
  useEffect(() => {
    void load();
  }, []);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function remove() {
    setBusy(true);
    setError(null);
    setNote(null);
    const r = await call('apps:remove', { ids: [...selected], confirm: true });
    setBusy(false);
    setConfirming(false);
    setUnderstood(false);
    if (!r.ok) return setError(r.error.message);
    setResult(r.data);
    setSelected(new Set());
    void load();
  }

  async function restore(fullName: string, label: string) {
    setBusy(true);
    setError(null);
    setNote(null);
    const r = await call('apps:restore', { fullName });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setNote(r.data.restored ? `${label} foi reinstalado.` : `O Windows já tinha apagado o pacote do ${label}. A página dele na Microsoft Store foi aberta para você instalar de novo.`);
    void load();
  }

  const installed = scan?.installed ?? [];
  const groups: Array<{ title: string; sub: string; advice: 'pouco-usado' | 'se-nao-usa' }> = [
    { title: 'Pouco usados', sub: 'Quase ninguém sente falta destes.', advice: 'pouco-usado' },
    { title: 'Só se você não usa', sub: 'Muita gente usa estes. Tire só os que não são o seu caso.', advice: 'se-nao-usa' }
  ];
  const chosen = installed.filter((a) => selected.has(a.id));

  return (
    <section className="tool-group" aria-labelledby="apps-title" data-testid="cleanup-apps">
      <header className="tool-group-head">
        <h2 id="apps-title">Apps que vêm com o Windows</h2>
        <p className="muted">
          Marque os que você não usa. Eles saem só da sua conta do Windows, e dá para reinstalar aqui mesmo. Nada sai sem você confirmar a lista. Se você vai usar o
          Modo Extremo, o ReviOS já tira a maioria destes de uma vez.
        </p>
      </header>
      {error ? <Alert variant="danger">{error}</Alert> : null}
      {note ? (
        <Alert variant="ok" role="status">
          {note}
        </Alert>
      ) : null}
      {result ? (
        <Alert variant={result.failed.length ? 'warn' : 'ok'} role="status">
          {plural(result.removed.length, 'app removido', 'apps removidos')}
          {result.failed.length ? `; ${plural(result.failed.length, 'não saiu', 'não saíram')} (o Windows recusou).` : '.'}
        </Alert>
      ) : null}
      {!scan ? (
        <p className="muted" role="status">
          Lendo os apps desta conta…
        </p>
      ) : installed.length === 0 ? (
        <p className="tool-big">Nenhum dos apps da lista está instalado nesta conta.</p>
      ) : (
        <>
          <div className="tool-toolbar">
            <span className="muted num">{plural(installed.length, 'app da lista instalado', 'apps da lista instalados')}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSelected(new Set(installed.filter((a) => a.advice === 'pouco-usado').map((a) => a.id)))}
              disabled={busy}
              data-testid="apps-mark-recommended"
            >
              Marcar os pouco usados
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())} disabled={busy}>
              Desmarcar todos
            </button>
          </div>
          {groups.map((g) => {
            const list = installed.filter((a) => a.advice === g.advice);
            if (list.length === 0) return null;
            return (
              <div key={g.advice} className="tool-group">
                <h3 className="tool-group-head">{g.title}</h3>
                <p className="muted">{g.sub}</p>
                <div className="tool-rows">
                  {list.map((a) => (
                    <div key={a.id} className="tool-row" data-testid="app-row" data-id={a.id}>
                      <label className="tool-row-main">
                        <input type="checkbox" checked={selected.has(a.id)} onChange={() => toggle(a.id)} disabled={busy} />
                        <span>
                          <span className="tool-row-title">{a.label}</span>
                          <span className="tool-row-sub">
                            {a.what}
                            {a.note ? ` ${a.note}` : ''}
                          </span>
                        </span>
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
          {confirming ? (
            <div className="tool-confirm" role="group" aria-label="Confirmar a remoção" data-testid="apps-confirm">
              <p>Estes apps vão sair da sua conta do Windows:</p>
              <ul>
                {chosen.map((a) => (
                  <li key={a.id}>{a.label}</li>
                ))}
              </ul>
              <label className="check">
                <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} data-testid="apps-understood" />
                <span>Entendo. Se precisar de algum, reinstalo aqui ou pela Microsoft Store.</span>
              </label>
              <div className="row">
                <PlayButton label={busy ? 'Removendo…' : `Remover ${plural(chosen.length, 'app', 'apps')}`} onClick={() => void remove()} disabled={busy || !understood} data-testid="apps-remove-now" />
                <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)} disabled={busy}>
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <div className="row">
              <button type="button" className="btn btn-secondary" onClick={() => setConfirming(true)} disabled={busy || chosen.length === 0} data-testid="apps-remove">
                {chosen.length ? `Remover ${plural(chosen.length, 'app marcado', 'apps marcados')}` : 'Marque os apps que você não usa'}
              </button>
            </div>
          )}
        </>
      )}
      {scan && scan.removed.length > 0 ? (
        <div className="tool-group" data-testid="apps-removed">
          <h3 className="tool-group-head">Removidos por você</h3>
          <div className="tool-rows">
            {scan.removed.map((r) => (
              <div key={r.fullName} className="tool-row">
                <span className="tool-row-main">
                  <span className="tool-row-title">{r.label}</span>
                  <span className="tool-row-sub">removido em {dateFmt.format(new Date(r.removedAt))}</span>
                </span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void restore(r.fullName, r.label)} disabled={busy}>
                  Reinstalar
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
