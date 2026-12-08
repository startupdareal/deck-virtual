// Tipos compartilhados entre o processo principal, o preload, a interface e as funções.
import type { EpidemicRef, EpidemicResult, EpidemicStatus, EpidemicType } from './epidemic';

export const KEYS_PER_BANK = 15;
export const GRID_COLUMNS = 5;
export const MAX_BANKS = 8;
export const MAX_BANK_NAME = 20;
export const MAX_LABEL = 24;
export const DEFAULT_COLOR = '#FFB224';
export const DEFAULT_VOLUME = 0.9;
/** Arquivos menores que isso são pré-carregados ao abrir o conjunto. */
export const PRELOAD_MAX_BYTES = 10 * 1024 * 1024;

export const COLORS = [
  { name: 'Âmbar', hex: '#FFB224' },
  { name: 'Turquesa', hex: '#2DD4BF' },
  { name: 'Azul', hex: '#60A5FA' },
  { name: 'Rosa', hex: '#F472B6' },
  { name: 'Lima', hex: '#A3E635' },
  { name: 'Violeta', hex: '#A78BFA' },
] as const;

export interface KeyConfig<O extends object = Record<string, unknown>> {
  /** Id da função no registro, ou "none" para tecla vazia. */
  fn: string;
  label?: string;
  /** false quando o usuário editou o rótulo à mão (RF-21). */
  autoLabel?: boolean;
  color?: string;
  /** Atalho global no formato de acelerador do Electron, ex.: "Ctrl+Alt+1". */
  shortcut?: string;
  /** Repetir a cada X minutos (PRD 0003): 0 = desligado, 1 a 240 = minutos. */
  repeatMin?: number;
  /**
   * Identifica a contagem da repetição no agendador. Um id novo reinicia a contagem: ao ligar ou trocar o
   * intervalo, ao duplicar e ao mover a tecla (PRD 0003, RF-6, RF-8, RF-10).
   */
  repeatId?: string;
  options?: O;
}

export const REPEAT_PRESETS = [1, 3, 5, 15, 30] as const;
export const MAX_REPEAT_MIN = 240;

/** Uma tecla que deve repetir, como a interface manda ao agendador. */
export interface RepeatSpec {
  repeatId: string;
  bankId: string;
  index: number;
  intervalMin: number;
}

/** Estado do agendador, enviado pelo processo principal uma vez por segundo. A interface só mostra. */
export interface RepeatStatus {
  paused: boolean;
  items: { repeatId: string; bankId: string; index: number; intervalMin: number; remainingMs: number | null }[];
}

export interface Bank {
  id: string;
  name: string;
  keys: KeyConfig[];
}

export interface WindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized?: boolean;
}

export interface Config {
  version: number;
  outputDeviceId: string;
  lastFolder: string | null;
  shortcutsPaused: boolean;
  alwaysOnTop: boolean;
  /** Atalho global que pausa e retoma todas as repetições (PRD 0003, RF-26). */
  repeatPauseShortcut: string | null;
  window: WindowState;
  banks: Bank[];
}

export interface AudioFileEntry {
  /** Caminho absoluto. */
  path: string;
  name: string;
  ext: 'MP3' | 'WAV';
  /** Subpasta relativa à pasta escolhida, separada por "/" ("" se estiver na raiz). */
  sub: string;
  size: number;
}

export interface FolderListing {
  folder: string;
  files: AudioFileEntry[];
  /** true quando a listagem parou no limite de arquivos. */
  truncated?: boolean;
}

export interface PathInfo {
  exists: boolean;
  isFile: boolean;
  size: number;
}

export interface ShortcutBinding {
  accelerator: string;
  bankId: string;
  index: number;
  /** Atalho que não é de tecla: "repeatToggle" pausa/retoma as repetições. */
  action?: 'repeatToggle';
}

export interface ShortcutSyncResult {
  /** Atalhos que o sistema recusou (outro programa já usa). */
  failed: string[];
}

/** Cópia de segurança automática da configuração (pasta backups/). */
export interface BackupInfo {
  name: string;
  /** ISO 8601. */
  date: string;
  banks: number;
  /** Teclas com função. */
  keys: number;
}

export interface LoadConfigResult {
  config: Config;
  warning?: string;
}

/** Operações que o preload expõe para a interface (window.deck). */
export interface HostApi {
  platform: string;
  loadConfig(): Promise<LoadConfigResult>;
  saveConfig(config: Config): void;
  pickFolder(defaultPath?: string): Promise<string | null>;
  listFolder(folder: string): Promise<FolderListing>;
  pickAudioFile(defaultPath?: string): Promise<string | null>;
  pickAnyPath(): Promise<string | null>;
  statPaths(paths: string[]): Promise<Record<string, PathInfo>>;
  openUrl(url: string): Promise<void>;
  openPath(path: string): Promise<void>;
  sendKeys(combo: string): Promise<void>;
  isAccessibilityTrusted(): Promise<boolean>;
  openAccessibilitySettings(): Promise<void>;
  syncShortcuts(bindings: ShortcutBinding[], paused: boolean): Promise<ShortcutSyncResult>;
  canRegisterShortcut(accelerator: string): Promise<boolean>;
  suspendShortcuts(suspended: boolean): Promise<ShortcutSyncResult>;
  onShortcut(cb: (bankId: string, index: number) => void): () => void;
  onTrayStopAll(cb: () => void): () => void;

  // Repetir a cada X minutos (PRD 0003). O agendador fica no processo principal.
  syncRepeats(specs: RepeatSpec[]): Promise<RepeatStatus>;
  setRepeatsPaused(paused: boolean): Promise<RepeatStatus>;
  /** A hora de repetir chegou: a interface executa a tecla com origem "repetição". */
  onRepeatFire(cb: (bankId: string, index: number) => void): () => void;
  onRepeatStatus(cb: (status: RepeatStatus) => void): () => void;
  confirm(message: string, detail: string, okLabel: string): Promise<boolean>;
  exportConfig(config: Config): Promise<string | null>;
  importConfig(): Promise<Config | null>;
  listBackups(): Promise<BackupInfo[]>;
  /** Lê uma cópia de segurança. Antes, guarda uma cópia da configuração atual (a restauração pode ser desfeita). */
  restoreBackup(name: string): Promise<Config>;
  /** Abre a pasta das cópias no Explorador de Arquivos e devolve o caminho. */
  openBackupsFolder(): Promise<string>;

  // Epidemic Sound (PRD 0002). Erros chegam como Error com `code` (EpidemicErrorCode).
  epidemicStatus(): Promise<EpidemicStatus>;
  epidemicSaveKey(key: string): Promise<EpidemicStatus>;
  epidemicRemoveKey(): Promise<EpidemicStatus>;
  epidemicTestKey(): Promise<EpidemicStatus>;
  epidemicSearch(text: string, type: EpidemicType): Promise<EpidemicResult[]>;
  /** Resolve o link da prévia no processo principal; depois o áudio toca por deck-media://e/... */
  epidemicPreparePreview(ref: Pick<EpidemicRef, 'id' | 'type' | 'title' | 'query'>): Promise<void>;
  /** Baixa o arquivo completo (conta paga) e devolve o caminho local. */
  epidemicDownload(ref: Pick<EpidemicRef, 'id' | 'type'>): Promise<string>;
  onEpidemicProgress(cb: (id: string, fraction: number | null) => void): () => void;
}
