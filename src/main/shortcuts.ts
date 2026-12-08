// Atalhos globais (RF-41 a RF-45).
import { globalShortcut } from 'electron';
import type { ShortcutBinding, ShortcutSyncResult } from '../shared/types';
import { isValidCombo } from '../shared/accelerator';

export class ShortcutManager {
  private active = new Set<string>();
  private desired: ShortcutBinding[] = [];
  private paused = false;
  private suspended = false;

  constructor(private onFire: (binding: ShortcutBinding) => void) {}

  sync(bindings: ShortcutBinding[], paused: boolean): ShortcutSyncResult {
    this.desired = Array.isArray(bindings) ? bindings.filter((b) => b && isValidCombo(b.accelerator)) : [];
    this.paused = !!paused;
    return this.apply();
  }

  /** Desliga temporariamente os atalhos enquanto o usuário grava um atalho na interface. */
  suspend(on: boolean): ShortcutSyncResult {
    this.suspended = on;
    return this.apply();
  }

  /** true se o sistema aceita registrar esse atalho (ou se ele já é nosso). */
  canRegister(accelerator: string): boolean {
    if (!isValidCombo(accelerator)) return false;
    if (this.active.has(accelerator)) return true;
    try {
      const ok = globalShortcut.register(accelerator, () => {});
      if (ok) globalShortcut.unregister(accelerator);
      return ok;
    } catch {
      return false;
    }
  }

  dispose(): void {
    globalShortcut.unregisterAll();
    this.active.clear();
  }

  private apply(): ShortcutSyncResult {
    for (const acc of this.active) globalShortcut.unregister(acc);
    this.active.clear();
    if (this.paused || this.suspended) return { failed: [] };
    const failed: string[] = [];
    for (const b of this.desired) {
      if (this.active.has(b.accelerator)) continue;
      let ok = false;
      try {
        ok = globalShortcut.register(b.accelerator, () => this.onFire(b));
      } catch {
        ok = false;
      }
      if (ok) this.active.add(b.accelerator);
      else failed.push(b.accelerator);
    }
    return { failed };
  }
}
