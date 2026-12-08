// Agendador de "Repetir a cada X minutos" (PRD 0003). Roda no processo principal: a interface pode estar
// minimizada ou com timers imprecisos em segundo plano. Não depende do Electron, para poder ser testado com
// um relógio simulado.
//
// Relógio fixo: o próximo disparo é sempre startedAt + (n + 1) × intervalo, nunca "agora + intervalo".
// Assim não há atraso acumulado, e um aperto manual não muda a contagem (RF-9).
import { MAX_REPEAT_MIN, RepeatSpec, RepeatStatus } from '../../shared/types';

export interface SchedulerOptions {
  /** Relógio monotônico em ms (ex.: performance.now()). Mudanças na hora do sistema não afetam a contagem. */
  now: () => number;
  /** Executa a tecla. A interface decide se pula (som ainda tocando, tecla com problema). */
  fire: (bankId: string, index: number) => void;
}

interface Entry {
  spec: RepeatSpec;
  startedAt: number;
  /** Ciclos já vencidos desde startedAt. */
  n: number;
}

const MIN_MS = 60_000;

export class RepeatScheduler {
  private entries = new Map<string, Entry>();
  private paused = false;

  constructor(private readonly opts: SchedulerOptions) {}

  /**
   * Recebe a lista de teclas que devem repetir. Um repeatId novo começa a contar agora (RF-8); um id que
   * continua na lista mantém a contagem, mesmo que a função da tecla mude (RF-5). Trocar o intervalo,
   * duplicar ou mover a tecla gera um id novo na interface, o que reinicia a contagem (RF-6, RF-10).
   */
  sync(specs: RepeatSpec[]): void {
    const now = this.opts.now();
    const next = new Map<string, Entry>();
    for (const s of specs) {
      if (!s || typeof s.repeatId !== 'string' || !s.repeatId || next.has(s.repeatId)) continue;
      if (!Number.isInteger(s.intervalMin) || s.intervalMin < 1 || s.intervalMin > MAX_REPEAT_MIN) continue;
      const cur = this.entries.get(s.repeatId);
      if (cur && cur.spec.intervalMin === s.intervalMin) {
        cur.spec = { ...s };
        next.set(s.repeatId, cur);
      } else {
        next.set(s.repeatId, { spec: { ...s }, startedAt: now, n: 0 });
      }
    }
    this.entries = next;
  }

  /** Pausa geral: nenhuma tecla dispara sozinha (RF-21). */
  pause(): void {
    this.paused = true;
  }

  /** Retomar recomeça a contagem de todas as teclas a partir de agora (RF-22). */
  resume(): void {
    const now = this.opts.now();
    for (const e of this.entries.values()) {
      e.startedAt = now;
      e.n = 0;
    }
    this.paused = false;
  }

  isPaused(): boolean {
    return this.paused;
  }

  get size(): number {
    return this.entries.size;
  }

  private nextAt(e: Entry): number {
    return e.startedAt + (e.n + 1) * e.spec.intervalMin * MIN_MS;
  }

  /**
   * Verifica as teclas vencidas. Cada uma dispara no máximo uma vez por chamada, mesmo que vários ciclos tenham
   * passado (computador suspenso, app travado: RF-14), e segue para o próximo horário do relógio fixo.
   * Devolve os repeatIds disparados.
   */
  tick(): string[] {
    if (this.paused) return [];
    const now = this.opts.now();
    const fired: string[] = [];
    for (const e of this.entries.values()) {
      if (now < this.nextAt(e)) continue;
      e.n = Math.floor((now - e.startedAt) / (e.spec.intervalMin * MIN_MS));
      fired.push(e.spec.repeatId);
      try {
        this.opts.fire(e.spec.bankId, e.spec.index);
      } catch {
        /* uma tecla com falha não impede as outras */
      }
    }
    return fired;
  }

  status(): RepeatStatus {
    const now = this.opts.now();
    return {
      paused: this.paused,
      items: [...this.entries.values()].map((e) => ({
        repeatId: e.spec.repeatId,
        bankId: e.spec.bankId,
        index: e.spec.index,
        intervalMin: e.spec.intervalMin,
        remainingMs: this.paused ? null : Math.max(0, this.nextAt(e) - now),
      })),
    };
  }
}
