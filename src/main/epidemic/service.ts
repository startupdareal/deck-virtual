// Camada isolada da Epidemic Sound (PRD 0002, seção 7): testKey, search, previewUrl e download.
// Roda só no processo principal; a chave nunca sai daqui.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  EpidemicRef, EpidemicResult, EpidemicState, EpidemicStatus, EpidemicType, MAX_QUERY, MAX_RESULTS,
} from '../../shared/epidemic';
import {
  buildByIdArgs, buildDownloadArgs, buildSearchArgs, extensionFor, hasParams, parseDownloadResult, parseSearchResult,
  ParsedTrack, TOOL_NAMES, ToolInfo, ToolResultLike,
} from './adapter';
import { classifyError, classifyToolResult, EpidemicError } from './errors';

const FORMAT_CHANGED = 'A Epidemic Sound mudou o formato das ferramentas do MCP. Atualize o Deck Virtual.';
import { KeyStore } from './keyStore';

export interface McpConnection {
  listTools(): Promise<ToolInfo[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<ToolResultLike>;
  close(): Promise<void>;
}

export type Connector = (apiKey: string) => Promise<McpConnection>;
export type FetchFn = (url: string, init?: { headers?: Record<string, string> }) => Promise<Response>;

export interface EpidemicServiceOptions {
  keyStore: KeyStore;
  /** Pasta de dados do app; os downloads vão para <dataDir>/epidemic/. */
  dataDir: string;
  connect: Connector;
  fetchFn?: FetchFn;
}

export class EpidemicService {
  private conn: McpConnection | null = null;
  private connecting: Promise<McpConnection> | null = null;
  private tools = new Map<string, ToolInfo>();
  private searchCache = new Map<string, ParsedTrack[]>();
  private previews = new Map<string, string>();
  private state: EpidemicState = 'none';
  private account: EpidemicStatus['account'] = 'unknown';
  private readonly fetchFn: FetchFn;

  constructor(private readonly opts: EpidemicServiceOptions) {
    this.fetchFn = opts.fetchFn ?? ((url, init) => fetch(url, init));
  }

  get downloadDir(): string {
    return path.join(this.opts.dataDir, 'epidemic');
  }

  // ---------- chave e estado ----------

  async status(): Promise<EpidemicStatus> {
    const hasKey = !!(await this.opts.keyStore.load());
    if (!hasKey) this.state = 'none';
    return { hasKey, last4: await this.opts.keyStore.last4(), state: this.state, account: this.account };
  }

  async saveKey(key: string): Promise<EpidemicStatus> {
    const clean = String(key ?? '').trim();
    if (!clean) throw new EpidemicError('auth', 'Cole a chave de API do MCP da Epidemic Sound.');
    await this.opts.keyStore.save(clean);
    this.account = 'unknown';
    return this.testKey();
  }

  async removeKey(): Promise<EpidemicStatus> {
    await this.reset();
    await this.opts.keyStore.remove();
    this.account = 'unknown';
    this.state = 'none';
    return this.status();
  }

  /** Testa a chave listando as ferramentas do MCP (RF-2). */
  async testKey(): Promise<EpidemicStatus> {
    if (!(await this.opts.keyStore.load())) return this.status();
    this.state = 'checking';
    await this.reset();
    try {
      await this.connection();
      this.state = 'connected';
    } catch (e) {
      this.noteFailure(classifyError(e));
    }
    return this.status();
  }

  private noteFailure(err: EpidemicError): void {
    if (err.code === 'auth') this.state = 'invalid';
    else if (err.code === 'offline') this.state = 'offline';
    else if (err.code !== 'rate' && err.code !== 'unavailable' && err.code !== 'nosub' && err.code !== 'empty') this.state = 'error';
  }

  private async reset(): Promise<void> {
    const c = this.conn;
    this.conn = null;
    this.connecting = null;
    this.tools.clear();
    this.searchCache.clear();
    this.previews.clear();
    if (c) await c.close().catch(() => {});
  }

  private async connection(): Promise<McpConnection> {
    if (this.conn) return this.conn;
    if (this.connecting) return this.connecting;
    const key = await this.opts.keyStore.load();
    if (!key) throw new EpidemicError('nokey');
    this.connecting = (async () => {
      try {
        const conn = await this.opts.connect(key);
        const list = await conn.listTools();
        this.tools = new Map(list.map((t) => [t.name, t]));
        this.conn = conn;
        return conn;
      } finally {
        this.connecting = null;
      }
    })();
    return this.connecting;
  }

  /** Ferramentas como o servidor as descreve (para gravar docs/epidemic-tools.json). */
  async listTools(): Promise<ToolInfo[]> {
    await this.connection();
    return [...this.tools.values()];
  }

  private tool(name: string): ToolInfo {
    const t = this.tools.get(name);
    if (!t) throw new EpidemicError('unknown', `A ferramenta ${name} não está disponível na sua conexão com a Epidemic Sound.`);
    return t;
  }

  private async call(name: string, args: Record<string, unknown>, context: 'search' | 'download' | 'preview'): Promise<ToolResultLike> {
    const conn = await this.connection();
    let res: ToolResultLike;
    try {
      res = await conn.callTool(name, args);
    } catch (e) {
      const err = classifyError(e);
      this.noteFailure(err);
      if (err.code === 'auth') await this.reset();
      throw err;
    }
    if (res.isError) {
      const err = classifyToolResult(res, context);
      this.noteFailure(err);
      throw err;
    }
    this.state = 'connected';
    return res;
  }

  // ---------- busca e prévia ----------

  async search(text: string, type: EpidemicType): Promise<EpidemicResult[]> {
    return (await this.searchTracks(text, type, false)).map(({ previewUrl: _p, ...r }) => r);
  }

  private async searchTracks(text: string, type: EpidemicType, fresh: boolean): Promise<ParsedTrack[]> {
    const q = String(text ?? '').trim().slice(0, MAX_QUERY);
    if (!q) throw new EpidemicError('empty');
    if (type !== 'music' && type !== 'soundEffect') throw new EpidemicError('unknown');
    const cacheKey = `${type}|${q.toLowerCase()}`;
    // Respostas repetidas ficam em cache durante a sessão (PRD 0002, seção 7).
    if (!fresh && this.searchCache.has(cacheKey)) return this.searchCache.get(cacheKey)!;
    try {
      await this.connection();
    } catch (e) {
      const err = classifyError(e);
      this.noteFailure(err);
      throw err;
    }
    const tool = this.tool(TOOL_NAMES.search[type]);
    if (!hasParams(tool, ['query', 'first'])) throw new EpidemicError('unknown', FORMAT_CHANGED);
    const res = await this.call(tool.name, buildSearchArgs(q, MAX_RESULTS), 'search');
    const tracks = parseSearchResult(res, type, MAX_RESULTS);
    this.searchCache.set(cacheKey, tracks);
    for (const t of tracks) if (t.previewUrl) this.previews.set(`${type}:${t.id}`, t.previewUrl);
    return tracks;
  }

  /**
   * Link da prévia (lqmp3Url). Vem da última busca; se não estiver em memória (app reaberto, link expirado),
   * busca a faixa pelo id com o filtro soundEffectIDs/recordingIDs.
   */
  async previewUrl(ref: Pick<EpidemicRef, 'id' | 'type'>, fresh = false): Promise<string> {
    const k = `${ref.type}:${ref.id}`;
    if (!fresh && this.previews.has(k)) return this.previews.get(k)!;
    try {
      await this.connection();
    } catch (e) {
      const err = classifyError(e);
      this.noteFailure(err);
      throw err;
    }
    const tool = this.tool(TOOL_NAMES.search[ref.type]);
    if (!hasParams(tool, ['filter', 'first'])) throw new EpidemicError('unknown', FORMAT_CHANGED);
    const res = await this.call(tool.name, buildByIdArgs(ref.type, ref.id), 'preview');
    const found = parseSearchResult(res, ref.type, 1).find((t) => t.id === ref.id);
    if (!found?.previewUrl) throw new EpidemicError('unavailable');
    this.previews.set(k, found.previewUrl);
    return found.previewUrl;
  }

  async preparePreview(ref: Pick<EpidemicRef, 'id' | 'type'>): Promise<void> {
    await this.previewUrl(ref);
  }

  /** Usado pelo protocolo deck-media://e/... Se o link assinado expirou, pede um novo uma vez. */
  async fetchPreview(type: EpidemicType, id: string, range: string | null): Promise<Response> {
    const ref = { id, type };
    const headers: Record<string, string> = range ? { Range: range } : {};
    for (let attempt = 0; attempt < 2; attempt++) {
      const url = await this.previewUrl(ref, attempt > 0);
      const res = await this.fetchFn(url, { headers });
      if (res.ok || res.status === 206) return res;
      if (![401, 403, 404, 410].includes(res.status)) throw new EpidemicError('unknown');
      this.previews.delete(`${type}:${id}`);
    }
    throw new EpidemicError('unavailable');
  }

  // ---------- download (conta paga) ----------

  async download(ref: Pick<EpidemicRef, 'id' | 'type'>, onProgress?: (fraction: number | null) => void): Promise<string> {
    try {
      await this.connection();
    } catch (e) {
      const err = classifyError(e);
      this.noteFailure(err);
      throw err;
    }
    const tool = this.tool(TOOL_NAMES.download[ref.type]);
    if (!hasParams(tool, ['id', 'options'])) throw new EpidemicError('unknown', FORMAT_CHANGED);
    let res: ToolResultLike;
    try {
      res = await this.call(tool.name, buildDownloadArgs(ref.type, ref.id), 'download');
    } catch (e) {
      if (e instanceof EpidemicError && e.code === 'nosub') this.account = 'free';
      throw e;
    }
    const payload = parseDownloadResult(res);
    if (!payload) throw new EpidemicError('unknown', 'A Epidemic Sound não devolveu o link do arquivo da faixa.');

    await fs.mkdir(this.downloadDir, { recursive: true });
    const base = path.join(this.downloadDir, ref.id.replace(/[^\w-]/g, '_'));
    const tmp = `${base}.part`;
    try {
      let ext: 'mp3' | 'wav' | null;
      {
        let res2: Response;
        try {
          res2 = await this.fetchFn(payload.url);
        } catch (e) {
          throw classifyError(e);
        }
        if (!res2.ok || !res2.body) {
          throw new EpidemicError(res2.status === 404 || res2.status === 410 ? 'unavailable' : 'unknown', 'O download da faixa falhou. Tente de novo.');
        }
        // O app pede MP3 (options.fileType). Se o servidor não disser o tipo, vale o que foi pedido;
        // se disser outro formato, recusa.
        const ct = res2.headers.get('content-type');
        const generic = !ct || /octet-stream|binary/i.test(ct);
        ext = extensionFor(ct, payload.url) ?? (generic ? 'mp3' : null);
        if (!ext) throw new EpidemicError('format');
        const total = Number(res2.headers.get('content-length')) || 0;
        const fh = await fs.open(tmp, 'w');
        try {
          const reader = res2.body.getReader();
          let done = 0;
          for (;;) {
            const { value, done: end } = await reader.read();
            if (end) break;
            await fh.write(value);
            done += value.byteLength;
            onProgress?.(total ? Math.min(1, done / total) : null);
          }
        } finally {
          await fh.close();
        }
      }
      const finalPath = `${base}.${ext}`;
      await fs.rename(tmp, finalPath);
      this.account = 'paid';
      return finalPath;
    } catch (e) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw e instanceof EpidemicError ? e : classifyError(e);
    }
  }

  /** Apaga da pasta epidemic/ os arquivos que nenhuma tecla usa (RF-22). */
  async cleanup(usedPaths: string[]): Promise<number> {
    const norm = (p: string) => path.resolve(p).toLowerCase();
    const used = new Set(usedPaths.map(norm));
    let removed = 0;
    let names: string[];
    try {
      names = await fs.readdir(this.downloadDir);
    } catch {
      return 0;
    }
    for (const name of names) {
      const full = path.join(this.downloadDir, name);
      if (used.has(norm(full))) continue;
      await fs.rm(full, { force: true }).catch(() => {});
      removed++;
    }
    return removed;
  }
}
