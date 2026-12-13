import { Link } from 'react-router-dom';
import { BRAND } from '@shared/brand';
import { FEATURES, PHASES } from '@shared/features';
import { DATA_INVENTORY } from '@shared/privacy';
import { Logo, Pill } from '../components/ui';
import { REVIEWS } from '../data/reviews';

function scrollTo(id: string) {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById(id)?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
}

/** Pula a barra de cima e leva o foco para o conteúdo (um link "#id" quebraria a rota, que também usa o "#"). */
function skipToContent() {
  document.getElementById('conteudo')?.focus();
}

const DIFFERENTIALS: ReadonlyArray<{ title: string; text: string }> = [
  {
    title: 'Sob medida para o seu hardware',
    text: 'Regras próprias para Intel e AMD, NVIDIA e Radeon, avaliando o conjunto CPU, GPU, RAM e placa-mãe, e não cada peça isolada.'
  },
  {
    title: 'Selo de confiança em cada dado',
    text: 'Tudo o que o app mostra é marcado como verificado, estimado ou indisponível. Se não dá para confirmar a compatibilidade, ele avisa e não mexe.'
  },
  {
    title: 'Cada alteração é explicada',
    text: 'O que muda, por quê, o benefício esperado, os riscos, se precisa reiniciar e como desfazer. Você aprova ou recusa item por item.'
  },
  {
    title: 'Reversível sempre que possível',
    text: 'Ponto de restauração e backup das configurações antes de alterar. Quando não for possível, o app explica a limitação.'
  },
  {
    title: 'Guias de BIOS/UEFI e Windows',
    text: 'O que não dá para automatizar vira um passo a passo para a sua placa-mãe e a sua edição do Windows, sem você precisar pesquisar em outro site.'
  },
  {
    title: 'Resultados medidos',
    text: 'Métricas antes e depois quando for possível medir. Sem evidência, o app não promete ganho de desempenho.'
  }
];

const STEPS: ReadonlyArray<{ title: string; text: string }> = [
  {
    title: 'Analisar',
    text: 'Lê placa-mãe, CPU, GPU, RAM, armazenamento, Windows, drivers e inicialização, sem alterar nada.'
  },
  {
    title: 'Recomendar',
    text: 'Separa em automáticas, manuais (com tutorial) e não recomendadas, cada uma ligada ao componente que a motivou.'
  },
  {
    title: 'Você decide',
    text: 'Aprova item por item. Ações críticas sempre pedem confirmação própria, mesmo dentro de um lote aprovado.'
  },
  {
    title: 'Medir',
    text: 'Compara antes e depois em condições semelhantes e registra tudo no histórico, com opção de restaurar.'
  }
];

const LEVELS: ReadonlyArray<{ name: string; tag: string; text: string[] }> = [
  {
    name: 'Básica',
    tag: 'Máxima segurança',
    text: [
      'Programas de inicialização e arquivos temporários',
      'Ajustes seguros do Windows',
      'Verificação de atualizações e drivers',
      'Nunca desativa recursos essenciais nem a segurança'
    ]
  },
  {
    name: 'Intermediária',
    tag: 'Mais profunda',
    text: [
      'Tudo da Básica',
      'Plano de energia e estado máximo do processador, aplicados só com a sua aprovação',
      'Jogos: Modo de Jogo, Reflex (NVIDIA), Anti-Lag (Radeon) e Resizable BAR, explicados',
      'Perfil de memória (XMP ou EXPO) e microcódigo dos Intel de 13ª/14ª geração'
    ]
  },
  {
    name: 'Avançada',
    tag: 'Controle avançado',
    text: [
      'Tudo da Intermediária',
      'Ajustes de GPU por fabricante, explicados',
      'Overclock e undervolt numa área separada: só avaliação de compatibilidade e avisos oficiais, nunca automáticos e sem sugerir valores',
      'O Mago avisa quando algo não é recomendado para o seu hardware'
    ]
  }
];

const LIMITS = [
  'Não altera a BIOS/UEFI sozinho: ele ensina o passo a passo e, quando o Windows expõe o valor, confere o resultado.',
  'Não faz overclock nem undervolt automaticamente. Essas opções ficam separadas e exigem autorização específica.',
  'Não promete ganho de FPS ou de velocidade sem medir. O resultado varia conforme jogo, driver, hardware e uso.',
  'Não desativa recursos de segurança do Windows sem justificativa técnica sólida.',
  'Não envia informações do seu computador para servidores. As consultas à internet são opcionais e vêm desligadas: notas oficiais dos jogos e versões de programas e do Windows (pelo winget e pelo Windows Update).'
];

const NAV: ReadonlyArray<[string, string]> = [
  ['como-funciona', 'Como funciona'],
  ['diferenciais', 'Diferenciais'],
  ['niveis', 'Níveis'],
  ['privacidade', 'Privacidade'],
  ['avaliacoes', 'Avaliações']
];

export function Landing() {
  const activeData = DATA_INVENTORY.filter((d) => d.active);

  return (
    <div className="landing">
      <button type="button" className="skip-link" onClick={skipToContent}>
        Pular para o conteúdo
      </button>
      <header className="l-nav">
        <div className="l-wrap l-nav-inner">
          <Logo />
          <nav className="l-links" aria-label="Seções">
            {NAV.map(([id, label]) => (
              <button key={id} type="button" onClick={() => scrollTo(id)}>
                {label}
              </button>
            ))}
          </nav>
          <div className="l-actions">
            <Link className="btn btn-ghost btn-sm" to="/entrar">
              Entrar
            </Link>
            <Link className="btn btn-primary btn-sm" to="/cadastro">
              Criar conta
            </Link>
          </div>
        </div>
      </header>

      <main id="conteudo" tabIndex={-1}>
        <section className="l-hero">
          <div className="l-wrap">
            <h1>Um mago que conhece o seu PC antes de lançar qualquer feitiço.</h1>
            <div className="l-hero-body">
              <div className="l-hero-copy">
                <p className="l-lead">
                  {BRAND.name} analisa o seu hardware e o Windows, explica cada ajuste e só propõe o que faz sentido para a sua
                  configuração. Nada é aplicado sem a sua aprovação, e o que for possível desfazer, você desfaz.
                </p>
                <div className="l-cta">
                  <Link className="btn btn-primary btn-lg" to="/cadastro">
                    Criar conta
                  </Link>
                  <button className="btn btn-secondary btn-lg" type="button" onClick={() => scrollTo('estado')}>
                    Ver o que já funciona
                  </button>
                </div>
                <ul className="l-chips">
                  <li>Dados só no seu PC</li>
                  <li>Cada alteração explicada</li>
                  <li>Sem overclock automático</li>
                </ul>
              </div>

              <section className="l-seal" aria-labelledby="seal-title">
                <h2 id="seal-title">Cada dado vem com um selo</h2>
                <ul className="l-seal-rows">
                  <li>
                    <Pill tone="ok">Verificado</Pill>
                    <p>Lido direto do Windows ou de uma ferramenta oficial no seu computador.</p>
                  </li>
                  <li>
                    <Pill tone="warn">Estimado</Pill>
                    <p>Deduzido de outros dados. O app diz que é uma estimativa e por quê.</p>
                  </li>
                  <li>
                    <Pill tone="muted">Indisponível</Pill>
                    <p>Não foi possível obter. O app informa a limitação e evita alterações arriscadas.</p>
                  </li>
                </ul>
                <p className="l-seal-foot">
                  Antes de você aprovar, cada alteração mostra o que muda, por que é recomendada, o benefício esperado, os riscos,
                  se precisa reiniciar e como desfazer.
                </p>
              </section>
            </div>
          </div>
        </section>

        <section className="l-section l-compare" id="problema">
          <div className="l-wrap">
            <h2>Cada PC pede ajustes diferentes</h2>
            <p className="l-sub">
              Intel e AMD, NVIDIA e Radeon, cada geração e cada modelo têm opções próprias. O {BRAND.name} começa pelo seu
              computador:
            </p>
            <ul className="l-claims">
              <li>Lê o hardware primeiro e só propõe o que é compatível com ele.</li>
              <li>Usa regras diferentes por fabricante, geração e modelo.</li>
              <li>Mede antes e depois; sem evidência, não afirma ganho.</li>
              <li>Justifica cada alteração e mostra como desfazer.</li>
            </ul>
          </div>
        </section>

        <section className="l-section l-alt" id="como-funciona">
          <div className="l-wrap">
            <h2>Como funciona</h2>
            <ol className="l-steps">
              {STEPS.map((s) => (
                <li key={s.title}>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="l-section" id="diferenciais">
          <div className="l-wrap">
            <h2>Diferenciais</h2>
            <div className="l-rows">
              {DIFFERENTIALS.map((d) => (
                <article className="l-row" key={d.title}>
                  <h3>{d.title}</h3>
                  <p>{d.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="l-section l-alt" id="niveis">
          <div className="l-wrap">
            <h2>Três níveis de otimização</h2>
            <p className="l-sub">
              Você escolhe até onde ir. O nível Avançado não significa fazer tudo: o app continua dizendo quando uma alteração
              não é recomendada para o seu hardware.
            </p>
            <div className="l-levels">
              {LEVELS.map((level, i) => (
                <article className="l-level" data-depth={i + 1} key={level.name}>
                  <h3>{level.name}</h3>
                  <p className="l-level-tag">{level.tag}</p>
                  <ul>
                    {level.text.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="l-section" id="privacidade">
          <div className="l-wrap l-two">
            <div>
              <h2>Privacidade e confiança</h2>
              <p className="l-sub">
                A conta é local e não há telemetria. Por padrão o app não acessa a internet; só se você ligar as consultas
                opcionais, ele lê publicações oficiais de jogos e aciona o winget e o Windows Update para ver versões. Ele não
                baixa nem instala atualizações do Windows nem drivers; programas só são atualizados pelo winget se você clicar
                em &ldquo;Atualizar tudo&rdquo; e confirmar a lista. Senhas são protegidas com scrypt e sal próprio, e o código
                de recuperação é guardado só como hash.
              </p>
            </div>
            <div>
              <h3 className="l-h3">O que o {BRAND.name} não faz</h3>
              <ul className="l-limits">
                {LIMITS.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          </div>
          <div className="l-wrap l-stored">
            <h3 className="l-h3">O que ele guarda hoje</h3>
            <ul className="l-data">
              {activeData.map((d) => (
                <li key={d.id}>
                  <strong>{d.label}</strong>
                  <span>{d.purpose}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="l-section l-alt" id="avaliacoes">
          <div className="l-wrap">
            <h2>Avaliações de usuários</h2>
            {REVIEWS.length === 0 ? (
              <p className="reviews-empty">
                Ainda não há avaliações. O {BRAND.name} é um projeto novo e não publica depoimentos nem números de usuários que
                não existam. Quando chegarem avaliações reais, elas aparecerão aqui.
              </p>
            ) : (
              <div className="reviews">
                {REVIEWS.map((r) => (
                  <figure key={r.id}>
                    <blockquote>{r.text}</blockquote>
                    <figcaption>
                      {r.author} · nota {r.rating} de 5
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="l-section" id="estado">
          <div className="l-wrap">
            <h2>O que o {BRAND.name} faz hoje</h2>
            <p className="l-sub">
              Esta é a lista de recursos do aplicativo, a mesma que ele usa por dentro. Foi testado no Windows&nbsp;11 (64 bits),
              com processador AMD e placa de vídeo NVIDIA. Outras combinações seguem as mesmas regras, mas não foram testadas em
              um computador real.
            </p>
            <ul className="l-status">
              {FEATURES.map((f) => (
                <li key={f.id}>
                  <strong>{f.title}</strong>
                  <span>{f.description}</span>
                  {f.status === 'available' ? null : (
                    <Pill tone="muted">
                      Fase {f.phase}: {PHASES[f.phase]}
                    </Pill>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="l-final">
          <div className="l-wrap">
            <h2>Comece criando a sua conta local</h2>
            <p>Leva um minuto e nada do que você informa sai deste computador.</p>
            <Link className="btn btn-primary btn-lg" to="/cadastro">
              Criar conta
            </Link>
          </div>
        </section>
      </main>

      <footer className="l-footer">
        <div className="l-wrap">
          <p>
            {BRAND.name} está na versão&nbsp;0.1. Alterações no sistema e no hardware envolvem riscos; por isso o app explica cada
            uma e pede a sua aprovação.
          </p>
          <div className="l-footer-name" aria-hidden="true" translate="no">
            {BRAND.name}
          </div>
        </div>
      </footer>
    </div>
  );
}
