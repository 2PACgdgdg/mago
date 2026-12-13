import type { CareContent, CareItem } from '@shared/care';
import { sourcesFor, type SourceId } from '../engine/sources';

/**
 * Conteúdo da aba "Cuidados com o PC". Regras: nada de nome de programa de terceiros (não há como conferir cada um); toda frase
 * atribuída a uma página oficial está entre as frases que `npm run check-sources` procura na página; o que não vem de página oficial
 * vai em `mago`, dito como observação do Mago. Ferramentas só são classificadas pelo que fazem, nunca por pertencerem a uma categoria.
 */
const item = (
  id: string,
  title: string,
  why: string,
  actionLabel: string,
  action: string | null,
  mago: string | null,
  sources: SourceId[],
  link: CareItem['link'] = null
): CareItem => ({ id, title, why, action, actionLabel, mago, sources: sourcesFor(...sources), link });

const DO = 'O que fazer';
const WHEN = 'Quando pode fazer sentido';

export function careContent(): CareContent {
  return {
    categories: [
      {
        id: 'practices',
        title: 'Boas práticas depois dos ajustes',
        intro: 'Um ajuste de desempenho só vale se o computador continuar estável. Estes cuidados ajudam a manter o que você configurou e a perceber cedo quando algo muda.',
        items: [
          item(
            'updates',
            'Atualize o Windows e os drivers, sem pressa',
            'A Microsoft diz que as atualizações do Windows costumam trazer correções e melhorias de desempenho. Os drivers de vídeo vêm do fabricante: NVIDIA, AMD e Intel publicam páginas próprias, com busca por modelo ou detecção automática.',
            DO,
            'Na página Atualizações, o Mago mostra o que o Windows e o winget têm pendente. Antes de trocar o driver de vídeo, anote a versão instalada e leia as notas da versão. Se o computador está estável e você não precisa de nada novo, não há pressa em instalar a versão do dia do lançamento.',
            'O Windows permite voltar a um driver anterior pelas propriedades do dispositivo, na aba Driver, e o botão só aparece quando existe uma versão anterior. Isso não vem de uma página oficial lida pelo Mago.',
            ['msPerfTips', 'nvidiaDrivers', 'amdDrivers', 'intelDrivers'],
            { to: '/app/atualizacoes', label: 'Ver o que tem atualização' }
          ),
          item(
            'temperatures',
            'Acompanhe as temperaturas em jogos e em tarefas pesadas',
            'A Intel explica que o processador reduz a potência quando passa da temperatura prevista e que desliga sozinho, para evitar danos permanentes, se não consegue se manter em uma temperatura segura. Ela também diz que, em cargas longas, é possível o processador trabalhar perto do limite.',
            DO,
            'Compare a temperatura com o limite do seu modelo, que fica na página de especificações do fabricante: a Intel publica no ARK, e a NVIDIA lista a temperatura máxima da GPU na página de cada família. Para saber se algo mudou depois de um ajuste, observe a temperatura com a mesma carga antes e depois.',
            'Em muitos PCs o Windows não informa a temperatura do processador. Nesse caso o Mago mostra "Indisponível" no Monitoramento, em vez de estimar. A GPU NVIDIA e os discos têm leitura própria.',
            ['intelTemperature', 'nvidiaGpuSpecs'],
            { to: '/app/monitoramento', label: 'Abrir o Monitoramento' }
          ),
          item(
            'airflow',
            'Deixe o ar circular e limpe o computador de tempos em tempos',
            'Poeira em filtros, dissipadores e ventoinhas atrapalha a passagem de ar e a troca de calor, e o computador passa a esquentar mais com a mesma carga.',
            DO,
            'Desligue o computador e tire da tomada antes de abrir o gabinete. Tire a poeira com um pincel macio ou com jatos curtos de ar comprimido, sem forçar as pás das ventoinhas. Mantenha as entradas e saídas de ar livres, longe de paredes e tecidos. O intervalo depende do ambiente: casas com animais ou muita poeira pedem limpeza mais frequente.',
            'Orientação geral de manutenção. O Mago não leu uma página oficial que a sustente, por isso ela não tem fonte.',
            []
          ),
          item(
            'bios',
            'Altere a BIOS/UEFI só quando houver motivo, e anote o que mudou',
            'A Intel diz que alterar a frequência ou a tensão pode anular as garantias do produto e reduzir a estabilidade, a segurança, o desempenho e a vida útil do processador e de outros componentes. A AMD diz que a garantia dela não cobre danos causados por overclocking, mesmo quando habilitado por hardware ou software da AMD.',
            DO,
            'Antes de mudar uma opção, fotografe as telas atuais ou anote os valores. Mude uma coisa por vez e teste o computador antes de seguir para a próxima. Se ficar instável, a BIOS tem uma opção para carregar os padrões, e o nome e o lugar dela variam por placa-mãe.',
            'O nome da opção de carregar os padrões não vem de uma página oficial lida pelo Mago. Confira o manual da sua placa-mãe.',
            ['intelXtuWarranty', 'amdRyzenMaster'],
            { to: '/app/tutoriais', label: 'Ver os tutoriais de BIOS e Windows' }
          ),
          item(
            'restore',
            'Crie um ponto de restauração antes de mudanças importantes',
            'A Restauração do Sistema volta o Windows a um estado anterior sem afetar os arquivos pessoais. O Windows cria no máximo um ponto por dia, e a Proteção do Sistema precisa estar ligada.',
            DO,
            'Na página Execução, o Mago oferece criar um ponto antes de aplicar uma alteração. Lembre que o ponto não substitui o backup dos seus arquivos: para isso existe o Backup do Windows.',
            null,
            ['msSystemRestore', 'msCheckpointComputer', 'msWindowsBackup'],
            { to: '/app/execucao', label: 'Ir para a Execução' }
          ),
          item(
            'stability',
            'Teste a estabilidade depois de aplicar ajustes de desempenho',
            'Um ajuste pode parecer bom nos primeiros minutos e falhar sob carga longa, com travamentos, telas azuis ou reinícios. Só o uso real, por alguns dias, mostra isso.',
            DO,
            'Use o computador do jeito de sempre, inclusive nos jogos mais pesados, e depois confira o Histórico de confiabilidade, que registra falhas de programas e do Windows. A documentação da Microsoft abre o Monitor de Confiabilidade com o comando perfmon /rel. Na página Monitoramento, faça uma medição antes e outra depois para comparar números em vez de impressões.',
            'A página da Microsoft que descreve o comando é antiga (Windows Vista e Server 2008), e o Mago não a conferiu no seu Windows. O resto é um método geral de teste, sem fonte oficial.',
            ['msReliabilityMonitor'],
            { to: '/app/monitoramento', label: 'Fazer uma medição' }
          ),
          item(
            'overlap',
            'Evite vários programas de monitoramento e controle ao mesmo tempo',
            'Cada programa que lê sensores consome processador. Dois programas que ajustam a mesma ventoinha, o mesmo limite de energia ou o mesmo clock podem desfazer o trabalho um do outro.',
            DO,
            'Escolha um programa para cada função (um para ler sensores e um para controlar as ventoinhas, por exemplo) e feche ou desinstale os que repetem. O Mago só lê enquanto a página Monitoramento está aberta e mostra quanto o próprio leitor consome.',
            'Observação do Mago, sem página oficial: vem do fato de dois programas poderem escrever o mesmo parâmetro.',
            [],
            { to: '/app/monitoramento', label: 'Ver o custo do leitor do Mago' }
          ),
          item(
            'startup',
            'Revise de vez em quando os programas que iniciam com o Windows',
            'A Microsoft diz que os aplicativos que iniciam com o Windows podem deixar a inicialização mais lenta e aumentar o uso em segundo plano.',
            DO,
            'No Gerenciador de Tarefas, na aba Aplicativos de inicialização, desative o que você não precisa que abra sozinho. Deixe ativo o que for de segurança ou de um hardware que você usa. Nas Configurações, dá para limitar também as permissões de segundo plano de cada aplicativo.',
            null,
            ['msStartup', 'msPerfTips'],
            { to: '/app/tutoriais/windows.startup-apps', label: 'Ver o passo a passo' }
          )
        ]
      },
      {
        id: 'caution',
        title: 'Programas para evitar ou usar com cautela',
        intro: 'Pertencer a uma destas categorias não faz um programa ser prejudicial. O que importa é o que ele altera, se explica o que faz e se dá para desfazer.',
        items: [
          item(
            'registry-cleaners',
            'Limpadores de registro',
            'Na página sobre o registro, a Microsoft avisa que alterar o registro de forma incorreta pode causar problemas que exijam reinstalar o sistema operacional, e que ela não garante que esses problemas possam ser resolvidos. Ela recomenda exportar as chaves que vão ser editadas, ou fazer backup do registro inteiro, antes de editar.',
            WHEN,
            'Pode fazer sentido para remover o resto de um programa específico que você mesmo desinstalou, desde que a ferramenta mostre cada chave antes de remover, você exporte as chaves ou faça o backup que a Microsoft recomenda e tenha um ponto de restauração.',
            'Dedução do Mago: um limpador altera o registro por conta própria, e a página da Microsoft trata da edição do registro em geral, sem citar limpadores. O Mago não leu nenhuma fonte oficial que mostre ganho de desempenho com essa limpeza e não promete nenhum.',
            ['msRegistryAdvanced', 'msSystemRestore']
          ),
          item(
            'fps-promises',
            'Programas que prometem FPS milagroso',
            'Se o programa não diz o que altera, você não consegue avaliar o risco nem desfazer. Ajustes reais de desempenho existem e são documentados, como o Modo de Jogo do Windows e o modo de gerenciamento de energia dos drivers da NVIDIA, e o efeito de cada um varia por jogo e por hardware.',
            WHEN,
            'Pode fazer sentido se o programa lista cada ajuste que aplica, deixa você escolher e desfazer, e se você mede o resultado antes e depois. O Mago só aplica ajustes que têm fonte oficial e confere o resultado com uma nova leitura do Windows.',
            null,
            ['msGameMode', 'nvidiaPowerMode'],
            { to: '/app/recomendacoes', label: 'Ver as recomendações do Mago' }
          ),
          item(
            'debloat',
            'Ferramentas de debloat (remover serviços, componentes e recursos do Windows)',
            'Remover ou desativar serviços e componentes sem saber o que fazem pode desligar recursos que o Windows ou outros programas usam. O risco depende do que a ferramenta remove, e muitas não explicam as consequências.',
            WHEN,
            'Pode fazer sentido quando a ferramenta mostra a lista exata do que vai mudar, deixa você escolher item por item e você cria um ponto de restauração antes. Antes disso, veja o que o próprio Windows já permite: desativar aplicativos de inicialização e limitar as permissões de segundo plano.',
            'O risco descrito vem de serviços serem dependências de recursos do sistema. O Mago não leu uma página oficial que liste as consequências de cada remoção.',
            ['msPerfTips', 'msSystemRestore']
          ),
          item(
            'driver-updaters',
            'Atualizadores de drivers de terceiros',
            'Com um programa de terceiros nem sempre dá para conferir de onde vem o driver, se ele é o indicado para o seu modelo e qual versão está sendo instalada. NVIDIA, AMD e Intel publicam os drivers de vídeo em páginas próprias, com busca manual ou detecção automática, e o Windows Update também oferece drivers.',
            WHEN,
            'Pode fazer sentido quando o programa mostra a origem do pacote (o fabricante), a versão e a data, e deixa você escolher o que instalar. Mesmo assim, para a placa de vídeo prefira a ferramenta do próprio fabricante.',
            null,
            ['nvidiaDrivers', 'amdDrivers', 'intelDrivers', 'msWuaDriverUpdate'],
            { to: '/app/atualizacoes', label: 'Ver as atualizações' }
          ),
          item(
            'oc-tools',
            'Programas de overclock e undervolt',
            'A Intel diz que alterar a frequência ou a tensão pode anular as garantias do produto e reduzir a estabilidade, a segurança, o desempenho e a vida útil do processador e de outros componentes. A AMD diz que a garantia dela não cobre danos causados por overclocking, mesmo quando habilitado por hardware ou software da AMD.',
            WHEN,
            'Pode fazer sentido para quem entende o que está alterando: prefira ferramentas que mudem um valor por vez, mostrem o que mudou e tenham um jeito de voltar ao padrão, e teste a estabilidade a cada passo. O Mago nunca aplica overclock nem undervolt: a página Overclock e undervolt só avalia a compatibilidade e resume os avisos oficiais.',
            null,
            ['intelXtuWarranty', 'amdRyzenMaster'],
            { to: '/app/overclock', label: 'Abrir Overclock e undervolt' }
          ),
          item(
            'unknown-admin',
            'Ferramentas desconhecidas que pedem permissão de administrador',
            'Segundo a Microsoft, todo aplicativo que precisa do token de administrador pede o seu consentimento. O Windows separa os programas em três grupos pelo editor: do Windows, de editor verificado (assinado) e de editor não verificado (sem assinatura). A janela de permissão usa fundo amarelo quando o programa não é assinado ou a assinatura não é confiável.',
            WHEN,
            'Pode fazer sentido quando você sabe de onde veio o programa e por que ele precisa de administrador. Leia o nome do editor na janela de permissão e desconfie de ferramentas que alteram o sistema sem dizer o quê.',
            'O instalador do Mago também não é assinado digitalmente, e a documentação ensina a conferir o SHA-256. As etapas do Mago que pedem administrador mostram antes o comando exato e o script, e a janela de permissão é a do Windows.',
            ['msUac']
          )
        ]
      },
      {
        id: 'low-impact',
        title: 'Programas que costumam não fazer diferença',
        intro: 'Em muitos computadores, estes tipos de programa não trazem ganho perceptível de FPS, estabilidade ou tempo de resposta. Um programa pode ajudar em um caso e ser só mais um processo em outro.',
        items: [
          item(
            'fps-no-justification',
            'Programas que prometem mais FPS sem justificar como',
            'O desempenho em jogos depende principalmente do hardware, do driver e das configurações do próprio jogo. Um programa que não explica o que altera não deixa saber se algo mudou de verdade.',
            'Como saber se ajudou',
            'Meça antes e depois, na mesma cena e com os mesmos programas abertos. Na página Monitoramento, uma medição de 30 segundos guarda a média, o mínimo e o máximo de cada leitura, e a comparação mostra a diferença dos números sem dizer se ela é melhor ou pior.',
            'Observação do Mago, sem página oficial: é um método de conferência, não um fato sobre um programa específico.',
            [],
            { to: '/app/monitoramento', label: 'Fazer uma medição' }
          ),
          item(
            'temp-cleaners',
            'Limpadores de arquivos temporários',
            'O Windows já tem o Sensor de Armazenamento, que pode liberar espaço sozinho apagando arquivos temporários e itens da Lixeira. Segundo a Microsoft, ele roda quando o disco está com pouco espaço ou na frequência que você escolher.',
            WHEN,
            'Pode ajudar quando você precisa de espaço agora ou quando um programa acumula cache que o Windows não limpa. O Mago afirma só o espaço liberado, nunca ganho de velocidade.',
            'A parte sobre programas que acumulam cache é uma observação geral do Mago, sem página oficial.',
            ['msStorageSense'],
            { to: '/app/tutoriais/windows.free-space', label: 'Ver o passo a passo' }
          ),
          item(
            'ram-cleaners',
            'Programas que "liberam RAM" o tempo todo',
            'Em um artigo arquivado de 2010, a Microsoft explica que ter pouca memória "livre" no Windows é normal e bom. Parte da RAM guarda dados em espera, ainda ligados a um programa, que o Windows reaproveita quando alguém pede memória. A memória "disponível" soma as páginas zeradas, livres e em espera.',
            WHEN,
            'Pode fazer sentido só de forma pontual, quando um programa específico está ocupando muita memória e você não pode fechá-lo agora. Se a memória disponível fica baixa por muito tempo, a própria Microsoft diz que o computador provavelmente poderia usar mais RAM, e então o caminho é fechar os programas mais pesados ou aumentar a RAM.',
            'Dedução do Mago: esvaziar a lista de espera o tempo todo tende a obrigar o Windows a reler dados do disco, porque ela guarda arquivos em cache. O artigo da Microsoft não afirma isso, e o uso pontual descrito acima também é um critério do Mago.',
            ['msMemoryPageLists'],
            { to: '/app/monitoramento', label: 'Ver o uso de memória' }
          ),
          item(
            'duplicates',
            'Ferramentas que repetem o que o Windows ou o driver já fazem',
            'Várias funções já vêm prontas: o Modo de Jogo do Windows, o controle de aplicativos de inicialização no Gerenciador de Tarefas, o Sensor de Armazenamento e o modo de gerenciamento de energia no painel da NVIDIA. Um programa que repete uma função assim vira mais um processo em execução.',
            WHEN,
            'Antes de instalar, veja se o Windows, o driver da placa ou o programa do fabricante já faz o que você quer. Pode compensar quando a ferramenta oferece algo que a função nativa não tem, como agendamento, histórico ou um relatório detalhado, e você realmente usa isso.',
            'O critério "oferecer algo a mais" é do Mago, sem página oficial.',
            ['msGameMode', 'msPerfTips', 'msStorageSense', 'nvidiaPowerMode']
          )
        ]
      }
    ],
    footer:
      'O benefício de qualquer ferramenta depende da configuração do computador e do problema que se quer resolver: o que ajuda em um caso pode ser só mais um processo em outro. O Mago não promete ganho de desempenho e só afirma o que mede.'
  };
}
