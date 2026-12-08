// Leitura de pastas e verificação de arquivos. Não depende do Electron.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { AudioFileEntry, FolderListing, PathInfo } from '../shared/types';
import { isAudioFileName } from '../shared/paths';
import { naturalCompare } from '../shared/naturalSort';

const MAX_FILES = 5000;
const MAX_DEPTH = 12;

/** Lista todos os .mp3 e .wav da pasta e subpastas, em ordem natural de caminho (RF-17). */
export async function listAudioFiles(folder: string): Promise<FolderListing> {
  let st;
  try {
    st = await fs.stat(folder);
  } catch {
    throw new Error(`Pasta não encontrada: ${folder}`);
  }
  if (!st.isDirectory()) throw new Error(`Isso não é uma pasta: ${folder}`);

  const found: (AudioFileEntry & { rel: string })[] = [];
  let truncated = false;

  async function walk(dir: string, depth: number): Promise<void> {
    if (truncated || depth > MAX_DEPTH) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return; // subpasta sem permissão: ignora e segue
    }
    for (const ent of entries) {
      if (truncated) return;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        await walk(full, depth + 1);
      } else if ((ent.isFile() || ent.isSymbolicLink()) && isAudioFileName(ent.name)) {
        let size = 0;
        try {
          const s = await fs.stat(full);
          if (!s.isFile()) continue;
          size = s.size;
        } catch {
          continue;
        }
        const rel = path.relative(folder, full).split(path.sep).join('/');
        const sub = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
        found.push({
          path: full,
          name: ent.name,
          ext: /\.wav$/i.test(ent.name) ? 'WAV' : 'MP3',
          sub,
          size,
          rel,
        });
        if (found.length >= MAX_FILES) truncated = true;
      }
    }
  }

  await walk(folder, 0);
  found.sort((a, b) => naturalCompare(a.rel, b.rel));
  const files: AudioFileEntry[] = found.map(({ rel: _rel, ...f }) => f);
  return truncated ? { folder, files, truncated } : { folder, files };
}

export async function statPaths(paths: string[]): Promise<Record<string, PathInfo>> {
  const out: Record<string, PathInfo> = {};
  await Promise.all(
    paths.slice(0, 1000).map(async (p) => {
      if (typeof p !== 'string' || !p) return;
      try {
        const s = await fs.stat(p);
        out[p] = { exists: true, isFile: s.isFile(), size: s.size };
      } catch {
        out[p] = { exists: false, isFile: false, size: 0 };
      }
    }),
  );
  return out;
}
