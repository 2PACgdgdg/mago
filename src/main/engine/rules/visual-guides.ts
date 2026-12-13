import type { Goal, RecommendationItem } from '@shared/recommendations';
import { VISUAL_EFFECTS, VISUAL_EFFECT_IDS } from '@shared/visual-effects';
import { boolOf, ev, pass, unknown } from '../helpers';
import type { RuleDefinition } from '../types';
import { draft, NOT_MEASURED } from './draft';

/**
 * Etapa 3 da ampliação da otimização: efeitos visuais (que o Mago aplica, com desfazer) e o Game DVR (só orientação). A orientação
 * de apps em segundo plano está em work.ts (apps.background), e a de programas de inicialização já existia (startup.review).
 *
 * Nenhuma regra promete ganho: a Microsoft não quantifica nenhum destes ajustes, e o Mago não mede fluidez da interface.
 */
const GAMING: readonly Goal[] = ['gaming-fps', 'stutter', 'competitive'];

export const visualEffects: RuleDefinition = {
  id: 'visual.effects',
  title: 'Efeitos visuais do Windows',
  area: 'sistema',
  level: 'intermediate',
  goals: [...GAMING, 'general'],
  evaluate({ scan }) {
    const facts = scan.power.effects;
    const known = VISUAL_EFFECT_IDS.filter((id) => typeof facts[id].value === 'boolean');
    if (known.length === 0) return [{ kind: 'insufficient', reason: 'Não foi possível ler os efeitos visuais do Windows.' }];
    const on = VISUAL_EFFECT_IDS.filter((id) => facts[id].value === true);
    if (on.length === 0) {
      return [{ kind: 'ok', detail: `Os ${known.length === VISUAL_EFFECT_IDS.length ? 'seis' : known.length} efeitos visuais que o Mago sabe desligar já estão desligados.` }];
    }
    const labelOf = (id: string) => VISUAL_EFFECTS.find((e) => e.id === id)?.label ?? id;
    const items: RecommendationItem[] = VISUAL_EFFECT_IDS.map((id) => ({
      label: labelOf(id),
      detail: facts[id].value === true ? 'Ligado: o Mago desligaria' : facts[id].value === false ? 'Já está desligado' : 'Não foi possível ler: não seria tocado',
      protected: facts[id].value !== true
    }));
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'automatic',
          priority: 'low',
          title: `Desligar efeitos visuais do Windows (${on.length} de ${VISUAL_EFFECT_IDS.length} ligados)`,
          component: 'Windows: efeitos visuais',
          what: `Desligar, no seu usuário, ${on.length === 1 ? 'o efeito visual que está ligado' : 'os efeitos visuais que estão ligados'}: ${on.map(labelOf).join('; ')}. Cada um é lido e gravado pela função SystemParametersInfo (e pela estrutura ANIMATIONINFO, no caso de minimizar e restaurar). Os outros efeitos do Windows não são tocados.`,
          why: 'A Microsoft diz que os efeitos visuais do Windows 11 podem usar recursos do sistema e que ajustá-los pode melhorar a resposta, e indica a opção "Adjust for best performance" nas opções de desempenho. O Mago faz uma versão mais estreita: desliga só estes seis efeitos, um a um, e guarda o estado anterior de cada um.',
          benefit: `Em computadores atuais o ganho tende a ser pequeno, e a Microsoft não o quantifica. ${NOT_MEASURED}`,
          risks: 'A interface fica menos suave: menus, dicas e janelas aparecem e somem sem animação. A mudança vale para o seu usuário inteiro. Não pede administrador.',
          restart: 'no',
          reversible: 'yes',
          revert: 'O Mago guarda quais efeitos estavam ligados e os religa se você pedir. Você também pode ajustar os efeitos nas opções de desempenho do Windows.',
          evidence: VISUAL_EFFECT_IDS.map((id) => ev(labelOf(id), facts[id])),
          compat: [pass('Funções documentadas', 'A Microsoft documenta a leitura e a gravação de cada efeito em SystemParametersInfo e, para minimizar e restaurar, em ANIMATIONINFO.')],
          sources: ['msSystemParametersInfo', 'msAnimationInfo', 'msSystemInformation', 'msPerfTips'],
          items,
          caveats: [
            'A opção "Adjust for best performance" da Microsoft muda mais coisas do que estes seis efeitos. O Mago não a aplica: ela fica como alternativa manual, no passo a passo.',
            'Na análise, o Mago leu cinco efeitos pela classe SystemInformation do .NET, que consulta as mesmas funções, e a animação de minimizar e restaurar pelo valor que o Windows guarda no registro do seu usuário (MinAnimate). Na hora de executar, ele confere o valor vivo de cada um e pula o que já mudou.'
          ],
          measure: ['A sensação de resposta da interface (o Mago não a mede)'],
          action: { id: 'visual.reduce-effects', executable: false },
          manual: {
            summary: 'Alternativa da Microsoft: nas opções de desempenho do Windows, na aba de efeitos visuais, escolher a opção de melhor desempenho.',
            tutorialId: 'windows.visual-effects'
          }
        })
      }
    ];
  }
};

export const gamingGameDvr: RuleDefinition = {
  id: 'gaming.game-dvr',
  title: 'Captura em segundo plano (Game DVR)',
  area: 'sistema',
  level: 'intermediate',
  goals: GAMING,
  evaluate({ scan }) {
    const state = boolOf(scan.power.gameDvr);
    if (state === null) {
      return [{ kind: 'insufficient', reason: 'O Windows não registrou uma escolha para o Game DVR neste usuário. O padrão depende da versão do Windows, e o Mago não o afirma.' }];
    }
    if (state === false) return [{ kind: 'ok', detail: 'O Game DVR está desligado para o seu usuário (GameDVR_Enabled = 0).' }];
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'manual',
          priority: 'low',
          title: 'Conferir a captura em segundo plano (Game DVR)',
          component: 'Windows: Game DVR',
          what: 'Abrir a página "Game DVR" das Configurações do Windows e conferir se a gravação em segundo plano está desligada. O Mago só orienta: ele não altera essa opção.',
          why: 'O Game DVR é o recurso de gravação de jogos do Windows (a Microsoft o chama de Windows Game Recording and Broadcasting). O seu usuário tem o Game DVR ligado (GameDVR_Enabled = 1). Se você não grava clipes dos seus jogos, não há motivo para deixar a gravação rodando em segundo plano.',
          benefit: `Se você não usa a gravação, desligá-la evita que o Windows grave em segundo plano. A Microsoft não quantifica o efeito no desempenho e ele varia. ${NOT_MEASURED}`,
          risks: 'Se você usa a gravação dos últimos segundos de um jogo, ela deixa de estar disponível com a opção desligada.',
          restart: 'no',
          reversible: 'yes',
          revert: 'Ligue a mesma opção de novo, na mesma página.',
          evidence: [ev('Game DVR do seu usuário (GameDVR_Enabled)', scan.power.gameDvr)],
          compat: [
            unknown('Opção de gravação em segundo plano na sua versão do Windows', 'A Microsoft lista a página "Game DVR" nas Configurações; o nome das opções dentro dela pode variar com a versão do Windows.')
          ],
          sources: ['msLaunchSettings', 'msAllowGameDVR'],
          caveats: [
            'O valor lido (GameDVR_Enabled) é do registro do seu usuário e não está documentado: ele mostra se o Game DVR está ligado, não se a gravação em segundo plano está ligada.',
            'A política AllowGameDVR, da Microsoft, é do dispositivo e, segundo a própria Microsoft, só é aplicada no Windows 10 para desktop. Por isso o Mago não a usa, e o ajuste fica com você, pela página das Configurações.'
          ],
          measure: ['FPS médio, 1% low e tempo de quadro no mesmo jogo e na mesma cena, com a gravação ligada e desligada'],
          manual: {
            summary: 'Abra a página "Game DVR" das Configurações e desligue a gravação em segundo plano se você não a usa.',
            tutorialId: 'windows.game-dvr',
            settingsPage: 'game-dvr'
          }
        })
      }
    ];
  }
};
