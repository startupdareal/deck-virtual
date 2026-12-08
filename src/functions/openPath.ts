import { MAX_LABEL } from '../shared/types';
import { baseName } from '../shared/paths';
import type { DeckFunction } from './types';

export interface OpenPathOptions {
  path: string;
}

export function notFoundMessage(p: string): string {
  return `Programa ou arquivo não encontrado: ${p}`;
}

export const openPathFunction: DeckFunction<OpenPathOptions> = {
  id: 'openPath',
  name: 'Abrir programa ou arquivo',
  icon: 'app',
  description: 'Abre um programa ou arquivo com o app padrão do sistema.',
  defaultOptions: { path: '' },
  repeatWarning: 'abrir o programa',
  fields: [{ type: 'path', key: 'path', label: 'Programa ou arquivo' }],

  validate(o) {
    return o.path ? null : 'Escolha um programa ou arquivo para esta tecla.';
  },

  async run(key, ctx) {
    const p = key.options!.path;
    const info = (await ctx.host.statPaths([p]))[p];
    if (!info?.exists) throw new Error(notFoundMessage(p));
    await ctx.host.openPath(p);
  },

  async check(key, ctx) {
    const p = key.options?.path;
    if (!p) return null;
    const info = (await ctx.host.statPaths([p]))[p];
    if (info?.exists) return null;
    return {
      short: 'Não encontrado',
      message: notFoundMessage(p),
      action: {
        label: 'Escolher outro',
        async run(c) {
          const picked = await c.host.pickAnyPath();
          return picked ? { path: picked } : undefined;
        },
      },
    };
  },

  suggestLabel(o) {
    if (!o.path) return null;
    return baseName(o.path).replace(/\.(exe|lnk|app|bat|cmd)$/i, '').slice(0, MAX_LABEL);
  },
};
