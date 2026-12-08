// Reprodução de áudio: um elemento <audio> por tecla, criado no primeiro uso e reaproveitado depois.
import type { AudioPort } from '../functions/types';
import { baseName, mediaUrl } from '../shared/paths';

interface Session {
  queue: string[];
  index: number;
  loop: boolean;
  shuffle: boolean;
  volume: number;
}

export interface PlayState {
  /** 0 a 1. */
  progress: number;
  /** "2/7" para playlists. */
  sub?: string;
}

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

function shuffled<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class AudioEngine implements AudioPort {
  private players = new Map<string, SinkAudio>();
  private sources = new Map<string, string>();
  private sessions = new Map<string, Session>();
  private listeners = new Set<() => void>();
  private sinkId = '';
  private originals = new Map<string, string[]>();

  /** Chamado quando um som falha no meio da reprodução (ex.: arquivo com defeito). */
  onError: (keyId: string, message: string) => void = () => {};

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }

  private element(keyId: string): SinkAudio {
    let el = this.players.get(keyId);
    if (el) return el;
    el = new Audio() as SinkAudio;
    el.preload = 'auto';
    if (this.sinkId && el.setSinkId) el.setSinkId(this.sinkId).catch(() => {});
    el.addEventListener('timeupdate', () => {
      if (this.sessions.has(keyId)) this.emit();
    });
    el.addEventListener('ended', () => this.advance(keyId));
    el.addEventListener('error', () => {
      const s = this.sessions.get(keyId);
      if (!s) return;
      const file = s.queue[s.index];
      this.endSession(keyId);
      this.onError(keyId, `Não foi possível tocar "${baseName(file)}". O arquivo pode estar com defeito.`);
    });
    this.players.set(keyId, el);
    return el;
  }

  private setSource(keyId: string, el: SinkAudio, path: string): void {
    if (this.sources.get(keyId) === path) return;
    el.src = mediaUrl(path);
    this.sources.set(keyId, path);
  }

  preload(keyId: string, path: string): void {
    if (this.sessions.has(keyId)) return;
    const el = this.element(keyId);
    if (this.sources.get(keyId) === path) return;
    this.setSource(keyId, el, path);
    el.load();
  }

  async start(keyId: string, paths: string[], opts: { volume: number; loop: boolean; shuffle?: boolean }): Promise<void> {
    if (!paths.length) return;
    this.stop(keyId);
    this.originals.set(keyId, paths);
    const session: Session = {
      queue: opts.shuffle ? shuffled(paths) : [...paths],
      index: 0,
      loop: opts.loop,
      shuffle: !!opts.shuffle,
      volume: clamp01(opts.volume),
    };
    this.sessions.set(keyId, session);
    this.emit();
    await this.playCurrent(keyId, session);
  }

  private async playCurrent(keyId: string, s: Session): Promise<void> {
    const el = this.element(keyId);
    const path = s.queue[s.index];
    this.setSource(keyId, el, path);
    el.loop = s.queue.length === 1 && s.loop;
    el.volume = s.volume;
    try {
      el.currentTime = 0;
    } catch {
      /* ainda sem metadados */
    }
    try {
      await el.play();
    } catch (e) {
      // play() é rejeitado com AbortError quando o som é parado antes de começar: não é erro.
      if (this.sessions.get(keyId) !== s || (e as DOMException)?.name === 'AbortError') return;
      this.endSession(keyId);
      throw new Error(`Não foi possível tocar "${baseName(path)}". O arquivo pode estar com defeito.`);
    }
  }

  private advance(keyId: string): void {
    const s = this.sessions.get(keyId);
    if (!s) return;
    s.index++;
    if (s.index >= s.queue.length) {
      if (!s.loop) {
        this.endSession(keyId);
        const el = this.players.get(keyId);
        if (el) {
          try {
            el.currentTime = 0;
          } catch {
            /* ignora */
          }
        }
        return;
      }
      s.index = 0;
      if (s.shuffle) s.queue = shuffled(this.originals.get(keyId) ?? s.queue);
    }
    this.emit();
    this.playCurrent(keyId, s).catch((e) => this.onError(keyId, (e as Error).message));
  }

  private endSession(keyId: string): void {
    if (this.sessions.delete(keyId)) this.emit();
  }

  stop(keyId: string): void {
    const el = this.players.get(keyId);
    if (el) {
      el.pause();
      try {
        el.currentTime = 0;
      } catch {
        /* ignora */
      }
    }
    this.endSession(keyId);
  }

  stopAll(): void {
    for (const keyId of [...this.sessions.keys()]) this.stop(keyId);
    for (const el of this.players.values()) el.pause();
  }

  isActive(keyId: string): boolean {
    return this.sessions.has(keyId);
  }

  setVolume(keyId: string, volume: number): void {
    const v = clamp01(volume);
    const s = this.sessions.get(keyId);
    if (s) s.volume = v;
    const el = this.players.get(keyId);
    if (el) el.volume = v;
  }

  /** Para e descarta o elemento da tecla (ao trocar o arquivo ou limpar a tecla). */
  dispose(keyId: string): void {
    this.stop(keyId);
    const el = this.players.get(keyId);
    if (el) {
      el.removeAttribute('src');
      el.load();
    }
    this.players.delete(keyId);
    this.sources.delete(keyId);
    this.originals.delete(keyId);
  }

  disposeWhere(pred: (keyId: string) => boolean): void {
    for (const keyId of [...this.players.keys()]) if (pred(keyId)) this.dispose(keyId);
    for (const keyId of [...this.sessions.keys()]) if (pred(keyId)) this.endSession(keyId);
  }

  async setSink(deviceId: string): Promise<void> {
    const id = deviceId === 'default' ? '' : deviceId;
    const probe = new Audio() as SinkAudio;
    if (!probe.setSinkId) throw new Error('Este sistema não permite escolher a saída de áudio.');
    await probe.setSinkId(id);
    this.sinkId = id;
    const els = [...this.players.values(), ...(this.previewEl ? [this.previewEl] : [])];
    await Promise.all(els.map((el) => el.setSinkId?.(id).catch(() => {})));
  }

  // ---------- prévia da busca online (uma por vez, fora das teclas) ----------

  private previewEl: SinkAudio | null = null;
  private previewId: string | null = null;

  previewing(): string | null {
    return this.previewId;
  }

  async playPreview(id: string, ref: string): Promise<void> {
    this.stopPreview();
    const el = new Audio() as SinkAudio;
    if (this.sinkId && el.setSinkId) await el.setSinkId(this.sinkId).catch(() => {});
    el.src = mediaUrl(ref);
    el.onended = () => this.stopPreview();
    this.previewEl = el;
    this.previewId = id;
    this.emit();
    try {
      await el.play();
    } catch (e) {
      if (this.previewEl !== el || (e as DOMException)?.name === 'AbortError') return;
      this.stopPreview();
      throw new Error('Não foi possível tocar a prévia. Tente de novo.');
    }
  }

  stopPreview(): void {
    const el = this.previewEl;
    this.previewEl = null;
    const had = this.previewId !== null;
    this.previewId = null;
    if (el) {
      el.onended = null;
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    if (had) this.emit();
  }

  state(keyId: string): PlayState | undefined {
    const s = this.sessions.get(keyId);
    if (!s) return undefined;
    const el = this.players.get(keyId);
    const progress = el && Number.isFinite(el.duration) && el.duration > 0 ? clamp01(el.currentTime / el.duration) : 0;
    return s.queue.length > 1 ? { progress, sub: `${s.index + 1}/${s.queue.length}` } : { progress };
  }

  activeKeyIds(): string[] {
    return [...this.sessions.keys()];
  }
}
