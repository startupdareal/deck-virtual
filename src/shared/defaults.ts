// Configuração padrão e normalização (garante que o formato salvo esteja sempre consistente).
import {
  Bank, COLORS, Config, DEFAULT_COLOR, KEYS_PER_BANK, KeyConfig, MAX_BANKS, MAX_BANK_NAME, MAX_LABEL, MAX_REPEAT_MIN,
  WindowState,
} from './types';
import { isValidCombo } from './accelerator';

/**
 * v2: teclas de áudio ganham `source` ("local" ou "epidemic") — PRD 0002.
 * v3: teclas ganham `repeatMin` e a configuração ganha `repeatPauseShortcut` — PRD 0003.
 */
export const CONFIG_VERSION = 3;
const BANK_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const REPEAT_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const COLOR_SET = new Set<string>(COLORS.map((c) => c.hex));

export function newBankId(): string {
  return 'b' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

/** Um id novo reinicia a contagem da repetição no agendador. */
export function newRepeatId(): string {
  return 'r' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

/** Inteiro de 1 a 240; valores fora da faixa vão para o limite mais próximo (PRD 0003, RF-3). 0 = desligado. */
export function clampRepeatMin(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_REPEAT_MIN, Math.max(1, Math.round(n)));
}

export function emptyKey(): KeyConfig {
  return { fn: 'none' };
}

export function makeBank(name: string): Bank {
  return { id: newBankId(), name, keys: Array.from({ length: KEYS_PER_BANK }, emptyKey) };
}

export function defaultWindow(): WindowState {
  return { width: 1280, height: 840 };
}

export function defaultConfig(): Config {
  return {
    version: CONFIG_VERSION,
    outputDeviceId: 'default',
    lastFolder: null,
    shortcutsPaused: false,
    alwaysOnTop: false,
    repeatPauseShortcut: null,
    window: defaultWindow(),
    banks: [1, 2, 3].map((n) => makeBank(`Conjunto ${n}`)),
  };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function finite(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined;
}

export function normalizeKey(raw: unknown, usedShortcuts?: Set<string>): KeyConfig {
  if (!isObj(raw) || typeof raw.fn !== 'string' || !raw.fn || raw.fn === 'none') return emptyKey();
  const key: KeyConfig = { fn: raw.fn };
  if (typeof raw.label === 'string' && raw.label) key.label = raw.label.slice(0, MAX_LABEL);
  if (typeof raw.autoLabel === 'boolean') key.autoLabel = raw.autoLabel;
  const color = typeof raw.color === 'string' ? raw.color.toUpperCase() : '';
  key.color = COLOR_SET.has(color) ? color : DEFAULT_COLOR;
  if (isValidCombo(raw.shortcut) && !usedShortcuts?.has(raw.shortcut)) {
    key.shortcut = raw.shortcut;
    usedShortcuts?.add(raw.shortcut);
  }
  key.repeatMin = clampRepeatMin(raw.repeatMin);
  if (key.repeatMin > 0) {
    key.repeatId = typeof raw.repeatId === 'string' && REPEAT_ID_RE.test(raw.repeatId) ? raw.repeatId : newRepeatId();
  }
  if (isObj(raw.options)) key.options = JSON.parse(JSON.stringify(raw.options));
  return key;
}

function normalizeWindow(raw: unknown): WindowState {
  const def = defaultWindow();
  if (!isObj(raw)) return def;
  const w: WindowState = {
    width: Math.max(900, finite(raw.width) ?? def.width),
    height: Math.max(600, finite(raw.height) ?? def.height),
  };
  const x = finite(raw.x);
  const y = finite(raw.y);
  if (x !== undefined && y !== undefined) {
    w.x = x;
    w.y = y;
  }
  if (raw.maximized === true) w.maximized = true;
  return w;
}

/** Corrige e completa uma configuração. Cada conjunto termina com exatamente 15 teclas. */
export function normalizeConfig(raw: Record<string, unknown>): Config {
  const banksRaw = Array.isArray(raw.banks) ? raw.banks.slice(0, MAX_BANKS) : [];
  const seenIds = new Set<string>();
  const usedShortcuts = new Set<string>();
  // O atalho de pausar repetições vem primeiro: se uma tecla tiver o mesmo, a tecla fica sem.
  const repeatPauseShortcut = isValidCombo(raw.repeatPauseShortcut) ? raw.repeatPauseShortcut : null;
  if (repeatPauseShortcut) usedShortcuts.add(repeatPauseShortcut);
  const seenRepeatIds = new Set<string>();
  const banks: Bank[] = banksRaw.map((b, i) => {
    const o = isObj(b) ? b : {};
    let id = typeof o.id === 'string' && BANK_ID_RE.test(o.id) ? o.id : newBankId();
    while (seenIds.has(id)) id = newBankId();
    seenIds.add(id);
    const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, MAX_BANK_NAME) : `Conjunto ${i + 1}`;
    const keysRaw = Array.isArray(o.keys) ? o.keys : [];
    const keys = Array.from({ length: KEYS_PER_BANK }, (_, k) => {
      const key = normalizeKey(keysRaw[k], usedShortcuts);
      // Cada contagem tem id próprio (ex.: arquivo editado à mão com ids repetidos).
      if (key.repeatId) {
        while (seenRepeatIds.has(key.repeatId)) key.repeatId = newRepeatId();
        seenRepeatIds.add(key.repeatId);
      }
      return key;
    });
    return { id, name, keys };
  });

  return {
    version: CONFIG_VERSION,
    outputDeviceId: typeof raw.outputDeviceId === 'string' && raw.outputDeviceId ? raw.outputDeviceId : 'default',
    lastFolder: typeof raw.lastFolder === 'string' && raw.lastFolder ? raw.lastFolder : null,
    shortcutsPaused: raw.shortcutsPaused === true,
    alwaysOnTop: raw.alwaysOnTop === true,
    repeatPauseShortcut,
    window: normalizeWindow(raw.window),
    banks: banks.length ? banks : defaultConfig().banks,
  };
}

export class ConfigFormatError extends Error {}

/**
 * Converte qualquer versão salva para a versão atual.
 * Na v1 não há o que converter; novas versões adicionam passos aqui (ex.: if (v < 2) data = v1ParaV2(data)).
 */
export function migrate(raw: unknown): Config {
  if (!isObj(raw)) throw new ConfigFormatError('O arquivo não contém uma configuração válida.');
  const version = raw.version === undefined ? 1 : raw.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new ConfigFormatError('Versão da configuração inválida.');
  }
  if (version > CONFIG_VERSION) {
    throw new ConfigFormatError('Essa configuração foi criada por uma versão mais nova do Deck Virtual.');
  }
  if (!Array.isArray(raw.banks)) throw new ConfigFormatError('A configuração não tem conjuntos de teclas.');
  let data: Record<string, unknown> = { ...raw };
  if (version < 2) data = v1ToV2(data);
  if (version < 3) data = v2ToV3(data);
  // Passos de migração futuros entram aqui, em ordem.
  return normalizeConfig(data);
}

/** v2 → v3: teclas com função recebem repeatMin: 0; a configuração recebe repeatPauseShortcut: null. */
export function v2ToV3(data: Record<string, unknown>): Record<string, unknown> {
  const banks = (data.banks as unknown[]).map((b) => {
    if (!isObj(b) || !Array.isArray(b.keys)) return b;
    return {
      ...b,
      keys: b.keys.map((k) => (isObj(k) && k.fn !== 'none' && k.repeatMin === undefined ? { ...k, repeatMin: 0 } : k)),
    };
  });
  return { ...data, banks, repeatPauseShortcut: data.repeatPauseShortcut ?? null, version: 3 };
}

/** v1 → v2: toda tecla "Tocar áudio" antiga passa a ter source: "local". */
export function v1ToV2(data: Record<string, unknown>): Record<string, unknown> {
  const banks = (data.banks as unknown[]).map((b) => {
    if (!isObj(b) || !Array.isArray(b.keys)) return b;
    return {
      ...b,
      keys: b.keys.map((k) => {
        if (!isObj(k) || k.fn !== 'audio') return k;
        const options = isObj(k.options) ? k.options : {};
        return { ...k, options: { ...options, source: typeof options.source === 'string' ? options.source : 'local' } };
      }),
    };
  });
  return { ...data, banks, version: 2 };
}
