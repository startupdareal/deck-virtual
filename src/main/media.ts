// Protocolo deck-media:// — serve só arquivos .mp3/.wav para a interface, com suporte a Range.
import { protocol } from 'electron';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { MEDIA_SCHEME, isAudioFileName } from '../shared/paths';

export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  ]);
}

function streamBody(filePath: string, start?: number, end?: number): BodyInit {
  const s = createReadStream(filePath, start === undefined ? undefined : { start, end });
  return Readable.toWeb(s) as unknown as BodyInit;
}

/** Busca a prévia online (deck-media://e/<tipo>/<id>). Implementado pelo serviço da Epidemic Sound. */
export type RemotePreviewFetcher = (type: 'music' | 'soundEffect', id: string, range: string | null) => Promise<Response>;

async function proxyPreview(url: URL, request: Request, fetchPreview: RemotePreviewFetcher): Promise<Response> {
  const m = /^\/(music|soundEffect)\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
  if (!m) return new Response('Requisição inválida', { status: 400 });
  const id = Buffer.from(m[2], 'base64url').toString('utf8');
  try {
    const upstream = await fetchPreview(m[1] as 'music' | 'soundEffect', id, request.headers.get('range'));
    const headers = new Headers();
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const v = upstream.headers.get(h);
      if (v) headers.set(h, v);
    }
    if (!headers.has('content-type')) headers.set('content-type', 'audio/mpeg');
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    // O motivo real (sem internet, chave, faixa indisponível) é mostrado pela tecla antes de tocar.
    return new Response('Prévia indisponível', { status: 502 });
  }
}

export function handleMediaProtocol(fetchPreview: RemotePreviewFetcher): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    let filePath: string;
    try {
      const url = new URL(request.url);
      if (url.hostname === 'e') return proxyPreview(url, request, fetchPreview);
      const encoded = url.pathname.replace(/^\//, '');
      filePath = Buffer.from(encoded, 'base64url').toString('utf8');
    } catch {
      return new Response('Requisição inválida', { status: 400 });
    }
    if (!path.isAbsolute(filePath) || !isAudioFileName(filePath)) {
      return new Response('Proibido', { status: 403 });
    }
    let size: number;
    try {
      const st = await fs.stat(filePath);
      if (!st.isFile()) return new Response('Não encontrado', { status: 404 });
      size = st.size;
    } catch {
      return new Response('Não encontrado', { status: 404 });
    }
    const type = /\.wav$/i.test(filePath) ? 'audio/wav' : 'audio/mpeg';
    const range = request.headers.get('range');
    const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
    if (m && (m[1] !== '' || m[2] !== '')) {
      let start: number;
      let end: number;
      if (m[1] === '') {
        start = Math.max(0, size - Number(m[2]));
        end = size - 1;
      } else {
        start = Number(m[1]);
        end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
      }
      if (start >= size || start > end) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      }
      return new Response(streamBody(filePath, start, end), {
        status: 206,
        headers: {
          'Content-Type': type,
          'Content-Length': String(end - start + 1),
          'Content-Range': `bytes ${start}-${end}/${size}`,
          'Accept-Ranges': 'bytes',
        },
      });
    }
    return new Response(streamBody(filePath), {
      status: 200,
      headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' },
    });
  });
}
