import { describe, expect, it } from 'vitest';
import { comboFromEvent, displayCombo, isValidCombo, keyFromCode, parseCombo } from '../src/shared/accelerator';

const ev = (code: string, mods: Partial<{ ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }> = {}) => ({
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

describe('gravar atalho a partir do teclado', () => {
  it('monta a combinação na ordem Ctrl, Alt, Shift', () => {
    expect(comboFromEvent(ev('Digit1', { ctrlKey: true, altKey: true }), 'win32', { requireModifier: true })).toEqual({
      combo: 'Ctrl+Alt+1',
    });
    expect(comboFromEvent(ev('KeyM', { shiftKey: true, ctrlKey: true }), 'win32', { requireModifier: true }).combo).toBe('Ctrl+Shift+M');
  });

  it('tecla Win/Cmd depende do sistema', () => {
    expect(comboFromEvent(ev('KeyK', { metaKey: true }), 'win32', { requireModifier: true }).combo).toBe('Super+K');
    expect(comboFromEvent(ev('KeyK', { metaKey: true }), 'darwin', { requireModifier: true }).combo).toBe('Cmd+K');
  });

  it('só modificadores: continua esperando', () => {
    expect(comboFromEvent(ev('ControlLeft', { ctrlKey: true }), 'win32', { requireModifier: true })).toEqual({ pending: true });
  });

  it('atalho global sem modificador é recusado, exceto teclas F', () => {
    expect(comboFromEvent(ev('KeyA'), 'win32', { requireModifier: true }).error).toMatch(/modificadora/);
    expect(comboFromEvent(ev('F13'), 'win32', { requireModifier: true }).combo).toBe('F13');
    expect(comboFromEvent(ev('KeyA'), 'win32', { requireModifier: false }).combo).toBe('A');
  });

  it('teclas especiais e numpad', () => {
    expect(keyFromCode('ArrowUp')).toBe('Up');
    expect(keyFromCode('Enter')).toBe('Return');
    expect(keyFromCode('Numpad7')).toBe('num7');
    expect(keyFromCode('IntlBackslash')).toBeNull();
    expect(comboFromEvent(ev('IntlBackslash', { ctrlKey: true }), 'win32', { requireModifier: true }).error).toBeDefined();
  });
});

describe('validar e exibir atalhos', () => {
  it('parseCombo', () => {
    expect(parseCombo('Ctrl+Alt+1')).toEqual({ mods: ['Ctrl', 'Alt'], key: '1' });
    expect(parseCombo('F5')).toEqual({ mods: [], key: 'F5' });
    expect(parseCombo('Ctrl+Ctrl+1')).toBeNull();
    expect(parseCombo('Hyper+1')).toBeNull();
    expect(parseCombo('Ctrl+')).toBeNull();
    expect(isValidCombo('Ctrl+Shift+M')).toBe(true);
    expect(isValidCombo(42)).toBe(false);
  });

  it('displayCombo usa nomes amigáveis', () => {
    expect(displayCombo('Super+Return', 'win32')).toBe('Win+Enter');
    expect(displayCombo('Alt+Cmd+num1', 'darwin')).toBe('Option+Cmd+Num 1');
    expect(displayCombo('Ctrl+Escape', 'win32')).toBe('Ctrl+Esc');
  });
});
