// Contrato de uma função do deck (RF-39). O deck e o painel só conhecem este contrato, nunca uma função pelo nome.
import type { HostApi, KeyConfig } from '../shared/types';

/** Tipos de campo que o painel sabe desenhar. Uma função nova combina estes tipos. */
export type FieldType = 'audioFile' | 'playlist' | 'url' | 'path' | 'keyCombo' | 'volume' | 'checkbox';

export interface FieldDef {
  type: FieldType;
  /** Nome da opção em `options` que o campo edita. */
  key: string;
  label: string;
  help?: string;
  /**
   * Só para "audioFile": opção que guarda uma faixa online (Epidemic Sound) e opção com a origem
   * ("local" | "epidemic"). Com elas o campo mostra o botão Buscar online (PRD 0002).
   */
  onlineKey?: string;
  sourceKey?: string;
}

/** Como a tecla aparece na grade quando não está tocando nem com problema (ex.: nuvem de prévia online). */
export interface KeyBadge {
  icon?: string;
  sub?: string;
  /** A tecla precisa de internet para tocar (aviso "X teclas precisam de internet"). */
  online?: boolean;
}

/** Problema persistente de uma tecla (ex.: arquivo que sumiu). Mostra alerta na tecla e no painel. */
export interface KeyIssue {
  /** Texto curto para o rótulo secundário da tecla. */
  short: string;
  /** Mensagem completa para o painel. */
  message: string;
  action?: {
    label: string;
    /** Pode devolver novas opções para a tecla (ex.: o caminho do arquivo escolhido). */
    run(ctx: RunContext): Promise<Record<string, unknown> | void>;
  };
}

/** O que as funções podem fazer com áudio. Implementado pela interface (AudioEngine). */
export interface AudioPort {
  start(keyId: string, paths: string[], opts: { volume: number; loop: boolean; shuffle?: boolean }): Promise<void>;
  stop(keyId: string): void;
  stopAll(): void;
  isActive(keyId: string): boolean;
  setVolume(keyId: string, volume: number): void;
  preload(keyId: string, path: string): void;
}

export interface RunContext {
  /** Identificador estável da tecla: "<idDoConjunto>:<índice>". */
  keyId: string;
  host: HostApi;
  audio: AudioPort;
  platform: string;
  /** Abre as Configurações gerais do app (ex.: para conectar a Epidemic Sound). */
  openSettings?: () => void;
  /** "Parar tudo" do app: para os sons e pausa as repetições (PRD 0003, RF-24). */
  stopEverything?: () => void;
}

/**
 * Erro de execução que também marca a tecla com alerta (ex.: "Sem internet" numa prévia online).
 * O deck mostra `message` no painel e `issue` na tecla até a próxima vez que ela funcionar.
 */
export class KeyRunError extends Error {
  constructor(message: string, readonly issue: KeyIssue) {
    super(message);
    this.name = 'KeyRunError';
  }
}

export interface DeckFunction<Options extends object = Record<string, unknown>> {
  id: string;
  name: string;
  icon: string;
  description: string;
  defaultOptions: Options;
  fields: FieldDef[];
  /** Mensagem de erro em português, ou null se as opções estão certas. */
  validate(options: Options): string | null;
  run(key: KeyConfig<Options>, ctx: RunContext): Promise<void>;
  /** Para funções que "tocam": apertar de novo chama stop(). */
  stop?(key: KeyConfig<Options>, ctx: RunContext): void;
  isActive?(key: KeyConfig<Options>, ctx: RunContext): boolean;
  /** Verifica problemas persistentes (arquivo ausente, permissão faltando). */
  check?(key: KeyConfig<Options>, ctx: RunContext): Promise<KeyIssue | null>;
  /** Preparação ao abrir o conjunto (ex.: pré-carregar áudio curto). */
  prepare?(key: KeyConfig<Options>, ctx: RunContext): Promise<void>;
  /** Rótulo automático a partir das opções (RF-21). */
  suggestLabel?(options: Options): string | null;
  /** Ícone e rótulo secundário especiais na grade. */
  badge?(key: KeyConfig<Options>): KeyBadge | null;
  /** Se definido, a opção "Repetir a cada" fica desativada com esta explicação (PRD 0003, RF-25). */
  noRepeat?: string;
  /**
   * O que a função faz, para o aviso ao ligar a repetição (PRD 0003, RF-7), ex.: "abrir uma aba".
   * Vira "Atenção: esta tecla vai <repeatWarning> a cada X minutos."
   */
  repeatWarning?: string;
}
