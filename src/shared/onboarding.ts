import { z } from 'zod';

/** Estado da apresentação inicial ("primeiro acesso") de uma conta. */
export interface OnboardingState {
  /** A pessoa já concluiu ou pulou a apresentação? Enquanto for false, o app a mostra antes da tela principal. */
  done: boolean;
  doneAt: number | null;
  /** Foi encerrada com "Pular" (ou "Escolher depois") em vez de percorrida até o fim. */
  skipped: boolean;
}

export const onboardingFinishSchema = z.object({ skipped: z.boolean() });
export type OnboardingFinishRequest = z.infer<typeof onboardingFinishSchema>;
