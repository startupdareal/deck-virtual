import { vi } from 'vitest';
import type { HostApi, PathInfo } from '../src/shared/types';
import type { AudioPort, RunContext } from '../src/functions/types';

/** Host falso: `existing` define quais caminhos "existem". */
export function fakeHost(existing: Record<string, number> = {}, platform = 'win32'): HostApi {
  const stat = async (paths: string[]) => {
    const out: Record<string, PathInfo> = {};
    for (const p of paths) {
      out[p] = p in existing ? { exists: true, isFile: true, size: existing[p] } : { exists: false, isFile: false, size: 0 };
    }
    return out;
  };
  return {
    platform,
    loadConfig: vi.fn(),
    saveConfig: vi.fn(),
    pickFolder: vi.fn(async () => null),
    listFolder: vi.fn(),
    pickAudioFile: vi.fn(async () => null),
    pickAnyPath: vi.fn(async () => null),
    statPaths: vi.fn(stat),
    openUrl: vi.fn(async () => {}),
    openPath: vi.fn(async () => {}),
    sendKeys: vi.fn(async () => {}),
    isAccessibilityTrusted: vi.fn(async () => true),
    openAccessibilitySettings: vi.fn(async () => {}),
    syncShortcuts: vi.fn(async () => ({ failed: [] })),
    canRegisterShortcut: vi.fn(async () => true),
    suspendShortcuts: vi.fn(async () => ({ failed: [] })),
    onShortcut: vi.fn(() => () => {}),
    onTrayStopAll: vi.fn(() => () => {}),
    confirm: vi.fn(async () => true),
    exportConfig: vi.fn(async () => null),
    importConfig: vi.fn(async () => null),
    epidemicStatus: vi.fn(async () => ({ hasKey: true, last4: 'abcd', state: 'connected', account: 'unknown' })),
    epidemicSaveKey: vi.fn(),
    epidemicRemoveKey: vi.fn(),
    epidemicTestKey: vi.fn(),
    epidemicSearch: vi.fn(async () => []),
    epidemicPreparePreview: vi.fn(async () => {}),
    epidemicDownload: vi.fn(async () => '/data/epidemic/x.mp3'),
    onEpidemicProgress: vi.fn(() => () => {}),
  } as unknown as HostApi;
}

export function fakeAudio(): AudioPort & { active: Set<string> } {
  const active = new Set<string>();
  return {
    active,
    start: vi.fn(async (keyId: string) => {
      active.add(keyId);
    }),
    stop: vi.fn((keyId: string) => {
      active.delete(keyId);
    }),
    stopAll: vi.fn(() => active.clear()),
    isActive: (keyId: string) => active.has(keyId),
    setVolume: vi.fn(),
    preload: vi.fn(),
  };
}

export function ctxWith(host: HostApi, audio = fakeAudio(), keyId = 'b1:0'): RunContext {
  return { keyId, host, audio, platform: host.platform };
}
