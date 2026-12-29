// Measures cold load and per-frame main-thread cost. Usage: npm run build && node tools/perf.mjs [20th]
import { open } from './chrome.mjs';
import { start } from '../server/index.ts';
import puppeteer from 'puppeteer-core';
const HILL = process.argv[2] ?? '20th',
  s = await start({ port: 0, data: null }),
  base = `http://localhost:${s.port}`,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 1. Cold load on a phone-like link (9 Mbit/s, 85 ms round trip) with a 4x slower CPU.
async function load() {
  const g = await puppeteer.launch({
    executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
  });
  const p = await g.newPage(),
    c = await p.createCDPSession();
  await c.send('Network.enable');
  let bytes = 0,
    n = 0;
  c.on('Network.loadingFinished', (e) => {
    bytes += e.encodedDataLength;
    n++;
  });
  await c.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 85,
    downloadThroughput: 9e6 / 8,
    uploadThroughput: 1.5e6 / 8,
  });
  await c.send('Emulation.setCPUThrottlingRate', { rate: 4 }); // Graphics drivers remember shaders between runs; a first-time visitor has none, so make every shader unique.
  await p.evaluateOnNewDocument((seed) => {
    const P = WebGL2RenderingContext.prototype,
      src = P.shaderSource;
    let n = 0;
    P.shaderSource = function (s, t) {
      if (/out highp vec4 pc_fragColor/.test(t)) {
        const i = t.lastIndexOf('}');
        t = `${t.slice(0, i)} if (gl_FragCoord.x < -${seed + n++}.5) discard; ${t.slice(i)}`;
      }
      return src.call(this, s, t);
    };
  }, Date.now() % 1e6);
  await p.goto(`${base}/${HILL}`);
  await p.waitForFunction(() => performance.getEntriesByName('shown').length);
  const t = await p.evaluate(() => performance.getEntriesByName('shown')[0].startTime);
  console.log(
    `cold load, slow 4G + 4x CPU slowdown: first picture on screen and playable in ${(t / 1000).toFixed(2)} s, ${(bytes / 1024) | 0} KB over ${n} requests`,
  );
  await g.close();
}
// 2. Frame cost while riding.
async function frames(rate, q, at, settled, extra = '') {
  const g = await open({ url: `${base}/${HILL}?debug&autopilot&q=${q}${extra}`, width: 1440, height: 900 }),
    c = await g.page.createCDPSession();
  await sleep(800);
  if (settled) await g.page.waitForFunction(() => window.game.warm && !window.game.todo.length, { timeout: 30000 });
  await g.page.keyboard.press('w');
  await g.page.evaluate((t) => window.game.warp(t), at);
  await c.send('Emulation.setCPUThrottlingRate', { rate });
  await sleep(600);
  const r = await g.page.evaluate(
    () =>
      new Promise((ok) => {
        const G = window.game,
          f = G.frame.bind(G),
          js = [],
          gaps = [];
        let last = 0;
        G.frame = (t) => {
          const a = performance.now();
          f(t);
          js.push(performance.now() - a);
          if (last) gaps.push(t - last);
          last = t;
          if (gaps.length === 240) {
            const s = (x) => x.sort((p, q) => p - q);
            s(js);
            s(gaps);
            ok({
              js50: js[120],
              js99: js[237],
              gap50: gaps[120],
              gap99: gaps[237],
              late: gaps.filter((v) => v > 20).length,
              calls: G.debug.calls,
              tris: G.debug.tris,
            });
          }
        };
      }),
  );
  console.log(
    `${extra || 'level 1'}: tier ${q + 1}, CPU ${rate}x slower, from ${at}s${settled ? '' : ', street still being built'}: frame ${r.gap50.toFixed(1)} ms (99%: ${r.gap99.toFixed(1)}), script ${r.js50.toFixed(1)} ms (99%: ${r.js99.toFixed(1)}), ${r.late}/240 late, ${r.calls} draws, ${(r.tris / 1000) | 0}k tris`,
  );
  await g.browser.close();
}
if (process.argv[3] === 'levels') {
  await frames(6, 1, 14, true, '&level=2');
  await frames(6, 1, 16, true, '&level=3');
  await frames(6, 2, 26, true, '&level=3');
  await frames(6, 1, 26, true, '&news=winter');
  await frames(6, 1, 13, true, '&level=4');
  await frames(6, 2, 17, true, '&level=4');
  await frames(6, 1, 11, true, '&level=5');
  await frames(6, 2, 36, true, '&level=5');
  await frames(6, 1, 26, true, '&level=2&news=rush');
  await s.close();
  process.exit(0);
}
if (process.argv[3] === 'load') {
  await load();
  await load();
  await s.close();
  process.exit(0);
}
await load();
await frames(6, 1, 4);
await frames(6, 1, 4, true);
await frames(6, 2, 28, true);
await frames(1, 2, 4);
await s.close();
process.exit(0);
