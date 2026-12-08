// Funções que vêm com o app. Para adicionar uma nova: crie o módulo e inclua-o nesta lista.
import { getFunction, registerFunction } from './registry';
import type { DeckFunction } from './types';
import { audioFunction } from './audio';
import { playlistFunction } from './playlist';
import { openUrlFunction } from './openUrl';
import { openPathFunction } from './openPath';
import { sendKeysFunction } from './sendKeys';
import { stopAllFunction } from './stopAll';

export const BUILTIN_FUNCTIONS: DeckFunction<any>[] = [
  audioFunction,
  playlistFunction,
  openUrlFunction,
  openPathFunction,
  sendKeysFunction,
  stopAllFunction,
];

export function registerBuiltins(): void {
  for (const fn of BUILTIN_FUNCTIONS) {
    if (!getFunction(fn.id)) registerFunction(fn);
  }
}
