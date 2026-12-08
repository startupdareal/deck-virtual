// Traduz qualquer falha (rede, HTTP, ferramenta do MCP) para um código do app com mensagem em português.
import { EPIDEMIC_MESSAGES, EpidemicErrorCode } from '../../shared/epidemic';
import { errorTextOf, graphQLErrors, ToolResultLike } from './adapter';

export class EpidemicError extends Error {
  constructor(readonly code: EpidemicErrorCode, message: string = EPIDEMIC_MESSAGES[code]) {
    super(message);
    this.name = 'EpidemicError';
  }
}

const OFFLINE_RE = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK|fetch failed|network/i;

function httpStatus(e: unknown): number | undefined {
  const code = (e as { code?: unknown })?.code;
  if (typeof code === 'number' && code >= 100 && code < 600) return code;
  const m = /HTTP (\d{3})/.exec(String((e as Error)?.message ?? ''));
  return m ? Number(m[1]) : undefined;
}

/** Erro lançado pelo transporte/SDK (antes de a ferramenta responder). */
export function classifyError(e: unknown): EpidemicError {
  if (e instanceof EpidemicError) return e;
  const msg = String((e as Error)?.message ?? e ?? '');
  const causeCode = String((e as { cause?: { code?: unknown } })?.cause?.code ?? '');
  const status = httpStatus(e);
  if (status === 401) return new EpidemicError('auth');
  if (status === 429) return new EpidemicError('rate');
  if (/<html|<!doctype/i.test(msg)) return new EpidemicError('blocked');
  if (OFFLINE_RE.test(causeCode) || OFFLINE_RE.test(msg)) return new EpidemicError('offline');
  // McpError de tempo esgotado (código -32001).
  if ((e as { code?: unknown })?.code === -32001 || /timed? ?out/i.test(msg)) return new EpidemicError('timeout');
  if (status === 403) return new EpidemicError('blocked');
  return new EpidemicError('unknown');
}

/**
 * Erro devolvido pela própria ferramenta (resultado com isError), no formato GraphQL:
 * { errors: [{ message, extensions: { code, retryAfterSeconds } }] }. O código manda; o texto é o plano B.
 */
export function classifyToolResult(result: ToolResultLike, context: 'search' | 'download' | 'preview'): EpidemicError {
  for (const e of graphQLErrors(result)) {
    const code = (e.code ?? '').toUpperCase();
    if (code === 'RETRY_LATER' || code === 'RATE_LIMITED' || code === 'TOO_MANY_REQUESTS') {
      const wait = e.retryAfterSeconds && e.retryAfterSeconds > 0 ? Math.ceil(e.retryAfterSeconds) : null;
      const msg =
        context === 'download'
          ? `Os downloads da Epidemic Sound estão temporariamente indisponíveis. Tente de novo ${wait ? `em ${wait} segundos` : 'em alguns minutos'}.`
          : wait
            ? `Muitas buscas seguidas. Tente de novo em ${wait} segundos.`
            : EPIDEMIC_MESSAGES.rate;
      return new EpidemicError('rate', msg);
    }
    if (code === 'UNAUTHENTICATED' || code === 'UNAUTHORIZED') return new EpidemicError('auth');
    if (code === 'NOT_FOUND') return new EpidemicError('unavailable');
    if (context === 'download' && /FORBIDDEN|PERMISSION|SUBSCRIPTION|PAYMENT|ENTITLEMENT|UPGRADE/.test(code)) {
      return new EpidemicError('nosub');
    }
  }
  return classifyToolError(errorTextOf(result), context);
}

/** Classificação pelo texto, quando não há código reconhecido. */
export function classifyToolError(text: string, context: 'search' | 'download' | 'preview'): EpidemicError {
  const t = text.toLowerCase();
  if (/rate.?limit|too many|429|throttl/.test(t)) return new EpidemicError('rate');
  if (/unauthori[sz]ed|invalid (api )?key|expired (api )?key|401/.test(t)) return new EpidemicError('auth');
  if (context === 'download' && /subscri|plan|upgrade|paid|premium|entitle|forbidden|not allowed|permission|403|license/.test(t)) {
    return new EpidemicError('nosub');
  }
  if (/not found|unavailable|removed|no longer|does not exist|404/.test(t)) return new EpidemicError('unavailable');
  return new EpidemicError('unknown');
}
