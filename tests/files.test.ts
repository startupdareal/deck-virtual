import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listAudioFiles, statPaths } from '../src/main/files';

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'deck-virtual-files-'));
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

async function touch(rel: string, bytes = 10) {
  const full = path.join(dir, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, Buffer.alloc(bytes));
}

describe('listar pasta de áudio', () => {
  it('pasta com 200 arquivos misturados: só áudio, em ordem natural', async () => {
    const exts = ['mp3', 'MP3', 'wav', 'jpg', 'txt'];
    for (let i = 1; i <= 200; i++) await touch(`som${i}.${exts[i % 5]}`);
    const r = await listAudioFiles(dir);
    expect(r.files).toHaveLength(120);
    expect(r.files.every((f) => /\.(mp3|wav)$/i.test(f.name))).toBe(true);
    const nums = r.files.map((f) => Number(/som(\d+)/.exec(f.name)![1]));
    expect(nums).toEqual([...nums].sort((a, b) => a - b));
    expect(r.files[0].name).toBe('som1.MP3');
    expect(r.files.findIndex((f) => f.name === 'som2.wav')).toBeLessThan(r.files.findIndex((f) => f.name === 'som10.mp3'));
  });

  it('inclui subpastas e informa subpasta, extensão e tamanho', async () => {
    await touch('raiz.wav', 2 * 1048576);
    await touch('Vinhetas/Abertura/intro.Mp3', 1234);
    await touch('Vinhetas/notas.txt');
    const r = await listAudioFiles(dir);
    expect(r.files.map((f) => f.name)).toEqual(['raiz.wav', 'intro.Mp3']);
    expect(r.files[0]).toMatchObject({ ext: 'WAV', sub: '', size: 2 * 1048576 });
    expect(r.files[1]).toMatchObject({ ext: 'MP3', sub: 'Vinhetas/Abertura', size: 1234 });
    expect(path.isAbsolute(r.files[1].path)).toBe(true);
  });

  it('pasta sem áudio devolve lista vazia', async () => {
    await touch('foto.png');
    expect((await listAudioFiles(dir)).files).toEqual([]);
  });

  it('pasta inexistente gera erro claro', async () => {
    await expect(listAudioFiles(path.join(dir, 'nao-existe'))).rejects.toThrow(/Pasta não encontrada/);
  });
});

describe('verificar caminhos', () => {
  it('informa o que existe', async () => {
    await touch('a.mp3', 5);
    const a = path.join(dir, 'a.mp3');
    const b = path.join(dir, 'b.mp3');
    const r = await statPaths([a, b]);
    expect(r[a]).toEqual({ exists: true, isFile: true, size: 5 });
    expect(r[b].exists).toBe(false);
  });
});
