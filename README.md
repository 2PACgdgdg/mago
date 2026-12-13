# Mago · PC OPTIMIZATION

[![testes](https://github.com/2PACgdgdg/mago/actions/workflows/ci.yml/badge.svg)](https://github.com/2PACgdgdg/mago/actions/workflows/ci.yml) [![licença GPL-3.0](https://img.shields.io/badge/licen%C3%A7a-GPL--3.0-blue)](LICENSE)

Otimizador de PCs com Windows que analisa o hardware e o sistema, explica cada ajuste e só propõe o que faz sentido
para aquela máquina. Nome e logotipo ficam em [src/shared/brand.ts](src/shared/brand.ts).

## Por que dá para confiar

O Mago mexe no Windows, então todo o código está aqui, aberto, sob a licença [GPL-3.0](LICENSE). Você pode ler o que cada
botão faz antes de usar.

- **Nada muda sem você aprovar.** Cada alteração mostra antes o que vai mudar, por quê, o risco e se tem desfazer. Há
  simulação que não altera nada e ponto de restauração do Windows.
- **Os scripts que mexem no Windows estão em [resources/scripts](resources/scripts)**, em PowerShell legível. O app confere o
  SHA-256 de cada um antes de rodar e recusa um script alterado.
- **Tudo o que vem de fora tem hash fixado e conferido** antes de usar: Rufus, Fido, ReviOS, AME, 7-Zip, Revision Tool e PresentMon vêm do
  GitHub oficial de cada projeto. A ISO do Windows vem do servidor da Microsoft e é comparada com o SHA-256 que a própria
  Microsoft publica.
- **Seus dados ficam no seu PC.** Contas locais (SQLite em `%APPDATA%\Mago`), sem telemetria. A internet só é usada quando você
  liga uma chave nas Configurações ou pede um download. O inventário do que é guardado está em
  [docs/privacidade-e-dados.md](docs/privacidade-e-dados.md).
- **Testado de ponta a ponta.** Testes unitários, de integração (PowerShell de verdade, só leitura) e de ponta a ponta no
  Electron, que conferem por fora que o PC não foi alterado.

### Baixar e conferir

Os instaladores ficam em [Releases](https://github.com/2PACgdgdg/mago/releases), com o SHA-256 de cada um. Para conferir no
PowerShell: `Get-FileHash .\Mago-Setup-<versão>.exe`. O instalador não é assinado digitalmente, então o SmartScreen avisa na
primeira vez. Para gerar o seu a partir do código: `npm ci`, `npm run setup` e `npm run dist` (detalhes em
[docs/instalacao.md](docs/instalacao.md)).

### Programas de terceiros que o Mago usa

Nenhum vem dentro do instalador: o Mago baixa do site oficial quando você pede, confere o hash e mostra de onde veio.

| Programa | Para quê | Licença |
|---|---|---|
| [Rufus](https://github.com/pbatard/rufus) e [Fido](https://github.com/pbatard/Fido) | criar o pen drive e pedir à Microsoft o link oficial da ISO | GPL-3.0 |
| [ReviOS](https://github.com/meetrevision/playbook) e [Revision Tool](https://github.com/meetrevision/revision-tool) | o Windows enxuto do Modo Extremo | CC BY-SA 4.0 e GPL-3.0 |
| [AME](https://github.com/Ameliorated-LLC/trusted-uninstaller-cli) (com o 7-Zip) | o motor que aplica o ReviOS | MIT (7-Zip: LGPL) |
| [PresentMon](https://github.com/GameTechDev/PresentMon) | medir o FPS no Placar de FPS (só lê os quadros) | MIT |

O **Modo Extremo** é opcional, fica atrás de um aviso e de uma frase digitada, e em cada PC aplica uma receita adaptada que
mantém o antivírus e as proteções do Windows.

## Estado atual (Fase 11: todas as fases do plano concluídas)

| Funciona hoje | Ainda não existe |
|---|---|
| Página de apresentação | Passo a passo de BIOS para fabricantes de placa além da ASUS: as páginas de suporte de MSI, Gigabyte e ASRock bloqueiam a leitura automática, e o Mago não inventa menus |
| Contas locais: cadastro, login, logout, redefinição de senha por código de recuperação | Assinatura digital do instalador (sem certificado, o SmartScreen avisa na primeira execução) e atualização automática |
| Configurações e privacidade: inventário de dados, exportação, troca de senha, exclusão de conta | Alterações automáticas sem documentação oficial (HAGS, tela cheia, Game DVR): decididas **não** automatizar; **efeitos visuais**: só seis, desligados pela função documentada `SystemParametersInfo`, com desfazer (Game DVR e apps em segundo plano só orientados); **serviços**: só DiagTrack, Fax e os quatro do Xbox, no nível Avançado, com ponto de restauração obrigatório e desfazer; **Input lag** (perfil Jogos): aceleração do mouse e suspensão seletiva de USB com desfazer, HAGS e tela cheia só orientados, sem promessa de ganho; o ▶ só **abre** a página certa das Configurações, ver [docs/regras-e-fontes.md](docs/regras-e-fontes.md) |
| **Análise do computador (somente leitura)**, cada dado com selo verificado/estimado/indisponível | Temperatura da CPU, velocidade das ventoinhas da placa-mãe e temperatura, clock e consumo de GPU AMD/Intel: o Windows não os informa de forma confiável e o Mago **não instala drivers de sensor** (a tela mostra "Indisponível" e o motivo) |
| **Perfil de uso e nível de otimização (Fase 7):** perfil = para quê (Trabalho, Jogos com escolha do jogo, Uso geral) × nível = até onde vai (3 níveis cumulativos) | Medição de desempenho (FPS, latência) antes e depois: o relatório mede o estado do Windows, não o desempenho |
| **Recomendações por hardware:** 39 regras, automáticas / manuais / não recomendadas, com fontes oficiais, evidências e verificação de compatibilidade | Leitura do Resizable BAR/SAM em placas Radeon |
| **Execução com aprovação individual (Fase 3):** lê o estado real do Windows, aplica, **confere com uma nova leitura**, desfaz sozinho se não bateu; ponto de restauração; UAC só quando necessário; simulação (`-DryRun`); relatório antes/depois; histórico e desfazer | Intel Arc e outras GPUs fora do catálogo |
| **Overclock e undervolt (Fase 4), separados e nunca automáticos:** página só de leitura, no nível Avançado, que avalia a compatibilidade do seu hardware e resume os avisos oficiais de garantia; não sugere valores | |
| **Tutoriais de BIOS e Windows (Fase 5):** 22 passo a passo ligados às recomendações manuais; a variante certa para o seu computador (placa-mãe, processador, placa de vídeo) vem em destaque; **todo passo cita a página oficial** em que se apoia, e os nomes de tela são conferidos contra essas páginas | |
| **Instalador do Windows (Fase 6):** `Mago-Setup-<versão>.exe` (NSIS, assistente em português, ícone do chapéu de mago sobre um chip, instala só para o seu usuário sem pedir administrador ou para todos); **não é assinado**, e a documentação ensina a conferir o SHA-256; o app empacotado é testado de verdade, inclusive recusando um script ou um `app.asar` alterados | O modo "todos os usuários", pasta de instalação personalizada, Windows 10 e o SmartScreen com um arquivo baixado da internet **não foram testados** (ver [docs/instalacao.md](docs/instalacao.md)) |
| **Modo Trabalho e jogos (Fase 7):** o perfil Trabalho só mexe em responsividade e **nunca** em atualizações do Windows, Defender, firewall, UAC ou serviços (6 garantias, testadas); no perfil Jogos você escolhe entre 7 jogos e vê a compatibilidade com os requisitos oficiais, incluindo TPM 2.0 e Secure Boot quando o anti-cheat exige | Instalar atualizações do Windows e drivers: o Mago **só detecta e guia**, por decisão (instalar mexe no Windows). Só os programas do catálogo winget podem ser atualizados por ele, com a sua confirmação (Fase 11) |
| **Monitoramento em tempo real (Fase 8):** uso e frequência da CPU (por processador lógico), memória, uso e memória de cada GPU, atividade e temperatura dos discos, e temperatura, clocks, consumo e ventoinha das GPUs NVIDIA (pelo `nvidia-smi`), a cada 2 s, **só enquanto a página está aberta**; o que não é lido aparece como "Indisponível", com o motivo. **Medições de 30 s** (média, mínimo e máximo) para comparar antes e depois, sem declarar melhor ou pior | Leituras de temperatura, clock e consumo de GPU AMD/Intel, da temperatura da CPU e das ventoinhas da placa-mãe (ver acima) |
| **Notas dos jogos (Fase 9):** aba com as últimas publicações oficiais de cada jogo; troca de jogo na própria aba **sem mudar o perfil**. **Lê sozinho** (Steam: CS2, ARC Raiders e anúncios do GTA V; fórum da Cfx.re: FiveM) **só se você ligar a chave "Consulta à internet", que vem desligada**, e só de 2 endereços fixos, sem enviar nada seu. **VALORANT, Fortnite e Warzone só abrem a página oficial**, e a tela diz o motivo de cada um | Ler automaticamente as notas do VALORANT (os termos da Riot proíbem "programas de automação"), do Warzone (sem API ou feed oficial) e do Fortnite (o site bloqueia programas). O Mago não contorna bloqueios |
| **Atualizações (Fase 10):** versão do Windows, últimas atualizações instaladas, serviços e políticas do Windows Update (**lido só no computador**); programas com versão mais nova (**winget**) e atualizações e drivers pendentes do Windows (**busca do Windows Update**), **só com uma permissão própria, desligada por padrão**; versão e data do driver de vídeo instalado, com a página oficial do fabricante. **Windows Update e drivers: nunca baixa nem instala nada**, e em nenhum caso aceita termos por você | **A versão mais nova do driver de vídeo não é consultada** (só endereços documentados pelo fabricante; a tela diz isso). O catálogo da Microsoft Store não é lido pelo winget (exige aceitar termos) |
| **Home e botão ▶ (Fase 11):** a página de entrada do app (a logo da barra lateral leva a ela), separada do Painel: o ▶ para analisar e otimizar, o perfil e a última otimização, as ações rápidas e **todas as funcionalidades** com um atalho para cada. **Cada alteração que o Mago executa sozinho tem um ▶** (Home, Recomendações e Execução; "Atualizar tudo" também): ele lê o Windows de novo, mostra o que vai mudar, só executa depois da sua confirmação, confere o resultado e permite desfazer. Onde o ajuste é seu (aplicativos de inicialização, armazenamento, gráficos, segurança, atualização do Windows), o ▶ **abre a página certa das Configurações** | Só estão automatizados os ajustes com valor e comando documentados pela Microsoft; o resto continua guiado. A Lixeira real **não foi esvaziada** nos testes |
| **Manter-me conectado (Fase 11):** caixa no login, desligada por padrão. A sessão sobrevive a fechar o app e a desligar o PC: o banco guarda só o hash de um token, e o token fica cifrado pelo Windows. Vale 30 dias sem uso (no máximo 90) e termina ao sair, ao trocar a senha ou em *Configurações* | Não foi testada em outro usuário do Windows nem em outro computador |
| **Apresentação inicial e escolha do jogo (Fase 11):** no primeiro acesso, 6 passos curtos (dá para pular) e a escolha do jogo (VALORANT, Fortnite, Warzone, ARC Raiders, GTA V e FiveM, CS2, jogos de história); aparece uma vez por conta e dá para rever. Nas *Configurações* há uma seção para trocar de jogo, e as recomendações se ajustam na hora | Os emblemas dos jogos são monogramas do Mago: os logotipos oficiais são marcas registradas e não são reproduzidos |
| **Cuidados com o PC (Fase 11):** aba com 8 boas práticas, 6 categorias de programas para evitar ou usar com cautela e 4 que costumam não fazer diferença; cada item diz por quê, o que fazer e a fonte oficial ou que é observação do Mago | Nenhum programa de terceiros é citado pelo nome nem chamado de nocivo pela categoria; não há página da Microsoft sobre "limpadores de registro" (dito na tela) |
| **Atualizar tudo e o ▶ de cada programa (Fase 11):** em *Atualizações*, mostra a lista do que o winget atualizaria, o comando exato e os avisos, e **só depois da sua confirmação** roda um único `winget upgrade --all` — ou, pelo ▶ de uma linha da tabela, `winget upgrade --id <programa> --exact` só para aquele programa —, com o programa atual, o resultado de cada um e o resumo. O resultado vem de uma **nova listagem do winget**, não do que a saída afirma | O `winget upgrade` real **não foi executado neste PC** sem a sua autorização (ver Avisos). Nunca desinstala, nunca aceita contratos por você e só vê o catálogo "winget" |
| **Identidade nova e ferramentas (Fase 14):** logo, ícone e papel de parede saem de um só desenho vetorial ([src/shared/brand-mark.ts](src/shared/brand-mark.ts)); **Modo Jogo** (fecha navegadores com todos os processos e apps de segundo plano de uma lista fixa, nunca os de conversa, e reabre depois); **Limpeza** (temporários alvo por alvo, dispositivos desconectados e desinstalador com limpeza de sobras, que vão para a Lixeira e ganham cópia do registro); **Ajustes de vídeo** (MPO, com desfazer); **Instalação limpa** (baixa o Rufus oficial com hash conferido e guia o pen drive conforme o seu PC); **papel de parede do Mago** como última alteração da otimização, com desfazer; seção **"Neste PC"** no Modo Extremo, que confere a receita Mago Tweaks e reaplica o que saiu | Fechar apps, remover dispositivos, desinstalar, baixar o Rufus e aplicar o papel de parede **não foram executados de verdade neste PC** (ver Avisos) |
| **Receita adaptada, apps do Windows e Placar de FPS (Fase 15):** o Modo Extremo lê o PC e adapta a receita (mantém o antivírus e as proteções; a receita exata é só do administrador); a **Instalação limpa** vem em duas partes (antes de formatar e depois de instalar), recomenda a edição e a versão do Windows para o PC e baixa o Rufus e a **ISO oficial da Microsoft**, conferindo o SHA-256 publicado por ela; a **Limpeza** ganhou a aba **Apps do Windows** (remove só da sua conta, nada marcado por padrão, com Reinstalar); o **Placar de FPS** mede o FPS no jogo com o PresentMon da Intel (FPS médio, 1% e 0,1% baixos), compara duas medições e salva o placar num arquivo para comparar depois de formatar | Aplicar o ReviOS, baixar a ISO inteira, remover apps e medir o FPS **não foram executados de verdade neste PC** (só leitura, simulação e testes; ver Avisos) |
| Banco SQLite local com migrações; testes unitários, de integração e de ponta a ponta | |

**O app só altera o Windows depois do seu ▶ e da sua confirmação**, e o catálogo fixo tem 14 alterações que ele executa sozinho: ativar o TRIM, remover o
limite do estado máximo do processador, trocar o plano de Economia de energia pelo Equilibrado, ativar o plano **Alto desempenho**
(opcional, em desktop, com custo de energia e calor), ligar o **Modo de Jogo**, limpar temporários antigos e esvaziar a **Lixeira**
(as duas não podem ser desfeitas e exigem uma confirmação própria), os três grupos de **serviços** (nível Avançado), a **aceleração do mouse** e a
**suspensão seletiva de USB** (perfil Jogos), os **efeitos visuais** e o **papel de parede do Mago** (sempre por último). Mais a atualização de programas pelo winget ("Atualizar tudo"),
as ferramentas da Fase 14 e o Modo Extremo, cada um com a sua própria confirmação. O que ainda não existe (o instalador) aparece como "planejado" em vez de dados de exemplo. A lista de funcionalidades e seus estados está em
[src/shared/features.ts](src/shared/features.ts) e é a mesma exibida dentro do app.

## Como as recomendações funcionam

Cada regra olha dados verificados do **seu** computador e escolhe uma estratégia por fabricante e componente: o mesmo problema
gera recomendações diferentes em AMD e Intel (XMP × EXPO, microcódigo × pacote de chipset) e em NVIDIA e Radeon (Reflex ×
Anti-Lag). Toda recomendação traz as sete informações exigidas antes de qualquer alteração (o que muda, por quê, benefício,
riscos, reinício, reversibilidade e como restaurar), as evidências com selo, a compatibilidade checada e fontes **oficiais**
(Microsoft, NVIDIA, AMD, Intel). O que não pôde ser avaliado aparece como "não avaliado", nunca como palpite, e **ganhos de
desempenho nunca são prometidos**. Catálogo completo: [docs/regras-e-fontes.md](docs/regras-e-fontes.md).

## Como a execução funciona

Para cada alteração aprovada, o Mago: **(1)** lê o estado real do Windows agora e pula o que já não faz sentido, **(2)** aplica
com um script auditável (SHA-256 conferido, conteúdo visível antes da aprovação), **(3)** **confere com uma nova leitura**, sem
confiar só na resposta do script, e **(4)** desfaz sozinho se a conferência não bater. Pede administrador (UAC) só para o que
exige, e o processo elevado confere o hash do script *dentro* dele. O ponto de restauração é um complemento: o Windows limita a
um por dia, e se o pedido não puder ser atendido a execução para antes de alterar qualquer coisa. Detalhes e limites em
[docs/arquitetura.md](docs/arquitetura.md).

## Como os perfis e os níveis funcionam

São duas escolhas independentes, na página *Perfil e nível*: o **perfil** diz **para quê** (Trabalho, Jogos ou Uso geral) e o **nível**
diz **até onde** o Mago pode ir (Básico, Intermediário e Avançado, cumulativos). O perfil Jogos pede o jogo (VALORANT, Fortnite,
Call of Duty: Warzone, ARC Raiders, GTA V / FiveM, Counter-Strike 2 ou jogos offline); o jogo só vale no perfil Jogos e fica
guardado se você trocar de perfil. Para cada jogo o Mago mostra o que **a fonte oficial publica** (RAM, VRAM, espaço, SSD, Windows,
TPM 2.0 e Secure Boot, cada um com o link da fonte) e compara com o **seu** computador; o que o fabricante não publica aparece como
"não listado". **Ele não compara modelos de processador nem de placa de vídeo** (mostra a lista oficial para você conferir), e
recomendações que o jogo não suporta (por exemplo o NVIDIA Reflex no ARC Raiders, que não consta na lista oficial) saem do plano
com o motivo, em vez de sumirem. Os emblemas dos jogos são **originais** (monograma e cor): logotipos oficiais são marcas
registradas e não são usados. O perfil Trabalho tem regras próprias (programas pesados abertos, tempo sem reiniciar) que são só
manuais e usam limites que são **critério do Mago**, declarados como tal. Detalhes em
[docs/regras-e-fontes.md](docs/regras-e-fontes.md) e [docs/arquitetura.md](docs/arquitetura.md).

## Como as atualizações funcionam

A página *Atualizações*, no Windows Update e nos drivers, **só detecta e guia**. Sem nenhuma permissão, ela lê **só o computador**: versão do Windows, últimas atualizações que o Windows registra, estado dos serviços e as
políticas documentadas do Windows Update (por exemplo, "não incluir drivers com as atualizações"), mais a versão e a data do driver de vídeo da última análise. Com a permissão
**"Ferramentas da Microsoft"** (separada da das notas dos jogos e desligada por padrão), os botões *Procurar atualizações do Windows* (busca do Windows Update Agent, só metadados) e *Verificar programas com o winget* (só a
listagem do catálogo "winget") passam a funcionar; **quem se conecta é a ferramenta**, e a tela diz a quem antes de você ligar. **O Mago nunca baixa nem instala atualizações do Windows nem drivers, e nunca aceita termos por você**: para esses, ele abre Configurações > Windows
Update ou leva à página oficial do fabricante do driver. Para **programas**, mostra o comando que **você** pode rodar (`winget upgrade --id <id> --source winget`) ou, desde a Fase 11, o botão *Atualizar tudo* (abaixo). Os resultados das verificações (inclusive a lista de programas instalados) ficam só na memória.
Em um teste real neste PC, a busca do Windows Update listou drivers mesmo com a política "não incluir drivers" ativa: a política só impede que eles venham **junto das atualizações de qualidade**, e a tela diz isso.
Fontes e limites em [docs/regras-e-fontes.md](docs/regras-e-fontes.md).

## Como o "Atualizar tudo" e o ▶ de cada programa funcionam (Fase 11)

1. Você clica em *Atualizar tudo* (todos os programas da lista) ou no ▶ de uma linha da tabela (só aquele programa). Precisa da permissão "Ferramentas da Microsoft" e do winget no PC; sem o winget, a tela explica como obtê-lo e não executa nada.
2. O Mago faz uma listagem **nova** do winget e abre uma janela com os programas (nome, versão instalada → disponível), o **comando exato** e os avisos (leva minutos, feche os programas da lista, não feche o Mago, o Windows pode pedir administrador). No ▶ de uma linha, o programa só segue se o winget **ainda o listar**; senão, a tela diz que ele já não aparece. A caixa de **aceitar os contratos de licença vem desmarcada**; só marcada o comando leva `--accept-package-agreements`.
3. Só quando você clica em *Atualizar agora*, roda **um único** `winget upgrade --all --source winget --disable-interactivity` (ou, no ▶ de uma linha, `winget upgrade --id <programa> --exact --source winget --disable-interactivity`; `--id` limita a atualização àquele identificador e `--exact` impede que ele case por pedaço do texto). Nunca `--force`, `--uninstall-previous`, `--include-unknown` nem aceitar termos de fonte. Enquanto roda, o botão fica desabilitado, o menu mostra "atualizando", e o Mago recusa outra atualização, verificação, análise, otimização, sair da conta e excluir a conta; fechar o Mago pergunta antes.
4. Ao terminar, o Mago faz **outra listagem do winget**: o programa que saiu da lista foi atualizado; o que continua nela não foi, mesmo que a saída diga "Successfully installed". A tela mostra atualizados, falhas e ignorados, com o motivo de cada um em português, e o resultado da **última** operação fica guardado na sua conta. Se a nova listagem falhar, a tela diz que o resultado **não foi conferido**.

Fontes, limites e o que foi testado em [docs/regras-e-fontes.md](docs/regras-e-fontes.md).

## Como as notas dos jogos e a consulta à internet funcionam

**Por padrão o Mago não faz nenhuma conexão.** A aba *Patch notes dos jogos* só consulta a internet depois que **você** liga a chave
*Consulta à internet* (na própria aba ou em *Configurações*), e antes de ligar ela mostra os endereços e o que é enviado. Só o processo
principal se conecta (a interface continua sem rede), a **dois endereços exatos**: a API de notícias da Steam (`api.steampowered.com`) e o fórum
oficial da Cfx.re (`forum.cfx.re`). Os pedidos não levam cookies, credenciais nem dado nenhum seu; o servidor da fonte vê o endereço de IP da sua internet e o nome
do programa com a versão. A permissão é conferida **antes de cada pedido**, redirecionamentos para fora da lista são recusados, e respostas grandes
ou que não sejam JSON são descartadas. Há um **registro, só na memória, de toda consulta feita** (em *Configurações* e na aba). A tela mostra o título, a
data e as **primeiras linhas** de cada publicação, com o link para a nota completa; ela diz quando uma fonte publica **anúncios** (que misturam
notas, eventos e avisos) em vez de notas de atualização, e quando uma fonte só abre o link, com o motivo. As notas lidas ficam guardadas por conta (dá
para apagar) e atualizam sozinhas no máximo de hora em hora (e "Atualizar agora" no máximo a cada minuto). O Mago não é afiliado às empresas citadas.
Fontes e termos em [docs/regras-e-fontes.md](docs/regras-e-fontes.md); dados e privacidade em [docs/privacidade-e-dados.md](docs/privacidade-e-dados.md).

## Como o monitoramento funciona

A página *Monitoramento* **só lê**. Ao abrir, o Mago inicia um leitor (`resources/scripts/monitor-sampler.ps1`, somente leitura, com o
SHA-256 conferido como os demais scripts) que escreve uma leitura a cada 2 s; ao sair da página, pausar, sair da conta, começar uma
análise ou fechar o app, o leitor é encerrado (um teste confere no Windows que nenhum processo sobra). As leituras ficam só na memória.
**Uma leitura ou tem valor medido, ou diz por que não tem**: nunca um número inventado, estimado em silêncio ou copiado de outro sensor.
A frequência atual da CPU é uma **estimativa** (nominal × desempenho do processador) e vem rotulada assim. A associação entre um contador
de GPU do Windows e a GPU usa uma propriedade de dispositivo (`Gpu_Luid`) que a Microsoft não documenta nas páginas que o Mago leu; foi
conferida neste PC contra o `nvidia-smi`. As **medições** de 30 s guardam média, mínimo e máximo; a comparação lista as otimizações
reais do Mago aplicadas entre as duas e avisa que uma diferença não prova a causa. O próprio leitor custa processador: medido uma vez
neste PC, cerca de 5% de UM núcleo (≈0,2% de um processador de 24 threads), contando o PowerShell e o serviço WMI. Fontes e limites em
[docs/regras-e-fontes.md](docs/regras-e-fontes.md).

## Como os tutoriais funcionam

Cada recomendação manual leva a um tutorial (página *Tutoriais*). **Todo passo cita uma página oficial** (Microsoft, NVIDIA, AMD,
Intel e, para a BIOS, ASUS), com a data em que foi conferida, e os nomes de menu, botão e opção aparecem como a página os escreve
(em inglês). O que não vem de página oficial aparece como *Observação do Mago*, rotulada como tal. O tutorial escolhe sozinho a
variante do **seu** hardware; as que não valem para ele não aparecem. **Os menus de BIOS só existem para fabricantes de placa cuja
página oficial o Mago conseguiu ler por inteiro (hoje, só a ASUS)**: para MSI, Gigabyte, ASRock e outras marcas ele mostra o passo
a passo geral e manda ao manual do modelo. `npm run check-sources` confere, com internet, que cada nome de tela ainda aparece na
página citada. Os tutoriais só leem e explicam: **não executam nada**. Detalhes em [docs/regras-e-fontes.md](docs/regras-e-fontes.md).

## Como a análise funciona

Quatro scripts PowerShell **somente leitura** (em [resources/scripts](resources/scripts)) mais o `nvidia-smi` coletam os
dados em paralelo (~7 s). O TypeScript normaliza tudo em fatos com selo de confiança:

- **Verificado:** lido direto do Windows ou de uma ferramenta oficial.
- **Estimado:** deduzido de outros dados; a nota diz como e quais os limites (ex.: arquitetura do CPU pela tabela de
  família/modelo, Resizable BAR pelo tamanho da janela BAR1, perfil XMP/EXPO pelas velocidades da memória).
- **Indisponível:** não foi possível obter; a nota diz por quê. O app nunca preenche o vazio com um palpite.

Segurança da coleta: cada script tem o SHA-256 conferido contra o valor registrado no build antes de executar; o
PowerShell é chamado por caminho fixo do sistema; nenhum argumento vem da interface; os scripts não gravam nada e não
acessam a rede (um teste automatizado barra comandos que alterem o sistema). Detalhes em
[docs/arquitetura.md](docs/arquitetura.md).

## Requisitos

- Windows 10/11 (64 bits)
- Node.js 24 ou mais novo e npm 11
- Não é preciso compilador C++: o projeto não usa módulos nativos (SQLite vem embutido no Node/Electron)

## Instalar e executar

```bash
npm install
npm run setup     # baixa o binário do Electron (a partir da v44 ele não vem no npm install)
npm run dev       # interface com recarga automática + Electron
```

Observação: o npm 11 bloqueia scripts de instalação por padrão (`allowScripts`). Isso é intencional e nada neste projeto
depende deles.

## Testar

```bash
npm test                  # testes unitários (Vitest): contas, IPC, banco, normalização da análise, executor de scripts
npm run test:integration  # executa a análise REAL neste computador (somente leitura) e confere privacidade e consistência
npm run typecheck         # TypeScript (processo principal e interface)
npm run check-sources     # com internet: cada fonte responde, ainda contém as frases citadas e os nomes de tela dos tutoriais aparecem nela
npm run e2e               # compila e roda o roteiro no Electron real, com análise real; gera capturas em e2e-output/
npm run e2e:packaged      # abre o app EMPACOTADO (release/win-unpacked, depois de npm run pack) e confere o essencial
```

`npm run e2e` abre a janela do app por uns 5 minutos com um **perfil temporário** (nada do seu perfil real é
usado nem alterado). Não clique na janela enquanto ele roda.

## Compilar

```bash
npm run build     # dist/main, dist/preload, dist/renderer
npm start         # abre o app compilado
```

Instalador para Windows (electron-builder, NSIS):

```bash
npm run dist      # compila e gera release/Mago-Setup-<versão>.exe (a primeira vez baixa as ferramentas do instalador)
npm run pack      # só a pasta release/win-unpacked, sem o instalador
npm run icon      # regenera build/icon.ico e build/icon.png a partir de build/icon.svg
npm run verify:installer   # extrai o instalador (sem instalar) e confere que é idêntico ao app testado; imprime o SHA-256
```

O instalador **não é assinado**: o SmartScreen avisa na primeira execução. Instalação, conferência do SHA-256, atualização,
desinstalação e o que não foi testado: [docs/instalacao.md](docs/instalacao.md).

## Estrutura

```
src/
  shared/     contratos usados pelos dois lados: IPC, tipos da análise, política de senha, inventário de dados
  main/       processo principal (Electron): banco, contas, IPC, janela, segurança
    scan/     análise do computador: executor de scripts, normalização, observações, persistência
    engine/   motor de recomendações: regras por fabricante, catálogo de fontes oficiais, preferências
    monitor/  monitoramento (Fase 8): leitor contínuo somente leitura, conversão das leituras, medições e comparação
    net/      única porta de saída de rede (Fase 9): endereços exatos, permissão por pedido, registro; a permissão da conta
    patchnotes/ notas dos jogos (Fase 9): fontes por jogo, leitores da Steam e da Cfx.re, cache e abertura de publicações
    updates/  atualizações (Fase 10): leitura local, busca do Windows Update, winget (listagem), guia para GPUs e drivers; "Atualizar tudo" (Fase 11)
    auth/     contas locais, política de senha e sessão mantida (Fase 11: token cifrado pelo Windows, hash no banco)
    onboarding/ apresentação inicial concluída (Fase 11)
    care/     conteúdo da aba Cuidados com o PC (Fase 11), com as fontes oficiais de cada item
    actions/  execução (Fase 3): catálogo fixo de ações, executor, elevação por UAC, histórico
    tutorials/ tutoriais (Fase 5): passo a passo por variante, escolha pelo hardware, serviço somente leitura
    extreme/  Modo Extremo: manifesto fixo, baixador com hash, ReviOS/AME, ajustes agressivos, receita "Neste PC"
    tools/    ferramentas (Fases 14 e 15): Modo Jogo, Limpeza, apps do Windows, Instalação limpa (Rufus e ISO) e a cópia do papel de parede
    fps/      Placar de FPS: PresentMon fixado por hash e o resumo do CSV
  preload/    ponte mínima e tipada entre a interface e o processo principal
  renderer/   interface React (páginas, componentes, estilos)
build/        ícone do app (SVG de origem e versão recortada para 16-32 px, .ico de 7 tamanhos e .png)
resources/
  scripts/    28 scripts PowerShell: coleta e monitoramento (somente leitura), ações (check/apply/revert/-DryRun), Modo Extremo
              (extreme-) e ferramentas (tool-); ASCII, com hash conferido
  brand/      papel de parede do Mago (3840×2160)
tests/        unitários (main/shared), fixtures anonimizadas e integração
scripts/      build, modo dev, teste de ponta a ponta, verificação de fontes e captura de fixtures
docs/         arquitetura e privacidade
```

## Documentação

- [docs/arquitetura.md](docs/arquitetura.md) — decisões técnicas e o porquê de cada uma
- [docs/instalacao.md](docs/instalacao.md) — instalar, conferir o SHA-256, SmartScreen, atualizar, desinstalar e gerar o instalador
- [docs/regras-e-fontes.md](docs/regras-e-fontes.md) — cada regra de recomendação, quando dispara e em que fonte oficial se apoia
- [docs/privacidade-e-dados.md](docs/privacidade-e-dados.md) — o que é armazenado, para quê e como é protegido

## Avisos

- **Fase 15, o que foi e o que não foi exercitado de verdade:** a leitura da receita adaptada (`extreme-facts.ps1`) e a lista de apps do Windows (`tool-apps.ps1`) rodaram de verdade neste PC, **só lendo**; remover apps foi exercitado só em `-DryRun`. O Fido pediu de verdade à Microsoft o link da ISO (com a sua autorização), mas a ISO inteira (cerca de 7 GB) **não foi baixada** nos testes, e o ReviOS **não foi aplicado**. O Placar de FPS foi testado com um CSV no formato do PresentMon 2.6.1 e um PresentMon simulado; o hash e o tamanho do PresentMon conferem com o digest do release oficial. **Não foram testados:** Windows 10, notebook, GPU só AMD ou Intel e UAC ligado (o UAC deste PC está desligado).
- **Fase 14, o que foi e o que não foi exercitado de verdade:** neste PC, as ferramentas novas rodaram **só lendo ou simulando** (`check` e `-DryRun`): o Modo Jogo listou os apps abertos (um navegador com 24 processos e um app de voz como protegido), a Limpeza listou os temporários, 7 dispositivos desconectados e 123 programas, e o papel de parede leu os 2 monitores. **Nada foi fechado, removido, desinstalado ou trocado**, o Rufus **não foi baixado** e o papel de parede **não foi aplicado** sem a sua autorização. O que altera o Windows foi exercitado num Windows simulado (testes unitários) e o e2e confere que o papel de parede deste PC continua o mesmo no fim. O instalador foi refeito em 2026-11-30 e instalado neste PC no lugar da versão de 2026-11-17 (ver docs/instalacao.md).
- **Modo Extremo (Etapa 5), o que foi e o que não foi exercitado de verdade:** o Modo Extremo é uma aba separada, atrás de um aviso forte e de uma frase digitada (`EU ENTENDO OS RISCOS`), que aplica a receita **Mago Tweaks** (a otimização "pesada"): o **ReviOS** pelo motor **AME** (ambos de terceiros, código aberto, baixados dos sites oficiais com o **SHA-256 fixado e conferido**) e, por cima, ajustes agressivos (GPU no máximo, mitigações Spectre/Meltdown, UAC, MPO e o núcleo do Windows na memória) e uma limpeza. **Remove o antivírus e outras proteções, exige reinícios e não tem desfazer no todo** (só os cinco ajustes de registro têm). Foi exercitado de verdade, **só lendo e simulando, sem alterar este PC**: os scripts `extreme-tweaks.ps1`, `extreme-clean.ps1` e `extreme-defender.ps1` foram rodados em `check` e `-DryRun` (inclusive pelo caminho elevado, lendo os bytes como *scriptblock*), o baixador foi testado com um servidor falso (tamanho/hash certos, trocados e redirecionamento para fora da lista) e a lógica do serviço num Windows simulado. **Não foi exercitado num PC comum** (este já está com o ReviOS aplicado): aplicar o ReviOS de verdade e os reinícios do AME **só fazem sentido num Windows novo** e dependem de a pessoa desligar à mão as quatro chaves da Segurança do Windows (a Proteção contra Adulteração a Microsoft não deixa nenhum programa desligar). O instalador foi refeito em 2026-11-30 e instalado neste PC no lugar da versão de 2026-11-17 (ver docs/instalacao.md). Nunca entra no plano automático nem no perfil Trabalho.
- **Fase 11, o que foi e o que não foi exercitado de verdade:** a Home, o ▶, os ajustes guiados, a aba Cuidados, a apresentação inicial, a troca de jogo e o "Manter-me conectado" foram conduzidos no Electron
  de verdade (326 verificações) e **no app empacotado** (72 verificações, com o cofre de credenciais do Windows de verdade: a sessão sobreviveu a fechar e reabrir o app, "Esquecer este computador" e a troca de
  senha apagaram o arquivo do token, e um arquivo adulterado foi recusado; e um banco com uma análise de formato antigo, como o de quem atualiza, abre sem quebrar nenhuma página). A leitura da Lixeira foi conferida contra uma contagem independente (os pares `$I`/`$R` de cada unidade), e a janela do ▶ rodou neste PC
  **só lendo o Windows**, e foi cancelada (no app empacotado) ou rodou em **simulação** (`-DryRun`, no roteiro do Electron): **nenhuma alteração foi aplicada ao Windows deste computador**. As três ações novas (plano Alto desempenho, Modo de Jogo e esvaziar a Lixeira) foram exercitadas num Windows
  simulado e, no Modo de Jogo, gravando e desfazendo de verdade numa chave **descartável** (`HKCU\Software\MagoTest\…`, nunca na chave real). **O "Atualizar tudo" e o ▶ de cada programa foram conduzidos com um winget
  de teste** (um executável pequeno, compilado na hora, que escreve a saída no formato do winget e não instala nada) no lugar do real: o `winget upgrade` real **não foi executado** (ele atualizaria os seus programas), e
  **a Lixeira real não foi esvaziada**. Para um programa isolado (`--id`), o formato da saída do winget (sem o "(n/N)") é uma **suposição do Mago**, tratada nos dois formatos e ainda não vista numa execução real.
  Contas criadas antes da Fase 11 veem a apresentação inicial uma vez. Os emblemas dos jogos são monogramas do Mago, não os logotipos oficiais. Na aba Cuidados, a Microsoft não tem uma página sobre "limpadores de
  registro" (a tela diz isso) e os artigos arquivados são rotulados como tal. O teste de ponta a ponta abre janelas no topo por uns 5 minutos. **O instalador novo (com a Fase 11) foi instalado de verdade neste PC,
  por cima da instalação anterior, com a autorização do usuário** (arquivos idênticos aos testados, banco migrado do esquema 5 para o 7 sem perda); **o desinstalador e a atualização de uma versão para outra
  não foram repetidos com ele** (ver [docs/instalacao.md](docs/instalacao.md)).
- **Fase 6, o que foi e o que não foi exercitado de verdade:** o ciclo **instalar → abrir → atualizar → abrir → desinstalar** foi
  executado de verdade neste computador (Windows 11), com a sua autorização, comparando o Windows antes e depois: o estado final
  ficou idêntico ao inicial (os dados do app, criados pelo próprio teste e sem nenhuma conta, foram removidos), e nenhuma otimização
  foi aplicada. O teste achou um defeito (o desinstalador deixava uma cópia de 98 MB do instalador em `%LOCALAPPDATA%\mago-updater`),
  corrigido em `build/installer.nsh` e retestado. **Não foram testados:** o modo "todos os usuários" (o UAC desta máquina está
  desligado), pasta de instalação diferente, instalação silenciosa, Windows 10, 32 bits e ARM64, nem o SmartScreen com um arquivo
  baixado da internet.
- **Fase 10, o que foi e o que não foi exercitado de verdade:** a leitura local, o `winget upgrade` e a busca do Windows Update foram executados de verdade neste PC (Windows 11, winget 1.29), e cada resultado foi
  conferido contra uma leitura independente (serviços, políticas e atualizações instaladas pelo próprio Windows; os identificadores de pacote do winget por outra extração do texto); nada foi instalado, e os KBs instalados
  ficaram iguais antes e depois. **A busca do Windows Update iniciou o serviço do Windows Update** (que estava parado, como a tela avisa). **Limites:** a versão mais nova do driver de vídeo **não** é consultada; o winget só lê o
  catálogo "winget" (programas da Microsoft Store atualizam pela loja); "nenhum programa a atualizar" é interpretação do Mago (código `0x8A150014`); **não foram testados** servidor WSUS, proxy, conta sem administrador, Windows 10 nem
  GPU de outro fabricante como única GPU. O Mago não instala nada de propósito.
- **Fase 9, o que foi e o que não foi exercitado de verdade:** as 4 fontes lidas sozinhas foram lidas de verdade (Steam: CS2, ARC Raiders, GTA V; fórum
  da Cfx.re), com o código do app, e a publicação mais recente de cada uma foi conferida contra a mesma fonte lida **por fora** do app; a tela foi conduzida
  com a chave desligada (zero pedidos, observado pela sessão de rede e pela interface) e ligada (exatamente 1 pedido por fonte). **Limites:** o que a
  Steam publica para o GTA V são eventos do GTA Online, não notas de atualização; o Mago mostra só o começo do texto (o resto está na publicação oficial);
  o formato das APIs pode mudar (a tela então diz que não conseguiu ler e aponta o link; `npm run check-sources` confere os feeds); as notas de VALORANT, Warzone e
  Fortnite **não** são lidas (só link); a Epic bloqueia programas, então a página do Fortnite foi confirmada por uma pessoa em um navegador e o Mago
  não confirmou nela uma categoria só de notas de atualização. **Não foi testado:** conexão atrás de proxy corporativo, internet instável ou
  bloqueio por país.
- **Fase 8, o que foi e o que não foi exercitado de verdade:** o leitor real foi executado neste computador (Windows 11, Ryzen 9 7900X, GeForce
  RTX 5060 + Radeon integrada, 2 NVMe), e cada número foi conferido contra leituras **independentes** (nomes de GPU e de disco pelo
  Windows, RAM pelo Node, memória e temperatura da GPU pelo `nvidia-smi`, temperatura dos discos por `Get-StorageReliabilityCounter`).
  **Não foram testados:** GPU AMD ou Intel como única GPU, PC com mais de uma GPU NVIDIA, notebooks (bateria, ventoinha da GPU ausente),
  Windows 10, e o leitor **sem administrador** (o UAC desta máquina está desligado, então tudo roda elevado: a temperatura dos discos pode
  exigir administrador em outros PCs, e a tela diria "Indisponível"). A temperatura da CPU e as ventoinhas da placa-mãe não são lidas;
  o monitoramento não mede o FPS nem a latência dos jogos: só mostra uso, frequência, temperatura e consumo (o FPS fica no Placar de FPS, da Fase 15).
- **Fase 7, o que foi e o que não foi exercitado de verdade:** o teste de ponta a ponta (124 verificações) escolheu perfis e jogos
  na interface e conferiu o que aparece contra o Windows lido **por fora do app** (RAM pelo WMI, Secure Boot pelo
  `Confirm-SecureBootUEFI`); nada foi aplicado ao Windows. **Limites:** os requisitos dos jogos vêm das páginas oficiais conferidas em
  2026-10-12 e podem mudar (`npm run check-sources` relê as que um robô consegue abrir); as páginas da Epic sobre TPM, Secure Boot
  e anti-cheat só abrem em navegador e foram conferidas por uma pessoa; o Mago não diz se o seu processador ou a sua placa de
  vídeo atendem ao jogo, só mostra a lista oficial; as 6 garantias do modo Trabalho são verificadas nos scripts do catálogo fixo
  de ações (inclusive com defeitos injetados de propósito), mas o Mago não mede o efeito sobre o desempenho. Nenhum ganho de FPS é
  prometido.
- **Fase 5:** nenhum procedimento de BIOS foi executado neste computador; os tutoriais foram escritos a partir das páginas oficiais
  e testados como texto. A conferência automática prova que cada **nome** de tela aparece na página citada, não que a **ordem dos
  passos** vale para o seu modelo de placa: as páginas da ASUS usam uma placa de exemplo e avisam que menus e telas variam.

- O projeto está dentro de uma pasta do OneDrive. Ele funciona, mas `node_modules` tem milhares de arquivos e o OneDrive
  vai tentar sincronizá-los. Se notar lentidão, mova o projeto para fora do OneDrive (por exemplo `C:\dev`).
- A coleta **sem** privilégios de administrador não pôde ser testada na máquina de desenvolvimento (o UAC está
  desativado nela, então todo processo roda elevado). O código trata cada leitura opcional como "indisponível" quando
  falha, e isso é coberto por testes com dados simulados, mas não foi observado num Windows com UAC ativo.
- **Fase 3, o que foi e o que não foi exercitado de verdade:** a limpeza de temporários foi executada de verdade, mas só num
  perfil de usuário falso; TRIM, plano de energia e ponto de restauração foram validados com um Windows simulado, `-DryRun` e
  leituras reais, **sem alterar este computador**. O botão "Não" do UAC está coberto por testes com um lançador falso, mas não
  foi visto num UAC real (o UAC desta máquina está desativado). Se quiser validar a aplicação real no seu PC, isso exige a sua
  autorização explícita.
