// Plays the built game in headless Chrome: ride, post, open the challenge link, race live, film a clip.
// Usage: npm run build && npm run test:e2e   (set CHROME=/path/to/chrome if it is not in the usual place)
import assert from 'node:assert/strict';
import { open } from '../tools/chrome.mjs';
import { start as serve } from '../server/index.ts';
import { track } from './helpers.ts';
const start = track().start;
const s = await serve({ port: 0, data: null }),
  base = `http://localhost:${s.port}`,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  text = (g, id) => g.page.$eval('#' + id, (e) => e.textContent),
  ok = (m) => console.log('  ok', m);
const rideOut = async (g) => {
  await g.page.keyboard.press('w');
  await g.page.evaluate(() => window.game.warp(43));
  await g.until(() => window.game.debug.state === 'replay');
  await g.until(() => window.game.debug.posted, 5000);
};
async function solo() {
  const a = await open({ url: `${base}/?debug&autopilot` });
  await a.page.evaluate(() => {
    localStorage.setItem('hb-name', 'Casey');
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (v) => {
          window.copied = v;
        },
      },
    });
  });
  await rideOut(a);
  assert.match(await text(a, 'stats'), /Rank\s1\sof/);
  ok('run posted and ranked');
  await a.page.click('#share');
  const link = await a.page.evaluate(() => window.copied);
  assert.match(link, /:\d+\/\?ghost=[\w-]{8}$/);
  ok('challenge link copied');
  const b = await open({ url: link + '&debug' });
  assert.match(await text(b, 'dare'), /^Beat Casey’s 0:4\d$/);
  assert.match(await b.page.title(), /Beat Casey/);
  ok('friend sees: ' + (await text(b, 'dare')));
  await b.page.keyboard.press('ArrowUp');
  await sleep(1500);
  const d = await b.dbg();
  assert.equal(d.state, 'race');
  assert.ok(d.s > start + 3);
  ok('friend is rolling on the first key');
  assert.deepEqual(b.errors, []);
  await b.browser.close();
  await a.until(() => window.game.debug.clip, 20000);
  const clip = (await a.dbg()).clip;
  assert.ok(clip.size > 200_000);
  ok(`clip filmed: ${clip.type}, ${(clip.size / 1e6).toFixed(1)} MB`);
  await a.page.click('#again');
  await sleep(300);
  assert.equal((await a.dbg()).state, 'race');
  await a.page.keyboard.press('Escape');
  await a.page.click('#boardBtn');
  await a.page.waitForSelector('#rows button');
  assert.match(await text(a, 'rows'), /Casey/);
  ok('leaderboard lists the run');
  await a.page.keyboard.press('Escape');
  await a.page.keyboard.press('f');
  assert.equal(await a.page.$eval('#fps', (e) => e.hidden), false);
  ok('F shows the FPS counter');
  assert.deepEqual(a.errors, []);
  await a.browser.close();
}
async function live() {
  const a = await open({ url: `${base}/?debug&autopilot` });
  await a.page.click('#live');
  await a.until(() => /^[A-Z]{5}$/.test(document.querySelector('#roomCode').textContent));
  const code = await text(a, 'roomCode'),
    b = await open({ url: `${base}/?debug&autopilot&room=${code}` });
  await a.until(() => window.game.debug.peers === 1);
  await b.until(() => window.game.debug.peers === 1);
  ok(`two riders in room ${code}`);
  await b.page.click('#roomGo');
  await Promise.all([a, b].map((g) => g.until(() => window.game.debug.state === 'race', 9000)));
  await sleep(2500);
  const [x, y] = await Promise.all([a.dbg(), b.dbg()]);
  assert.ok(x.s > start + 6 && y.s > start + 6);
  assert.ok(Math.abs(x.t - y.t) < 0.5, `clocks ${x.t} ${y.t}`);
  ok(`started together, ${Math.abs(x.t - y.t).toFixed(2)} s apart`);
  assert.deepEqual([...a.errors, ...b.errors], []);
  await a.page.screenshot({ path: process.env.SHOT ?? 'dist/.live.jpg', type: 'jpeg' });
  await Promise.all([a.browser.close(), b.browser.close()]);
}
async function phone() {
  const g = await open({ url: `${base}/?debug`, width: 390, height: 844, dpr: 2, touch: true }),
    steer = () => g.page.evaluate(() => ({ ...window.game.ctl.state }));
  assert.match(await text(g, 'goText'), /Tap to drop in/);
  await g.page.touchscreen.tap(200, 300);
  await sleep(500);
  assert.equal((await g.dbg()).state, 'race');
  ok('phone: one tap and rolling');
  const r = await g.page.touchscreen.touchStart(320, 600);
  await sleep(250);
  assert.deepEqual([(await steer()).steer, (await steer()).brake], [1, false]);
  const l = await g.page.touchscreen.touchStart(60, 600);
  await sleep(250);
  assert.deepEqual([(await steer()).steer, (await steer()).brake], [0, true]);
  await r.end();
  await sleep(250);
  assert.deepEqual([(await steer()).steer, (await steer()).brake], [-1, false]);
  await l.end();
  await sleep(600);
  assert.deepEqual([(await steer()).steer, (await steer()).tuck], [0, true]);
  ok('phone: hold a side to steer, both to brake, let go to tuck');
  assert.equal(await g.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(g.errors, []);
  await g.browser.close();
}
async function offline() {
  const g = await open({ url: `${base}/?debug&autopilot` });
  await g.page.setRequestInterception(true);
  g.page.on('request', (r) => (r.url().includes('/api/') ? r.abort() : r.continue()));
  await g.page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (v) => {
          window.copied = v;
        },
      },
    }),
  );
  await g.page.keyboard.press('w');
  await g.page.evaluate(() => window.game.warp(43));
  await g.until(() => window.game.debug.state === 'replay');
  await sleep(200);
  await g.page.click('#share');
  const link = await g.page.evaluate(() => window.copied);
  assert.match(link, /#g=/);
  const h = await open({ url: link });
  assert.match(await text(h, 'dare'), /^Beat .+’s 0:4\d$/);
  ok(`offline: the link itself carries the ghost (${(link.length / 1024).toFixed(1)} KB)`);
  await h.browser.close();
  await g.browser.close();
}
async function startups() {
  const a = await open({ url: `${base}/20th` });
  assert.equal(new URL(a.page.url()).pathname, '/');
  await a.browser.close();
  ok('old address leads to the game');
}
async function letters() {
  const a = await open({ url: `${base}/?debug&autopilot` });
  assert.match(await text(a, 'fine'), /Not affiliated/);
  await a.page.evaluate(() => {
    localStorage.setItem('hb-name', 'Casey');
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (v) => {
          window.copied = v;
        },
      },
    });
  });
  await a.page.keyboard.press('w');
  await a.until(() => window.game.debug.state === 'race');
  await a.page.evaluate(() => window.game.warp(43));
  await a.until(() => window.game.debug.state === 'replay');
  await a.until(() => window.game.debug.posted, 5000);
  assert.match(await text(a, 'verdict'), /interview/);
  assert.match(await text(a, 'addr'), /@downround\.example/);
  assert.match(await text(a, 'legal'), /Parody, not real mail.*did not write it/);
  assert.ok(await a.page.$('#face canvas'));
  assert.match(await text(a, 'mail'), /Hi Casey.*\$[\d.]+[MB]/);
  assert.match(await text(a, 'stats'), /Rank\s\d+\sof/);
  ok('20th: ' + (await text(a, 'verdict')));
  await a.page.click('#share');
  const link = await a.page.evaluate(() => window.copied);
  assert.match(link, /\/\?ghost=/);
  const b = await open({ url: link + '&debug' });
  assert.match(await text(b, 'dare'), /^Beat Casey’s 0:\d\d$/);
  assert.match(await b.page.$eval('meta[property="og:title"]', (e) => e.content), /20th St/);
  ok('20th: challenge link opens the right hill');
  assert.deepEqual([...a.errors, ...b.errors], []);
  await b.browser.close();
  await a.browser.close();
  await Promise.all([lose(), crash()]);
  const top = async (h) => (await (await fetch(`${base}/api/board/${h}`)).json()).top.length;
  assert.ok((await top('20th')) >= 1);
  ok('20th: its own leaderboard');
}
/** Ride into a partner on purpose: the run is over, nothing is saved, and the email comes from the one you hit. */
async function lose() {
  const g = await open({ url: `${base}/?debug&autopilot` });
  await g.page.evaluate(() => localStorage.setItem('hb-name', 'Casey'));
  await g.page.keyboard.press('w');
  await g.until(() => window.game.debug.state === 'race');
  const two = await g.page.$$eval('#crew b', (e) => e.map((q) => q.textContent));
  assert.equal(new Set(two).size, 2);
  ok('20th: riding with ' + two.join(' and '));
  await g.page.evaluate(() => {
    const G = window.game;
    while (G.sim.loc.s < 380) G.warp(G.sim.t + 0.05);
    G.pack.quiet = false;
    const s = G.sim,
      m = G.mates[0].sim,
      a = G.track.at(s.loc.s + 7),
      d = s.loc.d;
    m.x = a.x - a.tz * d;
    m.z = a.z + a.tx * d;
    m.y = G.track.height(s.loc.s + 7, d);
    m.loc = G.track.locateGlobal(m.x, m.z);
    m.travel = s.travel;
    m.v = 4;
    m.air = false;
    G.pilot = () => ({ steer: 0, tuck: true, brake: false });
  });
  await g.until(() => document.getElementById('ping').classList.contains('on'), 12000);
  const banner = await g.page.$eval('#ping', (e) => [
    e.innerText,
    !!e.querySelector('svg.m'),
    !!e.querySelector('canvas'),
  ]);
  assert.deepEqual(banner.slice(1), [true, true]);
  assert.match(banner[0], /^Gmail/);
  await g.until(() => window.game.debug.state === 'replay', 12000);
  assert.equal(await text(g, 'sender'), await g.page.evaluate(() => window.game.lost.who.name));
  for (const q of ['sender', 'verdict']) assert.ok(banner[0].includes(await text(g, q)), `${q} in the notification`);
  assert.equal(await text(g, 'you'), 'C');
  assert.match(await text(g, 'legal'), /Parody, not real mail/);
  ok('a Gmail notification, then the email in Gmail');
  assert.match(await text(g, 'mail'), /Hi Casey/);
  assert.equal(
    await g.page.evaluate(() => {
      const y = window.game.you,
        m = window.game.lost.rider;
      return !!y.wreck && !!m.wreck && y.wreck.end === null && m.wreck.end === null;
    }),
    true,
  );
  ok('20th: both riders stay down in the replay');
  assert.equal(await g.page.$('#letter dl'), null); // a letter, not a report
  assert.equal(await g.page.$eval('#share', (e) => e.hidden), true);
  await sleep(600);
  assert.equal((await g.dbg()).posted, null);
  assert.equal(await g.page.evaluate(() => localStorage.getItem('hb-best-20th.2')), null);
  ok(`20th: ran over ${await text(g, 'sender')}, rejected, nothing saved`);
  await g.page.click('#again');
  await sleep(500);
  assert.equal((await g.dbg()).state, 'race');
  assert.equal(await g.page.evaluate(() => window.game.mates.length), 2);
  ok('20th: reapplied');
  assert.deepEqual(g.errors, []);
  await g.browser.close();
}
/** Space jumps a Dasher; riding into one ends the run, with an email about lunch. */
async function crash() {
  const g = await open({ url: `${base}/?debug` });
  await g.page.evaluate(() => {
    localStorage.setItem('hb-name', 'Casey');
    window.game.pack = null;
  });
  await g.page.keyboard.press('w');
  await g.until(() => window.game.debug.state === 'race');
  await g.page.keyboard.press('Space');
  await g.until(
    () =>
      window.game.sim.air &&
      window.game.sim.y - window.game.track.height(window.game.sim.loc.s, window.game.sim.loc.d) > 0.9,
    2000,
  );
  assert.equal(await g.page.$eval('#jump', (e) => e.matches('.on:not(.ready)')), true);
  ok('space jumps, and the chevrons beside you fly off');
  await g.page.evaluate(() => {
    const G = window.game,
      s = G.sim,
      T = G.track;
    for (const m of G.mates) m.rider.remove();
    while (s.loc.s < 470) G.warp(s.t + 0.05);
    G.pack.quiet = true;
    const c = T.moving[2];
    const to = () => {
      const at = T.carAt(c, s.t);
      return { gap: at - s.loc.s, d: T.carD(c, s.t) };
    };
    const q = T.point(to().gap + s.loc.s - 16, to().d),
      a = T.at(to().gap + s.loc.s - 16);
    Object.assign(s, {
      x: q.x,
      y: q.y,
      z: q.z,
      v: 13,
      travel: Math.atan2(a.tz, a.tx),
      air: false,
      spin: 0,
      flip: 0,
      vy: 0,
    });
    s.loc = T.locateGlobal(q.x, q.z);
    G.auto = true;
    G.pilot = () => ({
      steer: Math.max(-1, Math.min(1, (to().d - s.loc.d) * 0.8)),
      tuck: false,
      brake: false,
    });
  });
  await g.page.evaluate(() => document.getElementById('press').classList.add('on')); // a key it was still asking for
  await g.until(() => window.game.debug.state === 'coast', 12000);
  assert.equal(await g.page.$eval('#press', (e) => e.matches('.on')), false);
  await g.until(() => window.game.debug.state === 'replay', 12000);
  assert.equal(await g.page.evaluate(() => window.game.lost.why), 'dasher');
  assert.equal(await text(g, 'verdict'), 'That was my lunch');
  assert.equal((await g.dbg()).posted, null);
  if (process.env.SHOT2) {
    await sleep(700);
    await g.page.screenshot({ path: process.env.SHOT2, type: 'jpeg' });
  }
  ok('hit a Dasher: run over, and an email about lunch');
  await sleep(900);
  await g.page.keyboard.press('Space');
  await sleep(400);
  const d = await g.dbg();
  assert.equal(d.state, 'race');
  assert.ok(d.s < start + 12);
  ok('Space, and back to the top of the hill');
  assert.deepEqual(g.errors, []);
  await g.browser.close();
}
/** Finish level 1, go on from the email, finish level 2, and reach level 3. Nobody helps from the outside: the unlocking is the page's own. */
async function levels() {
  const g = await open({ url: `${base}/?debug&news=` });
  // The bot rides, but the page must treat it as a person, or nothing would unlock.
  // It falls on about one random street in ten; then it does what a person does, and presses R.
  const down = async () => {
    await g.until(() => window.game.debug.state === 'race');
    await g.page.evaluate(async () => {
      const G = window.game;
      for (let go = 0; go < 8; go++) {
        G.auto = true;
        G.pack.quiet = true;
        while (G.sim.loc.s < G.track.finish - 12 && !G.sim.crash) G.warp(G.sim.t + 0.05);
        if (!G.sim.crash) return;
        G.start();
        while (G.debug.state !== 'race' || G.sim.crash) await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error('fell eight times');
    });
    await g.until(() => window.game.debug.state === 'replay', 15000);
    await g.page.evaluate(() => {
      window.game.auto = false;
    });
  };
  assert.equal((await g.dbg()).level, 1);
  assert.deepEqual(await g.page.$$eval('#levels button', (e) => e.map((q) => !!q.querySelector('.lock'))), [
    false,
    true,
    true,
    true,
    true,
  ]);
  await g.page.evaluate(() => {
    localStorage.setItem('hb-name', 'Casey');
    const G = window.game,
      f = G.finish.bind(G);
    G.finish = () => {
      G.auto = false;
      f();
      G.auto = true;
    };
  });
  ok('levels: a new rider can only start at level 1');
  await g.page.keyboard.press('w');
  await down();
  assert.equal(await g.page.$eval('#cta', (e) => e.hidden), false);
  assert.equal(await text(g, 'cta'), 'Start the interview');
  assert.equal(await g.page.evaluate(() => localStorage.getItem('hb-level')), '2');
  ok('levels: the application is accepted, and the email leads on');
  await sleep(2500);
  await g.page.evaluate(() => {
    let worst = 0,
      last = performance.now();
    window.worst = () => worst;
    const f = (n) => {
      worst = Math.max(worst, n - last);
      last = n;
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  await g.page.click('#cta');
  await g.until(() => window.game.debug.state === 'race' && window.game.debug.level === 2);
  await sleep(400);
  ok(
    `levels: into level 2 without reloading, longest frame ${Math.round(await g.page.evaluate(() => window.worst()))} ms`,
  );
  assert.match(await text(g, 'crew'), /Level 2, The Interview/);
  await g.page.evaluate(() => {
    const G = window.game;
    G.auto = true;
    G.pack.quiet = true;
    while (G.sim.loc.s < 195) G.warp(G.sim.t + 0.05);
  });
  await g.until(() => document.querySelector('#quiz').classList.contains('on'));
  assert.equal((await g.page.$$('#quiz li')).length, 2);
  assert.equal((await g.page.$$('#quiz li.here')).length, 1);
  ok('level 2: the question is on screen with the lane lit up');
  const swap = await g.page.evaluate(async () => {
    const G = window.game,
      frame = () => new Promise(requestAnimationFrame),
      ask = () => document.querySelector('#quiz p')?.textContent,
      old = ask();
    while (!G.sim.answers.length) await frame();
    const t = G.sim.t;
    await frame();
    await frame();
    const graded = ask() === old && !!document.querySelector('#quiz li.right');
    while (ask() === old && G.sim.t < t + 5) await frame();
    return { graded, after: G.sim.t - t, on: document.querySelector('#quiz').classList.contains('on') };
  });
  assert.ok(swap.graded && swap.on && swap.after < 0.9, JSON.stringify(swap));
  ok('level 2: the answer turns green, and the next question is up right after');
  await down();
  assert.match(await text(g, 'mail'), /all 7 right/);
  assert.equal(await text(g, 'verdict'), 'Congratulations, you’re in');
  assert.equal(await text(g, 'cta'), 'Start the batch');
  ok('level 2: seven right answers, and in');
  await g.until(() => window.game.debug.posted, 5000);
  assert.equal((await (await fetch(`${base}/api/board/20th-2`)).json()).top[0].name, 'Casey');
  ok('level 2: its own leaderboard');
  await sleep(1500);
  await g.page.keyboard.press('Enter');
  await g.until(() => window.game.debug.state === 'race' && window.game.debug.level === 3);
  await g.page.evaluate(() => {
    const G = window.game;
    G.auto = true;
    G.pack.quiet = true;
    while (G.sim.loc.s < 222) G.warp(G.sim.t + 0.05);
  });
  await g.until(() => document.querySelectorAll('#chat p').length >= 2, 5000);
  ok('level 3: the chat is flooding in');
  await down();
  assert.equal(await text(g, 'verdict'), 'You survived the batch');
  assert.equal(await text(g, 'cta'), 'Raise your Series A');
  assert.equal(await g.page.evaluate(() => localStorage.getItem('hb-level')), '4');
  ok('level 3: finished, and the email leads on');
  await sleep(1500);
  await g.page.keyboard.press('Enter');
  await g.until(() => window.game.debug.state === 'race' && window.game.debug.level === 4);
  await g.page.evaluate(() => {
    const G = window.game;
    G.auto = true;
    G.pack.quiet = true;
    while (G.sim.loc.s < 145) G.warp(G.sim.t + 0.05);
  });
  await g.until(() => document.querySelector('#own').classList.contains('on'), 5000);
  assert.match(await text(g, 'own'), /You own \d+%/);
  assert.ok(
    await g.page.evaluate(
      () => window.game.mates.every((m) => m.who.firm) && window.game.pack.offers.flat().length > 0,
    ),
  );
  assert.equal(
    await g.page.evaluate(() => {
      let bad = 0;
      window.game.scene.traverse((o) => {
        if (o.material?.defines && 'TAG' in o.material.defines && o.layers.mask !== 8) bad++;
      });
      return bad;
    }),
    0,
    'paper on the wrong layer stays hidden until you hit it',
  );
  ok('level 4: investors are on their way');
  await down();
  assert.match(await text(g, 'mail'), /came out of the fog/);
  assert.match(await text(g, 'stats'), /^0:\d\d\.\d\d\. Top speed \d+ mph/);
  assert.equal(await text(g, 'cta'), 'Go public');
  assert.equal(
    await g.page.evaluate(() =>
      window.game.mates.some((m) => m.who.name === document.querySelector('#sender').textContent),
    ),
    false,
  );
  ok('level 4: closed, with a letter from a partner and not from an investor');
  await sleep(1500);
  await g.page.keyboard.press('Enter');
  await g.until(() => window.game.debug.state === 'race' && window.game.debug.level === 5);
  assert.equal(
    await g.page.evaluate(() => {
      const G = window.game;
      G.auto = true;
      G.pack.quiet = true;
      return G.track.course.night;
    }),
    true,
  );
  await sleep(300);
  ok('level 5: night has fallen');
  await down();
  assert.match(await text(g, 'mail'), /public company|Trading opened/);
  assert.equal(await text(g, 'cta'), 'Start another startup');
  await g.until(() => window.game.debug.posted, 5000);
  assert.equal((await (await fetch(`${base}/api/board/20th-5`)).json()).top[0].name, 'Casey');
  ok('level 5: public, on its own leaderboard');
  assert.deepEqual(g.errors, []);
  await g.page.keyboard.press('Escape');
  await sleep(300);
  await (await g.page.$$('#levels button'))[0].click();
  await sleep(600);
  assert.equal((await g.dbg()).level, 1);
  assert.equal((await g.dbg()).state, 'ready');
  ok('levels: back to level 1 from the title');
  await g.browser.close();
}
/** On a phone, either way up, the button to the next level can be seen and tapped without scrolling. */
async function onward() {
  await Promise.all(
    [
      [390, 844, 1, 2],
      [844, 390, 5, 1],
    ].map(async ([width, height, from, to]) => {
      const g = await open({ url: `${base}/?debug&news=&level=${from}`, width, height, touch: true });
      await g.page.keyboard.press('w');
      await g.until(() => window.game.debug.state === 'race');
      await g.page.evaluate(() => {
        const G = window.game,
          f = G.finish.bind(G);
        G.finish = () => {
          G.auto = false;
          f();
          G.auto = true;
        };
        G.auto = true;
      });
      // Traffic is different every time, and now and then the bot rides into some of it on the way. Then it starts again.
      let there = false;
      for (let i = 0; i < 8 && !there; i++) {
        if (i) {
          await g.page.evaluate(() => window.game.start());
          await g.until(() => window.game.debug.state === 'race' && !window.game.sim.crash);
        }
        there = await g.page.evaluate(() => {
          const G = window.game;
          G.pack.quiet = true;
          while (G.sim.loc.s < G.track.finish - 12 && !G.sim.crash) G.warp(G.sim.t + 0.05);
          return !G.sim.crash;
        });
      }
      assert.ok(there, 'the bot gets to the finish');
      await g.until(() => window.game.debug.state === 'replay', 20000);
      await sleep(1200);
      const at = await g.page.evaluate(() => {
        window.game.auto = false;
        const b = document.querySelector('#cta').getBoundingClientRect(),
          x = b.x + b.width / 2,
          y = b.y + b.height / 2;
        return { x, y, hit: document.elementFromPoint(x, y)?.id };
      });
      assert.equal(at.hit, 'cta', `${width}x${height}`);
      await g.page.touchscreen.tap(at.x, at.y);
      await g.until(() => window.game.debug.state === 'race', 8000);
      assert.equal((await g.dbg()).level, to);
      assert.deepEqual(g.errors, []);
      await g.browser.close();
    }),
  );
  ok('phone, both ways up: one tap from the email to the next level');
}
/** Three wrong answers end the interview, and every headline starts without an error. */
async function rejects() {
  const g = await open({ url: `${base}/?debug&level=2&news=down` });
  await g.page.keyboard.press('w');
  await g.until(() => window.game.debug.state === 'race');
  await g.page.evaluate(() => {
    const G = window.game,
      S = G.track.course.startups;
    G.pack.quiet = true;
    S.gates.forEach((q) => {
      q.right = (q.right + 1) % q.doors.length;
    });
    G.auto = true;
    while (G.sim.loc.s < 360 && !G.sim.crash) G.warp(G.sim.t + 0.05);
  });
  await g.until(() => window.game.debug.state === 'replay', 15000);
  assert.equal(await text(g, 'verdict'), 'We have no further questions');
  assert.equal(await g.page.$eval('#cta', (e) => e.hidden), true);
  await g.page.click('#again');
  await sleep(500);
  assert.equal((await g.dbg()).level, 2);
  assert.equal((await g.dbg()).state, 'race');
  ok('three wrong answers: rejected, and back to the top of the same level');
  assert.deepEqual(g.errors, []);
  await g.browser.close();
  const q = await open({ url: `${base}/?debug&level=4&news=` });
  await q.page.keyboard.press('w');
  await q.until(() => window.game.debug.state === 'race');
  await q.page.evaluate(() => {
    const G = window.game,
      p = G.pack;
    G.auto = true;
    const st = p.step.bind(p);
    let n = 0;
    p.step = (s) => {
      st(s);
      if (s.t > 4 + n && n < 3) s.sign(false, n++);
    };
  });
  await q.until(() => window.game.debug.state === 'replay', 20000);
  assert.equal(await text(q, 'verdict'), 'The board has met');
  assert.equal((await q.dbg()).posted, null);
  ok('three bad term sheets: replaced by the board');
  assert.deepEqual(q.errors, []);
  await q.browser.close();
  for (const [news, level] of [
    ['winter', 4],
    ['ai', 3],
    ['rush', 2],
  ]) {
    const h = await open({ url: `${base}/?debug&level=${level}&news=${news}` });
    await h.page.keyboard.press('w');
    await h.until(() => window.game.debug.state === 'race');
    await sleep(700);
    assert.equal((await h.dbg()).news, news);
    assert.match(await text(h, 'crew'), /The Daily Pivot/);
    if (news === 'ai') assert.match(await text(h, 'pts'), /\$5\.0M/);
    assert.deepEqual(h.errors, []);
    await h.browser.close();
  }
  ok('headlines: snow, AI and lunch all start');
}
// Loading is timed with nothing else running, so other browsers do not slow it down.
async function cold() {
  const a = await open({ url: `${base}/?debug` }),
    t = await a.page.evaluate(() => performance.getEntriesByName('playable')[0].startTime);
  // Again on a slow line, to watch the bar.
  const c = await a.browser.createBrowserContext(),
    p = await c.newPage(),
    line = await p.createCDPSession();
  await line.send('Network.enable');
  await line.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 40,
    downloadThroughput: 1e6,
    uploadThroughput: 1e6,
  });
  await p.evaluateOnNewDocument(() => {
    window.bar = [];
    const look = () => {
      const e = document.getElementById('fill');
      if (document.body?.dataset.state === 'ready') return;
      if (e) window.bar.push(new DOMMatrix(getComputedStyle(e).transform).a);
      requestAnimationFrame(look);
    };
    look();
  });
  await p.goto(base);
  await p.waitForFunction(() => document.body.dataset.state === 'ready', { timeout: 20000 });
  const bar = await p.evaluate(() => window.bar);
  assert.ok(
    bar.every((v, i) => !i || v >= bar[i - 1] - 0.002),
    'the bar never goes back',
  );
  assert.ok(bar[0] < 0.1 && bar.at(-1) > 0.6 && bar.at(-1) < 1, `${bar[0]} to ${bar.at(-1)}`);
  assert.equal(await p.$eval('#fill', (e) => getComputedStyle(e).display), 'none');
  ok(`the loading bar fills, to ${Math.round(bar.at(-1) * 100)}% just before the hill appears`);
  // Whoever presses the moment the button opens has everything in front of them: nothing is added to the street afterwards.
  for (const level of [1, 5]) {
    const q = await c.newPage();
    await q.setViewport({ width: 1280, height: 720 });
    await q.evaluateOnNewDocument(() => {
      window.seen = () => {
        const all = [];
        const go = (o) => {
          if (!o.visible) return;
          if (o.isMesh) all.push(o.uuid);
          o.children.forEach(go);
        };
        go(window.game.world.root);
        return all;
      };
      const look = () => {
        if (document.body?.dataset.state !== 'ready') return requestAnimationFrame(look);
        window.first = window.seen();
        document.getElementById('go').click();
        window.clear = getComputedStyle(document.getElementById('view')).opacity;
        window.faces = document.querySelectorAll('#crew canvas').length;
      };
      look();
    });
    await q.goto(`${base}/?debug&news=&level=${level}`);
    await q.waitForFunction(() => window.first, { timeout: 20000 });
    await sleep(3000);
    const [had, later, clear, faces] = await q.evaluate(() => [
      window.first.length,
      window.seen().filter((u) => !window.first.includes(u)).length,
      window.clear,
      window.faces,
    ]);
    assert.ok(had > 300 && later === 0, `level ${level}: ${had} things at the start, ${later} came later`);
    assert.equal(clear, '1');
    assert.equal(faces, 2);
    await q.close();
  }
  ok('drop in at once, and the whole street is already there');
  await a.browser.close();
  assert.ok(t < 3000, `playable in ${t} ms`);
  ok(`playable in ${Math.round(t)} ms`);
}
/** A first visit: the clip on the title, then each key on the road until it has been used. */
/** Returning players start afresh, once, on the live address only. */
async function fresh() {
  const { port } = new URL(base),
    g = await open({ url: base, args: ['--host-resolver-rules=MAP down-round.onrender.com 127.0.0.1'] }),
    fill = () =>
      g.page.evaluate(() => {
        for (const k of [
          'level',
          'best-20th.2',
          'score-20th',
          'goals-20th',
          'known-jump',
          'known-flip',
          'name',
          'news',
        ])
          localStorage.setItem('hb-' + k, '3');
        for (const k of ['mute', 'pid']) localStorage.setItem('hb-' + k, k === 'mute' ? '1' : 'p'.repeat(24));
      }),
    see = () => g.page.evaluate(() => ({ ...localStorage })),
    visit = async (url) => {
      await g.page.goto(url, { waitUntil: 'load' });
      await g.until(() => document.body.dataset.state === 'ready');
      return see();
    };
  await fill();
  assert.equal((await visit(base))['hb-level'], '3'); // a copy on your own machine keeps everything
  const live = `http://down-round.onrender.com:${port}/`;
  await visit(live);
  await fill();
  await g.page.evaluate(() => localStorage.removeItem('hb-fresh')); // as somebody who played before
  const a = await visit(live);
  for (const k of ['level', 'best-20th.2', 'score-20th', 'goals-20th', 'known-jump', 'known-flip'])
    assert.equal(a['hb-' + k], undefined, k);
  assert.notEqual(a['hb-name'], '3');
  assert.deepEqual([a['hb-mute'], a['hb-pid'], a['hb-fresh']], ['1', 'p'.repeat(24), '1']);
  assert.equal(await g.page.$eval('#levels button[aria-pressed=true]', (e) => e.textContent), '1The Application');
  await fill();
  assert.equal((await visit(live))['hb-level'], '3');
  ok('everyone starts afresh once, keeps sound and graphics, and then keeps what they earn');
  assert.deepEqual(g.errors, []);
  await g.browser.close();
}
async function lessons() {
  const g = await open({ url: `${base}/?debug&level=1&news=` }),
    known = (k) => g.page.evaluate((k) => localStorage.getItem('hb-known-' + k), k),
    film = () =>
      g.page.$eval('#film video', (v) => ({
        on: v.offsetParent !== null || v.offsetWidth > 0,
        t: v.currentTime,
        from: v.played.length ? v.played.start(0) : -1, // where it began
        paused: v.paused,
      }));
  await sleep(1200);
  const f = await film();
  assert.ok(f.on && !f.paused && f.t > 0.3 && f.from >= 0 && f.from < 0.5, JSON.stringify(f));
  assert.deepEqual(
    await g.page.$eval('#film', (e) => [e.offsetWidth, e.offsetHeight]),
    await g.page.evaluate(() => [innerWidth, innerHeight]),
  );
  assert.equal(await g.page.$$eval('.cap.now', (e) => e.length), 1);
  ok('the title is a film with the keys to press, from the basics on for a new rider');
  assert.equal((await g.page.$$('#levels .lock')).length, 4);
  await g.page.click('#levels button:nth-child(3)');
  assert.equal(await text(g, 'toast'), 'Finish level 2 to open this one');
  assert.equal((await g.dbg()).level, 1);
  ok('locked levels have a lock, and say what opens them');
  for (const k of ['F11', 'F5', 'x', '1', 'Space', 'PageDown', 'r'])
    await g.page.evaluate(
      (key, code) => dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true })),
      k,
      k.length > 1 ? k : k === '1' ? 'Digit1' : `Key${k.toUpperCase()}`,
    );
  await sleep(200);
  assert.equal((await g.dbg()).state, 'ready');
  for (const k of ['w', 'a', 's', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    await g.page.keyboard.press(k);
    assert.equal((await g.dbg()).state, 'race', k);
    await g.page.keyboard.press('Escape');
    assert.equal((await g.dbg()).state, 'ready');
  }
  ok('only WASD and the arrows start the ride, not F11 or any other key');
  await g.page.evaluate(() => {
    localStorage.removeItem('hb-known-steer');
    window.game.guidance.known.steer = false;
  });
  await g.page.keyboard.press('Enter');
  await g.until(() => window.game.debug.state === 'race');
  assert.equal((await film()).paused, true);
  await g.until(() => window.game.guidance.ask === 'steer', 2000);
  await g.page.keyboard.down('d');
  await g.until(() => localStorage.getItem('hb-known-steer'), 2000);
  await g.page.keyboard.up('d');
  ok('asks you to steer until you have');
  // Holding W from the start: you are still told what it does, for long enough to read it.
  await g.page.keyboard.down('w');
  await g.until(() => window.game.guidance.ask === 'fast', 5000);
  assert.equal(await known('fast'), null);
  assert.match(await g.page.$eval('#press.on:not(.done)', (e) => e.innerText.replace(/\s+/g, ' ')), /W.* Go faster/);
  await g.until(() => localStorage.getItem('hb-known-fast'), 5000);
  assert.ok((await g.page.evaluate(() => window.game.guidance.shown.fast)) > 1.4); // seconds on screen
  await g.page.keyboard.up('w');
  ok('says that W is faster, even to somebody who is already holding it');
  await g.page.evaluate(() => {
    const G = window.game;
    G.pack = null;
    for (const m of G.mates) m.rider.remove();
    while (G.sim.loc.s < 88) G.warp(G.sim.t + 0.05);
  });
  await g.until(() => window.game.guidance.ask === 'flip' && window.game.pace < 0.4, 5000);
  assert.match(await g.page.$eval('#press.on', (e) => e.innerText.replace(/\s+/g, ' ')), /Hold S.* Backflip/);
  await g.page.keyboard.down('s');
  await g.until(() => window.game.sim.flip > 5, 8000);
  await g.page.keyboard.up('s');
  await g.until(() => !window.game.sim.air, 5000);
  assert.equal(await g.page.evaluate(() => window.game.sim.why), '');
  assert.equal(await known('flip'), '1');
  ok('the first ramp slows time, says Hold S, and the backflip lands');
  await g.until(() => window.game.pace > 0.95, 3000);
  await g.until(() => window.game.guidance.ask === 'jump', 5000);
  await sleep(100);
  const apart = await g.page.evaluate(() => {
    const [a, b] = ['jump', 'press'].map((id) => document.getElementById(id).getBoundingClientRect());
    return [b.left - a.right, (b.top + b.bottom - a.top - a.bottom) / 2];
  });
  assert.ok(apart[0] > 0 && apart[0] < 40 && Math.abs(apart[1]) < 16, `the key is beside the arrows: ${apart}`);
  const colour = () => g.page.$eval('#jump', (e) => getComputedStyle(e).stroke),
    white = 'rgb(255, 255, 255)',
    colours = [];
  assert.equal(await colour(), white);
  await g.page.keyboard.press('Space');
  await g.until(() => localStorage.getItem('hb-known-jump'), 2000);
  for (let k = 0; k < 120 && colours.at(-1) !== white; k++) {
    const c = await colour();
    if (/^rgb\((255, 69, 54|255, 161, 38|53, 224, 127|255, 255, 255)\)$/.test(c) && c !== colours.at(-1))
      colours.push(c);
    if (await g.page.evaluate(() => !!window.game.sim.crash)) break;
    await sleep(50);
  }
  assert.deepEqual(colours, ['rgb(255, 69, 54)', 'rgb(255, 161, 38)', 'rgb(53, 224, 127)', white]);
  ok('the arrows beside the key go red, orange, green, and white again');
  await g.page.keyboard.press('Escape');
  await sleep(200);
  assert.equal((await g.dbg()).state, 'ready');
  await g.page.reload();
  await g.until(() => document.body.dataset.state === 'ready');
  await sleep(1200);
  const again = await film();
  assert.ok(again.on && !again.paused && again.t > 3.6, JSON.stringify(again));
  await g.until(() => window.game.resting, 8000);
  ok('then Space to jump. After that the title goes straight to the tricks, and the hidden street is not drawn');
  await g.page.keyboard.press('w');
  await g.until(() => window.game.debug.state === 'race');
  assert.equal((await film()).paused, true);
  await sleep(600);
  assert.equal(await g.page.$eval('#film', (e) => getComputedStyle(e).visibility), 'hidden');
  await g.page.click('#esc');
  assert.equal((await g.dbg()).state, 'ready');
  await sleep(300);
  assert.equal((await film()).paused, false);
  ok('the Esc button leads back to the menu');
  // The brake: once, for a moment, and then never again, used or not.
  assert.equal(await known('brake'), null);
  const asks = () =>
    g.page.evaluate(() => {
      const G = window.game,
        q = G.guidance;
      q.known.fast = q.known.jump = q.known.flip = q.known.spin = true;
      G.start();
      const track = Object.create(G.track, { ramps: { value: [] } }); // a copy: the ride itself goes on
      const sim = Object.create(G.sim, {
        track: { value: track },
        v: { value: 15 },
        launching: { value: false },
        air: { value: false },
      });
      let n = 0;
      for (let i = 0; i < 600; i++) {
        q.coach(sim, { steer: 0, tuck: false, brake: false }, 1 / 60, true);
        if (q.ask === 'brake') n++;
      }
      return n / 60;
    });
  const once = await asks();
  assert.ok(once > 2 && once < 3.2, `${once} s`);
  assert.equal(await known('brake'), '1');
  assert.equal(await asks(), 0);
  ok('the brake is mentioned once, and never again');
  assert.deepEqual(g.errors, []);
  await g.browser.close();
}
// `node tests/e2e.mjs solo levels` runs only those.
const only = process.argv.slice(2),
  group = async (...f) => Promise.allSettled(f.filter((q) => !only.length || only.includes(q.name)).map((q) => q()));
if (!only.length || only.includes('cold')) await cold();
let bad = 0;
for (const r of [
  ...(await group(solo, live, phone, offline)),
  ...(await group(startups, letters)),
  ...(await group(levels, rejects)),
  ...(await group(onward, lessons, fresh)),
])
  if (r.status === 'rejected') {
    bad++;
    console.error('FAILED', r.reason);
  }
await s.close();
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
