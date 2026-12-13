/**
 * A aba "Input lag" (ampliação da otimização, etapa 2): quais regras ela mostra, na ordem, e uma frase sobre o que cada uma é.
 * A aba só usa o que o motor de regras já decide (o plano): ela não cria recomendações próprias.
 */

export interface InputLagItem {
  /** Regra do motor de recomendações que decide o estado deste item. */
  ruleId: string;
  title: string;
  /** O que é, em uma frase, sem prometer nada. */
  blurb: string;
}

export const INPUT_LAG_ITEMS: readonly InputLagItem[] = [
  {
    ruleId: 'win.gamemode',
    title: 'Modo de Jogo do Windows',
    blurb: 'Opção do Windows para jogos. O Mago liga só o valor que a Microsoft documenta, no seu usuário.'
  },
  {
    ruleId: 'input.mouse-acceleration',
    title: 'Aceleração do mouse',
    blurb: 'Com ela ligada, o ponteiro anda mais do que a sua mão em movimentos rápidos. Desligada, o movimento do ponteiro acompanha o da mão.'
  },
  {
    ruleId: 'input.usb-selective-suspend',
    title: 'Suspensão seletiva de USB',
    blurb: 'O Windows pode pôr portas USB ociosas em baixo consumo. Desligar essa economia na tomada evita isso; o efeito na latência é incerto.'
  },
  {
    ruleId: 'input.hags',
    title: 'Agendamento de GPU por hardware (HAGS)',
    blurb: 'Opção que passa parte do agendamento da GPU para a própria placa. O resultado varia de computador para computador: você testa.'
  },
  {
    ruleId: 'input.fullscreen-optimizations',
    title: 'Otimizações de tela cheia',
    blurb: 'Opção por jogo, nas propriedades do executável. Só vale testar se um jogo em tela cheia tiver queda de desempenho ou input lag.'
  }
];

/** Texto fixo do topo da aba: o ganho depende da máquina e não é prometido. */
export const INPUT_LAG_HONESTY =
  'O ganho depende do seu computador, do mouse e do jogo, e pode ser nenhum. O Mago não mede latência de entrada, então não promete redução: ele aplica só o que consegue conferir por uma nova leitura do Windows e tudo tem desfazer.';
