# Instalação, atualização e desinstalação

Este documento explica como instalar o Mago (`Mago-Setup-<versão>.exe`), como conferir o arquivo antes de executá-lo, como
atualizar e desinstalar, onde ficam os seus dados e como gerar o instalador a partir do código. O que **não foi testado** está
dito de forma explícita na seção final.

## Requisitos

- Windows 10 ou 11, 64 bits (o instalador é só `x64`). O PowerShell do Windows (5.1) já vem com o sistema e é o que o Mago usa
  para ler o computador.
- Cerca de 100 MB para o instalador e 330 MB depois de instalado (a maior parte é o Electron, o motor que roda o app).
- **Não precisa de internet para usar.** A análise é feita no próprio computador. Por padrão o app não faz conexões de rede: as duas
  consultas que existem (notas dos jogos; versões de programas e do Windows pelo winget e pelo Windows Update) são opcionais e vêm desligadas, e a política de conteúdo da interface bloqueia qualquer conexão
  dela. As páginas oficiais citadas só abrem no navegador quando você clica em um link.

## 1. Conferir o instalador antes de executar

O instalador **não é assinado** digitalmente (veja a seção do SmartScreen). Por isso, conferir o SHA-256 é o jeito de saber que o
arquivo que você recebeu é exatamente o que foi gerado e testado. No PowerShell, na pasta do arquivo:

```powershell
Get-FileHash .\Mago-Setup-0.1.0.exe -Algorithm SHA256
```

Compare o resultado com o hash informado por quem lhe entregou o instalador. O build atual tem tudo das Fases 0 a 11 e das Etapas 1 a
3, o **Modo Extremo** com a receita adaptada a cada PC (a exata só para administrador), a **Fase 14** (identidade nova, Modo Jogo,
Limpeza, Ajustes de vídeo e papel de parede), a **Instalação limpa em duas partes**, com a ISO oficial baixada e conferida, a aba
**Apps do Windows** e o **Placar de FPS**. É o `Mago-Setup-0.1.2.exe`, 104,6 MB, **não assinado**, **sem acesso de administrador**, gerado em 2026-12-13 e publicado em
[Releases](https://github.com/2PACgdgdg/mago/releases):

```
4acd414327ef9770969848e00bca9a6ce42d03982bf8ea65f2a201d7e6d9591f
```

A 0.1.2 acrescenta a aba Apps do Windows e o Placar de FPS à 0.1.1 (`d2ec9430…8723`, do mesmo dia). A 0.1.1 corrigiu a 0.1.0 (`ef6edce6…2d66`): num pedido real, a Microsoft devolveu a ISO com um nome novo (`Windows11_Client_x64_pt-br_26300_9457.iso`) que a 0.1.0 recusava, e o download automático da ISO não seguia. Os builds anteriores eram `429e36d8…e64c` (Fase 14, 2026-11-30), `02c636c9…20ce0` (Etapas 1 a 3, 2026-11-17) e `2752596b…131c` (só a Etapa 1, 2026-10-13).

O que foi conferido **neste** build:

- `npm run verify:installer` extraiu o instalador **sem instalar** e achou os mesmos 49 arquivos do app testado, com conteúdo idêntico
  (inclusive os 28 scripts PowerShell, a arte do papel de parede e o `app.asar`).
- O app empacotado (`release\win-unpacked`, o mesmo conteúdo) passou no teste `npm run e2e:packaged` (72 de 72 verificações, na 0.1.2) e o app em
  desenvolvimento passou no `npm run e2e` (342 de 342, na 0.1.2). Os dois rodaram numa **área de trabalho do Windows separada e invisível**, para não
  cobrir a tela de quem usava o computador.
- **A 0.1.0 foi instalada de verdade neste computador** (2026-12-13), por cima da versão de 2026-11-30: 48 de 48 arquivos
  idênticos ao app testado, uma só entrada em *Aplicativos instalados* e o `mago.db` com o mesmo SHA-256 antes e depois. A versão de
  2026-11-30 tinha sido instalada depois de **desinstalar** a de 2026-11-17: veja "Desinstalar e reinstalar (2026-11-30)", na seção "Teste real". Atualizar de uma versão com outro número (0.1.0 → 0.1.1)
  só foi feito com o instalador de antes da Fase 11 (SHA-256 `6bb49e22…83d2`).

Dois cuidados honestos:

- **O instalador não é reproduzível:** gerar de novo a partir do mesmo código produz um arquivo (e um hash) diferente. O hash
  vale para *aquele arquivo*, não para a versão.
- **O hash só prova que o arquivo não mudou depois de gerado, não quem o gerou.** Para ter valor, ele precisa vir por um canal
  diferente do próprio arquivo. Só uma assinatura digital provaria a origem, e ela não existe nesta versão.

## 2. O aviso do SmartScreen

O Mago **não é assinado** com certificado de assinatura de código. A Microsoft explica que o SmartScreen confere os arquivos
baixados contra uma lista de arquivos conhecidos e baixados com frequência e que, se o arquivo não está nessa lista, ele mostra um
aviso pedindo cautela; sem reputação estabelecida, o item é tratado como de maior risco
([Microsoft Defender SmartScreen overview](https://learn.microsoft.com/en-us/windows/security/operating-system-security/virus-and-threat-protection/microsoft-defender-smartscreen/),
página lida em 2026-10-12). Um instalador novo e sem assinatura cai nesse caso: **o aviso é esperado, e não é um sinal de que o
arquivo foi alterado**.

- Só prossiga se o SHA-256 do arquivo bateu com o hash que você recebeu por um canal confiável. Se não bateu, **não execute**.
- A página oficial acima **não descreve os botões** do aviso, e eles variam com a versão do Windows e com as políticas do seu
  computador; por isso o Mago não afirma os nomes. Se o seu aviso não oferecer nenhuma opção de executar mesmo assim, uma política
  da sua organização pode estar impedindo, e isso não deve ser contornado.
- O aviso some com o tempo para arquivos assinados e conhecidos. Para tirá-lo desta versão seria preciso comprar um certificado
  de assinatura (veja "Assinar no futuro").

## 3. Instalar

O instalador é um assistente em português. Estas são as páginas **como foram vistas no teste real** (Windows 11), numa
instalação nova:

1. **Modo de instalação** ("Escolha uma opção de instalação": *Para todos que usam esta máquina* ou *Apenas para mim*): numa
   instalação nova o assistente mostra "Instalação limpa somente para o usuário atual." e **segue sozinho** para a próxima
   página, instalando só para o seu usuário. A página só **espera uma escolha sua** quando já existe uma instalação do Mago
   (veja "Atualizar").
2. **"Escolha o Local da Instalação":** pasta padrão `C:\Users\<usuário>\AppData\Local\Programs\Mago`, botão *Procurar...* para
   trocar, e a informação de espaço ("Espaço necessário: 322.2 MB"). Esta é a primeira página que espera por você: clique em
   **Instalar**.
3. **"Instalando":** levou cerca de 4 a 7 segundos neste computador.
4. **"Completando a instalação do Mago":** com a caixa **Executar o Mago** (já vem marcada). Clique em **Concluir**.

O que o instalador escreveu no Windows (conferido comparando o sistema antes e depois): a pasta do programa
(`...\Programs\Mago`, com `Uninstall Mago.exe` dentro); o atalho `Mago` na **Área de Trabalho** (neste computador ela fica no
OneDrive, então o atalho também é sincronizado) e no **Menu Iniciar**; a entrada de desinstalação do Windows (chave `HKCU`
`...\Uninstall\<GUID>`, nome "Mago 0.1.0", editor "Mago", `UninstallString` = `"...\Uninstall Mago.exe" /currentuser`) e a chave
`HKCU\Software\<GUID>` do instalador. **A pasta de dados `%APPDATA%\Mago` não é criada pelo instalador:** ela nasce quando o app
abre pela primeira vez.

O modo "todos os usuários" (pasta *Arquivos de Programas*, com a permissão de administrador do Windows) existe na página de
modo, mas **não foi testado** (veja o fim do documento).

**O Mago não pede administrador para abrir.** O UAC só aparece, por etapa, quando você aprova uma otimização que o exige (por
exemplo, ativar o TRIM). Isso é independente do modo de instalação escolhido.

Na primeira vez, o Mago pede para criar uma **conta local** (ela fica só neste computador) e mostra um **código de recuperação**:
guarde-o, porque sem ele não há como redefinir a senha.

## 4. Atualizar

O Mago **não tem atualização automática** e não consulta nenhum servidor para saber de versões novas: atualizar é instalar a versão nova.

1. (Opcional, recomendado) Em *Configurações e privacidade*, use *Exportar meus dados (JSON)* para guardar uma cópia.
2. Obtenha o novo `Mago-Setup-<versão>.exe` e **confira o SHA-256** (seção 1).
3. Feche o Mago e execute o instalador novo. A página de modo **espera por você** e avisa: "Já existe uma instalação por
   usuário (`...\Programs\Mago`). Irá reinstalar/atualizar." Clique em **Próximo**, confirme a pasta (**Instalar**) e depois
   **Concluir**. No teste real levou cerca de 7 segundos e **manteve os seus dados** (a pasta de dados fica fora da pasta de
   instalação; o `mago.db` ficou com o mesmo SHA-256 antes e depois). Continua havendo **uma única** entrada no Windows, agora
   com a versão nova, e os atalhos foram mantidos.

O banco de dados local tem migrações versionadas: a versão nova abre o banco criado por uma versão anterior. **Na atualização das Fases 0 a 10 para a Fase 11**, o banco ganha duas tabelas (`remembered_sessions` e `winget_upgrade_runs`, esquema 5 → 7). Isso foi conferido com o código da versão nova aplicado a uma **cópia** do banco da instalação anterior deste computador (a cópia foi apagada depois e o original não foi aberto para escrita): migrou sem erro, sem perder nenhuma linha, com a verificação de integridade do SQLite em "ok" e sem violações de chave estrangeira. Na primeira abertura depois de atualizar, a análise antiga pede uma nova (o formato mudou: agora lê também a Lixeira) e a apresentação inicial aparece **uma vez**. Voltar para uma
versão **mais antiga** depois de atualizar não é suportado: ela recusa abrir o banco e avisa que ele é de uma versão mais nova do aplicativo (o app não apaga nem altera o banco nesse caso).

## 5. Desinstalar

Pela lista de aplicativos instalados do Windows ou executando `Uninstall Mago.exe`, que fica na pasta de instalação (é o
comando que o Windows guarda na entrada de desinstalação). Feche o Mago antes. As páginas, no teste real: "Bem-vindo ao
Desinstalador do Mago" (**Próximo**), "Desinstalando" (cerca de 1 segundo) e "O Mago foi desinstalado do seu computador"
(**Concluir**).

O desinstalador remove a pasta do programa, os atalhos e as duas chaves do registro. Conferido comparando o sistema com o estado
de antes da instalação: **nada além da pasta de dados ficou para trás**.

**Ele não apaga os seus dados** (conta, análises e histórico), o que também foi conferido. Para apagá-los:

- **Antes** de desinstalar, em *Configurações e privacidade*, use *Excluir minha conta* (apaga a conta e tudo que está ligado a
  ela), ou
- **depois**, apague a pasta de dados mostrada nessa mesma tela.

As alterações que o Mago fez no Windows (por exemplo, o TRIM ou o plano de energia) **não são desfeitas pela desinstalação**. Antes
de desinstalar, use *Histórico e restauração* para desfazer o que quiser reverter.

## Onde ficam os dados

A tela *Configurações e privacidade* mostra a pasta de dados que o app realmente usa; o teste do app empacotado confere que essa
tela mostra a pasta em uso. No app instalado, a pasta observada no teste real foi `%APPDATA%\Mago`
(`C:\Users\<usuário>\AppData\Roaming\Mago`), criada na primeira abertura, com `mago.db` (banco local), `logs\mago.log` e as pastas
de cache do Chromium. O que é guardado, por quê e como é protegido está em [privacidade-e-dados.md](privacidade-e-dados.md).

## Gerar o instalador a partir do código

```bash
npm install
npm run setup     # baixa o binário do Electron
npm run dist      # compila e gera release/Mago-Setup-<versão>.exe
```

- `npm run pack` gera só a pasta `release/win-unpacked` (o app como será instalado), sem o instalador.
- `npm run icon` regenera `build/icon.ico` e `build/icon.png` a partir de `build/icon.svg` (o emblema: um chapéu de mago sobre um chip).
- `npm run e2e:packaged` abre o app empacotado de verdade (veja abaixo).
- `npm run verify:installer` extrai o instalador (**sem instalar**) e confere que ele leva exatamente o app testado; imprime o SHA-256.
- A **primeira** compilação baixa o Electron e as ferramentas do instalador (NSIS) para o cache do electron-builder; é preciso
  internet nessa vez.
- Configuração: [electron-builder.yml](../electron-builder.yml), com os motivos de cada decisão nos comentários.

### O que o pacote contém

`app.asar` (só o código compilado: nada de fontes, testes, documentação, mapas de depuração nem `node_modules`), os 28 scripts
PowerShell em `resources\scripts` (**fora** do asar, porque o PowerShell precisa lê-los do disco; o app confere o SHA-256 de
cada um antes de executar) e os idiomas `pt-BR` e `en-US` do Electron. Foi conferido que o conteúdo do instalador é **idêntico**,
arquivo por arquivo, ao app que passou nos testes.

### Endurecimento do Electron empacotado (fusíveis)

| Fusível | Estado | Por quê |
|---|---|---|
| `runAsNode` | desligado | Impede que o `Mago.exe` seja usado como um Node qualquer pela variável `ELECTRON_RUN_AS_NODE`. |
| `enableNodeOptionsEnvironmentVariable` | desligado | O app não usa `NODE_OPTIONS`. |
| `enableNodeCliInspectArguments` | desligado | O app não usa `--inspect`. |
| `onlyLoadAppFromAsar` | ligado | Só carrega o código de dentro do `app.asar`. |
| `enableEmbeddedAsarIntegrityValidation` | ligado | Recusa um `app.asar` adulterado. |
| `grantFileProtocolExtraPrivileges` | **ligado (padrão), de propósito** | A interface é carregada por `file://` e o script do Vite é um módulo: com este fusível desligado a janela abre **em branco** (comprovado em teste). Desligá-lo exige servir a interface por um protocolo próprio (`protocol.handle`), uma mudança de arquitetura que fica como melhoria futura. |

### Teste do app empacotado (`npm run e2e:packaged`)

Abre o `Mago.exe` de `release/win-unpacked` com perfil e TEMP isolados, **sem executar nenhuma otimização**, e confere: a
interface carrega de dentro do asar; o renderer continua isolado; a política de conteúdo bloqueia a rede; o cadastro funciona; a
**análise real** roda (o que prova que os scripts foram encontrados e que o hash de cada um confere); recomendações, tutoriais,
execução (sem nada aprovado) e privacidade renderizam; a **Home** e o menu aparecem, a logo leva à Home e a janela do ▶ lê o Windows
pelo pacote e é **cancelada** (nenhuma otimização roda); a aba Cuidados traz os 18 itens; o "Atualizar tudo" fica bloqueado sem a
permissão das ferramentas; a apresentação inicial, a escolha do jogo e o "Manter-me conectado" são conduzidos fechando e **reabrindo
o mesmo perfil quatro vezes** (a sessão volta sozinha, "Esquecer este computador" e a troca de senha apagam o arquivo do token, e um
arquivo adulterado é recusado); com uma **análise de formato antigo** no banco (o que uma instalação das Fases 0 a 10 deixa), o app novo
abre, a Home oferece "Analisar de novo", as demais páginas abrem sem quebrar e a análise guardada não é alterada; a pasta de dados real não foi tocada. Em uma **cópia** do pacote, ainda
prova que **(a)** um script PowerShell alterado depois do build é **recusado** e que **(b)** um `app.asar` adulterado **não
inicia**.

## Assinar no futuro

Para tirar o aviso do SmartScreen é preciso um certificado de assinatura de código e configurá-lo no electron-builder (as chaves
`win.signtoolOptions` ou `win.azureSignOptions`); hoje `electron-builder.yml` declara `signExecutable: false` e um teste confere
que nenhuma credencial entra no repositório. Mesmo assinado, um instalador novo pode precisar construir reputação, segundo a
página da Microsoft citada acima.

## Teste real (feito em 2026-10-12 e repetido em 2026-10-13, com os instaladores das Fases 6, 0 a 10 e 11)

Com a sua autorização, o ciclo completo foi executado **de verdade neste computador (Windows 11)**: instalar, abrir, atualizar
sobre a instalação existente, abrir de novo e desinstalar. A primeira rodada (2026-10-12) usou o build da Fase 6. A segunda
(2026-10-13) usou o instalador que era o atual **até a Fase 10** (SHA-256 `6bb49e22aea65e1084b49a96dbcd944a72e21b9db3b7202cff08e0bcdf5383d2`). A tabela abaixo descreve essa rodada; a instalação
real do instalador da Fase 11 vem logo depois dela. Antes e depois, o sistema foi comparado
(pastas de `Programs`, `LOCALAPPDATA` e `APPDATA`, chaves `HKCU\Software` e de desinstalação, atalhos, TRIM e plano de energia).

| Etapa (rodada de 2026-10-13, instalador das Fases 0 a 10) | Resultado observado |
|---|---|
| Instalar a 0.1.0 pelo assistente | O assistente mostrou "Escolha uma opção de instalação" ("Instalação limpa somente para o usuário atual"); escolhida a opção "Apenas para mim". Instalou em `...\Programs\Mago` (cerca de 322 MB); o app abriu a partir do instalador, com a logo nova na janela, e criou `%APPDATA%\Mago` |
| App instalado | Passou **38/38** no teste do app empacotado, apontado para a pasta instalada (incluindo a recusa de script e de `app.asar` alterados) |
| Atualizar para uma 0.1.1 (gerada só para o teste) | O assistente avisou "Já existe uma instalação por usuário. Irá reinstalar/atualizar". Uma única entrada no Windows, agora 0.1.1; **`mago.db` com o mesmo SHA-256** antes e depois; a versão nova abriu e o log registrou as duas versões |
| Desinstalar | Pasta do programa, atalhos e chaves removidos, sem sobrar `mago-updater`; **dados mantidos** |
| Estado final | **Idêntico ao de antes do teste**, exceto a pasta de dados que o próprio teste criou (sem nenhuma conta no banco), que foi removida depois. TRIM e plano de energia **nunca foram tocados**: o teste não aplicou nenhuma otimização |

Em 2026-10-12 o app instalado passou 24/24 (eram os testes que existiam então); a diferença para os 38 da segunda
rodada são as verificações das Fases 7 a 10 (o app empacotado atual passa 72, com as da Fase 11).

**Um defeito foi encontrado e corrigido.** Na primeira rodada, o desinstalador deixou para trás `%LOCALAPPDATA%\mago-updater`, com
uma cópia de **98 MB** do próprio instalador. É uma rotina padrão do electron-builder (a cópia serve a um atualizador que o Mago
não tem), e o desinstalador padrão não a remove. A correção está em [build/installer.nsh](../build/installer.nsh): a cópia é
apagada logo ao instalar e a pasta é removida ao desinstalar, sem tocar nos dados do usuário (um teste confere o arquivo e foi
validado injetando defeitos). O ciclo foi **refeito inteiro** com o instalador corrigido (o das Fases 0 a 10; o hash dele está no começo desta seção).

Sobre o método: o teste foi conduzido por programa (cliques enviados às janelas do assistente). Em instalações novas e na
desinstalação, quando a janela era consultada pela Automação de UI do Windows, o assistente **avançava sozinho**; num controle
em que nada foi consultado, ele **esperou** (20 segundos parado). Por isso as páginas descritas acima são as de uma passagem
conduzida só com cliques, sem esse efeito.

### Instalação real do instalador da Fase 11 (2026-10-13, 19:55)

Com a sua autorização, o instalador da Fase 11 (SHA-256 `f58f9238…7dc0`) foi executado **de verdade** neste computador, onde já havia uma
instalação das Fases 0 a 10 em uso, com uma conta e uma análise guardadas.

| O que foi observado | Resultado |
|---|---|
| Estado de partida | A pasta `...\Programs\Mago` e os atalhos existiam, mas o Windows **não tinha o registro do Mago** (nem a entrada em *Aplicativos instalados*, nem a chave de instalação). Não foi possível saber por quê: não foi obra dos testes. O instalador a tratou como instalação nova |
| Assistente | Modo "Apenas para mim", pasta padrão. **O assistente avançou sozinho** até a última página e fechou, com "Executar o Mago" marcada: o app abriu ao fundo (primeira abertura do build novo, com os dados reais) e foi fechado depois, sem erro no registro |
| Arquivos | **35 de 35 arquivos idênticos** (SHA-256) ao app que passou nos testes, 15 scripts PowerShell, `app.asar` novo; o único arquivo a mais é o desinstalador |
| Windows depois | Só duas diferenças, as esperadas: a entrada "Mago 0.1.0" em *Aplicativos instalados* e a chave de instalação passaram a existir. Pastas de `LOCALAPPDATA` e `APPDATA`, atalhos, TRIM e plano de energia **iguais**; nada sobrou de `mago-updater` |
| Seus dados | Pasta de dados mantida. O banco passou do esquema **5 para o 7** na primeira abertura, **sem perder nenhuma linha** (mesmas contagens por tabela), com a verificação de integridade do SQLite em "ok" e sem violações de chave estrangeira. Antes de instalar foi feita uma cópia de reserva do banco e da pasta do programa, apagadas depois |

**Não foi feito nesta instalação:** o teste do app empacotado **a partir da pasta instalada** (as janelas do teste ficam no topo e você estava jogando); os arquivos instalados são os mesmos que passaram nos 72 testes
do app empacotado. Também não foi repetido o desinstalador nem a atualização de uma versão para outra com este instalador.

### Reinstalação com a Etapa 1 (2026-10-13, 21:49)

Com a sua autorização ("Pode reinstalar o APP atualizado"), o instalador desta página (SHA-256 da seção 1, reconferido logo antes de executar) foi instalado por cima da instalação da Fase 11. Desta vez em **modo silencioso**, para evitar o assistente que avançava sozinho: `Mago-Setup-0.1.0.exe /S /currentuser` (só para o seu usuário, sem administrador).

| O que foi observado | Resultado |
|---|---|
| Instalador | Terminou com código 0 em poucos segundos. **O app não abriu sozinho** (no modo silencioso, não há a caixa "Executar o Mago") |
| Arquivos | **36 de 36 arquivos idênticos** (SHA-256) ao app que passou nos testes, com 16 scripts PowerShell (o novo é `action-services.ps1`); o único arquivo a mais é o desinstalador |
| Windows depois | Entrada "Mago 0.1.0" em *Aplicativos instalados* mantida (uma só). Pastas de `LOCALAPPDATA` e `APPDATA`, chaves `HKCU\Software`, atalhos, TRIM e plano de energia **iguais** ao antes |
| Seus dados | Eu só li nome, tamanho, data e hash dos arquivos de `mago.db` e da sessão mantida, e **não gravei nada** em `%APPDATA%\Mago`; o app **não foi aberto** com os seus dados nesta rodada, e o teste do app empacotado confirmou, por conta própria, que não tocou nessa pasta. Os arquivos de dados (`mago.db`, cache e preferências do Electron) têm modificações das **21:46 às 21:47**, antes de o build terminar e cerca de 2 minutos antes do instalador (21:49); o app não estava aberto quando o instalador rodou, então isso aponta para um uso anterior do app instalado, não para a instalação. O `remembered-session.bin` é das 20:03 |
| Serviços do Windows | Nenhum foi alterado: a instalação não executa nenhuma otimização. DiagTrack continua desativado e os quatro do Xbox, com início Manual |

**Não foi feito:** abrir o app instalado com os seus dados (a primeira abertura pede uma nova análise, porque o formato da análise passou para a versão 4), o teste do app empacotado **a partir da pasta instalada** (os arquivos são idênticos aos que passaram nos 72 testes), o desinstalador e a atualização de uma versão para outra com este instalador. Uma falha do meu script de apoio impediu gravar o inventário de hashes de **antes** da instalação, então a comparação "antes × depois" dos arquivos do programa foi feita contra o app testado (o que importa), e não contra a instalação anterior.

### Reinstalação com as Etapas 1 a 3 (2026-11-17)

Com a sua autorização (resposta "Sim" ao pedido de refazer o instalador e atualizar o app), o instalador desta página (hash da seção 1,
reconferido logo antes de executar) foi instalado por cima da instalação da Etapa 1, de novo em modo silencioso:
`Mago-Setup-0.1.0.exe /S /currentuser`.

| O que foi observado | Resultado |
|---|---|
| Instalador | Código 0 em 13 s; o app **não abriu sozinho** |
| Arquivos | **39 de 39 idênticos** (SHA-256) ao app que passou nos testes, com 19 scripts PowerShell (os novos desde a Etapa 1 são `action-mouse-accel.ps1`, `action-usb-suspend.ps1` e `action-visual-effects.ps1`); o único arquivo a mais é o desinstalador |
| Windows depois | Uma só entrada "Mago 0.1.0" em *Aplicativos instalados*. O atalho do menu Iniciar continua; o instalador **criou de novo o atalho na Área de Trabalho**, que não existia antes desta instalação |
| Seus dados | Os 71 arquivos de `%APPDATA%\Mago` (fora os caches do navegador interno) têm o **mesmo tamanho e a mesma data** antes e depois; só nome, tamanho e data foram lidos |
| Otimizações | Nenhuma foi executada: a instalação não aplica nada no Windows |

**Não foi feito:** abrir o app instalado com os seus dados (a primeira abertura pede uma nova análise, porque o formato da análise passou
para a versão 6), o desinstalador e a atualização de uma versão para outra com este instalador.

### Desinstalar e reinstalar (2026-11-30)

Com a sua autorização ("desinstale a versão antiga e instale a nova"), a versão de 2026-11-17 foi **desinstalada** e o instalador desta
página (hash da seção 1, reconferido logo antes de executar) foi instalado do zero, os dois em modo silencioso:
`"Uninstall Mago.exe" /currentuser /S` e depois `Mago-Setup-0.1.0.exe /S /currentuser`. Antes, os dados de `%APPDATA%\Mago` (sem os caches
do navegador interno) foram copiados para uma pasta temporária, por segurança.

| O que foi observado | Resultado |
|---|---|
| Desinstalar | A entrada "Mago 0.1.0" saiu de *Aplicativos instalados*, a pasta `%LOCALAPPDATA%\Programs\Mago` e o atalho do menu Iniciar sumiram |
| Seus dados depois de desinstalar | `mago.db` com o **mesmo SHA-256** de antes: o desinstalador não toca em `%APPDATA%\Mago` |
| Instalar | Uma só entrada "Mago 0.1.0"; atalhos no menu Iniciar e na Área de Trabalho; `%LOCALAPPDATA%\mago-updater` não ficou para trás |
| Arquivos | **47 de 47 idênticos** (SHA-256) ao app que passou nos testes, com 26 scripts PowerShell e a arte do papel de parede; o único arquivo a mais é o desinstalador |
| Abrir com os seus dados | Feito com uma **cópia** dos dados, numa área de trabalho invisível: o app instalado abriu sem erro no log, o banco continuou na versão 7 do esquema (não havia migração a fazer), com a mesma conta, as mesmas análises e medições |
| Otimizações | Nenhuma foi executada: instalar e desinstalar não aplicam nada no Windows |

## O que ainda não foi testado

Dito com clareza, para não parecer mais pronto do que está:

- **Atualizar de uma versão diferente e desinstalar com o instalador da Fase 11** (o desta página): o ciclo completo foi feito com o instalador das Fases 0 a 10;
  com este, só a instalação por cima foi feita (veja acima).
- **O modo "todos os usuários"** (pasta *Arquivos de Programas* e permissão de administrador). O UAC deste computador está
  desligado, então o pedido de permissão não pôde ser visto.
- **Pasta de instalação diferente da padrão**, instalação com o Mago aberto, e instalação silenciosa por linha de comando.
- **Só Windows 11** (a máquina de desenvolvimento). Windows 10 não foi testado. Não há build 32 bits nem ARM64.
- O comportamento real do SmartScreen com este arquivo **não foi observado**: o aviso depende de o arquivo ter vindo da internet
  (o instalador usado no teste foi gerado localmente) e **neste computador o SmartScreen está desligado** (a configuração
  `SmartScreenEnabled` do Explorer está em `Off`, lida sem alterar nada). Em outro computador, com o SmartScreen ligado, o aviso
  descrito na seção 2 é esperado.
- `npm audit` aponta 8 vulnerabilidades **moderadas** na cadeia de ferramentas de build (`sprintf-js`, dentro do electron-builder).
  **Nenhuma está no que vai dentro do app** (`npm audit --omit=dev` dá 0). Não foi usado `npm audit fix --force`, que trocaria
  versões da ferramenta de build sem teste.
