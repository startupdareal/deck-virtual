import { useEffect, useReducer, useRef, useState } from 'preact/hooks';
import {
  EPIDEMIC_KEYS_PAGE, EpidemicRef, EpidemicResult, formatDuration, MAX_QUERY, typeLabel,
} from '../shared/epidemic';
import type { JSX } from 'preact';
import {
  COLORS, DEFAULT_COLOR, KEYS_PER_BANK, MAX_BANKS, MAX_BANK_NAME, MAX_LABEL, MAX_REPEAT_MIN, REPEAT_PRESETS,
} from '../shared/types';
import { baseName, formatMB, pad2 } from '../shared/paths';
import { comboFromEvent, displayCombo } from '../shared/accelerator';
import { getFunction, listFunctions, optionsFor } from '../functions/registry';
import type { DeckFunction, FieldDef } from '../functions/types';
import { Deck, keyIdOf } from './deck';
import { Icon } from './icons';

type Props = { deck: Deck };

function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

function useDeck(deck: Deck): void {
  const [, force] = useReducer((x: number, _: void) => x + 1, 0);
  useEffect(() => deck.subscribe(() => force(undefined)), [deck]);
}

/** Captura a combinação de teclas enquanto o usuário está gravando um atalho. */
function useRecorder(deck: Deck): void {
  const rec = deck.state.recording;
  useEffect(() => {
    if (!rec) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        void deck.cancelRecording();
        return;
      }
      const r = comboFromEvent(e, deck.host.platform, { requireModifier: rec.kind !== 'combo' });
      if (r.pending) return;
      if (r.error) void deck.cancelRecording(r.error);
      else if (r.combo) void deck.finishRecording(r.combo);
    };
    const onBlur = () => void deck.cancelRecording();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [rec, deck]);
}

export function App({ deck }: Props) {
  useDeck(deck);
  useRecorder(deck);
  const s = deck.state;
  if (!s.ready) return <div class="loading">Carregando…</div>;
  // No modo Usar o painel da tecla recolhe; só as Configurações (engrenagem) e a lista de repetições o reabrem.
  const panelOpen = s.mode === 'edit' || s.view === 'settings' || s.view === 'repeats';
  return (
    <div class="app">
      <TopBar deck={deck} />
      <div class={cx('workspace', !panelOpen && 'workspace--collapsed')}>
        <DeckArea deck={deck} showMessages={!panelOpen} />
        <aside
          class="panel"
          aria-label={s.view === 'settings' ? 'Configurações' : s.view === 'repeats' ? 'Repetições' : 'Configuração da tecla'}
          aria-hidden={!panelOpen}
          inert={!panelOpen}
        >
          {s.view === 'settings' ? (
            <SettingsPanel deck={deck} />
          ) : s.view === 'repeats' ? (
            <RepeatsPanel deck={deck} />
          ) : (
            <KeyPanel deck={deck} />
          )}
        </aside>
      </div>
    </div>
  );
}

// ---------- topo ----------

function TopBar({ deck }: Props) {
  const s = deck.state;
  const editing = s.mode === 'edit';
  const repeating = deck.repeatSpecs().length;
  const paused = s.repeat.paused;
  return (
    <header class="topbar">
      <div class="brand">
        <h1>Deck Virtual</h1>
        <p>Atribua uma função a cada tecla e aperte para disparar.</p>
      </div>
      <div class="topbar__actions">
        <div role="group" aria-label="Modo" class="segmented">
          <button type="button" class={cx('seg', !editing && 'seg--use')} aria-pressed={!editing} onClick={() => deck.setMode('use')}>
            Usar
          </button>
          <button type="button" class={cx('seg', editing && 'seg--edit')} aria-pressed={editing} onClick={() => deck.setMode('edit')}>
            Configurar
          </button>
        </div>
        <button
          type="button"
          class={cx('btn btn--tall', s.view === 'repeats' && 'btn--active')}
          aria-pressed={s.view === 'repeats'}
          onClick={() => deck.showRepeats(s.view !== 'repeats')}
        >
          <Icon name="repeat" />
          Repetições ({repeating})
        </button>
        {repeating > 0 && (
          <button type="button" class={cx('btn btn--tall', paused && 'btn--amber')} aria-pressed={paused} onClick={() => void deck.setRepeatsPaused(!paused)}>
            <Icon name={paused ? 'play' : 'pause'} />
            {paused ? 'Retomar repetições' : 'Pausar repetições'}
          </button>
        )}
        <button type="button" class="btn btn--tall" onClick={() => deck.stopAll()}>
          <Icon name="stop" />
          Parar tudo
        </button>
        <button
          type="button"
          class={cx('btn btn--tall btn--icon', s.view === 'settings' && 'btn--active')}
          aria-label="Configurações"
          aria-pressed={s.view === 'settings'}
          title="Configurações"
          onClick={() => deck.showSettings(s.view !== 'settings')}
        >
          <Icon name="gear" size={18} />
        </button>
      </div>
    </header>
  );
}

// ---------- deck ----------

function DeckArea({ deck, showMessages }: Props & { showMessages: boolean }) {
  const s = deck.state;
  const bank = deck.bank;
  const active = deck.audio.activeKeyIds();
  const playingLabels = active
    .map((id) => {
      const [bankId, idx] = id.split(':');
      const key = s.config.banks.find((b) => b.id === bankId)?.keys[Number(idx)];
      return key ? deck.keyLabel(key) : null;
    })
    .filter(Boolean);
  const assigned = bank.keys.filter((k) => k.fn !== 'none').length;
  // Aviso antes da live: teclas deste conjunto que dependem de prévia online (PRD 0002, RF-33).
  const onlineCount = bank.keys.filter((k) => {
    const fn = getFunction(k.fn);
    return !!fn?.badge?.(deck.withOptions(fn, k))?.online;
  }).length;
  const status = playingLabels.length
    ? `Tocando: ${playingLabels.join(' · ')}`
    : `${assigned}/${KEYS_PER_BANK} teclas atribuídas`;

  return (
    <section class="deck" aria-label="Teclas do deck">
      <div class="deck__bar">
        <BankBar deck={deck} />
        <div class="deck__status">
          {onlineCount > 0 && (
            <span class="online-chip" title="Essas teclas tocam uma prévia online da Epidemic Sound">
              <Icon name="cloud" size={14} />
              {onlineCount} {onlineCount === 1 ? 'tecla precisa' : 'teclas precisam'} de internet
            </span>
          )}
          <div class={cx('status', playingLabels.length > 0 && 'status--playing')} aria-live="polite" title={status}>
            {status}
          </div>
        </div>
      </div>
      {showMessages && (s.error || s.notice) && (
        <div class="deck__messages">
          <Messages deck={deck} />
        </div>
      )}
      <div class="grid-wrap">
        <div class="grid">
          {bank.keys.map((_, i) => (
            <KeyButton key={`${bank.id}:${i}`} deck={deck} index={i} />
          ))}
        </div>
      </div>
    </section>
  );
}

function BankBar({ deck }: Props) {
  const s = deck.state;
  const editing = s.mode === 'edit';
  const banks = s.config.banks;
  const playingBanks = new Set(deck.audio.activeKeyIds().map((id) => id.split(':')[0]));
  return (
    <div class="banks">
      <div role="group" aria-label="Conjuntos de teclas" class="banks__list">
        {banks.map((b, i) => {
          const on = i === s.bankIndex;
          if (on && s.renamingBank) return <BankRename key={b.id} deck={deck} name={b.name} />;
          const count = b.keys.filter((k) => k.fn !== 'none').length;
          const playing = playingBanks.has(b.id);
          return (
            <button
              key={b.id}
              type="button"
              class={cx('bank', on && 'bank--on')}
              aria-pressed={on}
              aria-label={`${b.name}: ${count} ${count === 1 ? 'tecla' : 'teclas'} com função${playing ? ', tocando' : ''}`}
              onClick={() => deck.selectBank(i)}
              onDblClick={() => {
                if (!editing) return;
                deck.selectBank(i);
                deck.startRename();
              }}
              onDragEnter={() => {
                if (deck.dragSource) deck.selectBank(i);
              }}
              onDragOver={(e) => {
                if (deck.dragSource) e.preventDefault();
              }}
            >
              <span class="bank__name">{b.name}</span>
              <span class="bank__count">{count}</span>
              {playing && <span class="bank__dot" aria-hidden="true" />}
            </button>
          );
        })}
        {banks.length < MAX_BANKS && (
          <button type="button" class="bank-add" aria-label="Novo conjunto" title="Novo conjunto" onClick={() => deck.addBank()}>
            <Icon name="plus" size={18} />
          </button>
        )}
      </div>
      {editing && !s.renamingBank && (
        <div class="banks__tools">
          <button type="button" class="icon-btn" aria-label={`Renomear ${deck.bank.name}`} title="Renomear conjunto" onClick={() => deck.startRename()}>
            <Icon name="pencil" />
          </button>
          <button
            type="button"
            class="icon-btn"
            aria-label={`Excluir ${deck.bank.name}`}
            title={banks.length <= 1 ? 'Não é possível excluir o único conjunto' : 'Excluir conjunto'}
            disabled={banks.length <= 1}
            onClick={() => void deck.deleteBank()}
          >
            <Icon name="trash" />
          </button>
        </div>
      )}
    </div>
  );
}

function BankRename({ deck, name }: Props & { name: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const commit = () => {
    if (done.current) return;
    done.current = true;
    deck.renameBank(ref.current?.value ?? name);
  };
  return (
    <input
      ref={ref}
      class="bank-rename"
      type="text"
      aria-label="Nome do conjunto"
      maxLength={MAX_BANK_NAME}
      defaultValue={name}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') {
          done.current = true;
          deck.cancelRename();
        }
      }}
      onBlur={commit}
    />
  );
}

function KeyButton({ deck, index }: Props & { index: number }) {
  const s = deck.state;
  const bank = deck.bank;
  const k = bank.keys[index];
  const fn = k.fn !== 'none' ? getFunction(k.fn) : undefined;
  const keyId = keyIdOf(bank.id, index);
  const play = deck.audio.state(keyId);
  const playing = !!play;
  const empty = k.fn === 'none';
  const issue = deck.issueOf(keyId);
  const unknownFn = !empty && !fn;
  const shortcutFailed = !!k.shortcut && !!s.shortcutFailures[k.shortcut];
  const problem = issue?.short ?? (unknownFn ? 'Função desconhecida' : shortcutFailed ? 'Atalho indisponível' : '');
  const showProblem = !playing && !!problem;
  // A repetição disparou, mas outro som está tocando: espera a vez na fila.
  const queued = !playing && !empty && s.queued.includes(keyId);
  const label = deck.keyLabel(k);
  const badge = fn?.badge?.(deck.withOptions(fn, k)) ?? null;
  const sub = play?.sub ?? (queued ? 'Na fila' : problem || badge?.sub || '');
  const icon = empty ? 'plus' : showProblem ? 'alert' : playing ? 'stop' : badge?.icon ?? fn!.icon;
  const selected = s.mode === 'edit' && s.sel === index;
  const editing = s.mode === 'edit';
  // Selo de repetição: só mostra o que o processo principal mandou (PRD 0003, RF-16 a RF-18).
  const rep = empty ? undefined : deck.repeatOf(bank.id, index);
  const repPaused = !!rep && s.repeat.paused;
  const aria =
    `Tecla ${index + 1}: ${label}` +
    (playing ? ', tocando' : '') +
    (queued ? ', na fila' : '') +
    (showProblem ? `, ${problem}` : badge?.sub && !playing ? `, ${badge.sub}` : '') +
    (rep ? (repPaused ? ', repetição pausada' : `, repete a cada ${minutesText(rep.intervalMin)}`) : '') +
    (k.shortcut && !empty ? `, atalho ${displayCombo(k.shortcut, deck.host.platform)}` : '');

  return (
    <button
      type="button"
      class={cx(
        'key',
        empty && 'key--empty',
        !empty && 'key--set',
        playing && 'key--playing',
        queued && 'key--queued',
        showProblem && 'key--problem',
        selected && 'key--selected',
      )}
      style={{ '--c': k.color || DEFAULT_COLOR }}
      aria-label={aria}
      aria-pressed={editing ? selected : undefined}
      draggable={editing && !empty}
      onClick={() => deck.clickKey(index)}
      onDragStart={(e) => {
        deck.dragSource = { bankId: bank.id, index };
        e.dataTransfer?.setData('text/plain', keyId);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      }}
      onDragEnd={() => {
        deck.dragSource = null;
      }}
      onDragOver={(e) => {
        if (deck.dragSource) e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        deck.moveKey({ bankId: bank.id, index });
      }}
    >
      <span class="key__top">
        <span class="key__num">{pad2(index + 1)}</span>
        {rep && (
          <span class="key__rep" aria-hidden="true">
            <Icon name={repPaused ? 'pause' : 'repeat'} size={10} stroke={2.25} />
            {repPaused ? 'pausa' : formatRemaining(rep.remainingMs)}
          </span>
        )}
        {k.shortcut && !empty && <span class="key__sc">{displayCombo(k.shortcut, deck.host.platform)}</span>}
      </span>
      <span class="key__icon" aria-hidden="true">
        <Icon name={icon} size={30} stroke={1.75} />
      </span>
      <span class="key__text">
        <span class="key__label">{label}</span>
        {sub && !empty && <span class="key__sub">{sub}</span>}
      </span>
      {playing && <span class="key__bar" style={{ width: `${Math.round(play.progress * 1000) / 10}%` }} aria-hidden="true" />}
    </button>
  );
}

// ---------- painel da tecla ----------

function Messages({ deck }: Props) {
  const s = deck.state;
  return (
    <>
      {s.notice && (
        <div class="notice" role="status">
          <p>{s.notice}</p>
          <button type="button" class="btn btn--small" onClick={() => deck.dismissNotice()}>
            Ok
          </button>
        </div>
      )}
      {s.error && (
        <div class="error" role="alert">
          {s.error.source && <p class="error__source">{s.error.source}</p>}
          <p>{s.error.text}</p>
        </div>
      )}
    </>
  );
}

function KeyPanel({ deck }: Props) {
  const s = deck.state;
  const bank = deck.bank;
  const k = deck.selectedKey;
  const fn = k.fn !== 'none' ? getFunction(k.fn) : undefined;
  const keyId = deck.selKeyId;
  const active = deck.audio.isActive(keyId);
  const issue = deck.issueOf(keyId);
  const empty = k.fn === 'none';
  const color = k.color || DEFAULT_COLOR;

  return (
    <div class="panel__body">
      <div class="panel__head">
        <div class={cx('swatch', !empty && 'swatch--on')} style={{ '--c': color }} aria-hidden="true">
          {pad2(s.sel + 1)}
        </div>
        <div class="panel__titles">
          <p>
            {bank.name} · Tecla {pad2(s.sel + 1)}
          </p>
          <h2>{empty ? 'Tecla sem função' : deck.keyLabel(k)}</h2>
        </div>
      </div>

      <Messages deck={deck} />

      <div class="field">
        <span class="field__label" id="fn-label">
          Função
        </span>
        <div role="group" aria-labelledby="fn-label" class="fn-grid">
          <button type="button" class={cx('choice', empty && 'choice--on')} aria-pressed={empty} onClick={() => deck.setFunction('none')}>
            Nenhuma
          </button>
          {listFunctions().map((f) => (
            <button
              key={f.id}
              type="button"
              class={cx('choice', k.fn === f.id && 'choice--on')}
              aria-pressed={k.fn === f.id}
              title={f.description}
              onClick={() => deck.setFunction(f.id)}
            >
              <Icon name={f.icon} />
              {f.name}
            </button>
          ))}
        </div>
      </div>

      {empty && (
        <p class="empty-hint">
          Esta tecla está livre. Escolha uma função acima para ligar um som, uma playlist, um site, um programa ou um atalho a
          ela.
        </p>
      )}

      {!empty && !fn && (
        <p class="empty-hint">
          A função “{k.fn}” não existe nesta versão do app. Escolha outra função ou limpe a tecla.
        </p>
      )}

      {fn && (
        <>
          <LabelField deck={deck} />
          <ColorField deck={deck} />
          <ShortcutField deck={deck} />
          <RepeatField deck={deck} fn={fn} />
          {fn.fields.map((f) => (
            <FieldView key={`${k.fn}:${f.key}`} deck={deck} fn={fn} field={f} />
          ))}
          {issue && (
            <div class="issue" role="status">
              <p>
                <Icon name="alert" /> {issue.message}
              </p>
              {issue.action && (
                <button type="button" class="btn" onClick={() => void deck.runIssueAction()}>
                  {issue.action.label}
                </button>
              )}
            </div>
          )}
        </>
      )}

      {!empty && (
        <div class="actions">
          {fn && (
            <button type="button" class="btn btn--light" onClick={() => deck.testSelected()}>
              <Icon name={active ? 'stop' : 'play'} />
              {active ? 'Parar' : 'Testar'}
            </button>
          )}
          <button type="button" class="btn" onClick={() => deck.clearKey()}>
            <Icon name="x" />
            Limpar tecla
          </button>
          <button type="button" class="btn" onClick={() => deck.duplicateKey()}>
            <Icon name="copy" />
            Duplicar
          </button>
        </div>
      )}

      <p class="hint">
        {s.mode === 'edit'
          ? 'Você está configurando: clicar numa tecla a seleciona. Arraste uma tecla para trocá-la de lugar (solte sobre um conjunto para mudar de conjunto). Passe para Usar para disparar as teclas.'
          : 'Aperte uma tecla para disparar a função; aperte de novo para parar um som. Os atalhos globais funcionam mesmo com o app minimizado.'}
      </p>
    </div>
  );
}

function LabelField({ deck }: Props) {
  const k = deck.selectedKey;
  return (
    <div class="field">
      <label class="field__label" for="key-label">
        Rótulo da tecla
      </label>
      <input
        id="key-label"
        class="input"
        type="text"
        value={k.label ?? ''}
        maxLength={MAX_LABEL}
        placeholder="Ex.: Aplausos"
        onInput={(e) => deck.setLabel(e.currentTarget.value)}
      />
    </div>
  );
}

function ColorField({ deck }: Props) {
  const current = deck.selectedKey.color || DEFAULT_COLOR;
  return (
    <div class="field">
      <span class="field__label" id="color-label">
        Cor
      </span>
      <div role="group" aria-labelledby="color-label" class="swatches">
        {COLORS.map((c) => (
          <button
            key={c.hex}
            type="button"
            class={cx('color', current === c.hex && 'color--on')}
            style={{ '--c': c.hex }}
            aria-label={c.name}
            aria-pressed={current === c.hex}
            title={c.name}
            onClick={() => deck.setColor(c.hex)}
          >
            <span />
          </button>
        ))}
      </div>
    </div>
  );
}

function Recorder({
  deck, value, kind, fieldKey, emptyText, onClear,
}: Props & { value?: string; kind: 'shortcut' | 'combo' | 'pause'; fieldKey?: string; emptyText: string; onClear: () => void }) {
  const rec = deck.state.recording;
  const recording = !!rec && rec.kind === kind && rec.fieldKey === fieldKey;
  return (
    <div class="recorder">
      <span class={cx('combo', !value && 'combo--empty')} aria-live="polite">
        {recording ? 'Aperte a combinação… (Esc cancela)' : value ? displayCombo(value, deck.host.platform) : emptyText}
      </span>
      {recording ? (
        <button type="button" class="btn" onClick={() => void deck.cancelRecording()}>
          Cancelar
        </button>
      ) : (
        <button type="button" class="btn" onClick={() => void deck.startRecording(kind, fieldKey)}>
          <Icon name="record" />
          Gravar atalho
        </button>
      )}
      {value && !recording && (
        <button type="button" class="icon-btn" aria-label="Remover atalho" title="Remover atalho" onClick={onClear}>
          <Icon name="x" />
        </button>
      )}
    </div>
  );
}

function ShortcutField({ deck }: Props) {
  const s = deck.state;
  const k = deck.selectedKey;
  const failed = !!k.shortcut && !!s.shortcutFailures[k.shortcut];
  return (
    <div class="field">
      <span class="field__label">Atalho global</span>
      <Recorder deck={deck} value={k.shortcut} kind="shortcut" emptyText="Nenhum atalho" onClear={() => deck.clearShortcut()} />
      {s.config.shortcutsPaused && <p class="help">Os atalhos globais estão pausados nas Configurações.</p>}
      {failed && <p class="field-error">Esse atalho já está em uso por outro programa. Grave outra combinação.</p>}
      {!failed && !s.config.shortcutsPaused && (
        <p class="help">Funciona mesmo com o app minimizado ou com o jogo em foco.</p>
      )}
    </div>
  );
}

// ---------- campos específicos das funções ----------

function FieldView({ deck, fn, field }: Props & { fn: DeckFunction<any>; field: FieldDef }) {
  const k = deck.selectedKey;
  const opts = optionsFor(fn, k) as Record<string, unknown>;
  const value = opts[field.key];
  const id = `opt-${field.key}`;
  switch (field.type) {
    case 'audioFile': {
      const raw = field.onlineKey ? opts[field.onlineKey] : null;
      const sourceOnline = !field.sourceKey || opts[field.sourceKey] === 'epidemic';
      const online = sourceOnline && raw && typeof raw === 'object' && (raw as EpidemicRef).id ? (raw as EpidemicRef) : null;
      return <AudioFileField deck={deck} field={field} value={typeof value === 'string' ? value : ''} online={online} />;
    }
    case 'playlist':
      return <PlaylistField deck={deck} field={field} items={Array.isArray(value) ? (value as string[]) : []} />;
    case 'url': {
      const text = typeof value === 'string' ? value : '';
      const err = text ? fn.validate(opts) : null;
      return (
        <div class="field">
          <label class="field__label" for={id}>
            {field.label}
          </label>
          <input
            id={id}
            class="input"
            type="url"
            value={text}
            placeholder="https://"
            spellcheck={false}
            aria-invalid={!!err}
            onInput={(e) => deck.setOptions({ [field.key]: e.currentTarget.value })}
          />
          {err ? <p class="field-error">{err}</p> : field.help && <p class="help">{field.help}</p>}
        </div>
      );
    }
    case 'path': {
      const p = typeof value === 'string' ? value : '';
      return (
        <div class="field">
          <span class="field__label">{field.label}</span>
          <div class="filebox" title={p}>
            <Icon name="app" />
            <span class={cx('filebox__name', !p && 'muted')}>{p || 'Nada escolhido'}</span>
          </div>
          <button type="button" class="btn btn--primary" onClick={() => void deck.pickPathFor(field.key)}>
            <Icon name="folder" />
            Escolher programa ou arquivo
          </button>
          {field.help && <p class="help">{field.help}</p>}
        </div>
      );
    }
    case 'keyCombo':
      return (
        <div class="field">
          <span class="field__label">{field.label}</span>
          <Recorder
            deck={deck}
            value={typeof value === 'string' && value ? value : undefined}
            kind="combo"
            fieldKey={field.key}
            emptyText="Nenhum atalho gravado"
            onClear={() => deck.setOptions({ [field.key]: '' })}
          />
          {field.help && <p class="help">{field.help}</p>}
        </div>
      );
    case 'volume': {
      const pct = Math.round((typeof value === 'number' ? value : 0) * 100);
      return (
        <div class="field">
          <div class="field__row">
            <label class="field__label" for={id}>
              {field.label}
            </label>
            <span class="mono">{pct}%</span>
          </div>
          <input
            id={id}
            class="range"
            type="range"
            min={0}
            max={100}
            step={1}
            value={pct}
            onInput={(e) => deck.setOptions({ [field.key]: Number(e.currentTarget.value) / 100 })}
          />
        </div>
      );
    }
    case 'checkbox':
      return (
        <div class="field">
          <label class="check">
            <input type="checkbox" checked={value === true} onChange={(e) => deck.setOptions({ [field.key]: e.currentTarget.checked })} />
            <span>{field.label}</span>
          </label>
          {field.help && <p class="help">{field.help}</p>}
        </div>
      );
    default:
      return null;
  }
}

function AudioFileField({ deck, field, value, online }: Props & { field: FieldDef; value: string; online: EpidemicRef | null }) {
  const searchOpen = deck.state.search.open;
  const downloaded = !!online && online.mode === 'download' && !!online.localPath;
  const name = online ? online.title : value ? baseName(value) : '';
  return (
    <div class="field">
      <span class="field__label">{field.label}</span>
      <div class="filebox" title={online ? (downloaded ? online.localPath! : online.title) : value}>
        <Icon name={online && !downloaded ? 'cloud' : 'music'} />
        <span class={cx('filebox__name', !name && 'muted')}>{name || 'Nenhum arquivo escolhido'}</span>
        {online && <span class="source-badge">{downloaded ? 'EPIDEMIC SOUND' : 'PRÉVIA ONLINE'}</span>}
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn--primary" onClick={() => void deck.pickFolder()}>
          <Icon name="folder" />
          Escolher pasta
        </button>
        <button type="button" class="btn" onClick={() => void deck.pickSingleAudio(field, 'set')}>
          <Icon name="file" />
          Arquivo avulso
        </button>
      </div>
      {field.onlineKey && (
        <button
          type="button"
          class={cx('btn btn--wide', searchOpen && 'btn--active')}
          aria-expanded={searchOpen}
          onClick={() => deck.toggleSearch()}
        >
          <Icon name="search" />
          Buscar online
        </button>
      )}
      {field.onlineKey && searchOpen && <SearchBlock deck={deck} field={field} current={online} />}
      <FolderList
        deck={deck}
        current={new Set(!online && value ? [value] : [])}
        onPick={(p) => deck.assignAudio(field, p)}
        pickLabel="Ligar"
      />
    </div>
  );
}

function accountText(account: 'unknown' | 'free' | 'paid'): string {
  if (account === 'free') return 'Conta gratuita · a tecla guarda a prévia da faixa';
  if (account === 'paid') return 'Conta paga · a tecla baixa o arquivo completo';
  return 'Conta paga baixa o arquivo completo; conta gratuita guarda a prévia';
}

function SearchBlock({ deck, field, current }: Props & { field: FieldDef; current: EpidemicRef | null }) {
  const s = deck.state.search;
  const ep = deck.state.epidemic;
  const results = s.results;
  return (
    <div class="search" role="region" aria-label="Buscar na Epidemic Sound">
      <div class="search__head">
        <div class="search__titles">
          <span class="search__title">Buscar na Epidemic Sound</span>
          <span class="search__sub">{accountText(ep.account)}</span>
        </div>
        <button type="button" class="icon-btn" aria-label="Fechar busca" title="Fechar busca" onClick={() => deck.closeSearch()}>
          <Icon name="x" size={18} />
        </button>
      </div>

      {!ep.hasKey ? (
        <div class="search__connect">
          <p>Conecte sua conta da Epidemic Sound para buscar sons.</p>
          <button type="button" class="btn btn--primary" onClick={() => deck.showSettings(true)}>
            Abrir configurações
          </button>
        </div>
      ) : (
        <>
          <div role="group" aria-label="Tipo de busca" class="search__types">
            <button type="button" class={cx('stype', s.type === 'music' && 'stype--on')} aria-pressed={s.type === 'music'} onClick={() => deck.setSearchType('music')}>
              Músicas
            </button>
            <button
              type="button"
              class={cx('stype', s.type === 'soundEffect' && 'stype--on')}
              aria-pressed={s.type === 'soundEffect'}
              onClick={() => deck.setSearchType('soundEffect')}
            >
              Efeitos sonoros
            </button>
          </div>

          <div class="search__form">
            <label for="ep-query" class="search__label">
              O que você procura?
            </label>
            <div class="search__row">
              <input
                id="ep-query"
                class="input"
                type="search"
                maxLength={MAX_QUERY}
                value={s.query}
                placeholder="Ex.: aplausos, suspense, vinheta"
                onInput={(e) => deck.setSearchQuery(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void deck.runSearch();
                  }
                }}
              />
              <button type="button" class="btn btn--primary" disabled={s.loading} onClick={() => void deck.runSearch()}>
                Buscar
              </button>
            </div>
          </div>

          <div aria-live="polite" class="search__live">
            {s.loading && <p class="search__loading">{s.loadingText}</p>}
            {!s.loading && s.error && (
              <div class="search__error" role="alert">
                <p>{s.error.text}</p>
                {(s.error.code === 'auth' || s.error.code === 'nokey') && (
                  <button type="button" class="btn btn--small" onClick={() => deck.showSettings(true)}>
                    Abrir configurações
                  </button>
                )}
              </div>
            )}
          </div>

          {!s.loading && results && (
            <div class="results">
              {results.length === 0 ? (
                <p class="empty-box">Nenhum resultado para “{s.resultsFor}”. Tente outra palavra.</p>
              ) : (
                <>
                  <span class="mono">
                    {results.length} {results.length === 1 ? 'resultado' : 'resultados'} para “{s.resultsFor}”
                  </span>
                  {results.map((r) => (
                    <ResultItem key={`${r.type}:${r.id}`} deck={deck} field={field} r={r} current={current} />
                  ))}
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ResultItem({ deck, field, r, current }: Props & { field: FieldDef; r: EpidemicResult; current: EpidemicRef | null }) {
  const inKey = !!current && current.id === r.id && current.type === r.type;
  const previewing = deck.audio.previewing() === r.id;
  const dl = deck.state.downloading;
  const downloading = dl?.id === r.id;
  const dlError = deck.state.downloadError?.id === r.id ? deck.state.downloadError : null;
  const meta = [typeLabel(r.type), formatDuration(r.durationSec)].filter(Boolean).join(' · ');
  return (
    <div class={cx('result', inKey && 'result--on')}>
      <div class="result__row">
        <button
          type="button"
          class={cx('result__play', previewing && 'result__play--on')}
          aria-label={`${previewing ? 'Parar prévia de' : 'Ouvir prévia de'} ${r.title}`}
          aria-pressed={previewing}
          title={r.hasPreview ? undefined : 'Prévia indisponível para esta faixa'}
          disabled={!r.hasPreview}
          onClick={() => void deck.togglePreview(r)}
        >
          <Icon name={previewing ? 'stop' : 'play'} />
        </button>
        <span class="result__text">
          <span class="result__title" title={r.title}>
            {r.title}
          </span>
          <span class="result__meta">{meta}</span>
        </span>
        {inKey ? (
          <button type="button" class="btn btn--small result__use result__use--on" disabled aria-label={`${r.title} já está na tecla`}>
            Na tecla
          </button>
        ) : downloading ? (
          <span class="result__dl" role="status">
            Baixando…{dl?.progress != null ? ` ${Math.round(dl.progress * 100)}%` : ''}
          </span>
        ) : (
          <button
            type="button"
            class="btn btn--small result__use"
            aria-label={`Usar ${r.title} nesta tecla`}
            disabled={!!dl}
            onClick={() => void deck.useResult(r, field)}
          >
            Usar
          </button>
        )}
      </div>
      {downloading && dl?.progress != null && (
        <span class="result__progress" aria-hidden="true">
          <span style={{ width: `${Math.round(dl.progress * 100)}%` }} />
        </span>
      )}
      {dlError && (
        <div class="result__error" role="alert">
          <p>{dlError.text}</p>
          <button type="button" class="btn btn--small" onClick={() => void deck.useResult(dlError.result, field)}>
            Tentar de novo
          </button>
        </div>
      )}
    </div>
  );
}

function EpidemicSettings({ deck }: Props) {
  const ep = deck.state.epidemic;
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const labels: Record<string, string> = {
    none: 'Nenhuma chave salva',
    checking: 'Verificando a chave…',
    connected: 'Conectado',
    invalid: 'Chave inválida ou expirada',
    offline: 'Sem conexão com a internet',
    error: 'Não foi possível verificar a chave',
  };
  const save = async () => {
    setSaving(true);
    const ok = await deck.saveEpidemicKey(draft);
    setSaving(false);
    if (ok) setDraft('');
  };
  return (
    <div class="field">
      <span class="field__label">Epidemic Sound</span>
      <div class={cx('ep-status', `ep-status--${ep.state}`)} role="status" aria-live="polite">
        <span class="ep-status__dot" aria-hidden="true" />
        {labels[ep.state] ?? ep.state}
        {ep.hasKey && <span class="mono ep-status__key">chave ••••{ep.last4}</span>}
      </div>
      <label for="ep-key" class="help">
        {ep.hasKey ? 'Trocar a chave de API do MCP' : 'Chave de API do MCP'}
      </label>
      <div class="search__row">
        <input
          id="ep-key"
          class="input"
          type="password"
          autocomplete="off"
          spellcheck={false}
          value={draft}
          placeholder={ep.hasKey ? 'Cole uma nova chave' : 'Cole sua chave aqui'}
          onInput={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save();
          }}
        />
        <button type="button" class="btn btn--primary" disabled={saving || !draft.trim()} onClick={() => void save()}>
          Salvar
        </button>
      </div>
      {ep.hasKey && (
        <div class="btn-row">
          <button type="button" class="btn" disabled={ep.state === 'checking'} onClick={() => void deck.testEpidemicKey()}>
            Testar conexão
          </button>
          <button type="button" class="btn" onClick={() => void deck.removeEpidemicKey()}>
            Remover chave
          </button>
        </div>
      )}
      <p class="help">
        Crie a chave na sua conta, em{' '}
        <button type="button" class="link" onClick={() => void deck.host.openUrl(EPIDEMIC_KEYS_PAGE)}>
          Account → API keys
        </button>
        . A chave vale 1 ano e fica guardada no cofre do sistema.
      </p>
      <p class="key-warning">A chave é pessoal. Não compartilhe com outras pessoas.</p>
      {ep.hasKey && ep.account !== 'unknown' && (
        <p class="help">Conta {ep.account === 'paid' ? 'paga: as faixas são baixadas e tocam sem internet.' : 'gratuita: as teclas tocam a prévia online.'}</p>
      )}
    </div>
  );
}

function PlaylistField({ deck, field, items }: Props & { field: FieldDef; items: string[] }) {
  return (
    <div class="field">
      <div class="field__row">
        <span class="field__label">{field.label}</span>
        <span class="mono">
          {items.length} {items.length === 1 ? 'item' : 'itens'}
        </span>
      </div>
      {items.length === 0 ? (
        <p class="empty-box">A playlist está vazia. Adicione arquivos da pasta abaixo ou um arquivo avulso.</p>
      ) : (
        <ol class="plist">
          {items.map((p, i) => (
            <li key={`${i}:${p}`} class="plist__item">
              <span class="plist__num">{i + 1}</span>
              <span class="plist__name" title={p}>
                {baseName(p)}
              </span>
              <button type="button" class="icon-btn" aria-label={`Subir ${baseName(p)}`} disabled={i === 0} onClick={() => deck.playlistMove(field.key, i, -1)}>
                <Icon name="up" />
              </button>
              <button
                type="button"
                class="icon-btn"
                aria-label={`Descer ${baseName(p)}`}
                disabled={i === items.length - 1}
                onClick={() => deck.playlistMove(field.key, i, 1)}
              >
                <Icon name="down" />
              </button>
              <button type="button" class="icon-btn" aria-label={`Remover ${baseName(p)}`} onClick={() => deck.playlistRemove(field.key, i)}>
                <Icon name="x" />
              </button>
            </li>
          ))}
        </ol>
      )}
      <div class="btn-row">
        <button type="button" class="btn btn--primary" onClick={() => void deck.pickFolder()}>
          <Icon name="folder" />
          Escolher pasta
        </button>
        <button type="button" class="btn" onClick={() => void deck.pickSingleAudio(field, 'add')}>
          <Icon name="file" />
          Arquivo avulso
        </button>
      </div>
      <FolderList deck={deck} current={new Set(items)} onPick={(p) => deck.playlistAdd(field.key, p)} pickLabel="Adicionar" />
    </div>
  );
}

function FolderList({
  deck, current, onPick, pickLabel,
}: Props & { current: Set<string>; onPick: (path: string) => void; pickLabel: string }) {
  const s = deck.state;
  const folder = s.folder;
  if (!folder) return s.folderLoading ? <p class="help">Lendo a pasta…</p> : null;
  const n = folder.files.length;
  return (
    <div class="folder">
      <div class="folder__head">
        <span class="folder__name" title={folder.folder}>
          Pasta: {baseName(folder.folder)}
        </span>
        <span class="mono">
          {n} {n === 1 ? 'arquivo' : 'arquivos'}
        </span>
        <button type="button" class="icon-btn" aria-label="Atualizar lista" title="Atualizar lista" onClick={() => deck.refreshFolder()}>
          <Icon name="refresh" />
        </button>
      </div>
      {n === 0 ? (
        <p class="empty-box">Nenhum arquivo .mp3 ou .wav nessa pasta.</p>
      ) : (
        <div class="folder__list" role="list">
          {folder.files.map((f) => {
            const on = current.has(f.path);
            const meta = f.sub ? `${f.sub.split('/').join(' / ')} · ${formatMB(f.size)}` : formatMB(f.size);
            return (
              <div role="listitem" key={f.path}>
                <button
                  type="button"
                  class={cx('file', on && 'file--on')}
                  aria-pressed={on}
                  aria-label={`${pickLabel} ${f.name}${f.sub ? `, em ${f.sub}` : ''}, ${formatMB(f.size)}`}
                  onClick={() => onPick(f.path)}
                >
                  <span class="badge">{f.ext}</span>
                  <span class="file__text">
                    <span class="file__name">{f.name}</span>
                    <span class="file__meta">{meta}</span>
                  </span>
                  {on && (
                    <span class="file__check">
                      <Icon name="check" />
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
      {folder.truncated && <p class="help">A pasta tem arquivos demais; só os primeiros 5000 aparecem.</p>}
    </div>
  );
}

// ---------- configurações gerais ----------

function SettingsPanel({ deck }: Props) {
  const s = deck.state;
  const c = s.config;
  const known = c.outputDeviceId === 'default' || s.devices.some((d) => d.id === c.outputDeviceId);
  const onDevice = (e: JSX.TargetedEvent<HTMLSelectElement>) => void deck.setOutputDevice(e.currentTarget.value);
  return (
    <div class="panel__body">
      <div class="panel__head">
        <div class="panel__titles">
          <p>Deck Virtual</p>
          <h2>Configurações</h2>
        </div>
        <button type="button" class="btn btn--small push-right" onClick={() => deck.showSettings(false)}>
          <Icon name="back" />
          Voltar
        </button>
      </div>

      <Messages deck={deck} />

      <div class="field">
        <label class="field__label" for="out-device">
          Saída de áudio
        </label>
        <select id="out-device" class="input" value={c.outputDeviceId} onChange={onDevice}>
          <option value="default">Padrão do sistema</option>
          {s.devices.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
          {!known && <option value={c.outputDeviceId}>Dispositivo desconectado</option>}
        </select>
        <p class="help">Para os sons chegarem à live, escolha o cabo de áudio virtual que o OBS captura.</p>
      </div>

      <div class="field">
        <span class="field__label">Atalhos</span>
        <label class="check">
          <input type="checkbox" checked={c.shortcutsPaused} onChange={(e) => deck.setShortcutsPaused(e.currentTarget.checked)} />
          <span>Pausar atalhos globais</span>
        </label>
      </div>

      <div class="field">
        <span class="field__label">Janela</span>
        <label class="check">
          <input type="checkbox" checked={c.alwaysOnTop} onChange={(e) => deck.setAlwaysOnTop(e.currentTarget.checked)} />
          <span>Sempre no topo</span>
        </label>
        <p class="help">Fechar a janela mantém o Deck Virtual na bandeja do sistema, com os atalhos ativos. Para sair, use “Sair” no menu da bandeja.</p>
      </div>

      <PauseShortcutField deck={deck} />

      <EpidemicSettings deck={deck} />

      <div class="field">
        <span class="field__label">Backup</span>
        <div class="btn-row">
          <button type="button" class="btn" onClick={() => void deck.exportConfig()}>
            Exportar…
          </button>
          <button type="button" class="btn" onClick={() => void deck.importConfig()}>
            Importar…
          </button>
        </div>
        <p class="help">Salva toda a configuração num arquivo .json, para backup ou para levar a outro computador.</p>
      </div>

      <AutoBackups deck={deck} />
    </div>
  );
}

// ---------- repetir a cada X minutos (PRD 0003) ----------

function minutesText(min: number): string {
  return `${min} ${min === 1 ? 'minuto' : 'minutos'}`;
}

/** m:ss a partir do tempo restante que o processo principal mandou. */
function formatRemaining(ms: number | null): string {
  if (ms === null) return '—';
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function RepeatField({ deck, fn }: Props & { fn: DeckFunction<any> }) {
  const s = deck.state;
  const k = deck.selectedKey;
  const keyId = deck.selKeyId;
  const min = k.repeatMin ?? 0;
  // "Outro" aberto à mão mesmo com um valor de botão pronto; fecha ao trocar de tecla.
  const [custom, setCustom] = useState(false);
  useEffect(() => setCustom(false), [keyId]);
  const isPreset = (REPEAT_PRESETS as readonly number[]).includes(min);
  const otherOn = min > 0 && (!isPreset || custom);
  const disabled = !!fn.noRepeat;
  const rep = deck.repeatOf(deck.bank.id, s.sel);
  const paused = s.repeat.paused;

  const choose = (v: number) => {
    setCustom(false);
    deck.setRepeat(v);
  };
  const openOther = () => {
    setCustom(true);
    if (min === 0) deck.setRepeat(10); // RF-3: valor inicial 10
  };
  const commitOther = (raw: string) => {
    const n = Number(raw);
    // Fora da faixa vai para o limite mais próximo (1 a 240).
    deck.setRepeat(Number.isFinite(n) ? Math.min(MAX_REPEAT_MIN, Math.max(1, Math.round(n))) : 10);
  };

  const explain = disabled
    ? fn.noRepeat!
    : min === 0
      ? 'A tecla só dispara quando você aperta.'
      : `Dispara sozinha a cada ${minutesText(min)} · ${
        paused ? 'repetições pausadas' : rep ? `próxima em ${formatRemaining(rep.remainingMs)}` : 'começando…'
      }. Se o som ainda estiver tocando, espera a próxima vez.`;
  // Anunciado só quando o estado muda, não a cada segundo.
  const liveState = disabled ? '' : min === 0 ? 'Repetição desligada' : paused ? 'Repetição pausada' : `Repete a cada ${minutesText(min)}`;

  const options: { label: string; on: boolean; act: () => void }[] = [
    { label: 'Desligado', on: min === 0, act: () => choose(0) },
    ...REPEAT_PRESETS.map((p) => ({ label: `${p} min`, on: min === p && !custom, act: () => choose(p) })),
    { label: 'Outro', on: otherOn, act: openOther },
  ];

  return (
    <div class="field">
      <span class="field__label" id="repeat-label">
        Repetir a cada
      </span>
      <div role="group" aria-labelledby="repeat-label" class="repeat-grid">
        {options.map((o) => (
          <button
            key={o.label}
            type="button"
            class={cx('choice', o.on && !disabled && 'choice--on')}
            aria-pressed={o.on && !disabled}
            disabled={disabled}
            onClick={o.act}
          >
            {o.label}
          </button>
        ))}
      </div>
      {otherOn && !disabled && (
        <div class="repeat-other">
          <label for="repeat-min">A cada</label>
          <input
            id="repeat-min"
            class="input"
            type="number"
            min={1}
            max={MAX_REPEAT_MIN}
            step={1}
            value={min}
            onChange={(e) => commitOther(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitOther(e.currentTarget.value);
            }}
          />
          <span>minutos</span>
        </div>
      )}
      <p class={cx('help', min > 0 && !disabled && 'repeat-on')}>{explain}</p>
      <span class="sr-only" aria-live="polite">
        {liveState}
      </span>
      {min > 0 && !disabled && fn.repeatWarning && (
        <p class="repeat-warning">
          Atenção: esta tecla vai {fn.repeatWarning} a cada {minutesText(min)}.
        </p>
      )}
    </div>
  );
}

function PauseShortcutField({ deck }: Props) {
  const c = deck.state.config;
  const failed = !!c.repeatPauseShortcut && !!deck.state.shortcutFailures[c.repeatPauseShortcut];
  return (
    <div class="field">
      <span class="field__label">Atalho para pausar/retomar repetições</span>
      <Recorder
        deck={deck}
        value={c.repeatPauseShortcut ?? undefined}
        kind="pause"
        emptyText="Nenhum atalho"
        onClear={() => deck.clearPauseShortcut()}
      />
      {failed ? (
        <p class="field-error">Esse atalho já está em uso por outro programa. Grave outra combinação.</p>
      ) : (
        <p class="help">
          Alterna entre pausar e retomar todas as repetições, mesmo com o jogo em foco. Também é desligado por “Pausar atalhos globais”.
        </p>
      )}
    </div>
  );
}

function RepeatsPanel({ deck }: Props) {
  const s = deck.state;
  const paused = s.repeat.paused;
  const rows = s.repeat.items
    .map((r) => {
      const bank = s.config.banks.find((b) => b.id === r.bankId);
      const key = bank?.keys[r.index];
      return bank && key ? { r, bank, key } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    // Da próxima repetição mais próxima para a mais distante (RF-30). Pausado: pelo intervalo.
    .sort((a, b) => (a.r.remainingMs ?? a.r.intervalMin * 60_000) - (b.r.remainingMs ?? b.r.intervalMin * 60_000));

  return (
    <div class="panel__body">
      <div class="panel__head">
        <div class="panel__titles">
          <p>Todos os conjuntos</p>
          <h2>Repetições ({rows.length})</h2>
        </div>
        <button type="button" class="btn btn--small push-right" onClick={() => deck.showRepeats(false)}>
          <Icon name="back" />
          Voltar
        </button>
      </div>

      <Messages deck={deck} />

      {rows.length > 0 && (
        <button type="button" class={cx('btn', paused && 'btn--amber')} onClick={() => void deck.setRepeatsPaused(!paused)}>
          <Icon name={paused ? 'play' : 'pause'} />
          {paused ? 'Retomar repetições' : 'Pausar repetições'}
        </button>
      )}

      {rows.length === 0 ? (
        <p class="empty-box">Nenhuma tecla está repetindo.</p>
      ) : (
        <ul class="replist">
          {rows.map(({ r, bank, key }) => {
            const label = deck.keyLabel(key);
            const queued = s.queued.includes(keyIdOf(r.bankId, r.index));
            return (
              <li key={r.repeatId} class="reprow">
                <div class="reprow__main">
                  <span class="reprow__swatch" style={{ '--c': key.color || DEFAULT_COLOR }} aria-hidden="true">
                    {pad2(r.index + 1)}
                  </span>
                  <span class="reprow__text">
                    <span class="reprow__label">{label}</span>
                    <span class="reprow__meta">
                      {bank.name} · a cada {r.intervalMin} min
                      {queued && ' · na fila'}
                    </span>
                  </span>
                  <span class={cx('reprow__time', paused && 'reprow__time--paused')}>{paused ? 'pausa' : formatRemaining(r.remainingMs)}</span>
                </div>
                <div class="reprow__actions">
                  <button type="button" class="btn btn--small" aria-label={`Ir para a tecla ${pad2(r.index + 1)}, ${label}`} onClick={() => deck.goToKey(r.bankId, r.index)}>
                    Ir para a tecla
                  </button>
                  <button type="button" class="btn btn--small" aria-label={`Disparar agora ${label}`} onClick={() => deck.fireNow(r.bankId, r.index)}>
                    Disparar agora
                  </button>
                  <button type="button" class="btn btn--small" aria-label={`Desligar a repetição de ${label}`} onClick={() => deck.disableRepeat(r.bankId, r.index)}>
                    Desligar
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function AutoBackups({ deck }: Props) {
  const list = deck.state.backups;
  return (
    <div class="field">
      <span class="field__label">Cópias automáticas</span>
      <p class="help">
        O app guarda sozinho uma cópia da configuração ao abrir e, enquanto você edita, no máximo a cada 10 minutos. Ficam as 10 mais recentes, na pasta
        “backups” do Deck Virtual.
      </p>
      <button type="button" class="btn" onClick={() => void deck.openBackupsFolder()}>
        <Icon name="folder" />
        Abrir pasta das cópias
      </button>
      {list.length === 0 ? (
        <p class="empty-box">Ainda não há cópias. A primeira é feita na próxima vez que o app abrir ou que você mudar algo.</p>
      ) : (
        <ul class="backups">
          {list.map((b) => {
            const when = new Date(b.date).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
            const what = `${b.keys} ${b.keys === 1 ? 'tecla' : 'teclas'} · ${b.banks} ${b.banks === 1 ? 'conjunto' : 'conjuntos'}`;
            return (
              <li key={b.name} class="backup">
                <span class="backup__text">
                  <span class="backup__date">{when}</span>
                  <span class="backup__meta">{what}</span>
                </span>
                <button type="button" class="btn btn--small" aria-label={`Restaurar a cópia de ${when}, ${what}`} onClick={() => void deck.restoreBackup(b)}>
                  Restaurar
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
