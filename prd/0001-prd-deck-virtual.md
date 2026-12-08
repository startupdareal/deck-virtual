# PRD: Deck Virtual — painel de teclas programáveis para streamers

| Campo | Valor |
|---|---|
| Versão do documento | 0.1 (rascunho) |
| Data | 01/12/2026 |
| Plataforma | App desktop (Windows e macOS) |
| Público do documento | Desenvolvedor(a) júnior que vai implementar a v1 |
| Protótipo de referência | Canvas "Deck Virtual" (protótipo interativo no navegador) |

> **Como ler este documento:** os requisitos estão numerados (RF-1, RF-2…) e marcados como **[Obrigatório]** (precisa estar na v1) ou **[Desejável]** (fazer se der tempo, sem bloquear o lançamento). Cada grupo de requisitos termina com **critérios de aceite**: são os testes que provam que aquela parte está pronta.

---

## 1. Introdução / Visão geral

O **Deck Virtual** é um app desktop que mostra na tela uma grade de teclas programáveis, inspirada nos controladores físicos de atalhos usados por streamers. Cada tecla recebe uma **função**. Apertar a tecla, com o mouse ou com um atalho de teclado, executa essa função.

A primeira função, que já existe no protótipo, é **tocar áudio**: o usuário escolhe uma pasta do computador, vê só os arquivos `.mp3` e `.wav` dela e liga um arquivo a uma tecla. A v1 também traz mais quatro funções (abrir site, abrir programa ou arquivo, enviar atalho de teclado e tocar playlist) e uma função de utilidade (parar todos os sons). A busca online de sons na Epidemic Sound tem um PRD próprio: `0002-prd-busca-epidemic-sound.md`.

**Problema que resolve:** durante uma live, o streamer precisa disparar vinhetas, efeitos sonoros e ações rápidas sem sair do jogo ou da cena, sem procurar arquivos em pastas e sem precisar comprar um controlador físico. Hoje isso exige alternar entre várias janelas e programas, o que gera atraso e erro ao vivo.

**Diferença em relação ao protótipo:** o protótipo roda no navegador e perde os arquivos ao recarregar a página. A versão desktop precisa **guardar toda a configuração entre sessões**, inclusive os arquivos escolhidos, e funcionar com **atalhos globais**, mesmo com outro programa em foco (o jogo ou o OBS, por exemplo).

---

## 2. Objetivos

1. Permitir disparar um som ou ação com **1 clique ou 1 atalho de teclado**, com resposta percebida como instantânea.
2. Permitir configurar uma tecla de áudio do zero em **menos de 30 segundos**.
3. **Manter toda a configuração** ao fechar e reabrir o app, sem nenhum passo extra do usuário.
4. Funcionar em **segundo plano**, enquanto o usuário está no jogo ou no OBS.
5. Entregar as **6 funções iniciais**: Tocar áudio, Playlist, Abrir site, Abrir programa ou arquivo, Enviar atalho de teclado e Parar todos os sons.
6. Organizar o código para que uma **nova função** possa ser adicionada sem alterar a lógica do deck (arquitetura de funções "plugáveis").

---

## 3. Histórias de usuário

**Deck e organização**
- Como streamer, quero organizar minhas teclas em **conjuntos** (por exemplo "Efeitos", "Músicas", "Cenas") para achar rápido o que preciso em cada momento da live.
- Como streamer, quero **fechar e reabrir o app** e encontrar tudo do jeito que deixei, para não precisar configurar de novo antes de cada live.

**Áudio**
- Como streamer, quero **apertar uma tecla e ouvir uma vinheta** na hora, para reagir ao chat sem perder o ritmo.
- Como streamer, quero **apertar a mesma tecla de novo para parar** o som, caso eu tenha disparado na hora errada.
- Como streamer, quero **escolher uma pasta de efeitos** e ver só os arquivos de áudio dela, para não me perder no meio de outros arquivos.
- Como streamer, quero **escolher em qual saída de áudio** os sons tocam (por exemplo um cabo de áudio virtual), para que eles cheguem à live e não só ao meu fone.
- Como streamer, quero ajustar o **volume de cada tecla**, porque alguns efeitos são mais altos que outros.
- Como streamer, quero montar uma **playlist** numa tecla, para tocar várias músicas de fundo em sequência.

**Atalhos e outras ações**
- Como streamer, quero ligar um **atalho de teclado global** a cada tecla, para disparar sons enquanto estou no jogo, sem clicar no app.
- Como streamer, quero uma tecla que **abra um site** (minha página de doações, por exemplo), para não precisar digitar o endereço ao vivo.
- Como streamer, quero uma tecla que **abra um programa ou arquivo**, para iniciar o que preciso com um toque.
- Como streamer, quero uma tecla que **envie um atalho de teclado** para outro programa (como o atalho de "mudo" do OBS), para controlar outros apps a partir do deck.

**Erros**
- Como streamer, quero ser **avisado de forma clara** se um arquivo de áudio foi movido ou apagado, para corrigir antes que a live comece.

---

## 4. Requisitos funcionais

### 4.1 Deck e conjuntos

| # | Requisito | Prioridade |
|---|---|---|
| RF-1 | O deck mostra **15 teclas** numa grade de **5 colunas × 3 linhas**. | [Obrigatório] |
| RF-2 | As teclas ficam agrupadas em **conjuntos**. O app começa com 3 conjuntos ("Conjunto 1" a "Conjunto 3"). O usuário pode criar novos conjuntos até o limite de **8**. | [Obrigatório] |
| RF-3 | O usuário pode **renomear** um conjunto (até 20 caracteres) e **excluir** um conjunto. Excluir pede confirmação e não é permitido quando só resta 1 conjunto. | [Obrigatório] |
| RF-4 | A barra de conjuntos mostra, em cada um, quantas teclas têm função e um indicador quando algum som desse conjunto está tocando. | [Obrigatório] |
| RF-5 | Cada tecla mostra: número (01–15), ícone da função, rótulo (até 24 caracteres) e cor de destaque. Uma tecla sem função mostra o texto "Vazia" e um ícone de "+". | [Obrigatório] |
| RF-6 | O app tem dois modos, alternados por um seletor no topo: **Usar** (apertar uma tecla executa a função) e **Configurar** (clicar numa tecla seleciona ela para edição). | [Obrigatório] |
| RF-7 | Uma linha de status mostra "X/15 teclas atribuídas" ou, quando há sons tocando, "Tocando: <rótulos>". | [Obrigatório] |
| RF-8 | Um botão **Parar tudo** no topo interrompe todos os sons e playlists na hora. | [Obrigatório] |

**Critérios de aceite**
- Criar o 8º conjunto funciona. Depois disso, o botão "+" some ou fica desativado.
- No modo Configurar, clicar numa tecla **nunca** dispara a função dela.
- Excluir um conjunto remove as teclas dele e para os sons que estavam tocando nesse conjunto.

### 4.2 Painel de configuração da tecla

| # | Requisito | Prioridade |
|---|---|---|
| RF-9 | Ao selecionar uma tecla, um painel lateral mostra: conjunto e número da tecla, rótulo e função atual. | [Obrigatório] |
| RF-10 | O painel lista todas as funções disponíveis como botões de escolha. A opção **Nenhuma** desliga a tecla. | [Obrigatório] |
| RF-11 | Todas as funções compartilham estes campos: **rótulo**, **cor** (6 opções: Âmbar `#FFB224`, Turquesa `#2DD4BF`, Azul `#60A5FA`, Rosa `#F472B6`, Lima `#A3E635`, Violeta `#A78BFA`) e **atalho global** (ver 4.5). | [Obrigatório] |
| RF-12 | Abaixo dos campos comuns, o painel mostra os campos específicos da função escolhida (ver 4.3 e 4.4). | [Obrigatório] |
| RF-13 | O botão **Limpar tecla** devolve a tecla ao estado inicial (sem função, sem rótulo, cor Âmbar, volume 90%) e para o som dela, se estiver tocando. | [Obrigatório] |
| RF-14 | O botão **Testar** executa a função sem sair do modo Configurar. | [Obrigatório] |
| RF-15 | O usuário pode **arrastar uma tecla para outra posição**, inclusive para uma tecla de outro conjunto. Se o destino tiver função, as duas trocam de lugar. | [Desejável] |
| RF-16 | O usuário pode **duplicar** uma tecla para a próxima posição vazia. | [Desejável] |

### 4.3 Funções de áudio

**Função "Tocar áudio"**

| # | Requisito | Prioridade |
|---|---|---|
| RF-17 | O botão **Escolher pasta** abre o seletor de pastas do sistema. O app lista **todos os arquivos `.mp3` e `.wav`** da pasta e das subpastas (sem diferenciar maiúsculas de minúsculas na extensão), em ordem natural de caminho ("som2" vem antes de "som10"). | [Obrigatório] |
| RF-18 | Cada item da lista mostra: nome do arquivo, extensão (MP3 ou WAV), subpasta (se houver) e tamanho em MB. O arquivo ligado à tecla selecionada fica marcado. | [Obrigatório] |
| RF-19 | Se a pasta não tiver nenhum arquivo de áudio, o painel mostra "Nenhum arquivo .mp3 ou .wav nessa pasta." | [Obrigatório] |
| RF-20 | O botão **Arquivo avulso** permite escolher um único arquivo `.mp3` ou `.wav`. Qualquer outro formato mostra o erro "Escolha um arquivo .mp3 ou .wav." | [Obrigatório] |
| RF-21 | Ao ligar um arquivo, o rótulo é preenchido com o nome do arquivo sem extensão (cortado em 24 caracteres). Isso **só acontece se o usuário ainda não tiver editado o rótulo à mão**. | [Obrigatório] |
| RF-22 | Apertar a tecla **toca o arquivo do início**. Apertar de novo enquanto toca **para e volta ao início**. | [Obrigatório] |
| RF-23 | Vários sons de teclas diferentes podem tocar **ao mesmo tempo**. | [Obrigatório] |
| RF-24 | Cada tecla tem **volume próprio** de 0 a 100% (padrão 90%). Mudar o volume afeta o som que já está tocando. | [Obrigatório] |
| RF-25 | Enquanto toca, a tecla fica **preenchida com a cor dela**, mostra o ícone de "parar" e uma **barra de progresso** na base. | [Obrigatório] |
| RF-26 | O app lembra a última pasta escolhida e tem um botão **Atualizar lista** que lê a pasta de novo (para quando o usuário adiciona arquivos). | [Obrigatório] |
| RF-27 | Opção **Repetir (loop)** por tecla: o som recomeça sozinho ao terminar, até ser parado. | [Desejável] |

**Função "Playlist"**

| # | Requisito | Prioridade |
|---|---|---|
| RF-28 | O usuário monta uma lista ordenada de arquivos `.mp3`/`.wav`, usando a mesma lista de pasta do RF-17. Pode adicionar, remover e reordenar os itens. | [Obrigatório] |
| RF-29 | Apertar a tecla toca a lista **em sequência**, do primeiro item. Apertar de novo para tudo. Ao fim do último item, a reprodução para. | [Obrigatório] |
| RF-30 | Durante a reprodução, o rótulo secundário da tecla mostra o item atual ("2/7"). | [Obrigatório] |
| RF-31 | Opções **Aleatório** e **Repetir lista**. | [Desejável] |

**Saída de áudio (vale para todas as funções de áudio)**

| # | Requisito | Prioridade |
|---|---|---|
| RF-32 | Nas configurações gerais do app, o usuário escolhe o **dispositivo de saída de áudio** numa lista dos dispositivos do sistema. O padrão é "Padrão do sistema". | [Obrigatório] |
| RF-33 | Se o dispositivo escolhido for desconectado, o app volta para "Padrão do sistema" e mostra um aviso. | [Obrigatório] |

**Critérios de aceite (áudio)**
- Uma pasta com 200 arquivos misturados (`.mp3`, `.MP3`, `.wav`, `.jpg`, `.txt`) mostra só os arquivos de áudio, em ordem natural.
- Apertar uma tecla de áudio duas vezes seguidas: o som começa e para. A barra de progresso volta para zero.
- Três teclas tocando juntas: as três tocam, e **Parar tudo** interrompe as três.
- Escolher um cabo de áudio virtual como saída: o som não sai mais no dispositivo padrão.

### 4.4 Outras funções

| # | Função | Requisito | Prioridade |
|---|---|---|---|
| RF-34 | **Abrir site** | Campo de URL. Aceita só endereços `http://` e `https://`. Uma URL inválida mostra o erro "Digite um endereço que comece com http:// ou https://." Apertar a tecla abre o site no navegador padrão. | [Obrigatório] |
| RF-35 | **Abrir programa ou arquivo** | Botão para escolher um programa ou arquivo no computador. Apertar a tecla abre o item com o app padrão do sistema. Se o item não existir mais, aparece o erro "Programa ou arquivo não encontrado: <caminho>". | [Obrigatório] |
| RF-36 | **Enviar atalho de teclado** | Campo "Gravar atalho": o usuário clica e aperta a combinação (por exemplo `Ctrl+Shift+M`). Apertar a tecla do deck envia essa combinação para o programa que estiver em foco. | [Obrigatório] |
| RF-37 | **Enviar atalho de teclado** | No macOS, se o app não tiver permissão de Acessibilidade, a tecla mostra um aviso e um botão que abre a tela de permissão do sistema. | [Obrigatório] |
| RF-38 | **Parar todos os sons** | Função sem campos extras. Faz o mesmo que o botão **Parar tudo** (RF-8), mas pode ter atalho global. | [Obrigatório] |

**Arquitetura de funções**

| # | Requisito | Prioridade |
|---|---|---|
| RF-39 | Cada função é um **módulo independente**, registrado numa lista central (o "registro de funções"). Um módulo define: identificador, nome exibido, ícone, campos de configuração, validação e a ação executada ao apertar. | [Obrigatório] |
| RF-40 | O deck e o painel **não conhecem as funções pelo nome**: eles só leem o registro. Adicionar uma função nova = criar um módulo e registrá-lo, sem mexer no código do deck. | [Obrigatório] |

### 4.5 Atalhos globais

| # | Requisito | Prioridade |
|---|---|---|
| RF-41 | Cada tecla pode ter um **atalho global** (por exemplo `Ctrl+Alt+1`) que executa a função **mesmo com o app minimizado ou com outro programa em foco**. | [Obrigatório] |
| RF-42 | Atalhos globais funcionam nos dois modos (Usar e Configurar), porque o usuário normalmente está em outra janela. | [Obrigatório] |
| RF-43 | Se o usuário gravar um atalho que outra tecla já usa, o app avisa e pergunta se deve **mover** o atalho para a tecla nova. | [Obrigatório] |
| RF-44 | Se o sistema recusar o atalho (porque outro programa já o registrou), o app mostra o erro "Esse atalho já está em uso por outro programa." e não salva o atalho. | [Obrigatório] |
| RF-45 | Uma opção geral **Pausar atalhos globais** desliga todos os atalhos temporariamente. | [Desejável] |

**Critério de aceite:** com um jogo ou o OBS em tela cheia e em foco, apertar o atalho global de uma tecla de áudio toca o som.

### 4.6 Persistência (salvar entre sessões)

| # | Requisito | Prioridade |
|---|---|---|
| RF-46 | **Toda alteração é salva automaticamente**, sem botão "Salvar": conjuntos (nome e ordem), teclas (função, rótulo, cor, volume, caminhos de arquivos, URL, atalhos, opções), última pasta usada, dispositivo de saída e posição e tamanho da janela. | [Obrigatório] |
| RF-47 | Ao abrir o app, toda a configuração é restaurada exatamente como estava. Os sons **não** começam a tocar sozinhos. | [Obrigatório] |
| RF-48 | Os arquivos de áudio são guardados pelo **caminho absoluto** no computador. Os arquivos **não** são copiados. | [Obrigatório] |
| RF-49 | Se um arquivo guardado não existir mais (porque foi movido, apagado ou está num disco desconectado), a tecla mostra um **ícone de alerta** e o rótulo secundário "Arquivo não encontrado". Apertar a tecla não toca nada e mostra a mensagem com o caminho esperado. No painel aparece o botão **Escolher outro arquivo**. | [Obrigatório] |
| RF-50 | Se o arquivo de configuração estiver corrompido, o app faz uma cópia dele (`config.corrompido-<data>.json`), começa com a configuração padrão e avisa o usuário. | [Obrigatório] |
| RF-51 | **Exportar** e **Importar** a configuração como arquivo `.json`, para backup ou para levar a outro computador. | [Desejável] |

**Critérios de aceite**
- Configurar 3 conjuntos com teclas variadas, fechar o app, reabrir: tudo igual, inclusive volumes, cores e atalhos.
- Renomear um arquivo de áudio fora do app e reabrir: a tecla mostra "Arquivo não encontrado" e o app não trava.

### 4.7 Mensagens de erro

| # | Requisito | Prioridade |
|---|---|---|
| RF-52 | Todas as mensagens ficam em **português**, explicam o que aconteceu e o que fazer, aparecem no painel e somem sozinhas na próxima ação bem-sucedida. | [Obrigatório] |
| RF-53 | Uma falha numa tecla (arquivo com defeito, por exemplo) **nunca** impede as outras teclas de funcionarem. | [Obrigatório] |


---

## 5. Fora do escopo (Non-Goals)

A v1 **não** vai incluir:

- Integração direta com OBS ou Streamlabs (trocar cena, ligar fonte via WebSocket). Fica como candidata para a v2.
- Suporte a controladores físicos (Stream Deck real, controladores MIDI).
- Versão web, celular ou tablet, e controle remoto do deck pelo celular.
- Linux. A v1 cobre só Windows e macOS.
- Formatos de áudio além de `.mp3` e `.wav` (como `.ogg`, `.flac` e `.m4a`).
- Edição de áudio (cortar, fade, normalizar).
- Imagens ou ícones personalizados nas teclas. Na v1 a personalização é só cor e rótulo.
- Grade de tamanho configurável. A v1 tem sempre 5×3.
- Contas de usuário e sincronização na nuvem.
- Macros com várias ações em sequência numa mesma tecla.

---

## 6. Considerações de design

- **Referência visual:** o protótipo "Deck Virtual" no canvas. A versão desktop deve seguir o mesmo layout: deck à esquerda, painel de configuração à direita e barra de topo com o seletor Usar/Configurar e o botão Parar tudo.
- **Tema escuro** (streamers costumam usar o app ao lado do OBS, em ambiente escuro):
  - Fundo `#0E0F12`, superfícies `#15171B` / `#1B1D22`, bordas `#24272D` / `#2A2D33`.
  - Texto principal `#ECEDEF`, texto secundário `#9AA0A8`.
  - Cor de destaque da interface: Âmbar `#FFB224`.
- **Fontes:** Inter para a interface e JetBrains Mono para números e linha de status. Inclua as fontes no app, porque ele precisa funcionar sem internet.
- **Estados da tecla:**
  - Vazia: borda tracejada.
  - Com função: borda na cor da tecla e ícone colorido.
  - Tocando: fundo preenchido com a cor, texto escuro e barra de progresso.
  - Erro: ícone de alerta.
  - Selecionada (modo Configurar): anel branco em volta.
- **Janela:** redimensionável, com tamanho mínimo de 900×600 px. As teclas crescem e encolhem com a janela e continuam sempre quadradas.
- **Bandeja do sistema:** fechar a janela **minimiza para a bandeja** (os atalhos continuam funcionando). Para sair de verdade, o usuário usa "Sair" no menu da bandeja. **[Desejável]:** opção "Sempre no topo".
- **Acessibilidade:**
  - Todos os controles são botões ou campos reais, navegáveis com Tab e com foco visível.
  - Cada tecla tem um nome acessível, por exemplo "Tecla 3: Aplausos, tocando".
  - Os alvos de clique têm no mínimo 44 px.
  - O texto tem contraste mínimo de 4.5:1.

---

## 7. Considerações técnicas

**Stack sugerida:** **Electron + TypeScript**.
- O protótipo já é HTML, CSS e JS, então dá para reaproveitar o layout e a lógica.
- O Electron já traz atalhos globais (`globalShortcut`), seletor de arquivos e pastas (`dialog`) e abertura de sites e arquivos (`shell.openExternal` / `shell.openPath`).
- O Chromium do Electron permite escolher a saída de áudio com `HTMLMediaElement.setSinkId()`.
- *(Alternativa: Tauri, que gera um app menor, mas exige Rust. Ver Questões em aberto.)*

**Estrutura sugerida de pastas:**
```
src/
  main/            # processo principal (Electron): janela, bandeja, atalhos globais, arquivos, config
  renderer/        # interface: deck, painel, barra de topo
  functions/       # um arquivo por função (audio.ts, playlist.ts, openUrl.ts, openPath.ts, sendKeys.ts, stopAll.ts)
  functions/registry.ts
  shared/types.ts  # tipos compartilhados (Config, Bank, Key…)
```

**Contrato de uma função (RF-39):**
```ts
interface DeckFunction<Options> {
  id: string;                       // "audio", "playlist", "openUrl"…
  name: string;                     // "Tocar áudio"
  icon: string;                     // nome do ícone
  defaultOptions: Options;
  validate(options: Options): string | null;   // mensagem de erro ou null
  run(key: KeyConfig<Options>, ctx: RunContext): Promise<void>;
  stop?(key: KeyConfig<Options>, ctx: RunContext): void;  // para funções que "tocam"
}
```

**Modelo de dados salvo (exemplo):**
```json
{
  "version": 1,
  "outputDeviceId": "default",
  "lastFolder": "C:/Users/ana/Sons",
  "window": { "x": 120, "y": 80, "width": 1280, "height": 840 },
  "banks": [
    {
      "id": "b1",
      "name": "Efeitos",
      "keys": [
        {
          "fn": "audio",
          "label": "Aplausos",
          "color": "#FFB224",
          "shortcut": "Ctrl+Alt+1",
          "options": { "path": "C:/Users/ana/Sons/aplausos.mp3", "volume": 0.9, "loop": false }
        },
        { "fn": "none" }
      ]
    }
  ]
}
```
- Salve em `app.getPath('userData')/config.json`.
- Use **escrita atômica**: grave num arquivo temporário e depois renomeie. Assim, um travamento não corrompe a configuração (RF-50).
- Agrupe salvamentos seguidos com debounce de cerca de 300 ms.
- O campo `version` permite **migrar** o formato em versões futuras. Escreva uma função `migrate(config)` desde já, mesmo que na v1 ela não faça nada.
- Cada conjunto deve ter sempre 15 itens em `keys`. Teclas vazias usam `{ "fn": "none" }`.

**Áudio:**
- Use um objeto de áudio por tecla, criado na primeira vez que a tecla é apertada e reaproveitado depois.
- Para arquivos curtos (menos de 10 MB), **pré-carregue** ao abrir o conjunto, para que o som comece sem atraso.
- Ao trocar o arquivo de uma tecla ou limpar a tecla, pare e descarte o objeto antigo, para não vazar memória.
- Aplique o dispositivo de saída (`setSinkId`) em todos os objetos de áudio ao trocar a saída (RF-32).

**Enviar atalho de teclado (RF-36):**
- Essa função exige uma **biblioteca nativa de automação de teclado**. Avalie as opções disponíveis para Windows e macOS, incluindo licença e manutenção, antes de começar. Esse é o maior risco técnico da v1.
- No macOS, ela depende da permissão de Acessibilidade (RF-37).

**Segurança:**
- Em "Abrir site", aceite **apenas** `http:` e `https:` antes de chamar `shell.openExternal`. Nunca abra `file:` ou outros esquemas por essa função.
- Mantenha `contextIsolation` ativado e exponha ao renderer só as operações necessárias, via `preload`.

**Testes:**
- Testes automatizados para:
  - registro de funções;
  - validação de cada função;
  - carregar, salvar e migrar a configuração;
  - arquivo de configuração corrompido.
- Teste manual com roteiro para áudio, atalhos globais e saída de áudio, nas duas plataformas.

**Empacotamento:** gere instaladores para Windows e macOS. No macOS, o app precisa ser assinado para as permissões de Acessibilidade funcionarem sem atrito.

---

## 8. Métricas de sucesso

Metas propostas para validar a v1:

| Métrica | Meta |
|---|---|
| Tempo entre apertar a tecla ou o atalho e o som começar (arquivo pré-carregado) | < 100 ms |
| Tempo para configurar uma tecla de áudio do zero (teste com 5 streamers) | < 30 s, em média |
| Configuração restaurada corretamente após reiniciar o app (teste automatizado) | 100% |
| Estabilidade numa sessão de 3 h, com 15 sons disparados repetidamente | 0 travamentos |
| Atalho global funcionando com jogo em tela cheia em foco | Funciona em Windows e macOS |
| Streamers do teste que usariam o app numa live real | ≥ 4 de 5 |

---

## 9. Questões em aberto

1. **Electron ou Tauri?** Electron é mais simples para quem já conhece JS e reaproveita o protótipo. Tauri gera um app menor, mas exige Rust.
2. **Saída de áudio:** basta uma saída global, ou é preciso escolher a saída **por tecla**? E tocar em **duas saídas ao mesmo tempo** (fone + live)?
3. **Comportamento ao apertar uma tecla que está tocando:** manter "parar" como padrão, ou oferecer as opções "reiniciar" e "segurar para tocar"?
4. **Arquivos movidos:** guardar só o caminho (como está no RF-48) ou oferecer a opção de **copiar os arquivos** para uma pasta do app, para que nunca se percam?
5. **Limites:** 8 conjuntos e 15 teclas são suficientes, ou a grade deveria ser configurável numa versão próxima?
6. **Biblioteca para enviar atalhos:** qual usar, considerando licença, manutenção e suporte às duas plataformas?
7. **Integração com OBS:** deve entrar na v2? Se sim, quais ações (trocar cena, mutar fonte, iniciar gravação)?
8. **Nome final do produto** e ícone do app.
