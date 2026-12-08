import { beforeEach, describe, expect, it } from 'vitest';
import { RepeatScheduler } from '../src/main/repeat/scheduler';
import type { RepeatSpec } from '../src/shared/types';

const MIN = 60_000;

/** Relógio simulado: o agendador só vê o que `now` devolve. */
let now = 0;
let fired: string[] = [];
let s: RepeatScheduler;

const spec = (repeatId: string, intervalMin: number, bankId = 'b1', index = 0): RepeatSpec => ({ repeatId, bankId, index, intervalMin });

/** Avança o relógio em passos de 250 ms (como o tique real) e devolve as teclas disparadas. */
function advance(ms: number, step = 250): string[] {
  const before = fired.length;
  for (let t = 0; t < ms; t += step) {
    now += Math.min(step, ms - t);
    s.tick();
  }
  return fired.slice(before);
}

beforeEach(() => {
  now = 1_000_000;
  fired = [];
  s = new RepeatScheduler({ now: () => now, fire: (bankId, index) => fired.push(`${bankId}:${index}`) });
});

describe('agendador de repetições', () => {
  it('relógio fixo: dispara 1, 2 e 3 minutos depois de ligar, nunca na hora (RF-8, RF-9)', () => {
    s.sync([spec('r1', 1)]);
    expect(advance(59_750)).toEqual([]);
    expect(advance(250)).toEqual(['b1:0']);
    expect(advance(MIN)).toEqual(['b1:0']);
    expect(advance(MIN)).toEqual(['b1:0']);
    expect(fired).toHaveLength(3);
  });

  it('sem atraso acumulado: depois de 2 h com 1 min, o próximo disparo cai exatamente no minuto', () => {
    s.sync([spec('r1', 1)]);
    advance(120 * MIN, 1000);
    expect(fired).toHaveLength(120);
    const st = s.status().items[0];
    expect(st.remainingMs).toBe(MIN);
  });

  it('aperto manual não muda a contagem (a interface não avisa o agendador): só o relógio manda', () => {
    s.sync([spec('r1', 15)]);
    advance(10 * MIN, 1000); // aperto manual às 20:10 não chega aqui
    expect(s.status().items[0].remainingMs).toBe(5 * MIN);
    expect(advance(5 * MIN, 1000)).toHaveLength(1);
  });

  it('ciclos perdidos (suspensão, app travado): dispara uma vez só e segue no relógio fixo (RF-14)', () => {
    s.sync([spec('r1', 1)]);
    now += 10 * MIN + 30_000; // 10,5 minutos sem tique
    s.tick();
    expect(fired).toHaveLength(1);
    // Próximo horário do relógio fixo: minuto 11, ou seja, 30 s depois.
    expect(s.status().items[0].remainingMs).toBe(30_000);
    expect(advance(30_000)).toEqual(['b1:0']);
  });

  it('pausar congela; retomar recomeça a contagem completa de todas (RF-21, RF-22)', () => {
    s.sync([spec('a', 1, 'b1', 0), spec('b', 3, 'b2', 4)]);
    advance(30_000);
    s.pause();
    expect(s.status().items.every((i) => i.remainingMs === null)).toBe(true);
    expect(advance(5 * MIN, 1000)).toEqual([]);
    s.resume();
    expect(s.status().items.map((i) => i.remainingMs)).toEqual([MIN, 3 * MIN]);
    expect(advance(MIN - 250)).toEqual([]);
    expect(advance(250)).toEqual(['b1:0']);
    expect(advance(2 * MIN)).toEqual(['b1:0', 'b1:0', 'b2:4']);
  });

  it('ligar durante a pausa: só começa a contar ao retomar (RF-23)', () => {
    s.pause();
    s.sync([spec('r1', 1)]);
    expect(advance(3 * MIN, 1000)).toEqual([]);
    s.resume();
    expect(s.status().items[0].remainingMs).toBe(MIN);
  });

  it('trocar o intervalo (id novo) reinicia a contagem a partir de agora (RF-10)', () => {
    s.sync([spec('r1', 5)]);
    advance(4 * MIN, 1000);
    s.sync([spec('r2', 15)]);
    expect(s.status().items).toEqual([{ repeatId: 'r2', bankId: 'b1', index: 0, intervalMin: 15, remainingMs: 15 * MIN }]);
    expect(advance(2 * MIN, 1000)).toEqual([]);
  });

  it('mesmo id com intervalo diferente também reinicia', () => {
    s.sync([spec('r1', 5)]);
    advance(4 * MIN, 1000);
    s.sync([spec('r1', 15)]);
    expect(s.status().items[0].remainingMs).toBe(15 * MIN);
  });

  it('trocar a função mantém o id: a contagem continua (RF-5)', () => {
    s.sync([spec('r1', 5)]);
    advance(2 * MIN, 1000);
    s.sync([spec('r1', 5)]); // nova sincronização da mesma tecla
    expect(s.status().items[0].remainingMs).toBe(3 * MIN);
  });

  it('tecla movida (id novo, posição nova) reinicia e dispara na posição nova (RF-6)', () => {
    s.sync([spec('r1', 1, 'b1', 0)]);
    advance(45_000);
    s.sync([spec('r9', 1, 'b2', 7)]);
    expect(advance(59_750)).toEqual([]);
    expect(advance(250)).toEqual(['b2:7']);
  });

  it('tecla duplicada: a cópia começa a própria contagem do zero (RF-6)', () => {
    s.sync([spec('orig', 1, 'b1', 0)]);
    advance(30_000);
    s.sync([spec('orig', 1, 'b1', 0), spec('copia', 1, 'b1', 1)]);
    expect(advance(30_000)).toEqual(['b1:0']);
    expect(advance(30_000)).toEqual(['b1:1']);
  });

  it('várias teclas, em conjuntos diferentes, ao mesmo tempo (RF-15)', () => {
    s.sync([spec('a', 1, 'b1', 0), spec('b', 1, 'b2', 3), spec('c', 3, 'b3', 14)]);
    advance(3 * MIN, 1000);
    expect(fired.filter((f) => f === 'b1:0')).toHaveLength(3);
    expect(fired.filter((f) => f === 'b2:3')).toHaveLength(3);
    expect(fired.filter((f) => f === 'b3:14')).toHaveLength(1);
  });

  it('desligar (sai da lista) para de disparar', () => {
    s.sync([spec('r1', 1)]);
    advance(MIN);
    s.sync([]);
    expect(advance(5 * MIN, 1000)).toEqual([]);
    expect(s.size).toBe(0);
  });

  it('ignora especificações inválidas e ids repetidos', () => {
    s.sync([spec('a', 0), spec('b', 241), spec('c', 1.5), spec('', 1), spec('d', 2), spec('d', 3)]);
    expect(s.status().items.map((i) => [i.repeatId, i.intervalMin])).toEqual([['d', 2]]);
  });

  it('uma tecla que falha ao disparar não impede as outras', () => {
    const calls: string[] = [];
    const t = new RepeatScheduler({
      now: () => now,
      fire: (bankId) => {
        calls.push(bankId);
        if (bankId === 'ruim') throw new Error('falhou');
      },
    });
    t.sync([spec('a', 1, 'ruim'), spec('b', 1, 'boa')]);
    now += MIN;
    expect(t.tick()).toEqual(['a', 'b']);
    expect(calls).toEqual(['ruim', 'boa']);
  });
});
