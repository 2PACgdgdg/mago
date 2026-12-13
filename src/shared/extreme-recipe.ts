/**
 * QUAL receita o Modo Extremo aplica em cada PC. Puro (sem Node/Electron), testável.
 *
 *  - "exata" (só administrador): a seleção que o Mago Tweaks fez no PC do dono, item por item (as 15 opções do ReviOS e os
 *    cinco ajustes de registro, mais a limpeza), sem adaptar nada.
 *  - "adaptada" (todo mundo): o Mago escolhe, a partir do que leu NESTE PC, o que vale a pena. Fica com o que o Mago Tweaks
 *    fez de bom e que não cobra um preço escondido, e deixa de fora o que tira a segurança, esquenta a máquina ou quebra
 *    algo que a pessoa usa. Cada item diz por que foi marcado ou não.
 *
 * Fatos que mudam a escolha (lidos por resources/scripts/extreme-facts.ps1, somente leitura):
 *   notebook, outros navegadores, OneDrive conectado, Xbox/Game Pass em uso, Teams de trabalho, monitores, RAM, NVIDIA, build.
 */
import { EXTREME_TWEAKS, REVIOS_OPTIONS } from './extreme';

export type RecipeMode = 'adapted' | 'exact';
export type PlaybookVersion = '26.04' | '26.10';

export interface ExtremeFacts {
  /** CurrentBuildNumber do Windows (ex.: 26200 = 25H2, 26300 = 26H2). */
  build: number | null;
  /** Notebook/portátil (chassi ou bateria). */
  portable: boolean | null;
  ramGB: number | null;
  nvidia: boolean | null;
  monitors: number | null;
  /** Navegadores instalados além do Edge (nomes para mostrar). */
  otherBrowsers: string[];
  /** O OneDrive está conectado a uma conta neste usuário do Windows. */
  oneDriveSignedIn: boolean | null;
  /** O app Xbox/Game Pass está em uso (Gaming Services instalado ou pasta XboxGames). */
  xboxInUse: boolean | null;
  /** O Teams novo (trabalho ou escola) está instalado. O ReviOS remove os dois Teams. */
  teamsInUse: boolean | null;
  /** Antivírus de outras empresas registrados no Windows (o AME exige que não haja). */
  otherAntivirus: string[];
  /** Há uma reinicialização pendente de atualização (o AME exige que não haja). */
  rebootPending: boolean | null;
}

/** Builds que cada ReviOS aceita (SupportedBuilds do playbook.conf). */
export const REVIOS_BUILDS: Readonly<Record<PlaybookVersion, readonly number[]>> = {
  '26.04': [19044, 19045, 22631, 26100, 26200],
  '26.10': [19044, 19045, 22631, 26100, 26200, 28000, 26300]
};

const BUILD_NAME: Readonly<Record<number, string>> = {
  19044: 'Windows 10 21H2',
  19045: 'Windows 10 22H2',
  22631: 'Windows 11 23H2',
  26100: 'Windows 11 24H2',
  26200: 'Windows 11 25H2',
  26300: 'Windows 11 26H2',
  28000: 'Windows 11 26H1'
};

export function buildName(build: number | null): string {
  if (build === null) return 'Windows (versão não lida)';
  return BUILD_NAME[build] ?? `Windows build ${build}`;
}

/**
 * Qual ReviOS usar: o 26.04 (o mesmo arquivo do PC do dono, baixado do GitHub) sempre que o Windows aceita; o 26.10 só
 * quando o Windows é novo demais para o 26.04 (26H1/26H2). null = nenhum ReviOS aceita este Windows.
 */
export function choosePlaybook(build: number | null): PlaybookVersion | null {
  if (build === null) return null;
  if (REVIOS_BUILDS['26.04'].includes(build)) return '26.04';
  if (REVIOS_BUILDS['26.10'].includes(build)) return '26.10';
  return null;
}

export interface RecipeItem {
  id: string;
  kind: 'revios' | 'tweak';
  label: string;
  /** Marcado por padrão nesta receita. */
  selected: boolean;
  /** A pessoa não pode mudar (só o administrador). */
  locked: boolean;
  /** Por que está marcado ou não, em uma frase, a partir do que foi lido neste PC. */
  reason: string;
}

export interface RecipePlan {
  mode: RecipeMode;
  playbook: PlaybookVersion | null;
  build: number | null;
  items: RecipeItem[];
}

/** Os ajustes que o Mago NÃO aplica em PCs de outras pessoas (só o administrador libera). */
export const ADMIN_ONLY: ReadonlySet<string> = new Set(['disable-defender', 'gpu-lock-pstate', 'cpu-mitigations-off', 'uac-off']);

const reviosLabel = (id: string) => REVIOS_OPTIONS.find((o) => o.name === id)?.label ?? id;
const tweakLabel = (id: string) => EXTREME_TWEAKS.find((t) => t.id === id)?.label ?? id;

/** Decisão de um item na receita adaptada. */
interface Pick {
  selected: boolean;
  locked?: boolean;
  reason: string;
}

function adaptRevios(id: string, f: ExtremeFacts | null): Pick {
  switch (id) {
    case 'disable-defender':
      return { selected: false, locked: true, reason: 'O Mago mantém o antivírus do Windows. O ganho de desempenho é pequeno e o PC ficaria desprotegido.' };
    case 'disable-hibernate':
      return f?.portable
        ? { selected: false, reason: 'Notebook: o próprio ReviOS avisa que sem hibernação o notebook pode esquentar na suspensão.' }
        : { selected: true, reason: 'Desktop: libera o espaço do arquivo de hibernação e evita problemas da Inicialização Rápida.' };
    case 'remove-edge':
      return f && f.otherBrowsers.length > 0
        ? { selected: true, reason: `Você tem outro navegador (${f.otherBrowsers.join(', ')}).` }
        : { selected: false, locked: !f || f.otherBrowsers.length === 0, reason: 'Não achei outro navegador neste PC: sem o Edge, ele ficaria sem navegador.' };
    case 'remove-onedrive':
      return f?.oneDriveSignedIn
        ? { selected: false, reason: 'O OneDrive está conectado a uma conta neste PC: remover pararia a sincronização dos seus arquivos.' }
        : { selected: true, reason: 'O OneDrive não está conectado a nenhuma conta neste PC.' };
    case 'remove-winsxs-ai':
      return { selected: true, reason: 'Recall e Copilot rodam em segundo plano e quase ninguém usa num PC de jogo.' };
    case 'remove-teams':
      return f?.teamsInUse
        ? { selected: false, reason: 'O Teams de trabalho ou escola está instalado: o ReviOS removeria ele também.' }
        : { selected: true, reason: 'Só tira o Teams que vem com o Windows; o de trabalho não está instalado.' };
    case 'remove-appx-photos':
      return { selected: true, reason: 'O ReviOS põe de volta o Visualizador de Fotos clássico, mais leve.' };
    case 'remove-appx-devhome':
      return { selected: true, reason: 'Ferramenta para programadores que a própria Microsoft descontinuou.' };
    case 'remove-appx-xbox':
      return f?.xboxInUse
        ? { selected: false, reason: 'O app Xbox está em uso neste PC: sem ele, os jogos do Game Pass param de abrir.' }
        : { selected: true, reason: 'O app Xbox não está em uso neste PC (sem Game Pass instalado). Os controles continuam funcionando.' };
    case 'remove-appx-yourphone':
      return { selected: true, reason: 'Fica aberto em segundo plano; dá para instalar de novo pela Microsoft Store se precisar.' };
    case 'configure-darkmode':
      return { selected: false, reason: 'Questão de gosto, não de desempenho: o Mago não muda o seu tema.' };
    case 'configure-lcm':
      return { selected: false, reason: 'Questão de gosto: o Mago não muda o menu do botão direito.' };
    case 'configure-te':
      return { selected: true, reason: 'A transparência gasta um pouco de placa de vídeo o tempo todo.' };
    case 'remove-pinned-items-startmenu':
      return { selected: false, reason: 'Só muda a aparência do menu Iniciar.' };
    case 'disable-automatic-maintenance':
      return { selected: false, reason: 'A manutenção automática otimiza os discos (TRIM) toda semana; desligar não dá FPS.' };
    default:
      return { selected: false, reason: '' };
  }
}

function adaptTweak(id: string, f: ExtremeFacts | null): Pick {
  switch (id) {
    case 'gpu-lock-pstate':
      return f?.nvidia === false
        ? { selected: false, locked: true, reason: 'Este PC não tem placa NVIDIA.' }
        : { selected: false, locked: true, reason: 'A placa fica no clock máximo até parada: gasta energia e esquenta, e o ganho no jogo não é comprovado.' };
    case 'cpu-mitigations-off':
      return { selected: false, locked: true, reason: 'Reabre falhas de segurança conhecidas do processador; nos processadores atuais o ganho é muito pequeno.' };
    case 'uac-off':
      return { selected: false, locked: true, reason: 'Não dá FPS e deixa qualquer programa mexer no Windows sem pedir.' };
    case 'mpo-off':
      return f?.monitors !== null && f?.monitors !== undefined && f.monitors >= 2
        ? { selected: true, reason: `Este PC usa ${f.monitors} monitores, o caso em que o MPO mais causa piscadas e travadinhas.` }
        : { selected: false, reason: 'Com um monitor só, o MPO raramente atrapalha. Marque se a imagem pisca ou trava ao trocar de janela.' };
    case 'paging-executive-off':
      return f?.ramGB !== null && f?.ramGB !== undefined && f.ramGB >= 16
        ? { selected: true, reason: `Com ${Math.round(f.ramGB)} GB de RAM sobra memória para manter o núcleo do Windows nela.` }
        : { selected: false, reason: 'Com menos de 16 GB de RAM, é melhor deixar o Windows decidir o que fica na memória.' };
    case 'clean-caches':
      return { selected: false, reason: 'Apaga o cache de shaders, e os jogos engasgam no começo até refazer. Para liberar espaço, use a Limpeza.' };
    default:
      return { selected: false, reason: '' };
  }
}

/**
 * Monta a receita. Na "exata" tudo vem marcado como o Mago Tweaks fez (e só o administrador pode escolhê-la). Na
 * "adaptada", os itens de `ADMIN_ONLY` ficam travados para quem não é administrador; o administrador pode marcar qualquer um.
 */
export function planRecipe(facts: ExtremeFacts | null, mode: RecipeMode, isAdmin: boolean): RecipePlan {
  const exact = mode === 'exact' && isAdmin;
  const items: RecipeItem[] = [];
  for (const o of REVIOS_OPTIONS) {
    if (exact) {
      items.push({ id: o.name, kind: 'revios', label: o.label, selected: true, locked: true, reason: 'Igual ao que o Mago Tweaks fez no PC do dono.' });
      continue;
    }
    const p = adaptRevios(o.name, facts);
    items.push({ id: o.name, kind: 'revios', label: reviosLabel(o.name), selected: p.selected, locked: isAdmin ? false : p.locked === true, reason: p.reason });
  }
  for (const t of EXTREME_TWEAKS) {
    if (exact) {
      items.push({ id: t.id, kind: 'tweak', label: t.label, selected: true, locked: true, reason: 'Igual ao que o Mago Tweaks fez no PC do dono.' });
      continue;
    }
    const p = adaptTweak(t.id, facts);
    items.push({ id: t.id, kind: 'tweak', label: tweakLabel(t.id), selected: p.selected, locked: isAdmin ? false : p.locked === true, reason: p.reason });
  }
  return { mode: exact ? 'exact' : 'adapted', playbook: choosePlaybook(facts?.build ?? null), build: facts?.build ?? null, items };
}

/**
 * Confere uma escolha feita na tela contra a receita: nada fora do catálogo, e nenhum item travado diferente do padrão.
 * Devolve a mensagem do problema, ou null se está tudo certo.
 */
export function checkSelection(plan: RecipePlan, kind: RecipeItem['kind'], selectedIds: readonly string[]): string | null {
  const known = new Set(plan.items.filter((i) => i.kind === kind).map((i) => i.id));
  for (const id of selectedIds) if (!known.has(id)) return `Item desconhecido: ${id}.`;
  const chosen = new Set(selectedIds);
  for (const item of plan.items) {
    if (item.kind !== kind || !item.locked) continue;
    if (chosen.has(item.id) !== item.selected) {
      return plan.mode === 'exact' ? 'A receita exata não pode ser alterada.' : `"${item.label}" só pode ser mudado pelo administrador.`;
    }
  }
  return null;
}

/**
 * As opções como o AME CLI recebe. O AME aplica SÓ o que vem na linha de comando: para o Defender e a hibernação (páginas de
 * escolha única no ReviOS) é preciso mandar o lado "enable-" quando o "disable-" não foi escolhido; sem nenhum dos dois, o
 * AME desligaria as proteções durante a instalação e não as religaria.
 */
export function reviosCliOptions(selectedIds: readonly string[]): string[] {
  const chosen = new Set(selectedIds);
  const out: string[] = [];
  for (const o of REVIOS_OPTIONS) {
    if (chosen.has(o.name)) out.push(o.name);
    else if (o.name === 'disable-defender') out.push('enable-defender');
    else if (o.name === 'disable-hibernate') out.push('enable-hibernate');
  }
  return out;
}

/** Requisitos do AME para começar, a partir dos fatos (o que não deu para ler fica como "não conferido"). */
export interface RecipeRequirement {
  id: 'build' | 'reboot' | 'antivirus' | 'power';
  ok: boolean | null;
  text: string;
}

export function recipeRequirements(facts: ExtremeFacts | null): RecipeRequirement[] {
  const pb = choosePlaybook(facts?.build ?? null);
  const name = buildName(facts?.build ?? null);
  return [
    {
      id: 'build',
      ok: facts?.build == null ? null : pb !== null,
      text: facts?.build == null ? 'Versão do Windows ainda não lida.' : pb ? `${name}: aceito pelo ReviOS ${pb}.` : `${name}: nenhum ReviOS conferido pelo Mago aceita esta versão.`
    },
    {
      id: 'reboot',
      ok: facts?.rebootPending == null ? null : !facts.rebootPending,
      text: facts?.rebootPending ? 'Há uma atualização esperando reiniciar: reinicie o PC antes (o AME exige).' : 'Nenhuma atualização esperando reinício.'
    },
    {
      id: 'antivirus',
      ok: facts ? facts.otherAntivirus.length === 0 : null,
      text:
        facts && facts.otherAntivirus.length > 0
          ? `Desinstale antes o antivírus ${facts.otherAntivirus.join(', ')} (o AME exige que só exista o do Windows).`
          : 'Nenhum antivírus de outra empresa.'
    },
    {
      id: 'power',
      ok: facts?.portable ? null : true,
      text: facts?.portable ? 'Notebook: deixe na tomada durante todo o processo (o AME exige).' : 'Desktop: sempre na tomada.'
    }
  ];
}
