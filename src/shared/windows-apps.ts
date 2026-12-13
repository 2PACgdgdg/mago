/**
 * APPS DO WINDOWS (Etapa 4): os apps que vêm com o Windows (ou que a Microsoft instala como propaganda) e que a pessoa pode
 * tirar, um por um, depois de ver o que cada um é. Puro e testável.
 *
 * Regras (decididas com o usuário em 2026-10-13 e 2026-12-13):
 *  - só aparece o que está NESTA lista fixa e instalado; o resto (Store, Calculadora, Bloco de Notas, Paint, Ferramenta de
 *    Captura, Terminal, Segurança do Windows, codecs, frameworks, painéis de placa de vídeo) nunca é oferecido;
 *  - nada vem marcado: a pessoa marca, vê a lista do que vai sair e confirma;
 *  - sai SÓ da conta atual do Windows (Remove-AppxPackage, sem -AllUsers e sem desprovisionar), então dá para reinstalar.
 * O ReviOS (Modo Extremo) remove a maior parte disto de uma vez, para todas as contas; esta aba é o caminho leve, item a item.
 */

import { z } from 'zod';

export type AppAdvice = 'pouco-usado' | 'se-nao-usa';

export interface WindowsApp {
  id: string;
  label: string;
  /** Nomes de pacote (Get-AppxPackage .Name), exatos. */
  packages: readonly string[];
  /** O que é, em uma frase. */
  what: string;
  /** pouco-usado = quase ninguém sente falta; se-nao-usa = muita gente usa, tire só se não for o seu caso. */
  advice: AppAdvice;
  /** Quem usa ou o que muda sem ele. */
  note?: string;
}

export const WINDOWS_APPS: readonly WindowsApp[] = [
  // Pouco usados
  { id: 'clipchamp', label: 'Clipchamp', packages: ['Clipchamp.Clipchamp'], what: 'Editor de vídeo da Microsoft.', advice: 'pouco-usado' },
  { id: 'news', label: 'Notícias', packages: ['Microsoft.BingNews'], what: 'Notícias do Microsoft Start.', advice: 'pouco-usado' },
  { id: 'weather', label: 'Clima', packages: ['Microsoft.BingWeather'], what: 'Previsão do tempo.', advice: 'pouco-usado' },
  { id: 'bing-search', label: 'Pesquisa do Bing', packages: ['Microsoft.BingSearch'], what: 'App de pesquisa do Bing.', advice: 'pouco-usado' },
  { id: 'solitaire', label: 'Microsoft Solitaire Collection', packages: ['Microsoft.MicrosoftSolitaireCollection'], what: 'Jogos de cartas com anúncios.', advice: 'pouco-usado' },
  { id: 'get-help', label: 'Obter Ajuda', packages: ['Microsoft.GetHelp'], what: 'Ajuda e suporte da Microsoft.', advice: 'pouco-usado' },
  { id: 'tips', label: 'Dicas', packages: ['Microsoft.Getstarted'], what: 'Dicas de uso do Windows.', advice: 'pouco-usado' },
  { id: 'feedback', label: 'Hub de Comentários', packages: ['Microsoft.WindowsFeedbackHub'], what: 'Para mandar opiniões e erros à Microsoft.', advice: 'pouco-usado' },
  { id: 'power-automate', label: 'Power Automate', packages: ['Microsoft.PowerAutomateDesktop'], what: 'Automação de tarefas para empresas.', advice: 'pouco-usado' },
  { id: 'cortana', label: 'Cortana', packages: ['Microsoft.549981C3F5F10'], what: 'Assistente antiga, descontinuada pela Microsoft.', advice: 'pouco-usado' },
  { id: 'office-hub', label: 'Microsoft 365 (atalho do Office)', packages: ['Microsoft.MicrosoftOfficeHub'], what: 'Atalho para o Office na nuvem.', advice: 'pouco-usado', note: 'Não desinstala o Office: só o atalho.' },
  { id: 'people', label: 'Pessoas', packages: ['Microsoft.People'], what: 'Contatos do Windows.', advice: 'pouco-usado' },
  { id: 'maps', label: 'Mapas', packages: ['Microsoft.WindowsMaps'], what: 'Mapas offline do Windows.', advice: 'pouco-usado' },
  { id: '3d-viewer', label: 'Visualizador 3D', packages: ['Microsoft.Microsoft3DViewer'], what: 'Abre modelos 3D.', advice: 'pouco-usado' },
  { id: 'mixed-reality', label: 'Portal de Realidade Misturada', packages: ['Microsoft.MixedReality.Portal'], what: 'Para óculos de realidade mista do Windows.', advice: 'pouco-usado' },
  { id: 'paint-3d', label: 'Paint 3D', packages: ['Microsoft.MSPaint'], what: 'Paint 3D (o Paint comum continua).', advice: 'pouco-usado' },
  { id: 'widgets', label: 'Widgets', packages: ['MicrosoftWindows.Client.WebExperience'], what: 'O painel de notícias e clima da barra de tarefas.', advice: 'pouco-usado', note: 'Roda em segundo plano mesmo sem você abrir.' },
  { id: 'copilot', label: 'Copilot', packages: ['Microsoft.Copilot'], what: 'O app do assistente de IA da Microsoft.', advice: 'pouco-usado' },
  { id: 'devhome', label: 'Dev Home', packages: ['Microsoft.Windows.DevHome'], what: 'Painel para programadores, descontinuado pela Microsoft.', advice: 'pouco-usado' },
  { id: 'teams-free', label: 'Microsoft Teams (pessoal)', packages: ['MicrosoftTeams'], what: 'O chat pessoal do Teams que vem com o Windows.', advice: 'pouco-usado', note: 'O Teams de trabalho ou escola é outro app e não aparece aqui.' },
  { id: 'whiteboard', label: 'Whiteboard', packages: ['Microsoft.Whiteboard'], what: 'Quadro branco colaborativo.', advice: 'pouco-usado' },
  { id: 'candy-crush', label: 'Candy Crush', packages: ['king.com.CandyCrushSaga', 'king.com.CandyCrushSodaSaga'], what: 'Jogo instalado como propaganda.', advice: 'pouco-usado' },
  { id: 'tiktok', label: 'TikTok', packages: ['BytedancePte.Ltd.TikTok'], what: 'App instalado como propaganda.', advice: 'pouco-usado' },
  { id: 'linkedin', label: 'LinkedIn', packages: ['7EE7776C.LinkedInforWindows'], what: 'App instalado como propaganda.', advice: 'pouco-usado' },
  // Se você não usa
  { id: 'todo', label: 'Microsoft To Do', packages: ['Microsoft.Todos'], what: 'Lista de tarefas.', advice: 'se-nao-usa' },
  { id: 'family', label: 'Microsoft Family Safety', packages: ['MicrosoftCorporationII.MicrosoftFamily'], what: 'Controle dos pais.', advice: 'se-nao-usa' },
  { id: 'quick-assist', label: 'Assistência Rápida', packages: ['MicrosoftCorporationII.QuickAssist'], what: 'Para alguém acessar o seu PC e ajudar a distância.', advice: 'se-nao-usa' },
  { id: 'outlook', label: 'Outlook (novo)', packages: ['Microsoft.OutlookForWindows'], what: 'E-mail e calendário da Microsoft.', advice: 'se-nao-usa' },
  { id: 'mail', label: 'Email e Calendário', packages: ['microsoft.windowscommunicationsapps'], what: 'O app antigo de e-mail e calendário.', advice: 'se-nao-usa' },
  { id: 'skype', label: 'Skype', packages: ['Microsoft.SkypeApp'], what: 'Chamadas de voz e vídeo.', advice: 'se-nao-usa' },
  { id: 'media-player', label: 'Media Player', packages: ['Microsoft.ZuneMusic'], what: 'Toca músicas e vídeos.', advice: 'se-nao-usa', note: 'Sem ele, abra mídia com outro player.' },
  { id: 'movies-tv', label: 'Filmes e TV', packages: ['Microsoft.ZuneVideo'], what: 'Toca vídeos e filmes comprados na loja.', advice: 'se-nao-usa' },
  { id: 'sound-recorder', label: 'Gravador de Som', packages: ['Microsoft.WindowsSoundRecorder'], what: 'Grava áudio do microfone.', advice: 'se-nao-usa' },
  { id: 'camera', label: 'Câmera', packages: ['Microsoft.WindowsCamera'], what: 'Usa a webcam para fotos e vídeos.', advice: 'se-nao-usa', note: 'Chamadas no Discord, Teams e afins não dependem dele.' },
  { id: 'alarms', label: 'Relógio', packages: ['Microsoft.WindowsAlarms'], what: 'Alarmes, timer e sessões de foco.', advice: 'se-nao-usa' },
  { id: 'sticky-notes', label: 'Notas Autoadesivas', packages: ['Microsoft.MicrosoftStickyNotes'], what: 'Bilhetes na área de trabalho.', advice: 'se-nao-usa' },
  { id: 'photos', label: 'Fotos', packages: ['Microsoft.Windows.Photos'], what: 'Abre e edita imagens.', advice: 'se-nao-usa', note: 'Sem ele, as imagens precisam de outro programa para abrir.' },
  { id: 'phone-link', label: 'Vincular ao Celular', packages: ['Microsoft.YourPhone'], what: 'Mensagens e fotos do celular no PC.', advice: 'se-nao-usa' },
  { id: 'xbox-app', label: 'Xbox', packages: ['Microsoft.GamingApp'], what: 'O app Xbox (Game Pass).', advice: 'se-nao-usa', note: 'Sem ele, os jogos do Game Pass param de abrir.' },
  { id: 'game-bar', label: 'Xbox Game Bar', packages: ['Microsoft.XboxGamingOverlay'], what: 'A barra do Win+G: gravação de tela e medidor de FPS.', advice: 'se-nao-usa' },
  { id: 'spotify', label: 'Spotify', packages: ['SpotifyAB.SpotifyMusic'], what: 'Spotify da Microsoft Store.', advice: 'se-nao-usa' },
  { id: 'netflix', label: 'Netflix', packages: ['4DF9E0F8.Netflix'], what: 'Netflix da Microsoft Store.', advice: 'se-nao-usa' },
  { id: 'prime-video', label: 'Prime Video', packages: ['AmazonVideo.PrimeVideo'], what: 'Prime Video da Microsoft Store.', advice: 'se-nao-usa' },
  { id: 'disney', label: 'Disney+', packages: ['Disney.37853FC22B2CE'], what: 'Disney+ da Microsoft Store.', advice: 'se-nao-usa' }
];

export const WINDOWS_APP_IDS = WINDOWS_APPS.map((a) => a.id);

export function appByPackage(name: string): WindowsApp | undefined {
  return WINDOWS_APPS.find((a) => a.packages.some((p) => p.toLowerCase() === name.toLowerCase()));
}

/** Um app do catálogo instalado nesta conta, como a tela mostra. */
export interface InstalledWindowsApp {
  id: string;
  label: string;
  what: string;
  advice: AppAdvice;
  note: string | null;
}

/** Um app que a pessoa removeu pelo Mago (para reinstalar depois). */
export interface RemovedWindowsApp {
  id: string;
  label: string;
  /** PackageFullName e a pasta do pacote, lidos ANTES de remover (para o reinstalar registrar de novo). */
  fullName: string;
  family: string;
  removedAt: number;
}

export interface WindowsAppsScan {
  installed: InstalledWindowsApp[];
  removed: RemovedWindowsApp[];
}

export interface WindowsAppsRemoveResult {
  removed: string[];
  failed: Array<{ id: string; message: string }>;
}

/**
 * O que o ReviOS (Modo Extremo) SEMPRE remove, de todas as contas, sem perguntar item a item (lista do playbook 26.04/26.10,
 * Configuration/Tasks/packages/appx.yml). A tela do Modo Extremo mostra isto antes de aplicar.
 */
export const REVIOS_ALWAYS_REMOVES: readonly string[] = [
  'Câmera',
  'Relógio',
  'Mapas',
  'Notas Autoadesivas',
  'Email e Calendário',
  'Pessoas',
  'Notícias',
  'Pesquisa do Bing',
  'Clima',
  'Microsoft Solitaire Collection',
  'Hub de Comentários',
  'Obter Ajuda',
  'Dicas',
  'Microsoft To Do',
  'Power Automate',
  'Cortana',
  'Assistência Rápida',
  'Microsoft Family Safety',
  'Media Player',
  'Filmes e TV',
  'Gravador de Som',
  'Clipchamp',
  'Whiteboard',
  'Power BI',
  'Skype',
  'Microsoft 365 (atalho do Office)',
  'Word, Excel, PowerPoint e OneNote da Microsoft Store',
  'Outlook (novo)',
  'Spotify da Microsoft Store',
  'Visualizador 3D',
  'Portal de Realidade Misturada',
  'Paint 3D',
  'Widgets',
  'Fazer um Teste'
];

/** Remover: só ids do catálogo, e a confirmação explícita da pessoa (a tela mostra a lista antes). */
export const windowsAppsRemoveSchema = z.object({
  ids: z.array(z.enum(WINDOWS_APPS.map((a) => a.id) as [string, ...string[]])).min(1, 'Escolha ao menos um app.').max(WINDOWS_APPS.length),
  confirm: z.literal(true, { error: 'Confirme que estes apps vão sair da sua conta.' })
});
export type WindowsAppsRemoveInput = z.input<typeof windowsAppsRemoveSchema>;

/** Reinstalar: só o nome completo de um app que esta conta removeu pelo Mago (a pasta vem do registro guardado). */
export const windowsAppsRestoreSchema = z.object({ fullName: z.string().regex(/^[A-Za-z0-9._-]{3,200}$/, 'App inválido.') });
export type WindowsAppsRestoreInput = z.input<typeof windowsAppsRestoreSchema>;
