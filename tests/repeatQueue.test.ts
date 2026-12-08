import { describe, expect, it } from 'vitest';
import { RepeatQueue } from '../src/renderer/repeatQueue';

/** Simula o motor de áudio: cada tecla tocada fica "tocando" até `finish` ser chamado. */
function setup(opts: { failOn?: string; silentOn?: string } = {}) {
  const playingNow = new Set<string>();
  const played: string[] = [];
  const changes: string[][] = [];
  let q!: RepeatQueue;
  q = new RepeatQueue({
    playing: () => playingNow.size > 0,
    play: async (id) => {
      played.push(id);
      await Promise.resolve();
      if (id === opts.failOn) throw new Error('falhou');
      if (id === opts.silentOn) return; // ex.: tecla com problema, não chega a tocar
      playingNow.add(id);
    },
    changed: (ids) => changes.push([...ids]),
  });
  const finish = (id: string) => {
    playingNow.delete(id);
    q.pump();
  };
  const press = (id: string) => playingNow.add(id); // som apertado à mão, fora da fila
  const flush = () => new Promise((r) => setTimeout(r, 0));
  return { q, played, changes, finish, press, flush, playingNow };
}

describe('fila das repetições de som', () => {
  it('toca na hora quando nada está tocando', async () => {
    const t = setup();
    t.q.fire('a:0');
    await t.flush();
    expect(t.played).toEqual(['a:0']);
    expect(t.q.list).toEqual([]);
  });

  it('duas repetições no mesmo instante tocam uma depois da outra', async () => {
    const t = setup();
    t.q.fire('a:0');
    t.q.fire('a:1');
    expect(t.q.list).toEqual(['a:1']);
    await t.flush();
    expect(t.played).toEqual(['a:0']);
    t.finish('a:0');
    await t.flush();
    expect(t.played).toEqual(['a:0', 'a:1']);
    expect(t.q.list).toEqual([]);
  });

  it('espera um som apertado à mão acabar', async () => {
    const t = setup();
    t.press('b:3');
    t.q.fire('a:0');
    await t.flush();
    expect(t.played).toEqual([]);
    expect(t.q.list).toEqual(['a:0']);
    t.finish('b:3');
    await t.flush();
    expect(t.played).toEqual(['a:0']);
  });

  it('respeita a ordem em que dispararam e não repete a mesma tecla na fila', async () => {
    const t = setup();
    t.press('x:0');
    t.q.fire('a:2');
    t.q.fire('a:1');
    t.q.fire('a:2');
    expect(t.q.list).toEqual(['a:2', 'a:1']);
    t.finish('x:0');
    await t.flush();
    t.finish('a:2');
    await t.flush();
    expect(t.played).toEqual(['a:2', 'a:1']);
  });

  it('uma tecla que não chega a tocar (ou falha) não trava a fila', async () => {
    const t = setup({ failOn: 'a:1', silentOn: 'a:2' });
    t.press('x:0');
    t.q.fire('a:1');
    t.q.fire('a:2');
    t.q.fire('a:3');
    t.finish('x:0');
    await t.flush();
    await t.flush();
    expect(t.played).toEqual(['a:1', 'a:2', 'a:3']);
    expect(t.q.list).toEqual([]);
  });

  it('esvaziar (Parar tudo / pausar) e tirar teclas que deixaram de repetir', async () => {
    const t = setup();
    t.press('x:0');
    t.q.fire('a:1');
    t.q.fire('a:2');
    t.q.fire('a:3');
    t.q.keep((id) => id !== 'a:2');
    expect(t.q.list).toEqual(['a:1', 'a:3']);
    t.q.remove('a:1');
    expect(t.q.list).toEqual(['a:3']);
    t.q.clear();
    t.finish('x:0');
    await t.flush();
    expect(t.played).toEqual([]);
    expect(t.changes.at(-1)).toEqual([]);
  });
});
