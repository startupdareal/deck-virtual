// Processo principal: janela, bandeja, atalhos globais, arquivos e configuração.
import {
  app, BrowserWindow, dialog, globalShortcut, ipcMain, IpcMainInvokeEvent, Menu, nativeImage, net, Notification,
  powerMonitor, safeStorage, screen, session, shell, systemPreferences, Tray,
} from 'electron';
import { RepeatScheduler } from './repeat/scheduler';
import { EpidemicService } from './epidemic/service';
import { KeyStore } from './epidemic/keyStore';
import { createConnector } from './epidemic/connect';
import { EpidemicError } from './epidemic/errors';
import type { EpidemicType } from '../shared/epidemic';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Config, RepeatSpec, ShortcutBinding } from '../shared/types';
import { migrate, normalizeConfig } from '../shared/defaults';
import { INVALID_URL_MESSAGE, isHttpUrl } from '../shared/url';
import { isValidCombo } from '../shared/accelerator';
import { backupConfig, createSaver, defaultBackupDir, listBackups, loadConfig, readBackup, Saver } from './config';
import { listAudioFiles, statPaths } from './files';
import { handleMediaProtocol, registerMediaScheme } from './media';
import { ShortcutManager } from './shortcuts';
import { disposeSendKeys, sendKeys, warmUpSendKeys } from './sendKeys';

registerMediaScheme();

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let config: Config;
let startupWarning: string | undefined;
let saver: Saver;
let shortcuts: ShortcutManager;
let quitting = false;
let trayHintShown = false;
let epidemic: EpidemicService;
/**
 * Onde ficam as cópias automáticas. Rodando pelo projeto (run.bat / npm start): <projeto>\backups, fácil de achar.
 * App instalado (ou perfil de teste via --user-data-dir): <pasta de dados>\backups.
 */
let backupDir: string;

// ---------- Repetir a cada X minutos (PRD 0003) ----------

/**
 * Relógio do agendador: monotônico (mudar a hora do sistema não afeta) mais o tempo em que o computador ficou
 * suspenso. No macOS o relógio monotônico para durante a suspensão; somando esse tempo, os ciclos perdidos
 * aparecem e o agendador dispara uma única vez ao acordar (RF-14).
 */
let sleptMs = 0;
let suspendedAt: { wall: number; mono: number } | null = null;
const repeatNow = () => performance.now() + sleptMs;

const repeats = new RepeatScheduler({
  now: repeatNow,
  fire: (bankId, index) => win?.webContents.send('repeat:fire', bankId, index),
});
let repeatTimer: ReturnType<typeof setInterval> | null = null;
let repeatTicks = 0;

function sendRepeatStatus(): void {
  if (win && !win.isDestroyed()) win.webContents.send('repeat:status', repeats.status());
}

function startRepeatLoop(): void {
  if (repeatTimer) return;
  // Verifica 4 vezes por segundo (disparo com menos de 1 s de diferença); manda o estado 1 vez por segundo.
  repeatTimer = setInterval(() => {
    const fired = repeats.tick();
    if (fired.length || ++repeatTicks % 4 === 0) sendRepeatStatus();
  }, 250);
}

function toggleRepeatsFromShortcut(): void {
  if (repeats.isPaused()) repeats.resume();
  else repeats.pause();
  sendRepeatStatus();
  // Confirmação discreta, já que o atalho funciona com outro programa em foco (RF-27).
  if (Notification.isSupported()) {
    new Notification({
      title: 'Deck Virtual',
      body: repeats.isPaused() ? 'Repetições pausadas' : 'Repetições retomadas',
      silent: true,
    }).show();
  }
}

function showWindow(): void {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** Garante que a janela apareça numa tela que ainda existe (ex.: monitor desconectado). */
function visibleBounds(): Electron.Rectangle | { width: number; height: number } {
  const w = config.window;
  if (w.x === undefined || w.y === undefined) return { width: w.width, height: w.height };
  const rect = { x: w.x, y: w.y, width: w.width, height: w.height };
  const visible = screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return rect.x < a.x + a.width - 100 && rect.x + rect.width > a.x + 100 && rect.y >= a.y - 20 && rect.y < a.y + a.height - 100;
  });
  return visible ? rect : { width: w.width, height: w.height };
}

function scheduleSave(): void {
  saver.schedule(config);
}

function createWindow(): void {
  win = new BrowserWindow({
    ...visibleBounds(),
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'Deck Virtual',
    backgroundColor: '#0E0F12',
    alwaysOnTop: config.alwaysOnTop,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Áudio e atalhos continuam funcionando com a janela escondida na bandeja.
      backgroundThrottling: false,
    },
  });
  win.setMenuBarVisibility(false);
  if (config.window.maximized) win.maximize();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win?.show());

  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  let boundsTimer: ReturnType<typeof setTimeout> | null = null;
  const trackBounds = () => {
    if (boundsTimer) clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (!win || win.isDestroyed() || win.isMinimized()) return;
      const b = win.getNormalBounds();
      config = {
        ...config,
        window: { x: b.x, y: b.y, width: b.width, height: b.height, ...(win.isMaximized() ? { maximized: true } : {}) },
      };
      scheduleSave();
    }, 300);
  };
  win.on('resize', trackBounds);
  win.on('move', trackBounds);
  win.on('maximize', trackBounds);
  win.on('unmaximize', trackBounds);

  // Fechar a janela minimiza para a bandeja; os atalhos continuam ativos.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win?.hide();
    if (!trayHintShown && process.platform === 'win32' && tray) {
      trayHintShown = true;
      tray.displayBalloon({
        title: 'Deck Virtual continua aberto',
        content: 'Os atalhos seguem funcionando. Para sair, use "Sair" no menu deste ícone.',
      });
    }
  });
}

function trayIcon(): Electron.NativeImage {
  // Ícone desenhado em código (quadrado âmbar com 3 "teclas"), para não depender de arquivos de imagem.
  const size = 32;
  const buf = Buffer.alloc(size * size * 4);
  const set = (x: number, y: number, r: number, g: number, b: number) => {
    const i = (y * size + x) * 4;
    buf[i] = b;
    buf[i + 1] = g;
    buf[i + 2] = r;
    buf[i + 3] = 255;
  };
  for (let y = 2; y < 30; y++) {
    for (let x = 2; x < 30; x++) {
      const corner = (x < 5 || x > 26) && (y < 5 || y > 26);
      if (corner) continue;
      set(x, y, 0xff, 0xb2, 0x24);
    }
  }
  for (const [cx, cy] of [[7, 10], [14, 10], [21, 10], [7, 18], [14, 18], [21, 18]]) {
    for (let y = cy; y < cy + 5; y++) for (let x = cx; x < cx + 5; x++) set(x, y, 0x17, 0x12, 0x0a);
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size, scaleFactor: 2 });
}

function createTray(): void {
  tray = new Tray(trayIcon());
  tray.setToolTip('Deck Virtual');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Mostrar Deck Virtual', click: showWindow },
      { label: 'Parar tudo', click: () => win?.webContents.send('tray:stopAll') },
      { type: 'separator' },
      {
        label: 'Sair',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('click', showWindow);
}

// ---------- IPC ----------

function isTrustedSender(e: IpcMainInvokeEvent | Electron.IpcMainEvent): boolean {
  const url = e.senderFrame?.url ?? '';
  return url.startsWith('file://') && !!win && e.sender === win.webContents;
}

function handle(channel: string, fn: (...args: any[]) => unknown): void {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!isTrustedSender(event)) return { ok: false, error: 'Origem não autorizada.' };
    try {
      return { ok: true, value: await fn(...args) };
    } catch (e) {
      const code = e instanceof EpidemicError ? e.code : undefined;
      return { ok: false, error: e instanceof Error ? e.message : String(e), ...(code ? { code } : {}) };
    }
  });
}

function str(v: unknown, what: string): string {
  if (typeof v !== 'string' || !v) throw new Error(`Valor inválido para ${what}.`);
  return v;
}

function registerIpc(): void {
  handle('config:load', () => {
    const warning = startupWarning;
    startupWarning = undefined;
    return warning ? { config, warning } : { config };
  });

  ipcMain.on('config:save', (event, incoming: unknown) => {
    if (!isTrustedSender(event) || typeof incoming !== 'object' || incoming === null) return;
    const raw = incoming as Record<string, unknown>;
    if (!Array.isArray(raw.banks)) return;
    const next = normalizeConfig(raw);
    config = { ...next, window: config.window };
    if (win && win.isAlwaysOnTop() !== config.alwaysOnTop) win.setAlwaysOnTop(config.alwaysOnTop);
    if (config.banks.some((b) => b.keys.some((k) => k.fn === 'sendKeys'))) warmUpSendKeys();
    scheduleSave();
  });

  handle('dialog:pickFolder', async (defaultPath?: string) => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Escolher pasta de áudios',
      properties: ['openDirectory'],
      defaultPath: typeof defaultPath === 'string' ? defaultPath : undefined,
    });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });

  handle('files:list', (folder: unknown) => listAudioFiles(str(folder, 'pasta')));

  handle('dialog:pickAudio', async (defaultPath?: string) => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Escolher arquivo de áudio',
      properties: ['openFile'],
      defaultPath: typeof defaultPath === 'string' ? defaultPath : undefined,
      filters: [
        { name: 'Áudio (.mp3, .wav)', extensions: ['mp3', 'wav', 'MP3', 'WAV'] },
        { name: 'Todos os arquivos', extensions: ['*'] },
      ],
    });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });

  handle('dialog:pickPath', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Escolher programa ou arquivo',
      properties: ['openFile'],
    });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });

  handle('paths:stat', (paths: unknown) => {
    if (!Array.isArray(paths)) throw new Error('Lista de caminhos inválida.');
    return statPaths(paths.filter((p): p is string => typeof p === 'string'));
  });

  // ---------- Epidemic Sound: a chave e o MCP ficam só aqui ----------
  const epType = (t: unknown): EpidemicType => {
    if (t !== 'music' && t !== 'soundEffect') throw new Error('Tipo de busca inválido.');
    return t;
  };
  const epRef = (r: unknown) => {
    const o = (r ?? {}) as Record<string, unknown>;
    return {
      id: str(o.id, 'faixa'),
      type: epType(o.type),
      title: typeof o.title === 'string' ? o.title : '',
      query: typeof o.query === 'string' ? o.query : undefined,
    };
  };
  handle('epidemic:status', () => epidemic.status());
  handle('epidemic:saveKey', (key: unknown) => epidemic.saveKey(typeof key === 'string' ? key : ''));
  handle('epidemic:removeKey', () => epidemic.removeKey());
  handle('epidemic:testKey', () => epidemic.testKey());
  handle('epidemic:search', (text: unknown, type: unknown) => epidemic.search(typeof text === 'string' ? text : '', epType(type)));
  handle('epidemic:preparePreview', (ref: unknown) => epidemic.preparePreview(epRef(ref)));
  handle('epidemic:download', (ref: unknown) => {
    const r = epRef(ref);
    return epidemic.download(r, (fraction) => win?.webContents.send('epidemic:progress', r.id, fraction));
  });

  handle('shell:openUrl', async (url: unknown) => {
    // Segurança: só http e https chegam ao navegador, nunca file: ou outros esquemas.
    if (!isHttpUrl(url)) throw new Error(INVALID_URL_MESSAGE);
    await shell.openExternal(new URL(url.trim()).toString());
  });

  handle('shell:openPath', async (p: unknown) => {
    const target = str(p, 'caminho');
    try {
      await fs.stat(target);
    } catch {
      throw new Error(`Programa ou arquivo não encontrado: ${target}`);
    }
    const err = await shell.openPath(target);
    if (err) throw new Error(`Não foi possível abrir ${target}: ${err}`);
  });

  handle('keys:send', (combo: unknown) => sendKeys(str(combo, 'atalho')));

  handle('a11y:isTrusted', () =>
    process.platform === 'darwin' ? systemPreferences.isTrustedAccessibilityClient(false) : true,
  );

  handle('a11y:openSettings', async () => {
    if (process.platform !== 'darwin') return;
    // Pede a permissão (mostra o aviso do sistema) e abre a tela de Acessibilidade.
    systemPreferences.isTrustedAccessibilityClient(true);
    await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
  });

  handle('shortcuts:sync', (bindings: unknown, paused: unknown) => {
    const list = Array.isArray(bindings)
      ? (bindings as ShortcutBinding[])
        .filter((b) => b && typeof b.bankId === 'string' && Number.isInteger(b.index) && isValidCombo(b.accelerator))
        .map((b) => ({
          accelerator: b.accelerator,
          bankId: b.bankId,
          index: b.index,
          ...(b.action === 'repeatToggle' ? { action: 'repeatToggle' as const } : {}),
        }))
      : [];
    return shortcuts.sync(list, paused === true);
  });

  handle('repeat:sync', (specs: unknown) => {
    const list: RepeatSpec[] = Array.isArray(specs)
      ? specs
        .filter((s) => s && typeof s === 'object')
        .map((s) => s as RepeatSpec)
        .filter((s) => typeof s.repeatId === 'string' && typeof s.bankId === 'string' && Number.isInteger(s.index) && Number.isInteger(s.intervalMin))
      : [];
    repeats.sync(list);
    startRepeatLoop();
    return repeats.status();
  });

  handle('repeat:setPaused', (paused: unknown) => {
    if (paused === true) repeats.pause();
    else if (repeats.isPaused()) repeats.resume();
    return repeats.status();
  });
  handle('shortcuts:can', (acc: unknown) => shortcuts.canRegister(str(acc, 'atalho')));
  handle('shortcuts:suspend', (on: unknown) => shortcuts.suspend(on === true));

  handle('dialog:confirm', async (message: unknown, detail: unknown, okLabel: unknown) => {
    const r = await dialog.showMessageBox(win!, {
      type: 'question',
      message: String(message),
      detail: String(detail),
      buttons: [String(okLabel), 'Cancelar'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    return r.response === 0;
  });

  handle('config:export', async (incoming: unknown) => {
    if (typeof incoming !== 'object' || incoming === null) throw new Error('Configuração inválida.');
    const r = await dialog.showSaveDialog(win!, {
      title: 'Exportar configuração',
      defaultPath: 'deck-virtual-config.json',
      filters: [{ name: 'Configuração (.json)', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePath) return null;
    const data = normalizeConfig(incoming as Record<string, unknown>);
    await fs.writeFile(r.filePath, JSON.stringify(data, null, 2), 'utf8');
    return r.filePath;
  });

  handle('config:listBackups', () => listBackups(app.getPath('userData'), backupDir));

  handle('config:restoreBackup', async (name: unknown) => {
    const dir = app.getPath('userData');
    const chosen = await readBackup(dir, str(name, 'cópia'), backupDir);
    // Grava o estado atual e guarda uma cópia dele, para a restauração poder ser desfeita.
    await saver.flush();
    await backupConfig(dir, new Date(), { backupDir });
    return chosen;
  });

  handle('config:openBackups', async () => {
    await fs.mkdir(backupDir, { recursive: true });
    const err = await shell.openPath(backupDir);
    if (err) throw new Error(`Não foi possível abrir a pasta ${backupDir}: ${err}`);
    return backupDir;
  });

  handle('config:import', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Importar configuração',
      properties: ['openFile'],
      filters: [{ name: 'Configuração (.json)', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    let text: string;
    try {
      text = await fs.readFile(r.filePaths[0], 'utf8');
    } catch (e) {
      throw new Error(`Não foi possível ler o arquivo: ${(e as Error).message}`);
    }
    try {
      return migrate(JSON.parse(text.replace(/^﻿/, '')));
    } catch (e) {
      throw new Error(`Esse arquivo não é uma configuração válida do Deck Virtual. ${(e as Error).message}`);
    }
  });
}

// ---------- ciclo de vida ----------

app.on('second-instance', showWindow);
app.on('activate', showWindow);
app.on('before-quit', () => {
  quitting = true;
});
app.on('window-all-closed', () => {
  // Sem janela visível o app continua na bandeja; só sai pelo menu "Sair".
});

let flushed = false;
app.on('will-quit', (e) => {
  globalShortcut.unregisterAll();
  disposeSendKeys();
  if (!flushed && saver) {
    e.preventDefault();
    saver
      .flush()
      .catch(() => {})
      .then(() => cleanupEpidemicDownloads())
      .finally(() => {
        flushed = true;
        app.quit();
      });
  }
});

/** Apaga downloads da Epidemic Sound que nenhuma tecla usa mais (RF-22). */
async function cleanupEpidemicDownloads(): Promise<void> {
  if (!epidemic || !config) return;
  const used: string[] = [];
  for (const b of config.banks) {
    for (const k of b.keys) {
      const ep = (k.options as { epidemic?: { localPath?: unknown } } | undefined)?.epidemic;
      if (k.fn === 'audio' && typeof ep?.localPath === 'string') used.push(ep.localPath);
    }
  }
  await epidemic.cleanup(used).catch(() => {});
}

app.whenReady().then(async () => {
  const userDataDir = app.getPath('userData');
  epidemic = new EpidemicService({
    keyStore: new KeyStore(path.join(userDataDir, 'epidemic-key.bin'), safeStorage),
    dataDir: userDataDir,
    connect: createConnector(app.getVersion(), net.fetch as unknown as typeof fetch),
    fetchFn: (url, init) => net.fetch(url, init),
  });
  handleMediaProtocol((type, id, range) => epidemic.fetchPreview(type, id, range));

  // Só libera o que o app usa: nomes das saídas de áudio e escolha da saída (setSinkId).
  const allowed = new Set(['media', 'speaker-selection']);
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'speaker-selection'));

  const userData = app.getPath('userData');
  const loaded = await loadConfig(userData);
  config = loaded.config;
  startupWarning = loaded.warning;
  backupDir =
    app.isPackaged || app.commandLine.hasSwitch('user-data-dir')
      ? defaultBackupDir(userData)
      : path.join(app.getAppPath(), 'backups');
  saver = createSaver(userData, 300, undefined, backupDir);
  if (startupWarning) saver.schedule(config); // grava a configuração padrão no lugar da corrompida
  // Uma cópia de segurança a cada abertura (só se mudou desde a última cópia).
  else await backupConfig(userData, new Date(), { backupDir }).catch(() => null);

  shortcuts = new ShortcutManager((b) => {
    if (b.action === 'repeatToggle') toggleRepeatsFromShortcut();
    else win?.webContents.send('shortcut:fired', b.bankId, b.index);
  });

  // Suspensão do computador: soma o tempo dormido ao relógio e verifica as teclas atrasadas na hora (RF-14).
  powerMonitor.on('suspend', () => {
    suspendedAt = { wall: Date.now(), mono: performance.now() };
  });
  powerMonitor.on('resume', () => {
    if (suspendedAt) {
      const wallGap = Date.now() - suspendedAt.wall;
      const monoGap = performance.now() - suspendedAt.mono;
      sleptMs += Math.max(0, wallGap - monoGap);
      suspendedAt = null;
    }
    repeats.tick();
    sendRepeatStatus();
  });

  registerIpc();
  createWindow();
  createTray();
  if (config.banks.some((b) => b.keys.some((k) => k.fn === 'sendKeys'))) warmUpSendKeys();
});
