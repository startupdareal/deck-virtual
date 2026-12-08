import { MAX_LABEL } from '../shared/types';
import { INVALID_URL_MESSAGE, isHttpUrl } from '../shared/url';
import type { DeckFunction } from './types';

export interface OpenUrlOptions {
  url: string;
}

export const openUrlFunction: DeckFunction<OpenUrlOptions> = {
  id: 'openUrl',
  name: 'Abrir site',
  icon: 'globe',
  description: 'Abre um endereço no navegador padrão.',
  defaultOptions: { url: '' },
  repeatWarning: 'abrir uma aba',
  fields: [{ type: 'url', key: 'url', label: 'Endereço (URL)', help: 'Ex.: https://minhapagina.com/doar' }],

  validate(o) {
    return isHttpUrl(o.url) ? null : INVALID_URL_MESSAGE;
  },

  async run(key, ctx) {
    await ctx.host.openUrl(key.options!.url.trim());
  },

  suggestLabel(o) {
    if (!isHttpUrl(o.url)) return null;
    return new URL(o.url.trim()).hostname.replace(/^www\./, '').slice(0, MAX_LABEL);
  },
};
