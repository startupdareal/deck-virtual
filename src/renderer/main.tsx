import { render } from 'preact';
import type { HostApi } from '../shared/types';
import { registerBuiltins } from '../functions';
import { App } from './App';
import { Deck } from './deck';
import { withErrorCodes } from '../shared/errorCode';

declare global {
  interface Window {
    deck: HostApi;
  }
}

registerBuiltins();
const deck = new Deck(withErrorCodes(window.deck));
render(<App deck={deck} />, document.getElementById('app')!);
void deck.init();
