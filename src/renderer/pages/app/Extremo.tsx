import { useEffect, useMemo, useState } from 'react';
import type { AdminStatus } from '@shared/admin';
import {
  EXTREME_CONFIRM_PHRASE,
  EXTREME_TWEAKS,
  REVIOS_OPTIONS,
  confirmPhraseMatches,
  type ExtremeState,
  type ExtremeToggleState,
  type ExtremeTweakState
} from '@shared/extreme';
import { ADMIN_ONLY, buildName, planRecipe, recipeRequirements, type RecipeItem, type RecipeMode } from '@shared/extreme-recipe';
import type { Result } from '@shared/result';
import { REVIOS_ALWAYS_REMOVES } from '@shared/windows-apps';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { Segmented } from '../../components/motion';
import { call } from '../../lib/api';

/** Como desligar cada uma das quatro chaves, em uma frase (todas ficam na mesma tela da Segurança do Windows). */
const TOGGLE_HELP: Record<ExtremeToggleState['id'], string> = {
  realtime: 'Proteção contra vírus e ameaças → Gerenciar configurações.',
  cloud: 'Na mesma tela, logo abaixo da proteção em tempo real.',
  samples: 'Na mesma tela, abaixo da proteção fornecida pela nuvem.',
  tamper: 'Na mesma tela. Só você consegue desligar: a Microsoft não deixa nenhum programa fazer isso.'
};

const TWEAK_STATUS_LABEL: Record<ExtremeTweakState['status'], { tone: 'ok' | 'warn' | 'muted' | 'accent'; text: string }> = {
  pending: { tone: 'muted', text: 'Na fila' },
  running: { tone: 'accent', text: 'Aplicando' },
  done: { tone: 'ok', text: 'Aplicado' },
  skipped: { tone: 'muted', text: 'Já estava assim' },
  failed: { tone: 'warn', text: 'Não aplicado' },
  declined: { tone: 'warn', text: 'Permissão recusada' },
  simulated: { tone: 'muted', text: 'Simulado' },
  reverted: { tone: 'muted', text: 'Desfeito' }
};

const RISK_LABEL: Record<'alto' | 'medio' | 'baixo', { tone: 'warn' | 'muted'; text: string }> = {
  alto: { tone: 'warn', text: 'Risco alto' },
  medio: { tone: 'warn', text: 'Risco médio' },
  baixo: { tone: 'muted', text: 'Risco baixo' }
};

function bytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

const selectedOf = (items: readonly RecipeItem[], kind: RecipeItem['kind']) => new Set(items.filter((i) => i.kind === kind && i.selected).map((i) => i.id));

export function Extremo() {
  const [state, setState] = useState<ExtremeState | null>(null);
  const [admin, setAdmin] = useState<AdminStatus | null>(null);
  const [mode, setMode] = useState<RecipeMode>('adapted');
  const [phrase, setPhrase] = useState('');
  const [restorePoint, setRestorePoint] = useState(true);
  const [revios, setRevios] = useState<Set<string>>(new Set());
  const [tweaks, setTweaks] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const apply = (r: Result<ExtremeState>) => {
      if (alive && r.ok) setState(r.data);
    };
    void call('extreme:state').then(apply);
    void call('admin:status').then((r) => {
      if (!alive || !r.ok) return;
      setAdmin(r.data);
      if (r.data.active) setMode('exact');
    });
    // Uma leitura por vez: o que muda a receita, depois as chaves da Segurança, depois o que já está aplicado.
    void call('extreme:refresh-facts')
      .then((r) => {
        if (alive && !r.ok) setError(`Não foi possível ler este PC para montar a receita: ${r.error.message}`);
        apply(r);
      })
      .then(() => call('extreme:refresh-toggles'))
      .then(apply)
      .then(() => call('extreme:refresh-recipe'))
      .then(apply);
    const off = window.mago?.on('extreme:progress', (next) => setState(next));
    return () => {
      alive = false;
      off?.();
    };
  }, []);

  const isAdmin = admin?.active === true;
  const facts = state?.facts ?? null;
  const plan = useMemo(() => planRecipe(facts, mode, isAdmin), [facts, mode, isAdmin]);
  // A escolha volta ao padrão da receita sempre que ela muda (outro modo, ou o PC acabou de ser lido).
  useEffect(() => {
    setRevios(selectedOf(plan.items, 'revios'));
    setTweaks(selectedOf(plan.items, 'tweak'));
  }, [plan]);

  const confirmed = confirmPhraseMatches(phrase);
  const busy = state?.busy === true;
  const recipe = state?.recipe ?? null;
  const downloadsDone = (state?.downloads.length ?? 0) > 0 && state?.downloads.every((d) => d.status === 'done') === true;
  const togglesOn = state?.toggles.filter((t) => t.on) ?? [];
  const requirements = recipeRequirements(facts);
  const buildOk = plan.playbook !== null;
  // quem não é administrador só reaplica o que pode aplicar
  const missing = (recipe?.missing ?? []).filter((id) => isAdmin || !ADMIN_ONLY.has(id));
  const reviosItems = plan.items.filter((i) => i.kind === 'revios');
  const tweakItems = plan.items.filter((i) => i.kind === 'tweak');
  const removesDefender = revios.has('disable-defender');
  const weakensCpu = tweaks.has('cpu-mitigations-off');
  const reviosInput = { confirmPhrase: phrase, mode: plan.mode, options: [...revios] };

  async function run<T>(p: Promise<Result<T>>): Promise<void> {
    setError(null);
    const r = await p;
    if (!r.ok) setError(r.error.message);
    else if (typeof r.data === 'object' && r.data !== null && 'phase' in r.data) setState(r.data as unknown as ExtremeState);
  }

  const toggle = (set: (fn: (prev: Set<string>) => Set<string>) => void, id: string) =>
    set((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="page xtreme" data-testid="extremo-page" data-mode={plan.mode}>
      <PageHeader
        title="Modo Extremo"
        subtitle="A otimização mais pesada do Mago: aplica o ReviOS por cima do Windows e ajustes agressivos, escolhidos para este PC. Sem botão de desfazer no todo."
      />

      <section className="xtreme-danger" role="note" aria-label="Riscos do Modo Extremo">
        <h2>Leia antes de tudo</h2>
        <ul>
          <li>Isto não pode ser desfeito com um botão. O ReviOS reinstala partes do Windows e remove componentes; voltar atrás exige reinstalar o Windows.</li>
          {removesDefender ? (
            <li>O seu PC fica sem antivírus: o Windows Defender é removido, junto com o SmartScreen e a Central de Segurança. Até você instalar outro, o PC fica mais exposto.</li>
          ) : null}
          <li>
            A segurança por virtualização (Integridade de memória) é desligada pelo ReviOS{weakensCpu ? ', e também as proteções do processador contra Spectre e Meltdown' : ''}.
          </li>
          <li>Usa o ReviOS e o AME, programas de terceiros com código aberto, baixados do GitHub oficial. O Mago confere o hash de cada arquivo, mas quem assume o resultado é você.</li>
          <li>O computador vai reiniciar sozinho uma ou mais vezes. Salve o que estiver aberto e faça backup dos seus arquivos antes.</li>
        </ul>
      </section>

      {error ? (
        <Alert variant="danger">
          <span data-testid="extremo-error">{error}</span>
        </Alert>
      ) : null}

      <section className="xtreme-recipe" aria-labelledby="xtreme-recipe-title" data-testid="extremo-recipe">
        <h2 id="xtreme-recipe-title">Neste PC</h2>
        {!recipe ? (
          <p className="muted" role="status">
            Lendo o que já está aplicado…
          </p>
        ) : (
          <>
            <dl className="pc-facts">
              <div>
                <dt>Sistema ReviOS</dt>
                <dd>
                  {recipe.revios
                    ? `Versão ${recipe.revios.version}, ${recipe.revios.identical ? `com as ${REVIOS_OPTIONS.length} opções do Mago Tweaks` : `com ${recipe.revios.options} opções`}`
                    : 'Não aplicado'}
                </dd>
              </div>
              <div>
                <dt>Ajustes de registro</dt>
                <dd>
                  {recipe.tweaksApplied} de {recipe.tweaksTotal} valendo
                </dd>
              </div>
            </dl>
            {isAdmin && recipe.revios?.identical && recipe.missing.length === 0 ? (
              <Alert variant="ok">A receita Mago Tweaks está inteira neste PC. O Mago confere de novo toda vez que você abre esta tela.</Alert>
            ) : null}
            {missing.length > 0 && (recipe.revios || isAdmin) ? (
              <div className="xtreme-row">
                <Alert variant="warn">
                  {missing.length === 1 ? 'Um ajuste não está valendo' : `${missing.length} ajustes não estão valendo`}:{' '}
                  {missing.map((id) => EXTREME_TWEAKS.find((t) => t.id === id)?.label ?? id).join('; ')}. Atualizar o driver de vídeo ou o Windows pode desfazer ajustes.
                </Alert>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy || !confirmed}
                  title={confirmed ? undefined : 'Digite a frase de confirmação abaixo para liberar'}
                  onClick={() => void run(call('extreme:apply-tweaks', { tweakIds: missing, restorePoint, confirmPhrase: phrase, dryRun: false }))}
                  data-testid="extremo-reapply"
                >
                  {confirmed ? 'Reaplicar o que saiu' : 'Reaplicar o que saiu (digite a frase abaixo)'}
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      <section className="card" aria-labelledby="xtreme-plan-title" data-testid="extremo-plan">
        <h2 id="xtreme-plan-title">A receita para este PC</h2>
        {isAdmin ? (
          <Segmented<RecipeMode>
            id="xtreme-mode"
            label="Receita"
            value={mode}
            onChange={setMode}
            options={[
              { id: 'exact', label: 'Exata do Mago Tweaks' },
              { id: 'adapted', label: 'Adaptada a este PC' }
            ]}
          />
        ) : null}
        <p className="muted" data-testid="extremo-plan-text">
          {plan.mode === 'exact'
            ? 'A mesma seleção que o Mago Tweaks fez no PC do dono, item por item, inclusive tirar o antivírus e desligar o UAC. Só o administrador vê esta opção.'
            : 'O Mago leu este PC e marcou o que vale a pena nele. Fica de fora o que tira a segurança, esquenta a máquina ou quebra algo que você usa. Cada item diz por quê.'}
        </p>
        <ul className="xtreme-reqs" data-testid="extremo-reqs">
          {requirements.map((r) => (
            <li key={r.id} data-ok={String(r.ok)}>
              {r.ok === true ? <Pill tone="ok">ok</Pill> : r.ok === false ? <Pill tone="warn">resolver</Pill> : <Pill tone="muted">conferir</Pill>}
              <span>{r.text}</span>
            </li>
          ))}
        </ul>
        {facts && !buildOk ? (
          <Alert variant="warn">
            {buildName(facts.build)}: nenhum ReviOS conferido pelo Mago aceita esta versão. Os ajustes extras abaixo continuam disponíveis.
          </Alert>
        ) : null}
      </section>

      <section className="xtreme-gate card" aria-labelledby="xtreme-gate-title">
        <h2 id="xtreme-gate-title">Para liberar, digite a frase</h2>
        <p className="muted">
          Isto é um pedido explícito seu. Digite <strong>{EXTREME_CONFIRM_PHRASE}</strong> para liberar as ações abaixo.
        </p>
        <label className="xtreme-field">
          <span>Frase de confirmação</span>
          <input
            type="text"
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
            placeholder={EXTREME_CONFIRM_PHRASE}
            autoComplete="off"
            spellCheck={false}
            data-testid="extremo-phrase"
            aria-describedby="xtreme-gate-state"
          />
        </label>
        <p id="xtreme-gate-state" className="xtreme-gate-state" data-testid="extremo-gate-state">
          {confirmed ? <Pill tone="ok">Liberado</Pill> : <Pill tone="muted">Bloqueado</Pill>}{' '}
          {confirmed ? 'As ações abaixo estão liberadas.' : 'As ações que alteram o PC ficam bloqueadas até a frase bater.'}
        </p>
        <label className="xtreme-check">
          <input type="checkbox" checked={restorePoint} onChange={(e) => setRestorePoint(e.target.checked)} data-testid="extremo-restore" />
          <span>Criar um ponto de restauração do Windows antes dos ajustes reversíveis (recomendado).</span>
        </label>
      </section>

      <section className="card" aria-labelledby="xtreme-revios-title">
        <h2 id="xtreme-revios-title">1. Sistema ReviOS</h2>
        <p className="muted">
          {plan.playbook === '26.10'
            ? 'Este Windows precisa do ReviOS 26.10. O Mago baixa o código-fonte oficial do GitHub e monta o playbook do mesmo jeito que o projeto faz, com o hash de cada arquivo conferido.'
            : 'O Mago baixa o ReviOS 26.04 e o motor AME do GitHub oficial e confere o hash de cada arquivo.'}{' '}
          O computador vai reiniciar sozinho uma ou mais vezes.
          {state?.defenderPresent === false ? ' Este PC já parece estar com o ReviOS aplicado.' : ''}
        </p>

        <h3 className="xtreme-sub">Opções do ReviOS</h3>
        <ul className="xtreme-opts" data-testid="extremo-revios-options">
          {reviosItems.map((item) => {
            const opt = REVIOS_OPTIONS.find((o) => o.name === item.id);
            return (
              <li key={item.id} className="xtreme-opt" data-locked={String(item.locked)} data-testid="extremo-revios-option" data-id={item.id}>
                <label>
                  <input type="checkbox" checked={revios.has(item.id)} disabled={busy || item.locked} onChange={() => toggle(setRevios, item.id)} />
                  <span className="xtreme-opt-title">{item.label}</span>
                  {opt?.weakensSecurity ? <Pill tone="warn">reduz a segurança</Pill> : null}
                  {item.locked && plan.mode === 'adapted' ? <Pill tone="muted">só administrador</Pill> : null}
                </label>
                <span className="xtreme-opt-why muted">{item.reason}</span>
              </li>
            );
          })}
        </ul>

        <details className="xtreme-always" data-testid="extremo-always-removes">
          <summary>O ReviOS sempre remove estes {REVIOS_ALWAYS_REMOVES.length} apps, de todas as contas do Windows</summary>
          <p className="muted">
            Esta parte não tem escolha item a item. Se você usa algum deles, reinstale depois pela Microsoft Store, ou use a aba Apps do Windows, na Limpeza, em vez do
            Modo Extremo.
          </p>
          <ul>
            {REVIOS_ALWAYS_REMOVES.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </details>

        <div className="xtreme-downloads" data-testid="extremo-downloads">
          {(state?.downloads ?? []).map((d) => (
            <div className="xtreme-dl" key={d.id} data-state={d.status}>
              <span className="xtreme-dl-name">{d.label}</span>
              <span className="xtreme-dl-meta">
                {d.status === 'done' ? (
                  <Pill tone="ok">conferido</Pill>
                ) : d.status === 'downloading' ? (
                  `${bytes(d.bytes)} de ${bytes(d.totalBytes)}`
                ) : d.status === 'failed' ? (
                  <Pill tone="warn">falhou</Pill>
                ) : (
                  <span className="muted">{bytes(d.totalBytes)}</span>
                )}
              </span>
            </div>
          ))}
        </div>

        <div className="spaced xtreme-row">
          <button type="button" className="btn btn-secondary" disabled={busy || !buildOk} onClick={() => void run(call('extreme:download'))} data-testid="extremo-download">
            {downloadsDone ? 'Baixar de novo e conferir' : 'Baixar e conferir os arquivos'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || !confirmed || !downloadsDone || !buildOk}
            onClick={() => void run(call('extreme:prepare-revios', reviosInput))}
            data-testid="extremo-prepare"
          >
            Preparar o ReviOS
          </button>
        </div>

        <h3 className="xtreme-sub">As quatro chaves da Segurança do Windows</h3>
        <p className="muted">
          O AME só começa depois que você desliga estas quatro, à mão. A última, a Microsoft não deixa nenhum programa desligar.
          {removesDefender ? '' : ' Como o Mago mantém o antivírus, o ReviOS religa a proteção no fim.'}
        </p>
        <ul className="xtreme-toggles" data-testid="extremo-toggles">
          {(state?.toggles ?? []).map((t) => (
            <li key={t.id} data-on={t.on}>
              {t.on ? <Pill tone="warn">ligada</Pill> : <Pill tone="ok">desligada</Pill>}
              <span className="xtreme-toggle-label">{t.label}</span>
              <span className="xtreme-toggle-help muted">{TOGGLE_HELP[t.id]}</span>
            </li>
          ))}
        </ul>
        <div className="spaced xtreme-row">
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void run(call('extreme:refresh-toggles'))} data-testid="extremo-refresh">
            Reler as chaves
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !confirmed || !downloadsDone || togglesOn.length > 0 || !buildOk}
            onClick={() => void run(call('extreme:launch-revios', reviosInput))}
            data-testid="extremo-launch"
          >
            {togglesOn.length > 0 ? `Desligue ${togglesOn.length} chave(s) para liberar` : 'Aplicar o ReviOS e reiniciar'}
          </button>
        </div>
        <Alert variant="info">
          Depois dos reinícios, instale os drivers da placa de vídeo e do chipset, volte ao Mago e rode os ajustes extras abaixo. Num PC que já está com o ReviOS, esta
          etapa não muda nada.
        </Alert>
      </section>

      <section className="card" aria-labelledby="xtreme-tweaks-title">
        <h2 id="xtreme-tweaks-title">2. Ajustes extras e limpeza</h2>
        <p className="muted">Estes rodam agora, sem reiniciar. Os de registro têm desfazer; a limpeza, não.</p>
        <ul className="xtreme-list" data-testid="extremo-tweaks">
          {tweakItems.map((item) => {
            const t = EXTREME_TWEAKS.find((x) => x.id === item.id)!;
            const st = state?.tweaks.find((x) => x.id === t.id);
            const status = st?.status ?? 'pending';
            const label = TWEAK_STATUS_LABEL[status];
            return (
              <li className="xtreme-item" key={t.id} data-testid="extremo-tweak" data-id={t.id} data-status={status} data-locked={String(item.locked)}>
                <label className="xtreme-item-head">
                  <input
                    type="checkbox"
                    checked={tweaks.has(t.id)}
                    disabled={busy || item.locked}
                    onChange={() => toggle(setTweaks, t.id)}
                    data-testid="extremo-tweak-check"
                    data-id={t.id}
                  />
                  <span className="xtreme-item-title">{t.label}</span>
                  <Pill tone={RISK_LABEL[t.risk].tone}>{RISK_LABEL[t.risk].text}</Pill>
                  {item.locked && plan.mode === 'adapted' ? <Pill tone="muted">só administrador</Pill> : null}
                  <Pill tone={label.tone}>{label.text}</Pill>
                </label>
                <p className="xtreme-item-does">{t.does}</p>
                <p className="xtreme-item-why muted">{item.reason}</p>
                {st?.detail ? <p className="xtreme-item-detail" data-testid="extremo-tweak-detail">{st.detail}</p> : null}
                {st?.canRevert ? (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void run(call('extreme:revert-tweak', { tweakId: t.id }))} data-testid="extremo-revert" data-id={t.id}>
                    Desfazer este ajuste
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
        <div className="spaced xtreme-row">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy || tweaks.size === 0}
            onClick={() => void run(call('extreme:apply-tweaks', { tweakIds: [...tweaks], restorePoint, confirmPhrase: phrase, dryRun: true }))}
            data-testid="extremo-simulate"
          >
            Simular (não altera nada)
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !confirmed || tweaks.size === 0}
            onClick={() => void run(call('extreme:apply-tweaks', { tweakIds: [...tweaks], restorePoint, confirmPhrase: phrase, dryRun: false }))}
            data-testid="extremo-apply"
          >
            Aplicar os ajustes marcados
          </button>
        </div>
      </section>

      {state?.note ? (
        <p className="muted xtreme-note" role="status" data-testid="extremo-note">
          {state.note}
        </p>
      ) : null}
    </div>
  );
}
