import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONFIG_FILE, createSaver, loadConfig, saveConfig } from '../src/main/config';
import { CONFIG_VERSION, defaultConfig, migrate, normalizeConfig } from '../src/shared/defaults';
import type { Config } from '../src/shared/types';

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'deck-virtual-test-'));
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

function sampleConfig(): Config {
  const c = defaultConfig();
  c.outputDeviceId = 'cabo-virtual-123';
  c.lastFolder = 'C:/Users/ana/Sons';
  c.window = { x: 120, y: 80, width: 1280, height: 840 };
  c.banks[0].name = 'Efeitos';
  c.banks[0].keys[0] = {
    fn: 'audio',
    label: 'Aplausos',
    autoLabel: false,
    color: '#2DD4BF',
    shortcut: 'Ctrl+Alt+1',
    repeatMin: 15,
    repeatId: 'rAplausos',
    options: { source: 'local', path: 'C:/Users/ana/Sons/aplausos.mp3', volume: 0.45, loop: true },
  };
  c.banks[1].keys[14] = { fn: 'openUrl', label: 'Doações', color: '#F472B6', repeatMin: 0, options: { url: 'https://exemplo.com' } };
  c.banks[2].keys[7] = { fn: 'sendKeys', color: '#A78BFA', shortcut: 'Ctrl+Shift+F13', repeatMin: 0, options: { combo: 'Ctrl+Shift+M' } };
  c.repeatPauseShortcut = 'Ctrl+Alt+P';
  return c;
}

describe('configuração padrão', () => {
  it('começa com 3 conjuntos de 15 teclas vazias', () => {
    const c = defaultConfig();
    expect(c.version).toBe(CONFIG_VERSION);
    expect(c.banks.map((b) => b.name)).toEqual(['Conjunto 1', 'Conjunto 2', 'Conjunto 3']);
    for (const b of c.banks) {
      expect(b.keys).toHaveLength(15);
      expect(b.keys.every((k) => k.fn === 'none')).toBe(true);
    }
    expect(new Set(c.banks.map((b) => b.id)).size).toBe(3);
  });
});

describe('salvar e carregar', () => {
  it('sem arquivo: devolve a configuração padrão sem aviso', async () => {
    const r = await loadConfig(dir);
    expect(r.warning).toBeUndefined();
    expect(r.config.banks).toHaveLength(3);
  });

  it('ida e volta mantém tudo igual (volumes, cores, atalhos, janela)', async () => {
    const c = sampleConfig();
    await saveConfig(dir, c);
    const r = await loadConfig(dir);
    expect(r.warning).toBeUndefined();
    expect(r.config).toEqual(c);
  });

  it('escrita atômica: não sobra arquivo temporário', async () => {
    await saveConfig(dir, sampleConfig());
    await saveConfig(dir, defaultConfig());
    const files = await fs.readdir(dir);
    expect(files).toEqual([CONFIG_FILE]);
  });

  it('o debounce grava só a última versão', async () => {
    const saver = createSaver(dir, 20);
    const a = sampleConfig();
    const b = sampleConfig();
    b.banks[0].name = 'Final';
    saver.schedule(a);
    saver.schedule(b);
    await saver.flush();
    const r = await loadConfig(dir);
    expect(r.config.banks[0].name).toBe('Final');
  });
});

describe('arquivo corrompido', () => {
  it('guarda uma cópia, começa do padrão e avisa', async () => {
    await fs.writeFile(path.join(dir, CONFIG_FILE), '{ "version": 1, "banks": [ {"id": ', 'utf8');
    const now = new Date(2026, 11, 1, 9, 5, 7);
    const r = await loadConfig(dir, now);
    expect(r.config).toMatchObject({ outputDeviceId: 'default', lastFolder: null });
    expect(r.config.banks).toHaveLength(3);
    expect(r.warning).toMatch(/danificado/);
    const backup = path.join(dir, 'config.corrompido-2026-12-01_09-05-07.json');
    expect(r.warning).toContain(backup);
    expect(await fs.readFile(backup, 'utf8')).toBe('{ "version": 1, "banks": [ {"id": ');
  });

  it.each([
    ['JSON que não é objeto', '[1,2,3]'],
    ['sem conjuntos', '{"version":1}'],
    ['versão mais nova', '{"version":99,"banks":[]}'],
    ['versão 4 (futura)', '{"version":4,"banks":[]}'],
    ['versão inválida', '{"version":"um","banks":[]}'],
  ])('%s também é tratado como corrompido', async (_name, text) => {
    await fs.writeFile(path.join(dir, CONFIG_FILE), text, 'utf8');
    const r = await loadConfig(dir);
    expect(r.warning).toBeDefined();
    expect(r.config.banks).toHaveLength(3);
  });
});

describe('migrar e normalizar', () => {
  it('migrate aceita a versão atual e o arquivo sem "version"', () => {
    const c = sampleConfig();
    expect(migrate(JSON.parse(JSON.stringify(c)))).toEqual(c);
    const { version: _v, ...semVersao } = JSON.parse(JSON.stringify(c));
    expect(migrate(semVersao).version).toBe(CONFIG_VERSION);
  });

  it('v1 → v2: teclas de áudio antigas recebem source "local"; outras não mudam', () => {
    const v1 = JSON.parse(JSON.stringify(sampleConfig()));
    v1.version = 1;
    delete v1.banks[0].keys[0].options.source;
    const m = migrate(v1);
    expect(m.version).toBe(CONFIG_VERSION);
    expect(m.banks[0].keys[0].options).toEqual({ source: 'local', path: 'C:/Users/ana/Sons/aplausos.mp3', volume: 0.45, loop: true });
    expect(m.banks[1].keys[14].options).toEqual({ url: 'https://exemplo.com' });
  });

  it('v2 → v3: teclas com função recebem repeatMin 0; vazias continuam { fn: "none" }; sem atalho de pausa', () => {
    const v2 = {
      version: 2,
      banks: [{ id: 'b1', name: 'Efeitos', keys: [{ fn: 'audio', label: 'A', options: { source: 'local', path: 'a.mp3' } }, { fn: 'none' }] }],
    };
    const m = migrate(v2);
    expect(m.version).toBe(3);
    expect(m.repeatPauseShortcut).toBeNull();
    expect(m.banks[0].keys[0].repeatMin).toBe(0);
    expect(m.banks[0].keys[0].repeatId).toBeUndefined();
    expect(m.banks[0].keys[1]).toEqual({ fn: 'none' });
  });

  it('repetição: ajusta para 1 a 240, gera id quando falta e recusa ids repetidos', () => {
    const c = normalizeConfig({
      banks: [{
        id: 'b1',
        keys: [
          { fn: 'stopAll', repeatMin: 300 },
          { fn: 'stopAll', repeatMin: 0.2, repeatId: 'r1' },
          { fn: 'stopAll', repeatMin: 5, repeatId: 'r1' },
          { fn: 'stopAll', repeatMin: -3, repeatId: 'r2' },
          { fn: 'stopAll', repeatMin: 'abc' },
        ],
      }],
    });
    const k = c.banks[0].keys;
    expect(k.map((x) => x.repeatMin)).toEqual([240, 1, 5, 0, 0, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(k[0].repeatId).toMatch(/^r/);
    expect(k[1].repeatId).toBe('r1');
    expect(k[2].repeatId).not.toBe('r1');
    expect(k[3].repeatId).toBeUndefined();
  });

  it('atalho de pausa tem prioridade: uma tecla com o mesmo atalho fica sem', () => {
    const c = normalizeConfig({ repeatPauseShortcut: 'Ctrl+Alt+P', banks: [{ id: 'b1', keys: [{ fn: 'stopAll', shortcut: 'Ctrl+Alt+P' }] }] });
    expect(c.repeatPauseShortcut).toBe('Ctrl+Alt+P');
    expect(c.banks[0].keys[0].shortcut).toBeUndefined();
    expect(normalizeConfig({ repeatPauseShortcut: 'Banana', banks: [] }).repeatPauseShortcut).toBeNull();
  });

  it('teclas da Epidemic Sound sobrevivem ao salvar e carregar', async () => {
    const c = sampleConfig();
    c.banks[0].keys[1] = {
      fn: 'audio',
      label: 'aplausos',
      color: '#FFB224',
      repeatMin: 0,
      options: {
        source: 'epidemic',
        epidemic: { id: 'abc123', type: 'soundEffect', title: 'Crowd Applause', mode: 'preview', localPath: null, query: 'aplausos' },
        path: '',
        volume: 0.9,
        loop: false,
      },
    };
    await saveConfig(dir, c);
    expect((await loadConfig(dir)).config).toEqual(c);
  });

  it('completa conjuntos com 15 teclas e corta o excesso', () => {
    const c = normalizeConfig({
      banks: [
        { id: 'a', name: 'Curto', keys: [{ fn: 'audio', options: {} }] },
        { id: 'b', name: 'Longo', keys: Array.from({ length: 20 }, () => ({ fn: 'stopAll' })) },
      ],
    });
    expect(c.banks[0].keys).toHaveLength(15);
    expect(c.banks[0].keys[1]).toEqual({ fn: 'none' });
    expect(c.banks[1].keys).toHaveLength(15);
  });

  it('limita a 8 conjuntos, nomes a 20 e rótulos a 24 caracteres', () => {
    const c = normalizeConfig({
      banks: Array.from({ length: 10 }, (_, i) => ({
        id: `b${i}`,
        name: 'Um nome de conjunto muito comprido',
        keys: [{ fn: 'audio', label: 'Um rótulo que passa de vinte e quatro letras' }],
      })),
    });
    expect(c.banks).toHaveLength(8);
    expect(c.banks[0].name).toHaveLength(20);
    expect(c.banks[0].keys[0].label).toHaveLength(24);
  });

  it('corrige cor inválida, descarta atalho inválido e atalho repetido', () => {
    const c = normalizeConfig({
      banks: [
        {
          id: 'a',
          name: 'A',
          keys: [
            { fn: 'audio', color: '#123456', shortcut: 'Ctrl+Alt+1' },
            { fn: 'audio', color: '#a3e635', shortcut: 'Ctrl+Alt+1' },
            { fn: 'audio', shortcut: 'Banana+1' },
          ],
        },
      ],
    });
    expect(c.banks[0].keys[0]).toMatchObject({ color: '#FFB224', shortcut: 'Ctrl+Alt+1' });
    expect(c.banks[0].keys[1].color).toBe('#A3E635');
    expect(c.banks[0].keys[1].shortcut).toBeUndefined();
    expect(c.banks[0].keys[2].shortcut).toBeUndefined();
  });

  it('gera ids novos para ids repetidos ou inválidos', () => {
    const c = normalizeConfig({ banks: [{ id: 'x', keys: [] }, { id: 'x', keys: [] }, { id: 'tem:dois-pontos', keys: [] }] });
    const ids = c.banks.map((b) => b.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids.every((id) => !id.includes(':'))).toBe(true);
    expect(c.banks[1].name).toBe('Conjunto 2');
  });

  it('lista de conjuntos vazia vira a configuração padrão', () => {
    expect(normalizeConfig({ banks: [] }).banks).toHaveLength(3);
  });

  it('janela: respeita o tamanho mínimo de 900×600', () => {
    const c = normalizeConfig({ banks: [], window: { width: 300, height: 200, x: 10, y: 20 } });
    expect(c.window).toEqual({ width: 900, height: 600, x: 10, y: 20 });
  });
});
