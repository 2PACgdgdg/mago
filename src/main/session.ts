/**
 * Sessão do usuário, mantida apenas na memória do processo principal.
 * A interface nunca recebe um token: ela só pergunta "quem está logado?".
 */
export class SessionStore {
  private current: string | null = null;

  get userId(): string | null {
    return this.current;
  }

  start(userId: string): void {
    this.current = userId;
  }

  clear(): void {
    this.current = null;
  }
}
