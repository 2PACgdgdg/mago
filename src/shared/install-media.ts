/**
 * INSTALAÇÃO LIMPA: pen drive de instalação do Windows com o Rufus, em duas partes (antes de formatar e depois).
 *  - O Rufus é baixado do GitHub oficial com tamanho e SHA-256 FIXADOS (conferidos com o digest que o GitHub publica).
 *  - A ISO do Windows vem da Microsoft: o Fido (script do autor do Rufus, fixado por SHA-256) pede à Microsoft o link oficial e
 *    temporário, o Mago baixa direto do servidor da Microsoft e confere a ISO com o SHA-256 que a própria Microsoft publica na
 *    página de download. Se a Microsoft recusar o pedido automático, a tela oferece a página oficial. O Mago não hospeda a ISO.
 * Este módulo é puro: descreve o que baixar, de onde e os passos. src/main/tools/install-media.ts baixa e abre.
 */
import { z } from 'zod';
import type { PinnedDownload } from './extreme';

export type RufusArch = 'x64' | 'arm64';

const GITHUB_HOSTS = ['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'] as const;

/** Rufus 4.16 (pbatard/rufus, release de 2026-11-17). Hash e tamanho = digest publicado pelo GitHub no release. */
export const RUFUS_DOWNLOADS: Readonly<Record<RufusArch, PinnedDownload & { version: string }>> = {
  x64: {
    id: 'rufus',
    version: '4.16',
    fileName: 'rufus-4.16.exe',
    url: 'https://github.com/pbatard/rufus/releases/download/v4.16/rufus-4.16.exe',
    allowedHosts: GITHUB_HOSTS,
    sha256: '8351a56c134aa6dd26a930d702cc3fd57f11ef90b17e55a8de960d5a73d46cfc',
    sizeBytes: 1_985_016,
    note: 'Rufus 4.16 (64 bits), do autor Pete Batard, código aberto (GPLv3).'
  },
  arm64: {
    id: 'rufus',
    version: '4.16',
    fileName: 'rufus-4.16_arm64.exe',
    url: 'https://github.com/pbatard/rufus/releases/download/v4.16/rufus-4.16_arm64.exe',
    allowedHosts: GITHUB_HOSTS,
    sha256: '301e7bfe41d7fa15bf75da189302eb797986a77629ea4e41b172431beef2744c',
    sizeBytes: 5_490_168,
    note: 'Rufus 4.16 para processadores ARM64.'
  }
};

/** Fido 1.72 (pbatard/Fido): só pede à Microsoft o link oficial da ISO (modo linha de comando, -GetUrl). Não baixa nada sozinho. */
export const FIDO_DOWNLOAD: PinnedDownload & { version: string } = {
  id: 'fido',
  version: '1.72',
  fileName: 'Fido.ps1',
  url: 'https://raw.githubusercontent.com/pbatard/Fido/v1.72/Fido.ps1',
  allowedHosts: ['raw.githubusercontent.com'],
  sha256: '89a26b4a8be2721e610ba3f563ec44024e6cf7975938ee5b61d624d2bfbf4643',
  sizeBytes: 52_442,
  note: 'Fido 1.72, do autor do Rufus, código aberto (GPLv3). Pede à Microsoft o link oficial e temporário da ISO.'
};

/** Página da Microsoft com a tabela de SHA-256 de cada ISO (`<idioma> 64-bit`). */
export const MS_ISO_HASH_PAGE = 'https://www.microsoft.com/en-us/software-download/windows11';

/** O link da ISO só é aceito se for https e de um servidor da Microsoft. */
export function isMicrosoftIsoUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && (u.hostname === 'microsoft.com' || u.hostname.endsWith('.microsoft.com')) && /\.iso$/i.test(u.pathname);
  } catch {
    return false;
  }
}

/**
 * Idioma da ISO a partir do idioma do Windows. O nome é o mesmo que o Fido aceita em -Lang e que a Microsoft usa na tabela de
 * hashes (`Brazilian Portuguese 64-bit`). Sem correspondência, cai no inglês internacional.
 */
const ISO_LANGS: ReadonlyArray<{ match: RegExp; name: string; label: string }> = [
  { match: /^pt-BR/i, name: 'Brazilian Portuguese', label: 'Português (Brasil)' },
  { match: /^pt/i, name: 'Portuguese', label: 'Português (Portugal)' },
  { match: /^en-US/i, name: 'English', label: 'Inglês (Estados Unidos)' },
  { match: /^en/i, name: 'English International', label: 'Inglês internacional' },
  { match: /^es-(MX|419|US|AR|CO|CL|PE)/i, name: 'Spanish (Mexico)', label: 'Espanhol (México)' },
  { match: /^es/i, name: 'Spanish', label: 'Espanhol' },
  { match: /^fr-CA/i, name: 'French Canadian', label: 'Francês (Canadá)' },
  { match: /^fr/i, name: 'French', label: 'Francês' },
  { match: /^de/i, name: 'German', label: 'Alemão' },
  { match: /^it/i, name: 'Italian', label: 'Italiano' },
  { match: /^ja/i, name: 'Japanese', label: 'Japonês' },
  { match: /^ko/i, name: 'Korean', label: 'Coreano' },
  { match: /^zh-(TW|HK|Hant)/i, name: 'Chinese Traditional', label: 'Chinês tradicional' },
  { match: /^zh/i, name: 'Chinese Simplified', label: 'Chinês simplificado' },
  { match: /^ru/i, name: 'Russian', label: 'Russo' },
  { match: /^pl/i, name: 'Polish', label: 'Polonês' },
  { match: /^nl/i, name: 'Dutch', label: 'Holandês' },
  { match: /^tr/i, name: 'Turkish', label: 'Turco' },
  { match: /^uk/i, name: 'Ukrainian', label: 'Ucraniano' }
];

export function isoLanguageFor(locale: string | null): { name: string; label: string } {
  const hit = locale ? ISO_LANGS.find((l) => l.match.test(locale)) : undefined;
  const l = hit ?? ISO_LANGS.find((x) => x.name === 'English International')!;
  return { name: l.name, label: l.label };
}

/** Lê, da página da Microsoft, o SHA-256 da ISO de 64 bits do idioma (null se a tabela não tiver a linha). */
export function msIsoHash(html: string, languageName: string): string | null {
  const esc = languageName.replace(/[.*+?^${}()|[\]\\]/g, (c) => `\\${c}`);
  const m = new RegExp(`<td>\\s*${esc} 64-bit\\s*</td>\\s*<td>\\s*([0-9A-Fa-f]{64})\\s*</td>`).exec(html);
  return m ? m[1]!.toLowerCase() : null;
}

/** Páginas oficiais que a tela abre (lista FIXA: a interface só escolhe a chave). */
export const MEDIA_LINKS = {
  win11: 'https://www.microsoft.com/software-download/windows11',
  win10: 'https://www.microsoft.com/software-download/windows10',
  rufus: 'https://rufus.ie/',
  /** Onde baixar o Mago de novo depois de formatar (código aberto, com o instalador de cada versão). */
  mago: 'https://github.com/2PACgdgdg/mago/releases/latest',
  amdChipset: 'https://www.amd.com/en/support/download/drivers.html',
  intelChipset: 'https://www.intel.com/content/www/us/en/download-center/home.html',
  nvidia: 'https://www.nvidia.com/pt-br/drivers/',
  amdGpu: 'https://www.amd.com/en/support/download/drivers.html',
  pcHealth: 'https://support.microsoft.com/windows/how-to-use-the-pc-health-check-app-9c8abd9b-03ba-4e67-81ef-36f37caa7844'
} as const;
export type MediaLinkId = keyof typeof MEDIA_LINKS;

/** Tecla do menu de inicialização mais comum por fabricante. Observação do Mago: confira no manual da sua placa. */
export const BOOT_MENU_KEYS: ReadonlyArray<{ match: RegExp; vendor: string; key: string }> = [
  { match: /asus/i, vendor: 'ASUS', key: 'F8' },
  { match: /micro-star|msi\b/i, vendor: 'MSI', key: 'F11' },
  { match: /gigabyte|aorus/i, vendor: 'Gigabyte', key: 'F12' },
  { match: /asrock/i, vendor: 'ASRock', key: 'F11' },
  { match: /dell|alienware/i, vendor: 'Dell', key: 'F12' },
  { match: /hewlett|\bhp\b/i, vendor: 'HP', key: 'F9' },
  { match: /lenovo/i, vendor: 'Lenovo', key: 'F12' },
  { match: /acer/i, vendor: 'Acer', key: 'F12' },
  { match: /biostar/i, vendor: 'Biostar', key: 'F9' }
];

export function bootMenuKey(manufacturer: string | null): { vendor: string; key: string } | null {
  if (!manufacturer) return null;
  const hit = BOOT_MENU_KEYS.find((b) => b.match.test(manufacturer));
  return hit ? { vendor: hit.vendor, key: hit.key } : null;
}

export interface MediaState {
  arch: RufusArch;
  rufus: {
    status: 'pending' | 'downloading' | 'done' | 'failed';
    bytes: number;
    totalBytes: number;
    version: string;
    /** Pasta onde o Rufus foi salvo (Downloads\Mago), quando já foi baixado e conferido. */
    folder: string | null;
    detail: string;
  };
  /** A ISO do Windows, baixada da Microsoft e conferida com o SHA-256 publicado por ela. */
  iso: IsoState;
}

export interface IsoState {
  /** resolving = pedindo o link à Microsoft; verifying = conferindo o SHA-256. */
  status: 'pending' | 'resolving' | 'downloading' | 'verifying' | 'done' | 'failed';
  bytes: number;
  /** 0 enquanto a Microsoft não disse o tamanho. */
  totalBytes: number;
  /** Idioma escolhido pelo idioma do Windows (nome que a Microsoft usa, e como mostrar). */
  language: { name: string; label: string };
  /** Nome do arquivo (ex.: Win11_26H2_BrazilianPortuguese_x64.iso) e a versão lida dele (ex.: 26H2). */
  fileName: string | null;
  release: string | null;
  /** O hash bateu com o que a Microsoft publica (true), não havia hash publicado para conferir (null), ou ainda não conferido. */
  verified: boolean | null;
  detail: string;
}

export const mediaLinkSchema = z.object({ link: z.enum(Object.keys(MEDIA_LINKS) as [MediaLinkId, ...MediaLinkId[]]) });
export type MediaLinkInput = z.infer<typeof mediaLinkSchema>;
