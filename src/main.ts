import { Game } from './game.ts';
import { HILL } from './place.ts';
import { $, ui } from './ui.ts';

if (!location.pathname.startsWith(`/${HILL}`))
  history.replaceState(null, '', `/${HILL}${location.search}${location.hash}`); // old addresses
ui.inbox();
const game = new Game();
game.boot().catch((e: unknown) => {
  console.error(e);
  const gl = document.createElement('canvas').getContext('webgl2');
  ui.text('goText', gl ? 'Could not load. Tap to retry' : 'This browser has no WebGL 2');
  $('go').onclick = () => location.reload();
});
if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { game });
