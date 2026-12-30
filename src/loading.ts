// The bar in the button. The code is the first part (a plain CSS glide, as nothing of ours runs yet), then the files by the byte, the shaders, and the street piece by piece.
import { $ } from './ui.ts';
import { share } from './world/geo.ts';

/** Bytes, unpacked, of the files that must be there before you can ride. A test compares it with the files. */
export const BYTES = 1_301_000;
const CODE = 0.3,
  PARTS = { files: 0.33, shaders: 0.12, street: 0.25 },
  done = { files: 0, shaders: 0, street: 0 };
let got = 0;
const fill = (to: number, seconds: number) => {
  const e = $('fill'),
    s = e.style;
  if (!s.animation) {
    // take over from the glide exactly where it is
    s.transform = getComputedStyle(e).transform;
    s.animation = 'none';
    void e.offsetWidth;
  }
  s.transition = `transform ${seconds}s ease-out`;
  s.transform = `scaleX(${to})`;
};
const count = (n: number) => {
  if (document.body.dataset.state !== 'loading') return;
  got += n;
  progress('files', got / BYTES);
  if (got >= BYTES * 0.98) dispatchEvent(new Event('fed')); // the line is free for the film
};
/** How far one part is, from 0 to 1. They overlap, so the bar shows the sum. */
export function progress(part: keyof typeof done, k: number) {
  done[part] = Math.max(done[part], Math.min(1, k));
  fill(CODE + done.files * PARTS.files + done.shaders * PARTS.shaders + done.street * PARTS.street, 0.2);
}
/** Lets the browser draw the bar and take in files. Not a timer: in a tab in the background those come once a second. */
export const breathe = () =>
  new Promise<void>((ok) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => {
      c.port1.close();
      ok();
    };
    c.port2.postMessage(0);
  });
/** Does the jobs in order, in pieces short enough for the page to stay alive. A job that returns true is called again. */
export async function build(jobs: (() => unknown)[]) {
  let from = performance.now();
  share.ms = 24;
  for (let i = 0; i < jobs.length; i++) {
    for (let more = true; more;) {
      more = jobs[i]() === true;
      if (performance.now() - from < 20) continue;
      progress('street', i / jobs.length);
      await breathe();
      from = performance.now();
    }
  }
  progress('street', 1);
}

/** Fetches a file and moves the bar as it comes in. */
export async function fetchBytes(u: string): Promise<ArrayBuffer> {
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${u}: ${r.status}`);
  if (!r.body) {
    const b = await r.arrayBuffer();
    count(b.byteLength);
    return b;
  }
  const parts: Uint8Array[] = [],
    from = r.body.getReader();
  let n = 0;
  for (;;) {
    const { done, value } = await from.read();
    if (done) break;
    parts.push(value);
    n += value.length;
    count(value.length);
  }
  const all = new Uint8Array(n);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all.buffer;
}
export async function fetchBlob(u: string): Promise<Blob> {
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${u}: ${r.status}`);
  const b = await r.blob();
  count(b.size);
  return b;
}
