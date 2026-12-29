// Term sheets. Green edge and a tick: sign it. Red edge and a cross: somebody else's idea of a good deal.
import type * as THREE from 'three';
import { BAD, GOOD } from '../../shared/terms.ts';
import { flatMat } from './material.ts';
import { art, say } from './signs.ts';

export const GREEN = '#17a35a',
  RED = '#e0301e',
  kept = new Map<string, THREE.ShaderMaterial>();
/** The paper as a material, readable from both sides. Each one is painted once. */
export function paper(good: boolean, i: number): THREE.ShaderMaterial {
  const key = `${good}${i}`;
  let m = kept.get(key);
  if (m) return m;
  const t = (good ? GOOD : BAD)[i],
    col = good ? GREEN : RED;
  const map = art(384, 460, (g, w, h) => {
    g.fillStyle = col;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#fdfbf5';
    g.fillRect(20, 112, w - 40, h - 132);
    g.strokeStyle = '#fff';
    g.lineWidth = 17;
    g.lineCap = g.lineJoin = 'round';
    g.beginPath();
    if (good) {
      g.moveTo(38, 58);
      g.lineTo(62, 82);
      g.lineTo(104, 32);
    } else {
      g.moveTo(42, 32);
      g.lineTo(94, 84);
      g.moveTo(94, 32);
      g.lineTo(42, 84);
    }
    g.stroke();
    say(g, 'TERM SHEET', 242, 58, 50, '#fff', 236);
    say(g, t.big, w / 2, 206, 128, col, w - 66);
    say(g, t.small, w / 2, 304, 50, '#20242a', w - 62);
    g.strokeStyle = 'rgba(32,36,42,.75)';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(52, 404);
    g.lineTo(w - 52, 404);
    g.stroke();
    say(g, good ? 'sign here' : 'just sign here', w / 2, 378, 32, '#6b7078', w - 90, 700);
  });
  m = flatMat({ map, brand: true, double: true, over: true, see: 0.42 });
  kept.set(key, m);
  return m;
}
