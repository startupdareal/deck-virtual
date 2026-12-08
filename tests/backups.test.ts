import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BACKUP_DIR, BACKUP_INTERVAL_MS, backupConfig, createSaver, listBackups, MAX_BACKUPS, readBackup, saveConfig,
} from '../src/main/config';
import { defaultConfig } from '../src/shared/defaults';
import type { Config } from '../src/shared/types';

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'deck-backups-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const withLabel = (label: string, keys = 1): Config => {
  const c = defaultConfig();
  for (let i = 0; i < keys; i++) c.banks[0].keys[i] = { fn: 'stopAll', label, color: '#FFB224', options: {} };
  return c;
};
const at = (min: number) => new Date(2026, 11, 2, 14, min, 0);
const names = async () => (await fs.readdir(path.join(dir, BACKUP_DIR))).sort();

describe('cópias de segurança', () => {
  it('sem config.json não faz nada', async () => {
    expect(await backupConfig(dir)).toBeNull();
    expect(await listBackups(dir)).toEqual([]);
  });

  it('copia o arquivo atual para backups/ com a data no nome', async () => {
    await saveConfig(dir, withLabel('A'));
    const p = await backupConfig(dir, at(1));
    expect(path.basename(p!)).toMatch(/^config-2026-12-02_14-01-00-000\.json$/);
    expect(await fs.readFile(p!, 'utf8')).toBe(await fs.readFile(path.join(dir, 'config.json'), 'utf8'));
  });

  it('não repete uma cópia igual à mais nova', async () => {
    await saveConfig(dir, withLabel('A'));
    await backupConfig(dir, at(1));
    expect(await backupConfig(dir, at(2))).toBeNull();
    await saveConfig(dir, withLabel('B'));
    expect(await backupConfig(dir, at(3))).not.toBeNull();
    expect(await names()).toHaveLength(2);
  });

  it('respeita o intervalo mínimo entre cópias', async () => {
    await saveConfig(dir, withLabel('A'));
    await backupConfig(dir, at(1));
    await saveConfig(dir, withLabel('B'));
    // A cópia mais nova acabou de ser escrita (mtime = agora): dentro do intervalo, não copia.
    expect(await backupConfig(dir, new Date(), { minIntervalMs: BACKUP_INTERVAL_MS })).toBeNull();
    expect(await backupConfig(dir, new Date(Date.now() + BACKUP_INTERVAL_MS + 1000), { minIntervalMs: BACKUP_INTERVAL_MS })).not.toBeNull();
  });

  it(`mantém só as ${MAX_BACKUPS} mais novas`, async () => {
    for (let i = 0; i < MAX_BACKUPS + 4; i++) {
      await saveConfig(dir, withLabel(`v${i}`));
      await backupConfig(dir, at(i));
    }
    const list = await names();
    expect(list).toHaveLength(MAX_BACKUPS);
    expect(list[0]).toContain('14-04-00');
    expect(list.at(-1)).toContain(`14-${String(MAX_BACKUPS + 3).padStart(2, '0')}-00`);
  });

  it('lista da mais nova para a mais antiga, com conjuntos e teclas, e restaura', async () => {
    await saveConfig(dir, withLabel('antiga', 2));
    await backupConfig(dir, at(1));
    await saveConfig(dir, withLabel('nova', 5));
    await backupConfig(dir, at(2));
    const list = await listBackups(dir);
    expect(list.map((b) => [b.banks, b.keys])).toEqual([[3, 5], [3, 2]]);
    const restored = await readBackup(dir, list[1].name);
    expect(restored.banks[0].keys[0].label).toBe('antiga');
  });

  it('recusa nomes inválidos (sem sair da pasta) e cópias danificadas', async () => {
    await expect(readBackup(dir, '../config.json')).rejects.toThrow('inválida');
    await expect(readBackup(dir, 'config-2026-12-02_14-01-00-000.json')).rejects.toThrow('não existe mais');
    await fs.mkdir(path.join(dir, BACKUP_DIR), { recursive: true });
    await fs.writeFile(path.join(dir, BACKUP_DIR, 'config-2026-12-02_14-01-00-000.json'), '{quebrado');
    await expect(readBackup(dir, 'config-2026-12-02_14-01-00-000.json')).rejects.toThrow('danificada');
    expect((await listBackups(dir))[0]).toMatchObject({ banks: 0, keys: 0 });
  });

  it('aceita outra pasta para as cópias (ex.: a pasta do projeto)', async () => {
    const other = path.join(dir, 'projeto', 'backups');
    await saveConfig(dir, withLabel('A'));
    const saver = createSaver(dir, 5, undefined, other);
    await backupConfig(dir, at(1), { backupDir: other });
    saver.schedule(withLabel('B'));
    await saver.flush();
    const list = await listBackups(dir, other);
    expect(list).toHaveLength(1);
    expect((await readBackup(dir, list[0].name, other)).banks[0].keys[0].label).toBe('A');
    expect(await listBackups(dir)).toEqual([]);
  });

  it('o salvamento automático guarda o estado anterior antes de sobrescrever', async () => {
    await saveConfig(dir, withLabel('antes'));
    const saver = createSaver(dir, 5);
    saver.schedule(withLabel('depois'));
    await saver.flush();
    const [b] = await listBackups(dir);
    expect((await readBackup(dir, b.name)).banks[0].keys[0].label).toBe('antes');
    expect(JSON.parse(await fs.readFile(path.join(dir, 'config.json'), 'utf8')).banks[0].keys[0].label).toBe('depois');
    // Logo em seguida, dentro do intervalo de 10 minutos, não cria outra cópia.
    saver.schedule(withLabel('de novo'));
    await saver.flush();
    expect(await names()).toHaveLength(1);
  });
});
