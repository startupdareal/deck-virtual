import { DEFAULT_VOLUME } from '../shared/types';
import { isAudioFileName } from '../shared/paths';
import type { DeckFunction } from './types';
import { NOT_AUDIO_MESSAGE, validVolume } from './audio';

export interface PlaylistOptions {
  items: string[];
  volume: number;
  shuffle: boolean;
  repeat: boolean;
}

export const playlistFunction: DeckFunction<PlaylistOptions> = {
  id: 'playlist',
  name: 'Playlist',
  icon: 'playlist',
  description: 'Toca uma lista de arquivos em sequência. Aperte de novo para parar tudo.',
  defaultOptions: { items: [], volume: DEFAULT_VOLUME, shuffle: false, repeat: false },
  fields: [
    { type: 'playlist', key: 'items', label: 'Músicas da playlist' },
    { type: 'volume', key: 'volume', label: 'Volume' },
    { type: 'checkbox', key: 'shuffle', label: 'Aleatório' },
    { type: 'checkbox', key: 'repeat', label: 'Repetir lista' },
  ],

  validate(o) {
    if (!Array.isArray(o.items) || o.items.length === 0) return 'Adicione pelo menos um arquivo à playlist.';
    if (o.items.some((p) => typeof p !== 'string' || !isAudioFileName(p))) return NOT_AUDIO_MESSAGE;
    if (!validVolume(o.volume)) return 'O volume precisa ficar entre 0 e 100%.';
    return null;
  },

  async run(key, ctx) {
    const o = key.options!;
    const info = await ctx.host.statPaths(o.items);
    const existing = o.items.filter((p) => info[p]?.exists);
    if (existing.length === 0) {
      throw new Error('Nenhum arquivo da playlist foi encontrado. Eles podem ter sido movidos ou apagados.');
    }
    await ctx.audio.start(ctx.keyId, existing, { volume: o.volume, loop: !!o.repeat, shuffle: !!o.shuffle });
  },

  stop(_key, ctx) {
    ctx.audio.stop(ctx.keyId);
  },

  isActive(_key, ctx) {
    return ctx.audio.isActive(ctx.keyId);
  },

  async check(key, ctx) {
    const items = key.options?.items ?? [];
    if (!items.length) return null;
    const info = await ctx.host.statPaths(items);
    const missing = items.filter((p) => !info[p]?.exists);
    if (!missing.length) return null;
    const plural = missing.length > 1;
    return {
      short: plural ? `${missing.length} arquivos não encontrados` : 'Arquivo não encontrado',
      message: `Arquivo${plural ? 's' : ''} não encontrado${plural ? 's' : ''}: ${missing.join(', ')}`,
      action: {
        label: 'Remover arquivos ausentes',
        async run() {
          return { items: items.filter((p) => !missing.includes(p)) };
        },
      },
    };
  },
};
