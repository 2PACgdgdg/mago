import type { IpcChannel, IpcContract } from '@shared/ipc-channels';
import { fail, type Result } from '@shared/result';

/** Chama o processo principal. Nunca lança: falhas viram `Result` com ok=false. */
export async function call<K extends IpcChannel>(
  channel: K,
  payload?: IpcContract[K]['req']
): Promise<Result<IpcContract[K]['res']>> {
  const api = window.mago;
  if (!api) {
    return fail('INTERNAL', 'Esta tela precisa rodar dentro do aplicativo Mago (Electron).');
  }
  try {
    return await api.invoke(channel, payload);
  } catch {
    return fail('INTERNAL', 'Não foi possível falar com o aplicativo. Reinicie o Mago e tente de novo.');
  }
}
