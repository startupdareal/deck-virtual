// Atalhos de teclado no formato de acelerador do Electron ("Ctrl+Shift+M").
// Usado para atalhos globais (RF-41) e para a função "Enviar atalho de teclado" (RF-36).

export const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Super', 'Cmd'] as const;
export type Modifier = (typeof MODIFIERS)[number];

const CODE_MAP: Record<string, string> = {
  Space: 'Space',
  Enter: 'Return',
  NumpadEnter: 'Return',
  Escape: 'Escape',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Minus: '-',
  Equal: '=',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Backquote: '`',
};

const MODIFIER_CODES = new Set([
  'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight',
  'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight', 'CapsLock', 'AltGraph',
]);

const VALID_KEYS = new Set<string>([
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split(''),
  ...Array.from({ length: 24 }, (_, i) => `F${i + 1}`),
  ...Array.from({ length: 10 }, (_, i) => `num${i}`),
  ...Object.values(CODE_MAP),
]);

export function isFunctionKey(key: string): boolean {
  return /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
}

export function keyFromCode(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (isFunctionKey(code)) return code;
  if (/^Numpad[0-9]$/.test(code)) return 'num' + code.slice(6);
  return CODE_MAP[code] ?? null;
}

export interface KeyEventLike {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

export interface ComboResult {
  combo?: string;
  /** Só modificadores apertados até agora: continue esperando. */
  pending?: boolean;
  error?: string;
}

export function comboFromEvent(
  e: KeyEventLike,
  platform: string,
  opts: { requireModifier: boolean },
): ComboResult {
  if (MODIFIER_CODES.has(e.code)) return { pending: true };
  const key = keyFromCode(e.code);
  if (!key) return { error: 'Essa tecla não pode ser usada em atalhos. Tente outra combinação.' };
  const mods: string[] = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push(platform === 'darwin' ? 'Cmd' : 'Super');
  if (opts.requireModifier && mods.length === 0 && !isFunctionKey(key)) {
    return { error: 'Use pelo menos uma tecla modificadora (Ctrl, Alt ou Shift) ou uma tecla F1–F24.' };
  }
  return { combo: [...mods, key].join('+') };
}

export function parseCombo(combo: string): { mods: Modifier[]; key: string } | null {
  if (typeof combo !== 'string' || !combo) return null;
  // A tecla pode ser "+"? Não geramos "+", então dividir por "+" é seguro.
  const parts = combo.split('+');
  const key = parts.pop()!;
  if (!VALID_KEYS.has(key)) return null;
  const mods: Modifier[] = [];
  for (const p of parts) {
    if (!(MODIFIERS as readonly string[]).includes(p)) return null;
    if (mods.includes(p as Modifier)) return null;
    mods.push(p as Modifier);
  }
  return { mods, key };
}

export function isValidCombo(combo: unknown): combo is string {
  return typeof combo === 'string' && parseCombo(combo) !== null;
}

export function displayCombo(combo: string, platform: string): string {
  const parsed = parseCombo(combo);
  if (!parsed) return combo;
  const modName = (m: Modifier) => {
    if (m === 'Super') return platform === 'darwin' ? 'Cmd' : 'Win';
    if (m === 'Alt' && platform === 'darwin') return 'Option';
    return m;
  };
  const keyName =
    parsed.key === 'Return' ? 'Enter'
      : parsed.key === 'Escape' ? 'Esc'
        : parsed.key.startsWith('num') ? 'Num ' + parsed.key.slice(3)
          : parsed.key;
  return [...parsed.mods.map(modName), keyName].join('+');
}
