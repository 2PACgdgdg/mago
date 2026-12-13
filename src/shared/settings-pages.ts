import { z } from 'zod';

/**
 * Páginas das Configurações do Windows que o Mago sabe abrir para a pessoa fazer um ajuste que ele não consegue (ou não deve) fazer
 * sozinho. O endereço é do Mago, nunca da interface: a interface só envia o id. Todos os endereços "ms-settings:" abaixo constam na
 * lista da Microsoft "Abrir o aplicativo Configurações do Windows" (fonte `msLaunchSettings`, conferida por `npm run check-sources`).
 */
export const SETTINGS_PAGES = {
  'game-mode': { uri: 'ms-settings:gaming-gamemode', label: 'Modo de Jogo', where: 'Configurações > Jogos > Modo de Jogo' },
  'game-dvr': { uri: 'ms-settings:gaming-gamedvr', label: 'Game DVR (captura de jogos)', where: 'Configurações > Jogos (página "Game DVR")' },
  'game-bar': { uri: 'ms-settings:gaming-gamebar', label: 'Xbox Game Bar', where: 'Configurações > Jogos > Xbox Game Bar' },
  'startup-apps': { uri: 'ms-settings:startupapps', label: 'Aplicativos de inicialização', where: 'Configurações > Aplicativos > Inicialização' },
  'storage': { uri: 'ms-settings:storagesense', label: 'Armazenamento e Sensor de Armazenamento', where: 'Configurações > Sistema > Armazenamento' },
  'power': { uri: 'ms-settings:powersleep', label: 'Energia e suspensão', where: 'Configurações > Sistema > Energia' },
  'graphics': { uri: 'ms-settings:display-advancedgraphics', label: 'Configurações de gráficos', where: 'Configurações > Sistema > Tela > Gráficos' },
  'mouse': { uri: 'ms-settings:mousetouchpad', label: 'Mouse', where: 'Configurações > Bluetooth e dispositivos > Mouse' },
  'windows-update': { uri: 'ms-settings:windowsupdate', label: 'Windows Update', where: 'Configurações > Windows Update' },
  'windows-security': { uri: 'ms-settings:windowsdefender', label: 'Segurança do Windows', where: 'Configurações > Privacidade e segurança > Segurança do Windows' }
} as const;

export type SettingsPageId = keyof typeof SETTINGS_PAGES;

export const SETTINGS_PAGE_IDS = Object.keys(SETTINGS_PAGES) as [SettingsPageId, ...SettingsPageId[]];

export const openSettingsSchema = z.object({ page: z.enum(SETTINGS_PAGE_IDS, { error: 'Página das Configurações desconhecida.' }) });
