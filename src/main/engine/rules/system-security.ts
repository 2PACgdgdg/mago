import type { RuleDefinition } from '../types';
import { boolOf, ev, isVerified, pass, show, stringOf, unknown, windowsBuild } from '../helpers';
import { draft, NOT_MEASURED } from './draft';

/** Windows 10 (build < 22000) depois do fim do suporte. */
export const winEol: RuleDefinition = {
  id: 'win.eol',
  title: 'Suporte do Windows',
  area: 'sistema',
  level: 'basic',
  goals: 'all',
  evaluate({ scan }) {
    const build = windowsBuild(scan);
    if (build === null || !isVerified(scan.os.build)) {
      return [{ kind: 'insufficient', reason: 'Não foi possível ler o número de build do Windows.' }];
    }
    if (build >= 22000) {
      return [
        {
          kind: 'ok',
          detail: `A Microsoft encerrou o suporte ao Windows 10 em 14/10/2025; este computador usa ${show(scan.os.name)} (build ${build}).`
        }
      ];
    }
    const tpm = stringOf(scan.security.tpm);
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'manual',
          priority: 'high',
          title: 'Sair do Windows 10, cujo suporte terminou',
          component: `${show(scan.os.name)} (build ${build})`,
          what: 'Migrar para o Windows 11, se o equipamento atender aos requisitos, ou se inscrever no programa de Atualizações de Segurança Estendidas (ESU) do Windows 10 para ganhar tempo.',
          why: 'A Microsoft encerrou o suporte ao Windows 10 em 14/10/2025: a Microsoft deixa de fornecer suporte técnico, atualizações de software e correções de segurança. Segundo a página, sem elas o PC fica mais exposto a vírus e malware.',
          benefit:
            'Voltar a receber atualizações de segurança. Não é uma otimização de desempenho e não deve ser apresentada como tal.',
          risks:
            'Atualizar o sistema altera o Windows inteiro: pode exigir drivers novos e reinstalação de programas, então faça backup antes. O ESU oferece só atualizações de segurança críticas e importantes (sem correções de outro tipo nem suporte técnico) e, segundo a Microsoft, vai até 12/10/2027.',
          restart: 'yes',
          reversible: 'partial',
          revert:
            'Faça um backup completo antes. A possibilidade de voltar ao Windows 10 depende do método de atualização usado.',
          requiresAdmin: true,
          evidence: [ev('Sistema', scan.os.name), ev('Build do Windows', scan.os.build), ev('TPM', scan.security.tpm)],
          compat: [
            tpm === 'TPM 2.0' ? pass('TPM 2.0', 'O Windows reporta TPM 2.0.') : unknown('TPM 2.0', 'Não foi possível confirmar a versão do TPM (a leitura exige administrador).'),
            boolOf(scan.board.secureBoot) === true
              ? pass('UEFI com Secure Boot', 'O Windows reporta Secure Boot ativo.')
              : boolOf(scan.board.secureBoot) === false
                ? unknown('UEFI com Secure Boot', 'Secure Boot está desativado; o requisito é ser "capaz" de usá-lo, o que a análise não verifica.')
                : unknown('UEFI com Secure Boot', 'Não foi possível ler o estado do Secure Boot.'),
            unknown('Processador na lista de compatíveis', 'A Microsoft publica uma lista de processadores compatíveis que precisa ser conferida por modelo.')
          ],
          sources: ['msWin10Eol', 'msWin10Esu', 'msWin11Requirements'],
          caveats: ['A compatibilidade com o Windows 11 não foi confirmada: confira com o aplicativo PC Health Check da Microsoft ou com o fabricante do equipamento.'],
          manual: { summary: 'Verificar a compatibilidade e escolher entre atualizar para o Windows 11 ou usar o ESU.', tutorialId: 'windows.upgrade-or-esu', settingsPage: 'windows-update' }
        })
      }
    ];
  }
};

/** Modo de Jogo desativado. */
export const winGameMode: RuleDefinition = {
  id: 'win.gamemode',
  title: 'Modo de Jogo do Windows',
  area: 'sistema',
  level: 'intermediate',
  goals: ['gaming-fps', 'stutter', 'competitive'],
  evaluate({ scan }) {
    const state = boolOf(scan.power.gameMode);
    if (state === true) return [{ kind: 'ok', detail: 'O Modo de Jogo está ativado, como a Microsoft recomenda para jogos.' }];
    if (state === null) {
      return [
        {
          kind: 'ok',
          detail:
            'Não há escolha registrada para o Modo de Jogo, então vale o padrão do Windows, que segundo a Microsoft é ativado.'
        }
      ];
    }
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'automatic',
          priority: 'medium',
          title: 'Ativar o Modo de Jogo do Windows',
          component: 'Configuração do Windows: Modo de Jogo',
          what: 'Ativar o Modo de Jogo para o seu usuário: gravar AutoGameModeEnabled = 1 em HKCU\\Software\\Microsoft\\GameBar, a chave que a Microsoft documenta para a opção Jogos > Modo de Jogo (Configurações > Jogos > Modo de Jogo). Só o seu usuário é afetado.',
          why: 'A Microsoft orienta conferir que o Modo de Jogo está ativado para obter o melhor desempenho em jogos, e informa que ele deve estar ativado por padrão. Aqui ele aparece desativado.',
          benefit: `A Microsoft recomenda a configuração para jogos, mas não quantifica o efeito, que varia por jogo. ${NOT_MEASURED}`,
          risks: 'Nenhum risco relevante conhecido: é uma configuração normal do Windows, e o efeito depende do jogo. Não pede administrador e não mexe em mais nada além desse valor.',
          restart: 'no',
          reversible: 'yes',
          revert: 'O Mago guarda o valor anterior (desativado) e o restaura se você pedir. Você também pode desligar o Modo de Jogo no mesmo lugar das Configurações.',
          evidence: [ev('Modo de Jogo', scan.power.gameMode)],
          compat: [pass('Windows com a página de Jogos nas Configurações', 'Windows 10 e 11 têm o Modo de Jogo.'), pass('Valor documentado pela Microsoft', 'A chave AutoGameModeEnabled consta na referência de configurações do Windows 11, associada à opção Jogos > Modo de Jogo.')],
          sources: ['msGameMode', 'msSettingsRefWin11'],
          caveats: ['O Mago confere o valor gravado no Windows, não o efeito nos jogos. Jogos já abertos podem precisar ser reabertos para usar o Modo de Jogo.'],
          measure: ['FPS médio e 1% low no mesmo jogo e na mesma cena', 'tempo de quadro'],
          action: { id: 'gaming.enable-game-mode', executable: false },
          manual: { summary: 'Se preferir fazer à mão: ligar o Modo de Jogo nas Configurações do Windows.', tutorialId: 'windows.game-mode', settingsPage: 'game-mode' }
        })
      }
    ];
  }
};

/** UAC desativado. */
export const secUacOff: RuleDefinition = {
  id: 'sec.uac-off',
  title: 'Controle de Conta de Usuário (UAC)',
  area: 'seguranca',
  level: 'basic',
  goals: 'all',
  evaluate({ scan }) {
    const uac = boolOf(scan.security.uac);
    if (uac === null) return [{ kind: 'insufficient', reason: 'Não foi possível ler o estado do UAC.' }];
    if (uac) return [{ kind: 'ok', detail: 'O Controle de Conta de Usuário (UAC) está ativado.' }];
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'manual',
          priority: 'medium',
          title: 'Reativar o Controle de Conta de Usuário (UAC)',
          component: 'Segurança do Windows: UAC',
          what: 'Reativar o UAC pelas configurações do Controle de Conta de Usuário.',
          why: 'O UAC está desativado (EnableLUA = 0). Segundo a Microsoft, ele existe para que programas rodem com direitos de usuário comum e só ganhem privilégios de administrador depois de uma confirmação sua; com ele desligado, essa confirmação deixa de existir.',
          benefit: 'Mais segurança. Não melhora desempenho, então não conta como otimização.',
          risks: 'Voltam os avisos de confirmação ao abrir programas que pedem administrador, e alguns programas antigos podem se comportar de outra forma. A página da Microsoft sobre o nível de aviso não informa se é preciso reiniciar: se o Windows pedir, reinicie.',
          restart: 'depends',
          reversible: 'yes',
          revert: 'Volte o controle deslizante ao nível anterior, no mesmo lugar (reinicie se o Windows pedir).',
          requiresAdmin: true,
          evidence: [ev('UAC (EnableLUA)', scan.security.uac)],
          compat: [pass('Windows com UAC', 'O UAC existe em todas as edições atuais do Windows.')],
          sources: ['msUac', 'msUacSettings'],
          caveats: ['Muitas instalações personalizadas do Windows desligam o UAC de propósito; a decisão é sua.'],
          manual: { summary: 'Reativar o UAC pelo Painel de Controle (reiniciar só se o Windows pedir).', tutorialId: 'windows.uac' }
        })
      }
    ];
  }
};

/** Firewall desativado em algum perfil. */
export const secFirewallOff: RuleDefinition = {
  id: 'sec.firewall-off',
  title: 'Firewall do Windows',
  area: 'seguranca',
  level: 'basic',
  goals: 'all',
  evaluate({ scan }) {
    const state = boolOf(scan.security.firewall);
    if (state === null) return [{ kind: 'insufficient', reason: 'Não foi possível consultar o Firewall do Windows.' }];
    if (state) return [{ kind: 'ok', detail: 'O Firewall do Windows está ativo nos perfis de rede (domínio, privado e público).' }];
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'manual',
          priority: 'high',
          title: 'Reativar o Firewall do Windows',
          component: 'Segurança do Windows: Firewall',
          what: 'Ativar o Firewall do Windows (Microsoft Defender Firewall) nos perfis em que está desligado, pelo aplicativo Segurança do Windows.',
          why: 'Há ao menos um perfil de rede com o firewall desativado. A Microsoft orienta manter o Firewall do Windows em execução e avisa que desligá-lo pode deixar o dispositivo mais vulnerável a acesso não autorizado.',
          benefit: 'Mais segurança de rede. Não melhora desempenho.',
          risks: 'Programas que aceitam conexões podem passar a pedir permissão. Se houver um firewall de terceiros, mantenha só um ativo para evitar conflitos de regras.',
          restart: 'no',
          reversible: 'yes',
          revert: 'Desative o firewall no mesmo lugar.',
          evidence: [ev('Firewall (todos os perfis)', scan.security.firewall)],
          compat: [pass('Windows com Firewall', 'O Firewall do Windows faz parte de todas as edições atuais.')],
          sources: ['msFirewall'],
          manual: { summary: 'Ligar o firewall nos perfis desativados.', tutorialId: 'windows.firewall', settingsPage: 'windows-security' }
        })
      }
    ];
  }
};

/** Proteção antivírus: o Defender desligado é normal se há outro antivírus registrado. */
export const secAntivirus: RuleDefinition = {
  id: 'sec.antivirus',
  title: 'Proteção antivírus',
  area: 'seguranca',
  level: 'basic',
  goals: 'all',
  evaluate({ scan }) {
    const names = scan.security.antivirusNames;
    const defender = boolOf(scan.security.defender);
    const queried = scan.security.antivirus.value !== null;

    if (names.length > 0) {
      return [{ kind: 'ok', detail: `Há antivírus registrado no Windows: ${names.join(', ')}. O Mago não verifica se ele está atualizado.` }];
    }
    if (!queried && defender === null) {
      return [
        {
          kind: 'insufficient',
          reason: 'Não foi possível consultar o Centro de Segurança nem o Microsoft Defender, então não dá para afirmar se há proteção antivírus.'
        }
      ];
    }
    if (defender === true) return [{ kind: 'ok', detail: 'O Microsoft Defender Antivírus está ativo.' }];
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'manual',
          priority: 'high',
          title: 'Nenhuma proteção antivírus ativa foi encontrada',
          component: 'Segurança do Windows: antivírus',
          what: 'Ativar a proteção em tempo real do Microsoft Defender Antivírus (aplicativo Segurança do Windows) ou instalar um antivírus de sua confiança.',
          why: 'Nenhum antivírus aparece registrado no Windows e o Defender não consta como ativo. Segundo a Microsoft, enquanto a proteção em tempo real está desligada, os arquivos que você abre ou baixa não são verificados contra ameaças.',
          benefit: 'Mais segurança. Não melhora desempenho.',
          risks: 'O antivírus consome algum processamento durante verificações. Nunca mantenha dois antivírus de tempo real ao mesmo tempo.',
          restart: 'no',
          reversible: 'yes',
          revert: 'Desative a proteção no mesmo lugar.',
          evidence: [ev('Antivírus registrados', scan.security.antivirus), ev('Microsoft Defender', scan.security.defender)],
          compat: [pass('Windows com o aplicativo Segurança do Windows', 'Faz parte do Windows 10 e 11.')],
          sources: ['msWindowsSecurity'],
          manual: { summary: 'Ligar a proteção em tempo real do Defender.', tutorialId: 'windows.defender', settingsPage: 'windows-security' }
        })
      }
    ];
  }
};

/** Desativar a integridade de memória (HVCI): explicitamente NÃO recomendado. */
export const noRecHvci: RuleDefinition = {
  id: 'norec.hvci',
  title: 'Integridade de memória (HVCI)',
  area: 'seguranca',
  level: 'advanced',
  goals: ['gaming-fps', 'competitive', 'stutter'],
  evaluate({ scan }) {
    if (boolOf(scan.security.hvci) !== true) return [];
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'not-recommended',
          priority: 'medium',
          title: 'Desativar a Integridade de memória (HVCI) para ganhar desempenho',
          component: 'Segurança do Windows: Integridade de memória',
          what: 'Não desativar a Integridade de memória.',
          why: 'É um recurso de segurança baseado em virtualização (VBS) que, segundo a Microsoft, oferece proteções mais fortes contra malware que tenta explorar o núcleo (kernel) do Windows. O possível ganho em jogos varia e não foi medido neste computador, enquanto desativar o recurso reduz a proteção do sistema. A própria Microsoft avisa que alguns aplicativos e drivers podem ser incompatíveis com ele.',
          benefit: 'Nenhum ganho é afirmado: o efeito sobre jogos depende do hardware e dos drivers e não foi medido aqui.',
          risks: 'Menos proteção contra malware que tenta explorar o núcleo do Windows; alguns computadores têm a opção bloqueada por política ou pelo fabricante.',
          restart: 'yes',
          reversible: 'yes',
          revert: 'Se já tiver desativado por conta própria, reative em Segurança do Windows e reinicie.',
          evidence: [ev('Integridade de memória (HVCI)', scan.security.hvci), ev('Segurança baseada em virtualização', scan.security.vbs)],
          sources: ['msMemoryIntegrity'],
          caveats: ['Se você tem um problema concreto de compatibilidade (um driver que não carrega, por exemplo), o caminho certo é atualizar ou substituir o driver, e não desligar o recurso.']
        })
      }
    ];
  }
};

