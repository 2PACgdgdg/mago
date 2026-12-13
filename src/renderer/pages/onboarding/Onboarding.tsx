import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { GAME_BY_ID, PURPOSE_GOAL, purposeOf } from '@shared/games';
import { GameChoices } from '../../components/GameChoices';
import { Icon, type IconName } from '../../components/Icon';
import { Alert, Logo } from '../../components/ui';
import { usePrefs } from '../../engine/hooks';
import { useOnboarding } from '../../onboarding/OnboardingContext';

interface Slide {
  id: string;
  icon: IconName;
  title: string;
  text: string;
  points: string[];
}

/** O que o Mago faz, em seis passos. O texto repete só o que o app realmente faz hoje. */
const SLIDES: readonly Slide[] = [
  {
    id: 'hardware',
    icon: 'componentes',
    title: 'Conheça o seu PC',
    text: 'O Mago lê a placa-mãe, o processador, as placas de vídeo, a memória, os discos e o Windows, e mostra cada componente identificado.',
    points: ['Cada dado vem com um selo: verificado, estimado ou indisponível.', 'A leitura é feita no seu computador e não altera nada.']
  },
  {
    id: 'diagnostic',
    icon: 'diagnostico',
    title: 'Veja o que merece atenção',
    text: 'O diagnóstico aponta estados do Windows e do hardware que merecem uma olhada, como um driver antigo ou um recurso de segurança desativado.',
    points: ['Mostra também os programas que iniciam com o Windows e os que mais usam processador e memória.', 'As recomendações vêm na etapa seguinte.']
  },
  {
    id: 'recommendations',
    icon: 'recomendacoes',
    title: 'Recomendações para a sua configuração',
    text: 'Cada recomendação considera o seu hardware, o seu perfil de uso e o jogo escolhido. Ela explica o que muda, por quê, o benefício esperado, os riscos, se precisa reiniciar e como desfazer.',
    points: ['O Mago avisa quando algo não se aplica ao seu PC.', 'Ele não promete ganho de desempenho: só afirma o que consegue medir.']
  },
  {
    id: 'levels',
    icon: 'niveis',
    title: 'Planos Básico, Intermediário e Avançado',
    text: 'Os planos se somam. O Básico traz ajustes de baixo risco. O Intermediário inclui o plano de energia, os recursos para jogos e o perfil de memória. O Avançado acrescenta ajustes de GPU por fabricante e uma área separada de overclock e undervolt.',
    points: ['O nível diz até onde ir, e o perfil diz o que faz sentido para você.', 'Overclock e undervolt nunca são aplicados automaticamente.']
  },
  {
    id: 'automatic',
    icon: 'execucao',
    title: 'Ajustes automáticos e manuais',
    text: 'Cada ajuste automático tem um botão ▶. Ao apertá-lo, o Mago lê o Windows de novo, mostra o que vai mudar e só aplica depois da sua confirmação; em seguida confere com uma nova leitura e permite desfazer. Nos manuais, como mudanças na BIOS ou no Windows, você mesmo faz, com um passo a passo e a página oficial em que cada passo se apoia; quando o Windows tem a página certa, o ▶ abre ela.',
    points: ['Ações que apagam arquivos pedem uma confirmação própria.', 'Quando você pede, o Mago cria um ponto de restauração antes de aplicar.']
  },
  {
    id: 'care',
    icon: 'cuidados',
    title: 'Cuide do PC depois dos ajustes',
    text: 'A aba Cuidados com o PC reúne boas práticas para manter o computador estável, os tipos de programa que pedem cautela e os que costumam não fazer diferença.',
    points: ['Cada orientação diz por que importa e de onde vem.', 'Nada ali altera o seu computador.']
  }
];

const GAME_STEP = SLIDES.length;

/**
 * Apresentação do primeiro acesso: seis passos sobre o que o Mago faz e, depois, a escolha do jogo das recomendações. Aparece uma
 * vez por conta (o processo principal guarda quando foi concluída) e pode ser pulada. Na revisão (a partir das Configurações) só
 * mostra os seis passos e não mexe em nada do que foi salvo.
 */
export function Onboarding() {
  const navigate = useNavigate();
  const location = useLocation();
  const replay = (location.state as { replay?: boolean } | null)?.replay === true;
  const ob = useOnboarding();
  const { prefs, loaded, saving, error, save } = usePrefs();
  const [step, setStep] = useState(0);
  const [skippedIntro, setSkippedIntro] = useState(false);
  const [busy, setBusy] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const total = replay ? SLIDES.length : SLIDES.length + 1;
  const last = step === total - 1;
  const onGameStep = !replay && step === GAME_STEP;
  const slide = step < SLIDES.length ? SLIDES[step] : undefined;
  const game = prefs.game !== null && purposeOf(prefs.goal) === 'gaming' ? GAME_BY_ID[prefs.game] : null;

  // O foco acompanha o título da etapa (leitor de tela e teclado), e as setas trocam de etapa nos passos de texto.
  useEffect(() => {
    heading.current?.focus();
  }, [step]);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (step >= SLIDES.length) return; // na escolha do jogo, as setas pertencem à lista
      if (event.key === 'ArrowRight' && step < total - 1) setStep((s) => s + 1);
      if (event.key === 'ArrowLeft' && step > 0) setStep((s) => s - 1);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, total]);

  if (ob.status === 'loading') return <div className="boot" role="status" aria-label="Carregando…" />;
  if (ob.done && !replay && !busy) return <Navigate to="/app" replace />;

  async function conclude(skipped: boolean) {
    if (replay) {
      navigate('/app', { replace: true });
      return;
    }
    setBusy(true);
    setFinishError(null);
    const saved = await ob.finish(skipped);
    if (saved) navigate('/app', { replace: true });
    else {
      setBusy(false);
      setFinishError('Não foi possível guardar que você concluiu a apresentação. Tente de novo.');
    }
  }

  function skipIntro() {
    if (replay) {
      navigate('/app', { replace: true });
      return;
    }
    setSkippedIntro(true);
    setStep(GAME_STEP);
  }

  return (
    <div className="onb" data-testid="onboarding" data-step={step} data-game={onGameStep}>
      <header className="onb-top">
        <Logo size={19} />
        <button type="button" className="btn btn-ghost btn-sm" onClick={onGameStep ? () => void conclude(true) : skipIntro} disabled={busy} data-testid="onb-skip">
          {replay ? 'Fechar a apresentação' : onGameStep ? 'Escolher o jogo depois' : 'Pular a apresentação'}
        </button>
      </header>

      <main className="onb-stage">
        <div className="onb-visual" aria-hidden="true">
          <span className="onb-ring onb-ring-1" />
          <span className="onb-ring onb-ring-2" />
          <span className="onb-seal">
            <Icon name={onGameStep ? 'jogos' : (slide?.icon ?? 'jogos')} className="onb-icon" />
          </span>
        </div>

        <section className="onb-content" key={step} aria-live="polite">
          <p className="onb-count" data-testid="onb-count">
            {replay ? 'Apresentação' : 'Primeiro acesso'} · etapa {step + 1} de {total}
          </p>
          {slide ? (
            <>
              <h1 ref={heading} tabIndex={-1} data-testid="onb-title">
                {slide.title}
              </h1>
              <p className="onb-text">{slide.text}</p>
              <ul className="onb-points">
                {slide.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <h1 ref={heading} tabIndex={-1} data-testid="onb-title">
                Qual jogo você quer priorizar?
              </h1>
              <p className="onb-text">
                As recomendações passam a considerar os requisitos, as tecnologias oficiais e a prioridade de cada jogo: menor latência, fluidez ou qualidade visual. Você pode trocar depois, em Configurações.
              </p>
              {error ? <Alert variant="danger">{error}</Alert> : null}
              <div className="onb-games" data-testid="onb-games">
                <GameChoices
                  value={game ? prefs.game : null}
                  onChange={(id) => void save({ goal: PURPOSE_GOAL.gaming, game: id })}
                  name="onboarding-game"
                  disabled={!loaded}
                />
              </div>
              {game ? (
                <Alert variant="ok">
                  <span data-testid="onb-chosen">
                    Escolhido: {game.name}. As recomendações já consideram esse jogo{saving ? ' (salvando…)' : ''}.
                  </span>
                </Alert>
              ) : (
                <p className="muted">Usa o PC para trabalho ou uso geral? Escolha o jogo depois e ajuste o perfil em Perfil e nível.</p>
              )}
              {skippedIntro ? <p className="muted">Você pulou os passos anteriores. Eles ficam disponíveis em Configurações, em "Apresentação inicial".</p> : null}
            </>
          )}
          {finishError ? <Alert variant="danger">{finishError}</Alert> : null}
        </section>
      </main>

      <footer className="onb-bottom">
        <ol className="onb-dots" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <li key={i} data-state={i === step ? 'current' : i < step ? 'done' : 'todo'} />
          ))}
        </ol>
        <div className="onb-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || busy} data-testid="onb-back">
            Voltar
          </button>
          {last ? (
            <button type="button" className="btn btn-primary btn-lg" onClick={() => void conclude(replay ? false : skippedIntro || game === null)} disabled={busy || (onGameStep && !loaded)} data-testid="onb-finish">
              {busy ? 'Salvando…' : onGameStep ? (game ? 'Concluir e abrir o painel' : 'Escolher depois e abrir o painel') : 'Concluir'}
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-lg" onClick={() => setStep((s) => s + 1)} data-testid="onb-next">
              Continuar
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
