export const INVALID_URL_MESSAGE = 'Digite um endereço que comece com http:// ou https://.';

/** Aceita só endereços http:// e https:// com um host (RF-34). */
export function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const v = value.trim();
  if (!/^https?:\/\//i.test(v)) return false;
  try {
    const u = new URL(v);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.length > 0;
  } catch {
    return false;
  }
}
