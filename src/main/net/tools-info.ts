import type { NetworkToolInfo } from '@shared/network';

/**
 * As ferramentas da Microsoft que o Mago pode acionar (só com a permissão da pessoa) e quem se conecta em cada caso.
 * Nessas duas, QUEM SE CONECTA é a ferramenta (o winget; o Windows Update Agent), não o Mago: por isso o endereço não passa pelo
 * cliente HTTP oficial. Na consulta, o Mago só lê o resultado e mostra. A única ferramenta que instala algo é "winget upgrade" (`--all`, ou
 * `--id <id> --exact` para um programa só), e só depois de a pessoa clicar em "Atualizar tudo" ou no ▶ da linha de um programa e confirmar (Fase 11).
 */
export const NETWORK_TOOLS: readonly NetworkToolInfo[] = [
  {
    id: 'winget',
    name: 'winget (Gerenciador de Pacotes do Windows)',
    command: 'winget upgrade --source winget --disable-interactivity',
    whatItDoes:
      'Lista os programas instalados que têm versão mais nova no catálogo "winget" da Microsoft. É só a listagem: não instala nada.',
    contacts:
      'O winget se conecta ao catálogo da Microsoft (https://cdn.winget.microsoft.com/cache) para atualizar a lista de pacotes. O catálogo da Microsoft Store não é consultado, porque exige aceitar termos que o Mago não aceita por você.'
  },
  {
    id: 'winget-upgrade',
    name: 'winget: "Atualizar tudo" e o ▶ de cada programa (só depois da sua confirmação)',
    command: 'winget upgrade --all --source winget --disable-interactivity',
    whatItDoes:
      'Atualiza os programas da lista que você viu e confirmou: todos de uma vez, ou só um (o ▶ da linha, que roda "winget upgrade --id <programa> --exact --source winget --disable-interactivity"). É a única ação do Mago que instala programas, e nunca roda sozinha: só depois do clique em "Atualizar tudo" e da confirmação (ou do clique no ▶ de um programa e da confirmação). Só se você marcar a caixa, acrescenta --accept-package-agreements (aceitar os contratos de licença dos programas). Nunca desinstala.',
    contacts:
      'O winget baixa o instalador de cada programa do endereço que o catálogo informa (o servidor do fabricante) e o executa. O Mago não vê esses pedidos. Alguns instaladores pedem permissão de administrador ao Windows.'
  },
  {
    id: 'windows-update',
    name: 'Windows Update (Windows Update Agent)',
    command: 'IUpdateSearcher::Search("IsInstalled=0 and IsHidden=0")',
    whatItDoes:
      'Pede ao Windows a lista de atualizações e de drivers que ele ainda não instalou. É só a busca: o Mago nunca baixa nem instala nada.',
    contacts:
      'Quem se conecta é o próprio Windows, ao serviço de atualizações da Microsoft (ou ao servidor de atualizações da sua organização, se houver um configurado). A busca pode iniciar o serviço do Windows Update, que costuma ficar parado até alguém precisar dele.'
  }
];
