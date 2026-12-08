// Grava respostas reais do MCP da Epidemic Sound para os testes (PRD 0002, seção 7).
//
// Uso (a chave fica só na variável de ambiente desta janela do terminal):
//   $env:EPIDEMIC_SOUND_MCP_API_KEY = "<sua chave>"
//   npm.cmd run epidemic:record -- aplausos
//
// Saída:
//   docs/epidemic-tools.json                           tools/list (nomes, parâmetros e schemas)
//   tests/fixtures/epidemic/real-search-sfx.json       SearchSoundEffects { query: { term } }
//   tests/fixtures/epidemic/real-search-music.json     SearchRecordings  { query: { term } }
//   tests/fixtures/epidemic/real-search-by-id.json     SearchSoundEffects { filter: { soundEffectIDs } }
//   tests/fixtures/epidemic/real-download-sfx.json     DownloadSoundEffect (link ou erro de conta gratuita)
// Nada disso contém a chave. A parte assinada dos links (depois do "?") é removida antes de gravar.
// O download NÃO baixa o arquivo: só grava a resposta da ferramenta.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { mkdirSync, writeFileSync } from 'node:fs';

const key = process.env.EPIDEMIC_SOUND_MCP_API_KEY;
if (!key) {
  console.error('Defina EPIDEMIC_SOUND_MCP_API_KEY com a sua chave (Account → API keys) e rode de novo.');
  process.exit(1);
}
const term = process.argv.slice(2).join(' ') || 'aplausos';

const transport = new StreamableHTTPClientTransport(new URL('https://www.epidemicsound.com/a/mcp-service/mcp'), {
  requestInit: { headers: { Authorization: `Bearer ${key}` } },
});
const client = new Client({ name: 'deck-virtual-recorder', version: '0.2.0' });

try {
  await client.connect(transport);
} catch (e) {
  console.error('Não foi possível conectar:', e?.message ?? e);
  console.error('Se aparecer HTTP 401, a chave é inválida, expirou ou foi criada no Developer Portal (não serve aqui).');
  process.exit(1);
}

const tools = [];
let cursor;
do {
  const page = await client.listTools(cursor ? { cursor } : undefined);
  tools.push(...page.tools);
  cursor = page.nextCursor;
} while (cursor);
mkdirSync('docs', { recursive: true });
writeFileSync('docs/epidemic-tools.json', JSON.stringify(tools, null, 2));
console.log(`docs/epidemic-tools.json: ${tools.length} ferramentas`);

// Remove assinaturas de links (?...) em qualquer lugar da resposta, inclusive dentro de texto JSON.
const redact = (s) => s.replace(/(https?:\/\/[^\s"'?]+)\?[^\s"']*/g, '$1?REMOVIDO');
const save = (file, res) => {
  writeFileSync(`tests/fixtures/epidemic/${file}`, redact(JSON.stringify(res, null, 2)));
  console.log(`  → tests/fixtures/epidemic/${file}${res.isError ? ' (erro)' : ''}`);
};
mkdirSync('tests/fixtures/epidemic', { recursive: true });

const call = async (name, args) => {
  try {
    return await client.callTool({ name, arguments: args });
  } catch (e) {
    return { isError: true, content: [{ type: 'text', text: `FALHA NO CLIENTE: ${e?.message ?? e}` }] };
  }
};

const firstId = (res, key) => {
  for (const c of res.content ?? []) {
    try {
      const find = (v) => {
        if (!v || typeof v !== 'object') return null;
        if (Array.isArray(v.nodes)) return v.nodes[0]?.[key]?.id ?? null;
        for (const x of Object.values(v)) { const r = find(x); if (r) return r; }
        return null;
      };
      const id = find(c.text ? JSON.parse(c.text) : null) ?? find(res.structuredContent);
      if (id) return id;
    } catch { /* texto livre */ }
  }
  return null;
};

console.log(`SearchSoundEffects("${term}")`);
const sfx = await call('SearchSoundEffects', { query: { term }, first: 3 });
save('real-search-sfx.json', sfx);

console.log(`SearchRecordings("${term}")`);
save('real-search-music.json', await call('SearchRecordings', { query: { term }, first: 3 }));

const id = firstId(sfx, 'soundEffect');
if (id) {
  console.log(`SearchSoundEffects(filter.soundEffectIDs = [${id}])`);
  save('real-search-by-id.json', await call('SearchSoundEffects', { filter: { soundEffectIDs: [id] }, first: 1 }));
  console.log('DownloadSoundEffect (só a resposta; o arquivo não é baixado)');
  save('real-download-sfx.json', await call('DownloadSoundEffect', { id, options: { fileType: 'MP3' } }));
} else {
  console.log('  Nenhum id encontrado na busca; busca por id e download não foram testados.');
}

await client.close();
console.log('Pronto. Avise para o adaptador ser conferido com estas respostas.');
