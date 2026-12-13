import { BrowserWindow, session } from 'electron';
import { isTrustedUrl, type TrustConfig } from './security';

export interface WindowOptions extends TrustConfig {
  preload: string;
}

export function createMainWindow(options: WindowOptions): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    // A mesma cor do fundo do app (--bg-0): sem clarão de outra cor enquanto a página carrega.
    backgroundColor: '#0a0a0a',
    autoHideMenuBar: true,
    webPreferences: {
      preload: options.preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
      devTools: Boolean(options.devUrl)
    }
  });

  win.once('ready-to-show', () => win.show());

  // Nada de janelas novas nem navegação para fora do nosso app.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // will-frame-navigate cobre o frame principal e os subframes.
  win.webContents.on('will-frame-navigate', (details) => {
    if (!isTrustedUrl(details.url, options)) details.preventDefault();
  });

  // Sem permissões de navegador (câmera, microfone, notificações...): o app não usa nenhuma,
  // exceto gravar texto na área de transferência (botão "Copiar código").
  const allowed = new Set<string>(['clipboard-sanitized-write']);
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => callback(allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => allowed.has(permission));

  if (options.devUrl) void win.loadURL(options.devUrl);
  else void win.loadFile(options.indexFile);

  return win;
}
