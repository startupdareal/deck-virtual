import { MAX_LABEL } from '../shared/types';
import { displayCombo, isValidCombo } from '../shared/accelerator';
import type { DeckFunction, KeyIssue } from './types';

export interface SendKeysOptions {
  combo: string;
}

export const NO_ACCESSIBILITY_MESSAGE =
  'O Deck Virtual precisa da permissão de Acessibilidade do macOS para enviar atalhos. Abra as permissões e ative o app.';

export const sendKeysFunction: DeckFunction<SendKeysOptions> = {
  id: 'sendKeys',
  name: 'Enviar atalho de teclado',
  icon: 'keyboard',
  description: 'Envia uma combinação de teclas para o programa que estiver em foco.',
  defaultOptions: { combo: '' },
  repeatWarning: 'enviar o atalho para o programa em foco',
  fields: [
    {
      type: 'keyCombo',
      key: 'combo',
      label: 'Atalho a enviar',
      help: 'Use o atalho global desta tecla para enviar a combinação ao jogo ou ao OBS em foco.',
    },
  ],

  validate(o) {
    if (!o.combo) return 'Grave o atalho que esta tecla deve enviar.';
    return isValidCombo(o.combo) ? null : 'Atalho inválido. Grave o atalho de novo.';
  },

  async run(key, ctx) {
    if (ctx.platform === 'darwin' && !(await ctx.host.isAccessibilityTrusted())) {
      throw new Error(NO_ACCESSIBILITY_MESSAGE);
    }
    await ctx.host.sendKeys(key.options!.combo);
  },

  async check(_key, ctx): Promise<KeyIssue | null> {
    if (ctx.platform !== 'darwin') return null;
    if (await ctx.host.isAccessibilityTrusted()) return null;
    return {
      short: 'Sem permissão',
      message: NO_ACCESSIBILITY_MESSAGE,
      action: {
        label: 'Abrir permissões de Acessibilidade',
        async run(c) {
          await c.host.openAccessibilitySettings();
        },
      },
    };
  },

  suggestLabel(o) {
    // A plataforma não está disponível aqui; o formato neutro serve de rótulo.
    return isValidCombo(o.combo) ? displayCombo(o.combo, 'win32').slice(0, MAX_LABEL) : null;
  },
};
