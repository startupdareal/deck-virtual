// Envia uma combinação de teclas ao programa em foco (RF-36/RF-37).
//
// Em vez de uma biblioteca nativa (risco de licença, manutenção e compilação), a v1 usa o que o sistema já tem:
// - Windows: um processo PowerShell persistente que chama keybd_event (user32.dll). Fica aberto para o envio ser rápido.
// - macOS: osascript + System Events (precisa da permissão de Acessibilidade).
import { ChildProcessWithoutNullStreams, execFile, spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { parseCombo } from '../shared/accelerator';

// ---------- Windows ----------

const WIN_VK: Record<string, number> = {
  Space: 0x20, Return: 0x0d, Escape: 0x1b, Tab: 0x09, Backspace: 0x08, Delete: 0x2e, Insert: 0x2d,
  Home: 0x24, End: 0x23, PageUp: 0x21, PageDown: 0x22, Up: 0x26, Down: 0x28, Left: 0x25, Right: 0x27,
  '-': 0xbd, '=': 0xbb, ',': 0xbc, '.': 0xbe, '/': 0xbf, ';': 0xba, "'": 0xde, '[': 0xdb, ']': 0xdd,
  '\\': 0xdc, '`': 0xc0,
};
const WIN_MOD_VK: Record<string, number> = { Ctrl: 0x11, Alt: 0x12, Shift: 0x10, Super: 0x5b, Cmd: 0x5b };
const WIN_EXTENDED = new Set([0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2d, 0x2e, 0x5b]);

function winVk(key: string): number | null {
  if (/^[A-Z0-9]$/.test(key)) return key.charCodeAt(0);
  const f = /^F(\d+)$/.exec(key);
  if (f) return 0x6f + Number(f[1]);
  const n = /^num(\d)$/.exec(key);
  if (n) return 0x60 + Number(n[1]);
  return WIN_VK[key] ?? null;
}

const PS_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Threading;
using System.Runtime.InteropServices;
public static class DeckKeys {
  [DllImport("user32.dll")] static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vKey);
  static readonly int[] Mods = { 0x10, 0x11, 0x12, 0x5B, 0x5C };
  // Espera o usuário soltar os modificadores do atalho global que disparou a tecla (até ~1 s).
  static void WaitRelease() {
    for (int i = 0; i < 100; i++) {
      bool held = false;
      foreach (int m in Mods) { if ((GetAsyncKeyState(m) & 0x8000) != 0) { held = true; break; } }
      if (!held) return;
      Thread.Sleep(10);
    }
  }
  static uint Ext(byte vk) {
    return (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B ? 1u : 0u;
  }
  public static void Send(byte[] mods, byte key) {
    WaitRelease();
    foreach (byte m in mods) keybd_event(m, 0, Ext(m), UIntPtr.Zero);
    keybd_event(key, 0, Ext(key), UIntPtr.Zero);
    keybd_event(key, 0, Ext(key) | 2u, UIntPtr.Zero);
    for (int i = mods.Length - 1; i >= 0; i--) keybd_event(mods[i], 0, Ext(mods[i]) | 2u, UIntPtr.Zero);
  }
}
"@
[Console]::Out.WriteLine('ready')
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  try {
    $parts = $line.Split('|')
    $mods = New-Object byte[] 0
    if ($parts[0].Length -gt 0) { $mods = [byte[]]($parts[0].Split(',') | ForEach-Object { [byte]$_ }) }
    [DeckKeys]::Send($mods, [byte]$parts[1])
    [Console]::Out.WriteLine('ok')
  } catch {
    [Console]::Out.WriteLine('err ' + $_.Exception.Message)
  }
}
`;

interface Pending {
  resolve: () => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

class WindowsSender {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private queue: Pending[] = [];

  async start(): Promise<void> {
    if (this.proc) return;
    const scriptPath = path.join(os.tmpdir(), 'deck-virtual-sendkeys.ps1');
    await fs.writeFile(scriptPath, PS_SCRIPT, 'utf8');
    if (this.proc) return;
    const proc = spawn(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      { windowsHide: true },
    );
    this.proc = proc;
    const rl = readline.createInterface({ input: proc.stdout });
    rl.on('line', (line) => {
      const t = line.trim();
      if (t === 'ready' || !t) return;
      const p = this.queue.shift();
      if (!p) return;
      clearTimeout(p.timer);
      if (t === 'ok') p.resolve();
      else p.reject(new Error('Não foi possível enviar o atalho: ' + t.replace(/^err\s*/, '')));
    });
    proc.stderr.on('data', () => {});
    const fail = () => {
      this.proc = null;
      for (const p of this.queue.splice(0)) {
        clearTimeout(p.timer);
        p.reject(new Error('O processo de envio de atalhos foi encerrado. Tente de novo.'));
      }
    };
    proc.on('exit', fail);
    proc.on('error', fail);
  }

  async send(mods: number[], key: number): Promise<void> {
    await this.start();
    const proc = this.proc;
    if (!proc) throw new Error('Não foi possível iniciar o envio de atalhos.');
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = this.queue.findIndex((p) => p.timer === timer);
        if (i >= 0) this.queue.splice(i, 1);
        reject(new Error('O envio do atalho demorou demais. Tente de novo.'));
      }, 8000);
      this.queue.push({ resolve, reject, timer });
      proc.stdin.write(`${mods.join(',')}|${key}\n`);
    });
  }

  dispose(): void {
    this.proc?.kill();
    this.proc = null;
  }
}

// ---------- macOS ----------

const MAC_KEYCODE: Record<string, number> = {
  A: 0, S: 1, D: 2, F: 3, H: 4, G: 5, Z: 6, X: 7, C: 8, V: 9, B: 11, Q: 12, W: 13, E: 14, R: 15, Y: 16, T: 17,
  '1': 18, '2': 19, '3': 20, '4': 21, '6': 22, '5': 23, '=': 24, '9': 25, '7': 26, '-': 27, '8': 28, '0': 29,
  ']': 30, O: 31, U: 32, '[': 33, I: 34, P: 35, Return: 36, L: 37, J: 38, "'": 39, K: 40, ';': 41, '\\': 42,
  ',': 43, '/': 44, N: 45, M: 46, '.': 47, Tab: 48, Space: 49, '`': 50, Backspace: 51, Escape: 53,
  F1: 122, F2: 120, F3: 99, F4: 118, F5: 96, F6: 97, F7: 98, F8: 100, F9: 101, F10: 109, F11: 103, F12: 111,
  F13: 105, F14: 107, F15: 113, F16: 106, F17: 64, F18: 79, F19: 80, F20: 90,
  Delete: 117, Home: 115, End: 119, PageUp: 116, PageDown: 121, Left: 123, Right: 124, Down: 125, Up: 126,
  Insert: 114,
  num0: 82, num1: 83, num2: 84, num3: 85, num4: 86, num5: 87, num6: 88, num7: 89, num8: 91, num9: 92,
};
const MAC_MOD: Record<string, string> = {
  Ctrl: 'control down', Alt: 'option down', Shift: 'shift down', Cmd: 'command down', Super: 'command down',
};

function sendMac(mods: string[], key: string): Promise<void> {
  const code = MAC_KEYCODE[key];
  if (code === undefined) return Promise.reject(new Error(`A tecla ${key} não pode ser enviada no macOS.`));
  const using = mods.length ? ` using {${[...new Set(mods.map((m) => MAC_MOD[m]))].join(', ')}}` : '';
  const script = `tell application "System Events" to key code ${code}${using}`;
  return new Promise((resolve, reject) => {
    execFile('osascript', ['-e', script], { timeout: 8000 }, (err) => {
      if (err) reject(new Error('Não foi possível enviar o atalho. Verifique a permissão de Acessibilidade do Deck Virtual.'));
      else resolve();
    });
  });
}

// ---------- API ----------

let winSender: WindowsSender | null = null;

export function warmUpSendKeys(): void {
  if (process.platform !== 'win32') return;
  winSender ??= new WindowsSender();
  winSender.start().catch(() => {});
}

export async function sendKeys(combo: string): Promise<void> {
  const parsed = parseCombo(combo);
  if (!parsed) throw new Error('Atalho inválido. Grave o atalho de novo.');
  if (process.platform === 'win32') {
    const key = winVk(parsed.key);
    if (key === null) throw new Error(`A tecla ${parsed.key} não pode ser enviada.`);
    winSender ??= new WindowsSender();
    await winSender.send(parsed.mods.map((m) => WIN_MOD_VK[m]), key);
    return;
  }
  if (process.platform === 'darwin') {
    await sendMac(parsed.mods, parsed.key);
    return;
  }
  throw new Error('Enviar atalhos de teclado não é suportado neste sistema.');
}

export function disposeSendKeys(): void {
  winSender?.dispose();
  winSender = null;
}

// Exportado para os testes de mapeamento.
export const __test = { winVk, WIN_EXTENDED, MAC_KEYCODE };
