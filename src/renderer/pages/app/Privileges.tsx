import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AdminStatus } from '@shared/admin';
import type { Result } from '@shared/result';
import { EXTREME_TWEAKS, REVIOS_OPTIONS } from '@shared/extreme';
import { ADMIN_ONLY } from '@shared/extreme-recipe';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { call } from '../../lib/api';
import { formatDateTime } from '../../lib/format';

/** Avisa o menu lateral que o acesso mudou (ele mostra ou esconde esta aba). */
export const ADMIN_CHANGED_EVENT = 'mago:admin';

/** O que cada privilégio do administrador faz, em uma frase (os nomes vêm do catálogo do Modo Extremo). */
const WHAT: Record<string, string> = {
  'disable-defender': 'No ReviOS, remove o Windows Defender. Os outros PCs mantêm o antivírus.',
  'gpu-lock-pstate': 'Deixa a placa NVIDIA sempre no clock máximo, mesmo parada.',
  'cpu-mitigations-off': 'Desliga as proteções do processador contra Spectre e Meltdown.',
  'uac-off': 'Desliga o aviso "Deseja permitir que este app faça alterações?".'
};

function adminOnlyItems(): Array<{ id: string; label: string; what: string }> {
  return [...ADMIN_ONLY].map((id) => ({
    id,
    label: REVIOS_OPTIONS.find((o) => o.name === id)?.label ?? EXTREME_TWEAKS.find((t) => t.id === id)?.label ?? id,
    what: WHAT[id] ?? ''
  }));
}

/** O que toda conta tem (inclusive a do administrador). */
const EVERYONE: readonly string[] = [
  'Análise do PC, recomendações e otimização com simulação, ponto de restauração e desfazer.',
  'Modo Jogo, Limpeza, Atualizações, Ajustes de vídeo e Monitoramento.',
  'Modo Extremo com a receita adaptada a este PC.',
  'Instalação limpa: o Mago baixa o Rufus e a ISO oficial e confere cada arquivo.'
];

/**
 * Privilégios: o que a conta pode fazer neste PC. O administrador vê tudo o que só ele tem (a receita exata do Mago Tweaks e os
 * ajustes que o Mago não aplica em outros PCs) e liga ou desliga o acesso.
 */
export function Privileges() {
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void call('admin:status').then((r) => {
      if (alive && r.ok) setStatus(r.data);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function change(next: Promise<Result<AdminStatus>>) {
    setError(null);
    const r = await next;
    if (!r.ok) return setError(r.error.message);
    setStatus(r.data);
    window.dispatchEvent(new Event(ADMIN_CHANGED_EVENT));
  }

  const active = status?.active === true;

  return (
    <div className="page" data-testid="privileges-page" data-active={String(active)}>
      <PageHeader title="Privilégios" subtitle="O que a sua conta pode fazer neste PC." />
      {error ? <Alert variant="danger">{error}</Alert> : null}

      {!status ? (
        <p className="muted" role="status">
          Lendo…
        </p>
      ) : !status.configured ? (
        <section className="card">
          <p>Esta versão do Mago não tem acesso de administrador. Todas as funções abaixo estão liberadas para você.</p>
        </section>
      ) : (
        <section className="card" data-testid="privileges-status">
          <p className="priv-head">
            {active ? <Pill tone="ok">Administrador</Pill> : <Pill tone="muted">Conta comum</Pill>}{' '}
            {active
              ? status.via === 'owner'
                ? 'Esta é a conta do dono: a primeira criada neste PC com o seu instalador pessoal. Ela tem todos os privilégios, sem senha.'
                : `Liberada com o usuário e a senha de administrador${status.since ? ` em ${formatDateTime(status.since)}` : ''}.`
              : status.owner
                ? 'Você desligou o acesso de administrador desta conta. Ligue de novo quando quiser.'
                : 'Esta conta ainda não é administradora. Libere em Configurações, com o usuário e a senha de administrador.'}
          </p>
          <div className="row">
            {active ? (
              <button type="button" className="btn btn-ghost" onClick={() => void change(call('admin:lock'))} data-testid="privileges-off">
                Desligar o acesso de administrador
              </button>
            ) : status.owner ? (
              <button type="button" className="btn btn-secondary" onClick={() => void change(call('admin:owner-on'))} data-testid="privileges-on">
                Ligar o acesso de administrador
              </button>
            ) : (
              <Link className="btn btn-secondary" to="/app/configuracoes">
                Ir para Configurações
              </Link>
            )}
          </div>
        </section>
      )}

      <section className="card" aria-labelledby="priv-admin">
        <h2 id="priv-admin">Só o administrador</h2>
        <ul className="priv-list" data-testid="privileges-admin-list">
          <li data-on={String(active)}>
            <span className="priv-name">Receita exata do Mago Tweaks</span>
            {active ? <Pill tone="ok">liberado</Pill> : <Pill tone="muted">bloqueado</Pill>}
            <span className="priv-what muted">No Modo Extremo, aplica a mesma seleção que foi feita no PC do dono, item por item.</span>
          </li>
          {adminOnlyItems().map((p) => (
            <li key={p.id} data-on={String(active)}>
              <span className="priv-name">{p.label}</span>
              {active ? <Pill tone="ok">liberado</Pill> : <Pill tone="muted">bloqueado</Pill>}
              <span className="priv-what muted">{p.what}</span>
            </li>
          ))}
          <li data-on={String(active)}>
            <span className="priv-name">Mudar qualquer item da receita adaptada</span>
            {active ? <Pill tone="ok">liberado</Pill> : <Pill tone="muted">bloqueado</Pill>}
            <span className="priv-what muted">Para as outras contas, os itens acima ficam travados na receita adaptada.</span>
          </li>
        </ul>
        {active ? (
          <div className="row">
            <Link className="btn btn-secondary" to="/app/extremo">
              Abrir o Modo Extremo
            </Link>
          </div>
        ) : null}
      </section>

      <section className="card" aria-labelledby="priv-all">
        <h2 id="priv-all">Toda conta tem</h2>
        <ul className="priv-list">
          {EVERYONE.map((e) => (
            <li key={e} data-on="true">
              <span className="priv-what">{e}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
