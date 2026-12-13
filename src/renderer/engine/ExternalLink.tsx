import type { MouseEvent, ReactNode } from 'react';
import { call } from '../lib/api';

/**
 * Link para uma fonte oficial. O clique não navega a janela do app: pede ao processo principal que
 * abra o endereço no navegador padrão, e ele só abre as páginas do catálogo de fontes.
 */
export function ExternalLink({ url, children }: { url: string; children: ReactNode }) {
  function open(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    void call('app:open-external', { url });
  }
  return (
    <a href={url} onClick={open} rel="noreferrer noopener" title={url}>
      {children}
    </a>
  );
}
