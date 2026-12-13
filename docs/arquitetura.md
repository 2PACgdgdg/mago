# Arquitetura

Este documento registra as decisões técnicas e por que foram tomadas. Itens marcados **(planejado)** ainda não existem.

## Stack

| Decisão | Escolha | Motivo |
|---|---|---|
| Shell desktop | Electron 44 | Já havia Node na máquina. Tauri exigiria instalar Rust e WPF/WinUI exigiria o SDK .NET, sem ganho para este escopo. |
| Linguagem | TypeScript 7 (estrito) | Contratos tipados entre interface e processo principal. |
| Interface | React 19 + Vite 8 | `@vitejs/plugin-react` 6 exige Vite 8; por isso **não** usamos `electron-vite` (aceita só Vite até 7). |
| Build do processo principal | esbuild | Simples, rápido, sem plugin. |
| Banco | `node:sqlite` (embutido) | Sem módulo nativo: a máquina não tem compilador C++, e `better-sqlite3` exigiria prebuilds para o Electron. Verificado no Electron 44.7 (SQLite 3.53). |
| Hash de senha | scrypt do `node:crypto` | Sem dependência. N=2^17, r=8, p=1 (mínimo recomendado pela OWASP), ~0,4 s por hash. |
| Validação | zod 4 | Mesmas regras no formulário e no processo principal. |
| Testes | Vitest + roteiro E2E no Electron real | Lógica testada isoladamente; a casca real testada de ponta a ponta. |

Peculiaridades das versões atuais: o Electron 44 não tem mais `postinstall` (o binário é baixado por `npm run setup`) e
o npm 11 bloqueia scripts de instalação por padrão.

## Identidade visual

A interface foi redesenhada em 2026-10-13 (ver [src/renderer/styles](../src/renderer/styles)). As regras que o código segue:

- **Tokens em um só lugar** ([global.css](../src/renderer/styles/global.css)): quatro superfícies de grafite quente (`--bg-0` a `--bg-3`), filete `--line`, texto em três níveis, **violeta** (`--accent`) só para links, seleção e foco, e **dourado** (`--gold`) só para o que executa algo: o selo ▶ e o botão principal da tela. Os estados usam verde, laranja e rosa (`--ok`, `--warn`, `--danger`).
- **Duas famílias, ambas do Windows** (o app não carrega nada da internet): **Sitka** para ler (títulos e texto) e **Bahnschrift** para a interface (menu, botões, etiquetas e números). Os algarismos ficam todos na altura das maiúsculas (`font-variant-numeric: lining-nums`): o Sitka usa algarismos "de texto", em que o 0 parece um o.
- **Seção sem caixa.** `.card` é só um filete no topo; a caixa fica para o que é uma unidade que se abre, se aprova ou se executa (lista em global.css: recomendação, item da Execução, tutorial, etc.). A explicação comum ("info") é uma nota com um filete violeta, não uma caixa.
- **O selo ▶** ([PlayButton.tsx](../src/renderer/components/PlayButton.tsx) e [play.css](../src/renderer/styles/play.css)): o triângulo já vem centrado no desenho (o ponto médio entre o centro de massa e o centro da caixa do triângulo cai no centro do disco), sem margem de compensação. Botão dourado cheio só no principal (tamanhos normal e grande); os ▶ menores são botões de contorno com o mesmo selo, e o ▶ sozinho é um disco dourado de 28 px.
- **Sem decoração que não informa:** nada de estrelas, brilhos, anéis, gradientes de fundo nem sombras. A única animação de entrada é a troca de página (opacidade) e a das etapas da apresentação.

## Processos e fronteiras de confiança

```
 Interface (renderer)           Preload                 Processo principal
 React, sandbox, sem Node  →  window.mago.invoke  →  valida remetente → valida payload (zod)
 CSP: nenhuma conexão          só canais do contrato        → confere sessão → executa → Result<T>
```

- A interface roda com `sandbox`, `contextIsolation` e sem `nodeIntegration`. Não tem `require`, `process` nem rede
  (`connect-src 'none'` na CSP do app empacotado). **Só o processo principal pode se conectar** (Fase 9, abaixo), e só com a permissão da pessoa.
- O preload expõe uma única função, `invoke`, e recusa qualquer canal fora de `IPC_CHANNELS`.
- O processo principal recusa chamadas cujo remetente não seja o frame principal da nossa janela, carregando o nosso
  `index.html` (ou o servidor do Vite em desenvolvimento; um app empacotado ignora essa variável de ambiente).
- Todo canal tem payload validado e erros internos nunca vazam: viram `INTERNAL` com mensagem genérica, e o detalhe vai
  para o log local.
- Navegação para fora do app, janelas novas e permissões de navegador são bloqueadas. A única permissão liberada é
  gravar texto na área de transferência.

O contrato de IPC está em [src/shared/ipc-channels.ts](../src/shared/ipc-channels.ts). Canais públicos (sem login) são
os de `PUBLIC_CHANNELS`; todos os outros exigem sessão.

## Contas e autenticação

- `AuthProvider` é a interface; `LocalAuthProvider` é a única implementação (SQLite local). Um provedor de nuvem futuro
  implementa a mesma interface sem alterar a interface do usuário.
- Senhas: scrypt com sal aleatório de 16 bytes, formato `scrypt$N$r$p$sal$hash`, comparação em tempo constante e
  rehash automático se os parâmetros ficarem desatualizados. Parâmetros adulterados no banco são recusados.
- Política: 10 a 128 caracteres, sem senhas comuns, sem conter o e-mail. O indicador de força é só visual.
- Recuperação: código de 100 bits gerado no cadastro, mostrado uma única vez, guardado só como hash. Pode ser
  regenerado com a senha. Não há e-mail de recuperação porque a conta é local.
- Bloqueio: 5 falhas livres, depois 1, 2, 4... até 30 minutos por conta, mais um freio global (15 falhas por minuto)
  contra varredura de e-mails. E-mail desconhecido e senha errada dão a mesma resposta e gastam o mesmo tempo.
- Sessão: só na memória do processo principal. A interface nunca recebe token.

Decisão registrada: **não** usamos "pepper" via DPAPI/`safeStorage` agora. Ele protegeria os hashes se só o arquivo do
banco vazasse, mas perder a chave (por exemplo, após reset de senha do Windows por um administrador) tornaria todas as
contas irrecuperáveis. Fica reservado para dados que justifiquem criptografia em repouso.

## Banco de dados

SQLite em `%APPDATA%\Mago\mago.db` (WAL, chaves estrangeiras ligadas). Migrações numeradas em
[src/main/db/database.ts](../src/main/db/database.ts), versão em `PRAGMA user_version`; um banco mais novo que o app é
recusado. Excluir a conta apaga em cascata configurações, eventos de segurança e análises. A tabela `scans` guarda o
resultado completo (JSON) e um resumo; ficam as 20 análises mais recentes de cada usuário.

## Análise do computador (Fase 1)

```
 Interface ── scan:start ──▶ ScanService ──▶ Scanner ──┬─▶ collect-hardware.ps1 ┐
        ◀── scan:progress ──┘ (1 por vez,     (paralelo) ├─▶ collect-system.ps1   ├─▶ JSON bruto
                               cancelável)               ├─▶ collect-drivers.ps1  │
                                                         ├─▶ collect-sensors.ps1  ┘
                                                         └─▶ nvidia-smi (CSV + XML)
   JSON bruto ─▶ normalize-*.ts ─▶ Fact{value, confidence, source, note} ─▶ observations + completeness ─▶ SQLite
```

- **Scripts só coletam.** Os `.ps1` em [resources/scripts](../resources/scripts) não interpretam nada: devolvem JSON cru.
  Toda a lógica (e, portanto, todo o teste) fica em TypeScript, com fixtures reais anonimizadas. São somente ASCII (o
  PowerShell 5.1 lê script sem BOM no codepage do sistema) e um teste barra qualquer cmdlet que altere o sistema.
- **Integridade.** O build calcula o SHA-256 de cada script e o embute no código (`__SCRIPT_HASHES__`); o
  [executor](../src/main/scan/runner.ts) recusa rodar um arquivo que não bata. O PowerShell é chamado por caminho fixo do
  sistema, sem argumentos vindos da interface. Residual conhecido: entre a conferência e a execução, quem já tem permissão
  de escrita na pasta do app poderia trocar o arquivo; no app instalado essa pasta exige administrador.
- **Selo de confiança em tudo.** `verified` (lido), `estimated` (deduzido, com nota obrigatória) ou `unavailable` (com o
  motivo). Os construtores em [fact.ts](../src/main/scan/fact.ts) rebaixam sozinhos para "indisponível" qualquer valor
  ausente. Um teste de integração garante que nenhum dado não verificado fica sem explicação.
- **Falha parcial não derruba a análise.** Cada coleta pode falhar, expirar ou devolver lixo: os campos afetados viram
  "indisponível" com o motivo e uma observação de "atenção" explica a limitação.
- **Idioma-independente.** O Windows desta máquina é pt-BR, e `Get-Counter` usa nomes traduzidos; por isso a amostragem
  usa as classes WMI `Win32_PerfFormattedData_*` e o `powercfg` é lido pelos valores hexadecimais (a frase muda com o idioma).
- **Conhecimento interpretado vira "estimado".** [knowledge.ts](../src/main/scan/knowledge.ts) traz as tabelas (arquitetura
  por família/modelo do CPUID, chipset pelo nome da placa, tipo de GPU pelo nome). Cada uma cita a fonte; o que não está na
  tabela devolve "não catalogado" em vez de um palpite. Fontes: kernel Linux (`intel-family.h`), AMD PPR e wiki de CPUID
  (comunitária, por isso `estimated`).
- **Descobertas da máquina real que viraram regra:** `AdapterRAM` do WMI trava em 4 GB (a VRAM vem do `nvidia-smi` ou do
  registro do driver, 64 bits); `System Product Name` e similares são texto genérico de firmware e não contam como dado;
  o último evento de tempo de boot do Windows pode ser de outra inicialização e só vale se for da atual;
  `nvidia-smi` não aceita `-d` junto com `-x`.
- **Privacidade da coleta.** Não coleta número de série, MAC, nome do computador/usuário nem argumentos de linha de comando
  dos programas de inicialização. A pasta pessoal vira `%USERPROFILE%`, e o SID da conta vira `HKCU`. Um teste de integração
  confere isso contra o usuário e o computador reais.
- **Observações, não recomendações.** [observations.ts](../src/main/scan/observations.ts) descreve estados objetivos
  ("UAC desativado", "Resizable BAR parece desativado") em linguagem neutra; um teste barra verbos de ordem. As
  recomendações, com justificativa e verificação de compatibilidade, são da Fase 2.

Limites conhecidos desta fase: sem temperatura da CPU (o Windows não a expõe sem driver de sensor; uma integração opcional
com ferramenta de sensores está planejada); sensores de GPU só para NVIDIA; Resizable BAR só deduzido para NVIDIA;
coleta sem administrador não testada na máquina de desenvolvimento (UAC desativado → todo processo roda elevado).

## Motor de recomendações (Fase 2)

```
 última análise ─┐
 perfil + jogo + ┼─▶ buildPlan() ─▶ RuleDefinition[].evaluate() ─▶ recommend | ok | insufficient | (silêncio)
 (user_settings) ─┘     (função pura)        │
                                              └─▶ plano: recomendações · ocultas por nível · verificadas · não avaliadas
```

- **Regras são dados tipados** ([rules/](../src/main/engine/rules)): cada uma declara id, área, nível mínimo e objetivos
  relevantes, e devolve resultados com as sete informações obrigatórias, evidências, compatibilidade e fontes. O catálogo está
  em [docs/regras-e-fontes.md](regras-e-fontes.md), e um teste garante que o documento e o código não se afastem.
- **Função pura:** a mesma análise com o mesmo objetivo e nível gera o mesmo plano (o relógio vem da própria análise).
- **Quatro desfechos por regra:** recomendar (automática, manual ou "não recomendada"); *ok* (verificado, nada a fazer);
  *insuficiente* (sem dado confiável: vira uma limitação declarada, nunca um palpite); ou não se aplicar.
- **Compatibilidade antes da recomendação:** cada regra checa o conjunto CPU + placa + GPU (ex.: Resizable BAR confere a
  plataforma AMD contra o requisito publicado; XMP confere o chipset Intel). Falha vira "não recomendada" com o motivo.
- **Invariantes testadas em toda recomendação gerada**, em todas as combinações de objetivo × nível × 7 cenários de
  hardware: sete informações presentes, ≥ 1 fonte oficial com URL HTTPS e data de verificação, evidência com selo, categoria
  coerente com a ação, evidência principal *verificada* nas automáticas, sem promessas de ganho, sem caminhos de menu sem
  fonte e ressalva obrigatória quando a evidência é estimada.
- **Fontes oficiais controladas:** o catálogo [sources.ts](../src/main/engine/sources.ts) só aceita Microsoft, NVIDIA, AMD e
  Intel. O canal `app:open-external` abre **somente** URLs idênticas às do catálogo (a interface nunca escolhe o endereço).
- **Preferências:** `pref.goal`, `pref.level` e (Fase 7) `pref.game` em `user_settings` (padrão: uso geral, nível Básico, o mais seguro).
- **Mapa antigo de análise:** análises de versões anteriores (sem `schema` 2) pedem uma nova análise, em vez de gerar um plano
  com dados que faltam.
- **Evidências novas na análise (Fase 2):** tipo de chassi e bateria, microcódigo, pacotes de plataforma AMD (só "está
  instalado?"), tamanho das pastas temporárias e antivírus registrados no Centro de Segurança.

## Execução com segurança (Fase 3)

```
 Interface ── exec:preview ──▶ lê o estado REAL (somente leitura) de cada ação do plano
           ── exec:start {ids, restorePoint, dryRun} ──▶ ExecutionService ──▶ Executor
 (aprovação item a item)                                     │  para cada alteração:
                                                             │  1 ler  →  2 (pular se já não faz sentido)  →  3 aplicar
        ◀── exec:progress (registro a cada passo) ───────────┘  4 CONFERIR com nova leitura  →  5 desfazer se não bateu
```

- **A interface não descreve o que executar.** Ela envia IDs de recomendações e booleanos (validados por zod). O
  `ExecutionService` reconstrói tudo a partir do plano atual e do **catálogo fixo** de ações
  ([catalog.ts](../src/main/actions/catalog.ts)); campos extras são descartados e uma recomendação que não é automática ou não
  está no plano é recusada.
- **Scripts auditáveis.** `action-*.ps1` têm modos `check` (somente leitura), `apply` e `revert`, parâmetros validados pelo
  PowerShell (`ValidateSet`/`ValidatePattern`/`ValidateRange`) e `-DryRun`, que **imprime o comando exato sem executar**. Testes
  barram execução dinâmica, rede, registro, programas fora de `fsutil`/`powercfg` e `exit` (os scripts rodam como bloco de
  script no processo elevado). A página Execução mostra o conteúdo e o SHA-256 antes da aprovação.
- **Ler antes, conferir depois.** O estado real é lido na prévia e de novo imediatamente antes de aplicar: um plano velho nunca
  é aplicado. Depois de aplicar, **uma nova leitura**, e não a resposta do script, decide se deu certo. Se a conferência não
  bate, a alteração é desfeita sozinha; se nem isso funciona, o registro diz `revert-failed` e mantém o valor guardado.
- **Desfazer sem pisar nas suas escolhas.** O valor anterior (e o plano de energia afetado) ficam guardados. Desfazer só
  restaura se o valor atual ainda é o que o Mago deixou; se você mudou depois, ele recusa e explica.
- **Ordem e cancelamento.** As reversíveis vêm antes da que apaga arquivos. Cancelar vale entre etapas: a etapa em andamento
  termina e é conferida (interromper no meio deixaria o Windows sem conferência). Fechar a janela no meio pede confirmação, e
  uma execução que ficou "em andamento" vira "interrompida" na abertura seguinte.
- **Elevação por UAC, só quando necessário** ([elevation.ts](../src/main/actions/elevation.ts)). Se o app já é administrador, nada
  é pedido. Caso contrário, uma etapa 1 sem privilégios chama `Start-Process -Verb RunAs`; o processo elevado **lê os bytes
  do script uma vez, confere o SHA-256 e executa esses mesmos bytes a partir da memória**, então trocar o arquivo no meio só faz
  a etapa falhar. A linha de comando elevada é montada pelo app, aceita só argumentos de uma lista fechada e o aplicativo nunca
  vê senha de administrador. "Não" no UAC (erro 1223) vira o estado *recusada*, e não um erro.
- **Ponto de restauração é um complemento.** O Windows limita a um por dia e a Proteção do Sistema pode estar desligada. O
  resultado real é comparado pelo **número de sequência** dos pontos (e não pelo texto de um aviso, que muda com o idioma). Com
  um ponto recente já existente a execução segue e explica; se o ponto pedido não pôde ser criado, **para antes de alterar
  qualquer coisa**. Só limpeza de arquivos → nenhum ponto (a Restauração do Sistema não recupera arquivos).
- **Ação irreversível = confirmação própria.** A limpeza exige uma caixa de confirmação específica (e o serviço recusa o
  pedido sem ela), separada da aprovação do lote. A simulação não exige, porque não apaga nada.
- **Uma operação por vez.** Análise, execução e "desfazer" se excluem (`BUSY`); a conta não é excluída no meio de uma execução.
- **Registro e privacidade.** Tabela `optimization_runs` (migração v3): o registro completo em JSON, as 100 execuções mais
  recentes por usuário, apagado em cascata com a conta e incluído na exportação. Os scripts nunca devolvem nomes de arquivos
  ou caminhos; a descrição de pontos de restauração de outros programas não é guardada.
- **O que o relatório mede.** O estado do Windows lido antes e depois (valor da configuração, quantidade e tamanho dos
  temporários, espaço livre). **Não mede desempenho** (FPS, latência, temperatura) e o relatório diz isso; uma nova análise
  confirma que a recomendação deixou de aparecer.

**Como foi testado sem alterar este computador** (decisão do projeto: nada de mudar o Windows real sem autorização explícita):

| Camada | Técnica |
|---|---|
| Orquestração (aplicar, conferir, desfazer, UAC recusado, ponto de restauração, cancelar, bloqueios, isolamento entre usuários) | Windows simulado em memória que cumpre o contrato dos scripts ([fake-windows.ts](../tests/main/helpers/fake-windows.ts)), com falhas injetáveis |
| Scripts | Análise estática de todos; leitura (`check`) real; `-DryRun` real comparando o comando impresso com o catálogo e conferindo que o estado do Windows não mudou |
| Limpeza de temporários | Execução **real**, mas só dentro de um perfil de usuário falso criado no teste (`USERPROFILE`/`TEMP` isolados, com uma trava que aborta se o ambiente não estiver isolado), incluindo atalhos (junction) e arquivos protegidos |
| Elevação | Linha de comando e lançador falso (recusa, hash errado, resultado ausente); cadeia real só com scripts de leitura, e arquivo adulterado depois da conferência (o processo elevado recusa com código 90) |

## Níveis Intermediário e Avançado (Fase 4)

- **Intermediário executável:** além do limite do estado máximo do processador (Fase 3), entra a troca do plano de energia
  *Economia de energia → Equilibrado* (`action-power-plan.ps1`). Mesmo molde de segurança das outras ações: ler o estado real,
  aplicar só se o plano ativo é exatamente o de Economia de energia (o script recebe o plano esperado e recusa se mudou), conferir
  por nova leitura, guardar o plano anterior e só desfazer se o plano atual ainda é o que o Mago deixou. Os GUIDs dos planos vêm do
  `powercfg /aliases` (`SCHEME_MAX` e `SCHEME_BALANCED`), sem tabela fixa. Quando essa regra dispara, a do limite do processador
  se cala (o limite vem do plano).
- **Avançado = orientação, com uma exceção (serviços).** Fora os três grupos de serviços da ampliação (abaixo), não existe ação executável no nível Avançado, de propósito: o que o Mago consegue
  fazer com base em documentação oficial já está no Intermediário, e o resto é explicação (recomendações manuais e o guia abaixo).
- **Overclock e undervolt, em módulo à parte** ([overclock.ts](../src/main/engine/overclock.ts), tipos em
  [shared/overclock.ts](../src/shared/overclock.ts)): função pura e somente leitura, canal `oc:guide` (exige o nível Avançado:
  `LEVEL_REQUIRED`), sem campo `action`/`executable`/`tutorialId`, sem valores sugeridos e sem execução. Testes impedem que a área
  entre no catálogo de ações ou nas regras e que o texto traga números de tensão, frequência ou offset.
- **Honestidade sobre níveis:** a abertura e as descrições dos níveis foram corrigidas para só prometer o que existe (a lista de
  "serviços que podem ser desativados" saiu, por não haver fonte oficial nem implementação).

## Tutoriais (Fase 5)

Código em [src/main/tutorials](../src/main/tutorials); tipos compartilhados em [src/shared/tutorials.ts](../src/shared/tutorials.ts).

- **Dados, não código:** cada tutorial é um objeto (`TutorialDef`) com *variantes*; cada variante tem uma condição (`when`:
  fabricante da placa, processador, GPU qualquer ou dedicada), passos, "como conferir", "como desfazer" e notas. Os passos usam o
  construtor `step(fonte, texto, ui)`: **a fonte (um id do catálogo de fontes) é obrigatória**, e `ui` lista os nomes de tela
  como a página os escreve. Notas sem fonte usam `mago(...)` e são exibidas como *Observação do Mago*.
- **Escolha da variante** ([resolve.ts](../src/main/tutorials/resolve.ts)): função pura de (tutorial, última análise, plano atual).
  `pick-best`: das variantes que batem com o computador, as de maior especificidade são as principais e as demais batidas ficam
  recolhidas; as que não batem são omitidas; se nada bate, valem as genéricas; se também não há, mostra tudo (nunca uma tela vazia).
  `alternatives`: todas as variantes são métodos válidos e aparecem. Sem análise, todas aparecem. O fabricante da placa vem do nome
  lido do Windows; um nome desconhecido não é adivinhado (`other`).
- **Serviço e IPC:** `TutorialService` (somente leitura) alimenta os canais `tutorials:list` e `tutorials:get`, ambos
  autenticados; o identificador é validado por `tutorialIdSchema` (letras minúsculas, dígitos, `.` e `-`, até 60) antes de chegar
  ao serviço, e erro interno não vaza caminho nem detalhe. Os tutoriais não têm caminho para executar nada: não existe ação,
  executável ou comando neles, e o catálogo de ações não os conhece.
- **Ligação com as recomendações:** a regra aponta `manual.tutorialId`; um teste lê o código das regras e exige que todo id exista
  no catálogo e que todo tutorial seja usado por alguma regra. A lista de tutoriais destaca os que o plano atual aponta.
- **Verificação das fontes:** além dos testes (toda fonte existe, todo passo tem fonte, todo texto com " > " tem `ui`, todo `ui`
  aparece no texto, sem promessa de ganho, sem valores de overclock, avisos de BIOS presentes), `npm run check-sources` busca as
  páginas oficiais e confere os nomes de tela e os termos entre aspas de cada passo contra a página que o passo cita. Só a ASUS tem
  variantes próprias de BIOS, porque é a única das fabricantes de placa cujas páginas puderam ser lidas por inteiro; um teste trava
  essa política (`VENDORS_WITH_STEPS`) para que ninguém acrescente menus de uma marca sem ter lido a página dela.
- **Interface:** [Tutorials.tsx](../src/renderer/pages/app/Tutorials.tsx) (lista, com "para este computador" em destaque) e
  [Tutorial.tsx](../src/renderer/pages/app/Tutorial.tsx) (detalhe; remontado a cada tutorial para o conteúdo do anterior não
  ficar à vista enquanto o novo carrega). Sem capturas de tela de BIOS de fabricantes (direitos autorais): só texto, com os nomes
  de tela destacados.
- **Testes:** [tutorials.test.ts](../tests/main/tutorials.test.ts) (integridade do catálogo, escolha de variante com os
  computadores de teste ASUS/AMD, ASUS/Intel, MSI, fabricante desconhecido, NVIDIA+AMD, sem análise; serviço), handlers e o roteiro
  de ponta a ponta, que compara a variante mostrada com a placa-mãe e o processador lidos **por fora do app** (WMI e Node).

## Perfis de uso (Fase 7)

```
 perfil (Trabalho | Jogos | Uso geral) ─▶ Goal interno ─┐
 jogo (só no perfil Jogos) ─▶ foco: latência | geral ────┼─▶ activeGoals() ─▶ regras cujo(s) objetivo(s) coincidem
 nível (Básico ⊂ Intermediário ⊂ Avançado) ─────────────┘                          │
                                                                                   └─▶ applyGameOverlay() ─▶ plano
```

- **Perfil e nível são ortogonais.** O nível limita o **alcance** (quais regras podem aparecer); o perfil escolhe o **propósito**
  (quais regras interessam). [games.ts](../src/shared/games.ts) guarda o mapa `PURPOSE_GOAL` (Trabalho → `work`, Jogos →
  `gaming-fps`, Uso geral → `general`); `competitive` e `stutter` são derivados do foco do jogo (`gamingGoals`), e uma regra
  se aplica se algum dos seus objetivos coincidir com os ativos. Objetivos gravados por versões antigas são migrados na
  leitura (`productivity` → `work`, `balanced` → `general`) por [prefs-repo.ts](../src/main/engine/prefs-repo.ts), e um jogo
  inválido vira "nenhum".
- **Dados de jogo com fonte em cada fato.** [engine/games.ts](../src/main/engine/games.ts) (`GAME_FACTS`) guarda por jogo: RAM,
  VRAM, espaço livre, tipo de disco, build mínimo do Windows, hardware listado, o que a plataforma exige (TPM 2.0, Secure Boot),
  se consta nas listas do NVIDIA Reflex e do AMD Anti-Lag 2, fatos e limites. Todo número carrega o id da fonte oficial; o que o
  fabricante não publica é `null` e vira "não listado". A VRAM é comparada com 3 % de tolerância (uma placa de "8 GB" informa
  ~7,96 GB). Firmware legado (BIOS) não tem Secure Boot: é tratado como desativado e a regra de plataforma sai como
  "não recomendada", nunca como "dados insuficientes".
- **Sobreposição por jogo** (`applyGameOverlay`): acrescenta a *nota do jogo* (com fonte) a uma recomendação ou a **remove** para
  `plan.notApplicable` com o motivo (Reflex fora do ARC Raiders; Reflex e Anti-Lag fora de jogos offline). A interface lista o
  que foi deixado de fora, para o plano não parecer menor sem explicação.
- **Regras novas:** `game.requirements` (Básico) e `game.platform-security` (Intermediário), só no perfil Jogos; `work.heavy-processes`
  e `work.restart` ([rules/work.ts](../src/main/engine/rules/work.ts)), só no perfil Trabalho e **sempre manuais**. Os limites do
  Trabalho (50 % de RAM em uso, 2 GB por programa, 7 dias sem reiniciar) são **critério do Mago** e a tela diz isso. Processos
  protegidos (sistema, segurança, o próprio Mago) nunca são candidatos (`isProtectedProcess`).
- **As garantias do modo Trabalho são invariantes de teste**, não só texto: o catálogo de ações é fixo (14 ações revisadas: 4 na Fase 7, 3 na Fase 11, 3 de serviços na Etapa 1, 2 do Input lag na Etapa 2, a dos efeitos visuais na Etapa 3 e a do papel de parede na Fase 14, cada uma decidida se pode ou não chegar ao modo Trabalho; as de serviços, do Input lag e dos efeitos visuais não chegam; a do papel de parede chega, porque só troca a imagem da área de trabalho); os scripts
  são varridos em busca de comandos de serviços, Windows Update, Defender, firewall e UAC; nenhum plano propõe ação fora da lista
  nem recomendação automática de segurança. Os testes foram validados com **defeitos injetados** (mutação): ao inserir
  `Stop-Service wuauserv` num script, o teste falha.
- **Emblemas:** [GameBadge.tsx](../src/renderer/components/GameBadge.tsx) desenha um monograma e uma cor originais por jogo.
  Logotipos oficiais são marcas registradas e não são usados.
- **Sem rede.** Esta fase não adicionou nenhuma conexão: os dados dos jogos estão no código e são relidos de fora, por
  `npm run check-sources` (que roda com internet, fora do app). Os domínios aceitos para abrir fontes no navegador são os
  oficiais de cada jogo (riotgames.com, epicgames.com, fortnite.com, activision.com, steampowered.com, fivem.net).
- **Testes:** [games.test.ts](../tests/main/games.test.ts) (dados, comparações, sobreposição, tolerâncias),
  [work-mode.test.ts](../tests/main/work-mode.test.ts) (as garantias), as invariantes gerais do motor com o produto perfil × jogo ×
  nível × cenário, e o roteiro de ponta a ponta, que compara o que a tela mostra com a RAM (WMI) e o Secure Boot
  (`Confirm-SecureBootUEFI`) lidos **por fora do app**.

## Monitoramento em tempo real (Fase 8)

```
 página aberta ── monitor:start ──▶ MonitorService ──▶ PowerShellRunner.stream('monitor-sampler.ps1')   (hash conferido antes)
      │                                │                       │ uma linha de JSON a cada 2 s
      │ ◀── monitor:sample / state ────┤ ◀── parseMonitorLine (zod) ── buildSample ◀── nvidia-smi (1 consulta por leitura)
      └─ sair / pausar / logout / análise / fechar ──▶ monitor:stop ──▶ processo do leitor encerrado
```

- **Leitor** ([monitor-sampler.ps1](../resources/scripts/monitor-sampler.ps1)): somente leitura, ASCII, sem rede nem gravação em disco;
  um ciclo lê CPU, memória, GPU e discos (cada seção com seu `try/catch`: a falha de uma não derruba as outras). Se a saída padrão
  fecha, a próxima escrita falha e ele encerra sozinho. As consultas WMI de contadores levam ~270 ms cada neste PC, daí o intervalo fixo de 2 s.
  O leitor roda sob as mesmas regras dos scripts de coleta (um teste varre os comandos que alteram o sistema, incluindo este arquivo).
- **`PowerShellRunner.stream`** ([runner.ts](../src/main/scan/runner.ts)): mesma verificação de hash, mesmo caminho fixo do PowerShell e argumentos
  fixos (o intervalo vem do Mago, não da interface). Entrega linhas inteiras (junta pedaços, tira o BOM) e avisa uma vez quando o processo termina.
- **Tipos que impedem a mentira** ([shared/monitor.ts](../src/shared/monitor.ts)): toda leitura é `Reading = { ok: true, value } | { ok: false, reason }`.
  A interface é obrigada pelo compilador a tratar o "indisponível", e os testes varrem toda amostra possível: valor vivo ⇒ número finito,
  indisponível ⇒ motivo de verdade. O motivo descreve o que o **Mago** leu ("o Windows não informou", "só consegue ler isso de GPUs NVIDIA"),
  nunca afirma que o hardware não tem o sensor.
- **GPU** ([parse.ts](../src/main/monitor/parse.ts)): os contadores `GPUEngine`/`GPUAdapterMemory` do Windows usam o LUID do adaptador;
  o leitor liga cada LUID a uma GPU pela propriedade de dispositivo `Gpu_Luid` (não documentada nas páginas lidas; validada contra o
  `nvidia-smi` por um teste de integração). O uso da GPU é o do **motor mais ocupado**, como o Gerenciador de Tarefas; contadores sem GPU
  correspondente (renderizadores por software) são ignorados e contados. Para NVIDIA, [nvidia-live.ts](../src/main/monitor/nvidia-live.ts) consulta o
  `nvidia-smi` (caminho fixo, sem argumentos da interface; campos de limitação recusados por drivers antigos caem para a consulta básica).
  O uso que o próprio driver informa (`utilization.gpu`) tem outra definição e fica em campo separado, nunca misturado ao do Windows.
- **Serviço** ([service.ts](../src/main/monitor/service.ts)): uma geração por início/parada descarta linhas e saídas de um leitor antigo;
  não acumula atraso (se o `nvidia-smi` demora, descarta leituras novas); um leitor que cai sozinho vira erro explicado, nunca "rodando".
  `scan:start` para o monitoramento antes (a análise mede o computador como ele está), e `monitor:start` recusa durante uma análise.
  O processo principal também o encerra ao fechar ou recarregar a janela e ao sair do app.
- **Medições** ([measure.ts](../src/main/monitor/measure.ts), [measurement-repo.ts](../src/main/monitor/measurement-repo.ts)): 30 s fixos, no mínimo 5 leituras;
  média/mínimo/máximo só das leituras que existiram; o que nunca foi lido vira "indisponível" com o motivo. Tabela `monitor_measurements`
  (migração v4): resumos por conta, as 30 mais recentes, apagadas em cascata com a conta e incluídas na exportação. A comparação mostra
  `depois − antes`, lista as otimizações **reais** do histórico aplicadas entre as duas (simulações e falhas não contam) e leva sempre os avisos
  de que uma diferença não prova a causa e de que o Mago não classifica mudanças como melhores ou piores.
- **Canais:** `monitor:start`, `monitor:stop`, `monitor:measure` (nome opcional de até 60 caracteres), `monitor:measure-cancel`, `measurements:list`,
  `measurements:compare`, `measurements:delete` (identificadores só em formato UUID) e os eventos `monitor:sample` e `monitor:state`. Todos exigem sessão.
- **Testes:** [monitor-parse](../tests/main/monitor-parse.test.ts) (com linhas reais do leitor), [monitor-measure](../tests/main/monitor-measure.test.ts),
  [monitor-service](../tests/main/monitor-service.test.ts), os canais em [handlers.test.ts](../tests/main/handlers.test.ts), `stream` em
  [scan-runner.test.ts](../tests/main/scan-runner.test.ts), a integração real [monitor.integration.test.ts](../tests/integration/monitor.integration.test.ts)
  e o roteiro de ponta a ponta, que compara a tela com leituras independentes do Windows e confere que o processo do leitor aparece e some no Windows.

## Consulta à internet e notas dos jogos (Fase 9)

```
 aba de notas ── patchnotes:get {jogo} ──▶ PatchNotesService ──▶ cache (SQLite, por conta)
 (interface, sem rede)                       │  chave ligada?  ── não ──▶ só o que já estava guardado
                                             └─ sim ─▶ OfficialHttp.getJson(url montada aqui, permissão: () => ligada?)
                                                          │ lista exata (host + caminho + parâmetros), https, GET, sem cookies
                                                          └─▶ parseSteamNews / parseDiscourseTopics (zod) ──▶ cache + registro
```

- **Única porta de saída** ([net/official-http.ts](../src/main/net/official-http.ts)): `AllowRule` por endereço (host exato, caminho exato, parâmetros por
  expressão regular inteira); recusa http, usuário/senha, porta, fragmento, outro servidor (inclusive `api.steampowered.com.evil...` e o truque do `@`);
  `redirect: 'manual'` e só segue se o destino também estiver na lista (até 2 saltos); `credentials: 'omit'`; só `Accept` e `User-Agent`; 10 s de prazo; 1 MB
  de limite (pelo `content-length` e pelos bytes realmente lidos); só `application/json`. A permissão (`allowed()`) é conferida **antes de cada
  pedido, inclusive de cada salto**. Todo pedido (e toda recusa) entra num registro em memória (50 itens). Em produção a conexão usa `session.fromPartition('mago-official')`,
  uma partição **sem** `persist:` (cookies e cache só na memória).
- **Permissão** ([net/network-service.ts](../src/main/net/network-service.ts)): chave `net.consent` em `user_settings` (ausente = desligada; guarda quando foi ligada). Por conta.
  Vai ao resumo de privacidade (`networkRequests: 'off' | 'official-sources-only'`) e à exportação.
- **Fontes** ([patchnotes/sources.ts](../src/main/patchnotes/sources.ts)): uma tabela por jogo; cada fonte é `auto` (tem leitor: Steam ou Discourse) ou só link (com o
  motivo). **As regras de endereço do cliente de rede são derivadas dessa tabela**, então uma fonte nova não ganha acesso à rede sem aparecer na lista mostrada à pessoa.
  Quem não é `auto` não tem endereço consultável (um teste confere).
- **Leitores** ([patchnotes/parse.ts](../src/main/patchnotes/parse.ts)): validam com zod, descartam o que não é do desenvolvedor (`feeds=steam_community_announcements`) ou é de outro jogo,
  limpam texto (BBCode da Steam → no máximo 8 linhas de 200 caracteres; marcas HTML do Discourse) e **reconstroem o endereço de cada publicação** a partir do identificador.
  Formato inesperado ⇒ erro explicado ("o Mago não mostra o que não consegue ler com segurança"), nunca dado.
- **Serviço** ([patchnotes/service.ts](../src/main/patchnotes/service.ts)): sem permissão, **nenhuma chamada de rede** (testado nos 7 jogos, com e sem "atualizar"); cache de 1 h; intervalo mínimo de 60 s por conta e
  fonte (também para "Atualizar agora"); consultas simultâneas da mesma fonte viram uma; falha mantém as notas guardadas e o erro continua sendo dito. Abrir uma publicação (`patchnotes:open`):
  a interface só manda identificadores; o endereço vem do cache e é conferido contra o formato da fonte antes de ir ao navegador (um endereço adulterado no banco não sai).
- **Canais:** `network:get`, `network:set`, `network:log`, `patchnotes:catalog` (sem rede), `patchnotes:get`, `patchnotes:open`, `patchnotes:clear`. Todos exigem sessão.
- **Banco:** migração v5, `patch_notes_cache` (por conta e fonte; apagada em cascata com a conta; entra na exportação).
- **Testes:** [net-http](../tests/main/net-http.test.ts), [patchnotes-parse](../tests/main/patchnotes-parse.test.ts) (respostas reais das fontes), [patchnotes-service](../tests/main/patchnotes-service.test.ts),
  os canais em [handlers.test.ts](../tests/main/handlers.test.ts), `npm run check-sources` (lê os feeds de verdade com o código do app) e o roteiro de ponta a ponta, que compara a tela com as
  fontes lidas por fora e observa a rede por fora (sessão de rede do Mago e sessão da interface).

## Atualizações (Fase 10)

```
 página Atualizações ── updates:overview ──▶ UpdatesService ──▶ collect-updates.ps1 (leitura LOCAL: sem rede, sem permissão)  + última análise (GPUs, drivers)
                     ── updates:check {windows-update | winget} ──▶  permissão das ferramentas? ── não ──▶ nada é acionado
                                                                      └ sim ─▶ collect-windows-update.ps1 (Windows Update Agent, só Search)   ou   winget upgrade (só listagem)
```

- **Duas permissões independentes** ([net/network-service.ts](../src/main/net/network-service.ts)): `net.consent` (fontes oficiais de notas, Fase 9) e `net.tools` (acionar o winget e o Windows Update).
  Quem se conecta, nas ferramentas, é a ferramenta: por isso a chamada **não** passa pelo cliente HTTP oficial, e a tela lista o que cada uma faz e a quem se conecta ([tools-info.ts](../src/main/net/tools-info.ts)).
  O registro de consultas ([net-log.ts](../src/main/net/net-log.ts)) é um só e guarda os dois tipos (`http` e `tool`).
- **Leitura local** ([collect-updates.ps1](../resources/scripts/collect-updates.ps1)): somente leitura; só consulta o estado dos serviços; lê as políticas documentadas; do servidor da organização só
  se existe. Roda sem permissão, porque nada sai do computador.
- **Busca do Windows Update** ([collect-windows-update.ps1](../resources/scripts/collect-windows-update.ps1)): só `IUpdateSearcher.Search("IsInstalled=0 and IsHidden=0")` e metadados. Um teste varre o código
  e barra baixar, instalar, desinstalar, ocultar, mexer em serviços e em configuração (validado por mutação). O prazo é de 4 minutos e dá para cancelar.
- **winget** ([updates/winget.ts](../src/main/updates/winget.ts)): caminho fixo do usuário (`%LOCALAPPDATA%\Microsoft\WindowsApps\winget.exe`, nunca pelo PATH), argumentos fixos
  (`upgrade --source winget --disable-interactivity`; a fonte `msstore` não é consultada porque exige aceitar termos). A tabela é interpretada pela **posição** das colunas (o idioma muda os
  cabeçalhos, não as posições); linha cujo id não segue o padrão de pacote é descartada e contada. `interpretWinget` é uma função pura testada com saídas reais; o comando mostrado
  (`winget upgrade --id <id> --source winget`) é montado pelo processo principal e **nunca executado** pelo Mago.
- **Serviço** ([updates/service.ts](../src/main/updates/service.ts)): a permissão é conferida antes de cada chamada; consultas simultâneas viram uma; intervalo mínimo de 60 s; os resultados ficam **só em memória**,
  por conta (`clear()` ao sair da conta ou excluí-la); cancelar aborta o processo. Nenhuma versão mais nova de driver de vídeo é consultada (motivo na tela).
- **Canais:** `updates:overview`, `updates:check` (só `windows-update` ou `winget`; recusado durante uma análise), `updates:cancel`, `updates:open-windows-update` (sem argumentos: o endereço é do Mago) e `network:set` agora aceita `{ enabled?, tools? }`. Todos exigem sessão.
- **Testes:** [updates-parse](../tests/main/updates-parse.test.ts) (saídas reais), [updates-service](../tests/main/updates-service.test.ts), os canais em [handlers.test.ts](../tests/main/handlers.test.ts), a varredura dos scripts em
  [actions-scripts.test.ts](../tests/main/actions-scripts.test.ts), a integração real e o roteiro de ponta a ponta (que compara a tela com leituras independentes do Windows e confere que nada foi instalado).

## Fase 11: sessão mantida, apresentação inicial, cuidados e "Atualizar tudo"

Análise feita antes de mexer: a sessão só existia na memória do processo principal (`SessionStore`), as preferências já ficavam em `user_settings` (`pref.goal/level/game`, uma linha por chave e conta) e a navegação é uma `HashRouter` com as rotas protegidas por `RequireAuth`. A fase seguiu essa arquitetura: IPC tipado com validação zod, repositórios por assunto, migrações novas (nunca editando as publicadas) e contextos React acima das rotas.

```
 login (rememberMe) ─▶ auth:login ─▶ SessionStore.start ─▶ RememberedSessions.remember  (token cifrado em arquivo + SHA-256 no banco)
 abrir o app        ─▶ RememberedSessions.restore ─▶ SessionStore.start   (expirada / adulterada / revogada: apaga e mostra o login)
 /app               ─▶ RequireOnboarding ─▶ onboarding:get ─▶ /boas-vindas (6 passos + jogo) ─▶ onboarding:finish
 Atualizações       ─▶ updates:upgrade-preview ─▶ (confirmação) ─▶ updates:upgrade-start ─▶ winget upgrade --all ─▶ evento updates:upgrade-progress
                                                                       └ depois: nova listagem do winget decide o resultado de cada programa
```

- **Banco:** migração v6 `remembered_sessions` (id, usuário, hash do token, criada, último uso, validade; apagada em cascata com a conta) e v7 `winget_upgrade_runs` (uma linha por conta com o JSON da última operação, validado por zod ao ler). `onboarding.done` usa `user_settings`.
- **Sessão mantida** ([auth/remembered-session.ts](../src/main/auth/remembered-session.ts)): o cofre (`SecretVault`, o `safeStorage` do Electron) e o arquivo do token (`TokenFile`, gravado em arquivo temporário e renomeado) são injetados, então tudo é testado sem o Windows. `restore()` nunca lança: qualquer divergência apaga a sessão. `revokeRememberedSessions` é chamado pelo provedor de autenticação ao trocar e ao redefinir a senha.
- **Apresentação e cuidados:** [onboarding/repo.ts](../src/main/onboarding/repo.ts) (JSON `{ at, skipped }`; valor corrompido conta como "não concluída") e [care/content.ts](../src/main/care/content.ts) (conteúdo como dado, com as fontes do catálogo e a observação do Mago por item). No renderer, `OnboardingProvider` e `RequireOnboarding` ficam acima das rotas; em caso de erro de leitura a pessoa **não** é trancada fora do app (conta como concluída).
- **Atualizar tudo** ([updates/winget-upgrade.ts](../src/main/updates/winget-upgrade.ts), [updates/service.ts](../src/main/updates/service.ts)): os argumentos saem só de `upgradeArgs()` (a interface envia apenas o id da lista confirmada e a escolha dos contratos; campos extras são descartados pelo zod). O ▶ de uma linha da tabela usa o MESMO caminho com `target`: `updates:upgrade-preview { packageId }` só segue se o id constar na listagem nova que o serviço acabou de fazer (comparação exata, como o `--exact`), e `upgradeArgs(accept, target)` troca `--all` por `--id <id> --exact` (o id é conferido de novo contra `WINGET_ID`; um id que parece opção nunca chega ao `spawn`). Um programa isolado não leva o cabeçalho `(n/N)` na saída do winget, então `UpgradeTracker` em modo `single` atribui a saída inteira a ele. `SpawnUpgradeProcess` roda o winget real e entrega a saída linha a linha (separa em `\r`, `\n` e `\r\n`, decodifica UTF-8 sem partir caracteres, prazo de 90 minutos). `UpgradeTracker` acompanha o que a tela mostra; o **resultado** vem de uma nova listagem do winget (`finalize`). O serviço é de operação única (`BUSY` para uma segunda atualização, para verificar e para sair/excluir a conta), emite o andamento por `updates:upgrade-progress` (no máximo a cada 250 ms, e sempre o estado final) e guarda o resultado em [updates/upgrade-repo.ts](../src/main/updates/upgrade-repo.ts).
- **Canais novos:** `auth:remember-info` (público: a tela de login precisa saber se a opção é possível), `auth:remember-revoke`, `onboarding:get`, `onboarding:finish`, `care:get`, `updates:upgrade-preview`, `updates:upgrade-start`, `updates:upgrade-status` e o evento `updates:upgrade-progress`. `auth:login` agora recebe `rememberMe` e devolve `remembered`.
- **Testes:** [remembered-session](../tests/main/remembered-session.test.ts) (validade deslizante, teto de 90 dias, adulteração, outro usuário, revogação), [care](../tests/main/care.test.ts), [winget-upgrade](../tests/main/winget-upgrade.test.ts) (argumentos, mensagens reais, acompanhamento, processo real de teste, repositório e exportação), [updates-service](../tests/main/updates-service.test.ts) (pré-visualização, confirmação de uso único, conferência pela nova listagem, operação única), os canais em [handlers.test.ts](../tests/main/handlers.test.ts) e o roteiro de ponta a ponta.

### Home, botão ▶ e ações automáticas novas (continuação da Fase 11)

```
 ▶ (Home, Recomendações, Execução)  ─▶  PlayProvider.open({ ids })  ─▶  exec:preview (lê o Windows AGORA, só leitura)
                                         └ janela: o que vai mudar × o que já está certo ─▶ clique em "Executar agora" ─▶ exec:start ─▶ RunView (andamento, antes/depois, desfazer)
 ▶ "Abrir no Windows"  ─▶  app:open-settings { page: id }  ─▶  ms-settings:… da lista fixa (shared/settings-pages.ts)
```

- **Rotas:** `/app` é a **Home** ([pages/app/Home.tsx](../src/renderer/pages/app/Home.tsx)) e o resumo de hardware passou para `/app/painel`. A logo da barra lateral é um link para a Home (`data-testid="logo-home"`). As funcionalidades da Home vêm do **registro** ([shared/features.ts](../src/shared/features.ts), campo `home`: grupo, rota, ícone, frase e texto do botão): uma só fonte para a Home, a página de apresentação e a documentação.
- **Um só caminho de execução.** O ▶ não executa nada por conta própria: `PlayProvider` ([play/PlayContext.tsx](../src/renderer/play/PlayContext.tsx)) abre a janela, chama `exec:preview` e, no segundo clique, `exec:start`, o MESMO caminho da página Execução (catálogo fixo de ações, scripts com hash conferido, conferência por nova leitura, histórico, desfazer). A interface continua enviando só o id da recomendação. Itens irreversíveis exigem a confirmação específica; "Só simular" não altera nada.
- **Ações automáticas novas** ([actions/catalog.ts](../src/main/actions/catalog.ts)): `power.set-high-performance-plan` (powercfg /setactive SCHEME_MIN; só desktop, só do Equilibrado, só se o plano existir), `gaming.enable-game-mode` (grava só `HKCU\Software\Microsoft\GameBar\AutoGameModeEnabled`, que a Microsoft documenta; sem administrador) e `storage.empty-recycle-bin` (`Clear-RecycleBin -Force`; irreversível). Cada uma tem script próprio, regra própria (`power.high-performance`, `win.gamemode`, `storage.recycle-bin`) e fontes no catálogo.
- **Registro do Windows, com limite.** Antes da Fase 11 nenhum script de ação tocava no registro. Agora **um** script pode, e o teste estático ([actions-scripts.test.ts](../tests/main/actions-scripts.test.ts)) só aceita a chave e o valor documentados, em HKCU, e proíbe HKLM, `reg.exe` e qualquer outro caminho. O script tem um gancho de teste (`MAGO_TEST_GAMEBAR_KEY`) que só aceita chaves descartáveis dentro de `HKCU:\Software\MagoTest\`: os testes gravam e desfazem de verdade **ali**, nunca na chave real.
- **Análise:** a coleta ganhou a contagem de itens da Lixeira (`Shell.Application`, só leitura) e o esquema da análise passou para 3, então análises antigas pedem uma nova (as regras não adivinham o que não foi lido).
- **Páginas das Configurações** ([shared/settings-pages.ts](../src/shared/settings-pages.ts)): lista fixa de 9 endereços `ms-settings:` que constam na página da Microsoft; o canal `app:open-settings` recebe o **id**, nunca o endereço. Recomendações manuais e tutoriais do Windows apontam para um id (`settingsPage`).
- **Testes:** [actions-phase11](../tests/main/actions-phase11.test.ts) (catálogo, regras e execução no Windows simulado), [settings-pages](../tests/main/settings-pages.test.ts), os scripts reais em [actions-scripts](../tests/main/actions-scripts.test.ts) e o roteiro de ponta a ponta (Home, janela do ▶ em simulação, Recomendações, Execução, tutoriais, Configurações).

## Ampliação da otimização, Etapa 1: serviços do Windows

Primeira de quatro etapas combinadas com a pessoa que usa o app (serviços; aba de input lag; efeitos visuais e guias; remoção de
apps pré-instalados). Cada etapa só segue depois de a anterior ser mostrada e aprovada. Detalhes das fontes e das regras em
[regras-e-fontes.md](regras-e-fontes.md).

- **Lista fixa e única.** [shared/managed-services.ts](../src/shared/managed-services.ts) tem seis serviços em três grupos (`telemetry` =
  DiagTrack, `fax` = Fax, `xbox` = os quatro do Xbox). Há três cópias dessa lista (TypeScript, [collect-system.ps1](../resources/scripts/collect-system.ps1) e
  [action-services.ps1](../resources/scripts/action-services.ps1)), e um teste exige que sejam idênticas. SysMain e Remote Registry não entram (a
  Microsoft os marca como "Don't disable").
- **Análise (esquema 4).** A coleta passou a guardar `services.managed`: tipo de início e estado dos seis serviços (Windows via `Win32_Service`). Análises
  antigas pedem uma nova.
- **Script `action-services.ps1`.** Modos `check`, `apply` e `revert`, `-Group` obrigatório, `-Expect` (apply) e `-Restore` (revert) validados por padrão
  restrito antes de o corpo rodar. Só `Set-Service` e `Stop-Service`/`Start-Service`; nada de registro, `sc.exe` ou programa externo. Confere **todos** os
  serviços do pedido antes de alterar o primeiro.
- **Catálogo** (`ActionSpec`): três ações (`services.disable-telemetry`, `services.disable-fax`, `services.disable-xbox`) criadas por uma só fábrica. Campos novos:
  `checkArgs` (a leitura é por grupo), `restorePointRequired` (ponto de restauração obrigatório), `caution` (pergunta que a pessoa marca; no Xbox, "não uso o app
  Xbox…") e `refusalKinds` (tipos de falha em que o script recusou **antes** de alterar algo: o executor então não desfaz automaticamente, para não sobrescrever o
  que a pessoa mudou nesse meio-tempo).
- **Ponto de restauração obrigatório em três camadas:** a interface mostra a caixa marcada e bloqueada; o `ExecutionService` recusa o pedido sem ele (`VALIDATION`);
  e, se o Windows não criar o ponto (Proteção do Sistema desligada, por exemplo), o executor para antes de alterar e explica. A confirmação `confirmCaution`
  é exigida da mesma forma no processo principal, não só na tela.
- **Regras** ([rules/services.ts](../src/main/engine/rules/services.ts)): uma por grupo, nível Avançado, perfis de jogos e Uso geral, **nunca Trabalho**. Só
  propõem quando o serviço está ativo; ausente, já desativado, "atrasado" ou de sistema vira "verificado" ou silêncio, com o motivo.
- **Testes:** [services-etapa1](../tests/main/services-etapa1.test.ts) (lista fixa, política estática do script, leitura e simulação reais só de leitura, catálogo,
  regras e execução inteira no Windows simulado), mais os ajustes em `work-mode`, `actions-scripts`, `engine-rules` e `docs`. O aplicar e o desfazer **reais**
  não foram executados neste computador.

## Ampliação da otimização, Etapa 2: aba Input lag

Segunda das quatro etapas combinadas. Detalhes das fontes e dos textos em [regras-e-fontes.md](regras-e-fontes.md).

- **Quatro regras novas** ([rules/input-lag.ts](../src/main/engine/rules/input-lag.ts)), todas só nos perfis de jogos (nunca Trabalho nem Uso geral) e com a área nova `input`: `input.mouse-acceleration` (Intermediário, automática), `input.usb-selective-suspend` (Avançado, automática), `input.hags` e `input.fullscreen-optimizations` (Avançado, manuais). O Modo de Jogo continua em `win.gamemode`.
- **Duas ações novas** no catálogo: `input.disable-mouse-acceleration` (`action-mouse-accel.ps1`, sem administrador, ponto de restauração opcional) e `input.disable-usb-selective-suspend` (`action-usb-suspend.ps1`, com administrador e ponto de restauração obrigatório, como os serviços). Os dois usam `refusalKinds` para não desfazer por cima de uma escolha da pessoa quando o script recusa antes de alterar.
- **A primeira exceção ao "nada de `Add-Type`"** é o script do mouse, que chama `SystemParametersInfo` com uma assinatura fixa (a segunda é o dos efeitos visuais, na Etapa 3). O teste estático ([actions-scripts.test.ts](../tests/main/actions-scripts.test.ts) e [input-lag-etapa2.test.ts](../tests/main/input-lag-etapa2.test.ts)) só libera `Add-Type` nesses arquivos e confere que há uma só chamada, com essa assinatura, e que o script não toca no registro.
- **Análise (esquema 5):** a coleta passou a guardar o índice da suspensão seletiva de USB na tomada e o nível de aceleração do mouse (`power.usbSelectiveSuspendAC` e `power.mouseAccelerationLevel`). Análises antigas pedem uma nova.
- **A página** ([InputLag.tsx](../src/renderer/pages/app/InputLag.tsx)) não cria recomendações: ela lê o plano e mostra, para cada um dos cinco itens ([shared/input-lag.ts](../src/shared/input-lag.ts)), o estado (recomendado, verificado, não avaliado, escondido por nível ou fora do perfil) e os botões (▶ executar, abrir a página das Configurações, passo a passo). O item de menu só aparece no perfil Jogos; a página, aberta por outro perfil, explica isso. O menu se atualiza quando a pessoa grava o perfil (evento `mago:prefs`).
- **Tutoriais novos:** `windows.hags` e `windows.fullscreen-optimizations`, com fonte em cada passo e nomes de tela conferidos por `npm run check-sources`.
- **Testes:** [input-lag-etapa2](../tests/main/input-lag-etapa2.test.ts) (política dos scripts, leitura e simulação reais, catálogo, regras e execução inteira no Windows simulado). Aplicar e desfazer **reais** não foram executados neste computador.

## Ampliação da otimização, Etapa 3: efeitos visuais e guias

Terceira das quatro etapas combinadas. Detalhes das fontes e dos textos em [regras-e-fontes.md](regras-e-fontes.md).

- **Três regras novas:** `visual.effects` e `gaming.game-dvr` ([rules/visual-guides.ts](../src/main/engine/rules/visual-guides.ts)) e `apps.background` ([rules/work.ts](../src/main/engine/rules/work.ts), que reaproveita a leitura de `work.heavy-processes` com outro título). Todas no Intermediário; efeitos visuais e segundo plano nos perfis de jogos e Uso geral, Game DVR só nos de jogos; **nenhuma no Trabalho**.
- **Uma ação nova:** `visual.reduce-effects` (`action-visual-effects.ps1`, sem administrador, ponto de restauração opcional, `refusalKinds` como as da Etapa 2). Os seis efeitos ficam numa lista fixa ([shared/visual-effects.ts](../src/shared/visual-effects.ts)); `-Disable` e `-Restore` são validados pelo PowerShell com o mesmo padrão do app, e o script confere **todos** os efeitos pedidos antes de mudar o primeiro.
- **O segundo `Add-Type`** do projeto: duas declarações fixas de `SystemParametersInfo` (uma com vetor de inteiros, para ler e para `ANIMATIONINFO`; outra com o valor passado direto, como a documentação pede nos `SPI_SET*` de efeitos). O teste estático só libera `Add-Type` neste arquivo e no do mouse e confere as assinaturas.
- **Análise (esquema 6):** `power.effects`, os seis efeitos lidos em [collect-system.ps1](../resources/scripts/collect-system.ps1) sem `Add-Type` (a coleta é só leitura): cinco pela classe `SystemInformation` do .NET e a animação de minimizar e restaurar pelo registro (`MinAnimate`), porque a propriedade do .NET devolvia "desligada" com ela ligada. Cada dado mostra a sua origem.
- **Página nova das Configurações:** `game-dvr` em [shared/settings-pages.ts](../src/shared/settings-pages.ts) (o ▶ do Game DVR só a abre). **Tutoriais novos:** `windows.visual-effects` e `windows.game-dvr`.
- **Testes:** [etapa3-visual](../tests/main/etapa3-visual.test.ts) (política dos scripts, leitura e simulação reais, a leitura da análise comparada com a leitura viva, catálogo, regras e execução inteira no Windows simulado). Aplicar e desfazer **reais** não foram executados neste computador.

## Modo Extremo (Etapa 5): ReviOS, ajustes agressivos e limpeza

Subsistema **à parte** do executor normal ([src/main/extreme/](../src/main/extreme/)), de propósito: aqui é irreversível no todo, roda código de terceiros (ReviOS/AME) com o maior privilégio do Windows, remove o antivírus e exige reinícios. Fica atrás de um aviso forte e de uma **frase digitada** ([Extremo.tsx](../src/renderer/pages/app/Extremo.tsx)), nunca entra no plano automático nem no perfil Trabalho, e é a Fase 13 do registro de funcionalidades.

- **Manifesto fixo** ([shared/extreme.ts](../src/shared/extreme.ts)): três downloads com URL oficial, host(s) permitidos, tamanho e **SHA-256 congelados** (o `.apbx` do ReviOS confere byte a byte com o que o Mago Tweaks aplicou neste PC), as 15 opções exatas do ReviOS, os seis ajustes extras (cinco de registro reversíveis + a limpeza irreversível), as fases, os avisos e a frase de confirmação.
- **Baixador** ([download.ts](../src/main/extreme/download.ts)): só https e host da lista, redirecionamento só para a lista, para se passar do tamanho, e **só usa o arquivo se tamanho + SHA-256 baterem** (senão apaga). Usa a mesma sessão de rede isolada da Fase 9 (sem cookies/credenciais).
- **Aplicar o ReviOS** ([amelioration.ts](../src/main/extreme/amelioration.ts) + [service.ts](../src/main/extreme/service.ts)): extrai o CLI e o playbook com o 7za baixado (senha pública `malte`), lê as quatro chaves da Segurança do Windows com a **mesma lógica do AME** ([extreme-defender.ps1](../resources/scripts/extreme-defender.ps1)) e dispara o `TrustedUninstaller.CLI.exe` num console elevado e visível. O AME prepara o sistema e reinicia por conta própria; essa parte **só roda num PC comum** e não é testada aqui.
- **Ajustes extras** ([extreme-tweaks.ps1](../resources/scripts/extreme-tweaks.ps1), [tweaks.ts](../src/main/extreme/tweaks.ts)): reaproveitam o ciclo do executor (ler → pular se já está → aplicar → conferir por nova leitura → guardar o desfazer). Os cinco ajustes têm alvos de registro fixos (o GPU acha a subchave da NVIDIA na hora); o quinto, `DisablePagingExecutive = 1`, foi achado neste PC depois (não está no log do ReviOS) e entrou na receita em 2026-11-30; `-Expect` e `-Restore` usam **`_` (underscore) como separador**, nunca vírgula, porque na linha elevada a vírgula viraria um array do PowerShell. A limpeza ([extreme-clean.ps1](../resources/scripts/extreme-clean.ps1)) é irreversível e só mexe no conteúdo de pastas fixas validadas dentro do seu root, sem seguir atalhos.
- **Argumentos elevados:** `SAFE_ARG` ([elevation.ts](../src/main/actions/elevation.ts)) foi estendido para aceitar os flags e valores do Modo Extremo; um valor de vários itens exige ao menos um `_`, então um inteiro solto grande continua recusado (o teste de injeção segue valendo).
- **Testes:** [extreme](../tests/main/extreme.test.ts) (manifesto, baixador com servidor falso, montadores, protocolo dos ajustes) e [extreme-service](../tests/main/extreme-service.test.ts) (aplicar/pular/simular/desfazer num Windows simulado). Leitura e simulação reais dos três scripts foram feitas neste PC; **aplicar o ReviOS e os reinícios não**, porque este computador já está com o ReviOS.

## Fase 14: identidade nova, ferramentas e papel de parede

- **Marca a partir de um só desenho.** A arte enviada (o mago de perfil e o nome "MAGO / PC OPTIMIZATION") foi vetorizada uma vez e virou [shared/brand-mark.ts](../src/shared/brand-mark.ts): os caminhos do mago, do olho e das duas linhas do nome, mais as cores. O logo da interface (`MagoMark`, `Wordmark`), o ícone ([build/icon.svg](../build/icon.svg) e a versão recortada [icon-small.svg](../build/icon-small.svg), usada até 32 px) e o papel de parede (`resources/brand/mago-wallpaper.jpg`, 3840×2160) saem dele. O [teste de empacotamento](../tests/main/packaging.test.ts) confere que o ícone e o logo usam os mesmos caminhos e que nenhuma cor do logo antigo sobrou.
- **Movimento.** Motion (`motion/react`) para o que responde a você (o realce que desliza no menu e nas abas, a troca de página, contadores); GSAP só para o mago que se desenha na tela de entrada ([MagoDraw.tsx](../src/renderer/components/MagoDraw.tsx)). `MotionConfig reducedMotion="user"` e `gsap.matchMedia` respeitam o "reduzir movimento" do Windows. A CSP (`style-src 'self'`) bloqueia `<style>` injetado, então nada de `AnimatePresence mode="popLayout"`, que depende disso.
- **Um grupo novo de scripts, `tool-`** ([tool-close-apps.ps1](../resources/scripts/tool-close-apps.ps1), [tool-devices.ps1](../resources/scripts/tool-devices.ps1), [tool-programs.ps1](../resources/scripts/tool-programs.ps1)), com as mesmas regras dos outros (ASCII, `param()` primeiro, `check`/`-DryRun`, SHA-256 conferido no build). São ferramentas que você usa na hora, fora do plano de recomendações; o que altera o Windows passa pelo mesmo executor de passos (`read` só aceita `check`/`-DryRun`).
- **Modo Jogo** ([game-boost.ts](../src/shared/game-boost.ts), [serviço](../src/main/tools/game-boost.ts)): lista **fixa** de 37 apps por categoria (navegadores, nuvem, downloads, mídia, segundo plano, Office) e uma lista de **protegidos** que nunca fecham (Discord, TeamSpeak, Mumble, Teams, Slack, Zoom, WhatsApp, Telegram, Signal, TeamViewer, AnyDesk e outros). Só processos da sua sessão. Primeiro pede para a janela fechar (`CloseMainWindow`), espera até 5 s e só então encerra à força o que sobrou, com os processos secundários; Office e LibreOffice nunca são forçados, para não perder documento. Para reabrir, guarda na memória só o caminho do executável principal (absoluto, sem `..`, fora de `WindowsApps`).
- **Limpeza** ([cleanup.ts](../src/shared/cleanup.ts), [serviço](../src/main/tools/cleanup.ts)): os temporários reaproveitam o `extreme-clean.ps1` com um `-Targets` novo (só pede administrador se o Temp do Windows ou o Prefetch estiverem marcados); os dispositivos saem pelo `pnputil /remove-device` (Windows 10 2004 ou mais novo), identificados por uma chave de 16 hex do SHA-256 do InstanceId, para que o caminho elevado nunca receba texto livre; os programas são desinstalados pelo desinstalador do próprio programa (MSI por `msiexec /x {GUID}`, o executável indicado pelo programa, ou `Remove-AppxPackage` para a Store). As sobras só contam com **nome exato** dentro de pastas conhecidas (Arquivos de Programas, AppData, ProgramData, `HKCU`/`HKLM\Software`), ignoram nomes genéricos, pastas de outros programas instalados e junções, e param em 4 GB. Pastas vão para a **Lixeira**; chaves do registro são exportadas para `%LOCALAPPDATA%\Mago\backups\registro` antes de sair.
- **Ajustes de vídeo:** desligar o MPO grava em `HKLM`, que a política proíbe nos scripts de ação; por isso usa o motor de ajustes do Modo Extremo. A frase digitada passou a ser proporcional ao risco: só é exigida quando algum ajuste escolhido não é de risco baixo ou não tem desfazer (o MPO é baixo e tem).
- **"Neste PC" no Modo Extremo:** `refreshRecipe()` lê os playbooks aplicados (`HKLM\SOFTWARE\AME\Playbooks\Applied`, pelo `extreme-defender.ps1`) e o estado de cada ajuste, compara com a receita Mago Tweaks e mostra o que saiu (uma atualização do Windows pode desfazer um ajuste). "Reaplicar o que saiu" passa pela frase. Se não há desfazer guardado (ajuste feito antes do Mago existir), o desfazer volta ao **padrão do Windows**.
- **Instalação limpa** ([install-media.ts](../src/shared/install-media.ts)): o Rufus 4.16 (x64 ou ARM64, pelo `PROCESSOR_IDENTIFIER`) vem do GitHub oficial com tamanho e SHA-256 fixados, pela mesma sessão isolada do Modo Extremo, e o hash é conferido de novo antes de cada abertura. **Na Fase 14, a ISO não era baixada pelo Mago** (vinha pelo botão Baixar do Rufus ou da página oficial). Na Fase 15 passou a ser: o Fido só pede o link oficial, o download vem do servidor da Microsoft e o SHA-256 é comparado com o que a Microsoft publica (veja a Fase 15). Os rótulos do Rufus citados na tela foram conferidos no arquivo de idiomas `rufus.loc` da v4.16.
- **Papel de parede** ([action-wallpaper.ps1](../resources/scripts/action-wallpaper.ps1)): ação comum do catálogo (`personalize.mago-wallpaper`, sem administrador, com desfazer) que usa a interface `IDesktopWallpaper` do Windows. O app copia a arte para a pasta de dados ([wallpaper-file.ts](../src/main/tools/wallpaper-file.ts)), porque o Windows guarda o caminho e uma atualização do app não pode quebrá-lo, e passa o caminho por `MAGO_WALLPAPER`; o script confere nome, caminho absoluto e os bytes de um JPEG. O desfazer guarda o papel de parede e a posição anteriores; ao devolver, se todos os monitores tinham o mesmo arquivo, chama também `SystemParametersInfo(SPI_SETDESKWALLPAPER)` (ação e opções fixas no C#), porque só o `IDesktopWallpaper` deixa o valor `WallPaper` do perfil apontando para `Themes\TranscodedWallpaper`. `runLast` faz a ação rodar por último na execução.
- **Caminho elevado:** a vírgula vira array quando o PowerShell relê os argumentos, por isso as listas usam `_` (os registros antigos com vírgula continuam desfazíveis). Um teste monta os argumentos de **toda** ação que pede administrador e confere que o `SAFE_ARG` os aceita; uma ação nova sem exemplo faz o teste falhar.

## Fase 15: receita adaptada, administrador, apps do Windows, Instalação limpa em duas partes e Placar de FPS

- **Receita adaptada x exata** ([shared/extreme-recipe.ts](../src/shared/extreme-recipe.ts), puro e testado). O [extreme-facts.ps1](../resources/scripts/extreme-facts.ps1) lê, só leitura, o que muda a escolha: build do Windows, notebook, RAM, NVIDIA, monitores, navegadores além do Edge, OneDrive conectado, Xbox/Game Pass em uso, Teams de trabalho, antivírus de terceiros e reinício pendente. `planRecipe` marca cada opção do ReviOS e cada ajuste com o motivo. Em outros PCs, tirar o Defender, desligar o UAC e as proteções do processador e travar a GPU ficam **travados** (`ADMIN_ONLY`); o resto segue o PC (hibernação só no desktop, Edge só sai com outro navegador, OneDrive/Xbox/Teams ficam se estão em uso, MPO com 2+ monitores, núcleo na memória com 16 GB+). A receita **exata** (a do PC do dono) é só do administrador.
- **O AME aplica só o que recebe na linha de comando** (conferido no código do CLI 0.8.4: `options = args.Skip(1)`). Por isso `reviosCliOptions` manda `enable-defender`/`enable-hibernate` quando o `disable-` não foi escolhido; sem nenhum dos dois, o Defender ficaria com as proteções desligadas depois do AME.
- **Qual ReviOS:** o 26.04 aceita até o build 26200 (25H2) e é o mesmo arquivo do PC do dono; o 26H2 (26300) e o 26H1 (28000) exigem o 26.10. O arquivo pronto do 26.10 só é publicado fora do GitHub, atrás de verificação anti-robô, que o Mago não contorna. Então o Mago **monta** a pasta do playbook como o workflow oficial do projeto faz: o zip da tag 26.10 (commit `3c2c973c`, SHA-256 fixado), a versão no `playbook.conf` e no `FINALIZE.cmd` e o Revision Tool 2.13.0 (SHA-256 igual ao das notas oficiais) em `Executables` ([amelioration.ts](../src/main/extreme/amelioration.ts), `assembleRevios2610`). O AME recebe uma pasta, então o .apbx não é necessário. As opções do 26.10 são as mesmas do 26.04.
- **Administrador** ([auth/admin.ts](../src/main/auth/admin.ts)). O dono define usuário e senha com `npm run admin:definir`: só o SHA-256 do usuário e o scrypt da senha vão para `admin-credential.local.json` (fora do git), que o build embute (`__ADMIN_CREDENTIAL__`). Sem esse arquivo o build sai **sem** administrador, como os instaladores publicados. No instalador pessoal (`owner: true`, gravado pelo `admin:definir`), a **primeira conta criada** neste PC é a do dono e já nasce administradora, sem senha; ela liga e desliga o acesso, e a aba **Privilégios** (só no menu de quem é administrador) lista o que só ela pode fazer. Em Configurações, outra conta que tenha a senha libera o acesso neste PC (`user_settings` guarda só uma marca da credencial e a data; bloqueio progressivo após 5 erros). O processo principal confere quem é administrador em cada pedido do Modo Extremo; a interface não decide. Limite honesto: quem edita o próprio banco local consegue se marcar como administrador no próprio PC (é um portão de produto, não uma barreira contra o dono da máquina).
- **Apps do Windows (Etapa 4)** ([shared/windows-apps.ts](../src/shared/windows-apps.ts), [tool-apps.ps1](../resources/scripts/tool-apps.ps1), [tools/windows-apps.ts](../src/main/tools/windows-apps.ts)). O ReviOS tira cerca de 40 apps de uma vez, para todas as contas e sem escolha item a item (inclusive Câmera, Notas Autoadesivas, Relógio e o Office da Store), e só no Modo Extremo; por isso a Etapa 4 existe como caminho leve: uma aba na Limpeza com um catálogo fixo de 44 apps (pouco usados e "só se você não usa"), nada marcado por padrão, a lista confirmada antes, `Remove-AppxPackage` só da conta atual (sem `-AllUsers`, sem desprovisionar, sem administrador) e **Reinstalar** por `Add-AppxPackage -Register` do pacote que fica em WindowsApps (ou a página na Microsoft Store, se o Windows já apagou o pacote). A interface manda só ids do catálogo e o nome de um app que a conta removeu; a pasta vem do registro guardado. O Modo Extremo agora mostra, antes de aplicar, a lista do que o ReviOS sempre remove.
- **Instalação limpa em duas partes** ([CleanInstall.tsx](../src/renderer/pages/app/CleanInstall.tsx)). Antes de formatar: a recomendação de Windows ([shared/windows-advice.ts](../src/shared/windows-advice.ts): edição pela licença lida, 26H2, requisitos pelo TPM/UEFI/processador, avisos), backup, **Baixar tudo** (Rufus e ISO) e o Rufus aberto com `--iso` já apontando para a ISO. Depois de instalar: atualizações, o Mago de novo (GitHub), Modo Extremo parte 1, drivers, parte 2 e a otimização.
- **ISO automática e conferida** ([tools/install-media.ts](../src/main/tools/install-media.ts)). O Fido 1.72 (SHA-256 fixado) roda em modo linha de comando só para pedir à Microsoft o link oficial e temporário (`-Win 'Windows 11' -Rel Latest -Ed Home/Pro -Lang <idioma> -Arch x64 -GetUrl`). O link só é aceito se for https de um servidor `*.microsoft.com` terminando em .iso. O `downloadLarge` baixa com tempo limite de inatividade (não do total), calcula o SHA-256 enquanto baixa e compara com o da tabela que a Microsoft publica na página de download (`<idioma> 64-bit`). Se a Microsoft recusar o pedido automático, a tela diz isso e oferece a página oficial.
- **Placar de FPS** ([shared/fps.ts](../src/shared/fps.ts), [fps/service.ts](../src/main/fps/service.ts), [fps/presentmon.ts](../src/main/fps/presentmon.ts), [FpsScore.tsx](../src/renderer/pages/app/FpsScore.tsx)). Mede com o PresentMon 2.6.1 da Intel (MIT), baixado do GitHub oficial com tamanho e SHA-256 fixados (iguais ao digest do release) e conferido de novo antes de cada uso. A tela manda só o nome e a duração; o processo principal monta os argumentos (`--output_file` na pasta de dados, `--delay 10`, `--timed`, `--terminate_after_timed`, `--no_console_stats`, `--session_name Mago`, `--stop_existing_session`, `--no_track_input`) e roda o PresentMon com `Start-Process -Verb RunAs -WindowStyle Hidden -Wait` (os eventos de quadro do Windows exigem administrador; recusar o UAC vira uma mensagem clara). Os argumentos vão numa string só, com aspas no que tem espaço, porque o PowerShell 5.1 não põe aspas sozinho. O CSV (coluna `MsBetweenPresents`) é resumido e apagado: fica o programa com mais quadros, fora da lista do que nunca é jogo (dwm, explorer, o próprio Mago); FPS médio = quadros / soma dos tempos; 1% e 0,1% baixos = 1000 / o tempo de quadro do percentil 99 e 99,9; menos de 30 quadros não conta. A comparação avisa quando os programas são diferentes e trata até 3% como variação normal. O placar vai para `user_settings` (`fps.results`, até 200) e pode ser salvo e aberto como arquivo (`{ mago: 'placar-fps', v: 1, results }`, validado com zod e sem dados da conta), para comparar antes e depois de formatar.

## Empacotamento e entrega (Fase 6)

Configuração em [electron-builder.yml](../electron-builder.yml) (cada decisão tem o motivo em comentário); passo a passo para o
usuário em [instalacao.md](instalacao.md).

- **O que vai no pacote:** `dist/` e `package.json` dentro do `app.asar` (React e zod já estão embutidos pelo esbuild e pelo Vite, então
  `node_modules` não vai; mapas de depuração também não). Os **scripts PowerShell vão fora do asar**, em `resources\scripts`, que é
  onde o `main.ts` os procura quando `app.isPackaged`; o PowerShell precisa lê-los do disco e o app confere o SHA-256 de cada um
  (os hashes são embutidos no build). Só os idiomas `pt-BR` e `en-US` do Electron.
- **Instalador NSIS:** assistente em português, `oneClick: false`, instala só para o usuário (sem administrador) ou para todos, pasta
  escolhível, atalhos. `requestedExecutionLevel: asInvoker`: o app nunca pede administrador ao abrir; o UAC é pedido por etapa,
  como na Fase 3. `appId` = `BRAND.appUserModelId`, para o Windows agrupar janela e atalho.
- **Sem assinatura e sem atualização automática, de propósito:** não há certificado (`signExecutable: false`; um teste confere que
  nenhuma credencial está na configuração) nem servidor de atualização (`publish: null`). Atualizar é instalar a versão nova por
  cima; os dados ficam fora da pasta de instalação, e uma versão antiga recusa abrir um banco de versão mais nova.
- **Fusíveis do Electron** aplicados no `Mago.exe`: `runAsNode`, `NODE_OPTIONS` e `--inspect` desligados; só carrega o app de dentro do
  asar; validação de integridade do asar ligada. **`grantFileProtocolExtraPrivileges` continua ligado:** a interface é carregada por
  `file://` e o script do Vite é um módulo, e com o fusível desligado a janela abre em branco (descoberto e comprovado em teste). O
  caminho para desligá-lo é servir a interface por um protocolo próprio (`protocol.handle`), junto com a política de URLs
  confiáveis de `security.ts`; ficou como melhoria futura, por ser uma mudança de arquitetura que não cabe numa fase de entrega.
- **Ícone:** `build/icon.svg` é o emblema do logotipo em um quadrado escuro (um teste confere que os traços não divergem do
  `MagoMark` da interface). `npm run icon` o rasteriza com o próprio Electron em 7 tamanhos (16 a 256, PNG dentro do .ico) e num PNG de
  512. Como janelas transparentes e fora da tela não funcionam em todo Windows (falharam nesta máquina), o SVG é desenhado sobre
  fundo preto e sobre fundo branco e o canal alfa é calculado pela diferença entre os dois.
- **Testes do pacote:** [packaging.test.ts](../tests/main/packaging.test.ts) (configuração, scripts embarcados, ícone, coerência
  com o código e com a documentação) e `npm run e2e:packaged` ([e2e-packaged.mjs](../scripts/e2e-packaged.mjs)), que abre o
  `Mago.exe` empacotado pelo protocolo de depuração do Chromium, com perfil e TEMP isolados e sem executar otimizações:
  isolamento do renderer, CSP, cadastro, **análise real** (prova que os scripts foram achados e o hash confere), telas principais,
  pasta de dados real intocada. Numa **cópia**, prova que um script PowerShell alterado é recusado e que um `app.asar` adulterado
  não inicia. `npm run verify:installer` ([verify-installer.mjs](../scripts/verify-installer.mjs)) extrai o instalador, sem instalar nada, e confere arquivo por arquivo que o conteúdo é idêntico ao app testado.
- **Teste real do ciclo de vida (2026-10-12, com autorização):** instalar pelo assistente, abrir, atualizar sobre a instalação
  existente, abrir e desinstalar, comparando o Windows antes e depois (pastas, registro, atalhos, dados, TRIM, plano de energia). O
  desinstalador padrão do electron-builder **deixava para trás uma cópia de 98 MB do instalador** em `%LOCALAPPDATA%\mago-updater`
  (serve a um atualizador que o Mago não tem). [build/installer.nsh](../build/installer.nsh) a apaga ao instalar e remove a pasta
  ao desinstalar, sem tocar nos dados do usuário; o ciclo foi refeito com o instalador corrigido e o estado final ficou idêntico ao
  inicial. Detalhes, método e o que ficou de fora em [instalacao.md](instalacao.md).
- **Ainda não exercitado:** o modo "todos os usuários" (o UAC desta máquina está desligado), pasta de instalação personalizada,
  instalação silenciosa, Windows 10 e o SmartScreen com um arquivo vindo da internet.

## O que o app nunca fará

Overclock ou undervolt automáticos; alterar BIOS sozinho; prometer ganho sem medição; desativar segurança do Windows
sem justificativa técnica; enviar dados do computador para fora sem ação explícita do usuário.
