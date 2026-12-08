// O contextBridge do Electron só preserva a mensagem de um Error. Para o código (ex.: "offline") chegar à
// interface, o preload escreve "<MARK>codigo<MARK>mensagem" e a interface separa de volta.
export const CODE_MARK = '\u001E';

export function decodeError(e: unknown): Error {
  const err = e instanceof Error ? e : new Error(String(e));
  const m = new RegExp(`^(?:Error invoking remote method '[^']*': )?(?:Error: )?${CODE_MARK}([a-z]+)${CODE_MARK}([\\s\\S]*)$`).exec(err.message);
  if (!m) return err;
  return Object.assign(new Error(m[2]), { code: m[1] });
}

/** Envolve a API do preload para que os erros voltem com `code`. */
export function withErrorCodes<T extends object>(api: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(api)) {
    out[k] =
      typeof v === 'function'
        ? (...args: unknown[]) => {
          const r = (v as (...a: unknown[]) => unknown)(...args);
          return r instanceof Promise ? r.catch((e) => Promise.reject(decodeError(e))) : r;
        }
        : v;
  }
  return out as T;
}
