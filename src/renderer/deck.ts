// Estado e ações do deck. Não conhece nenhuma função pelo nome: tudo passa pelo registro (RF-40).
import {
  BackupInfo, Config, DEFAULT_COLOR, FolderListing, HostApi, KEYS_PER_BANK, KeyConfig, MAX_BANKS, MAX_BANK_NAME, MAX_LABEL,
  RepeatSpec, RepeatStatus, ShortcutBinding, ShortcutSyncResult,
} from '../shared/types';
import { clampRepeatMin, defaultConfig, emptyKey, makeBank, newRepeatId } from '../shared/defaults';
import { getFunction, optionsFor } from '../functions/registry';
import { DeckFunction, FieldDef, KeyIssue, KeyRunError, RunContext } from '../functions/types';
import {
  EPIDEMIC_MESSAGES, EpidemicRef, EpidemicResult, EpidemicStatus, EpidemicType, epidemicMediaRef, MAX_QUERY,
} from '../shared/epidemic';
import { dirName, isAudioFileName, pad2 } from '../shared/paths';
import { displayCombo } from '../shared/accelerator';
import { AudioEngine } from './audioEngine';
import { RepeatQueue } from './repeatQueue';

export type Mode = 'use' | 'edit';

export interface DeviceOption {
  id: string;
  label: string;
}

export interface Recording {
  /** shortcut: atalho global da tecla; combo: "Enviar atalho"; pause: atalho de pausar repetições. */
  kind: 'shortcut' | 'combo' | 'pause';
  bankIndex: number;
  sel: number;
  fieldKey?: string;
}

export interface SearchState {
  open: boolean;
  type: EpidemicType;
  query: string;
  loading: boolean;
  loadingText: string;
  results: EpidemicResult[] | null;
  /** Texto e tipo da busca que gerou `results`. */
  resultsFor: string;
  resultsType: EpidemicType;
  error: { text: string; code?: string } | null;
}

export interface DeckState {
  epidemic: EpidemicStatus;
  search: SearchState;
  downloading: { id: string; progress: number | null } | null;
  downloadError: { id: string; text: string; result: EpidemicResult } | null;
  /** Alertas que aparecem quando a tecla falha ao tocar (ex.: "Sem internet"). */
  runIssues: Record<string, KeyIssue>;
  ready: boolean;
  config: Config;
  bankIndex: number;
  sel: number;
  mode: Mode;
  view: 'key' | 'settings' | 'repeats';
  /** Estado das repetições como o processo principal manda (PRD 0003). */
  repeat: RepeatStatus;
  /** Teclas (bankId:index) cuja repetição de som espera outro som acabar. */
  queued: string[];
  folder: FolderListing | null;
  folderLoading: boolean;
  error: { text: string; source?: string } | null;
  notice: string;
  issues: Record<string, KeyIssue>;
  shortcutFailures: Record<string, true>;
  devices: DeviceOption[];
  recording: Recording | null;
  backups: BackupInfo[];
  renamingBank: boolean;
}

export const keyIdOf = (bankId: string, index: number) => `${bankId}:${index}`;

type ShortcutTarget = { kind: 'key'; bankIndex: number; sel: number } | { kind: 'pause' };

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export class Deck {
  state: DeckState;
  readonly audio = new AudioEngine();
  dragSource: { bankId: string; index: number } | null = null;
  private listeners = new Set<() => void>();
  private shortcutSignature = '';
  private issueTimer: ReturnType<typeof setTimeout> | undefined;
  private searchSeq = 0;
  private noSubWarned = false;
  private repeatSignature = '';
  /** Teclas cuja repetição já avisou que foi pulada por um problema (RF-13: avisa uma vez só). */
  private repeatWarned = new Set<string>();
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  /** Repetições de som esperam a vez: nunca tocam por cima de outro som. */
  readonly repeatQueue = new RepeatQueue({
    playing: () => this.audio.activeKeyIds().length > 0,
    play: async (keyId) => {
      const cut = keyId.lastIndexOf(':');
      await this.runKey(keyId.slice(0, cut), Number(keyId.slice(cut + 1)), 'repeat');
    },
    changed: (ids) => this.set({ queued: [...ids] }),
  });

  constructor(readonly host: HostApi) {
    this.state = {
      epidemic: { hasKey: false, last4: '', state: 'none', account: 'unknown' },
      search: {
        open: false, type: 'soundEffect', query: '', loading: false, loadingText: '', results: null,
        resultsFor: '', resultsType: 'soundEffect', error: null,
      },
      downloading: null,
      downloadError: null,
      runIssues: {},
      ready: false,
      config: defaultConfig(),
      bankIndex: 0,
      sel: 0,
      mode: 'edit',
      view: 'key',
      repeat: { paused: false, items: [] },
      queued: [],
      folder: null,
      folderLoading: false,
      error: null,
      notice: '',
      issues: {},
      shortcutFailures: {},
      devices: [],
      recording: null,
      backups: [],
      renamingBank: false,
    };
    // Uma falha numa tecla nunca afeta as outras (RF-53): só mostra a mensagem.
    this.audio.onError = (keyId, msg) => this.setError(msg, this.describeKeyId(keyId));
    this.audio.subscribe(() => {
      this.emit();
      // Um som acabou ou parou: a próxima repetição da fila pode tocar.
      this.repeatQueue.pump();
    });
  }

  // ---------- assinatura de mudanças ----------

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }

  private set(patch: Partial<DeckState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  // ---------- leitura ----------

  get bank() {
    return this.state.config.banks[this.state.bankIndex];
  }

  get selectedKey(): KeyConfig {
    return this.bank.keys[this.state.sel];
  }

  get selKeyId(): string {
    return keyIdOf(this.bank.id, this.state.sel);
  }

  ctx(keyId: string): RunContext {
    return {
      keyId,
      host: this.host,
      audio: this.audio,
      platform: this.host.platform,
      openSettings: () => this.showSettings(true),
      stopEverything: () => this.stopAll(),
    };
  }

  /** Problema persistente ou o alerta da última falha ao tocar. */
  issueOf(keyId: string): KeyIssue | undefined {
    return this.state.runIssues[keyId] ?? this.state.issues[keyId];
  }

  private setRunIssue(keyId: string, issue: KeyIssue | null): void {
    const cur = this.state.runIssues;
    if (!issue && !(keyId in cur)) return;
    const next = { ...cur };
    if (issue) next[keyId] = issue;
    else delete next[keyId];
    this.set({ runIssues: next });
  }

  withOptions(fn: DeckFunction<any>, key: KeyConfig): KeyConfig {
    return { ...key, options: optionsFor(fn, key) };
  }

  keyLabel(key: KeyConfig): string {
    if (key.fn === 'none') return 'Vazia';
    return key.label || getFunction(key.fn)?.name || key.fn;
  }

  describeKeyId(keyId: string): string | undefined {
    const [bankId, idx] = keyId.split(':');
    const bank = this.state.config.banks.find((b) => b.id === bankId);
    const key = bank?.keys[Number(idx)];
    return bank && key ? `${bank.name} · Tecla ${pad2(Number(idx) + 1)} · ${this.keyLabel(key)}` : undefined;
  }

  // ---------- mensagens (RF-52) ----------

  setError(text: string, source?: string): void {
    this.set({ error: { text, source } });
  }

  clearError(): void {
    if (this.state.error) this.set({ error: null });
  }

  setNotice(text: string): void {
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.set({ notice: text });
  }

  /** Aviso que some sozinho depois de alguns segundos (se nenhum outro aviso o substituir). */
  flashNotice(text: string, ms = 8000): void {
    this.setNotice(text);
    this.noticeTimer = setTimeout(() => {
      if (this.state.notice === text) this.set({ notice: '' });
    }, ms);
  }

  dismissNotice(): void {
    this.set({ notice: '' });
  }

  // ---------- inicialização ----------

  async init(): Promise<void> {
    let config = defaultConfig();
    let notice = '';
    try {
      const r = await this.host.loadConfig();
      config = r.config;
      notice = r.warning ?? '';
    } catch {
      notice = 'Não foi possível ler a configuração salva. O app começou com a configuração padrão.';
    }
    const assigned = config.banks.some((b) => b.keys.some((k) => k.fn !== 'none'));
    this.state = { ...this.state, ready: true, config, mode: assigned ? 'use' : 'edit', notice };
    this.emit();

    this.host.onShortcut((bankId, index) => void this.runKey(bankId, index));
    this.host.onRepeatFire((bankId, index) => this.repeatFired(bankId, index));
    this.host.onRepeatStatus((repeat) => {
      // Repetições pausadas (botão, atalho ou Parar tudo): quem esperava na fila não toca mais.
      if (repeat.paused) this.repeatQueue.clear();
      this.set({ repeat });
    });
    this.host.onEpidemicProgress((id, progress) => {
      if (this.state.downloading?.id === id) this.set({ downloading: { id, progress } });
    });
    void this.refreshEpidemic(true);
    this.host.onTrayStopAll(() => this.stopAll());
    window.addEventListener('focus', () => this.scheduleIssues());
    navigator.mediaDevices?.addEventListener?.('devicechange', () => void this.refreshDevices(false));

    await this.syncShortcuts(true);
    // As repetições sempre voltam ativas, com contagem nova a partir da abertura (RF-35/RF-36).
    await this.syncRepeats(true);
    const repeating = this.repeatSpecs().length;
    if (repeating > 0 && !notice) {
      this.flashNotice(
        `${repeating} ${repeating === 1 ? 'tecla vai' : 'teclas vão'} repetir automaticamente. Use Pausar repetições se não quiser.`,
      );
    }
    await this.refreshDevices(true);
    this.scheduleIssues();
    this.prepareBank();
    if (config.lastFolder) void this.loadFolder(config.lastFolder, true);
  }

  // ---------- configuração ----------

  private updateConfig(mutate: (c: Config) => void): void {
    const next = structuredClone(this.state.config);
    mutate(next);
    this.state = { ...this.state, config: next };
    this.emit();
    this.host.saveConfig(next); // salva sozinho, sem botão (RF-46)
    void this.syncShortcuts(false);
    void this.syncRepeats(false);
    this.scheduleIssues();
  }

  private updateKeyAt(bankIndex: number, index: number, mutate: (k: KeyConfig) => KeyConfig | void): void {
    this.updateConfig((c) => {
      const bank = c.banks[bankIndex];
      if (!bank) return;
      const r = mutate(bank.keys[index]);
      if (r) bank.keys[index] = r;
    });
  }

  private updateSelected(mutate: (k: KeyConfig) => KeyConfig | void): void {
    this.updateKeyAt(this.state.bankIndex, this.state.sel, mutate);
  }

  // ---------- atalhos globais ----------

  private applyShortcutResult(r: ShortcutSyncResult): void {
    const failures: Record<string, true> = {};
    for (const a of r.failed) failures[a] = true;
    this.set({ shortcutFailures: failures });
  }

  async syncShortcuts(force: boolean): Promise<void> {
    const c = this.state.config;
    const bindings: ShortcutBinding[] = [];
    c.banks.forEach((b) =>
      b.keys.forEach((k, index) => {
        if (k.fn !== 'none' && k.shortcut) bindings.push({ accelerator: k.shortcut, bankId: b.id, index });
      }),
    );
    // Atalho de pausar/retomar repetições: registrado junto, e também desligado por "Pausar atalhos globais".
    if (c.repeatPauseShortcut) bindings.push({ accelerator: c.repeatPauseShortcut, bankId: '', index: -1, action: 'repeatToggle' });
    const signature = JSON.stringify([bindings, c.shortcutsPaused]);
    if (!force && signature === this.shortcutSignature) return;
    this.shortcutSignature = signature;
    try {
      this.applyShortcutResult(await this.host.syncShortcuts(bindings, c.shortcutsPaused));
    } catch (e) {
      this.setError(messageOf(e));
    }
  }

  // ---------- executar teclas ----------

  /**
   * Executa a tecla. `origin: "repeat"` (PRD 0003, RF-11 a RF-13): faz o mesmo que um aperto, mas nunca para um
   * som que ainda toca (pula o ciclo) e avisa só uma vez quando a tecla tem problema.
   */
  async runKey(bankId: string, index: number, origin: 'press' | 'repeat' = 'press'): Promise<void> {
    const bank = this.state.config.banks.find((b) => b.id === bankId);
    const key = bank?.keys[index];
    if (!bank || !key || key.fn === 'none') return;
    const source = this.describeKeyId(keyIdOf(bankId, index));
    const keyId = keyIdOf(bankId, index);
    const repeat = origin === 'repeat';
    // Apertada à mão enquanto esperava na fila: já tocou agora, não toca de novo depois.
    if (!repeat) this.repeatQueue.remove(keyId);
    const fail = (text: string) => {
      if (!repeat) {
        this.setError(text, source);
        return;
      }
      if (this.repeatWarned.has(keyId)) return;
      this.repeatWarned.add(keyId);
      this.setError(`A repetição da tecla ${pad2(index + 1)} foi pulada: ${text}`, source);
    };
    const fn = getFunction(key.fn);
    if (!fn) {
      fail(`A função "${key.fn}" não existe nesta versão do app.`);
      return;
    }
    if (repeat && fn.noRepeat) return;
    const ctx = this.ctx(keyId);
    const full = this.withOptions(fn, key);
    try {
      if (fn.isActive?.(full, ctx)) {
        // Repetição com o som ainda tocando: pula este ciclo, sem cortar o som (RF-11).
        if (repeat) return;
        // Apertar de novo uma tecla que está tocando para o som (RF-22/RF-29).
        fn.stop?.(full, ctx);
        this.clearError();
        return;
      }
      const invalid = fn.validate(full.options as any);
      if (invalid) {
        fail(invalid);
        return;
      }
      await fn.run(full, ctx);
      this.setRunIssue(keyId, null);
      if (repeat) {
        // Problema resolvido: a próxima falha volta a avisar.
        this.repeatWarned.delete(keyId);
      } else {
        this.clearError();
      }
    } catch (e) {
      // Uma falha só marca esta tecla; as outras continuam funcionando (RF-53 / PRD 0002 RF-32).
      if (e instanceof KeyRunError) this.setRunIssue(keyId, e.issue);
      if ((e as { code?: string }).code === 'auth') void this.refreshEpidemic(false);
      fail(messageOf(e));
      this.scheduleIssues();
    }
  }

  /** Clique numa tecla: no modo Configurar só seleciona (RF-6). */
  clickKey(index: number): void {
    if (this.state.recording) return;
    this.set({ sel: index, view: 'key' });
    if (this.state.mode === 'use') void this.runKey(this.bank.id, index);
  }

  testSelected(): void {
    void this.runKey(this.bank.id, this.state.sel);
  }

  /**
   * O processo principal mandou repetir uma tecla. Funções que tocam som passam pela fila (nunca por cima de
   * outro som); as outras (abrir site, enviar atalho…) executam na hora.
   */
  private repeatFired(bankId: string, index: number): void {
    const key = this.state.config.banks.find((b) => b.id === bankId)?.keys[index];
    const fn = key ? getFunction(key.fn) : undefined;
    if (!key || !fn?.isActive || fn.noRepeat) {
      void this.runKey(bankId, index, 'repeat');
      return;
    }
    const keyId = keyIdOf(bankId, index);
    // O som desta tecla ainda toca: pula o ciclo, sem cortar o som e sem entrar na fila (RF-11).
    if (fn.isActive(this.withOptions(fn, key), this.ctx(keyId))) return;
    this.repeatQueue.fire(keyId);
  }

  /** Parar tudo: para os sons, esvazia a fila e também pausa as repetições (PRD 0003, RF-24). */
  stopAll(): void {
    // Antes de parar os sons, senão a fila tocaria a próxima assim que o som atual parasse.
    this.repeatQueue.clear();
    this.audio.stopAll();
    this.audio.stopPreview();
    this.clearError();
    if (this.repeatSpecs().length > 0) {
      void this.setRepeatsPaused(true);
      this.setNotice('Sons parados e repetições pausadas. Use Retomar repetições para voltar.');
    }
  }

  // ---------- repetir a cada X minutos (PRD 0003) ----------

  /** Teclas que devem repetir: função existente que permite repetir, intervalo ligado. */
  repeatSpecs(config: Config = this.state.config): RepeatSpec[] {
    const out: RepeatSpec[] = [];
    for (const b of config.banks) {
      b.keys.forEach((k, index) => {
        const fn = getFunction(k.fn);
        if (!fn || fn.noRepeat || !k.repeatMin || !k.repeatId) return;
        out.push({ repeatId: k.repeatId, bankId: b.id, index, intervalMin: k.repeatMin });
      });
    }
    return out;
  }

  async syncRepeats(force: boolean): Promise<void> {
    const specs = this.repeatSpecs();
    // Tecla que deixou de repetir (desligada, limpa, conjunto excluído) sai da fila.
    const repeating = new Set(specs.map((r) => keyIdOf(r.bankId, r.index)));
    this.repeatQueue.keep((id) => repeating.has(id));
    const signature = JSON.stringify(specs);
    if (!force && signature === this.repeatSignature) return;
    this.repeatSignature = signature;
    try {
      this.set({ repeat: await this.host.syncRepeats(specs) });
    } catch (e) {
      this.setError(messageOf(e));
    }
  }

  async setRepeatsPaused(paused: boolean): Promise<void> {
    try {
      this.set({ repeat: await this.host.setRepeatsPaused(paused) });
      if (!paused && this.state.notice.startsWith('Sons parados e repetições pausadas')) this.dismissNotice();
    } catch (e) {
      this.setError(messageOf(e));
    }
  }

  /** Estado da repetição de uma tecla (só mostra o que o processo principal mandou). */
  repeatOf(bankId: string, index: number): RepeatStatus['items'][number] | undefined {
    return this.state.repeat.items.find((r) => r.bankId === bankId && r.index === index);
  }

  /** Liga, troca ou desliga o intervalo. Ligar ou trocar começa uma contagem nova a partir de agora (RF-8, RF-10). */
  setRepeat(minutes: number, target?: { bankIndex: number; sel: number }): void {
    const v = clampRepeatMin(minutes);
    const bi = target?.bankIndex ?? this.state.bankIndex;
    const i = target?.sel ?? this.state.sel;
    this.updateKeyAt(bi, i, (k) => {
      if (k.fn === 'none') return;
      if ((k.repeatMin ?? 0) === v) return;
      k.repeatMin = v;
      if (v > 0) k.repeatId = newRepeatId();
      else delete k.repeatId;
    });
    this.repeatWarned.delete(keyIdOf(this.state.config.banks[bi]?.id ?? '', i));
  }

  /** Lista de repetições: abre o conjunto, seleciona a tecla e abre o painel dela (RF-31). */
  goToKey(bankId: string, index: number): void {
    const bi = this.state.config.banks.findIndex((b) => b.id === bankId);
    if (bi < 0) return;
    this.set({ bankIndex: bi, sel: index, mode: 'edit', view: 'key', renamingBank: false });
    this.prepareBank();
  }

  disableRepeat(bankId: string, index: number): void {
    const bi = this.state.config.banks.findIndex((b) => b.id === bankId);
    if (bi >= 0) this.setRepeat(0, { bankIndex: bi, sel: index });
  }

  /** "Disparar agora" (RF-33): executa como um aperto; o relógio fixo não muda. */
  fireNow(bankId: string, index: number): void {
    void this.runKey(bankId, index);
  }

  showRepeats(on: boolean): void {
    this.set({ view: on ? 'repeats' : 'key' });
  }

  setMode(mode: Mode): void {
    this.set({ mode, renamingBank: false });
    this.clearError();
  }

  showSettings(on: boolean): void {
    this.set({ view: on ? 'settings' : 'key' });
    if (on) void this.loadBackups();
  }

  // ---------- conjuntos ----------

  selectBank(i: number): void {
    if (i === this.state.bankIndex || !this.state.config.banks[i]) return;
    this.set({ bankIndex: i, sel: 0, renamingBank: false, view: this.state.view });
    this.clearError();
    this.prepareBank();
  }

  addBank(): void {
    const banks = this.state.config.banks;
    if (banks.length >= MAX_BANKS) return;
    const names = new Set(banks.map((b) => b.name));
    let n = banks.length + 1;
    while (names.has(`Conjunto ${n}`)) n++;
    this.updateConfig((c) => {
      c.banks.push(makeBank(`Conjunto ${n}`));
    });
    this.set({ bankIndex: this.state.config.banks.length - 1, sel: 0 });
    this.clearError();
  }

  startRename(): void {
    this.set({ renamingBank: true });
  }

  cancelRename(): void {
    this.set({ renamingBank: false });
  }

  renameBank(name: string): void {
    const clean = name.trim().slice(0, MAX_BANK_NAME);
    if (!clean) {
      this.set({ renamingBank: false });
      this.setError('O nome do conjunto não pode ficar vazio.');
      return;
    }
    const bi = this.state.bankIndex;
    this.updateConfig((c) => {
      c.banks[bi].name = clean;
    });
    this.set({ renamingBank: false });
    this.clearError();
  }

  async deleteBank(): Promise<void> {
    const banks = this.state.config.banks;
    if (banks.length <= 1) {
      this.setError('Não é possível excluir o único conjunto.');
      return;
    }
    const bank = this.bank;
    const ok = await this.host.confirm(
      `Excluir o conjunto "${bank.name}"?`,
      'As 15 teclas deste conjunto e os atalhos delas serão apagados. Essa ação não pode ser desfeita.',
      'Excluir conjunto',
    );
    if (!ok) return;
    this.audio.disposeWhere((id) => id.startsWith(bank.id + ':'));
    const bi = this.state.config.banks.findIndex((b) => b.id === bank.id);
    if (bi < 0) return;
    this.updateConfig((c) => {
      c.banks.splice(bi, 1);
    });
    this.set({ bankIndex: Math.min(bi, this.state.config.banks.length - 1), sel: 0 });
    this.clearError();
    this.prepareBank();
  }

  // ---------- edição da tecla ----------

  setFunction(fnId: string): void {
    const cur = this.selectedKey;
    if (cur.fn === fnId) return;
    this.audio.dispose(this.selKeyId);
    if (fnId === 'none') {
      this.updateSelected(() => emptyKey());
      this.clearError();
      return;
    }
    const fn = getFunction(fnId);
    if (!fn) return;
    this.updateSelected((k) => {
      const next: KeyConfig = {
        fn: fnId,
        color: k.color ?? DEFAULT_COLOR,
        options: structuredClone(fn.defaultOptions),
      };
      if (k.shortcut) next.shortcut = k.shortcut;
      // Trocar a função mantém o intervalo e a contagem (PRD 0003, RF-5). Tecla nova: Desligado.
      next.repeatMin = k.fn !== 'none' ? k.repeatMin ?? 0 : 0;
      if (next.repeatMin > 0 && k.repeatId) next.repeatId = k.repeatId;
      if (k.fn !== 'none' && k.label && k.autoLabel === false) {
        next.label = k.label;
        next.autoLabel = false;
      } else {
        const suggested = fn.suggestLabel?.(next.options as any);
        if (suggested) next.label = suggested;
        next.autoLabel = true;
      }
      return next;
    });
    this.clearError();
  }

  setLabel(text: string): void {
    const label = text.slice(0, MAX_LABEL);
    this.updateSelected((k) => {
      if (label) {
        k.label = label;
        k.autoLabel = false;
      } else {
        delete k.label;
        k.autoLabel = true;
      }
    });
  }

  setColor(hex: string): void {
    this.updateSelected((k) => {
      k.color = hex;
    });
  }

  /** Atualiza opções da tecla selecionada e refaz o rótulo automático, se o usuário não o editou (RF-21). */
  setOptions(patch: Record<string, unknown>, opts: { resetAudio?: boolean; target?: { bankIndex: number; sel: number } } = {}): void {
    const bankIndex = opts.target?.bankIndex ?? this.state.bankIndex;
    const sel = opts.target?.sel ?? this.state.sel;
    const bank = this.state.config.banks[bankIndex];
    const key = bank?.keys[sel];
    const fn = key ? getFunction(key.fn) : undefined;
    if (!bank || !key || !fn) return;
    const keyId = keyIdOf(bank.id, sel);
    if (opts.resetAudio) {
      this.audio.dispose(keyId);
      this.setRunIssue(keyId, null);
    }
    this.updateKeyAt(bankIndex, sel, (k) => {
      const merged = { ...optionsFor(fn, k), ...patch };
      k.options = merged;
      if (k.autoLabel !== false || !k.label) {
        const suggested = fn.suggestLabel?.(merged);
        if (suggested) {
          k.label = suggested;
          k.autoLabel = true;
        }
      }
    });
    if (typeof patch.volume === 'number') this.audio.setVolume(keyId, patch.volume);
    if (opts.resetAudio) this.prepareKey(bankIndex, sel);
  }

  clearKey(): void {
    this.audio.dispose(this.selKeyId);
    this.setRunIssue(this.selKeyId, null);
    this.updateSelected(() => emptyKey());
    this.clearError();
  }

  duplicateKey(): void {
    const src = this.selectedKey;
    if (src.fn === 'none') return;
    const keys = this.bank.keys;
    let target = -1;
    for (let step = 1; step < KEYS_PER_BANK; step++) {
      const i = (this.state.sel + step) % KEYS_PER_BANK;
      if (keys[i].fn === 'none') {
        target = i;
        break;
      }
    }
    if (target < 0) {
      this.setError('Não há tecla vazia neste conjunto para receber a cópia.');
      return;
    }
    const copy = structuredClone(src);
    delete copy.shortcut; // um atalho global só pode estar numa tecla
    // A cópia mantém o intervalo e começa a própria contagem do zero (PRD 0003, RF-6).
    if (copy.repeatMin) copy.repeatId = newRepeatId();
    this.updateKeyAt(this.state.bankIndex, target, () => copy);
    this.set({ sel: target });
    this.clearError();
    this.prepareKey(this.state.bankIndex, target);
  }

  /** Arrasta uma tecla para outra posição (inclusive de outro conjunto). As duas trocam de lugar (RF-15). */
  moveKey(to: { bankId: string; index: number }): void {
    const from = this.dragSource;
    this.dragSource = null;
    if (!from || (from.bankId === to.bankId && from.index === to.index)) return;
    const banks = this.state.config.banks;
    const fb = banks.findIndex((b) => b.id === from.bankId);
    const tb = banks.findIndex((b) => b.id === to.bankId);
    if (fb < 0 || tb < 0) return;
    // Mover reinicia a contagem (RF-6): as duas posições saem da fila.
    this.repeatQueue.remove(keyIdOf(from.bankId, from.index));
    this.repeatQueue.remove(keyIdOf(to.bankId, to.index));
    this.audio.dispose(keyIdOf(from.bankId, from.index));
    this.audio.dispose(keyIdOf(to.bankId, to.index));
    this.updateConfig((c) => {
      const a = c.banks[fb].keys[from.index];
      c.banks[fb].keys[from.index] = c.banks[tb].keys[to.index];
      c.banks[tb].keys[to.index] = a;
      // Mover mantém o intervalo e reinicia a contagem (PRD 0003, RF-6).
      for (const k of [c.banks[fb].keys[from.index], c.banks[tb].keys[to.index]]) {
        if (k.repeatMin) k.repeatId = newRepeatId();
      }
    });
    this.set({ bankIndex: tb, sel: to.index });
    this.clearError();
    this.prepareBank();
  }

  // ---------- arquivos ----------

  async pickFolder(): Promise<void> {
    try {
      const folder = await this.host.pickFolder(this.state.config.lastFolder ?? undefined);
      if (!folder) return;
      this.updateConfig((c) => {
        c.lastFolder = folder;
      });
      await this.loadFolder(folder, false);
    } catch (e) {
      this.setError(messageOf(e));
    }
  }

  async loadFolder(folder: string, silent: boolean): Promise<void> {
    this.set({ folderLoading: true });
    try {
      const listing = await this.host.listFolder(folder);
      this.set({ folder: listing, folderLoading: false });
      if (!silent) this.clearError();
    } catch (e) {
      this.set({ folderLoading: false, folder: silent ? null : this.state.folder });
      if (!silent) this.setError(messageOf(e));
    }
  }

  refreshFolder(): void {
    const f = this.state.folder?.folder ?? this.state.config.lastFolder;
    if (f) void this.loadFolder(f, false);
  }

  /** "Arquivo avulso": escolhe um único .mp3/.wav (RF-20). */
  async pickSingleAudio(field: FieldDef, mode: 'set' | 'add'): Promise<void> {
    try {
      const picked = await this.host.pickAudioFile(this.folderStart());
      if (!picked) return;
      if (!isAudioFileName(picked)) {
        this.setError('Escolha um arquivo .mp3 ou .wav.');
        return;
      }
      if (mode === 'set') this.assignAudio(field, picked);
      else this.playlistAdd(field.key, picked);
    } catch (e) {
      this.setError(messageOf(e));
    }
  }

  /** Liga um arquivo local. Se a tecla tinha uma faixa online, ela é substituída (PRD 0002, RF-22). */
  assignAudio(field: FieldDef, path: string): void {
    if (!isAudioFileName(path)) {
      this.setError('Escolha um arquivo .mp3 ou .wav.');
      return;
    }
    const patch: Record<string, unknown> = { [field.key]: path };
    if (field.sourceKey) patch[field.sourceKey] = 'local';
    if (field.onlineKey) patch[field.onlineKey] = null;
    this.setOptions(patch, { resetAudio: true });
    this.clearError();
  }

  private listOption(fieldKey: string): string[] {
    const key = this.selectedKey;
    const fn = getFunction(key.fn);
    if (!fn) return [];
    const v = (optionsFor(fn, key) as Record<string, unknown>)[fieldKey];
    return Array.isArray(v) ? (v as string[]) : [];
  }

  playlistAdd(fieldKey: string, path: string): void {
    if (!isAudioFileName(path)) {
      this.setError('Escolha um arquivo .mp3 ou .wav.');
      return;
    }
    this.setOptions({ [fieldKey]: [...this.listOption(fieldKey), path] });
    this.clearError();
  }

  playlistRemove(fieldKey: string, index: number): void {
    const items = this.listOption(fieldKey).filter((_, i) => i !== index);
    this.setOptions({ [fieldKey]: items }, { resetAudio: true });
  }

  playlistMove(fieldKey: string, index: number, delta: -1 | 1): void {
    const items = [...this.listOption(fieldKey)];
    const j = index + delta;
    if (j < 0 || j >= items.length) return;
    [items[index], items[j]] = [items[j], items[index]];
    this.setOptions({ [fieldKey]: items }, { resetAudio: true });
  }

  async pickPathFor(fieldKey: string): Promise<void> {
    try {
      const picked = await this.host.pickAnyPath();
      if (!picked) return;
      this.setOptions({ [fieldKey]: picked });
      this.clearError();
    } catch (e) {
      this.setError(messageOf(e));
    }
  }

  // ---------- gravação de atalhos ----------

  async startRecording(kind: Recording['kind'], fieldKey?: string): Promise<void> {
    // Desliga os atalhos globais enquanto grava, senão a combinação já usada nem chega à janela.
    try {
      await this.host.suspendShortcuts(true);
    } catch {
      /* segue gravando mesmo assim */
    }
    this.set({ recording: { kind, fieldKey, bankIndex: this.state.bankIndex, sel: this.state.sel } });
  }

  private async resumeShortcuts(): Promise<void> {
    try {
      this.applyShortcutResult(await this.host.suspendShortcuts(false));
    } catch (e) {
      this.setError(messageOf(e));
    }
  }

  async cancelRecording(error?: string): Promise<void> {
    if (!this.state.recording) return;
    this.set({ recording: null });
    await this.resumeShortcuts();
    if (error) this.setError(error);
  }

  async finishRecording(combo: string): Promise<void> {
    const rec = this.state.recording;
    if (!rec) return;
    this.set({ recording: null });
    try {
      if (rec.kind === 'combo' && rec.fieldKey) {
        this.setOptions({ [rec.fieldKey]: combo }, { target: { bankIndex: rec.bankIndex, sel: rec.sel } });
        this.clearError();
        return;
      }
      const target: ShortcutTarget = rec.kind === 'pause' ? { kind: 'pause' } : { kind: 'key', bankIndex: rec.bankIndex, sel: rec.sel };
      await this.assignShortcut(target, combo);
    } finally {
      await this.resumeShortcuts();
    }
  }

  /**
   * Grava um atalho global numa tecla ou no atalho de pausar repetições (PRD 0003, RF-28). Se outra tecla (ou o
   * atalho de pausa) já usa a combinação, pergunta se deve mover (RF-43); se o sistema recusar, avisa (RF-44).
   */
  private async assignShortcut(target: ShortcutTarget, combo: string): Promise<void> {
    const c0 = this.state.config;
    const banks = c0.banks;
    const current = target.kind === 'pause' ? c0.repeatPauseShortcut : banks[target.bankIndex]?.keys[target.sel]?.shortcut;
    if (current === combo) return;
    const shown = displayCombo(combo, this.host.platform);

    let owner: { bi: number; i: number } | 'pause' | null = null;
    banks.forEach((b, bi) =>
      b.keys.forEach((k, i) => {
        const isTarget = target.kind === 'key' && bi === target.bankIndex && i === target.sel;
        if (k.shortcut === combo && !isTarget) owner = { bi, i };
      }),
    );
    if (target.kind === 'key' && c0.repeatPauseShortcut === combo) owner = 'pause';

    const setOnTarget = (c: Config) => {
      if (target.kind === 'pause') c.repeatPauseShortcut = combo;
      else c.banks[target.bankIndex].keys[target.sel].shortcut = combo;
    };
    const where = target.kind === 'pause' ? 'o atalho de pausar repetições' : 'esta tecla';

    if (owner) {
      // O atalho já está em uso no app: pergunta se deve mover (RF-43).
      const o = owner as { bi: number; i: number } | 'pause';
      const message =
        o === 'pause'
          ? `O atalho ${shown} já é o atalho de pausar/retomar repetições.`
          : `O atalho ${shown} já está na tecla ${pad2(o.i + 1)} (${this.keyLabel(banks[o.bi].keys[o.i])}) do conjunto "${banks[o.bi].name}".`;
      const ok = await this.host.confirm(
        message,
        `Quer mover o atalho para ${where}? ${o === 'pause' ? 'As repetições ficarão sem atalho.' : 'A outra tecla ficará sem atalho.'}`,
        'Mover atalho',
      );
      if (!ok) return;
      this.updateConfig((c) => {
        if (o === 'pause') c.repeatPauseShortcut = null;
        else delete c.banks[o.bi].keys[o.i].shortcut;
        setOnTarget(c);
      });
      this.clearError();
      return;
    }

    // O sistema recusa atalhos que outro programa já registrou (RF-44).
    let available = false;
    try {
      available = await this.host.canRegisterShortcut(combo);
    } catch {
      available = false;
    }
    if (!available) {
      this.setError('Esse atalho já está em uso por outro programa.');
      return;
    }
    this.updateConfig(setOnTarget);
    this.clearError();
  }

  clearShortcut(): void {
    this.updateSelected((k) => {
      delete k.shortcut;
    });
  }

  clearPauseShortcut(): void {
    this.updateConfig((c) => {
      c.repeatPauseShortcut = null;
    });
  }

  // ---------- problemas das teclas (arquivo ausente, permissão) ----------

  scheduleIssues(): void {
    if (this.issueTimer) clearTimeout(this.issueTimer);
    this.issueTimer = setTimeout(() => void this.refreshIssues(), 150);
  }

  async refreshIssues(): Promise<void> {
    const issues: Record<string, KeyIssue> = {};
    const jobs: Promise<void>[] = [];
    for (const b of this.state.config.banks) {
      b.keys.forEach((k, i) => {
        const fn = getFunction(k.fn);
        if (!fn?.check) return;
        const keyId = keyIdOf(b.id, i);
        jobs.push(
          fn
            .check(this.withOptions(fn, k), this.ctx(keyId))
            .then((r) => {
              if (r) issues[keyId] = r;
            })
            .catch(() => {}),
        );
      });
    }
    await Promise.all(jobs);
    this.set({ issues });
  }

  async runIssueAction(): Promise<void> {
    const keyId = this.selKeyId;
    const issue = this.issueOf(keyId);
    if (!issue?.action) return;
    try {
      const patch = await issue.action.run(this.ctx(keyId));
      if (patch) this.setOptions(patch, { resetAudio: true });
      this.clearError();
      this.scheduleIssues();
    } catch (e) {
      this.setError(messageOf(e));
    }
  }

  /** Pré-carrega os áudios curtos do conjunto aberto, para o som começar sem atraso. */
  prepareBank(): void {
    this.bank.keys.forEach((_, i) => this.prepareKey(this.state.bankIndex, i));
  }

  private prepareKey(bankIndex: number, index: number): void {
    const bank = this.state.config.banks[bankIndex];
    const key = bank?.keys[index];
    const fn = key ? getFunction(key.fn) : undefined;
    if (!bank || !key || !fn?.prepare) return;
    fn.prepare(this.withOptions(fn, key), this.ctx(keyIdOf(bank.id, index))).catch(() => {});
  }

  // ---------- configurações gerais ----------

  async refreshDevices(initial: boolean): Promise<void> {
    let list: DeviceOption[] | null = null;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      let n = 0;
      list = all
        .filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications')
        .map((d) => ({ id: d.deviceId, label: d.label || `Saída de áudio ${++n}` }));
    } catch {
      list = null;
    }
    if (list) this.set({ devices: list });
    const current = this.state.config.outputDeviceId;
    // Dispositivo escolhido sumiu: volta para o padrão e avisa (RF-33).
    if (list && current !== 'default' && !list.some((d) => d.id === current)) {
      this.updateConfig((c) => {
        c.outputDeviceId = 'default';
      });
      await this.audio.setSink('default').catch(() => {});
      this.setNotice('O dispositivo de saída de áudio escolhido foi desconectado. Os sons voltaram para o Padrão do sistema.');
      return;
    }
    if (initial && current !== 'default') {
      await this.audio.setSink(current).catch(() => {
        this.setNotice('Não foi possível usar o dispositivo de saída salvo. Os sons vão tocar no Padrão do sistema.');
      });
    }
  }

  async setOutputDevice(id: string): Promise<void> {
    try {
      await this.audio.setSink(id);
      this.updateConfig((c) => {
        c.outputDeviceId = id;
      });
      this.clearError();
    } catch (e) {
      this.setError(`Não foi possível usar esse dispositivo de saída. ${messageOf(e)}`);
    }
  }

  setShortcutsPaused(paused: boolean): void {
    this.updateConfig((c) => {
      c.shortcutsPaused = paused;
    });
  }

  setAlwaysOnTop(on: boolean): void {
    this.updateConfig((c) => {
      c.alwaysOnTop = on;
    });
  }

  async exportConfig(): Promise<void> {
    try {
      const path = await this.host.exportConfig(this.state.config);
      if (path) {
        this.clearError();
        this.setNotice(`Configuração exportada para ${path}.`);
      }
    } catch (e) {
      this.setError(messageOf(e));
    }
  }

  async importConfig(): Promise<void> {
    try {
      const imported = await this.host.importConfig();
      if (!imported) return;
      const ok = await this.host.confirm(
        'Substituir a configuração atual?',
        'Todos os conjuntos, teclas e atalhos atuais serão trocados pelos do arquivo importado.',
        'Importar',
      );
      if (!ok) return;
      await this.applyConfig(imported, 'key');
      this.setNotice('Configuração importada.');
    } catch (e) {
      this.setError(messageOf(e));
    }
  }

  /** Troca toda a configuração (importar ou restaurar), mantendo a posição da janela. */
  private async applyConfig(next: Config, view: 'key' | 'settings'): Promise<void> {
    this.repeatQueue.clear();
    this.audio.disposeWhere(() => true);
    this.updateConfig((c) => {
      Object.assign(c, { ...next, window: c.window });
    });
    this.set({ bankIndex: 0, sel: 0, view, runIssues: {} });
    this.clearError();
    await this.refreshDevices(true);
    this.prepareBank();
    if (next.lastFolder) void this.loadFolder(next.lastFolder, true);
  }

  // ---------- cópias de segurança automáticas ----------

  async loadBackups(): Promise<void> {
    try {
      this.set({ backups: await this.host.listBackups() });
    } catch {
      this.set({ backups: [] });
    }
  }

  async openBackupsFolder(): Promise<void> {
    try {
      await this.host.openBackupsFolder();
      this.clearError();
    } catch (e) {
      this.setError(messageOf(e));
    }
  }

  async restoreBackup(b: BackupInfo): Promise<void> {
    const when = new Date(b.date).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    const ok = await this.host.confirm(
      `Restaurar a cópia de ${when}?`,
      `A configuração atual será trocada por esta cópia (${b.keys} ${b.keys === 1 ? 'tecla' : 'teclas'} em ${b.banks} ${b.banks === 1 ? 'conjunto' : 'conjuntos'}). Antes, o app guarda uma cópia da configuração atual, então dá para desfazer.`,
      'Restaurar',
    );
    if (!ok) return;
    try {
      const restored = await this.host.restoreBackup(b.name);
      await this.applyConfig(restored, 'settings');
      this.setNotice(`Configuração de ${when} restaurada.`);
    } catch (e) {
      this.setError(messageOf(e));
    }
    await this.loadBackups();
  }

  // ---------- Epidemic Sound (PRD 0002) ----------

  /** Lê o estado da chave; com `test`, também testa a conexão (feito ao abrir o app). */
  async refreshEpidemic(test: boolean): Promise<void> {
    try {
      let status = await this.host.epidemicStatus();
      this.set({ epidemic: status });
      if (test && status.hasKey) {
        this.set({ epidemic: { ...status, state: 'checking' } });
        status = await this.host.epidemicTestKey();
        this.set({ epidemic: status });
      }
    } catch {
      /* mantém o último estado conhecido */
    }
    this.scheduleIssues();
    if (test) this.prepareBank();
  }

  async saveEpidemicKey(key: string): Promise<boolean> {
    if (!key.trim()) {
      this.setError('Cole a chave de API do MCP da Epidemic Sound.');
      return false;
    }
    this.set({ epidemic: { ...this.state.epidemic, state: 'checking' } });
    try {
      const status = await this.host.epidemicSaveKey(key.trim());
      this.set({ epidemic: status });
      this.clearError();
      this.scheduleIssues();
      return true;
    } catch (e) {
      await this.refreshEpidemic(false);
      this.setError(messageOf(e));
      return false;
    }
  }

  async testEpidemicKey(): Promise<void> {
    this.set({ epidemic: { ...this.state.epidemic, state: 'checking' } });
    try {
      this.set({ epidemic: await this.host.epidemicTestKey() });
    } catch (e) {
      this.setError(messageOf(e));
    }
    this.scheduleIssues();
  }

  async removeEpidemicKey(): Promise<void> {
    try {
      this.set({ epidemic: await this.host.epidemicRemoveKey() });
      this.audio.stopPreview();
      this.clearError();
    } catch (e) {
      this.setError(messageOf(e));
    }
    this.scheduleIssues();
  }

  private setSearch(patch: Partial<SearchState>): void {
    this.set({ search: { ...this.state.search, ...patch } });
  }

  toggleSearch(): void {
    if (this.state.search.open) this.closeSearch();
    else this.setSearch({ open: true });
  }

  /** Fecha o bloco; a última busca fica guardada enquanto o app está aberto (RF-15). */
  closeSearch(): void {
    this.audio.stopPreview();
    this.setSearch({ open: false });
  }

  setSearchType(type: EpidemicType): void {
    this.setSearch({ type });
  }

  setSearchQuery(query: string): void {
    this.setSearch({ query: query.slice(0, MAX_QUERY) });
  }

  /** Busca só ao apertar Buscar ou Enter. Uma busca nova descarta o resultado da anterior (RF-11). */
  async runSearch(): Promise<void> {
    const q = this.state.search.query.trim();
    const type = this.state.search.type;
    if (!q) {
      this.setSearch({ error: { text: EPIDEMIC_MESSAGES.empty, code: 'empty' } });
      return;
    }
    const seq = ++this.searchSeq;
    this.audio.stopPreview();
    this.setSearch({
      loading: true,
      error: null,
      loadingText: `Buscando “${q}” em ${type === 'music' ? 'músicas' : 'efeitos sonoros'}…`,
    });
    try {
      const results = await this.host.epidemicSearch(q, type);
      if (seq !== this.searchSeq) return;
      this.setSearch({ loading: false, results, resultsFor: q, resultsType: type, error: null });
      this.set({ downloadError: null });
    } catch (e) {
      if (seq !== this.searchSeq) return;
      const code = (e as { code?: string }).code;
      this.setSearch({ loading: false, error: { text: messageOf(e), code } });
      if (code === 'auth' || code === 'nokey' || code === 'offline') void this.refreshEpidemic(false);
    }
  }

  /** Só uma prévia por vez; tocar outra para a anterior (RF-13). */
  async togglePreview(r: EpidemicResult): Promise<void> {
    if (this.audio.previewing() === r.id) {
      this.audio.stopPreview();
      return;
    }
    try {
      this.audio.stopPreview();
      await this.host.epidemicPreparePreview({ id: r.id, type: r.type, title: r.title, query: this.state.search.resultsFor });
      await this.audio.playPreview(r.id, epidemicMediaRef(r.type, r.id));
      this.setSearch({ error: null });
    } catch (e) {
      this.setSearch({ error: { text: messageOf(e), code: (e as { code?: string }).code } });
    }
  }

  /**
   * "Usar": conta paga baixa o arquivo completo; conta gratuita (ou download recusado) guarda a prévia online.
   * Se o download falhar por outro motivo, a tecla continua como estava (RF-30).
   */
  async useResult(r: EpidemicResult, field: FieldDef): Promise<void> {
    if (!field.onlineKey) return;
    const target = { bankIndex: this.state.bankIndex, sel: this.state.sel };
    const ref: EpidemicRef = {
      id: r.id,
      type: r.type,
      title: r.title,
      mode: 'preview',
      localPath: null,
      query: this.state.search.resultsFor || r.title,
    };
    this.set({ downloadError: null });
    if (this.state.epidemic.account !== 'free') {
      this.set({ downloading: { id: r.id, progress: null } });
      try {
        ref.localPath = await this.host.epidemicDownload({ id: r.id, type: r.type });
        ref.mode = 'download';
        this.set({ epidemic: { ...this.state.epidemic, account: 'paid' } });
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (code !== 'nosub') {
          this.set({ downloading: null, downloadError: { id: r.id, text: messageOf(e), result: r } });
          if (code === 'auth') void this.refreshEpidemic(false);
          return;
        }
        this.set({ epidemic: { ...this.state.epidemic, account: 'free' } });
        if (!this.noSubWarned) {
          this.noSubWarned = true;
          this.setNotice(EPIDEMIC_MESSAGES.nosub);
        }
      } finally {
        if (this.state.downloading?.id === r.id) this.set({ downloading: null });
      }
    }
    const patch: Record<string, unknown> = { [field.onlineKey]: ref, [field.key]: '' };
    if (field.sourceKey) patch[field.sourceKey] = 'epidemic';
    this.setOptions(patch, { resetAudio: true, target });
    this.clearError();
  }

  folderStart(): string | undefined {
    const key = this.selectedKey;
    const fn = getFunction(key.fn);
    const p = fn ? (optionsFor(fn, key) as Record<string, unknown>).path : undefined;
    return typeof p === 'string' && p ? dirName(p) : this.state.config.lastFolder ?? undefined;
  }
}
