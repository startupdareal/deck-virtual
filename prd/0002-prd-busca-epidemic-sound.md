# PRD: Buscar online na Epidemic Sound (Deck Virtual)

| Campo | Valor |
|---|---|
| Versão do documento | 0.1 (rascunho) |
| Data | 01/12/2026 |
| Produto | Deck Virtual: app desktop (Windows e macOS) para streamers |
| Depende de | `0001-prd-deck-virtual.md` (deck, teclas, função **Tocar áudio**, persistência) |
| Público do documento | Desenvolvedor(a) júnior que vai implementar a funcionalidade |
| Referência técnica | Documentação do MCP da Epidemic Sound: https://developers.epidemicsound.com/docs/mcp/ |
| Protótipo de referência | Canvas "Deck Virtual": botão **Buscar online** no painel da tecla. Os resultados lá são **ilustrativos**; o protótipo não se conecta de verdade. |

> **Como ler este documento:** os requisitos estão numerados (RF-1, RF-2…) e marcados como **[Obrigatório]** (precisa estar nesta entrega) ou **[Desejável]** (fazer se der tempo, sem bloquear). Cada grupo termina com **critérios de aceite**: são os testes que provam que aquela parte está pronta.

---

## 1. Introdução / Visão geral

Hoje, para ligar um som a uma tecla do Deck Virtual, o streamer precisa ter o arquivo `.mp3` ou `.wav` no computador. Muitos streamers usam a **Epidemic Sound**, uma biblioteca de músicas e efeitos sonoros licenciados para uso em lives. Para colocar um desses sons numa tecla, eles precisam abrir o site, procurar, baixar, organizar o arquivo numa pasta e só então voltar ao deck.

Esta funcionalidade adiciona à função **Tocar áudio** um botão **Buscar online**. Ele busca músicas e efeitos sonoros na Epidemic Sound por texto (por exemplo "aplausos" ou "suspense") e liga o resultado escolhido direto na tecla, sem sair do app.

A conexão usa o **MCP oficial da Epidemic Sound** com a **chave de API do próprio usuário**. Cada usuário usa a sua conta e a sua chave, que nunca é compartilhada.

**Escopo por tipo de conta:**
- **Conta gratuita:** busca e prévia. A tecla guarda e toca a **prévia** da faixa, online.
- **Conta paga:** busca, prévia e **download** do arquivo completo, que fica salvo no computador e toca sem internet.

---

## 2. Objetivos

1. Ligar um som da Epidemic Sound a uma tecla em **menos de 30 segundos**, desde o clique em **Buscar online** até a tecla pronta.
2. Funcionar com a **conta do próprio usuário** (gratuita ou paga), usando uma chave de API que ele cria e cola no app.
3. Deixar sempre claro **o que a tecla guardou**: prévia online ou arquivo completo baixado.
4. Mostrar falhas de rede, chave e limite de uso com mensagens claras, **sem afetar as outras teclas**.
5. Encaixar a busca no padrão de funções "plugáveis" do Deck (PRD 0001, RF-39/40), como uma **fonte de áudio** a mais, sem reescrever a função Tocar áudio.

---

## 3. Histórias de usuário

- Como streamer, quero **conectar a minha conta da Epidemic Sound** colando uma chave, para buscar sons sem sair do deck.
- Como streamer, quero **digitar uma palavra e escolher entre músicas e efeitos sonoros**, para achar rápido o som que preciso.
- Como streamer, quero **ouvir a prévia** de um resultado antes de usá-lo, para não colocar o som errado na tecla.
- Como streamer, quero **clicar em "Usar" e ver a tecla pronta**, com um rótulo que faça sentido, para disparar o som na live.
- Como streamer com **conta gratuita**, quero que a tecla toque a **prévia**, para usar a Epidemic mesmo sem assinatura, sabendo que preciso de internet.
- Como streamer com **conta paga**, quero que o **arquivo completo seja baixado**, para a tecla tocar mesmo se a internet cair durante a live.
- Como streamer, quero ser **avisado com clareza** quando a chave expirar, quando eu ficar sem internet ou quando a busca falhar, para corrigir antes de entrar ao vivo.

---

## 4. Requisitos funcionais

### 4.1 Conectar a conta (chave de API)

| # | Requisito | Prioridade |
|---|---|---|
| RF-1 | Nas **Configurações** do app há uma seção **Epidemic Sound** com um campo para colar a **chave de API do MCP** (o usuário cria a chave na conta dele, em *Account → API keys*). O campo esconde o valor depois de salvo, mostrando só os 4 últimos caracteres. | [Obrigatório] |
| RF-2 | Ao salvar, o app **testa a chave** com uma chamada simples ao MCP (por exemplo listar as ferramentas) e mostra o estado: **Conectado**, **Chave inválida ou expirada** ou **Sem conexão com a internet**. | [Obrigatório] |
| RF-3 | O app guarda a chave de forma **segura**, no cofre de credenciais do sistema operacional, e nunca em texto puro no arquivo de configuração. A chave **não** entra em exportações de configuração (PRD 0001, RF-51). | [Obrigatório] |
| RF-4 | Há um botão **Remover chave**. Remover a chave não apaga as teclas já configuradas: as que dependem de prévia online passam a mostrar "Conecte a Epidemic Sound", e as baixadas continuam tocando. | [Obrigatório] |
| RF-5 | A seção mostra um aviso fixo: "A chave é pessoal. Não compartilhe com outras pessoas." e um link para a página de chaves da Epidemic Sound. | [Obrigatório] |
| RF-6 | O app identifica se a conta é **gratuita ou paga**, se o MCP oferecer essa informação. Se não oferecer, o app descobre na primeira tentativa de download (ver RF-17). | [Desejável] |

**Critérios de aceite**
- Uma chave válida resulta em "Conectado". Uma chave aleatória resulta em "Chave inválida ou expirada", sem travar o app.
- Depois de salvar, a chave não aparece em nenhum arquivo de texto da pasta de dados do app.

### 4.2 Bloco de busca

| # | Requisito | Prioridade |
|---|---|---|
| RF-7 | No painel da função **Tocar áudio**, abaixo de **Escolher pasta** e **Arquivo avulso**, há um botão **Buscar online**. Clicar nele abre e fecha um bloco de busca dentro do próprio painel. | [Obrigatório] |
| RF-8 | Se não houver chave configurada, o bloco mostra "Conecte sua conta da Epidemic Sound para buscar sons" e um botão **Abrir configurações**. | [Obrigatório] |
| RF-9 | O bloco tem: um seletor **Músicas / Efeitos sonoros** (padrão: **Efeitos sonoros**), um campo **"O que você procura?"** (até 80 caracteres) e um botão **Buscar**. Apertar **Enter** no campo também busca. | [Obrigatório] |
| RF-10 | Uma busca com o campo vazio mostra o erro "Digite o que você quer buscar, por exemplo "aplausos"." e não chama o MCP. | [Obrigatório] |
| RF-11 | Durante a busca, o bloco mostra **"Buscando “<texto>” em <músicas/efeitos sonoros>…"** e o botão Buscar fica desativado. Uma nova busca cancela a anterior, e o resultado antigo é descartado. | [Obrigatório] |
| RF-12 | Os resultados aparecem numa lista com **até 20 itens**. Cada item mostra **título**, **tipo** (Música ou Efeito sonoro) e **duração**, se o MCP informar. Se não houver resultados, aparece "Nenhum resultado para “<texto>”. Tente outra palavra." | [Obrigatório] |
| RF-13 | Cada item tem um botão **Ouvir prévia**, que alterna entre tocar e parar. Só toca **uma prévia por vez**: abrir outra para a anterior. A prévia sai no mesmo dispositivo de saída do app (PRD 0001, RF-32). | [Obrigatório] |
| RF-14 | Cada item tem um botão **Usar** (ver 4.3). O item que já está na tecla selecionada aparece destacado, com o botão trocado por **Na tecla**. | [Obrigatório] |
| RF-15 | O bloco guarda a última busca (texto, tipo e resultados) enquanto o app está aberto. Assim, dá para configurar várias teclas seguidas sem buscar de novo. | [Desejável] |

**Critérios de aceite**
- Buscar "aplausos" em Efeitos sonoros mostra resultados reais da Epidemic Sound, e a prévia de um deles toca.
- Abrir a prévia do item 2 enquanto o item 1 toca para o item 1.
- Buscar de novo enquanto a primeira busca ainda carrega mostra só os resultados da segunda.

### 4.3 Ligar o resultado à tecla

| # | Requisito | Prioridade |
|---|---|---|
| RF-16 | **Conta gratuita:** **Usar** guarda na tecla a **referência da faixa** (identificador, título e tipo) e a fonte **Prévia online**. Ao apertar a tecla, o app obtém a prévia pelo MCP e toca. **Precisa de internet.** | [Obrigatório] |
| RF-17 | **Conta paga:** **Usar** baixa o **arquivo completo** pela ferramenta de download do MCP e salva em `<pasta de dados do app>/epidemic/<id-da-faixa>.<ext>`. Durante o download, o item mostra "Baixando…" com progresso, se disponível. Se o download for recusado por falta de assinatura, o app cai para o comportamento de conta gratuita (RF-16) e avisa uma vez: "Sua conta não permite download. A tecla vai tocar a prévia online." | [Obrigatório] |
| RF-18 | O **rótulo** da tecla vira o texto buscado (até 24 caracteres), **a menos que** o usuário já tenha escrito um rótulo à mão (mesma regra do PRD 0001, RF-21). | [Obrigatório] |
| RF-19 | No painel, o campo "Arquivo de áudio" mostra o título da faixa e um selo: **PRÉVIA ONLINE** (gratuita) ou **EPIDEMIC SOUND** (baixada). | [Obrigatório] |
| RF-20 | Na grade, a tecla com prévia online mostra um **ícone de nuvem** e o rótulo secundário **"Prévia online"**. A tecla com arquivo baixado mostra o ícone normal de áudio. | [Obrigatório] |
| RF-21 | Apertar a tecla funciona como numa tecla de arquivo local: volume, loop, barra de progresso, apertar de novo para parar e **Parar tudo** (PRD 0001, RF-22 a RF-27). | [Obrigatório] |
| RF-22 | Escolher depois um arquivo local (pasta ou avulso) na mesma tecla substitui a faixa online. Um arquivo baixado que nenhuma tecla usa mais é apagado da pasta `epidemic/` ao fechar o app. | [Obrigatório] |
| RF-23 | A tecla guarda a faixa junto com a configuração (PRD 0001, RF-46). Ao reabrir o app, a tecla continua ligada à mesma faixa. | [Obrigatório] |
| RF-24 | **Pré-carregar prévias:** ao abrir um conjunto, o app busca antecipadamente as prévias das teclas online daquele conjunto, para o som começar sem atraso. Isso respeita os termos de uso e a validade dos links (ver Questões em aberto). | [Desejável] |

**Critérios de aceite**
- Com conta gratuita, **Usar** liga a faixa, a tecla mostra a nuvem com "Prévia online" e, ao ser apertada, toca a prévia.
- Com conta paga, **Usar** baixa o arquivo. Desligar a internet e apertar a tecla: o som toca.
- Fechar e reabrir o app: as teclas online continuam ligadas às mesmas faixas.

### 4.4 Erros e situações-limite

| # | Situação | Comportamento esperado | Prioridade |
|---|---|---|---|
| RF-25 | Sem internet ao **buscar** | "Sem conexão com a internet. Verifique a rede e tente de novo." | [Obrigatório] |
| RF-26 | Sem internet ao **apertar** uma tecla de prévia online | A tecla não toca, mostra o ícone de alerta e a mensagem "Sem internet: esta tecla toca uma prévia online da Epidemic Sound." | [Obrigatório] |
| RF-27 | Chave inválida, revogada ou expirada (as chaves valem 1 ano) | "Sua chave da Epidemic Sound é inválida ou expirou." e botão **Abrir configurações**. O estado nas Configurações muda para **Chave inválida ou expirada**. | [Obrigatório] |
| RF-28 | Limite de uso atingido | "Muitas buscas seguidas. Tente de novo em alguns minutos." Sem novas tentativas automáticas em sequência. | [Obrigatório] |
| RF-29 | Faixa removida do catálogo, ou prévia indisponível | A tecla mostra o alerta e a mensagem "Esta faixa não está mais disponível. Escolha outra." | [Obrigatório] |
| RF-30 | Falha no download (conta paga) | Mensagem de erro e botão **Tentar de novo**. A tecla não fica num estado pela metade: se o download não terminar, ela mantém o que tinha antes. | [Obrigatório] |
| RF-31 | Arquivo baixado apagado da pasta `epidemic/` por fora do app | Mesmo comportamento de arquivo local ausente (PRD 0001, RF-49), com a opção extra **Baixar de novo**. | [Obrigatório] |
| RF-32 | Qualquer erro da Epidemic Sound | Nunca afeta outras teclas nem trava o app (PRD 0001, RF-53). Mensagens sempre em português. | [Obrigatório] |
| RF-33 | Aviso antes da live | Se alguma tecla do conjunto aberto depende de **prévia online**, um indicador discreto no topo avisa "X teclas precisam de internet". | [Desejável] |

---

## 5. Fora do escopo (Non-Goals)

Nesta funcionalidade **não** entram:

- **Filtros** além de texto e tipo (humor, gênero, BPM, tom, duração) e a busca **"parecidos com este"**. Ficam para uma próxima versão.
- **Voiceovers**, **edição de faixas** (ferramentas *EditRecording*, beta) e **busca por referência externa** (artista ou música).
- Login por **OAuth**: a Epidemic Sound só libera OAuth para clientes aprovados. Aqui o acesso é só por **chave de API**.
- Uso da **API de parceiros** da Epidemic Sound (é outro produto, com outras chaves e acordo comercial).
- Usar a busca na função **Playlist**.
- Compartilhar uma chave entre várias pessoas ou uma chave "do app": cada usuário usa a própria.
- Comprar ou gerenciar a assinatura da Epidemic Sound dentro do app.
- Outros catálogos de áudio além da Epidemic Sound.

---

## 6. Considerações de design

- **Referência:** o bloco **Buscar online** do protótipo no canvas "Deck Virtual". Siga o mesmo layout: cabeçalho "Buscar na Epidemic Sound" com o botão fechar, seletor Músicas/Efeitos sonoros, campo com Buscar e lista de resultados com prévia e Usar.
- **Remova do app real** o aviso "Protótipo: os resultados abaixo são ilustrativos", que existe só no canvas.
- O bloco usa o **mesmo tema** do app (PRD 0001, seção 6). O destaque do bloco usa a borda âmbar escura `#3A3220`, e o item em uso usa a borda `#FFB224` com fundo `#1C1810`.
- **Selos de origem**, em fonte monoespaçada e caixa alta: **PRÉVIA ONLINE** (fundo `#2A2312`, texto `#FFB224`) e **EPIDEMIC SOUND** (mesmo estilo).
- **Ícone de nuvem com "play"** para teclas de prévia online, para o usuário ver de longe quais teclas dependem de internet.
- Use só o **nome** "Epidemic Sound" para identificar a fonte. **Não** use o logotipo sem autorização da marca.
- **Acessibilidade:**
  - Todos os botões são botões reais, com foco visível.
  - Os botões de prévia têm um nome acessível, por exemplo "Ouvir prévia de <título>".
  - O estado da busca é anunciado (`aria-live`).
  - Os alvos de clique têm no mínimo 44 px.

---

## 7. Considerações técnicas

**Onde a chamada acontece:** sempre no **processo principal** do Electron, nunca na interface (renderer). A documentação da Epidemic Sound diz que **JavaScript de navegador não pode chamar o MCP**. Além disso, a chave nunca deve chegar à interface. A interface pede a busca ao processo principal, via `preload`/IPC, e recebe só os resultados.

**Conexão com o MCP:**
- **Endpoint:** `https://www.epidemicsound.com/a/mcp-service/mcp`, transporte **Streamable HTTP**. As requisições são JSON-RPC enviadas por POST, e as respostas chegam como *server-sent events*.
- **Autenticação:** cabeçalho `Authorization: Bearer <chave>`.
- Use um **cliente MCP pronto** (o SDK oficial de MCP para TypeScript) em vez de implementar o protocolo na mão.

**Ferramentas do MCP que esta funcionalidade usa:**

| Uso | Ferramenta |
|---|---|
| Buscar músicas | `SearchRecordings` |
| Buscar efeitos sonoros | `SearchSoundEffects` |
| Baixar música (conta paga) | `DownloadRecording` |
| Baixar efeito sonoro (conta paga) | `DownloadSoundEffect` |

> ⚠️ **Importante:** a documentação pública lista só os **nomes** das ferramentas. Os **parâmetros** e o **formato das respostas** vêm da chamada `tools/list`.
>
> A documentação também **não** confirma:
> - se existe um parâmetro de **texto livre** na busca (ela cita filtros como gênero, humor, BPM e tom);
> - onde fica o **link da prévia** na resposta;
> - o **formato** do arquivo baixado e a **validade** dos links.
>
> **Primeira tarefa da implementação:** rodar `tools/list` com uma chave real, salvar a resposta em `docs/epidemic-tools.json` e escrever o código **a partir dela**. Não adivinhe nomes de campos.

**Camada isolada:**
- Crie um módulo `src/main/epidemic/` com as funções `testKey()`, `search(text, type)`, `getPreview(trackId, type)` e `download(trackId, type)`.
- Esse módulo devolve **tipos próprios do app**, por exemplo `{ id, title, type, durationSec, previewUrl? }`.
- O resto do app não conhece o formato do MCP. Se a Epidemic Sound mudar algo, só esse módulo muda.

**Guardar a chave:** use `safeStorage` do Electron (criptografia do sistema operacional) ou o cofre de credenciais do sistema. A configuração guarda só um indicador de que existe uma chave salva.

**Modelo de dados da tecla** (acréscimo ao PRD 0001):
```json
{
  "fn": "audio",
  "label": "aplausos",
  "options": {
    "source": "epidemic",
    "epidemic": {
      "id": "<id-da-faixa>",
      "type": "soundEffect",
      "title": "<título da faixa>",
      "mode": "preview",
      "localPath": null
    },
    "volume": 0.9,
    "loop": false
  }
}
```
- `source` aceita `"local"` (padrão) ou `"epidemic"`.
- `mode` aceita `"preview"` (conta gratuita, toca online) ou `"download"` (arquivo em `localPath`).
- Lembre de aumentar `version` da configuração e escrever a **migração**: teclas antigas recebem `source: "local"`.

**Reprodução:**
- Teclas `preview` pegam o link da prévia na hora de tocar, ou usam o pré-carregado (RF-24), e tocam pelo mesmo objeto de áudio das teclas locais, respeitando a saída de áudio escolhida.
- Teclas `download` tocam o arquivo local exatamente como uma tecla comum.

**Limites e boas práticas:**
- Os limites de uso não são publicados.
- Não faça busca enquanto o usuário digita: busque só ao apertar **Buscar** ou **Enter**.
- Em caso de limite atingido, aguarde e não repita automaticamente.
- Guarde em cache, durante a sessão, as respostas de busca repetidas.

**Licença:** o uso do MCP segue o *MCP Server Software License Agreement* da Epidemic Sound. As músicas e os efeitos são licenciados pela assinatura do usuário. Antes de lançar, alguém precisa ler esse contrato e confirmar o que é permitido, principalmente **guardar em cache** prévias e arquivos.

**Testes:**
- Testes automatizados do módulo `epidemic/` com **respostas gravadas** de `tools/list`, da busca e do download (sem chamar a internet), incluindo os erros de chave inválida, limite de uso, sem rede e faixa indisponível.
- Teste manual com uma **conta gratuita** e uma **conta paga** reais, nas duas plataformas.

---

## 8. Métricas de sucesso

Metas propostas:

| Métrica | Meta |
|---|---|
| Tempo do clique em **Buscar online** até a tecla pronta (teste com 5 streamers) | < 30 s, em média |
| Tempo entre apertar **Buscar** e ver os resultados (rede doméstica) | < 2 s na maioria das buscas |
| Tecla de prévia online: tempo entre apertar e o som começar, com a prévia pré-carregada | < 300 ms |
| Tecla com arquivo baixado: tempo entre apertar e o som começar | < 100 ms (igual a arquivo local) |
| Erros da Epidemic Sound que travam o app ou afetam outras teclas | 0 |
| Streamers do teste que usariam a busca em vez de baixar arquivos à mão | ≥ 4 de 5 |

---

## 9. Questões em aberto

1. **Parâmetros reais da busca:** `SearchRecordings` e `SearchSoundEffects` aceitam texto livre, ou só filtros (gênero, humor, BPM, tom)? Se forem só filtros, como transformar o texto do usuário em filtros? *Resolver com `tools/list` antes de começar.*
2. **Prévia na conta gratuita:** a busca devolve um link de prévia tocável? Esse link expira? Em quanto tempo? Se expira, é preciso buscar um novo a cada vez que a tecla é apertada.
3. **Cache de prévias:** os termos de uso permitem guardar a prévia no computador para tocar sem internet ou mais rápido? Se não, RF-24 se limita à memória enquanto o app está aberto.
4. **Formato do download:** a ferramenta de download entrega `.mp3`, `.wav` ou outro formato? Dá para escolher? O player atual só garante `.mp3` e `.wav`.
5. **Identificar o tipo de conta:** o MCP informa se a conta é paga, ou só descobrimos quando o download falha (RF-6, RF-17)?
6. **Limites de uso:** quantas buscas por minuto são seguras? Vale pedir um limite maior à Epidemic Sound pelo Help Center?
7. **Renovação da chave:** a chave vale 1 ano. O app deve avisar quando ela estiver perto de expirar? O MCP informa a data de validade?
8. **Uso em live:** tocar uma **prévia** numa live transmitida é coberto pela licença da conta gratuita? *Confirmar com os termos da Epidemic Sound antes de lançar. Se não for, a tecla de prévia deve exibir esse aviso.*
