// Guarda a chave cifrada pelo sistema operacional (DPAPI no Windows, Keychain no macOS) via safeStorage do
// Electron. Nunca em texto puro e nunca no config.json (RF-3).
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { EpidemicError } from './errors';

export interface CryptoLike {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export class KeyStore {
  private cache: string | null | undefined;

  constructor(private readonly file: string, private readonly crypto: CryptoLike) {}

  async load(): Promise<string | null> {
    if (this.cache !== undefined) return this.cache;
    try {
      const buf = await fs.readFile(this.file);
      this.cache = this.crypto.isEncryptionAvailable() ? this.crypto.decryptString(buf) : null;
    } catch {
      this.cache = null;
    }
    return this.cache;
  }

  async save(key: string): Promise<void> {
    if (!this.crypto.isEncryptionAvailable()) throw new EpidemicError('insecure');
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await fs.writeFile(tmp, this.crypto.encryptString(key));
    await fs.rename(tmp, this.file);
    this.cache = key;
  }

  async remove(): Promise<void> {
    await fs.rm(this.file, { force: true });
    this.cache = null;
  }

  async last4(): Promise<string> {
    const k = await this.load();
    return k ? k.slice(-4) : '';
  }
}
