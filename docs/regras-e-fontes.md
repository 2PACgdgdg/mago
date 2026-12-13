# Regras de recomendação e fontes oficiais

Este documento lista o que o motor de recomendações do Mago avalia, quando uma regra dispara e em que fonte oficial ela se
apoia. O código está em [src/main/engine](../src/main/engine) e as fontes em
[sources.ts](../src/main/engine/sources.ts). Um teste (`tests/main/docs.test.ts`) falha se uma regra ou uma fonte do código
não estiver aqui. Os tutoriais (seção própria, abaixo) têm testes parecidos: todo tutorial usado por uma regra existe, todo tutorial
é usado por alguma regra e todo passo cita uma fonte do catálogo.

## Como o motor decide

- **Entrada:** a última análise do computador, o **perfil** (Trabalho, Jogos com o jogo escolhido, ou Uso geral) e o **nível** (Básico,
  Intermediário ou Avançado, cumulativos). O perfil decide o que faz sentido; o nível, até onde ir (seção "Perfis de uso").
- **Cada regra** olha dados do computador, nunca valores fixos. Ela pode: recomendar (automática, manual ou "não
  recomendada"), declarar que **está tudo bem**, declarar que **não pôde avaliar** por falta de dado confiável, ou não se
  aplicar (silêncio).
- **Nada é recomendado sem dado verificado.** Recomendações automáticas exigem que a evidência principal seja uma leitura
  (não uma dedução); recomendações manuais que usam dedução dizem isso em uma ressalva.
- **Recomendações de nível acima do escolhido não somem:** aparecem como "disponíveis em níveis mais altos".
- **Sete informações antes de qualquer alteração:** o que muda, por quê, benefício esperado, riscos, reinício,
  reversibilidade e como restaurar. Há também evidências, verificação de compatibilidade, fontes e como medir o efeito depois.
- **Sem promessas de ganho.** Um teste barra frases como "garante" ou "X% mais FPS" em qualquer recomendação.
- **Sem caminhos de menu inventados.** Só `win.gamemode` e `startup.review` citam caminho nas regras, porque a página oficial da
  Microsoft os descreve. Os demais ficam para os tutoriais da Fase 5, em que cada passo cita a sua fonte.
- **Execução:** as automáticas só têm uma ação *catalogada* (`action.id`) e só ficam "executáveis" se o catálogo fixo de
  ações (seção abaixo) a conhece. Quem aplica é o botão **▶** (na Home, nas Recomendações ou na Execução) ou a aprovação individual na página Execução: nos dois casos o Mago
  lê o Windows de novo, mostra o que vai mudar e só executa depois do seu clique de confirmação.

## Regras

| Regra | Nível | Perfis | Resultado possível | Fontes |
|---|---|---|---|---|
| `win.eol` | Básico | todos | manual (Windows 10 sem suporte) | msWin10Eol, msWin10Esu, msWin11Requirements |
| `sec.antivirus` | Básico | todos | manual (nenhum antivírus ativo); "não avaliado" se não há como consultar | msWindowsSecurity |
| `sec.firewall-off` | Básico | todos | manual (firewall desligado) | msFirewall |
| `sec.uac-off` | Básico | todos | manual (UAC desligado) | msUac |
| `storage.disk-health` | Básico | todos | manual (saúde fora de "saudável") | msGetPhysicalDisk |
| `storage.trim-off` | Básico | todos | **automática** (TRIM desligado com SSD) | msFsutil |
| `storage.low-space` | Básico | todos | manual (pouco espaço livre) | msStorageSense |
| `storage.temp-cleanup` | Básico | todos | **automática, irreversível** (temporários grandes) | msStorageSense |
| `storage.recycle-bin` | Básico | todos | **automática, irreversível** (itens na Lixeira); "verificado" com a Lixeira vazia | msClearRecycleBin, msShellSpecialFolders, msStorageSense |
| `startup.review` | Básico | todos | manual (3 ou mais programas opcionais) | msStartup |
| `gpu.no-vendor-driver` | Básico | todos | manual (driver genérico do Windows) | nvidiaDrivers, amdDrivers, intelDrivers |
| `amd.chipset-driver` | Básico | todos | manual (CPU Ryzen sem o pacote de chipset) | amdChipsetInstall, amdChipsetNotes, amdDrivers |
| `gpu.driver-old` | Básico | todos | manual, prioridade baixa (driver com mais de 1 ano) | nvidiaDrivers, amdDrivers, intelDrivers |
| `game.requirements` | Básico | Jogos (com jogo escolhido) | manual, prioridade alta (RAM, VRAM, espaço, SSD ou Windows abaixo do mínimo **oficial** do jogo); "verificado" quando atende | riotValorantSpecs, epicFortniteSpecs, activisionWarzoneSpecs, steamCs2, steamArcRaiders, steamGtaV, fivemRequirements, activisionTpm |
| `work.heavy-processes` | Básico | Trabalho | manual (programas fora do sistema que concentram a memória; limites do Mago); "verificado" sem pressão de memória | msPerfTips |
| `work.restart` | Básico | Trabalho | manual, prioridade baixa (7 dias ou mais sem reiniciar; limite do Mago) | msPerfTips |
| `intel.raptor-microcode` | Intermediário | todos | manual (Intel i5/i7/i9 13ª/14ª geração desktop com microcódigo anterior ao 0x12F) | intelVmin |
| `game.platform-security` | Intermediário | Jogos (com jogo escolhido) | manual (TPM 2.0 e/ou Secure Boot ausentes onde o jogo os exige); "não recomendada" em BIOS legada ou disco MBR | riotValorantSpecs, activisionTpm, activisionWarzoneSpecs, fortniteAntiCheat, epicFortniteTpm |
| `power.cpu-max-limited` | Intermediário | todos | **automática** (limite do processador em desktop; não aparece se o plano ativo é o de Economia de energia) | msMaxPerformance, msPowercfg |
| `power.saver-plan` | Intermediário | todos | **automática** (plano de Economia de energia ativo em desktop) | msPowerPlans, msPowercfg |
| `power.high-performance` | Intermediário | Jogos | **automática, opcional** (plano Equilibrado ativo em desktop; troca energia e calor por desempenho, dito na recomendação); "verificado" se o Alto desempenho já está ativo | msPowerPlans, msPowercfg, msPerfTips |
| `mem.profile` | Intermediário | todos | manual: **EXPO** (AMD AM5/DDR5) ou **XMP** (Intel); "não recomendada" em chipset série H | amdExpo, intelXmp |
| `gpu.rebar` | Intermediário | Jogos | manual, ou "não recomendada" se a plataforma não atende | nvidiaRebar, amdSam |
| `gpu.reflex` | Intermediário | Jogos (só os que constam na lista oficial do Reflex) | manual (NVIDIA GTX 900 ou mais nova); "não recomendada" em GPU anterior | nvidiaReflex, nvidiaReflexGames |
| `gpu.antilag` | Intermediário | Jogos (não nos de história) | manual (Radeon RX 400 ou mais nova); "não recomendada" em GPU anterior | amdAntiLag |
| `input.mouse-acceleration` | Intermediário | Jogos (nunca Trabalho nem Uso geral) | **automática, opcional** (aceleração do mouse ligada, nível 1 ou 2); "verificado" se já está desligada | msSystemParametersInfo, msMouseEvent, msRawInput |
| `win.gamemode` | Intermediário | Jogos | **automática** (Modo de Jogo desligado; a alternativa manual continua no tutorial e na página das Configurações) | msGameMode, msSettingsRefWin11 |
| `visual.effects` | Intermediário | Jogos e Uso geral (nunca Trabalho) | **automática, opcional** (algum dos seis efeitos visuais ligado; o título diz quantos); "verificado" se os seis já estão desligados; "não avaliado" sem leitura | msSystemParametersInfo, msAnimationInfo, msSystemInformation, msPerfTips |
| `gaming.game-dvr` | Intermediário | Jogos | manual: só orientação (Game DVR ligado no seu usuário; o ▶ abre a página "Game DVR" das Configurações); "verificado" se está desligado; "não avaliado" sem valor registrado | msLaunchSettings, msAllowGameDVR |
| `apps.background` | Intermediário | Jogos e Uso geral (o Trabalho tem a regra própria, `work.heavy-processes`) | manual (programas abertos que concentram a memória, com os mesmos limites do Mago); "verificado" sem pressão de memória | msPerfTips |
| `gpu.nvcp-power-mode` | Avançado | Jogos | manual (modo de energia da GPU NVIDIA, em desktop) | nvidiaPowerMode |
| `services.telemetry` | Avançado | Jogos e Uso geral (nunca Trabalho) | **automática, opcional** (DiagTrack com início Automático, ou Manual e rodando); "verificado" se já está desativado; silenciosa se o Windows não tem o serviço | msIotServices, msSetService, msStopService |
| `services.fax` | Avançado | Jogos e Uso geral (nunca Trabalho) | **automática, opcional** (Fax com início Automático, ou Manual e rodando); silenciosa se o Windows não tem o serviço | msIotServices, msSetService, msStopService |
| `services.xbox` | Avançado | Jogos e Uso geral (nunca Trabalho) | **automática, opcional, com confirmação própria** (serviços do Xbox ativos; só executa depois de a pessoa marcar que não usa o Xbox) | msIotServices, msSetService, msStopService |
| `input.usb-selective-suspend` | Avançado | Jogos (nunca Trabalho nem Uso geral) | **automática, opcional** (suspensão seletiva de USB ativada na tomada do plano ativo); "verificado" se já está desativada | msUsbSelectiveSuspend, msPowercfg |
| `input.hags` | Avançado | Jogos (só com placa de vídeo dedicada) | manual: testar o HAGS no estado oposto ao lido (ou conferir, se o estado é desconhecido) | msHagsBlog |
| `input.fullscreen-optimizations` | Avançado | Jogos | manual: só orientação, para quem tem queda de desempenho ou input lag em um jogo | msFullscreenOptimizations |
| `norec.hvci` | Avançado | Jogos | **"não recomendada"** (desativar a integridade de memória) | msMemoryIntegrity |
| `personalize.mago-wallpaper` | Básico | todos | **automática, opcional** (o papel de parede do Mago; roda por último na execução e não é desempenho, o texto diz isso) | msDesktopWallpaper |

## Perfis de uso: Trabalho e jogos (Fase 7)

Há duas escolhas independentes, e elas se **somam**: o **perfil** diz *para que* o PC é usado (o que faz sentido otimizar) e o
**nível** diz *até onde ir* (intensidade e alcance). O nível nunca libera algo que o perfil exclui: por exemplo, no Trabalho os ajustes
de latência de jogos não aparecem em nenhum nível.

| Perfil | O que muda |
|---|---|
| **Trabalho** | Estudo, escritório e produtividade, com segurança e estabilidade em primeiro lugar. Entram as regras `work.*`; ficam de fora as regras de jogos, de GPU para jogos e de latência. |
| **Jogos** + um jogo | Entram as regras de jogos e as que dependem do jogo (requisitos oficiais, TPM e Secure Boot do anti-cheat), e o Reflex e o Anti-Lag são avaliados contra as listas oficiais. O jogo escolhido fica guardado por conta, mas só vale neste perfil. |
| **Uso geral** | As regras gerais, sem foco em trabalho nem em jogos. |

Os objetivos antigos foram migrados ao ler do banco: "produtividade" virou Trabalho e "equilíbrio", Uso geral.

### Jogos: o que vem de página oficial

Cada fato do jogo tem fonte oficial e data de conferência (2026-10-12). O Mago **não inventa** requisitos: onde a fonte não publica um
número, o item aparece como "não listado" e não é comparado.

| Jogo | RAM | VRAM | Disco | TPM 2.0 + Secure Boot | Reflex (NVIDIA) | Anti-Lag 2 (AMD) | Fontes |
|---|---|---|---|---|---|---|---|
| VALORANT (`valorant`) | mín. 4 GB | mín. 1 GB | não listado | obrigatório no Windows 11 | sim | não consta | nvidiaReflexGames, riotValorantSpecs |
| Fortnite (`fortnite`) | mín. 8 GB, rec. 16 GB | rec. 2 GB | SSD NVMe (recomendado) | só nos torneios | sim | não consta | epicFortniteSpecs, epicFortniteTpm, fortniteAntiCheat, nvidiaReflexGames |
| Call of Duty: Warzone (`warzone`) | mín. 8 GB, rec. 12 GB | mín. 3 GB, rec. 8 GB | espaço mín. 116 GB; SSD com 116 GB livres na instalação | obrigatório | sim | não consta | activisionTpm, activisionWarzoneSpecs, nvidiaReflexGames |
| ARC Raiders (`arc-raiders`) | mín. 12 GB, rec. 16 GB | não listado | não listado | não documentado | não consta | não consta | nvidiaReflexGames, steamArcRaiders |
| GTA V / FiveM (`gta-fivem`) | mín. 8 GB, rec. 16 GB | não listado | espaço mín. 129 GB (soma do Mago: GTA V Legacy + FiveM) | não documentado | sim | não consta | fivemRequirements, nvidiaReflexGames, steamGtaV |
| Counter-Strike 2 (`cs2`) | mín. 8 GB | mín. 1 GB | espaço mín. 85 GB | não documentado | sim | sim | amdAntiLag, nvidiaReflexGames, steamCs2 |
| Jogos de história e para um jogador (`single-player`) | não listado | não listado | não listado | não documentado | n/a | n/a |  |

- **Comparação com o seu PC:** só RAM, VRAM (de placa dedicada, com 3% de tolerância porque o driver informa um pouco menos que o tamanho
  de venda), espaço livre, tipo de armazenamento, versão do Windows, TPM e Secure Boot. **O Mago não compara modelos de processador nem de
  placa de vídeo**: as fontes listam modelos, e nenhuma fonte oficial publica uma tabela de desempenho que torne a comparação confiável.
  A lista oficial aparece na tela para você conferir.
- **TPM 2.0 e Secure Boot (`game.platform-security`):** recomendação **manual** (o Mago nunca mexe na BIOS), com os riscos que a própria
  Activision descreve (BitLocker, dual boot, modo UEFI e disco GPT). Se o computador inicia em BIOS legada ou o disco do sistema é MBR, o
  Mago **não recomenda** ligar o Secure Boot, porque isso poderia impedir o Windows de iniciar. O VALORANT só exige no Windows 11 (no
  Windows 10 o Mago diz que não é exigido); o Fortnite só exige nos torneios; o Warzone exige para jogar.
- **Reflex e Anti-Lag:** o Reflex só é recomendado em jogo que consta na lista oficial da NVIDIA, e a recomendação cita a lista. O **ARC
  Raiders não consta** nessa lista (o verificador de fontes acusa se a NVIDIA o incluir), então o Reflex sai das recomendações dele,
  com o motivo à vista na seção "Deixado de fora". Nos jogos de história o Reflex e o Anti-Lag também saem (latência não é a prioridade).
  O FiveM não é o GTA V: a nota diz que a lista da NVIDIA cita só o GTA V.
- **Emblemas:** os logotipos oficiais são marcas registradas dos donos dos jogos e **não** são usados nem baixados; cada jogo tem um
  emblema próprio do Mago (monograma e cor).
- **Prioridade do jogo** (latência, fluidez ou qualidade visual) é uma classificação **do Mago**, não de uma fonte oficial, e só decide
  quais famílias de regras entram.

**Limites declarados na tela:** as páginas da Epic sobre TPM, Secure Boot e anti-cheat (Fortnite) só abrem em um navegador, então o
verificador automático as marca como *não verificável* (conferidas por uma pessoa; a página de requisitos é relida sozinha); o Mago não lê o IOMMU, que a Epic exige nos torneios; para o ARC Raiders não há, nas fontes
legíveis, exigência de TPM/Secure Boot nem de espaço em disco; para o FiveM o espaço em disco é uma soma do Mago (os 125 GB do GTA V Legacy na Steam mais os 4 ou 10 GB que a página do FiveM pede), e a tela diz isso. Em 2026-11-17 a página do FiveM mudou de endereço (para a central de suporte da Cfx.re) e de conteúdo; os números foram atualizados por ela.

### Modo Trabalho: o que ele nunca faz

As regras do Trabalho se apoiam no guia oficial da Microsoft (`msPerfTips`) e são todas **manuais**: o Mago não fecha programas nem
desliga serviços. Os limites numéricos (50% da RAM, 2 GB por programa, 7 dias sem reiniciar) são **critério do Mago**, e cada
recomendação diz isso. Processos do Windows, de segurança e de driver ficam fora das listas (marcados "não proposto"). As garantias
mostradas na tela são conferidas por testes automatizados (`tests/main/work-mode.test.ts`):

1. Não desativa as atualizações do Windows. 2. Não desliga o Defender, o firewall nem o UAC (se estiverem desligados, o Mago recomenda
religar). 3. Não desativa serviços do Windows. 4. Não fecha programas nem encerra processos sozinho. 5. Não altera navegadores, pacotes
de escritório nem outros programas de trabalho. 6. Todo ajuste é explicado, aprovado, registrado e, quando possível, reversível.

Para a 1 e a 3, um teste varre os scripts de ação em busca de comandos que mexam em serviços, no Windows Update, no Defender, no firewall
ou no UAC, e exige que o catálogo de ações tenha só ações revisadas (acrescentar uma obriga a decidir se ela pode chegar
ao modo Trabalho). As três ações de serviços (as únicas autorizadas a usar comandos de serviço, só no script `action-services.ps1`) estão marcadas como **proibidas no modo Trabalho** e um teste confere que nenhum plano do Trabalho as contém. Os testes foram validados injetando defeitos (por exemplo, um `Stop-Service wuauserv` num script de ação), que eles
detectam.

## Ações executáveis (Fase 3)

Cada recomendação automática corresponde a uma ação do catálogo fixo
([src/main/actions/catalog.ts](../src/main/actions/catalog.ts)). A interface só envia o ID da recomendação; o que é executado
vem do catálogo e de um script auditável em [resources/scripts](../resources/scripts) (SHA-256 conferido).

| Ação | Recomendação | Script | Administrador | Desfazer | Comando | Fonte |
|---|---|---|---|---|---|---|
| Ativar o TRIM (`storage.enable-trim`) | `storage.trim-off` | `action-trim.ps1` | sim | sim (guarda o valor anterior) | `fsutil behavior set DisableDeleteNotify 0` | msFsutil |
| Remover o limite do processador (`power.set-max-processor-state`) | `power.cpu-max-limited` | `action-power-max-cpu.ps1` | sim (tratado como exigido) | sim (guarda o valor e o plano) | `powercfg /setacvalueindex <plano> SUB_PROCESSOR PROCTHROTTLEMAX 100` e `powercfg /setactive <plano>` | msPowercfg, msMaxPerformance |
| Limpar temporários (`storage.clean-user-temp`) | `storage.temp-cleanup` | `action-clean-temp.ps1` | não | **não** (arquivos apagados) | apaga de `%TEMP%` os arquivos com mais de 7 dias | msStorageSense |
| Trocar o plano de energia (`power.set-balanced-plan`) | `power.saver-plan` | `action-power-plan.ps1` | sim (tratado como exigido) | sim (guarda o plano que estava ativo) | `powercfg /setactive SCHEME_BALANCED` | msPowercfg, msPowerPlans |
| Alto desempenho (`power.set-high-performance-plan`) | `power.high-performance` | `action-power-high-performance.ps1` | sim (tratado como exigido) | sim (guarda o plano que estava ativo) | `powercfg /setactive SCHEME_MIN` | msPowercfg, msPowerPlans, msPerfTips |
| Modo de Jogo (`gaming.enable-game-mode`) | `win.gamemode` | `action-game-mode.ps1` | **não** (só o seu usuário, HKCU) | sim (guarda o valor anterior) | grava `AutoGameModeEnabled = 1` em `HKCU\Software\Microsoft\GameBar` | msSettingsRefWin11, msGameMode |
| Esvaziar a Lixeira (`storage.empty-recycle-bin`) | `storage.recycle-bin` | `action-empty-recycle-bin.ps1` | não | **não** (o que sai da Lixeira não volta) | `Clear-RecycleBin -Force` | msClearRecycleBin, msShellSpecialFolders |
| Desativar a telemetria (`services.disable-telemetry`) | `services.telemetry` | `action-services.ps1` | sim | sim (guarda o tipo de início e se estava rodando) | `Set-Service -Name DiagTrack -StartupType Disabled` e `Stop-Service -Name DiagTrack -Force` | msIotServices, msSetService, msStopService |
| Desativar o Fax (`services.disable-fax`) | `services.fax` | `action-services.ps1` | sim | sim (idem) | `Set-Service -Name Fax -StartupType Disabled` e `Stop-Service -Name Fax -Force` | msIotServices, msSetService, msStopService |
| Desativar os serviços do Xbox (`services.disable-xbox`) | `services.xbox` | `action-services.ps1` | sim | sim (idem, serviço a serviço) | os mesmos dois comandos para `XblAuthManager`, `XblGameSave`, `XboxNetApiSvc` e `XboxGipSvc` | msIotServices, msSetService, msStopService |
| Desligar a aceleração do mouse (`input.disable-mouse-acceleration`) | `input.mouse-acceleration` | `action-mouse-accel.ps1` | **não** (só o seu usuário) | sim (guarda os dois limiares e o nível) | `SystemParametersInfo(SPI_SETMOUSE, ...)` com o nível de aceleração em 0 | msSystemParametersInfo, msMouseEvent |
| Desligar a suspensão seletiva de USB, na tomada (`input.disable-usb-selective-suspend`) | `input.usb-selective-suspend` | `action-usb-suspend.ps1` | sim | sim (guarda o valor anterior) | `powercfg /setacvalueindex <plano> 2a737441-… 48e6b7a6-… 0` e `powercfg /setactive <plano>` | msUsbSelectiveSuspend, msPowercfg |
| Reduzir os efeitos visuais (`visual.reduce-effects`) | `visual.effects` | `action-visual-effects.ps1` | **não** (só o seu usuário) | sim (guarda quais efeitos estavam ligados) | `SystemParametersInfo(SPI_SET…, 0, FALSE, …)` para cada efeito ligado; para minimizar e restaurar, `SPI_SETANIMATION` com a estrutura `ANIMATIONINFO` | msSystemParametersInfo, msAnimationInfo |
| Papel de parede do Mago (`personalize.mago-wallpaper`) | `personalize.mago-wallpaper` | `action-wallpaper.ps1` | **não** (só o seu usuário) | sim (guarda o papel de parede e a posição de antes) | `IDesktopWallpaper.SetPosition(DWPOS_FILL)` e `SetWallpaper` em todos os monitores, com a cópia da arte na pasta de dados do app. O desfazer devolve a imagem e a posição de cada monitor pelo `IDesktopWallpaper`; quando todos tinham o mesmo arquivo (e ele ainda existe), chama também `SystemParametersInfo(SPI_SETDESKWALLPAPER)`, que grava o caminho no perfil do usuário como o app Configurações faz (sem isso, o valor `WallPaper` ficaria na cópia `TranscodedWallpaper`). Roda **por último** (`runLast`) | msDesktopWallpaper, msSystemParametersInfo |
| Ponto de restauração (não é uma recomendação) | opção na página Execução | `action-restore-point.ps1` | sim | não se aplica | `Checkpoint-Computer -RestorePointType MODIFY_SETTINGS` | msCheckpointComputer, msSystemRestore |

Pontos que as fontes sustentam e que o app respeita:

- O **TRIM** não exige reinício e, sem indicar o sistema de arquivos, o comando vale para NTFS e ReFS v1 (no ReFS v2 o padrão
  é outro). O app lê só a linha `NTFS DisableDeleteNotify`.
- O **`powercfg`** só passa a usar o novo valor depois de `/setactive`. A página não diz se `/setacvalueindex` exige
  administrador; o app **trata como exigido**, o lado seguro (no pior caso, um pedido de UAC a mais).
- O **plano de energia**: a Microsoft descreve o Equilibrado como o padrão ("Default setting") e a Economia de energia como um plano que limita o
  desempenho, "não recomendado sem testes completos". **A tabela está na documentação do Windows Server**; os planos internos têm os
  mesmos nomes no Windows para PC, mas a página não a repete para o cliente, e a recomendação diz isso numa ressalva. Os aliases
  `SCHEME_MAX` (Economia de energia) e `SCHEME_BALANCED` (Equilibrado) são lidos do próprio `powercfg /aliases`, e o app só troca o plano
  se o ativo é exatamente o de Economia de energia: nunca troca planos personalizados.
- O **plano Alto desempenho** (Fase 11): a Microsoft descreve o plano como o que "aumenta o desempenho ao custo de um alto consumo de energia" (para aplicativos de baixa latência e sensíveis a mudanças de desempenho do processador) e o alias `SCHEME_MIN` como o dele; na página de dicas de desempenho, diz que, se o consumo de energia não é problema, o modo de energia "Melhor desempenho" pode ajudar a CPU a render mais. **Mesma ressalva da tabela do Windows Server.** O Mago só ativa o plano se o ativo é o Equilibrado, se o Alto desempenho **existe** neste Windows (alguns computadores o escondem; ele não cria planos) e em desktop; nunca em notebook. O custo (energia, calor, ruído) está dito na recomendação, e o ganho **não é afirmado**.
- O **Modo de Jogo** (Fase 11): a página "Referência das configurações do Windows 11" documenta `HKCU\Software\Microsoft\GameBar\AutoGameModeEnabled` (REG_DWORD, 0 ou 1) como "a chave associada à opção Jogos > Modo de Jogo". O Mago só grava **esse** valor, **só em HKCU** (sem administrador) e **só** quando ele existe e está em 0; sem valor registrado vale o padrão do Windows e nada é criado. Um teste confere que o script não tem nenhum outro caminho de registro, e outro o executa de verdade numa chave descartável (`HKCU\Software\MagoTest\…`), nunca na chave real. O Mago confere o **valor gravado**, não o efeito nos jogos.
- A **Lixeira** (Fase 11): a Microsoft diz que o cmdlet `Clear-RecycleBin` "apaga o conteúdo da Lixeira do usuário atual" e "é como usar Esvaziar Lixeira do Windows". A contagem vem da pasta especial `ssfBITBUCKET` (10) do `Shell.Application`; o **tamanho** que o Windows informa é aproximado (pastas podem vir como 0), e por isso a contagem é o que vale. É **irreversível** e exige a confirmação específica. **Não foi executado de verdade neste computador**: apagaria o conteúdo real da Lixeira de quem testa; o caminho de apagar foi testado no Windows simulado e em `-DryRun`.
- Os **serviços do Windows** (ampliação da otimização, Etapa 1): lista **fixa** de seis serviços em três grupos (`DiagTrack` = telemetria; `Fax`; os quatro do Xbox). A Microsoft os descreve na página de configuração de serviços do **Windows IoT Enterprise**: DiagTrack (início Automático, "OK to disable"), Fax (Manual, "OK to disable") e os do Xbox (Manual, "Should be disabled"). **Essa página é de um contexto empresarial, não do Windows 11 para PC**, e a recomendação diz isso numa ressalva. Regras do Mago:
  - **`SysMain` e `Remote Registry` ficam de fora de propósito**: a mesma página os classifica como "Don't disable". Um teste garante que nenhum dos dois aparece no código nem nos scripts.
  - Só dois comandos, ambos cmdlets documentados: `Set-Service -StartupType Disabled` e `Stop-Service -Force` (este para o serviço agora; ele para também serviços dependentes). **Nada de registro, de `sc.exe` nem de programa externo**, e o nome do serviço nunca vem da linha de comando, só da lista do script.
  - Só propõe quando o serviço está de fato ativo (início Automático, ou Manual e rodando). Já desativado, ausente, "Automático (atrasado)" ou de sistema: não propõe e diz por quê.
  - **Administrador e ponto de restauração obrigatórios.** A caixa do ponto de restauração fica marcada e bloqueada, o processo principal recusa o pedido se vier sem ele, e **se o Windows não conseguir criar o ponto (por exemplo, com a Proteção do Sistema desligada, que é o padrão no Windows 11), o Mago para antes de alterar qualquer serviço e explica**.
  - O grupo **Xbox** só executa depois de a pessoa marcar a confirmação "não uso o app Xbox, o Game Pass nem jogos e recursos que pedem o login do Xbox Live". A simulação não exige a caixa.
  - O script **confere todos os serviços do pedido antes de alterar o primeiro**; se um mudou desde a leitura, nada é alterado e o Mago **não** desfaz por cima da escolha da pessoa. Depois de aplicar, o Mago lê de novo e só diz "aplicado" se o serviço aparece como desativado.
  - **Desfazer** devolve o tipo de início anterior (Automático ou Manual) e inicia o serviço se ele estava rodando. Se a pessoa já mexeu no serviço depois, o desfazer não sobrescreve.
  - **Nunca no perfil Trabalho**, em nenhum nível (garantia nº 3, testada). O ganho é **pequeno e não foi medido**: a recomendação diz isso.
  - **Não foi aplicado de verdade neste computador.** Aqui a telemetria já está desativada e o Fax não existe; só a leitura (`-Mode check`) e a simulação (`-DryRun`) rodaram no Windows real, e o aplicar/desfazer foi testado no Windows simulado.
- O **Input lag** (ampliação da otimização, Etapa 2): uma aba só para o perfil Jogos com cinco itens, sem nenhuma promessa de ganho. O texto de cada regra diz o que as páginas oficiais afirmam e o que não afirmam, e o Mago **não mede latência de entrada**.
  - **Aceleração do mouse.** A Microsoft documenta `SPI_GETMOUSE` e `SPI_SETMOUSE` (três inteiros: dois limiares e o nível de aceleração) e, em `mouse_event`, que com o nível diferente de zero o sistema dobra a distância acima do primeiro limiar (e pode chegar a quatro vezes no nível 2). O Mago troca só o nível para 0, mantém os limiares, confere pela função documentada (valor vivo) e guarda os três valores para desfazer. Foi o **primeiro script de ação a usar `Add-Type`** (o outro é o dos efeitos visuais, da Etapa 3), e só para a chamada fixa de `SystemParametersInfo`: um teste confere a assinatura exata, que há uma só e que o script não toca no registro por conta própria. O nome "Aprimorar precisão do ponteiro" é o da interface do Windows em português; **as páginas lidas não o citam**, e a recomendação diz isso. Que jogos com entrada bruta (`Raw Input`) podem ignorar a configuração é **observação do Mago**, rotulada assim: a página sobre entrada bruta não diz isso.
  - **Suspensão seletiva de USB (na tomada).** O comando `powercfg /SETACVALUEINDEX SCHEME_CURRENT 2a737441-… 48e6b7a6-… 0` e o caminho do Painel de Controle vêm de uma página da Microsoft sobre o **Teams Rooms**, que trata de outro problema (dispositivos USB sem resposta depois de suspender). **Nenhuma página oficial lida diz que isso reduz latência em jogos**, e a recomendação diz isso; é uma fonte estreita. Só o valor da tomada muda (o da bateria não), exige administrador e o **ponto de restauração obrigatório**, como os serviços.
  - **HAGS e otimizações de tela cheia: só orientação.** A Microsoft documenta as duas apenas pela interface (HAGS: Configurações > Sistema > Tela > Gráficos; tela cheia: propriedades do executável, aba Compatibilidade). O valor de registro do HAGS (`HwSchMode`) e a marca de tela cheia **não estão documentados**, então o Mago não os grava. Os textos de 2019 e 2020 são citados como são: a Microsoft diz que quase todos os usuários têm desempenho igual com as otimizações de tela cheia, e o texto do HAGS é de 2020, de quando o recurso era opcional e desligado por padrão (o padrão atual pode ser outro e o Mago não o afirma).
  - **Modo de Jogo** continua sendo a regra `win.gamemode` (Intermediário); a aba só o mostra junto.
  - Os dados novos da análise (esquema 5) são o índice da suspensão seletiva de USB na tomada (`powercfg`) e o nível de aceleração do mouse (registro do usuário, `MouseSpeed`); na hora de executar, o Mago relê o valor vivo.
  - **Não foi aplicado de verdade neste computador:** aqui a aceleração do mouse e a suspensão seletiva de USB (na tomada) já estão desligadas. Só a leitura (`-Mode check`) e a simulação (`-DryRun`) rodaram no Windows real; aplicar e desfazer foram testados no Windows simulado.
- Os **efeitos visuais, o Game DVR e os apps em segundo plano** (ampliação da otimização, Etapa 3):
  - **Efeitos visuais (automática, com desfazer).** A Microsoft diz que os efeitos visuais do Windows 11 podem usar recursos do sistema e que ajustá-los pode melhorar a resposta, e aponta a opção "Adjust for best performance". O Mago faz uma versão **mais estreita**: desliga só seis efeitos (animação de minimizar e restaurar, dos menus e das dicas, efeito das listas suspensas, rolagem suave das listas e esmaecimento do item escolhido), cada um pela leitura e gravação que a Microsoft documenta em `SystemParametersInfo` (e `ANIMATIONINFO`, para minimizar e restaurar). Só o seu usuário, sem administrador, ponto de restauração opcional, e o desfazer religa só o que estava ligado. O script dos efeitos é o **segundo e último** que usa `Add-Type`, com duas declarações fixas da mesma função; um teste confere a assinatura e que ele não toca no registro por conta própria. O ganho **não é afirmado**: a Microsoft não o quantifica.
  - **De onde vem a leitura da análise.** Cinco efeitos vêm da classe `SystemInformation` do .NET (`msSystemInformation`), que consulta as mesmas funções. A animação de minimizar e restaurar vem do valor que o Windows guarda no registro do usuário (`HKCU\Control Panel\Desktop\WindowMetrics`, `MinAnimate`), porque **a propriedade do .NET respondeu "desligada" com a animação ligada** (achado em 2026-11-17 neste Windows 11: a função `SPI_GETANIMATION` e o registro diziam 1). Na hora de executar, o Mago relê o valor vivo pela função e só desliga o que está ligado; se algo mudou desde a leitura, nada é alterado.
  - **Game DVR (só orientação).** O valor lido (`GameDVR_Enabled`, no registro do usuário) **não está documentado**, e a política `AllowGameDVR` da Microsoft é do dispositivo e só vale no Windows 10 para desktop. Por isso o Mago não grava nada: o ▶ abre a página "Game DVR" das Configurações pelo endereço que a Microsoft lista.
  - **Apps em segundo plano (só orientação).** A mesma leitura da regra `work.heavy-processes`, nos perfis de jogos e Uso geral, com os mesmos limites do Mago e sem fechar nada; o passo a passo mostra o Gerenciador de Tarefas e as permissões de segundo plano.
  - **Não foi aplicado de verdade neste computador:** só a leitura (`-Mode check`) e a simulação (`-DryRun`) rodaram no Windows real; aplicar e desfazer foram testados no Windows simulado.
- O **ponto de restauração**: o Windows cria no máximo um por dia (a documentação diz que antes de 24 horas o comando gera um
  erro) e só em edições de cliente. A Restauração do Sistema desfaz alterações "sem afetar seus arquivos pessoais"; por isso
  **não** é criado quando só há limpeza de arquivos, que ela não recuperaria.

## Overclock e undervolt (Fase 4): separados e NUNCA automáticos

Ficam numa página própria (*Overclock e undervolt*, só no nível Avançado), fora do plano de recomendações. A estrutura impede que
virem automáticos: o guia ([overclock.ts](../src/main/engine/overclock.ts)) não tem campo de ação, o canal `oc:guide` só lê, o catálogo
de ações não contém nada desta área e testes conferem tudo isso. O Mago **não sugere valores** de frequência, tensão ou offset e não
promete ganho. Ele só avalia a compatibilidade e resume os avisos oficiais.

| Hardware | O que o Mago avalia | Fonte |
|---|---|---|
| Intel | Processador desbloqueado (sufixo K ou X, deduzido do nome) e chipset (a Intel cita "como o Z"). A Intel diz que o XTU funciona só com processadores desbloqueados e que alterar frequência ou tensão "pode anular garantias" e reduzir estabilidade, segurança, desempenho e vida útil | intelXtu, intelXtuWarranty |
| Intel Core 13ª/14ª geração desktop | Veredito **não recomendado**: a orientação oficial é BIOS com microcódigo 0x12F ou mais novo e **Intel Default Settings**. O artigo não fala de overclock; a conclusão do Mago é que a orientação é manter o padrão | intelVmin |
| AMD Ryzen | A AMD cita o PBO para Ryzen de 3ª geração e o Ryzen Master para as séries 3000 e 4000, e diz que Ryzen de 2ª geração não é compatível. Para séries mais novas a página **não diz nada**, então o veredito é **não confirmado**. Avisos: a garantia da AMD não cobre danos de overclocking, e o PBO invalida a garantia | amdRyzenMaster |
| Notebook | **Não se aplica**: é uma regra do próprio Mago (ele não controla a refrigeração nem lê a temperatura), dita como tal | — |
| Memória e GPU | **Sem orientação**: não há fonte oficial catalogada (o perfil XMP/EXPO é uma recomendação manual à parte) | — |

"Compatível" nunca é "recomendado": o rótulo da tela diz "não é uma recomendação".

## Tutoriais de BIOS e Windows (Fase 5)

Cada recomendação **manual** aponta para um tutorial (`manual.tutorialId`), e a página *Tutoriais* lista todos. O código está em
[src/main/tutorials](../src/main/tutorials). A regra central é a mesma do resto do projeto: **nenhum caminho de menu, comando ou
valor é inventado**.

- **Todo passo cita uma página oficial** (campo `source`, obrigatório; um teste confere), mostrada na tela com a data em que foi
  conferida. Os nomes de menu, botão e opção ficam em `ui`, exatamente como a página os escreve.
- **O que não vem de página oficial** aparece como *Observação do Mago*, rotulada como tal (nota com `source: null`).
- **A variante certa para este computador:** os tutoriais com `mode: pick-best` escolhem pelo fabricante da placa-mãe, pelo
  processador e pela placa de vídeo lidos na análise; as variantes mais específicas ficam em destaque, as que também valem ficam
  recolhidas como "passo a passo geral", e as que não valem (outra marca, outro processador) **não aparecem**. Nos de
  `mode: alternatives` (por exemplo, dois jeitos de gerenciar programas de inicialização) todos os métodos aparecem. Sem uma
  análise, todas as variantes aparecem.
- **BIOS só com fabricante legível:** o Mago só traz passo a passo próprio de fabricante de placa cuja página oficial ele conseguiu
  **ler por inteiro**. Hoje isso vale **só para a ASUS**. As páginas de suporte de MSI, Gigabyte e ASRock bloqueiam a leitura
  automática; para essas placas (e para as de qualquer outra marca) o Mago mostra o passo a passo geral das fontes da AMD, da Intel
  e da NVIDIA, avisa na tela que não tem os menus da marca e manda o usuário ao manual do modelo. Toda variante de BIOS avisa que os
  nomes e as telas variam por modelo e por versão de BIOS.
- **Só leitura:** os tutoriais não executam nada (o canal `tutorials:get` só lê, e o identificador é validado por uma expressão
  regular antes de chegar ao serviço). Os tutoriais de overclock e undervolt **não existem**: isso fica no guia separado, sem valores.

| Área | Tutorial | Como escolhe | Variantes | Fontes |
|---|---|---|---|---|
| Windows | `windows.uac` | escolhe pelo hardware | control-panel | msUac, msUacSettings |
| Windows | `windows.defender` | escolhe pelo hardware | windows-security | msWindowsSecurity |
| Windows | `windows.firewall` | escolhe pelo hardware | windows-security | msFirewall |
| Windows | `windows.free-space` | escolhe pelo hardware | storage-sense | msStorageSense |
| Windows | `windows.game-mode` | escolhe pelo hardware | settings | msGameMode |
| Windows | `windows.hags` | escolhe pelo hardware | settings | msHagsBlog |
| Windows | `windows.fullscreen-optimizations` | escolhe pelo hardware | properties | msFullscreenOptimizations |
| Windows | `windows.visual-effects` | escolhe pelo hardware | performance-options | msPerfTips |
| Windows | `windows.game-dvr` | escolhe pelo hardware | settings | msLaunchSettings, msAllowGameDVR |
| Windows | `windows.startup-apps` | métodos alternativos | settings, task-manager | msStartup |
| Windows | `windows.heavy-processes` | métodos alternativos | task-manager, background-permissions | msPerfTips |
| Windows | `windows.upgrade-or-esu` | métodos alternativos | upgrade, esu | msWin10Eol, msWin10Esu, msWin11Requirements |
| Windows | `storage.disk-health` | escolhe pelo hardware | backup-and-check | msChkdsk, msGetPhysicalDisk, msWindowsBackup |
| Drivers | `amd.chipset-driver` | escolhe pelo hardware | amd-install | amdChipsetInstall, amdDrivers |
| Drivers | `gpu.install-vendor-driver` | escolhe pelo hardware | nvidia, amd, intel, unknown | amdDrivers, intelDrivers, nvidiaDrivers |
| Drivers | `gpu.update-driver` | escolhe pelo hardware | nvidia, amd, intel, unknown | amdDrivers, intelDrivers, nvidiaDrivers |
| Painéis de GPU | `nvidia.power-mode` | escolhe pelo hardware | nvidia-control-panel | nvidiaPowerMode, nvidiaRebar |
| Painéis de GPU | `nvidia.reflex` | escolhe pelo hardware | in-game | nvidiaReflex |
| Painéis de GPU | `amd.anti-lag` | métodos alternativos | amd-software | amdAntiLag |
| BIOS/UEFI | `bios.memory-profile` | escolhe pelo hardware | asus-amd, asus-intel, generic-amd, generic-intel | amdExpo, asusExpoFaq, intelXmp |
| BIOS/UEFI | `bios.resizable-bar` | escolhe pelo hardware | asus, generic | amdSam, asusResizeBarFaq, intelRebar, nvidiaRebar |
| BIOS/UEFI | `bios.intel-microcode-update` | escolhe pelo hardware | asus-ez-flash, generic | asusEzFlash3, intelVmin |

Os nomes de menu estão **em inglês**, como nas páginas oficiais consultadas (`en-us`); o Windows em português mostra nomes
traduzidos que o Mago não tem fonte para listar, e cada tutorial diz isso.

## O que o Mago decidiu NÃO automatizar (e por quê)

A regra do projeto é só agir com base em documentação oficial. Estas alterações são comuns em outros otimizadores, mas **não têm
documentação oficial** nas fontes consultadas, então ficam como orientação manual ou não existem:

- **Modo de Jogo (`AutoGameModeEnabled`)**: a Microsoft documenta o recurso na interface, mas não encontramos documentação oficial do valor
  de registro; só guias de terceiros (que inclusive discordam sobre reiniciar). Continua uma recomendação **manual**.
- **Agendamento de GPU por hardware (HAGS) e Game DVR**: sem fonte oficial catalogada para a chave de registro no Windows para PC. Não são automatizados. O HAGS (e as otimizações de tela cheia) só são **orientados**, na aba Input lag, com passo a passo pelas páginas da Microsoft; o Game DVR também é só **orientado** (regra `gaming.game-dvr`, Etapa 3), pela página das Configurações.
- **Serviços do Windows**: só os seis da lista fixa acima (DiagTrack, Fax e os quatro do Xbox). **SysMain, Remote Registry** e qualquer outro serviço não são tocados: a Microsoft marca os dois primeiros como "Don't disable" e não há fonte oficial para os demais.
- **Programas de inicialização**: o Windows só os documenta pela interface (Configurações e Gerenciador de Tarefas): continua manual.
- **Atualização de BIOS e de drivers**: baixar e executar arquivos de terceiros é proibido pelas regras do projeto: continua manual.

## Monitoramento em tempo real (Fase 8)

A página *Monitoramento* só **lê**. Ela não aplica nada e não gera recomendações: mostra números e diz quando não consegue lê-los.
O leitor é o script `resources/scripts/monitor-sampler.ps1` (somente leitura, ASCII, SHA-256 conferido antes de rodar, mesmas
regras dos scripts de coleta), que o app inicia **quando a página abre** e encerra quando ela fecha, é pausada, a conta sai, uma análise
começa ou o app fecha. As leituras ao vivo ficam só na memória. Regra de ouro (testada): **uma leitura ou tem valor medido, ou diz por
que não tem**; nunca um número inventado, estimado em silêncio ou copiado de outro sensor.

| O que a tela mostra | De onde vem | Fonte oficial que sustenta o que a tela afirma |
|---|---|---|
| Uso da CPU (total e por processador lógico) e frequência nominal | Contador `Win32_PerfFormattedData_Counters_ProcessorInformation` do Windows | `msCpuUtilization`: o uso e a frequência mudam juntos, e as leituras de frequência são instantâneas, não médias |
| Frequência atual da CPU | **Estimativa do Mago** = frequência nominal × desempenho do processador (`% Processor Performance`). Rotulada como estimada | `msCpuUtilization` (instantâneas); a fórmula é do Mago, e pode passar da nominal quando o processador sobe de frequência |
| Temperatura da CPU | **Não lida.** A tela mostra "Indisponível" e o motivo (quantas zonas térmicas ACPI o Windows lista; elas não representam a temperatura do processador) | Nenhuma: não há leitura |
| Memória física e virtual | `Win32_OperatingSystem` | `msWin32OperatingSystem`: `TotalVisibleMemorySize` ("o que é informado ao sistema operacional", não necessariamente a RAM física) e `FreePhysicalMemory` |
| Uso da GPU (qualquer fabricante) | Contadores `GPUEngine`: soma dos processos em cada motor; a GPU mostra o **motor mais ocupado**. Ligação contador ↔ GPU pelo LUID do adaptador | `msGpuTaskManager`: dados vêm do agendador e do gerenciador de memória de vídeo, exigem driver WDDM 2.0 ou superior, e o motor mais ocupado representa a GPU |
| Memória de vídeo em uso (GPU que não é NVIDIA) | Contador `GPUAdapterMemory` (memória dedicada em uso). O total **não** é lido | `msGpuTaskManager` |
| Temperatura, clocks, consumo, limite de potência, ventoinha e limitações da GPU **NVIDIA** | `nvidia-smi --query-gpu` (caminho fixo do sistema, nunca pelo PATH) | `nvidiaSmi`: `utilization.gpu` é "porcentagem de tempo em que um ou mais kernels executaram"; `fan.speed` é a velocidade **pretendida** (% do máximo), pode passar de 100 % e muitas placas não a informam; `power.draw`, `temperature.gpu`, `clocks` e os motivos de limitação (`SW Thermal Slowdown`, `SW Power Cap`) |
| Mesmos itens em GPU **AMD ou Intel** | **Não lidos.** A tela diz que o Mago só consegue lê-los de GPUs NVIDIA | Nenhuma: não há leitura |
| Atividade e vazão dos discos | `Win32_PerfFormattedData_PerfDisk_PhysicalDisk` | Nenhuma página oficial citada: são os contadores como o Windows os informa |
| Temperatura dos discos | `Get-StorageReliabilityCounter` (`MSFT_StorageReliabilityCounter.Temperature`), lida a cada 5 ciclos | `msStorageReliability`: "a temperatura atual do dispositivo de armazenamento, em °C", informação dinâmica obtida do dispositivo |
| Ventoinhas da placa-mãe e da CPU | **Não lidas.** O Windows pode listar ventoinhas (`Win32_Fan`), mas a classe só traz a velocidade **pedida** (`DesiredSpeed`); a atual viria de um tacômetro (`CIM_Tachometer`) | `msWin32Fan` |

**O que o Mago não faz aqui:** não instala driver de sensor, não lê a temperatura da CPU por nenhum atalho, não soma a temperatura de
uma peça à de outra, não preenche com zero o que não leu e não promete que o monitoramento melhora o desempenho. A associação entre
um contador de GPU do Windows e a GPU usa o identificador de adaptador (LUID) pela propriedade de dispositivo `Gpu_Luid`, que **não
tem página oficial lida pelo Mago**: ela foi conferida neste computador (o uso de memória de vídeo do contador bate com o do
`nvidia-smi`) e, quando falha, os contadores sem GPU correspondente são ignorados e contados na tela.

**Medições (antes e depois).** Uma medição lê o computador por 30 s e guarda **média, mínimo e máximo** de cada leitura (só entram as
leituras que existiram; as que não foram lidas ficam listadas como indisponíveis, com o motivo). A comparação mostra a diferença das
médias **sem dizer se é melhor ou pior**, lista as otimizações **reais** (simulações não contam) que o Mago aplicou entre as duas e traz
sempre os avisos de que uma diferença não prova a causa. O próprio leitor consome processador (a tela mostra a média, em % de um
núcleo, sem incluir o serviço WMI do Windows).

## Notas de atualização dos jogos (Fase 9)

A aba *Patch notes dos jogos* mostra o **título, a data e as primeiras linhas** do que cada fonte oficial publica, com o link para a nota
completa. Ela só consulta a internet **com a chave "Consulta à internet" ligada pela pessoa (desligada por padrão)**; sem a chave, o Mago não
faz nenhuma conexão. Escolher o jogo na aba **não altera o perfil**. O Mago não é afiliado a nenhuma das empresas citadas.

| Jogo | Fonte | O que o Mago faz | Fontes oficiais que sustentam |
|---|---|---|---|
| Counter-Strike 2 | Anúncios do desenvolvedor na Steam (appid 730) | **Lê sozinho.** A Valve publica as notas como "Counter-Strike 2 Update" | `steamNewsApiDocs`, `steamWebApiTerms`, `steamNewsCs2` |
| ARC Raiders | Anúncios do desenvolvedor na Steam (appid 1808500) | **Lê sozinho.** São *anúncios* (atualizações, correções, mas também eventos e avisos), rotulados assim | `steamNewsApiDocs`, `steamWebApiTerms`, `steamNewsArcRaiders` |
| GTA V / FiveM | Fórum oficial da Cfx.re, categoria Release Notes | **Lê sozinho.** Usa a versão JSON da categoria do fórum. Poucas notas por ano | `cfxReleaseNotes` |
| GTA V / FiveM | Anúncios da Rockstar na Steam (appid 271590) | **Lê sozinho.** Hoje são eventos e novidades do GTA Online, **não notas de atualização**; a tela diz isso | `steamNewsApiDocs`, `steamNewsGtaV` |
| VALORANT | Site da Riot | **Só abre o link.** Os termos da Riot proíbem "programas de automação" que interajam com os serviços (o que inclui o site), e não há API pública para as notas | `riotValorantPatchNotes`, `riotTerms` |
| Call of Duty: Warzone | Site da Activision | **Só abre o link.** Não há API nem feed oficial achado; a página é montada para navegadores | `activisionCodPatchNotes` |
| Fortnite | Site da Epic | **Só abre o link.** O site responde 403 com desafio anti-robô a programas e o Mago não tenta contornar bloqueios; a página confirmada lista as notícias oficiais, **não uma categoria só de notas** | `epicFortniteNews` |
| Jogos offline | — | Sem fonte única: a tela explica | — |

**Steam.** O Mago usa a `ISteamNews/GetNewsForApp` (documentada, **sem chave**) pedindo `maxlength=0` (texto completo com as marcas de
lista, que o Mago converte nas primeiras linhas; com outro valor a Steam tira as marcas e cola os itens) e `feeds=steam_community_announcements`
(só o que o **desenvolvedor** publica; os outros feeds misturam sites de terceiros). Pontos dos Termos de uso da Steam Web API
(`steamWebApiTerms`): limite de 100.000 chamadas por dia (o Mago faz no máximo uma consulta por fonte por hora, mais "Atualizar agora" a cada 60 s no mínimo);
os dados vão ao usuário "como estão", sem aparentar que vêm de terceiros (a tela cita a fonte e diz que o Mago não é afiliado à Valve); o que fica guardado é avisado (veja a privacidade).
O `robots.txt` de `api.steampowered.com` proíbe rastreadores; o Mago **não rastreia**: usa o endpoint documentado da Web API, para
programas, exatamente como descrito nos termos.

**Cfx.re.** O fórum é Discourse, que expõe a versão JSON de qualquer categoria (`.../18.json`); o `robots.txt` do fórum não restringe essa
categoria. As notas detalhadas só saem quando há atualização grande dos clientes de jogo.

**O que o Mago garante nesta aba (testado):** só dois servidores são consultados (`api.steampowered.com` e `forum.cfx.re`), cada um com
caminho e parâmetros exatos; HTTPS, GET, sem cookies, sem credenciais, sem dado nenhum da pessoa (só o endereço e o nome do programa com a versão);
a permissão é conferida **antes de cada pedido**; redirecionamentos só são seguidos se o destino também estiver na lista; respostas acima de
1 MB, que não sejam JSON, ou de outro jogo, são descartadas; se a fonte mudar de formato, o Mago diz isso e **não mostra nada que não consiga ler com segurança**; a
publicação é aberta no navegador por um endereço que o **processo principal** reconstrói a partir dos identificadores guardados (a interface nunca envia
endereço). Há um registro, só na memória, de toda consulta feita (e recusada) na sessão.

## Atualizações do sistema, dos drivers e dos programas (Fase 10)

A página *Atualizações*, no Windows Update e nos drivers, **só detecta e guia**: o Mago **nunca baixa nem instala** atualizações do Windows nem drivers, e **nunca desinstala nem aceita termos por você**.
Nos programas, desde a Fase 11 ele também pode rodar `winget upgrade --all`, mas só depois de mostrar a lista e de você confirmar (seção "Atualizar tudo", abaixo). Onde ele não consegue
saber a versão mais nova, diz isso e por quê. O que usa a internet passa por ferramentas da Microsoft (winget e Windows Update) e **só
com uma permissão própria, separada da das notas dos jogos, desligada por padrão**; quem se conecta é a ferramenta, não o Mago.

| Item | O que o Mago faz | De onde vem | Fonte oficial que sustenta |
|---|---|---|---|
| Versão do Windows e últimas atualizações instaladas | **Lê só o computador** (sem rede, sem permissão): registro e `Win32_QuickFixEngineering`. Avisa que esse histórico pode não listar todos os tipos de atualização (observação do Mago) | `collect-updates.ps1` | `msWin32QuickFix` ("small system-wide update") |
| Estado dos serviços e políticas do Windows Update neste PC | **Lê só o computador.** Só consulta o estado dos serviços (nunca inicia nem para); lê as políticas documentadas (`ExcludeWUDriversInQualityUpdate`, `NoAutoUpdate`, `AUOptions`, `UseWUServer`) e, do servidor da organização (`WUServer`), só **se existe**: o endereço não é lido | `collect-updates.ps1` | `msWuSettings` ("Do not include drivers with Windows Updates"; "Enable this policy to not include drivers with Windows quality updates") |
| Atualizações e drivers do Windows pendentes | **Só com a permissão das ferramentas e ao clicar.** A busca do Windows Update Agent com o critério padrão documentado (`IsInstalled=0 and IsHidden=0`), só **metadados** (título, KB, tipo, categorias, tamanho, reinício; drivers: fabricante, classe, data). É uma busca síncrona: o Windows pode iniciar o serviço do Windows Update e se conecta à Microsoft (ou ao servidor da organização) | `collect-windows-update.ps1` | `msWuaSearch`, `msWuaDriverUpdate` |
| Como instalar uma atualização do Windows | O Mago **abre Configurações > Windows Update** (endereço fixo `ms-settings:windowsupdate`); a instalação é sua | — | `msLaunchSettings`, `msWindowsUpdateFaq` |
| Programas com versão mais nova | **Só com a permissão das ferramentas e ao clicar.** `winget upgrade --source winget --disable-interactivity`: só a **listagem**. Mostra o comando `winget upgrade --id <id> --source winget` para **você** rodar; a listagem nunca instala (o "Atualizar tudo" é a Fase 11, abaixo) | O programa `winget` (caminho fixo do usuário, nunca pelo PATH) | `msWingetUpgrade` ("To identify which apps are in need of an update, simply use upgrade without any arguments") |
| Por que só o catálogo "winget" | O catálogo da Microsoft Store (`msstore`) fica de fora: "Source agreements are required to be accepted before use", e o Mago não aceita termos por você | — | `msWingetSource` ("The WinGet Community Repository for applications"; "The Microsoft Store catalog") |
| Programas de versão desconhecida | Sem `--include-unknown`, o winget não os lista ("Some applications do not provide a version"); o Mago **não** usa essa opção | — | `msWingetUpgrade` |
| Drivers de vídeo | **Versão e data do driver instalado** (da análise). A **versão mais nova NÃO é consultada**: o Mago só usa endereços que o fabricante documenta para programas, e a página de downloads é feita para pessoas. Mostra a página oficial de downloads do fabricante e o passo a passo | A análise | `nvidiaDrivers`, `amdDrivers`, `intelDrivers` (as páginas oficiais; o tutorial `gpu.update-driver` já existe) |
| Outros drivers | Os 10 **mais antigos** que não são os padrões da Microsoft, com data. **Idade não prova problema nem versão nova.** Os drivers que o Windows Update oferece vêm da busca acima | A análise e a busca | `msWuaDriverUpdate` |

**Achado real que corrigiu o texto da tela.** Neste computador a política "Do not include drivers with Windows Updates" está ativada e,
mesmo assim, a busca do Windows Update **listou 7 drivers pendentes**. A política só impede que o Windows inclua drivers **junto das
atualizações de qualidade**; não impede a busca de listá-los. O Mago diz exatamente isso (e não "o Windows Update não oferece drivers").

**A interpretação de "nenhum programa a atualizar" é do Mago.** Quando o winget responde "No installed package found matching input
criteria." com o código `0x8A150014`, o Mago conclui "nenhum programa com atualização no catálogo winget". A Microsoft não documenta esse código na
página que o Mago conseguiu ler; a mensagem original do winget aparece na tela.

**O que o Mago garante nesta página (testado):** são **duas permissões independentes** (notas dos jogos; ferramentas da Microsoft), ambas desligadas
por padrão; sem a permissão, nenhuma ferramenta é acionada (a permissão é conferida **antes de cada chamada**, e desligá-la interrompe uma verificação em andamento);
os scripts de busca não contêm nenhum método de baixar, instalar, desinstalar ou ocultar (um teste varre o código e foi validado com defeitos injetados);
os identificadores de pacote seguem um padrão fixo e o comando mostrado é montado pelo processo principal; os resultados (que incluem a **lista de programas instalados**)
ficam **só na memória**, por conta, e somem ao sair da conta ou fechar o app; toda chamada às ferramentas entra no registro de consultas, só na memória.

**Limites declarados:** a busca real do Windows Update foi executada neste PC uma vez em desenvolvimento e uma no teste ponta a ponta (ela iniciou o serviço do Windows Update, como
a tela avisa; nenhuma atualização foi instalada); **não foram testados** servidor WSUS, proxy, conta sem administrador, nem Windows 10; o winget só lê o catálogo "winget"; programas que o
winget não conhece não aparecem, então "fora da lista" não prova "em dia".

## Sessão mantida, apresentação inicial, cuidados com o PC e "Atualizar tudo" (Fase 11)

### Manter-me conectado

Opção do login (**desligada por padrão**): "Manter-me conectado neste computador". Sem ela, a sessão vive só na memória e acaba ao fechar o app, como antes.

| Decisão | Como é |
|---|---|
| O que fica guardado | Um token aleatório de 32 bytes. O **banco guarda só o SHA-256 dele**, com as datas de criação, de último uso e de validade. O token em si só existe **cifrado pelo Windows** (Electron `safeStorage`, que no Windows usa a proteção do usuário) em `remembered-session.bin`, fora do banco |
| Validade | **30 dias sem uso** (renova a cada abertura do app) e, no máximo, **90 dias** desde o login; depois a senha é pedida de novo |
| Quando termina | Ao **sair da conta**, ao entrar de novo **sem** a opção, ao **trocar ou redefinir a senha**, ao **excluir a conta** e pelo botão "Encerrar sessão mantida" nas Configurações |
| Se algo não bate | Arquivo adulterado, de outro usuário ou computador (não decifra), sem linha no banco, hash diferente, conta que não existe mais: a sessão é **apagada** e a pessoa vê o login. Nunca erro para a tela, nunca "entra assim mesmo" |
| Sem cofre do Windows | A caixa fica desabilitada com o motivo; o Mago não guarda o token em texto puro |
| Auditoria | `session_restored` e `session_rejected` entram no registro de eventos de segurança, sem o token |

Isto é uma decisão de projeto do Mago (não vem de página oficial). **Limite declarado:** quem usa o seu usuário do Windows já desbloqueado pode abrir o app na sua conta; por isso a opção vem desligada e dá para encerrá-la nas Configurações.

### Apresentação inicial e jogo

- Depois do **primeiro login** de cada conta, uma apresentação curta (6 passos) explica análise, diagnóstico, recomendações por configuração, níveis, ajustes automáticos e manuais e cuidados. Dá para **avançar passo a passo ou pular**; o que foi feito (concluída ou pulada, e quando) fica salvo na conta (`onboarding.done`), e ela não aparece de novo. Dá para revê-la nas Configurações. Contas criadas antes da Fase 11 também a veem uma vez.
- Depois dela, a **escolha do jogo**: VALORANT, Fortnite, Call of Duty: Warzone, ARC Raiders, GTA V e FiveM, Counter-Strike 2 ou "jogos de história em geral". Os emblemas são **monogramas desenhados pelo Mago**: os logotipos oficiais são marcas registradas e o Mago não os reproduz. A escolha vira o perfil Jogos com aquele jogo (`pref.goal = gaming-fps`, `pref.game`) e **entra no motor de recomendações**: o jogo de história não recebe as regras de latência de competitivo, e cada ajuste só aparece quando faz sentido para o jogo e para o hardware (os mesmos requisitos oficiais da Fase 7).
- Nas **Configurações** há uma seção própria com o jogo atual e a opção de escolher outro; as recomendações mudam na hora, sem refazer a configuração, e a escolha é persistida.

### Cuidados e recomendações para o PC

Aba *Cuidados com o PC*, em 3 categorias. **Regras de redação** (um teste confere): nenhum programa de terceiros é citado pelo nome (não há como conferir cada um); toda frase atribuída a uma página oficial está entre as que `npm run check-sources` procura na página; o que não vem de página oficial vai marcado como **observação do Mago**; uma ferramenta nunca é chamada de nociva só por pertencer a uma categoria; sem prometer ganho.

| Categoria | Id | Item | Fontes oficiais que sustentam |
|---|---|---|---|
| Boas práticas | `updates` | Atualizar o Windows e os drivers sem pressa | `msPerfTips`, `nvidiaDrivers`, `amdDrivers`, `intelDrivers` |
| Boas práticas | `temperatures` | Acompanhar as temperaturas | `intelTemperature`, `nvidiaGpuSpecs` |
| Boas práticas | `airflow` | Ar circulando e limpeza | observação do Mago (sem página oficial) |
| Boas práticas | `bios` | Mexer na BIOS só com motivo e anotar o que mudou | `intelXtuWarranty`, `amdRyzenMaster` |
| Boas práticas | `restore` | Ponto de restauração antes de mudanças importantes | `msSystemRestore`, `msCheckpointComputer`, `msWindowsBackup` |
| Boas práticas | `stability` | Testar a estabilidade depois dos ajustes | `msReliabilityMonitor` (página antiga, dito na tela) |
| Boas práticas | `overlap` | Evitar vários programas de monitoramento ao mesmo tempo | observação do Mago |
| Boas práticas | `startup` | Revisar os programas de inicialização | `msStartup`, `msPerfTips` |
| Evitar ou usar com cautela | `registry-cleaners` | Limpadores de registro | `msRegistryAdvanced`, `msSystemRestore` (a dedução sobre limpadores é do Mago) |
| Evitar ou usar com cautela | `fps-promises` | Programas de "FPS milagroso" | `msGameMode`, `nvidiaPowerMode` |
| Evitar ou usar com cautela | `debloat` | Ferramentas de debloat | `msPerfTips`, `msSystemRestore` |
| Evitar ou usar com cautela | `driver-updaters` | Atualizadores de drivers de terceiros | `nvidiaDrivers`, `amdDrivers`, `intelDrivers`, `msWuaDriverUpdate` |
| Evitar ou usar com cautela | `oc-tools` | Programas de overclock e undervolt | `intelXtuWarranty`, `amdRyzenMaster` |
| Evitar ou usar com cautela | `unknown-admin` | Ferramentas desconhecidas que pedem administrador | `msUac` |
| Costumam não fazer diferença | `fps-no-justification` | Programas que prometem FPS sem justificar | observação do Mago (método de conferência) |
| Costumam não fazer diferença | `temp-cleaners` | Limpadores de temporários | `msStorageSense` |
| Costumam não fazer diferença | `ram-cleaners` | Programas que "liberam RAM" o tempo todo | `msMemoryPageLists` (artigo arquivado de 2010, dito na tela; a dedução é do Mago) |
| Costumam não fazer diferença | `duplicates` | Ferramentas que repetem o que o Windows ou o driver já fazem | `msGameMode`, `msPerfTips`, `msStorageSense`, `nvidiaPowerMode` |

**O que não foi possível sustentar com página oficial:** a Microsoft não tem uma página que trate de "limpadores de registro" (o artigo que o Mago leu fala da edição do registro em geral), então essa parte é dedução do Mago e a tela diz isso. Nada de ganho de FPS é afirmado para nenhuma categoria.

### Atualizar tudo (`winget upgrade --all`) e o ▶ de cada programa (`winget upgrade --id <id> --exact`)

Botão *Atualizar tudo* na seção *Programas (winget)* da página *Atualizações* e um ▶ *Atualizar* em cada linha da tabela de programas. É a **única ação do Mago que instala algo**, e nunca roda sozinha. O ▶ de uma linha é o mesmo fluxo, limitado a um programa: `--id` ("Limits the upgrade to the ID of the application") e `--exact` ("Uses the exact string in the query", sem casar por pedaço do texto) constam na página `msWingetUpgrade` e são conferidos por `npm run check-sources`.

| Etapa | O que o Mago faz |
|---|---|
| 1. Antes | Exige a permissão das ferramentas da Microsoft e o winget no computador (se não houver, explica como obtê-lo pela documentação oficial `msWingetUpgrade` e não executa nada). Faz uma **listagem nova** do winget (ignora o intervalo de 60 s, para a lista confirmada ser a de agora) |
| 2. Confirmação | Mostra os programas (nome, id, versão instalada → disponível), o **comando exato** e os avisos: leva minutos, baixa instaladores, feche os programas da lista, não feche o Mago nem desligue o PC, o Windows pode pedir administrador para alguns instaladores. A confirmação vale por **15 minutos e para uma só operação** |
| Contratos de licença | A caixa "Aceito os contratos de licença" vem **desmarcada**. Só marcada, o comando leva `--accept-package-agreements`. Sem ela, o winget não instala um programa cujo fabricante exige o contrato, e isso aparece no resultado. O Mago nunca marca por você |
| 3. Execução | **Um único** `winget upgrade --all --source winget --disable-interactivity` (+ a opção acima); no ▶ de uma linha, `winget upgrade --id <id> --exact --source winget --disable-interactivity`, com o id da linha só se o winget o lista agora. Nunca `--force`, `--uninstall-previous`, `--include-unknown`, `--silent`, `--accept-source-agreements` nem `--ignore-security-hash` (um teste confere). Só o catálogo "winget": o da Microsoft Store atualiza pela loja |
| Andamento | Programa atual, atividade (baixando com o tamanho, instalando), quantos foram processados e o resultado provisório de cada um ("processado, a conferir"). O botão fica desabilitado, e o menu mostra "atualizando" em qualquer página |
| 4. Conferência | Depois que o winget termina, o Mago faz **outra listagem do winget**. O programa que **saiu** da lista foi atualizado; o que **continua** nela não foi, mesmo que a saída diga "Successfully installed". A saída do winget só serve para **explicar o porquê** (código do instalador, contrato não aceito, "não pode ser atualizado pelo winget", programa fixado, tipo de instalação diferente). Se a nova listagem falha, a tela diz que **não foi conferido** e o resultado vale só pelo que o winget escreveu |
| Resultado | Atualizados / falharam / ignorados, o motivo de cada um em português (o texto original fica na saída guardada, no máximo 400 linhas, sem barras de progresso), pedido de reinício, código de saída e o comando executado. O resultado da **última** operação fica guardado na conta, entra na exportação e some com a conta |
| Uma por vez | Enquanto roda, o Mago recusa uma segunda atualização, uma nova verificação, sair da conta, excluir a conta, análise e otimização. Fechar o Mago pergunta antes (o winget é um processo à parte e pode continuar sozinho, mas o Mago não confere mais o resultado) |
| Elevação | O Mago **não** pede administrador: instaladores que precisam dele mostram a janela do próprio Windows. Recusar só faz aquele programa falhar |

**Mensagens do winget lidas de fonte primária:** as frases que o Mago reconhece na saída (por exemplo `Installer failed with exit code: {0}`, `Installer failed security check`, `Package agreements were not agreed to. Operation cancelled.`, `The package cannot be upgraded using WinGet...`) foram lidas **somente leitura** do arquivo de recursos do próprio winget 1.29 instalado neste PC (`resources.pri`). O cabeçalho de cada programa na saída (`(n/N) <palavra> <nome> [<id>] ...`) é lido pela estrutura, porque a palavra muda com o idioma. Num programa isolado (`--id`) o formato é uma **suposição do Mago** (sem o `(n/N)`), não confirmada em uma execução real: por isso, nesse caso, a saída inteira é atribuída ao programa, com ou sem cabeçalho.

**Limites declarados:** o `winget upgrade` (`--all` ou `--id`) **real não foi executado neste computador** durante o desenvolvimento, porque instalaria programas do usuário sem uma autorização explícita; o fluxo foi testado com um processo no lugar do winget (a mesma classe que roda o winget, apontada para um executável de teste que escreve a saída no formato do winget) e com a listagem real do winget. Por isso, o texto exato que um instalador específico escreve em caso de falha pode não estar entre as mensagens reconhecidas; nesse caso a tela mostra a última linha de erro do winget, em vez de inventar uma explicação. Programas fora do catálogo "winget", ou que o winget não reconhece, não entram.

## O que muda por fabricante

O mesmo problema gera recomendações **diferentes** conforme o hardware:

- **Perfil de memória:** processador AMD em AM5 com DDR5 → "EXPO" (fonte da AMD); processador Intel → "XMP" (fonte da
  Intel); Intel em placa série H → não recomendado, porque a Intel documenta o XMP em placas Z e B; AMD em AM4 → o Mago
  admite que não tem fonte oficial catalogada, em vez de adivinhar o nome do perfil.
- **Latência em jogos:** GPU NVIDIA → Reflex (e o modo de energia, no Avançado); GPU Radeon → Anti-Lag. Os textos de cada
  fabricante nunca citam as ferramentas do outro (um teste confere).
- **Resizable BAR:** NVIDIA é avaliada pelo tamanho da janela BAR1; em Radeon o Mago declara que esta versão não lê o
  estado. A plataforma AMD é checada contra o requisito publicado pela AMD (Ryzen 3000 ou mais novo e placa série 500 ou
  mais nova); plataformas fora disso viram "não recomendada".
- **Estabilidade/BIOS:** Intel 13ª/14ª geração desktop → microcódigo; AMD → pacote de chipset (com o componente de
  gerenciamento de energia do processador).

## Cuidados com as fontes

- Só entram páginas de **Microsoft, NVIDIA, AMD e Intel**, da **ASUS** (BIOS), das **desenvolvedoras dos jogos** (Riot, Epic, Activision,
  Cfx.re) e da **loja Steam**, onde a própria desenvolvedora publica os requisitos do jogo (um teste confere os domínios: `microsoft.com`,
  `nvidia.com`, `amd.com`, `intel.com`, `asus.com`, `riotgames.com`, `epicgames.com`, `fortnite.com`, `activision.com`, `steampowered.com` e
  `fivem.net`). Blogs, fóruns, notícias e sites de terceiros não são fonte de regra.
- `npm run check-sources` faz três conferências em páginas ao vivo: **(1)** cada URL ainda responde; **(2)** a página ainda contém
  as frases em que o app se apoia (`src/main/engine/source-tripwires.json`), o que pega citação errada e página que mudou;
  **(3)** cada nome de tela (`ui`) e cada termo entre aspas nos passos e nas notas com fonte dos tutoriais **aparece, com a mesma
  grafia, na página que o passo cita** (aspas tipográficas, espaços especiais e ®/™ são ignorados dos dois lados; em linha de
  comando com letra de unidade, como `chkdsk C: /f`, confere-se o nome do comando e cada parâmetro). Páginas que o verificador
  não consegue ler aparecem como *não verificável* e continuam dependendo da conferência humana. Última execução registrada
  (2026-10-12): 40/40 URLs, 34 conjuntos de frases e 185 nomes/termos de tutoriais conferidos, 0 falhas, 0 não verificáveis.
- A data `verifiedAt` só é atualizada depois que uma pessoa confere que a página sustenta o que o app afirma. As fontes relidas
  por inteiro para a Fase 5 têm `verifiedAt` de 2026-10-12.
- Duas conferências mudaram regras durante o desenvolvimento: o artigo oficial da Intel recomenda o microcódigo **0x12F** (e
  não 0x12B, como cópias secundárias diziam), e a página da Microsoft inicialmente catalogada para o Modo de Jogo **não** o
  mencionava, então foi trocada pela página de suporte correta. O texto da AMD para o SAM (Radeon série 6000, Ryzen 5000 ou
  3000, placa série 500) é o usado, e não a versão mais ampla de um resumo de busca.
- **Auditoria da Fase 5.** Ao reler as páginas, afirmações antigas que a página citada **não** sustentava foram removidas ou
  trocadas pelo que ela de fato diz: `sec.antivirus` (a página não diz que o Defender se desliga sozinho com outro antivírus),
  `win.eol` (a palavra "gratuitos" não estava na página), `norec.hvci` (a página não menciona Secured-core nem "drivers de baixo
  nível"), `power.cpu-max-limited` (a página não fala em "padrão" para o limite), `gpu.reflex` (o guia não descreve a opção
  "Enabled + Boost") e `sec.uac-off` (a página não informa que é preciso reiniciar; passou a "depende" e cita também a página do
  nível de aviso do UAC). As URLs do painel de energia da NVIDIA e do Modo de Jogo da Microsoft também foram corrigidas, e as
  regras de perfil de memória passaram a repetir os avisos de garantia da AMD e da Intel.
- **Erros que o verificador de nomes de tela pegou durante a Fase 5:** a página do ESU não chama nenhuma opção de "Windows Backup"
  (ela diz que a inscrição é sem custo adicional para quem sincroniza as configurações do PC); a ASUS escreve a tecla como
  `<delete>`; duas traduções minhas estavam entre aspas como se fossem citações literais (o termo da página é `online-only`, e a frase sobre o Modo de Jogo é uma paráfrase).
  Tudo isso foi reescrito conforme a página.

## Limites conhecidos

- A leitura do **microcódigo** vem de um registro que a Microsoft não documenta; o formato foi observado em Ryzen e **não foi
  validado em hardware Intel**, por isso aparece sempre como "estimado".
- O **Resizable BAR** é deduzido comparando a janela BAR1 com a VRAM; só existe leitura para NVIDIA.
- A presença do **pacote de chipset AMD** vem da lista de programas instalados; o pacote ausente não prova ausência dos drivers.
- O **tipo de equipamento** (desktop ou notebook) é deduzido de bateria e tipo de chassi quando não há bateria.
- Sem teste em Windows com UAC ativo e sem administrador (a máquina de desenvolvimento roda tudo elevado).
- **Fase 3:** o caminho "Não" do diálogo do UAC (erro 1223) é tratado e testado com um lançador falso, mas **não foi exercitado
  com um UAC real**, porque o UAC desta máquina está desativado. A cadeia de elevação (conferência de hash dentro do processo
  elevado, resultado por arquivo) foi testada de verdade, só com scripts em modo de leitura.
- **Fase 4:** o veredito do guia de overclock depende de uma página da AMD que só cita as séries 3000 e 4000; para séries mais novas ele
  diz "não confirmado" em vez de afirmar compatibilidade. "Desbloqueado" na Intel é **dedução pelo nome do modelo** (K, KF, KS, X).
  O Mago não lê da BIOS se o overclock está liberado nem a temperatura da CPU (sem driver de sensor).
- **Fase 4:** a recomendação de trocar o plano de energia usa uma tabela da documentação do Windows Server (dita na ressalva) e o
  `/setacvalueindex`/`/setactive` não tem a exigência de administrador documentada: o app trata como exigida.
- **Fase 3:** nenhuma alteração de TRIM, de plano de energia ou ponto de restauração foi aplicada neste computador durante os
  testes; esses caminhos foram validados com o Windows simulado em memória, com `-DryRun` (que imprime o comando exato) e
  com leituras reais. A limpeza de temporários foi exercitada de verdade, mas somente num perfil de usuário falso.
- **Fase 3:** a pasta temporária só é limpa se estiver dentro da pasta do usuário, com pelo menos 3 níveis e um nome com
  "temp" ou "tmp"; um `%TEMP%` em formato 8.3 (`USUAR~1`) é recusado com uma explicação, e nada é apagado.
- **Fase 5:** a conferência automática prova que cada **nome** aparece na página citada, não que a **ordem dos passos** vale para o
  seu modelo de placa: as páginas da ASUS usam uma placa de exemplo (por exemplo, TUF GAMING X570-PLUS) e avisam que menus e
  telas variam. Nenhum procedimento de BIOS foi executado neste computador: os tutoriais só foram escritos a partir das páginas e
  testados como texto (escolha da variante, fontes, avisos).
- **Fase 5:** só a **ASUS** tem passo a passo de BIOS próprio. Para MSI, Gigabyte, ASRock e outras marcas, o Mago mostra o passo a
  passo geral e manda ao manual. Se um dia essas páginas passarem a ser legíveis, basta acrescentar variantes e rodar
  `npm run check-sources`.
- **Fase 5:** os nomes de menu dos tutoriais do Windows são os das páginas em inglês; o Mago não traz a tradução porque não há
  página oficial que a liste. Alguns caminhos (por exemplo, `Update & Security`, nos passos do ESU) são exatamente como a página da
  Microsoft os escreve; o Mago não tem fonte para dizer se o nome é o mesmo em outra versão do Windows.
- Esta versão **não cobre**: Intel Arc, Radeon (leitura de SAM e sensores), overclock/undervolt automático (nunca será automático),
  passo a passo de BIOS de fabricantes de placa além da ASUS.
