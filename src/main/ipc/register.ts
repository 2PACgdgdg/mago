import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { IPC_CHANNELS } from '@shared/ipc-channels';
import { fail } from '@shared/result';
import { log } from '../log';
import type { Handlers } from './handlers';

/** Liga cada canal do contrato ao seu handler, recusando remetentes que não sejam a nossa janela. */
export function registerIpc(handlers: Handlers, isTrustedSender: (event: IpcMainInvokeEvent) => boolean): void {
  for (const channel of IPC_CHANNELS) {
    ipcMain.handle(channel, (event, payload: unknown) => {
      if (!isTrustedSender(event)) {
        log.warn(`Chamada recusada em ${channel}: remetente não confiável (${event.senderFrame?.url ?? 'sem frame'})`);
        return fail('FORBIDDEN_SENDER', 'Origem não autorizada.');
      }
      return handlers[channel](payload);
    });
  }
}
