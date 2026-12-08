import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildByIdArgs, buildDownloadArgs, buildSearchArgs, extensionFor, graphQLErrors, hasParams, parseDownloadResult,
  parseSearchResult, ToolInfo, ToolResultLike,
} from '../src/main/epidemic/adapter';
import { classifyError, classifyToolError, classifyToolResult, EpidemicError } from '../src/main/epidemic/errors';
import { CryptoLike, KeyStore } from '../src/main/epidemic/keyStore';
import { EpidemicService, McpConnection } from '../src/main/epidemic/service';
import { audioFunction, AudioOptions } from '../src/functions/audio';
import { KeyRunError } from '../src/functions/types';
import { epidemicMediaRef, parseEpidemicMediaRef } from '../src/shared/epidemic';
import { mediaUrl } from '../src/shared/paths';
import { CODE_MARK, decodeError, withErrorCodes } from '../src/shared/errorCode';
import { ctxWith, fakeAudio, fakeHost } from './helpers';

const fixture = <T>(name: string): T =>
  JSON.parse(readFileSync(path.join(__dirname, 'fixtures', 'epidemic', name), 'utf8')) as T;
// tools/list REAL, gravado com uma chave em 01/12/2026.
const TOOLS = JSON.parse(readFileSync(path.join(__dirname, '..', 'docs', 'epidemic-tools.json'), 'utf8')) as ToolInfo[];
const tool = (name: string) => TOOLS.find((t) => t.name === name)!;
// Respostas REAIS gravadas com uma conta gratuita em 01/12/2026 (busca por "aplausos").
const SFX = fixture<ToolResultLike>('real-search-sfx.json');
const MUSIC = fixture<ToolResultLike>('real-search-music.json');
const BY_ID = fixture<ToolResultLike>('real-search-by-id.json');
const DOWNLOAD_FORBIDDEN = fixture<ToolResultLike>('real-download-sfx.json');
const REAL_VALIDATION_ERROR = fixture<ToolResultLike>('real-error-graphql-validation.json');
const ID1 = '4047b806-552d-4876-999e-1c1627a41409';
const ID2 = '906068b1-6143-4b2b-b75b-885102de5e03';
const ID3 = '962b2e84-d7d7-471d-aef3-de53074f68de';
const PREVIEW1 = 'https://audiocdn.epidemicsound.com/lqmp3/01KK1PRD3BJJ2257FBAW2E79SM.mp3';
const REC = '84248378-2f97-4c5f-a81d-1a7865525685';

// ---------- adaptador ----------

describe('adaptador: argumentos conforme o tools/list real', () => {
  it('as ferramentas usadas existem e têm os parâmetros esperados', () => {
    for (const n of ['SearchSoundEffects', 'SearchRecordings']) expect(hasParams(tool(n), ['query', 'filter', 'first'])).toBe(true);
    for (const n of ['DownloadSoundEffect', 'DownloadRecording']) expect(hasParams(tool(n), ['id', 'options'])).toBe(true);
    const q = (tool('SearchSoundEffects').inputSchema!.properties!.query as { anyOf: { properties?: Record<string, unknown> }[] }).anyOf[0];
    expect(Object.keys(q.properties!)).toContain('term');
  });

  it('busca por texto: query.term + first', () => {
    expect(buildSearchArgs('aplausos', 20)).toEqual({ query: { term: 'aplausos' }, first: 20 });
  });

  it('busca por id usa o filtro certo de cada tipo', () => {
    expect(buildByIdArgs('soundEffect', ID1)).toEqual({ filter: { soundEffectIDs: [ID1] }, first: 1 });
    expect(buildByIdArgs('music', REC)).toEqual({ filter: { recordingIDs: [REC] }, first: 1 });
  });

  it('download pede MP3; músicas pedem o mix completo (stemType FULL, obrigatório no schema)', () => {
    expect(buildDownloadArgs('soundEffect', ID1)).toEqual({ id: ID1, options: { fileType: 'MP3' } });
    expect(buildDownloadArgs('music', REC)).toEqual({ id: REC, options: { fileType: 'MP3', stemType: 'FULL' } });
    const recOpts = (tool('DownloadRecording').inputSchema!.properties!.options as { required: string[] }).required;
    expect(recOpts).toEqual(['fileType', 'stemType']);
  });
});

describe('adaptador: resultados da busca', () => {
  it('efeitos sonoros reais (data.soundEffects.nodes[].soundEffect): título, duração e lqmp3Url', () => {
    const r = parseSearchResult(SFX, 'soundEffect', 20);
    expect(r.map((x) => x.id)).toEqual([ID1, ID2, ID3]);
    expect(r[0]).toEqual({
      id: ID1, title: 'Crowds, Applause, Medium Size, Indoor, Close 04', type: 'soundEffect', durationSec: 7.681, hasPreview: true, previewUrl: PREVIEW1,
    });
  });

  it('músicas reais (data.recordings.nodes[].recording): usa a prévia do mix, não a dos stems nem a capa', () => {
    const r = parseSearchResult(MUSIC, 'music', 20);
    expect(r).toHaveLength(3);
    expect(r[0]).toEqual({
      id: REC,
      title: 'I Want a Glamrock Christmas (Instrumental Version)',
      type: 'music',
      durationSec: 210.5,
      hasPreview: true,
      previewUrl: 'https://audiocdn.epidemicsound.com/lqmp3/01KVT2HV42KAVKXRB34GWC59R5.mp3',
    });
  });

  it('busca real por id devolve só a faixa pedida', () => {
    expect(parseSearchResult(BY_ID, 'soundEffect', 1).map((t) => [t.id, t.previewUrl])).toEqual([[ID1, PREVIEW1]]);
  });

  it('ignora duplicados, itens sem id e espaços no título', () => {
    const text = JSON.stringify({
      data: { soundEffects: { nodes: [
        { soundEffect: { id: 'a', title: ' Um ', audioFile: { durationInMilliseconds: 1000, lqmp3Url: 'https://x.com/a.mp3' } } },
        { soundEffect: { id: 'a', title: 'Duplicado', audioFile: {} } },
        { soundEffect: { title: 'Sem id', audioFile: {} } },
        { soundEffect: { id: 'b', title: 'Sem prévia', audioFile: { lqmp3Url: '' } } },
      ] } },
    });
    const r = parseSearchResult({ content: [{ type: 'text', text }] }, 'soundEffect', 20);
    expect(r.map((t) => [t.id, t.title, t.hasPreview])).toEqual([['a', 'Um', true], ['b', 'Sem prévia', false]]);
  });

  it('limita a quantidade; tipo trocado ou resposta sem nodes dá lista vazia', () => {
    expect(parseSearchResult(SFX, 'soundEffect', 1)).toHaveLength(1);
    expect(parseSearchResult(SFX, 'music', 20)).toEqual([]);
    expect(parseSearchResult({ content: [{ type: 'text', text: '{"data":{"soundEffects":{"nodes":[]}}}' }] }, 'soundEffect', 20)).toEqual([]);
  });
});

describe('adaptador: download', () => {
  it('lê o assetUrl, com ou sem envelope', () => {
    expect(parseDownloadResult({ content: [{ type: 'text', text: '{"data":{"soundEffectDownload":{"assetUrl":"https://files.example.com/a.mp3?sig=1"}}}' }] })).toEqual({
      url: 'https://files.example.com/a.mp3?sig=1',
    });
    expect(parseDownloadResult({ structuredContent: { assetUrl: 'https://files.example.com/b' } })).toEqual({ url: 'https://files.example.com/b' });
    expect(parseDownloadResult({ content: [{ type: 'text', text: 'sem link' }] })).toBeNull();
  });

  it('lê os erros GraphQL reais', () => {
    expect(graphQLErrors(REAL_VALIDATION_ERROR)).toEqual([{ message: 'Unexpected error occurred', code: 'GRAPHQL_VALIDATION_FAILED' }]);
    expect(graphQLErrors(DOWNLOAD_FORBIDDEN)).toEqual([{ message: "You don't have permission to download this asset", code: 'FORBIDDEN' }]);
  });

  it('download real recusado na conta gratuita → nosub', () => {
    expect(classifyToolResult(DOWNLOAD_FORBIDDEN, 'download')).toMatchObject({
      code: 'nosub',
      message: 'Sua conta não permite download. A tecla vai tocar a prévia online.',
    });
  });

  it('só aceita mp3 e wav', () => {
    expect(extensionFor('audio/mpeg')).toBe('mp3');
    expect(extensionFor('audio/x-wav')).toBe('wav');
    expect(extensionFor('application/octet-stream', 'https://x.com/f/track.WAV?sig=1')).toBe('wav');
    expect(extensionFor('audio/flac', 'https://x.com/a.flac')).toBeNull();
  });
});

// ---------- erros ----------

describe('classificação de erros', () => {
  it('transporte', () => {
    expect(classifyError({ code: 401, message: 'Error POSTing to endpoint (HTTP 401)' }).code).toBe('auth');
    expect(classifyError(new Error('Error POSTing to endpoint (HTTP 429): slow down')).code).toBe('rate');
    expect(classifyError(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })).code).toBe('offline');
    expect(classifyError(new Error('<!DOCTYPE html><title>Just a moment</title>')).code).toBe('blocked');
    expect(classifyError({ code: -32001, message: 'Request timed out' }).code).toBe('timeout');
    expect(classifyError(new Error('???')).code).toBe('unknown');
  });

  it('mensagens sempre em português', () => {
    expect(classifyError({ code: 401 }).message).toBe('Sua chave da Epidemic Sound é inválida ou expirou.');
    expect(classifyError(new Error('fetch failed')).message).toBe('Sem conexão com a internet. Verifique a rede e tente de novo.');
    expect(classifyError(new Error('HTTP 429')).message).toBe('Muitas buscas seguidas. Tente de novo em alguns minutos.');
  });

  it('erros GraphQL da ferramenta: o código manda', () => {
    const gql = (code: string, extra = '') =>
      ({ isError: true, content: [{ type: 'text', text: `{"errors":[{"message":"x","extensions":{"code":"${code}"${extra}}}],"data":null}` }] }) as ToolResultLike;
    expect(classifyToolResult(gql('RETRY_LATER', ',"retryAfterSeconds":30'), 'search').message).toBe('Muitas buscas seguidas. Tente de novo em 30 segundos.');
    expect(classifyToolResult(gql('RETRY_LATER'), 'download')).toMatchObject({ code: 'rate', message: expect.stringMatching(/downloads .* temporariamente indisponíveis/) });
    expect(classifyToolResult(gql('UNAUTHENTICATED'), 'search').code).toBe('auth');
    expect(classifyToolResult(gql('FORBIDDEN'), 'download').code).toBe('nosub');
    expect(classifyToolResult(gql('FORBIDDEN'), 'search').code).toBe('unknown');
    expect(classifyToolResult(gql('NOT_FOUND'), 'preview').code).toBe('unavailable');
    expect(classifyToolResult(REAL_VALIDATION_ERROR, 'search').code).toBe('unknown');
  });

  it('erros só com texto (plano B)', () => {
    expect(classifyToolError('Rate limit exceeded', 'search').code).toBe('rate');
    expect(classifyToolError('This action requires an active subscription', 'download').code).toBe('nosub');
    expect(classifyToolError('Forbidden', 'search').code).toBe('unknown');
    expect(classifyToolError('Sound effect not found', 'download').code).toBe('unavailable');
  });
});

// ---------- chave ----------

const fakeCrypto = (available = true): CryptoLike => ({
  isEncryptionAvailable: () => available,
  encryptString: (s) => Buffer.from([...Buffer.from(s, 'utf8')].map((b) => b ^ 0x5a)),
  decryptString: (b) => Buffer.from([...b].map((x) => x ^ 0x5a)).toString('utf8'),
});

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'deck-epidemic-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('cofre da chave', () => {
  it('salva cifrado: a chave não aparece em nenhum arquivo de texto', async () => {
    const store = new KeyStore(path.join(dir, 'epidemic-key.bin'), fakeCrypto());
    await store.save('es_live_SEGREDO_1234');
    for (const f of await fs.readdir(dir)) {
      expect((await fs.readFile(path.join(dir, f))).toString('utf8')).not.toContain('SEGREDO');
    }
    expect(await new KeyStore(path.join(dir, 'epidemic-key.bin'), fakeCrypto()).load()).toBe('es_live_SEGREDO_1234');
    expect(await store.last4()).toBe('1234');
    await store.remove();
    expect(await store.load()).toBeNull();
  });

  it('sem cofre seguro no sistema, recusa salvar', async () => {
    const store = new KeyStore(path.join(dir, 'k.bin'), fakeCrypto(false));
    await expect(store.save('x')).rejects.toMatchObject({ code: 'insecure' });
  });
});

// ---------- serviço ----------

function fakeConnection(handlers: Partial<Record<string, (args: Record<string, unknown>) => ToolResultLike>>) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const conn: McpConnection = {
    listTools: async () => TOOLS,
    callTool: async (name, args) => {
      calls.push({ name, args });
      const h = handlers[name];
      if (!h) throw new Error('ferramenta não simulada');
      return h(args);
    },
    close: async () => {},
  };
  return { conn, calls };
}

async function serviceWith(opts: {
  key?: string | null;
  connect?: () => Promise<McpConnection>;
  fetchFn?: (url: string) => Promise<Response>;
}) {
  const store = new KeyStore(path.join(dir, 'epidemic-key.bin'), fakeCrypto());
  if (opts.key !== null) await store.save(opts.key ?? 'chave-de-teste-9999');
  return new EpidemicService({
    keyStore: store,
    dataDir: dir,
    connect: opts.connect ?? (async () => fakeConnection({}).conn),
    fetchFn: opts.fetchFn,
  });
}

describe('serviço da Epidemic Sound', () => {
  it('chave válida → Conectado; chave recusada (401) → inválida; sem rede → sem conexão', async () => {
    const ok = await serviceWith({});
    expect(await ok.testKey()).toMatchObject({ hasKey: true, last4: '9999', state: 'connected' });

    const bad = await serviceWith({ connect: async () => Promise.reject({ code: 401, message: 'HTTP 401' }) });
    expect((await bad.testKey()).state).toBe('invalid');

    const off = await serviceWith({ connect: async () => Promise.reject(new TypeError('fetch failed')) });
    expect((await off.testKey()).state).toBe('offline');
  });

  it('sem chave: estado "none" e busca recusada com nokey', async () => {
    const s = await serviceWith({ key: null });
    expect((await s.status()).state).toBe('none');
    await expect(s.search('aplausos', 'soundEffect')).rejects.toMatchObject({ code: 'nokey' });
  });

  it('busca vazia não chama o MCP', async () => {
    const connect = vi.fn(async () => fakeConnection({}).conn);
    const s = await serviceWith({ connect });
    await expect(s.search('   ', 'soundEffect')).rejects.toMatchObject({ code: 'empty' });
    expect(connect).not.toHaveBeenCalled();
  });

  it('busca com query.term, devolve tipos do app (sem link) e guarda em cache', async () => {
    const fc = fakeConnection({ SearchSoundEffects: () => SFX });
    const s = await serviceWith({ connect: async () => fc.conn });
    const r = await s.search(' Aplausos ', 'soundEffect');
    expect(fc.calls[0]).toEqual({ name: 'SearchSoundEffects', args: { query: { term: 'Aplausos' }, first: 20 } });
    expect(r[0]).toEqual({ id: ID1, title: 'Crowds, Applause, Medium Size, Indoor, Close 04', type: 'soundEffect', durationSec: 7.681, hasPreview: true });
    expect('previewUrl' in r[0]).toBe(false);
    await s.search('aplausos', 'soundEffect');
    expect(fc.calls).toHaveLength(1);
  });

  it('erro da ferramenta vira código do app (inclusive o erro real de validação)', async () => {
    const rate = fakeConnection({ SearchSoundEffects: () => ({ isError: true, content: [{ type: 'text', text: '{"errors":[{"message":"slow","extensions":{"code":"RETRY_LATER"}}]}' }] }) });
    await expect((await serviceWith({ connect: async () => rate.conn })).search('x', 'soundEffect')).rejects.toMatchObject({ code: 'rate' });
    const bad = fakeConnection({ SearchSoundEffects: () => REAL_VALIDATION_ERROR });
    await expect((await serviceWith({ connect: async () => bad.conn })).search('x', 'soundEffect')).rejects.toMatchObject({ code: 'unknown' });
  });

  it('link da prévia: vem da última busca; sem cache, busca a faixa pelo id', async () => {
    const fc = fakeConnection({ SearchSoundEffects: (args) => ('filter' in args ? BY_ID : SFX) });
    const s = await serviceWith({ connect: async () => fc.conn });
    const url = await s.previewUrl({ id: ID1, type: 'soundEffect' });
    expect(url).toBe(PREVIEW1);
    expect(fc.calls[0].args).toEqual({ filter: { soundEffectIDs: [ID1] }, first: 1 });
    await s.previewUrl({ id: ID1, type: 'soundEffect' });
    expect(fc.calls).toHaveLength(1);
  });

  it('faixa que não volta na busca por id → indisponível', async () => {
    const fc = fakeConnection({ SearchSoundEffects: () => ({ content: [{ type: 'text', text: '{"data":{"soundEffects":{"nodes":[]}}}' }] }) });
    const s = await serviceWith({ connect: async () => fc.conn });
    await expect(s.previewUrl({ id: 'sumiu', type: 'soundEffect' })).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('prévia expirada (403): pede um link novo pelo id uma vez', async () => {
    const fc = fakeConnection({ SearchSoundEffects: (args) => ('filter' in args ? BY_ID : SFX) });
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response('expirado', { status: 403 }))
      .mockResolvedValueOnce(new Response('audio', { status: 200, headers: { 'content-type': 'audio/mpeg' } }));
    const s = await serviceWith({ connect: async () => fc.conn, fetchFn });
    await s.search('aplausos', 'soundEffect');
    const res = await s.fetchPreview('soundEffect', ID1, null);
    expect(res.status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fc.calls.map((c) => c.args)).toEqual([{ query: { term: 'aplausos' }, first: 20 }, { filter: { soundEffectIDs: [ID1] }, first: 1 }]);
  });

  it('download (conta paga): pede MP3, baixa o assetUrl e salva <dados>/epidemic/<id>.mp3 com progresso', async () => {
    const fc = fakeConnection({
      DownloadSoundEffect: () => ({ content: [{ type: 'text', text: '{"data":{"soundEffectDownload":{"assetUrl":"https://files.example.com/x?sig=1"}}}' }] }),
    });
    const body = Buffer.alloc(1000, 7);
    // Link assinado sem extensão e com tipo genérico: vale o formato pedido (MP3).
    const fetchFn = vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': 'application/octet-stream', 'content-length': '1000' } }));
    const s = await serviceWith({ connect: async () => fc.conn, fetchFn });
    const progress: (number | null)[] = [];
    const p = await s.download({ id: ID1, type: 'soundEffect' }, (f) => progress.push(f));
    expect(p).toBe(path.join(dir, 'epidemic', `${ID1}.mp3`));
    expect((await fs.readFile(p)).length).toBe(1000);
    expect(fc.calls[0]).toEqual({ name: 'DownloadSoundEffect', args: { id: ID1, options: { fileType: 'MP3' } } });
    expect(fetchFn).toHaveBeenCalledWith('https://files.example.com/x?sig=1');
    expect(progress.at(-1)).toBe(1);
    expect((await s.status()).account).toBe('paid');
  });

  it('download recusado (resposta real da conta gratuita) → nosub, conta gratuita e nenhum arquivo', async () => {
    const fc = fakeConnection({ DownloadSoundEffect: () => DOWNLOAD_FORBIDDEN });
    const s = await serviceWith({ connect: async () => fc.conn });
    await expect(s.download({ id: ID1, type: 'soundEffect' })).rejects.toMatchObject({ code: 'nosub' });
    expect(fc.calls[0].args).toEqual({ id: ID1, options: { fileType: 'MP3' } });
    expect((await s.status()).account).toBe('free');
    expect(await fs.readdir(path.join(dir, 'epidemic')).catch(() => [])).toEqual([]);
  });

  it('formato diferente do pedido: erro e nenhum arquivo pela metade', async () => {
    const fc = fakeConnection({ DownloadSoundEffect: () => ({ structuredContent: { assetUrl: 'https://files.example.com/x.flac' } }) });
    const fetchFn = async () => new Response('flac', { status: 200, headers: { 'content-type': 'audio/flac' } });
    const s = await serviceWith({ connect: async () => fc.conn, fetchFn });
    await expect(s.download({ id: 'x', type: 'soundEffect' })).rejects.toMatchObject({ code: 'format' });
    const files = await fs.readdir(path.join(dir, 'epidemic')).catch(() => []);
    expect(files).toEqual([]);
  });

  it('limpeza: apaga downloads que nenhuma tecla usa', async () => {
    const s = await serviceWith({});
    await fs.mkdir(path.join(dir, 'epidemic'), { recursive: true });
    await fs.writeFile(path.join(dir, 'epidemic', 'usado.mp3'), 'a');
    await fs.writeFile(path.join(dir, 'epidemic', 'velho.mp3'), 'b');
    expect(await s.cleanup([path.join(dir, 'epidemic', 'usado.mp3')])).toBe(1);
    expect(await fs.readdir(path.join(dir, 'epidemic'))).toEqual(['usado.mp3']);
  });

  it('remover a chave volta ao estado inicial', async () => {
    const s = await serviceWith({});
    await s.testKey();
    expect(await s.removeKey()).toMatchObject({ hasKey: false, last4: '', state: 'none' });
  });
});

// ---------- função Tocar áudio com fonte online ----------

describe('Tocar áudio com faixa da Epidemic Sound', () => {
  const ep = { id: 'sfx-1', type: 'soundEffect' as const, title: 'Crowd Applause Large', mode: 'preview' as const, localPath: null, query: 'aplausos' };
  const preview: AudioOptions = { source: 'epidemic', path: '', epidemic: ep, volume: 0.8, loop: false };

  it('valida, sugere o texto buscado como rótulo e mostra a nuvem', () => {
    expect(audioFunction.validate(preview)).toBeNull();
    expect(audioFunction.validate({ ...preview, epidemic: null })).toMatch(/Buscar online/);
    expect(audioFunction.suggestLabel!(preview)).toBe('aplausos');
    expect(audioFunction.badge!({ fn: 'audio', options: preview })).toEqual({ icon: 'cloud', sub: 'Prévia online', online: true });
    const dl = { ...preview, epidemic: { ...ep, mode: 'download' as const, localPath: '/d/epidemic/sfx-1.mp3' } };
    expect(audioFunction.badge!({ fn: 'audio', options: dl })).toBeNull();
  });

  it('prévia: resolve no processo principal e toca pela referência deck-media', async () => {
    const host = fakeHost();
    const audio = fakeAudio();
    await audioFunction.run({ fn: 'audio', options: preview }, ctxWith(host, audio));
    expect(host.epidemicPreparePreview).toHaveBeenCalledWith({ id: 'sfx-1', type: 'soundEffect', title: 'Crowd Applause Large', query: 'aplausos' });
    expect(audio.start).toHaveBeenCalledWith('b1:0', ['epidemic:soundEffect:sfx-1'], { volume: 0.8, loop: false });
  });

  it('sem internet: não toca e marca a tecla com o aviso do PRD', async () => {
    const host = fakeHost();
    (host.epidemicPreparePreview as any).mockRejectedValue(Object.assign(new Error('x'), { code: 'offline' }));
    const audio = fakeAudio();
    const err = await audioFunction.run({ fn: 'audio', options: preview }, ctxWith(host, audio)).catch((e) => e);
    expect(err).toBeInstanceOf(KeyRunError);
    expect(err.message).toBe('Sem internet: esta tecla toca uma prévia online da Epidemic Sound.');
    expect(err.issue.short).toBe('Sem internet');
    expect(audio.start).not.toHaveBeenCalled();
  });

  it('faixa removida do catálogo: alerta "não está mais disponível"', async () => {
    const host = fakeHost();
    (host.epidemicPreparePreview as any).mockRejectedValue(Object.assign(new Error('x'), { code: 'unavailable' }));
    const err = await audioFunction.run({ fn: 'audio', options: preview }, ctxWith(host)).catch((e) => e);
    expect(err.message).toBe('Esta faixa não está mais disponível. Escolha outra.');
  });

  it('arquivo baixado toca como arquivo local; se sumir, oferece "Baixar de novo"', async () => {
    const localPath = '/d/epidemic/sfx-1.mp3';
    const dl: AudioOptions = { ...preview, epidemic: { ...ep, mode: 'download', localPath } };
    const audio = fakeAudio();
    await audioFunction.run({ fn: 'audio', options: dl }, ctxWith(fakeHost({ [localPath]: 10 }), audio));
    expect(audio.start).toHaveBeenCalledWith('b1:0', [localPath], { volume: 0.8, loop: false });

    const host = fakeHost({});
    const issue = await audioFunction.check!({ fn: 'audio', options: dl }, ctxWith(host));
    expect(issue?.action?.label).toBe('Baixar de novo');
    const patch = await issue!.action!.run(ctxWith(host));
    expect(patch).toEqual({ epidemic: { ...ep, mode: 'download', localPath: '/data/epidemic/x.mp3' } });
  });

  it('sem chave salva: a tecla pede para conectar a Epidemic Sound', async () => {
    const host = fakeHost();
    (host.epidemicStatus as any).mockResolvedValue({ hasKey: false, last4: '', state: 'none', account: 'unknown' });
    const opened = vi.fn();
    const issue = await audioFunction.check!({ fn: 'audio', options: preview }, { ...ctxWith(host), openSettings: opened });
    expect(issue?.short).toBe('Conecte a Epidemic Sound');
    await issue!.action!.run({ ...ctxWith(host), openSettings: opened });
    expect(opened).toHaveBeenCalled();
  });
});

describe('código do erro através do contextBridge', () => {
  it('a mensagem codificada pelo preload volta com code', async () => {
    const api = withErrorCodes({
      falha: async () => {
        throw new Error(`${CODE_MARK}offline${CODE_MARK}Sem conexão com a internet.`);
      },
      normal: async () => {
        throw new Error('outra coisa');
      },
      sync: () => 42,
    });
    await expect(api.falha()).rejects.toMatchObject({ code: 'offline', message: 'Sem conexão com a internet.' });
    await expect(api.normal()).rejects.toThrow('outra coisa');
    expect(api.sync()).toBe(42);
    expect(decodeError(new Error(`Error invoking remote method 'x': Error: ${CODE_MARK}auth${CODE_MARK}Chave`))).toMatchObject({ code: 'auth', message: 'Chave' });
  });
});

describe('referência de mídia', () => {
  it('ida e volta e URL do protocolo', () => {
    expect(parseEpidemicMediaRef(epidemicMediaRef('music', 'rec:1/2'))).toEqual({ type: 'music', id: 'rec:1/2' });
    expect(mediaUrl('epidemic:soundEffect:sfx-1')).toMatch(/^deck-media:\/\/e\/soundEffect\/[A-Za-z0-9_-]+$/);
    expect(mediaUrl('C:/Sons/a.mp3')).toMatch(/^deck-media:\/\/f\//);
  });

  it('EpidemicError guarda o código', () => {
    expect(new EpidemicError('rate')).toMatchObject({ code: 'rate', message: 'Muitas buscas seguidas. Tente de novo em alguns minutos.' });
  });
});
