import type { MagoApi } from '@shared/ipc-channels';

declare global {
  interface Window {
    /** Ausente quando a interface é aberta fora do Electron (ex.: navegador comum). */
    mago?: MagoApi;
  }
}

export {};
