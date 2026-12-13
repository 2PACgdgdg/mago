import { Alert, Pill } from '../components/ui';
import { formatDateTime } from '../lib/format';
import type { NetworkView } from './useNetwork';

const OUTCOME: Record<'ok' | 'error' | 'blocked', string> = { ok: 'Respondeu', error: 'Falhou', blocked: 'Recusada pelo Mago' };

/** O registro das consultas que o Mago fez nesta sessão: a prova de a que endereços ele se conectou e de que ferramentas acionou. */
export function NetworkLog({ view }: { view: NetworkView }) {
  return (
    <div className="net-log" data-testid="network-log">
      {view.log.length === 0 ? (
        <p className="muted" data-testid="network-log-empty">
          Nenhuma consulta nesta sessão: o Mago ainda não se conectou a nenhum endereço nem acionou nenhuma ferramenta.
        </p>
      ) : (
        <ul>
          {view.log.map((e, i) => (
            <li key={`${e.at}-${i}`} data-outcome={e.outcome} data-kind={e.kind}>
              <span>
                {formatDateTime(e.at)} · {e.kind === 'tool' ? 'ferramenta da Microsoft' : 'endereço oficial'}
              </span>
              <code>{e.url}</code>
              <span>
                {OUTCOME[e.outcome]}
                {e.status !== null ? ` (${e.status})` : ''}
                {e.bytes !== null ? ` · ${Math.max(1, Math.round(e.bytes / 1024))} KB` : ''}
                {e.error ? ` · ${e.error}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A chave da leitura das fontes oficiais de notas (Fase 9), com tudo o que a pessoa precisa saber antes de ligar. Desligada por
 * padrão: enquanto está desligada, o Mago não faz nenhuma conexão.
 */
export function NetworkConsent({ view }: { view: NetworkView }) {
  const { state } = view;
  if (!state) return null;
  const details = (
    <>
      <h4>Endereços a que o Mago pode se conectar (e mais nenhum)</h4>
      <ul className="net-allowed" data-testid="network-allowed">
        {state.allowed.map((a) => (
          <li key={`${a.host}${a.path}`}>
            <code>
              https://{a.host}
              {a.path}
            </code>
            <span>{a.purpose}</span>
          </li>
        ))}
      </ul>
      <h4>O que é enviado e o que fica guardado</h4>
      <ul className="net-facts">
        <li>
          <strong>Nenhum dado seu é enviado:</strong> nada da sua conta, do seu computador, dos seus jogos ou do seu perfil. Cada consulta é um pedido comum de leitura
          ao endereço oficial, sem cookies nem credenciais.
        </li>
        <li>
          O servidor da fonte vê o endereço de IP da sua internet (como em qualquer site que você abre) e o nome do programa com a versão (“Mago/…”).
        </li>
        <li>
          Fica guardado neste computador, só para a sua conta: o título, a data, as primeiras linhas e o endereço de cada publicação (dados públicos). Dá para apagar na
          aba de notas, e some com a conta.
        </li>
        <li>O Mago confere a sua permissão antes de cada consulta, só segue redirecionamentos que levem a um destes endereços e descarta respostas grandes ou que não sejam JSON.</li>
      </ul>
    </>
  );
  return (
    <section className="card net-consent" data-testid="network-consent" data-enabled={String(state.enabled)}>
      <header>
        <h3>Consulta à internet: notas dos jogos</h3>
        <Pill tone={state.enabled ? 'accent' : 'muted'}>
          <span data-testid="network-status">{state.enabled ? 'Ligada' : 'Desligada'}</span>
        </Pill>
      </header>

      {state.enabled ? (
        <p>
          Ligada desde {formatDateTime(state.since)}. O Mago só se conecta aos endereços listados abaixo, quando você abre a aba de notas. Desligar aqui faz qualquer
          consulta seguinte ser recusada.
        </p>
      ) : (
        <p>
          <strong>Hoje o Mago não faz nenhuma conexão.</strong> Se você ligar esta chave, ele passa a ler as publicações oficiais dos jogos, e só isso. Ela vem desligada
          e só você a liga.
        </p>
      )}

      {state.enabled ? (
        <details className="net-details" data-testid="network-details">
          <summary>Ver os endereços permitidos e o que é enviado</summary>
          {details}
        </details>
      ) : (
        details
      )}

      {view.error ? <Alert variant="danger">{view.error}</Alert> : null}
      <div className="net-actions">
        {state.enabled ? (
          <button type="button" className="btn btn-secondary" onClick={() => void view.set({ enabled: false })} disabled={view.busy} data-testid="network-disable">
            Desligar a consulta à internet
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={() => void view.set({ enabled: true })} disabled={view.busy} data-testid="network-enable">
            Permitir consultas às fontes oficiais
          </button>
        )}
      </div>
    </section>
  );
}

/**
 * A permissão SEPARADA para o Mago acionar o winget e o Windows Update (Fase 10), só para consultar versões. Quem se conecta, nesse caso,
 * é a ferramenta da Microsoft, não o Mago. Desligada por padrão.
 */
export function ToolsConsent({ view }: { view: NetworkView }) {
  const { state } = view;
  if (!state) return null;
  const { tools } = state;
  const details = (
    <>
      <h4>O que o Mago aciona (e mais nada)</h4>
      <ul className="net-allowed" data-testid="tools-list">
        {tools.tools.map((t) => (
          <li key={t.id} data-tool={t.id}>
            <strong>{t.name}</strong>
            <code>{t.command}</code>
            <span>{t.whatItDoes}</span>
            <span>{t.contacts}</span>
          </li>
        ))}
      </ul>
      <h4>O que o Mago faz e não faz</h4>
      <ul className="net-facts">
        <li>
          O Mago nunca desinstala nem aceita termos por você. Na consulta ele só lê o resultado e mostra. Ele só instala algo quando você clica em &ldquo;Atualizar
          tudo&rdquo; (programas, pelo winget) e confirma a lista; as atualizações do Windows e os drivers continuam com você, pelo Windows Update ou pela página do fabricante.
        </li>
        <li>
          O conteúdo dos pedidos que essas ferramentas fazem à Microsoft é definido por elas e pelo Windows, e o Mago não o controla nem o vê. O Mago não envia nada por conta própria.
        </li>
        <li>
          O resultado das verificações (inclusive a lista de programas instalados) fica só na memória e some ao sair da conta ou fechar o app. Só o resultado da última
          &ldquo;Atualizar tudo&rdquo; (programas, versões e o que o winget escreveu) é guardado na sua conta, para você consultar depois; ele entra na exportação e some com a conta.
        </li>
        <li>O Mago confere a sua permissão antes de cada chamada, e desligá-la interrompe uma verificação em andamento.</li>
      </ul>
    </>
  );
  return (
    <section className="card net-consent" data-testid="tools-consent" data-enabled={String(tools.enabled)}>
      <header>
        <h3>Ferramentas da Microsoft: programas e Windows Update</h3>
        <Pill tone={tools.enabled ? 'accent' : 'muted'}>
          <span data-testid="tools-status">{tools.enabled ? 'Ligada' : 'Desligada'}</span>
        </Pill>
      </header>

      {tools.enabled ? (
        <p>
          Ligada desde {formatDateTime(tools.since)}. O Mago só aciona essas ferramentas quando você clica: em verificar (só consulta versões) ou em &ldquo;Atualizar tudo&rdquo;, que
          mostra a lista e só instala depois da sua confirmação.
        </p>
      ) : (
        <p>
          Hoje o Mago não aciona nenhuma ferramenta. Para saber quais programas e quais atualizações do Windows têm versão mais nova, ele precisa pedir isso ao winget e
          ao Windows Update, que se conectam à Microsoft. Esta chave é separada da das notas dos jogos, vem desligada e só você a liga.
        </p>
      )}

      {tools.enabled ? (
        <details className="net-details" data-testid="tools-details">
          <summary>Ver o que o Mago aciona e o que ele não faz</summary>
          {details}
        </details>
      ) : (
        details
      )}

      {view.error ? <Alert variant="danger">{view.error}</Alert> : null}
      <div className="net-actions">
        {tools.enabled ? (
          <button type="button" className="btn btn-secondary" onClick={() => void view.set({ tools: false })} disabled={view.busy} data-testid="tools-disable">
            Desligar o acesso às ferramentas da Microsoft
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={() => void view.set({ tools: true })} disabled={view.busy} data-testid="tools-enable">
            Permitir que o Mago acione o winget e o Windows Update para consultar
          </button>
        )}
      </div>
    </section>
  );
}
