/**
 * Fatos OFICIAIS de cada jogo (Fase 7) e a comparação com o computador lido. Regra do projeto: só entra o que uma página
 * oficial sustenta, cada fato com a sua fonte; o que não foi possível ler ou confirmar vira "limite", nunca um palpite.
 * Conferido em 2026-10-12 (as datas por fonte estão em sources.ts; `npm run check-sources` relê as páginas legíveis).
 *
 * O que o Mago NÃO faz: comparar modelos de processador e de placa de vídeo com a lista do jogo (as fontes listam modelos, e uma
 * comparação confiável exigiria uma tabela de desempenho que nenhuma fonte oficial publica). A tela mostra o que a fonte lista.
 */
import { GAME_BY_ID, type GameId } from '@shared/games';
import type {
  GameCheck,
  GameCheckStatus,
  GameCompatibility,
  NotApplicableItem,
  Recommendation
} from '@shared/recommendations';
import type { Fact, ScanResult } from '@shared/scan';
import { boolOf, discreteGpus, numberOf, stringOf } from './helpers';
import { SOURCES, type SourceId } from './sources';

/** Um requisito numérico que a fonte publica. `min`/`rec` ausentes = a fonte não lista. */
interface NumericReq {
  min?: number;
  rec?: number;
  source: SourceId;
  /** Condição que a própria fonte informa. */
  note?: string;
}

/** Quando o jogo exige TPM 2.0 e Secure Boot. */
export type PlatformRequirement = 'required' | 'required-windows11' | 'tournaments';

export interface PlatformFacts {
  kind: PlatformRequirement;
  /** O que a fonte diz, em português, sem ir além dela. */
  text: string;
  /** A fonte principal do requisito (a que a recomendação cita). */
  source: SourceId;
  /** Fontes complementares. */
  more?: SourceId[];
}

export interface GameFacts {
  id: GameId;
  ramGB?: NumericReq;
  vramGB?: NumericReq;
  freeStorageGB?: NumericReq;
  storage?: { kind: 'ssd-required' | 'nvme-recommended'; text: string; source: SourceId };
  /** Menor compilação do Windows que a fonte aceita (Windows 10 22H2 = 19045; Windows 11 começa em 22000). */
  windows?: { minBuild: number; text: string; source: SourceId };
  /** Processadores e placas de vídeo que a fonte lista, como ela escreve. */
  listed: Array<{ label: string; text: string; source: SourceId }>;
  platform?: PlatformFacts;
  /** Consta na lista oficial de jogos com NVIDIA Reflex? null = não se aplica. */
  reflex: { listed: boolean | null; note?: string };
  /** Anti-Lag 2 (AMD) no jogo, segundo a página da AMD. */
  antiLag2: { listed: boolean | null };
  facts: Array<{ text: string; source: SourceId }>;
  limits: string[];
}

export const WINDOWS_11_BUILD = 22000;

export const GAME_FACTS: Readonly<Record<GameId, GameFacts>> = {
  valorant: {
    id: 'valorant',
    ramGB: { min: 4, source: 'riotValorantSpecs' },
    vramGB: { min: 1, source: 'riotValorantSpecs', note: 'A Riot pede pelo menos 1 GB de VRAM se o sistema usa placa de vídeo dedicada.' },
    windows: { minBuild: 19041, text: 'Windows 10 (compilação 19041 ou mais nova) de 64 bits, ou Windows 11 de 64 bits', source: 'riotValorantSpecs' },
    listed: [
      {
        label: 'Processadores listados pela Riot',
        text: 'Mínimo (30 FPS): Intel i3-540 ou AMD Athlon 200GE. Recomendado (60 FPS): Intel i3-4150 ou AMD Ryzen 3 1200. Alto desempenho (144 FPS): Intel i5-9400F 2,90 GHz ou AMD Ryzen 5 2600X. ARM não é suportado, e é preciso suporte a SSE 4.2 ou AVX.',
        source: 'riotValorantSpecs'
      }
    ],
    platform: {
      kind: 'required-windows11',
      text: 'No Windows 11, a Riot exige TPM 2.0 e UEFI Secure Boot. O VALORANT não suporta jogo na nuvem nem máquinas virtuais.',
      source: 'riotValorantSpecs'
    },
    reflex: { listed: true },
    antiLag2: { listed: false },
    facts: [{ text: 'O jogo exige DirectX 11.', source: 'riotValorantSpecs' }],
    limits: ['A página da Riot lista as placas de vídeo por faixa em uma tabela que o Mago não consegue separar com segurança: consulte a página.']
  },

  cs2: {
    id: 'cs2',
    ramGB: { min: 8, source: 'steamCs2' },
    vramGB: { min: 1, source: 'steamCs2', note: 'A página pede uma placa de vídeo com 1 GB ou mais, compatível com DirectX 11 e Shader Model 5.0.' },
    freeStorageGB: { min: 85, source: 'steamCs2' },
    windows: { minBuild: 10240, text: 'Windows 10', source: 'steamCs2' },
    listed: [{ label: 'Processador listado pela Valve (mínimo)', text: '4 threads de CPU: Intel Core i5 750 ou superior.', source: 'steamCs2' }],
    reflex: { listed: true },
    antiLag2: { listed: true },
    facts: [
      { text: 'A página da loja lista só os requisitos mínimos (não há "recomendado").', source: 'steamCs2' },
      { text: 'A AMD informa que o Radeon Anti-Lag 2 já está disponível no Counter-Strike 2 (integração feita pelo desenvolvedor, dentro do jogo).', source: 'amdAntiLag' }
    ],
    limits: []
  },

  fortnite: {
    id: 'fortnite',
    ramGB: { min: 8, rec: 16, source: 'epicFortniteSpecs' },
    vramGB: { rec: 2, source: 'epicFortniteSpecs', note: 'A Epic lista 2 GB de VRAM só como recomendado; para os presets "Épico" ela cita 8 GB ou mais.' },
    storage: { kind: 'nvme-recommended', text: 'SSD NVMe (recomendado)', source: 'epicFortniteSpecs' },
    windows: { minBuild: 19044, text: 'Windows 10 versão 22H2 de 64 bits no mínimo (ou Windows 10 Enterprise 21H2); Windows 10/11 de 64 bits recomendado', source: 'epicFortniteSpecs' },
    listed: [
      { label: 'Mínimo (Epic)', text: 'Placa de vídeo Intel HD 4000 (em PC) ou AMD Radeon Vega 8; processador Core i3-3225 3,3 GHz.', source: 'epicFortniteSpecs' },
      {
        label: 'Recomendado (Epic)',
        text: 'Placa de vídeo Nvidia GTX 960, AMD R9 280 ou equivalente DX11 (2 GB de VRAM); processador Core i5-7300U 3,5 GHz, AMD Ryzen 3 3300U ou equivalente.',
        source: 'epicFortniteSpecs'
      }
    ],
    platform: {
      kind: 'tournaments',
      text: 'Para torneios no PC, a Epic exige TPM 2.0 e Secure Boot (desde 27/02/2025, nos torneios que pedem conta de nível 350 ou mais). Pela página de regras de 9 de fevereiro de 2026, a partir de 19 de fevereiro a exigência vale para todos os torneios no PC e inclui também o IOMMU.',
      source: 'fortniteAntiCheat',
      more: ['epicFortniteTpm']
    },
    reflex: { listed: true },
    antiLag2: { listed: false },
    facts: [
      {
        text: 'A Epic diz que, se o PC só atende ao mínimo, o Fortnite roda, mas provavelmente não nos ajustes mais altos; reduzir os gráficos e desativar aplicativos em segundo plano ajuda.',
        source: 'epicFortniteSpecs'
      }
    ],
    limits: [
      'As páginas da Epic sobre TPM, Secure Boot e anti-cheat só carregam em um navegador: o Mago não consegue relê-las sozinho (a conferência de 2026-10-12 foi feita por uma pessoa). A página de requisitos de sistema, ao contrário, é relida automaticamente.',
      'O Mago não lê o IOMMU (a Epic o exige nos torneios): confira na BIOS do seu computador.'
    ]
  },

  warzone: {
    id: 'warzone',
    ramGB: { min: 8, rec: 12, source: 'activisionWarzoneSpecs', note: 'Para o perfil "Competitivo / Ultra 4K" a Activision lista 16 GB.' },
    vramGB: { min: 3, rec: 8, source: 'activisionWarzoneSpecs', note: 'Para "Competitivo / Ultra 4K" a Activision lista 12 GB.' },
    freeStorageGB: { min: 116, source: 'activisionWarzoneSpecs' },
    storage: { kind: 'ssd-required', text: 'SSD com 116 GB livres na instalação', source: 'activisionWarzoneSpecs' },
    windows: { minBuild: 19045, text: 'Windows 10 versão 22H2 ou mais nova, ou qualquer versão do Windows 11 (64 bits, com a última atualização)', source: 'activisionTpm' },
    listed: [
      {
        label: 'Mínimo (Activision)',
        text: 'Processador AMD Ryzen 5 1400 ou Intel Core i5-6600; placa de vídeo AMD Radeon RX 470, NVIDIA GeForce GTX 970/1060 ou Intel Arc A580.',
        source: 'activisionWarzoneSpecs'
      },
      {
        label: 'Recomendado, 60 FPS (Activision)',
        text: 'Processador AMD Ryzen 5 1600X ou Intel Core i7-6700K; placa de vídeo AMD Radeon RX 6600 XT, NVIDIA GeForce RTX 3060 ou Intel Arc B580.',
        source: 'activisionWarzoneSpecs'
      }
    ],
    platform: {
      kind: 'required',
      text: 'A Activision diz que TPM 2.0 e Secure Boot são obrigatórios para jogar o Warzone. Quem não atende fica restrito a alguns modos (inclusive o Ranked) e pode ser colocado em filas separadas de partidas.',
      source: 'activisionTpm',
      more: ['activisionWarzoneSpecs']
    },
    reflex: { listed: true },
    antiLag2: { listed: false },
    facts: [
      { text: 'Todas as faixas exigem compatibilidade com DirectX 12 e conexão de banda larga; só processadores Intel/AMD com o conjunto de instruções AVX são suportados.', source: 'activisionWarzoneSpecs' },
      { text: 'As placas Intel Arc exigem Resizable BAR.', source: 'activisionWarzoneSpecs' }
    ],
    limits: []
  },

  'arc-raiders': {
    id: 'arc-raiders',
    ramGB: { min: 12, rec: 16, source: 'steamArcRaiders' },
    windows: { minBuild: 10240, text: 'Windows 10 ou mais novo, de 64 bits (com a última atualização)', source: 'steamArcRaiders' },
    listed: [
      {
        label: 'Mínimo (página da Steam)',
        text: 'Processador Intel Core i5-6600K ou AMD Ryzen R5 1600; placa de vídeo NVIDIA GeForce GTX 1050 Ti, AMD Radeon RX 580 ou Intel Arc A380.',
        source: 'steamArcRaiders'
      },
      {
        label: 'Recomendado (página da Steam)',
        text: 'Processador Intel Core i5-9600K ou AMD Ryzen 5 3600; placa de vídeo NVIDIA GeForce RTX 2070, AMD Radeon RX 5700 XT ou Intel Arc B570.',
        source: 'steamArcRaiders'
      }
    ],
    reflex: { listed: false },
    antiLag2: { listed: false },
    facts: [
      { text: 'A página da loja informa que o jogo exige DirectX 12 e conexão de banda larga, e que usa anti-cheat em nível de kernel.', source: 'steamArcRaiders' }
    ],
    limits: [
      'A página da Steam não lista espaço em disco nem VRAM, então o Mago não compara esses itens.',
      'Nas fontes oficiais que o Mago consegue ler, não há exigência de TPM ou Secure Boot para o ARC Raiders; se a desenvolvedora passar a exigir, isso ainda não está aqui.'
    ]
  },

  'gta-fivem': {
    id: 'gta-fivem',
    ramGB: {
      min: 8,
      rec: 16,
      source: 'fivemRequirements',
      note: 'A página de suporte do FiveM pede 8 GB (mínimo) e 16 GB (recomendado), além dos requisitos do GTA V Legacy; o GTA V sozinho pede 4 GB (mínimo) e 8 GB (recomendado) na página da Steam.'
    },
    freeStorageGB: {
      min: 129,
      rec: 135,
      source: 'fivemRequirements',
      note: 'A página do FiveM pede os requisitos do GTA V Legacy mais 4 GB (mínimo) ou 10 GB (recomendado) para o próprio FiveM; a página do GTA V Legacy na Steam lista 125 GB. A soma é do Mago.'
    },
    windows: { minBuild: 10240, text: 'Windows 10 de 64 bits (página do GTA V Legacy na Steam)', source: 'steamGtaV' },
    listed: [
      {
        label: 'GTA V, mínimo (página da Steam)',
        text: 'Processador Intel Core 2 Quad Q6600 ou AMD Phenom 9850; placa de vídeo NVIDIA 9800 GT 1 GB ou AMD HD 4870 1 GB.',
        source: 'steamGtaV'
      },
      {
        label: 'GTA V, recomendado (página da Steam)',
        text: 'Processador Intel Core i5 3470 ou AMD X8 FX-8350; placa de vídeo NVIDIA GTX 660 2 GB ou AMD HD 7870 2 GB.',
        source: 'steamGtaV'
      }
    ],
    reflex: { listed: true, note: 'A lista da NVIDIA cita o Grand Theft Auto V; ela não menciona o FiveM.' },
    antiLag2: { listed: false },
    facts: [
      { text: 'Para rodar o FiveM, o sistema precisa atender os requisitos mínimos do jogo original.', source: 'fivemRequirements' },
      { text: 'O FiveM pode não funcionar com algumas placas de vídeo AMD antigas de notebook (a página remete a um guia).', source: 'fivemRequirements' }
    ],
    limits: ['O espaço em disco é uma soma do Mago: os 125 GB da página do GTA V Legacy na Steam mais os 4 GB (mínimo) ou 10 GB (recomendado) que a página do FiveM pede para ele. Nenhuma das duas páginas publica o total.']
  },

  'single-player': {
    id: 'single-player',
    listed: [],
    reflex: { listed: null },
    antiLag2: { listed: null },
    facts: [],
    limits: [
      'Jogos de história variam muito: não existe uma fonte oficial de requisitos para "jogos em geral". Consulte a página do seu jogo.',
      'Neste perfil, ajustes de latência para jogos competitivos (como o Reflex) não entram.'
    ]
  }
};

/* ───────── Comparação com o computador ───────── */

const src = (id: SourceId) => SOURCES[id];

function gb(n: number): string {
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(n)} GB`;
}

/**
 * Os fabricantes anunciam a memória de vídeo em números redondos, mas o driver informa um pouco menos (uma placa "de 8 GB" aparece
 * como ~7,96 GB). `tolerance` evita marcar como "abaixo" uma placa que atende o requisito anunciado.
 */
const VRAM_TOLERANCE = 0.97;

function compare(value: number, req: NumericReq, tolerance = 1): { status: GameCheckStatus; official: string } {
  const official = [req.min !== undefined ? `mínimo ${gb(req.min)}` : null, req.rec !== undefined ? `recomendado ${gb(req.rec)}` : null].filter(Boolean).join(', ');
  if (req.min !== undefined && value < req.min * tolerance) return { status: 'below-minimum', official };
  if (req.rec !== undefined && value < req.rec * tolerance) return { status: 'below-recommended', official };
  return { status: 'pass', official };
}

const maxVramMB = (scan: ScanResult): { mb: number; fact: Fact<number> } | null => {
  let best: { mb: number; fact: Fact<number> } | null = null;
  for (const g of discreteGpus(scan)) {
    const mb = numberOf(g.vramMB);
    if (mb !== null && (best === null || mb > best.mb)) best = { mb, fact: g.vramMB };
  }
  return best;
};

/** Compilação do Windows como número (a análise guarda "26200"). */
export const windowsBuild = (scan: ScanResult): number | null => {
  const n = Number.parseInt(stringOf(scan.os.build) ?? '', 10);
  return Number.isFinite(n) ? n : null;
};

export const hasTpm2 = (scan: ScanResult): boolean | null => {
  const tpm = stringOf(scan.security.tpm);
  if (tpm === null) return null;
  return /\b2\.0\b/.test(tpm);
};

/** Em BIOS legada o Secure Boot não existe (o Windows não informa nada): vale como desativado, não como "não lido". */
export const legacyFirmware = (scan: ScanResult): boolean => stringOf(scan.board.firmware) === 'BIOS legado';

export const secureBootOn = (scan: ScanResult): boolean | null => (legacyFirmware(scan) ? false : boolOf(scan.board.secureBoot));

/** O jogo exige TPM 2.0 + Secure Boot NESTE computador? null = depende do Windows e a versão não foi lida. */
export function platformRequired(facts: GameFacts, scan: ScanResult): boolean | null {
  const p = facts.platform;
  if (!p || p.kind === 'tournaments') return false;
  if (p.kind === 'required') return true;
  const build = windowsBuild(scan);
  return build === null ? null : build >= WINDOWS_11_BUILD;
}

/** Itens "seu PC × fonte oficial" do jogo. Só compara o que a fonte publica e o que a análise leu com confiança. */
export function gameChecks(scan: ScanResult, facts: GameFacts): GameCheck[] {
  const checks: GameCheck[] = [];

  if (facts.ramGB) {
    const total = numberOf(scan.memory.totalGB);
    const cmp = total === null ? null : compare(total, facts.ramGB);
    checks.push({
      id: 'ram',
      label: 'Memória RAM',
      yours: total === null ? 'não foi possível ler' : gb(total),
      confidence: scan.memory.totalGB.confidence,
      official: cmp?.official ?? [facts.ramGB.min !== undefined ? `mínimo ${gb(facts.ramGB.min)}` : null, facts.ramGB.rec !== undefined ? `recomendado ${gb(facts.ramGB.rec)}` : null].filter(Boolean).join(', '),
      status: cmp?.status ?? 'unknown',
      note: facts.ramGB.note ?? null,
      source: src(facts.ramGB.source)
    });
  }

  if (facts.vramGB) {
    const best = maxVramMB(scan);
    const cmp = best === null ? null : compare(best.mb / 1024, facts.vramGB, VRAM_TOLERANCE);
    checks.push({
      id: 'vram',
      label: 'Memória de vídeo (VRAM)',
      yours: best === null ? 'sem placa de vídeo dedicada lida' : gb(best.mb / 1024),
      confidence: best?.fact.confidence ?? 'unavailable',
      official: cmp?.official ?? [facts.vramGB.min !== undefined ? `mínimo ${gb(facts.vramGB.min)}` : null, facts.vramGB.rec !== undefined ? `recomendado ${gb(facts.vramGB.rec)}` : null].filter(Boolean).join(', '),
      status: cmp?.status ?? 'unknown',
      note:
        best === null
          ? 'Sem placa dedicada, a memória de vídeo é compartilhada com a RAM e o Mago não a compara.'
          : [facts.vramGB.note, 'O Mago aceita até 3% a menos que o valor anunciado, porque o driver informa um pouco menos que o tamanho de venda da placa.'].filter(Boolean).join(' '),
      source: src(facts.vramGB.source)
    });
  }

  if (facts.freeStorageGB) {
    const free = scan.storage.volumes.length > 0 ? Math.max(...scan.storage.volumes.map((v) => v.freeGB)) : null;
    const cmp = free === null ? null : compare(free, facts.freeStorageGB);
    checks.push({
      id: 'storage-free',
      label: 'Espaço livre em disco',
      yours: free === null ? 'não foi possível ler' : `${gb(free)} no volume com mais espaço`,
      confidence: free === null ? 'unavailable' : 'verified',
      official: cmp?.official ?? `mínimo ${gb(facts.freeStorageGB.min ?? 0)}`,
      status: cmp?.status ?? 'unknown',
      note: ['O Mago não sabe em qual disco o jogo ficará: compara com o volume que tem mais espaço livre.', facts.freeStorageGB.note].filter(Boolean).join(' '),
      source: src(facts.freeStorageGB.source)
    });
  }

  if (facts.storage) {
    const disks = scan.storage.disks.filter((d) => d.mediaType.value !== null);
    const hasSsd = disks.length === 0 ? null : disks.some((d) => d.mediaType.value === 'SSD');
    const required = facts.storage.kind === 'ssd-required';
    const status: GameCheckStatus = hasSsd === null ? 'unknown' : hasSsd ? 'pass' : required ? 'below-minimum' : 'below-recommended';
    checks.push({
      id: 'storage-kind',
      label: 'Tipo de armazenamento',
      yours: hasSsd === null ? 'não foi possível ler' : hasSsd ? 'há SSD instalado' : 'nenhum SSD encontrado (só HDD)',
      confidence: disks.length === 0 ? 'unavailable' : 'verified',
      official: facts.storage.text,
      status,
      note: hasSsd ? 'O Mago não sabe em qual disco o jogo ficará: instale-o no SSD.' : null,
      source: src(facts.storage.source)
    });
  }

  if (facts.windows) {
    const build = windowsBuild(scan);
    checks.push({
      id: 'windows',
      label: 'Windows',
      yours: build === null ? 'não foi possível ler' : `${stringOf(scan.os.name) ?? 'Windows'} (compilação ${build})`,
      confidence: scan.os.build.confidence,
      official: facts.windows.text,
      status: build === null ? 'unknown' : build >= facts.windows.minBuild ? 'pass' : 'below-minimum',
      note: null,
      source: src(facts.windows.source)
    });
  }

  if (facts.platform) {
    const required = platformRequired(facts, scan);
    const tpm = hasTpm2(scan);
    const sb = secureBootOn(scan);
    // faltando o recurso: só é "abaixo do mínimo" se o jogo o exige MESMO neste computador; nos torneios (ou no Windows 10 do
    // VALORANT) é "info"; sem saber a versão do Windows, é "desconhecido"
    const statusOf = (ok: boolean | null): GameCheckStatus => {
      if (ok === null) return 'unknown';
      if (ok) return 'pass';
      return required === true ? 'below-minimum' : required === false ? 'info' : 'unknown';
    };
    checks.push({
      id: 'tpm',
      label: 'TPM 2.0',
      yours: tpm === null ? 'não foi possível ler' : tpm ? 'TPM 2.0 presente' : (stringOf(scan.security.tpm) ?? 'não é TPM 2.0'),
      confidence: scan.security.tpm.confidence,
      official: facts.platform.kind === 'tournaments' ? 'exigido nos torneios' : facts.platform.kind === 'required-windows11' ? 'exigido no Windows 11' : 'exigido para jogar',
      status: statusOf(tpm),
      note: null,
      source: src(facts.platform.source)
    });
    checks.push({
      id: 'secure-boot',
      label: 'Secure Boot',
      yours: sb === null ? 'não foi possível ler' : sb ? 'ativado' : legacyFirmware(scan) ? 'desativado (o computador inicia em BIOS legada, que não tem Secure Boot)' : 'desativado',
      confidence: legacyFirmware(scan) ? scan.board.firmware.confidence : scan.board.secureBoot.confidence,
      official: facts.platform.kind === 'tournaments' ? 'exigido nos torneios' : facts.platform.kind === 'required-windows11' ? 'exigido no Windows 11' : 'exigido para jogar',
      status: statusOf(sb),
      note: facts.platform.kind === 'required-windows11' && required === false ? 'Você está no Windows 10: a Riot só exige no Windows 11.' : null,
      source: src(facts.platform.source)
    });
  }

  return checks;
}

/** Tudo o que a tela do jogo mostra: comparação, listas oficiais, fatos e limites. */
export function buildGameCompatibility(scan: ScanResult, gameId: GameId): GameCompatibility {
  const facts = GAME_FACTS[gameId];
  const info = GAME_BY_ID[gameId];
  const factList: GameCompatibility['facts'] = facts.facts.map((f) => ({ text: f.text, source: src(f.source) }));
  if (facts.platform) factList.unshift({ text: facts.platform.text, source: src(facts.platform.source) });
  if (facts.reflex.listed !== null) {
    factList.push({
      text:
        (facts.reflex.listed
          ? `${info.name} consta na lista oficial da NVIDIA de jogos compatíveis com o NVIDIA Reflex.`
          : `${info.name} NÃO consta na lista oficial da NVIDIA de jogos compatíveis com o NVIDIA Reflex.`) + (facts.reflex.note ? ` ${facts.reflex.note}` : ''),
      source: src('nvidiaReflexGames')
    });
  }
  return {
    gameId,
    name: info.name,
    checks: gameChecks(scan, facts),
    listedHardware: facts.listed.map((l) => ({ label: l.label, text: l.text, source: src(l.source) })),
    facts: factList,
    limits: facts.limits
  };
}

/* ───────── Sobreposição por jogo nas recomendações ───────── */

export interface GameOverlayResult {
  /** A recomendação (com a nota do jogo), ou null se não se aplica a este jogo. */
  recommendation: Recommendation | null;
  notApplicable: NotApplicableItem | null;
}

/**
 * Ajusta uma recomendação ao jogo escolhido: acrescenta o que a fonte oficial diz sobre aquele jogo e retira o que não se
 * aplica a ele, dizendo o motivo. Só mexe nas regras que dependem do jogo; as demais passam como estão.
 */
export function applyGameOverlay(rec: Recommendation, gameId: GameId): GameOverlayResult {
  const facts = GAME_FACTS[gameId];
  const info = GAME_BY_ID[gameId];

  if (rec.ruleId === 'gpu.reflex') {
    if (gameId === 'single-player') {
      return {
        recommendation: null,
        notApplicable: {
          ruleId: rec.ruleId,
          title: rec.title,
          reason: 'O perfil "jogos de história e para um jogador" prioriza qualidade visual e estabilidade; o Reflex serve para reduzir latência em jogos competitivos.',
          source: null
        }
      };
    }
    if (facts.reflex.listed === false) {
      return {
        recommendation: null,
        notApplicable: {
          ruleId: rec.ruleId,
          title: rec.title,
          reason: `${info.name} não consta na lista oficial da NVIDIA de jogos compatíveis com o Reflex (lista conferida em 2026-10-12). Se o menu de vídeo do jogo ganhar a opção no futuro, a recomendação passa a valer.`,
          source: src('nvidiaReflexGames')
        }
      };
    }
    if (facts.reflex.listed === true) {
      return {
        recommendation: {
          ...rec,
          gameNote: {
            text: `${info.name} consta na lista oficial da NVIDIA de jogos compatíveis com o Reflex.${facts.reflex.note ? ` ${facts.reflex.note}` : ''}`,
            source: src('nvidiaReflexGames')
          }
        },
        notApplicable: null
      };
    }
  }

  if (rec.ruleId === 'gpu.antilag') {
    if (gameId === 'single-player') {
      return {
        recommendation: null,
        notApplicable: {
          ruleId: rec.ruleId,
          title: rec.title,
          reason: 'O perfil "jogos de história e para um jogador" prioriza qualidade visual e estabilidade; o Anti-Lag serve para reduzir latência em jogos competitivos.',
          source: null
        }
      };
    }
    if (facts.antiLag2.listed === true) {
      return {
        recommendation: {
          ...rec,
          gameNote: {
            text: `${info.name} é um dos jogos em que a AMD informa o Radeon Anti-Lag 2 (integração do desenvolvedor, ligada nas opções do próprio jogo).`,
            source: src('amdAntiLag')
          }
        },
        notApplicable: null
      };
    }
  }

  return { recommendation: rec, notApplicable: null };
}
