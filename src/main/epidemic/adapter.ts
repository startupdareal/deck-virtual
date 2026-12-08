// Adaptador entre o MCP da Epidemic Sound e os tipos do app.
//
// Baseado no tools/list real, gravado em docs/epidemic-tools.json (01/12/2026). As ferramentas expõem uma
// API GraphQL:
//   SearchSoundEffects / SearchRecordings
//     entrada: { query: { term }, filter: { soundEffectIDs | recordingIDs: [UUID] }, first, after, sort }
//     saída:   *SearchConnection { nodes: [{ soundEffect | recording: { id, title, audioFile } }], pageInfo, meta }
//              audioFile = { durationInMilliseconds, lqmp3Url (prévia mp3), waveformUrl }
//   DownloadSoundEffect / DownloadRecording
//     entrada: { id, options: { fileType: MP3 | WAV, stemType: FULL (só músicas) } }
//     saída:   { assetUrl }  (link assinado)
//   Erros: resultado com isError e texto JSON { errors: [{ message, extensions: { code, retryAfterSeconds } }] }
// Se a Epidemic Sound mudar o formato, só este arquivo (e os testes dele) muda.
import type { EpidemicResult, EpidemicType } from '../../shared/epidemic';

export const TOOL_NAMES = {
  search: { music: 'SearchRecordings', soundEffect: 'SearchSoundEffects' },
  download: { music: 'DownloadRecording', soundEffect: 'DownloadSoundEffect' },
} as const;

export interface ToolInfo {
  name: string;
  description?: string;
  inputSchema?: { properties?: Record<string, unknown>; required?: string[] };
}

export interface ToolResultLike {
  isError?: boolean;
  content?: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
  structuredContent?: unknown;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Confere que a ferramenta ainda tem os parâmetros que o app usa. */
export function hasParams(tool: ToolInfo, names: string[]): boolean {
  const props = tool.inputSchema?.properties ?? {};
  return names.every((n) => n in props);
}

/** Busca por texto livre (query.term), até `limit` resultados. */
export function buildSearchArgs(text: string, limit: number): Record<string, unknown> {
  return { query: { term: text }, first: limit };
}

/** Busca uma faixa pelo id, para obter um link de prévia novo (os links são assinados e podem expirar). */
export function buildByIdArgs(type: EpidemicType, id: string): Record<string, unknown> {
  return { filter: type === 'music' ? { recordingIDs: [id] } : { soundEffectIDs: [id] }, first: 1 };
}

/** Download do arquivo completo em MP3 (o player do app só toca .mp3 e .wav). Músicas: mix completo. */
export function buildDownloadArgs(type: EpidemicType, id: string): Record<string, unknown> {
  return { id, options: type === 'music' ? { fileType: 'MP3', stemType: 'FULL' } : { fileType: 'MP3' } };
}

/** structuredContent e blocos de texto que sejam JSON. */
export function payloadsOf(result: ToolResultLike): unknown[] {
  const out: unknown[] = [];
  if (result.structuredContent !== undefined) out.push(result.structuredContent);
  for (const c of result.content ?? []) {
    if (c.type === 'text' && c.text) {
      try {
        out.push(JSON.parse(c.text));
      } catch {
        /* texto livre */
      }
    }
  }
  return out;
}

export interface GraphQLErrorInfo {
  message: string;
  code?: string;
  retryAfterSeconds?: number;
}

/** Erros no formato GraphQL ({ errors: [{ message, extensions: { code } }] }). */
export function graphQLErrors(result: ToolResultLike): GraphQLErrorInfo[] {
  const out: GraphQLErrorInfo[] = [];
  for (const p of payloadsOf(result)) {
    if (!isObj(p) || !Array.isArray(p.errors)) continue;
    for (const e of p.errors) {
      if (!isObj(e)) continue;
      const ext = isObj(e.extensions) ? e.extensions : {};
      out.push({
        message: typeof e.message === 'string' ? e.message : '',
        ...(typeof ext.code === 'string' ? { code: ext.code } : {}),
        ...(typeof ext.retryAfterSeconds === 'number' ? { retryAfterSeconds: ext.retryAfterSeconds } : {}),
      });
    }
  }
  return out;
}

export function errorTextOf(result: ToolResultLike): string {
  return (result.content ?? []).map((c) => c.text ?? '').join(' ').trim();
}

/** Procura o objeto de conexão ({ nodes: [...] }) dentro da resposta, qualquer que seja o envelope (data, etc.). */
function findNodes(v: unknown, depth = 0): unknown[] | null {
  if (depth > 4 || !isObj(v)) return null;
  if (Array.isArray(v.nodes)) return v.nodes;
  for (const x of Object.values(v)) {
    const r = findNodes(x, depth + 1);
    if (r) return r;
  }
  return null;
}

export interface ParsedTrack extends EpidemicResult {
  previewUrl: string | null;
}

export function parseSearchResult(result: ToolResultLike, type: EpidemicType, max: number): ParsedTrack[] {
  const key = type === 'music' ? 'recording' : 'soundEffect';
  for (const payload of payloadsOf(result)) {
    const nodes = findNodes(payload);
    if (!nodes) continue;
    const out: ParsedTrack[] = [];
    const seen = new Set<string>();
    for (const n of nodes) {
      const t = isObj(n) && isObj(n[key]) ? (n[key] as Obj) : null;
      if (!t || typeof t.id !== 'string' || typeof t.title !== 'string' || seen.has(t.id)) continue;
      seen.add(t.id);
      const audio = isObj(t.audioFile) ? t.audioFile : {};
      const preview = typeof audio.lqmp3Url === 'string' && /^https?:\/\//i.test(audio.lqmp3Url) ? audio.lqmp3Url : null;
      const ms = audio.durationInMilliseconds;
      out.push({
        id: t.id,
        title: t.title.trim(),
        type,
        previewUrl: preview,
        hasPreview: !!preview,
        ...(typeof ms === 'number' && Number.isFinite(ms) ? { durationSec: ms / 1000 } : {}),
      });
      if (out.length >= max) break;
    }
    return out;
  }
  return [];
}

/** Link assinado do arquivo completo (assetUrl). */
export function parseDownloadResult(result: ToolResultLike): { url: string } | null {
  const find = (v: unknown, depth: number): string | null => {
    if (depth > 4 || !isObj(v)) return null;
    if (typeof v.assetUrl === 'string' && /^https?:\/\//i.test(v.assetUrl)) return v.assetUrl;
    for (const x of Object.values(v)) {
      const r = find(x, depth + 1);
      if (r) return r;
    }
    return null;
  };
  for (const p of payloadsOf(result)) {
    const url = find(p, 0);
    if (url) return { url };
  }
  return null;
}

/** Só .mp3 e .wav são tocados pelo app (PRD 0001). */
export function extensionFor(mimeType: string | null | undefined, url?: string): 'mp3' | 'wav' | null {
  const m = (mimeType ?? '').toLowerCase();
  if (/audio\/(mpeg|mp3|mpeg3|x-mpeg-3)/.test(m)) return 'mp3';
  if (/audio\/(wav|x-wav|wave|vnd\.wave)/.test(m)) return 'wav';
  let p = url ?? '';
  try {
    p = new URL(p).pathname;
  } catch {
    /* não é URL */
  }
  if (/\.mp3$/i.test(p)) return 'mp3';
  if (/\.wav$/i.test(p)) return 'wav';
  return null;
}
