import type { DeckFunction } from './types';

export const stopAllFunction: DeckFunction<Record<string, never>> = {
  id: 'stopAll',
  name: 'Parar todos os sons',
  icon: 'octagon',
  description: 'Faz o mesmo que o botão Parar tudo, mas pode ter atalho global.',
  defaultOptions: {},
  fields: [],

  validate() {
    return null;
  },

  async run(_key, ctx) {
    // No app, faz o mesmo que o botão Parar tudo: para os sons e pausa as repetições.
    if (ctx.stopEverything) ctx.stopEverything();
    else ctx.audio.stopAll();
  },

  // Repetir esta tecla pausaria as próprias repetições no primeiro disparo.
  noRepeat: 'Indisponível para Parar todos os sons.',

  suggestLabel() {
    return 'Parar tudo';
  },
};
