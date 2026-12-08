import { DEFAULT_VOLUME, MAX_LABEL, PRELOAD_MAX_BYTES } from '../shared/types';
import { baseName, dirName, isAudioFileName, stripExt } from '../shared/paths';
import { EPIDEMIC_MESSAGES, EpidemicRef, epidemicMediaRef } from '../shared/epidemic';
import { DeckFunction, KeyIssue, KeyRunError, RunContext } from './types';

export interface AudioOptions {
  /** "local" (padrão): arquivo no computador. "epidemic": faixa da Epidemic Sound (PRD 0002). */
  source: 'local' | 'epidemic';
  path: string;
  epidemic: EpidemicRef | null;
  volume: number;
  loop: boolean;
}

export const NOT_AUDIO_MESSAGE = 'Escolha um arquivo .mp3 ou .wav.';

export function validVolume(v: unknown): boolean {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
}

function isOnline(o: Partial<AudioOptions> | undefined): o is AudioOptions & { epidemic: EpidemicRef } {
  return !!o && o.source === 'epidemic' && !!o.epidemic && !!o.epidemic.id;
}

function isPreview(o: Partial<AudioOptions> | undefined): boolean {
  return isOnline(o) && (o.epidemic.mode !== 'download' || !o.epidemic.localPath);
}

const SETTINGS_ACTION = {
  label: 'Abrir configurações',
  async run(ctx: RunContext) {
    ctx.openSettings?.();
  },
};

const CONNECT_ISSUE: KeyIssue = {
  short: 'Conecte a Epidemic Sound',
  message: 'Esta tecla toca uma prévia online da Epidemic Sound. Conecte sua conta nas Configurações.',
  action: SETTINGS_ACTION,
};

/** Converte o erro da Epidemic Sound no aviso da tecla (RF-26, RF-27, RF-29). */
function previewError(e: unknown): Error {
  const code = (e as { code?: string })?.code;
  if (code === 'offline') {
    const msg = 'Sem internet: esta tecla toca uma prévia online da Epidemic Sound.';
    return new KeyRunError(msg, { short: 'Sem internet', message: msg });
  }
  if (code === 'nokey') return new KeyRunError(CONNECT_ISSUE.message, CONNECT_ISSUE);
  if (code === 'auth') {
    return new KeyRunError(EPIDEMIC_MESSAGES.auth, { short: 'Chave inválida', message: EPIDEMIC_MESSAGES.auth, action: SETTINGS_ACTION });
  }
  if (code === 'unavailable') {
    return new KeyRunError(EPIDEMIC_MESSAGES.unavailable, { short: 'Faixa indisponível', message: EPIDEMIC_MESSAGES.unavailable });
  }
  return e instanceof Error ? e : new Error(String(e));
}

export const audioFunction: DeckFunction<AudioOptions> = {
  id: 'audio',
  name: 'Tocar áudio',
  icon: 'music',
  description: 'Toca um arquivo .mp3 ou .wav, ou uma faixa da Epidemic Sound. Aperte de novo para parar.',
  defaultOptions: { source: 'local', path: '', epidemic: null, volume: DEFAULT_VOLUME, loop: false },
  fields: [
    { type: 'audioFile', key: 'path', label: 'Arquivo de áudio', onlineKey: 'epidemic', sourceKey: 'source' },
    { type: 'volume', key: 'volume', label: 'Volume' },
    { type: 'checkbox', key: 'loop', label: 'Repetir (loop)', help: 'O som recomeça sozinho ao terminar, até ser parado.' },
  ],

  validate(o) {
    if (!validVolume(o.volume)) return 'O volume precisa ficar entre 0 e 100%.';
    if (o.source === 'epidemic') {
      if (!isOnline(o)) return 'Escolha uma faixa da Epidemic Sound em Buscar online.';
      if (o.epidemic.mode === 'download' && o.epidemic.localPath && !isAudioFileName(o.epidemic.localPath)) return NOT_AUDIO_MESSAGE;
      return null;
    }
    if (!o.path) return 'Esta tecla ainda não tem arquivo. Escolha um .mp3 ou .wav no painel.';
    if (!isAudioFileName(o.path)) return NOT_AUDIO_MESSAGE;
    return null;
  },

  async run(key, ctx) {
    const o = key.options!;
    const opts = { volume: o.volume, loop: !!o.loop };
    if (isOnline(o)) {
      const ep = o.epidemic;
      if (ep.mode === 'download' && ep.localPath) {
        const info = (await ctx.host.statPaths([ep.localPath]))[ep.localPath];
        if (!info?.exists) throw new Error(`Arquivo não encontrado: ${ep.localPath}`);
        await ctx.audio.start(ctx.keyId, [ep.localPath], opts);
        return;
      }
      try {
        await ctx.host.epidemicPreparePreview({ id: ep.id, type: ep.type, title: ep.title, query: ep.query });
      } catch (e) {
        throw previewError(e);
      }
      await ctx.audio.start(ctx.keyId, [epidemicMediaRef(ep.type, ep.id)], opts);
      return;
    }
    const info = (await ctx.host.statPaths([o.path]))[o.path];
    if (!info?.exists) throw new Error(`Arquivo não encontrado: ${o.path}`);
    await ctx.audio.start(ctx.keyId, [o.path], opts);
  },

  stop(_key, ctx) {
    ctx.audio.stop(ctx.keyId);
  },

  isActive(_key, ctx) {
    return ctx.audio.isActive(ctx.keyId);
  },

  async check(key, ctx) {
    const o = key.options;
    if (isOnline(o)) {
      const ep = o.epidemic;
      if (ep.mode === 'download' && ep.localPath) {
        const info = (await ctx.host.statPaths([ep.localPath]))[ep.localPath];
        if (info?.exists) return null;
        return {
          short: 'Arquivo não encontrado',
          message: `Arquivo não encontrado: ${ep.localPath}. Ele foi apagado da pasta de downloads da Epidemic Sound.`,
          action: {
            label: 'Baixar de novo',
            async run(c) {
              try {
                const localPath = await c.host.epidemicDownload({ id: ep.id, type: ep.type });
                return { epidemic: { ...ep, mode: 'download', localPath } };
              } catch (e) {
                // Conta sem download: volta para a prévia online (RF-17).
                if ((e as { code?: string }).code === 'nosub') return { epidemic: { ...ep, mode: 'preview', localPath: null } };
                throw e;
              }
            },
          },
        };
      }
      // Prévia online: só olha o estado já conhecido da chave, sem chamar a internet.
      const status = await ctx.host.epidemicStatus();
      if (!status.hasKey) return CONNECT_ISSUE;
      if (status.state === 'invalid') return { short: 'Chave inválida', message: EPIDEMIC_MESSAGES.auth, action: SETTINGS_ACTION };
      return null;
    }
    const p = o?.path;
    if (!p) return null;
    const info = (await ctx.host.statPaths([p]))[p];
    if (info?.exists) return null;
    return {
      short: 'Arquivo não encontrado',
      message: `Arquivo não encontrado: ${p}. Ele pode ter sido movido, apagado ou estar num disco desconectado.`,
      action: {
        label: 'Escolher outro arquivo',
        async run(c) {
          const picked = await c.host.pickAudioFile(dirName(p));
          if (!picked) return;
          if (!isAudioFileName(picked)) throw new Error(NOT_AUDIO_MESSAGE);
          return { path: picked, source: 'local', epidemic: null };
        },
      },
    };
  },

  async prepare(key, ctx) {
    const o = key.options;
    if (isOnline(o)) {
      const ep = o.epidemic;
      if (ep.mode === 'download' && ep.localPath) {
        const info = (await ctx.host.statPaths([ep.localPath]))[ep.localPath];
        if (info?.exists && info.size < PRELOAD_MAX_BYTES) ctx.audio.preload(ctx.keyId, ep.localPath);
        return;
      }
      // Pré-carrega a prévia só com a conta conectada (RF-24); em memória, nada é gravado no disco.
      const status = await ctx.host.epidemicStatus();
      if (status.state !== 'connected') return;
      await ctx.host.epidemicPreparePreview({ id: ep.id, type: ep.type, title: ep.title, query: ep.query });
      ctx.audio.preload(ctx.keyId, epidemicMediaRef(ep.type, ep.id));
      return;
    }
    const p = o?.path;
    if (!p) return;
    const info = (await ctx.host.statPaths([p]))[p];
    if (info?.exists && info.isFile && info.size < PRELOAD_MAX_BYTES) ctx.audio.preload(ctx.keyId, p);
  },

  suggestLabel(o) {
    if (isOnline(o)) return (o.epidemic.query || o.epidemic.title).slice(0, MAX_LABEL) || null;
    return o.path ? stripExt(baseName(o.path)).slice(0, MAX_LABEL) : null;
  },

  badge(key) {
    return isPreview(key.options) ? { icon: 'cloud', sub: 'Prévia online', online: true } : null;
  },
};
