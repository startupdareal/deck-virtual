# Deck Virtual

App desktop (Windows e macOS) com uma grade de 15 teclas programáveis para streamers. Implementa a v1 do PRD `0001-prd-deck-virtual.md`, seguindo o layout do protótipo "Deck Virtual" (deck à esquerda, painel de configuração à direita, barra de topo com Usar/Configurar e Parar tudo).

## Como rodar

Requer **Node.js 20 ou mais novo**.

```powershell
npm install
npm start          # compila e abre o app
npm test           # testes automatizados
npm run typecheck  # checagem de tipos
npm run dist:win   # instalador Windows (release/)
npm run dist:mac   # instalador macOS (rode num Mac)
```

## Estrutura

```
src/
  main/            processo principal: janela, bandeja, atalhos globais, arquivos, config, envio de teclas
    main.ts        janela, bandeja, IPC
    config.ts      carregar/salvar (escrita atômica, debounce de 300 ms, recuperação de arquivo corrompido)
    files.ts       lista .mp3/.wav da pasta e subpastas em ordem natural
    media.ts       protocolo deck-media:// que serve os áudios para a interface
    shortcuts.ts   atalhos globais (globalShortcut)
    sendKeys.ts    envia combinações de teclas (PowerShell no Windows, osascript no macOS)
  preload/         ponte segura (contextIsolation) — expõe window.deck
  renderer/        interface em Preact: deck, painel, barra de topo, motor de áudio
  functions/       uma função por arquivo + registry.ts
  shared/          tipos, padrões/normalização/migração, atalhos, caminhos
tests/             testes (Vitest)
```

## Como adicionar uma função nova

1. Crie `src/functions/minhaFuncao.ts` exportando um objeto `DeckFunction` (veja `src/functions/types.ts`): `id`, `name`, `icon`, `defaultOptions`, `fields`, `validate()` e `run()`. Opcionais: `stop`/`isActive` (funções que "tocam"), `check` (problemas persistentes, como arquivo ausente), `prepare` e `suggestLabel`.
2. Os campos do painel são declarados em `fields` usando os tipos existentes (`audioFile`, `playlist`, `url`, `path`, `keyCombo`, `volume`, `checkbox`).
3. Inclua o módulo em `BUILTIN_FUNCTIONS` (`src/functions/index.ts`).

O deck e o painel não conhecem nenhuma função pelo nome; só leem o registro.

## Decisões e limitações da v1

- **Enviar atalho de teclado** não usa biblioteca nativa (era o maior risco técnico do PRD). No Windows, um processo PowerShell fica aberto e chama `keybd_event` da `user32.dll`; antes de enviar, ele espera você soltar as teclas do atalho global que disparou a tecla (até 1 s). No macOS, usa `osascript`/System Events e depende da permissão de Acessibilidade.
  - Clicar na tecla com o mouse envia a combinação para o próprio Deck Virtual (ele está em foco). Para mandar ao jogo/OBS, use o atalho global da tecla.
  - Jogos com anti-cheat ou que leem o teclado em baixo nível podem ignorar teclas simuladas.
- **Saída de áudio** é global (Questão em aberto 2). Os nomes dos dispositivos vêm do Chromium.
- **Atalhos globais no macOS:** o sistema às vezes aceita registrar um atalho que outro app já usa, sem avisar. Nesse caso o aviso "já está em uso" pode não aparecer.
- **Assinatura:** para a permissão de Acessibilidade funcionar sem atrito no macOS, o app precisa ser assinado (configure o certificado no electron-builder). Ícones de app/instalador ainda não foram desenhados (o ícone da bandeja é gerado em código).
- **Cópias automáticas:** antes de sobrescrever o `config.json`, o app guarda uma cópia na pasta `backups/` do projeto (ao lado do `run.bat`; no app instalado, na pasta de dados) ao abrir e, enquanto você edita, no máximo a cada 10 minutos. Ficam as 10 mais recentes, e cópias iguais à anterior não são repetidas. Para restaurar, use Configurações → Cópias automáticas; antes de restaurar, o app guarda uma cópia do estado atual.
- A configuração fica em `config.json` na pasta de dados do app (`%APPDATA%\Deck Virtual` no Windows, `~/Library/Application Support/Deck Virtual` no macOS).

## Buscar online na Epidemic Sound (PRD 0002)

Na função **Tocar áudio**, o botão **Buscar online** busca músicas e efeitos sonoros na Epidemic Sound pelo MCP oficial, com a chave de API do próprio usuário.

- **Chave:** Configurações → Epidemic Sound. Fica cifrada pelo sistema (`safeStorage`, em `epidemic-key.bin` na pasta de dados), nunca no `config.json` nem nas exportações, e nunca volta para a interface.
- **Onde roda:** tudo no processo principal (`src/main/epidemic/`). A interface pede busca, prévia e download por IPC. A prévia toca por `deck-media://e/...`: o processo principal busca o link e repassa o áudio.
- **Conta paga:** **Usar** baixa o arquivo para `<pasta de dados>/epidemic/<id>.mp3|wav`. **Conta gratuita** (ou download recusado): a tecla guarda a prévia online (ícone de nuvem, "Prévia online").
- **Configuração v2:** teclas de áudio ganham `source` (`local` ou `epidemic`). Arquivos v1 são migrados sozinhos.

### Formato real do MCP

O adaptador [src/main/epidemic/adapter.ts](src/main/epidemic/adapter.ts) segue o `tools/list` real ([docs/epidemic-tools.json](docs/epidemic-tools.json)) e foi conferido com respostas reais ([tests/fixtures/epidemic/](tests/fixtures/epidemic/README.md)):

- **Busca:** `{ query: { term }, first: 20 }`. A busca entende português ("aplausos" encontra "Crowds, Applause…").
- **Prévia:** `audioFile.lqmp3Url`, um MP3 no CDN público da Epidemic Sound. Para renovar o link, o app busca a faixa pelo id (`filter.soundEffectIDs` / `recordingIDs`).
- **Download:** `{ id, options: { fileType: "MP3" } }` (músicas também `stemType: "FULL"`), que devolve `{ assetUrl }`. Na conta gratuita vem o erro `FORBIDDEN`, e o app passa a usar a prévia online.
- **Erros:** formato GraphQL com `extensions.code` (`RETRY_LATER` com `retryAfterSeconds`, `FORBIDDEN`, etc.).

Questões em aberto do PRD respondidas: **formato do download** (dá para escolher; o app pede MP3) e **tipo de conta** (descoberto no primeiro download: `FORBIDDEN` = sem assinatura). Ainda falta confirmar nos termos da Epidemic Sound se é permitido guardar prévias em cache e se tocar a prévia numa live é coberto pela conta gratuita, e gravar um download com conta paga.

## Repetir a cada X minutos (PRD 0003)

No painel da tecla, **Repetir a cada** (Desligado, 1, 3, 5, 15, 30 min ou Outro, de 1 a 240) faz a tecla disparar sozinha.

- **Agendador** em [src/main/repeat/scheduler.ts](src/main/repeat/scheduler.ts), no processo principal: relógio fixo (`início + n × intervalo`), relógio monotônico, verificação 4 vezes por segundo. Depois de suspender o computador, dispara no máximo uma vez. A interface só mostra o que ele manda.
- **Contagem:** começa ao ligar (a primeira repetição vem depois de X minutos). Apertar a tecla à mão não muda a contagem. Trocar o intervalo, duplicar ou mover a tecla reinicia (cada contagem tem um `repeatId`).
- **Som ainda tocando:** a repetição pula o ciclo, sem cortar o som. Uma tecla com problema avisa uma única vez.
- **Repetições não tocam por cima de outro som** ([src/renderer/repeatQueue.ts](src/renderer/repeatQueue.ts)): se uma repetição de som dispara enquanto outro som de tecla toca (ou duas disparam juntas), ela entra numa fila e toca quando o som atual acabar, na ordem em que disparou. A tecla mostra "Na fila" e a lista de repetições também. Cada tecla entra na fila uma vez só. Apertar a tecla à mão toca na hora e a tira da fila. **Parar tudo**, pausar as repetições, desligar a repetição da tecla ou movê-la esvaziam ou atualizam a fila. Apertos à mão nunca esperam: dá para tocar vários sons juntos. Funções que não tocam som (abrir site, enviar atalho…) não passam pela fila. Um som em loop nunca termina, então as repetições esperam até ele ser parado.
- **Controles:** `Repetições (N)` abre a lista de todos os conjuntos; `Pausar/Retomar repetições`; `Parar tudo` também pausa; atalho global em Configurações. O estado pausado não é salvo: o app sempre abre com as repetições ativas e contagem nova.
- **Configuração v3:** teclas ganham `repeatMin` (0 = desligado) e a configuração ganha `repeatPauseShortcut`. Arquivos antigos são migrados sozinhos.

## Roteiro de teste manual (rodar em Windows e macOS)

1. **Áudio:** escolha uma pasta com `.mp3`, `.MP3`, `.wav` e outros arquivos; só os áudios aparecem, em ordem natural. Ligue um arquivo a uma tecla; o rótulo é preenchido com o nome. Em Usar, aperte: toca e a tecla fica preenchida com barra de progresso. Aperte de novo: para e a barra volta a zero.
2. **Vários sons:** dispare 3 teclas juntas; as três tocam; Parar tudo interrompe as três. A barra de conjuntos mostra o ponto de "tocando".
3. **Volume:** mude o volume com o som tocando; o volume muda na hora.
4. **Playlist:** monte 3 itens, reordene, toque; a tecla mostra "1/3", "2/3"…
5. **Saída:** em Configurações, escolha um cabo de áudio virtual; o som não sai mais no padrão. Desconecte o dispositivo: o app volta ao padrão e avisa.
6. **Atalhos globais:** grave `Ctrl+Alt+1` numa tecla, deixe um jogo ou o OBS em tela cheia e em foco, aperte o atalho: o som toca. Grave o mesmo atalho em outra tecla: o app pergunta se deve mover. Grave um atalho já usado por outro programa: aparece "Esse atalho já está em uso por outro programa.".
7. **Persistência:** configure 3 conjuntos, feche pelo menu da bandeja (Sair) e reabra: tudo igual, inclusive volumes, cores, atalhos, posição e tamanho da janela. Renomeie um áudio fora do app e reabra: a tecla mostra "Arquivo não encontrado" e o painel oferece "Escolher outro arquivo".
8. **Arquivo corrompido:** com o app fechado, estrague o `config.json`; ao abrir, o app avisa, começa do padrão e deixa `config.corrompido-<data>.json` na pasta.
9. **Outras funções:** Abrir site (recusa `www.site.com` e `file:`), Abrir programa ou arquivo, Enviar atalho (ex.: o atalho de mudo do OBS, disparado pelo atalho global), Parar todos os sons.
10. **macOS:** sem a permissão de Acessibilidade, a tecla de Enviar atalho mostra o aviso e o botão que abre a tela de permissão.
11. **Bandeja:** fechar a janela mantém o app na bandeja e os atalhos funcionando.
