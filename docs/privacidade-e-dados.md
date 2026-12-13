# Privacidade e dados

Fonte única: [src/shared/privacy.ts](../src/shared/privacy.ts). A mesma lista aparece em *Configurações e privacidade*
dentro do app e na página de apresentação.

## Princípios

- **Local por padrão.** Contas e dados ficam no computador, na pasta de dados do seu usuário do Windows
  (`%APPDATA%\Mago`).
- **Sem telemetria. Rede só com a sua permissão.** O app não envia dados de uso. **Por padrão não faz nenhuma conexão.** Se você ligar a
  chave *Consulta à internet* (Fase 9), o processo principal (nunca a interface) passa a ler publicações oficiais de jogos, e só dois
  endereços fixos, sem enviar dado nenhum seu. A interface continua sem rede: a CSP do app empacotado usa `connect-src 'none'`, e o teste
  de ponta a ponta confere que uma tentativa de acesso externo da interface é bloqueada.
- **Nada de segredos em texto puro** em banco, logs ou registro de eventos.
- **Você controla os dados:** pode exportar tudo em JSON e excluir a conta, que apaga os dados em cascata.

## O que é armazenado hoje

| Dado | Para quê | Proteção |
|---|---|---|
| E-mail | Identificar a conta no login; deixa a conta pronta para um vínculo opcional com a nuvem no futuro | Banco local |
| Nome de exibição | Mostrar o nome na interface | Banco local |
| Hash da senha | Conferir a senha sem guardá-la | scrypt (N=2^17, r=8, p=1) com sal aleatório próprio |
| Hash do código de recuperação | Redefinir a senha sem e-mail nem servidor | O código é mostrado uma vez; só o hash é guardado |
| Contador de tentativas e datas | Bloqueio temporário e último acesso | Banco local |
| Registro de eventos de segurança | Histórico de cadastro, logins, falhas e trocas de senha | Sem e-mail, senha ou código; apagado com a conta |

### Perfil de uso, jogo e nível (Fases 2 e 7)

Guardamos até três escolhas por conta: o perfil (`pref.goal`: Trabalho, Jogos ou Uso geral), o jogo (`pref.game`, só se você
escolheu um; o jogo escolhido revela o que você joga) e o nível de otimização (`pref.level`). Ficam no banco local, entram na
exportação dos seus dados e são apagadas com a conta. A escolha do jogo **não** consulta nenhum servidor: os requisitos estão no
código do app.

### Análises do computador (Fase 1 e 2)

Cada análise guarda: modelos e especificações dos componentes (placa-mãe, BIOS, CPU, GPUs, memória, discos), drivers
instalados, configurações do Windows (versão, energia, segurança), programas de inicialização (**só nome e caminho do
executável**, nunca os argumentos), serviços automáticos de terceiros, o tipo de início e o estado (rodando ou parado) de seis serviços fixos do Windows (DiagTrack, Fax e os quatro do Xbox), o nível de aceleração do mouse e se a suspensão seletiva de USB está ativada na tomada, quais de seis efeitos visuais do Windows (animações de janelas, menus, dicas e listas) estão ligados, os processos que mais usam memória e CPU, medições
de uso, o tamanho (só o tamanho) das pastas temporárias, **quantos itens há na Lixeira e o tamanho que o Windows informa para eles (nunca os nomes dos arquivos)**, o nome dos antivírus registrados no Windows e se dois pacotes de
fabricante AMD estão instalados (só sim ou não: a lista de programas instalados **não** é guardada). As 20 análises mais
recentes de cada usuário ficam guardadas.

**Não são coletados:** números de série, endereços MAC, nome do computador, nome de usuário (a pasta pessoal é trocada por
`%USERPROFILE%` e o SID da conta por `HKCU`). Esse limite é verificado por um teste automatizado contra o computador real.

Nomes de processos, de serviços e de programas de inicialização revelam quais programas você usa. Eles ficam só no banco
local, junto da sua conta, e são apagados com ela. A exportação dos seus dados inclui as análises e o histórico de otimizações.

### Histórico de otimizações e estado antes/depois (Fase 3)

Cada execução (inclusive simulação) guarda: quais alterações você aprovou e o resultado de cada uma; o **estado do Windows lido
antes e depois** (valor da configuração, quantidade e tamanho dos arquivos temporários, espaço livre); o valor anterior que
permite desfazer; o registro das etapas; e se o ponto de restauração foi criado. As **100 execuções mais recentes** ficam
guardadas e você pode apagar qualquer uma na página *Histórico e restauração* (isso remove só o registro: não desfaz nada no
Windows).

**Não são guardados:** senhas de administrador (o pedido de permissão é do Windows; o Mago nunca as vê), nomes ou caminhos
de arquivos apagados (os scripts só devolvem contagens e tamanhos), nem a descrição de pontos de restauração criados por
outros programas.

### Monitoramento e medições (Fase 8)

**Leituras ao vivo** (uso, frequência, memória, temperatura, consumo) ficam **só na memória**, enquanto a página *Monitoramento* está aberta,
e somem ao sair dela: não são gravadas, não entram na exportação e nunca saem do computador. **Medições** só existem quando você as pede:
cada uma guarda a média, o mínimo e o máximo de cada leitura numa janela de 30 segundos, o nome que você deu, a data, e o nome das GPUs e
dos discos. **Não guarda nomes de programas, caminhos nem números de série.** As 30 mais recentes de cada conta ficam no banco local, entram
na exportação, podem ser apagadas uma a uma e somem com a conta. O leitor não acessa a rede.

### Consulta à internet e notas dos jogos (Fase 9)

**A chave vem desligada.** Enquanto estiver desligada, o Mago não faz nenhuma conexão (um teste confere que, sem a chave, nenhum jogo causa
uma chamada de rede). Ao ligar, você vê antes **a quais endereços** o Mago pode se conectar e **o que é enviado**:
- **Nenhum dado seu.** Nada da conta, do computador, dos jogos ou do perfil. Cada consulta é um pedido comum de leitura (GET) ao endereço
  oficial, sem cookies nem credenciais (a conexão usa uma sessão só na memória).
- O **servidor da fonte vê o endereço de IP** da sua internet (como em qualquer site que você abre) e o nome do programa com a versão
  ("Mago/…"). Isso é inevitável em qualquer conexão e não dá para o Mago esconder.
- **O que fica guardado**, só para a sua conta: a permissão (e quando foi ligada), e, de cada publicação oficial lida, o título, a data, as primeiras linhas
  e o endereço (dados públicos), mais quando foram lidas. Entram na exportação, podem ser apagados com *Apagar notas guardadas*, e somem
  com a conta. O Termos de uso da Steam Web API pedem que quem guarda dados da Steam avise: este parágrafo é esse aviso.
- **Registro das consultas** (endereço, hora, resultado, tamanho): só na memória, até 50, some ao fechar o app. Aparece nas *Configurações* e na aba de notas.
- A permissão é conferida **antes de cada consulta** e vale por conta. Desligar faz qualquer consulta seguinte ser recusada.

### Ferramentas da Microsoft e atualizações (Fase 10)

Existe uma **segunda permissão, separada e desligada por padrão**: deixar o Mago acionar o **winget** (programas) e o **Windows Update** (atualizações e drivers do Windows)
para consultar versões e, só se você clicar em "Atualizar tudo" (ou no ▶ de um programa da tabela) e confirmar, atualizar programas (Fase 11). Nesses casos **quem se conecta é a ferramenta da Microsoft**, não o Mago, e o conteúdo dos pedidos que ela faz é definido por ela e pelo Windows: o Mago não o controla nem o vê.
Antes de ligar, a tela diz **o que cada ferramenta faz e a quem se conecta**. O Mago **nunca desinstala nem aceita termos por você**; na consulta ele só lê o resultado, e só instala algo (programas, pelo winget) no "Atualizar tudo" ou no ▶ de um programa, depois da sua confirmação.
- **O que fica guardado:** só a permissão (e quando foi ligada), na sua conta, no banco local, incluída na exportação e apagada com a conta.
- **O resultado das verificações fica só na memória** (a lista de programas instalados revela o que você usa): não é gravada, não entra na exportação e some ao sair da conta ou fechar o app.
- **A exceção é o resultado da última atualização de programas** ("Atualizar tudo" ou o ▶ de um programa): nome, id e versões de cada programa, o resultado (atualizado, falhou, ignorado) e até 400 linhas da saída do winget ficam no banco local, vinculados à sua conta, **só a última operação**, para você consultar depois (inclusive depois de fechar o app). Entra na exportação e some com a conta.
- A leitura do estado do Windows Update (versão, últimas atualizações instaladas, serviços e políticas) é **local**, sem rede e sem permissão; do servidor de atualizações da organização, se houver, só se sabe se existe.
- Cada chamada às ferramentas entra no **registro das consultas** (só na memória, até 50).
- A permissão é conferida **antes de cada chamada**; desligar interrompe uma verificação em andamento.

### Modo Extremo: download de programas de terceiros (Etapa 5)

O **Modo Extremo** (aba separada, atrás de um aviso forte e de uma frase digitada) muda a postura de rede do app em um ponto, de propósito, e isso é dito na tela:
- Quando **você** inicia o download, o processo principal (nunca a interface) baixa **três arquivos fixos de terceiros** dos sites oficiais: o playbook ReviOS e o motor AME (do GitHub) e o descompactador 7-Zip. São pedidos comuns de leitura (GET), por uma sessão só na memória, **sem cookies, sem credenciais e sem nenhum dado seu** (só o endereço e o nome do programa com a versão, "Mago/…"); o redirecionamento só é seguido para hosts oficiais da lista.
- Cada arquivo só é usado se o **tamanho e o SHA-256 baterem** com o valor fixado no app; qualquer diferença faz o arquivo ser apagado e nada ser usado.
- O **servidor vê o IP** da sua internet, como em qualquer download. O Modo Extremo **não** liga as permissões de rede das Fases 9 e 10, e elas não ligam esta: é um download que só acontece quando você pede, dentro desse fluxo.
- Os arquivos baixados e o que é extraído deles ficam numa pasta de trabalho do app (`%APPDATA%\Mago\extreme`); não entram na exportação nem no banco. O que o ReviOS/AME faz com o Windows depois é dos próprios programas de terceiros (código aberto), não do Mago.

### Ferramentas e papel de parede (Fase 14)

- **Modo Jogo:** lê a lista de processos da sua sessão (nome, memória, se tem janela, caminho do programa) só quando a página está aberta e você pede. Nada vai para o banco. Para o botão de reabrir, o caminho dos programas que ele fechou fica **só na memória** e some ao fechar o Mago.
- **Limpeza:** a lista de dispositivos e de programas é lida na hora e não é guardada. Ao limpar as sobras de um programa, cada chave do registro removida é exportada antes para `%LOCALAPPDATA%\Mago\backups\registro` (arquivos `.reg` que você pode abrir para restaurar), e as pastas vão para a **Lixeira**. Esses arquivos não entram na exportação de dados nem são apagados pelo Mago.
- **Instalação limpa:** quando **você** clica em baixar, o processo principal baixa um único arquivo fixo, o **Rufus**, do GitHub oficial, pela mesma sessão isolada do Modo Extremo (sem cookies, sem credenciais, sem nenhum dado seu; o servidor vê o seu IP, como em qualquer download). O arquivo fica em `Downloads\Mago` e só é aberto se o tamanho e o SHA-256 baterem. Desde a Fase 15, a ISO do Windows também é baixada pelo Mago (veja abaixo). Os links da Microsoft e do Rufus abrem no seu navegador.
- **Papel de parede do Mago:** a arte é copiada para a pasta de dados (`wallpaper\mago-wallpaper.jpg`). Para o desfazer funcionar, o histórico daquela execução guarda o **caminho do papel de parede anterior** de cada monitor e a posição (preencher, ajustar etc.). Isso fica no banco local, como o resto do histórico.

### Receita adaptada, administrador e ISO do Windows (Fase 15)

- **Leitura para a receita adaptada:** o Modo Extremo lê, só neste PC, se há outros navegadores, se o OneDrive tem conta conectada, se o Xbox e o Teams de trabalho estão instalados, quantos monitores, a RAM e a versão do Windows. Sai do script só sim/não e nomes de programas (nunca nomes de conta, e-mails ou caminhos pessoais) e fica só na memória do app.
- **Acesso de administrador:** a conta liberada guarda só uma marca da credencial e a data, apagadas com a conta. A senha não é guardada; o hash dela vai dentro do app apenas quando quem gera o instalador define um acesso (os instaladores publicados no GitHub não têm).
- **ISO do Windows:** quando você pede, o Fido (do GitHub oficial, hash conferido) faz à Microsoft o mesmo pedido que o site de download faz, e o Mago baixa a ISO do servidor da Microsoft e lê a página de download para conferir o SHA-256. A Microsoft vê o pedido como o de qualquer download do site dela. Nenhum dado seu é enviado. A ISO fica em `Downloads\Mago`.
- **ReviOS 26.10:** o código-fonte vem do GitHub do projeto (codeload.github.com) e o Revision Tool do GitHub oficial, ambos com SHA-256 fixado.
- **Apps do Windows:** a lista "Removidos por você" guarda, por conta, o nome do app, o nome do pacote, a pasta dele em WindowsApps e a data. Some quando você reinstala o app.
- **Placar de FPS:** na primeira medição o Mago baixa o PresentMon do GitHub da Intel (cerca de 1 MB, SHA-256 fixado) para a pasta de dados. Cada medição guarda, por conta, o nome que você deu, a data, o nome do programa medido e os números; o arquivo bruto do PresentMon é apagado logo depois do resumo. O PresentMon só lê os quadros dos programas na tela durante a medição. Salvar o placar num arquivo só acontece quando você pede, no lugar que você escolhe, e o arquivo não leva e-mail nem nome da conta.

### Sessão mantida e apresentação inicial (Fase 11)

- **"Manter-me conectado"** (desligado por padrão): o banco guarda só o **hash (SHA-256) de um token aleatório**, com as datas de criação, de uso e de validade. O token em si fica **cifrado pelo Windows** em `remembered-session.bin` (Electron `safeStorage`), na pasta de dados, e só o seu usuário do Windows neste computador o decifra. Vale até 30 dias sem uso (e no máximo 90); termina ao sair da conta, ao trocar ou redefinir a senha, ao excluir a conta ou em *Configurações > Encerrar sessão mantida*. O token nunca vai ao registro de eventos, aos logs nem à exportação. **Quem usa o seu usuário do Windows já desbloqueado pode abrir o app na sua conta**; por isso a opção é sua e dá para encerrá-la.
- **Apresentação inicial:** guarda só se você concluiu ou pulou, e quando (`onboarding.done`), na sua conta. O **jogo escolhido** é a mesma preferência de sempre (`pref.game`).

## O que virá nas próximas fases (ainda não é coletado)

As Fases 7 a 11 só acrescentaram a escolha do jogo, as medições de desempenho, a permissão e o cache de notas, a permissão das ferramentas da Microsoft, a sessão mantida, a marca de apresentação concluída e o resultado da última atualização de programas (acima). O plano de fases está concluído. Nada novo está planejado para ser gravado nas Fases 4, 5 e 6 (o instalador não coleta nada e o app não tem atualização automática, então não consulta nenhum servidor). Qualquer dado novo será registrado em `privacy.ts` antes de começar
a ser gravado. Nenhum será enviado para fora do computador sem uma ação explícita sua.

## Instalar, atualizar e desinstalar

A pasta de dados fica **fora** da pasta de instalação: atualizar mantém os seus dados, e o desinstalador remove o programa e os
atalhos mas **não apaga os dados**. Para apagá-los, use *Excluir minha conta* antes de desinstalar ou apague a pasta que a tela
*Configurações e privacidade* mostra. Detalhes em [instalacao.md](instalacao.md).

## Logs

`%APPDATA%\Mago\logs\mago.log` (rotação em 1 MB). Contém eventos técnicos e erros; por regra do projeto, nunca
senhas, e-mails ou códigos de recuperação.

## Limites conhecidos

- A conta é local: se você perder a senha **e** o código de recuperação, não há como recuperá-la (só excluir os dados
  locais e criar outra conta).
- Quem tem acesso ao seu usuário do Windows e ao arquivo do banco pode tentar quebrar os hashes offline; por isso o
  scrypt usa parâmetros fortes e a política de senha barra senhas fracas. Os dados não são criptografados em repouso
  além das proteções de arquivo do Windows.
- E-mail repetido no cadastro é informado ("já existe uma conta"), o que revela que o e-mail existe neste computador.
  Em um app local isso é aceitável; um provedor de nuvem precisará de outra abordagem.
