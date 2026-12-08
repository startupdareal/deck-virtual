// Fila das repetições de som: duas repetições nunca tocam por cima uma da outra.
// Se uma repetição de som dispara enquanto outro som de tecla toca (ou outra repetição acabou de começar), ela
// espera aqui e toca quando o som atual acabar, na ordem em que disparou. Apertos à mão não passam pela fila.

export interface RepeatQueueDeps {
  /** Algum som de tecla está tocando agora. */
  playing(): boolean;
  /** Toca a tecla como uma repetição. Pode não tocar (tecla com problema, já tocando etc.). */
  play(keyId: string): Promise<void>;
  /** A lista de teclas na fila mudou. */
  changed(ids: readonly string[]): void;
}

export class RepeatQueue {
  private ids: string[] = [];
  /** Uma repetição está começando a tocar (o som ainda pode não ter começado). */
  private starting = false;

  constructor(private readonly deps: RepeatQueueDeps) {}

  get list(): readonly string[] {
    return this.ids;
  }

  has(keyId: string): boolean {
    return this.ids.includes(keyId);
  }

  /** Uma repetição de som disparou: toca já, se nada estiver tocando, ou entra na fila (uma vez só por tecla). */
  fire(keyId: string): void {
    if (this.has(keyId)) return;
    if (this.starting || this.ids.length > 0 || this.deps.playing()) {
      this.ids.push(keyId);
      this.deps.changed(this.ids);
      return;
    }
    void this.start(keyId);
  }

  /** Chame sempre que a reprodução mudar: se nada estiver tocando, toca a próxima da fila. */
  pump(): void {
    if (this.starting || this.ids.length === 0 || this.deps.playing()) return;
    const next = this.ids.shift()!;
    this.deps.changed(this.ids);
    void this.start(next);
  }

  remove(keyId: string): void {
    this.keep((id) => id !== keyId);
  }

  /** Mantém só as teclas que ainda repetem (as outras saem da fila). */
  keep(pred: (keyId: string) => boolean): void {
    const next = this.ids.filter(pred);
    if (next.length === this.ids.length) return;
    this.ids = next;
    this.deps.changed(this.ids);
  }

  clear(): void {
    this.keep(() => false);
  }

  private async start(keyId: string): Promise<void> {
    this.starting = true;
    try {
      await this.deps.play(keyId);
    } catch {
      /* quem toca já mostra o erro; a fila segue */
    } finally {
      this.starting = false;
    }
    // Se o som não chegou a tocar (ou já acabou), a próxima não fica presa esperando.
    this.pump();
  }
}
