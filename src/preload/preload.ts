import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC_CHANNELS,
  IPC_EVENT_CHANNELS,
  type IpcChannel,
  type IpcContract,
  type IpcEventChannel,
  type IpcEvents,
  type MagoApi
} from '../shared/ipc-channels';
import type { Result } from '../shared/result';

const allowedChannels: ReadonlySet<string> = new Set(IPC_CHANNELS);
const allowedEvents: ReadonlySet<string> = new Set(IPC_EVENT_CHANNELS);

/**
 * Única ponte entre a interface e o sistema. Aceita somente canais e eventos do contrato;
 * a validação do conteúdo e a checagem de sessão acontecem no processo principal.
 */
const api: MagoApi = {
  invoke<K extends IpcChannel>(channel: K, payload?: IpcContract[K]['req']): Promise<Result<IpcContract[K]['res']>> {
    if (!allowedChannels.has(channel)) return Promise.reject(new Error(`Canal não permitido: ${String(channel)}`));
    return ipcRenderer.invoke(channel, payload) as Promise<Result<IpcContract[K]['res']>>;
  },

  on<K extends IpcEventChannel>(channel: K, listener: (payload: IpcEvents[K]) => void): () => void {
    if (!allowedEvents.has(channel)) throw new Error(`Evento não permitido: ${String(channel)}`);
    // O evento do Electron (que expõe o remetente) nunca chega à interface: só o conteúdo.
    const wrapped = (_event: unknown, payload: IpcEvents[K]): void => listener(payload);
    ipcRenderer.on(channel, wrapped);
    return () => {
      ipcRenderer.removeListener(channel, wrapped);
    };
  }
};

contextBridge.exposeInMainWorld('mago', api);
