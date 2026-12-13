import type { Goal } from '@shared/recommendations';
import { boolOf, ev, pass, show, unknown } from '../helpers';
import type { RuleDefinition } from '../types';
import { draft } from './draft';

/**
 * Input lag (ampliação da otimização, etapa 2). Quatro regras para quem joga: duas se aplicam sozinhas (aceleração do mouse e
 * suspensão seletiva de USB, na tomada) e duas só orientam (HAGS e otimizações de tela cheia), porque a Microsoft só documenta a
 * opção pela interface. O Modo de Jogo continua sendo a regra `win.gamemode`, que a aba Input lag também mostra.
 *
 * O texto é honesto de propósito: nenhuma destas páginas oficiais afirma que o ajuste reduz a latência de entrada, e o Mago não
 * mede latência de entrada. Por isso nenhuma regra promete ganho.
 */

/** Só nos perfis de jogos: o Trabalho e o Uso geral nunca recebem estas regras. */
const GAMING: readonly Goal[] = ['gaming-fps', 'stutter', 'competitive'];

const NO_LATENCY_CLAIM = 'O Mago não mede sensação nem latência de entrada, então não afirma nenhum ganho.';

export const inputMouseAcceleration: RuleDefinition = {
  id: 'input.mouse-acceleration',
  title: 'Aceleração do mouse',
  area: 'input',
  level: 'intermediate',
  goals: GAMING,
  evaluate({ scan }) {
    const fact = scan.power.mouseAccelerationLevel;
    const level = typeof fact.value === 'number' ? fact.value : null;
    if (level === null) return [{ kind: 'insufficient', reason: 'Não foi possível ler o nível de aceleração do mouse.' }];
    if (level === 0) return [{ kind: 'ok', detail: 'A aceleração do mouse já está desligada (nível 0).' }];
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'automatic',
          priority: 'low',
          title: 'Desligar a aceleração do mouse',
          component: 'Mouse: aceleração do ponteiro',
          what: `Desligar a aceleração do ponteiro no seu usuário: trocar o nível de aceleração do mouse de ${level} para 0 pela função SystemParametersInfo (SPI_SETMOUSE). Os dois limiares e a velocidade do ponteiro não mudam. Na tela de propriedades do mouse, o Windows em português chama essa opção de "Aprimorar precisão do ponteiro".`,
          why: 'A Microsoft documenta que, com a aceleração ligada (nível diferente de zero), o sistema dobra a distância de um movimento do mouse quando ela passa do primeiro limiar, e no nível 2 pode multiplicá-la por até quatro. Com o nível 0, o mesmo movimento da mão dá o mesmo deslocamento do ponteiro, qualquer que seja a velocidade do movimento. É uma preferência de uso: o Mago não afirma que ela melhora o seu desempenho.',
          benefit: `Não é uma otimização de FPS e não reduz a latência do hardware: muda como o movimento da mão vira movimento do ponteiro. O efeito é de sensação e varia de pessoa para pessoa e de jogo para jogo. ${NO_LATENCY_CLAIM}`,
          risks: 'O ponteiro passa a andar menos em movimentos rápidos, e pode levar alguns dias para você se acostumar. A mudança vale para o seu usuário inteiro, também fora dos jogos. Não pede administrador.',
          restart: 'no',
          reversible: 'yes',
          revert: 'O Mago guarda os três valores do mouse (os dois limiares e o nível) e os restaura se você pedir. Você também pode ligar a opção de novo nas propriedades do mouse.',
          evidence: [ev('Nível de aceleração do mouse', fact)],
          compat: [pass('Função documentada para ler e mudar o valor', 'A Microsoft documenta SPI_GETMOUSE e SPI_SETMOUSE: um vetor de três inteiros com os dois limiares e a aceleração.')],
          sources: ['msSystemParametersInfo', 'msMouseEvent', 'msRawInput'],
          caveats: [
            'O Mago leu o valor guardado no seu usuário. Na hora de executar, ele confere o valor vivo pela função documentada e pula a alteração se ele já mudou.',
            'Observação do Mago, que não vem de uma página oficial lida: jogos que leem o mouse direto pela entrada bruta (a Microsoft descreve essa API em outra página) podem não depender desta configuração. O Mago não sabe quais dos seus jogos fazem isso.',
            'O nome "Aprimorar precisão do ponteiro" é o da interface do Windows em português. As páginas lidas descrevem a função pelo nível de aceleração e não citam esse nome.'
          ],
          measure: ['A sensação de mira no mesmo jogo e no mesmo mapa, por alguns dias (o Mago não mede latência de entrada)'],
          action: { id: 'input.disable-mouse-acceleration', executable: false },
          manual: {
            summary:
              'Se preferir fazer à mão: abra as configurações do Mouse e, nas opções adicionais do mouse, desmarque a opção de precisão do ponteiro. O nome exato e o caminho dependem da versão do Windows, e o Mago não os confirmou em página oficial.',
            tutorialId: null,
            settingsPage: 'mouse'
          }
        })
      }
    ];
  }
};

export const inputUsbSelectiveSuspend: RuleDefinition = {
  id: 'input.usb-selective-suspend',
  title: 'Suspensão seletiva de USB (na tomada)',
  area: 'input',
  level: 'advanced',
  goals: GAMING,
  evaluate({ scan }) {
    const fact = scan.power.usbSelectiveSuspendAC;
    const value = typeof fact.value === 'number' ? fact.value : null;
    if (value === null) return [{ kind: 'insufficient', reason: 'Não foi possível ler a suspensão seletiva de USB do plano de energia ativo.' }];
    if (value === 0) return [{ kind: 'ok', detail: 'A suspensão seletiva de USB já está desativada na tomada, no plano ativo.' }];
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'automatic',
          priority: 'low',
          title: 'Desligar a suspensão seletiva de USB (na tomada)',
          component: 'Energia: suspensão seletiva de USB',
          what: 'Desativar a suspensão seletiva de USB na tomada, no plano de energia ativo: powercfg /setacvalueindex <plano> 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0 e powercfg /setactive <plano>. É o comando que a Microsoft publica, e só o valor da tomada muda; o da bateria não.',
          why: 'A suspensão seletiva deixa o Windows pôr dispositivos USB ociosos em baixo consumo. A página da Microsoft que traz este comando trata de outro problema (dispositivos USB sem resposta ou desconectados depois de um Teams Rooms suspender e acordar) e não diz que o ajuste reduz a latência de entrada. O Mago só usa o comando e os identificadores dela.',
          benefit: `Incerto: nenhuma página oficial lida afirma ganho de latência para jogos. ${NO_LATENCY_CLAIM}`,
          risks: 'Dispositivos USB deixam de entrar em baixo consumo na tomada, o que pode gastar um pouco mais de energia. Pede administrador (o Mago trata o powercfg como exigindo administrador). Em notebook, nada muda na bateria.',
          restart: 'no',
          reversible: 'yes',
          revert: 'O Mago guarda o valor anterior (ativada) e o restaura se você pedir. Você também pode ligar de novo nas opções avançadas do plano de energia.',
          requiresAdmin: true,
          evidence: [ev('Suspensão seletiva de USB (na tomada)', fact), ev('Plano de energia ativo', scan.power.planName)],
          compat: [
            pass('Comando documentado pela Microsoft', 'A página do Teams Rooms publica o powercfg /SETACVALUEINDEX com estes dois identificadores e o valor 0.'),
            unknown('Efeito em jogos', 'Nenhuma página oficial lida afirma que o ajuste reduz a latência de entrada em jogos.')
          ],
          sources: ['msUsbSelectiveSuspend', 'msPowercfg'],
          caveats: [
            'A única página oficial que traz o comando é sobre o Microsoft Teams Rooms, não sobre jogos em um PC comum. É uma fonte estreita, e o Mago diz isso em vez de estender a conclusão.',
            'O valor mostrado é o da tomada do plano ativo; planos personalizados (de fabricante ou de ferramenta) podem trazer o seu próprio valor, e o ajuste vale só para o plano ativo.'
          ],
          measure: ['Responsividade do mouse e do teclado USB no mesmo jogo, ao acordar do repouso (o Mago não mede latência de entrada)'],
          action: { id: 'input.disable-usb-selective-suspend', executable: false },
          manual: {
            summary:
              'Se preferir fazer à mão, nas opções avançadas do plano de energia do Painel de Controle: na configuração "USB selective suspend setting", coloque "Plugged in" em "Disabled". O caminho completo está na página da Microsoft citada.',
            tutorialId: null
          }
        })
      }
    ];
  }
};

export const inputHags: RuleDefinition = {
  id: 'input.hags',
  title: 'Agendamento de GPU por hardware (HAGS)',
  area: 'input',
  level: 'advanced',
  goals: GAMING,
  evaluate({ scan }) {
    const gpu = scan.gpus.find((g) => g.kind.value === 'dedicada') ?? null;
    if (gpu === null) return [];
    const state = boolOf(scan.power.hags);
    const next = state === true ? 'desligado' : 'ligado';
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'manual',
          priority: 'low',
          title: state === null ? 'Conferir o agendamento de GPU por hardware (HAGS)' : `Testar o agendamento de GPU por hardware (HAGS) ${next}`,
          component: `Placa de vídeo: ${show(gpu.name)}`,
          what: `Testar o agendamento de GPU acelerado por hardware ${state === null ? 'nos dois estados' : next} pela página de configurações gráficas do Windows. O Mago só orienta: ele não altera essa opção.`,
          why: 'A Microsoft explica que o agendamento feito pela CPU tem limites de custo e de latência até a GPU, e que o HAGS passa parte desse trabalho a um processador dedicado da própria placa. Ela também diz que, para a maioria das pessoas, a mudança é transparente. Como o resultado varia de computador para computador, o Mago propõe um teste seu, e não liga nem desliga sozinho.',
          benefit: `Varia de computador para computador e de jogo para jogo, e pode não mudar nada. ${NO_LATENCY_CLAIM}`,
          risks: 'Depende da placa e do driver: a Microsoft cita GPUs recentes com um driver WDDM 2.7 ou mais novo. Ela também descreve a troca do agendador como uma mudança grande no modelo de drivers. Se aparecerem travamentos ou erros de vídeo, volte a opção ao estado anterior.',
          restart: 'depends',
          reversible: 'yes',
          revert: 'Volte a opção ao estado anterior na mesma página. Reinicie o computador se o Windows pedir.',
          evidence: [ev('Agendamento de GPU acelerado por hardware', scan.power.hags), ev('Placa de vídeo', gpu.name), ev('Versão do driver', gpu.driverVersion)],
          compat: [
            unknown(
              'GPU e driver compatíveis com o HAGS',
              'A Microsoft diz que depende da GPU e de um driver WDDM 2.7 ou mais novo. Se a opção aparece na página de configurações gráficas do Windows, o computador a suporta.'
            )
          ],
          sources: ['msHagsBlog'],
          caveats: [
            'O texto da Microsoft é de 2020 e descreve a chegada do recurso ao Windows 10, como opção desligada por padrão naquela versão. O padrão das versões atuais pode ser outro, e o Mago não o afirma.',
            'O estado mostrado vem do registro do Windows (HwSchMode). Sem um valor registrado, o estado efetivo depende do driver e da GPU, e o Mago diz "indisponível".'
          ],
          measure: ['FPS médio, 1% low e tempo de quadro no mesmo jogo e na mesma cena, com a opção ligada e desligada'],
          manual: {
            summary: 'Abra a página de configurações gráficas, procure a opção de agendamento de GPU acelerado por hardware e teste os dois estados com o mesmo jogo e a mesma cena.',
            tutorialId: 'windows.hags',
            settingsPage: 'graphics'
          }
        })
      }
    ];
  }
};

export const inputFullscreenOptimizations: RuleDefinition = {
  id: 'input.fullscreen-optimizations',
  title: 'Otimizações de tela cheia',
  area: 'input',
  level: 'advanced',
  goals: GAMING,
  evaluate({ scan }) {
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'manual',
          priority: 'low',
          title: 'Desligar as otimizações de tela cheia de um jogo com queda de desempenho ou input lag',
          component: `Windows: otimizações de tela cheia (${show(scan.os.name)})`,
          what: 'Se um jogo em tela cheia tiver queda de desempenho ou input lag, desligar as otimizações de tela cheia só para o executável dele: botão direito no .exe, Propriedades, aba Compatibilidade e a opção que desativa as otimizações de tela cheia.',
          why: 'A Microsoft explica que as otimizações de tela cheia rodam um jogo em tela cheia exclusiva num formato otimizado de janela sem borda, com o mesmo visual e, segundo ela, desempenho igual ao da tela cheia exclusiva para quase todos os usuários, com alt-tab, vários monitores e overlays mais rápidos. Para quem tem queda de desempenho ou input lag, ela mesma indica desligar a opção, jogo a jogo.',
          benefit: `Só ajuda se o seu jogo tiver o problema: a Microsoft diz que, para quase todos, o desempenho é igual. ${NO_LATENCY_CLAIM}`,
          risks: 'Você perde as vantagens que a Microsoft descreve (alternar de janela e usar overlays mais rápido) naquele jogo. A opção vale só para aquele executável.',
          restart: 'no',
          reversible: 'yes',
          revert: 'Desmarque a mesma opção, nas mesmas propriedades do executável.',
          evidence: [ev('Sistema operacional', scan.os.name), ev('Versão do Windows', scan.os.displayVersion)],
          compat: [unknown('O jogo usa tela cheia exclusiva', 'O Mago não sabe qual modo de exibição cada jogo usa; a opção só faz sentido para um jogo em tela cheia.')],
          sources: ['msFullscreenOptimizations'],
          caveats: [
            'Esta recomendação não nasce de um dado lido no seu computador: é uma orientação para quem já notou o problema em um jogo. Por isso o Mago só orienta.',
            'A Microsoft só documenta a opção por jogo, nas propriedades do executável. O Mago não grava essa marca por conta própria: ela fica no registro de um jeito que a Microsoft não documenta.'
          ],
          measure: ['FPS médio, 1% low e a sensação de resposta no mesmo jogo e na mesma cena, com a opção ligada e desligada'],
          manual: {
            summary: 'No Explorador de Arquivos, clique com o botão direito no executável do jogo, abra as Propriedades, aba Compatibilidade, e marque a opção que desativa as otimizações de tela cheia.',
            tutorialId: 'windows.fullscreen-optimizations'
          }
        })
      }
    ];
  }
};
