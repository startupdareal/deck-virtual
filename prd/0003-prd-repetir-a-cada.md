# PRD: Repetir a cada X minutos (Deck Virtual)

| Campo | Valor |
|---|---|
| Versão do documento | 0.1 (rascunho) |
| Data | 03/12/2026 |
| Produto | Deck Virtual: app desktop (Windows e macOS) para streamers |
| Depende de | `0001-prd-deck-virtual.md` (teclas, funções, atalhos globais, Parar tudo, persistência) |
| Público do documento | Desenvolvedor(a) júnior que vai implementar a funcionalidade |
| Protótipo de referência | Canvas "Deck Virtual": campo **Repetir a cada** no painel da tecla e selo de contagem na tecla |

> **Como ler este documento:** os requisitos estão numerados (RF-1, RF-2…) e marcados como **[Obrigatório]** (precisa estar nesta entrega) ou **[Desejável]** (fazer se der tempo, sem bloquear). Cada grupo termina com **critérios de aceite**: são os testes que provam que aquela parte está pronta.

---

## 1. Introdução / Visão geral

Durante uma live, o streamer muitas vezes quer que algo aconteça **de tempos em tempos**, sem precisar lembrar de apertar a tecla. Exemplos: uma vinheta "sigam o canal" a cada 15 minutos, um som de hidratação a cada 30, um lembrete de doação a cada 5.

Esta funcionalidade adiciona a **qualquer tecla com função** a opção **Repetir a cada X minutos**. Com ela ligada, a tecla **dispara sozinha** no intervalo escolhido, como se o streamer a tivesse apertado. Os intervalos prontos são **1, 3, 5, 15 e 30 minutos**, e o usuário também pode digitar um valor próprio.

Também entram controles gerais para o streamer manter as repetições sob controle durante a live:
- **pausar todas** as repetições;
- fazer o **Parar tudo** também pausar as repetições;
- um **atalho global** para pausar e retomar;
- uma **lista das repetições ativas**, com o tempo que falta para cada uma.

---

## 2. Objetivos

1. Permitir que **qualquer tecla** dispare sozinha num intervalo fixo, escolhido em **1 clique** entre as opções prontas.
2. Mostrar com clareza **quais teclas estão repetindo** e **quando** cada uma vai disparar.
3. Dar ao streamer **controle total e rápido** para silenciar tudo durante a live: pausar tudo, Parar tudo e um atalho global.
4. **Nunca cortar** um som que ainda está tocando por causa de uma repetição.
5. Manter os intervalos salvos entre sessões, voltando **ativos** ao abrir o app.

---

## 3. Histórias de usuário

- Como streamer, quero que a vinheta "sigam o canal" toque **a cada 15 minutos sozinha**, para não precisar lembrar durante a live.
- Como streamer, quero **escolher rápido** entre 1, 3, 5, 15 e 30 minutos, e também digitar outro valor quando precisar.
- Como streamer, quero **ver na própria tecla quanto falta** para a próxima repetição, para saber o que vai acontecer.
- Como streamer, quero **pausar todas as repetições de uma vez**, num momento sério da live, sem desligar tecla por tecla.
- Como streamer, quero que o **Parar tudo** também pause as repetições, para ter um "botão de pânico" único.
- Como streamer, quero um **atalho de teclado** para pausar e retomar as repetições sem sair do jogo.
- Como streamer, quero uma **lista de todas as repetições ativas**, de todos os conjuntos, para ver e desligar qualquer uma.
- Como streamer, quero que uma repetição **não corte** um som que ainda está tocando.

---

## 4. Requisitos funcionais

### 4.1 Configurar a repetição na tecla

| # | Requisito | Prioridade |
|---|---|---|
| RF-1 | No painel da tecla, logo abaixo de **Atalho global**, há um campo **Repetir a cada**. Ele aparece para **todas as funções**, menos para "Nenhuma". | [Obrigatório] |
| RF-2 | O campo mostra 7 botões de escolha única: **Desligado**, **1 min**, **3 min**, **5 min**, **15 min**, **30 min** e **Outro**. O padrão de uma tecla nova é **Desligado**. | [Obrigatório] |
| RF-3 | **Outro** abre um campo numérico "A cada [__] minutos", que aceita números inteiros de **1 a 240**. Valores fora da faixa são ajustados para o limite mais próximo. Ao abrir **Outro** numa tecla sem repetição, o valor inicial é **10**. Se a tecla já tem um valor que não está entre as opções prontas (por exemplo 7), **Outro** aparece selecionado com esse valor. | [Obrigatório] |
| RF-4 | Abaixo dos botões, um texto explica o estado atual: "A tecla só dispara quando você aperta." (desligado) ou "Dispara sozinha a cada X minutos · próxima em m:ss. Se o som ainda estiver tocando, espera a próxima vez." (ligado). | [Obrigatório] |
| RF-5 | Trocar a **função** da tecla mantém o intervalo de repetição. **Limpar tecla** e escolher a função **Nenhuma** desligam a repetição. | [Obrigatório] |
| RF-6 | **Duplicar** uma tecla copia o intervalo. A cópia começa a sua própria contagem do zero. **Arrastar** uma tecla para outra posição mantém o intervalo e reinicia a contagem. | [Obrigatório] |
| RF-7 | Ao ligar a repetição nas funções **Abrir site**, **Abrir programa ou arquivo** ou **Enviar atalho de teclado**, aparece um aviso: "Atenção: esta tecla vai <abrir uma aba / abrir o programa / enviar o atalho para o programa em foco> a cada X minutos." O usuário pode continuar mesmo assim. | [Obrigatório] |

**Critérios de aceite**
- Escolher **5 min** numa tecla de áudio faz o texto mostrar "próxima em 5:00" e contar para baixo.
- Escolher **Outro** e digitar 300 resulta em 240 minutos.
- Trocar a função de Tocar áudio para Playlist mantém "5 min" selecionado.

### 4.2 Como a contagem funciona

| # | Requisito | Prioridade |
|---|---|---|
| RF-8 | A contagem começa no momento em que o usuário **escolhe o intervalo**. A primeira repetição acontece X minutos depois, e não na hora. | [Obrigatório] |
| RF-9 | **Relógio fixo:** depois disso, a tecla dispara a cada X minutos, contados a partir do início. Apertar a tecla **à mão não muda** a contagem. Exemplo: com 15 min ligado às 20:00, a tecla dispara às 20:15, 20:30, 20:45… mesmo que o streamer aperte a tecla às 20:10. | [Obrigatório] |
| RF-10 | **Trocar o intervalo** (por exemplo de 5 para 15 min) reinicia a contagem a partir daquele momento. | [Obrigatório] |
| RF-11 | **Som ainda tocando:** se, na hora de repetir, a tecla ainda estiver tocando por causa do disparo anterior ou de um aperto manual, a repetição **é pulada**. O som não é cortado, e a tecla espera o próximo ciclo. | [Obrigatório] |
| RF-12 | A repetição executa a função **exatamente como um aperto**, em qualquer modo (**Usar** ou **Configurar**) e com o app **minimizado** ou na bandeja. A única diferença em relação ao aperto manual é a regra do RF-11: a repetição nunca **para** um som. | [Obrigatório] |
| RF-13 | **Tecla com problema** (sem arquivo, URL inválida, arquivo não encontrado e afins): a repetição não executa nada, a tecla mostra o alerta de sempre e o app mostra **uma única** mensagem: "A repetição da tecla X foi pulada: <problema>." A mensagem não se repete a cada ciclo enquanto o problema continuar. | [Obrigatório] |
| RF-14 | **Computador em suspensão ou app travado:** se ciclos forem perdidos, o app **não acumula** disparos. Ao voltar, dispara **no máximo uma vez** e segue para o próximo ciclo do relógio fixo. | [Obrigatório] |
| RF-15 | Várias teclas podem repetir ao mesmo tempo, em qualquer conjunto, inclusive em conjuntos que não estão abertos na tela. | [Obrigatório] |

**Critérios de aceite**
- Com 1 min ligado, a tecla dispara sozinha 1, 2 e 3 minutos depois de ligar, com no máximo 1 segundo de diferença.
- Um aperto manual no meio do ciclo não muda o horário da próxima repetição.
- Um som de 90 s numa tecla com repetição de 1 min dispara no minuto 1, **pula** o minuto 2 (porque ainda está tocando) e dispara de novo no minuto 3.
- Suspender o computador por 10 minutos com uma repetição de 1 min: ao acordar, a tecla dispara **uma** vez, não dez.

### 4.3 Indicadores na tecla

| # | Requisito | Prioridade |
|---|---|---|
| RF-16 | Uma tecla com repetição ligada mostra, ao lado do número, um **selo com ícone de repetição e o tempo restante** no formato `m:ss` (por exemplo `14:32`), atualizado a cada segundo. | [Obrigatório] |
| RF-17 | Enquanto a tecla toca, o selo continua visível e adaptado à cor preenchida da tecla (fundo translúcido escuro, texto escuro). | [Obrigatório] |
| RF-18 | Com as repetições **pausadas** (ver 4.4), o selo mostra o ícone de pausa e o texto "pausa" no lugar do tempo. | [Obrigatório] |
| RF-19 | O nome acessível da tecla inclui ", repete a cada X minutos" (ou ", repetição pausada"). | [Obrigatório] |

### 4.4 Controles gerais

**Pausar todas as repetições**

| # | Requisito | Prioridade |
|---|---|---|
| RF-20 | Na barra do topo, ao lado de **Parar tudo**, há um botão **Pausar repetições**. Ele só aparece quando existe pelo menos uma tecla com repetição ligada. Quando as repetições estão pausadas, o botão muda para **Retomar repetições** e ganha destaque âmbar. | [Obrigatório] |
| RF-21 | **Pausar** congela todas as repetições: nenhuma tecla dispara sozinha. Apertar teclas à mão continua funcionando normalmente. | [Obrigatório] |
| RF-22 | **Retomar** reinicia a contagem de **todas** as teclas com repetição a partir daquele momento: cada uma dispara X minutos depois de retomar. Assim, nada dispara logo depois de uma pausa. | [Obrigatório] |
| RF-23 | Ligar a repetição numa tecla enquanto tudo está pausado salva o intervalo, mas a tecla só começa a contar quando o usuário retomar. | [Obrigatório] |

**Parar tudo**

| # | Requisito | Prioridade |
|---|---|---|
| RF-24 | **Parar tudo**, seja o botão do topo ou a função de tecla "Parar todos os sons", **para todos os sons e também pausa todas as repetições**. O app mostra a mensagem "Sons parados e repetições pausadas. Use Retomar repetições para voltar." | [Obrigatório] |
| RF-25 | Uma tecla com a função **Parar todos os sons** que tem repetição ligada pausaria as próprias repetições no primeiro disparo. Por isso, a opção **Repetir a cada** fica **desativada** para essa função, com a explicação "Indisponível para Parar todos os sons." | [Obrigatório] |

**Atalho global para pausar**

| # | Requisito | Prioridade |
|---|---|---|
| RF-26 | Nas **Configurações** há o campo **Atalho para pausar/retomar repetições**, gravado do mesmo jeito que os atalhos de tecla (PRD 0001, RF-41 a RF-44). Ele começa vazio. | [Obrigatório] |
| RF-27 | O atalho alterna entre pausar e retomar e funciona com o app minimizado ou com outro programa em foco. A cada uso, uma notificação discreta do sistema confirma: "Repetições pausadas" ou "Repetições retomadas". | [Obrigatório] |
| RF-28 | Os conflitos seguem as regras do PRD 0001: se o atalho já estiver numa tecla, o app pergunta se deve mover; se o sistema recusar, mostra um erro. **Pausar atalhos globais** (Configurações) também desativa este atalho. | [Obrigatório] |

**Lista de repetições ativas**

| # | Requisito | Prioridade |
|---|---|---|
| RF-29 | Na barra do topo, um botão **Repetições (N)**, onde N é o total de teclas com repetição ligada, abre um painel com a lista de **todas** as teclas com repetição, de **todos os conjuntos**. | [Obrigatório] |
| RF-30 | Cada linha mostra: cor e número da tecla, rótulo, nome do conjunto, intervalo ("a cada 15 min") e tempo até a próxima repetição (`m:ss`, ou "pausa"). As linhas ficam ordenadas pela **próxima repetição**, da mais próxima para a mais distante. | [Obrigatório] |
| RF-31 | Cada linha tem duas ações: **Ir para a tecla**, que abre o conjunto, seleciona a tecla e abre o painel dela, e **Desligar**, que põe a repetição daquela tecla em "Desligado". | [Obrigatório] |
| RF-32 | O painel também tem o botão **Pausar/Retomar repetições** (o mesmo do RF-20). Com a lista vazia, aparece "Nenhuma tecla está repetindo." | [Obrigatório] |
| RF-33 | Cada linha da lista tem a ação **Disparar agora**, que executa a tecla sem mudar o relógio fixo. | [Desejável] |

**Critérios de aceite (controles gerais)**
- Com 3 teclas repetindo, **Pausar repetições** faz os selos mostrarem "pausa" e nada dispara por 5 minutos. **Retomar** faz cada uma disparar só depois do seu intervalo completo.
- **Parar tudo** para os sons e pausa as repetições. O botão do topo passa a mostrar **Retomar repetições**.
- Com um jogo em tela cheia e em foco, o atalho global pausa e retoma as repetições.
- A lista mostra teclas de conjuntos diferentes, em ordem de próxima repetição. **Desligar** remove a linha e o selo da tecla.

### 4.5 Salvar entre sessões

| # | Requisito | Prioridade |
|---|---|---|
| RF-34 | O **intervalo de cada tecla** e o **atalho de pausa** são salvos automaticamente junto com a configuração (PRD 0001, RF-46). | [Obrigatório] |
| RF-35 | Ao **abrir o app**, as repetições voltam **ativas**, com **contagem nova**: cada tecla dispara X minutos depois da abertura. O estado "pausado" **não** é salvo: o app sempre abre com as repetições ativas. | [Obrigatório] |
| RF-36 | Ao abrir o app com repetições ativas, aparece uma mensagem informativa por alguns segundos: "N teclas vão repetir automaticamente. Use Pausar repetições se não quiser." | [Obrigatório] |

**Critério de aceite:** ligar 5 min numa tecla, fechar e reabrir o app. O selo mostra cerca de `5:00` e a tecla dispara 5 minutos depois da abertura.

---

## 5. Fora do escopo (Non-Goals)

- Repetir em **horários do relógio** ("às 20:00, 20:30…") ou em dias e horários agendados.
- Intervalos em **segundos** ou acima de **240 minutos**.
- Repetir **um número fixo de vezes** ("repetir 3 vezes e parar") ou parar sozinho depois de um tempo.
- Intervalos **aleatórios** ("entre 10 e 20 minutos").
- **Sequências** de teclas (repetir A, depois B, depois C).
- Pausar as repetições **por conjunto**: a pausa é sempre geral.
- Ligar ou desligar repetições automaticamente ao **iniciar ou encerrar a live** (integração com o OBS).

---

## 6. Considerações de design

- **Referência:** o protótipo no canvas já tem o campo **Repetir a cada** (grade de botões 4 por linha, campo "Outro" e texto explicativo) e o **selo âmbar** na tecla. Siga esse visual.
- **Selo na tecla:** fundo `#2A2312`, texto e ícone `#FFB224`, fonte JetBrains Mono 10 px, ícone de setas circulares de 10 px. Na tecla tocando: fundo `rgba(18, 19, 22, 0.18)` e texto `#121316`. Em pausa: ícone de pausa e texto "pausa".
- **Botões de intervalo:** mesmo estilo dos botões de função. O selecionado tem borda `#FFB224` e fundo `#24272D`.
- **Texto explicativo:** âmbar claro `#FFD27A` quando ligado e cinza `#9AA0A8` quando desligado.
- **Barra do topo:** ordem sugerida: `Repetições (N)` · `Pausar repetições` · `Parar tudo`. Em telas estreitas, os botões quebram de linha.
- **Aviso para funções arriscadas (RF-7):** caixa âmbar no mesmo estilo dos avisos atuais do painel.
- **Acessibilidade:**
  - Os botões de intervalo são um grupo com nome ("Repetir a cada") e usam `aria-pressed`.
  - O texto de "próxima em" fica numa região `aria-live="polite"`, mas **não** deve ser anunciado a cada segundo. Anuncie só mudanças de estado (ligado, desligado, pausado).
  - Os alvos de clique têm no mínimo 44 px.

---

## 7. Considerações técnicas

**Modelo de dados** (acréscimos ao PRD 0001):
```json
{
  "settings": {
    "repeatPauseShortcut": "Ctrl+Alt+P"
  },
  "banks": [
    {
      "keys": [
        { "fn": "audio", "label": "Sigam o canal", "repeatMin": 15, "options": { } }
      ]
    }
  ]
}
```
- `repeatMin`: número inteiro. `0` = desligado, `1` a `240` = minutos.
- Aumente `version` da configuração e, na migração, coloque `repeatMin: 0` nas teclas antigas.
- **Não** salve o estado pausado nem os horários (RF-35).

**Agendador (onde fica a lógica):**
- Crie um módulo `src/main/repeat/scheduler.ts` no **processo principal**. A interface pode ser minimizada ou suspensa pelo sistema, e os timers dela ficam imprecisos em segundo plano.
- O módulo guarda, para cada tecla com repetição: `startedAt` (quando a contagem começou) e `intervalMs`.
- **Relógio fixo sem acumular atraso:** calcule o próximo disparo como `startedAt + n × intervalMs`, nunca como "agora + intervalo".
- Use um único "tique" a cada **1 s**. Em cada tique, para cada tecla, verifique se já passou do próximo disparo. Se passou:
  - dispare **uma vez** (RF-14);
  - avance `n` até o próximo horário que ainda está no futuro.
- Use um relógio **monotônico** (`performance.now()` ou `process.hrtime`) para medir intervalos. Mudanças na hora do sistema não podem afetar a contagem.
- Identifique cada tecla por um **id estável**, e não pela posição. Assim, mover a tecla não confunde o agendador. O RF-6 pede, de propósito, que a contagem reinicie ao mover.

**Disparar a tecla:**
- O agendador chama a mesma função de executar tecla usada no aperto manual, com uma opção `{ origin: "repeat" }`.
- Com `origin: "repeat"`:
  - se a tecla estiver tocando, **não faz nada** (RF-11), em vez de parar;
  - se a tecla tiver problema, registra o aviso só na **primeira vez** (RF-13). Guarde um indicador "aviso já mostrado" por tecla e limpe-o quando o problema for resolvido.

**Pausa geral:**
- Estado `paused` no agendador, que **não é salvo** (RF-35).
- Ao **retomar**, faça `startedAt = agora` e `n = 0` para todas as teclas (RF-22).
- **Parar tudo** chama `stopAllSounds()` e `scheduler.pause()` (RF-24).
- Registre o atalho de pausa com `globalShortcut`, junto com os atalhos das teclas, respeitando **Pausar atalhos globais**.

**Comunicação com a interface:**
- O processo principal envia à interface, uma vez por segundo, a lista `{ keyId, nextAt, paused }`. A interface usa esses dados para desenhar os selos e a lista de repetições.
- A interface **não** faz contas de horário: ela só mostra o que recebe.

**Suspensão do computador (RF-14):** use o evento `powerMonitor` `resume` do Electron para verificar imediatamente as teclas atrasadas.

**Testes:**
- Testes automatizados do agendador com **relógio simulado** (*fake timers*):
  - relógio fixo;
  - aperto manual que não muda a contagem;
  - pular disparo enquanto toca;
  - ciclos perdidos que disparam só uma vez;
  - pausar e retomar com contagem nova;
  - troca de intervalo;
  - tecla movida ou duplicada.
- Teste manual de 1 hora com 5 teclas em intervalos diferentes e o app minimizado, nas duas plataformas.

---

## 8. Métricas de sucesso

| Métrica | Meta |
|---|---|
| Precisão do disparo em relação ao horário previsto (app minimizado, 1 h de teste) | ≤ 1 s de diferença |
| Atraso acumulado depois de 2 h com repetição de 1 min | 0 s (relógio fixo) |
| Tempo para ligar uma repetição numa tecla já configurada | < 5 s (2 cliques) |
| Disparos indevidos depois de **Pausar**, **Parar tudo** ou suspensão do computador | 0 |
| Sons cortados por uma repetição | 0 |
| Streamers do teste que usariam a repetição numa live real | ≥ 4 de 5 |

---

## 9. Questões em aberto

1. **Primeiro disparo:** a repetição deve disparar **logo ao ligar** (e depois a cada X), em vez de esperar X minutos? Este PRD assume que espera (RF-8).
2. **Retomar depois da pausa:** recomeçar a contagem do zero (RF-22) é o melhor? Ou o streamer prefere manter os horários do relógio fixo original?
3. **Parar tudo pausa as repetições:** isso vale também para o **atalho global** de uma tecla "Parar todos os sons", ou só para o botão do topo? Este PRD aplica aos dois (RF-24).
4. **Funções arriscadas (RF-7):** basta o aviso, ou "Abrir site" e "Enviar atalho de teclado" deveriam ter **intervalo mínimo** maior (por exemplo 5 min)?
5. **Notificação do atalho de pausa (RF-27):** a notificação do sistema pode aparecer na tela da live se o streamer capturar a tela inteira. Seria melhor um aviso só sonoro, ou nenhum?
6. **Limite de teclas repetindo:** é preciso limitar quantas teclas repetem ao mesmo tempo, ou avisar quando duas disparam no mesmo segundo?
