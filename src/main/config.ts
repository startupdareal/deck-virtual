// Carregar, salvar e recuperar a configuração (RF-46 a RF-50). Não depende do Electron, para poder ser testado.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { BackupInfo, Config, LoadConfigResult } from '../shared/types';
import { defaultConfig, migrate } from '../shared/defaults';

export const CONFIG_FILE = 'config.json';

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

export async function loadConfig(dir: string, now: Date = new Date()): Promise<LoadConfigResult> {
  const file = path.join(dir, CONFIG_FILE);
  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { config: defaultConfig() };
    return {
      config: defaultConfig(),
      warning: `Não foi possível ler a configuração salva (${(e as Error).message}). O app começou com a configuração padrão.`,
    };
  }
  try {
    return { config: migrate(JSON.parse(text.replace(/^﻿/, ''))) };
  } catch {
    const backup = path.join(dir, `config.corrompido-${stamp(now)}.json`);
    let saved = true;
    try {
      await fs.copyFile(file, backup);
    } catch {
      saved = false;
    }
    return {
      config: defaultConfig(),
      warning: saved
        ? `O arquivo de configuração estava danificado. O app começou com a configuração padrão e guardou uma cópia do arquivo antigo em ${backup}.`
        : 'O arquivo de configuração estava danificado. O app começou com a configuração padrão.',
    };
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Escrita atômica: grava num arquivo temporário e renomeia por cima do original. */
export async function saveConfig(dir: string, config: Config): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, CONFIG_FILE);
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(config, null, 2), 'utf8');
  // No Windows, antivírus ou indexadores podem segurar o arquivo por alguns ms.
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(tmp, file);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (attempt >= 5 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw e;
      await sleep(50 * (attempt + 1));
    }
  }
}

// ---------- cópias de segurança (backups/) ----------

export const BACKUP_DIR = 'backups';
export const MAX_BACKUPS = 10;
export const BACKUP_INTERVAL_MS = 10 * 60 * 1000;
const BACKUP_NAME_RE = /^config-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(-\d{3})?(-\d+)?\.json$/;

/** Pasta padrão das cópias: <pasta de dados>/backups. O app pode usar outra (ex.: a pasta do projeto). */
export function defaultBackupDir(dir: string): string {
  return path.join(dir, BACKUP_DIR);
}

async function backupNames(backupDir: string): Promise<string[]> {
  try {
    const names = await fs.readdir(backupDir);
    // O nome tem a data, então a ordem alfabética invertida é da mais nova para a mais antiga.
    return names.filter((n) => BACKUP_NAME_RE.test(n)).sort().reverse();
  } catch {
    return [];
  }
}

/**
 * Copia o config.json atual para backups/config-<data>.json e mantém só as MAX_BACKUPS mais novas.
 * Não copia se o conteúdo for igual ao da cópia mais nova (assim uma configuração vazia repetida não
 * empurra as boas para fora) nem se a cópia mais nova tiver menos de `minIntervalMs`.
 * Devolve o caminho da cópia criada, ou null.
 */
export async function backupConfig(
  dir: string,
  now: Date = new Date(),
  opts: { minIntervalMs?: number; backupDir?: string } = {},
): Promise<string | null> {
  let text: string;
  try {
    text = await fs.readFile(path.join(dir, CONFIG_FILE), 'utf8');
  } catch {
    return null;
  }
  const backups = opts.backupDir ?? defaultBackupDir(dir);
  const names = await backupNames(backups);
  if (names.length) {
    const newest = path.join(backups, names[0]);
    try {
      if ((await fs.readFile(newest, 'utf8')) === text) return null;
      if (opts.minIntervalMs && now.getTime() - (await fs.stat(newest)).mtimeMs < opts.minIntervalMs) return null;
    } catch {
      /* cópia ilegível: segue e cria uma nova */
    }
  }
  await fs.mkdir(backups, { recursive: true });
  const base = `config-${stamp(now)}-${String(now.getMilliseconds()).padStart(3, '0')}`;
  let target = path.join(backups, `${base}.json`);
  for (let n = 2; await fs.stat(target).then(() => true, () => false); n++) target = path.join(backups, `${base}-${n}.json`);
  await fs.writeFile(target, text, 'utf8');
  for (const old of (await backupNames(backups)).slice(MAX_BACKUPS)) {
    await fs.rm(path.join(backups, old), { force: true }).catch(() => {});
  }
  return target;
}

export async function listBackups(dir: string, backupDir: string = defaultBackupDir(dir)): Promise<BackupInfo[]> {
  const out: BackupInfo[] = [];
  for (const name of await backupNames(backupDir)) {
    const full = path.join(backupDir, name);
    try {
      const st = await fs.stat(full);
      let banks = 0;
      let keys = 0;
      try {
        const cfg = migrate(JSON.parse(await fs.readFile(full, 'utf8')));
        banks = cfg.banks.length;
        keys = cfg.banks.reduce((n, b) => n + b.keys.filter((k) => k.fn !== 'none').length, 0);
      } catch {
        /* cópia danificada: aparece com 0 teclas e falha ao restaurar */
      }
      out.push({ name, date: st.mtime.toISOString(), banks, keys });
    } catch {
      /* sumiu entre o readdir e o stat */
    }
  }
  return out;
}

export async function readBackup(dir: string, name: string, backupDir: string = defaultBackupDir(dir)): Promise<Config> {
  if (typeof name !== 'string' || !BACKUP_NAME_RE.test(name)) throw new Error('Cópia de segurança inválida.');
  let text: string;
  try {
    text = await fs.readFile(path.join(backupDir, name), 'utf8');
  } catch {
    throw new Error('Essa cópia de segurança não existe mais.');
  }
  try {
    return migrate(JSON.parse(text.replace(/^﻿/, '')));
  } catch {
    throw new Error('Essa cópia de segurança está danificada e não pode ser restaurada.');
  }
}

export interface Saver {
  schedule(config: Config): void;
  flush(): Promise<void>;
}

/** Agrupa salvamentos seguidos (debounce) e garante que só uma escrita aconteça por vez. */
export function createSaver(
  dir: string,
  delayMs = 300,
  onError: (e: unknown) => void = (e) => console.error('Falha ao salvar a configuração:', e),
  backupDir: string = defaultBackupDir(dir),
): Saver {
  let pending: Config | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();

  const writePending = () => {
    timer = null;
    const cfg = pending;
    pending = null;
    if (!cfg) return chain;
    chain = chain
      // Antes de sobrescrever, guarda uma cópia do arquivo atual (no máximo uma a cada 10 minutos).
      .then(() => backupConfig(dir, new Date(), { minIntervalMs: BACKUP_INTERVAL_MS, backupDir }).catch(() => null))
      .then(() => saveConfig(dir, cfg))
      .catch(onError);
    return chain;
  };

  return {
    schedule(config) {
      pending = config;
      if (timer) clearTimeout(timer);
      timer = setTimeout(writePending, delayMs);
    },
    flush() {
      if (timer) clearTimeout(timer);
      return writePending();
    },
  };
}
