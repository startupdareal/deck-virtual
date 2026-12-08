# Respostas reais da Epidemic Sound (MCP) usadas nos testes

Gravadas em 01/12/2026 com `npm.cmd run epidemic:record -- aplausos`, com uma **conta gratuita**. Nenhum arquivo contém a chave.

| Arquivo | O que é |
|---|---|
| `docs/epidemic-tools.json` (raiz do projeto) | `tools/list` completo: 16 ferramentas, parâmetros e tipos GraphQL. |
| `real-search-sfx.json` | `SearchSoundEffects { query: { term: "aplausos" }, first: 3 }`. Envelope `data.soundEffects.nodes[].soundEffect`. |
| `real-search-music.json` | `SearchRecordings { query: { term: "aplausos" }, first: 3 }`. Envelope `data.recordings.nodes[].recording`. |
| `real-search-by-id.json` | `SearchSoundEffects { filter: { soundEffectIDs: [id] }, first: 1 }`: usado para renovar o link da prévia. |
| `real-download-sfx.json` | `DownloadSoundEffect` na conta gratuita: erro `FORBIDDEN` ("You don't have permission to download this asset"). |
| `real-error-graphql-validation.json` | Erro `GRAPHQL_VALIDATION_FAILED` ao mandar `query` como texto. |

Ainda falta gravar um download com **conta paga** (`{ assetUrl }`). Para regravar tudo:

```powershell
$env:EPIDEMIC_SOUND_MCP_API_KEY = "<sua chave>"
npm.cmd run epidemic:record -- aplausos
```
