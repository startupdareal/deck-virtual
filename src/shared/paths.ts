// Utilitários de caminho que funcionam tanto no Node quanto na interface (sem depender de "path").

export const AUDIO_EXT_RE = /\.(mp3|wav)$/i;

export function isAudioFileName(p: string): boolean {
  return AUDIO_EXT_RE.test(p);
}

export function baseName(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : p;
}

export function dirName(p: string): string {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return i > 0 ? p.slice(0, i) : p;
}

export function stripExt(name: string): string {
  return name.replace(/\.[^.\\/]+$/, '');
}

/** URL do protocolo interno que serve arquivos de áudio para a interface. */
export const MEDIA_SCHEME = 'deck-media';

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Arquivo local: deck-media://f/<caminho>.
 * Prévia da Epidemic Sound ("epidemic:<tipo>:<id>"): deck-media://e/<tipo>/<id>. O processo principal busca o
 * link da prévia e repassa o áudio, então nem o link nem a chave chegam à interface.
 */
export function mediaUrl(filePath: string): string {
  const m = /^epidemic:(music|soundEffect):(.+)$/.exec(filePath);
  if (m) return `${MEDIA_SCHEME}://e/${m[1]}/${toBase64Url(m[2])}`;
  return `${MEDIA_SCHEME}://f/${toBase64Url(filePath)}`;
}

export function formatMB(bytes: number): string {
  return (bytes / 1048576).toFixed(1).replace('.', ',') + ' MB';
}

export function pad2(n: number): string {
  return (n < 10 ? '0' : '') + n;
}
