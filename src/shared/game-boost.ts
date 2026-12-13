/**
 * MODO JOGO: fecha navegadores (com todos os processos secundários) e apps que pesam em segundo plano, para o jogo ter o PC só
 * para ele. Apps de conversa (Discord, TeamSpeak e afins) NUNCA são fechados.
 *
 * Catálogo FIXO: a interface só envia ids desta lista; o processo principal e o script (resources/scripts/tool-close-apps.ps1,
 * que tem a MESMA tabela, conferida por teste) só fecham processos com estes nomes, só da sessão de quem está usando o PC.
 * Office fecha só "educadamente" (como clicar no X): nunca à força, para não perder trabalho não salvo.
 *
 * Não é o "Modo de Jogo" do Windows (Configurações > Jogos), que é outra coisa e tem a sua própria ação no app.
 */
import { z } from 'zod';

export type BoostCategoryId = 'browsers' | 'cloud' | 'downloads' | 'media' | 'background' | 'office';

export interface BoostCategory {
  id: BoostCategoryId;
  label: string;
  /** Por que fechar, em uma frase. */
  why: string;
}

export const BOOST_CATEGORIES: readonly BoostCategory[] = [
  { id: 'browsers', label: 'Navegadores', why: 'Cada aba é um processo que usa memória e processador, mesmo minimizada.' },
  { id: 'cloud', label: 'Sincronização na nuvem', why: 'Enviar e baixar arquivos usa disco e internet no meio do jogo.' },
  { id: 'downloads', label: 'Downloads e torrent', why: 'Ocupam a internet e aumentam o ping.' },
  { id: 'media', label: 'Música e vídeo', why: 'Tocar mídia usa processador e memória.' },
  { id: 'background', label: 'Apps em segundo plano', why: 'Ficam abertos sem você ver, usando memória e às vezes processador.' },
  { id: 'office', label: 'Office', why: 'Pesam pouco parados. Fecham só como um clique no X: se houver algo não salvo, o próprio app pergunta.' }
];

export interface BoostApp {
  /** Id estável (letras, números e hífen): é o que a interface envia. */
  id: string;
  label: string;
  category: BoostCategoryId;
  /** Nomes de processo (sem ".exe"). Todos os processos com esses nomes são fechados, inclusive os secundários. */
  processes: readonly string[];
  /** Depois do fechamento educado, fecha à força o que sobrar. Office: false (nunca perde trabalho não salvo). */
  force: boolean;
  /** Já vem marcado na lista. */
  defaultOn: boolean;
}

const app = (id: string, label: string, category: BoostCategoryId, processes: readonly string[], force = true, defaultOn = true): BoostApp => ({
  id,
  label,
  category,
  processes,
  force,
  defaultOn
});

export const BOOST_APPS: readonly BoostApp[] = [
  // navegadores: o nome do processo principal cobre as abas e extensões (todas rodam com o mesmo nome)
  app('chrome', 'Google Chrome', 'browsers', ['chrome']),
  app('edge', 'Microsoft Edge', 'browsers', ['msedge']),
  app('firefox', 'Mozilla Firefox', 'browsers', ['firefox']),
  app('brave', 'Brave', 'browsers', ['brave', 'BraveCrashHandler', 'BraveCrashHandler64']),
  app('opera', 'Opera e Opera GX', 'browsers', ['opera', 'opera_crashreporter', 'opera_autoupdate']),
  app('vivaldi', 'Vivaldi', 'browsers', ['vivaldi']),
  app('arc', 'Arc', 'browsers', ['Arc']),
  app('chromium', 'Chromium', 'browsers', ['chromium']),
  app('thorium', 'Thorium', 'browsers', ['thorium']),
  app('waterfox', 'Waterfox', 'browsers', ['waterfox']),
  app('librewolf', 'LibreWolf', 'browsers', ['librewolf']),
  app('floorp', 'Floorp', 'browsers', ['floorp']),
  app('zen', 'Zen Browser', 'browsers', ['zen']),
  app('iexplore', 'Internet Explorer', 'browsers', ['iexplore']),
  // nuvem
  app('onedrive', 'OneDrive', 'cloud', ['OneDrive', 'FileCoAuth']),
  app('google-drive', 'Google Drive', 'cloud', ['GoogleDriveFS']),
  app('dropbox', 'Dropbox', 'cloud', ['Dropbox']),
  app('icloud', 'iCloud', 'cloud', ['iCloudDrive', 'iCloudServices']),
  app('mega', 'MEGA', 'cloud', ['MEGAsync']),
  // downloads
  app('qbittorrent', 'qBittorrent', 'downloads', ['qbittorrent']),
  app('utorrent', 'µTorrent', 'downloads', ['uTorrent', 'utweb']),
  app('bittorrent', 'BitTorrent', 'downloads', ['BitTorrent']),
  app('idm', 'Internet Download Manager', 'downloads', ['IDMan']),
  app('fdm', 'Free Download Manager', 'downloads', ['fdm']),
  // mídia
  app('spotify', 'Spotify', 'media', ['Spotify']),
  app('vlc', 'VLC', 'media', ['vlc']),
  app('itunes', 'iTunes e Apple Music', 'media', ['iTunes', 'AppleMusic']),
  // segundo plano
  app('adobe-cc', 'Adobe Creative Cloud', 'background', ['Creative Cloud', 'CCXProcess', 'CCLibrary', 'Adobe Desktop Service', 'AdobeIPCBroker', 'CoreSync']),
  app('widgets', 'Widgets do Windows', 'background', ['Widgets', 'WidgetService']),
  app('phone-link', 'Vincular ao Celular', 'background', ['PhoneExperienceHost']),
  app('copilot', 'Copilot', 'background', ['Copilot']),
  app('ms-store', 'Microsoft Store', 'background', ['WinStore.App']),
  // office: nunca à força, desmarcado por padrão
  app('word', 'Word', 'office', ['WINWORD'], false, false),
  app('excel', 'Excel', 'office', ['EXCEL'], false, false),
  app('powerpoint', 'PowerPoint', 'office', ['POWERPNT'], false, false),
  app('onenote', 'OneNote', 'office', ['ONENOTE'], false, false),
  app('libreoffice', 'LibreOffice', 'office', ['soffice', 'soffice.bin'], false, false)
];

/** Nunca fechados: apps de conversa e de suporte remoto. Aparecem na tela como "continuam abertos" quando estão rodando. */
export const BOOST_PROTECTED: ReadonlyArray<{ label: string; processes: readonly string[] }> = [
  { label: 'Discord', processes: ['Discord', 'DiscordPTB', 'DiscordCanary'] },
  { label: 'TeamSpeak', processes: ['ts3client_win64', 'ts3client_win32', 'TeamSpeak'] },
  { label: 'Mumble', processes: ['mumble'] },
  { label: 'Microsoft Teams', processes: ['ms-teams', 'Teams'] },
  { label: 'Slack', processes: ['slack'] },
  { label: 'Zoom', processes: ['Zoom'] },
  { label: 'Skype', processes: ['Skype'] },
  { label: 'WhatsApp', processes: ['WhatsApp'] },
  { label: 'Telegram', processes: ['Telegram'] },
  { label: 'Signal', processes: ['Signal'] },
  { label: 'Guilded', processes: ['Guilded'] },
  { label: 'Element', processes: ['Element'] },
  { label: 'Outlook', processes: ['OUTLOOK', 'olk'] },
  { label: 'TeamViewer', processes: ['TeamViewer'] },
  { label: 'AnyDesk', processes: ['AnyDesk'] }
];

export const BOOST_APP_IDS = BOOST_APPS.map((a) => a.id) as [string, ...string[]];
export const getBoostApp = (id: string): BoostApp | undefined => BOOST_APPS.find((a) => a.id === id);

/** Um app do catálogo que está aberto agora (só a sessão de quem usa o PC). */
export interface RunningBoostApp {
  id: string;
  label: string;
  category: BoostCategoryId;
  processCount: number;
  /** Memória em uso (soma do conjunto de trabalho dos processos), em bytes. */
  memoryBytes: number;
  /** Quantas janelas visíveis o app tem (o fechamento educado age nelas). */
  windows: number;
  force: boolean;
  defaultOn: boolean;
}

export interface BoostScan {
  at: number;
  running: RunningBoostApp[];
  /** Apps de conversa/suporte abertos agora, que o Modo Jogo deixa como estão. */
  protectedRunning: string[];
}

export type BoostItemStatus = 'closed' | 'partial' | 'asked' | 'not-running' | 'failed';

export interface BoostResultItem {
  id: string;
  label: string;
  status: BoostItemStatus;
  /** Processos que continuaram abertos (sem permissão, ou o app perguntou algo antes de fechar). */
  remaining: number;
  detail: string;
}

export interface BoostResult {
  at: number;
  items: BoostResultItem[];
  /** Memória que estava em uso pelos processos que fecharam (estimativa, não medida depois). */
  freedBytes: number;
  /** Apps que o Mago sabe reabrir (o caminho do programa foi lido antes de fechar). */
  reopenable: Array<{ id: string; label: string }>;
}

export const boostCloseSchema = z.object({
  appIds: z.array(z.enum(BOOST_APP_IDS)).min(1, 'Escolha ao menos um app.').max(BOOST_APP_IDS.length),
  /** A pessoa leu o aviso sobre salvar o que estiver aberto. */
  confirm: z.literal(true, { error: 'Confirme que salvou o que estava aberto.' })
});
export type BoostCloseInput = z.infer<typeof boostCloseSchema>;

export const boostReopenSchema = z.object({ appIds: z.array(z.enum(BOOST_APP_IDS)).min(1).max(BOOST_APP_IDS.length) });
export type BoostReopenInput = z.infer<typeof boostReopenSchema>;

export const BOOST_STATUS_LABEL: Record<BoostItemStatus, string> = {
  closed: 'Fechado',
  partial: 'Fechado em parte',
  asked: 'O app pediu confirmação',
  'not-running': 'Já estava fechado',
  failed: 'Não fechou'
};
