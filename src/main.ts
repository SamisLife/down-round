import { Game } from './game.ts';
import { $, ui } from './ui.ts';

if (location.pathname !== '/') history.replaceState(null, '', `/${location.search}${location.hash}`); // old addresses
ui.inbox();
const game = new Game();
game.boot().catch((e: unknown) => {
  console.error(e);
  $('fill').hidden = true;
  const gl = document.createElement('canvas').getContext('webgl2');
  ui.text('goText', gl ? 'Could not load. Tap to retry' : 'This browser has no WebGL 2');
  $('go').onclick = () => location.reload();
});
if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { game });
