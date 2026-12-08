// Tipos próprios do app para a Epidemic Sound. O resto do app não conhece o formato do MCP.

export type EpidemicType = 'music' | 'soundEffect';

/** Faixa encontrada na busca. */
export interface EpidemicResult {
  id: string;
  title: string;
  type: EpidemicType;
  durationSec?: number;
  hasPreview: boolean;
}

/** O que a tecla guarda (PRD 0002, seção 7). */
export interface EpidemicRef {
  id: string;
  type: EpidemicType;
  title: string;
  /** "preview": toca a prévia online. "download": arquivo completo em localPath. */
  mode: 'preview' | 'download';
  localPath: string | null;
  /** Texto buscado; vira o rótulo automático da tecla. */
  query?: string;
}

export type EpidemicState = 'none' | 'checking' | 'connected' | 'invalid' | 'offline' | 'error';

export interface EpidemicStatus {
  hasKey: boolean;
  /** Só os 4 últimos caracteres da chave (RF-1). */
  last4: string;
  state: EpidemicState;
  account: 'unknown' | 'free' | 'paid';
}

export type EpidemicErrorCode =
  | 'nokey' | 'auth' | 'offline' | 'rate' | 'unavailable' | 'nosub' | 'format' | 'insecure' | 'empty' | 'blocked' | 'timeout' | 'unknown';

export const EPIDEMIC_MESSAGES: Record<EpidemicErrorCode, string> = {
  nokey: 'Conecte sua conta da Epidemic Sound para buscar sons.',
  auth: 'Sua chave da Epidemic Sound é inválida ou expirou.',
  offline: 'Sem conexão com a internet. Verifique a rede e tente de novo.',
  rate: 'Muitas buscas seguidas. Tente de novo em alguns minutos.',
  unavailable: 'Esta faixa não está mais disponível. Escolha outra.',
  nosub: 'Sua conta não permite download. A tecla vai tocar a prévia online.',
  format: 'A Epidemic Sound entregou um formato de áudio que o Deck Virtual ainda não toca.',
  insecure: 'Este computador não oferece um cofre seguro para guardar a chave, então ela não foi salva.',
  empty: 'Digite o que você quer buscar, por exemplo "aplausos".',
  blocked: 'A Epidemic Sound recusou a conexão desta rede. Tente de novo mais tarde ou em outra rede.',
  timeout: 'A Epidemic Sound demorou demais para responder. Tente de novo.',
  unknown: 'Não foi possível falar com a Epidemic Sound. Tente de novo.',
};

export const EPIDEMIC_KEYS_PAGE = 'https://www.epidemicsound.com/account/api-keys';
export const MAX_QUERY = 80;
export const MAX_RESULTS = 20;

/** Referência de mídia que o motor de áudio entende: "epidemic:<tipo>:<id>". */
export function epidemicMediaRef(type: EpidemicType, id: string): string {
  return `epidemic:${type}:${id}`;
}

export function parseEpidemicMediaRef(ref: string): { type: EpidemicType; id: string } | null {
  const m = /^epidemic:(music|soundEffect):(.+)$/.exec(ref);
  return m ? { type: m[1] as EpidemicType, id: m[2] } : null;
}

export function typeLabel(type: EpidemicType): string {
  return type === 'music' ? 'Música' : 'Efeito sonoro';
}

export function formatDuration(sec?: number): string {
  if (sec === undefined || !Number.isFinite(sec) || sec < 0) return '';
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
