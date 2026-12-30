import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { start } from '../server/index.ts';
import { encodeGhost, toB64, type Ghost } from '../shared/ghost.ts';
import { ride, track } from './helpers.ts';
import { Track } from '../shared/track.ts';
let s: Awaited<ReturnType<typeof start>>,
  url = '',
  dir = '';
const t = track(),
  pace = ride(t).ghost,
  slow = ride(t, { grip: 7, look: 0.5, tuck: false }).ghost;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'hb-'));
  writeFileSync(join(dir, 'index.html'), '<title>x</title><!--META--><body>');
  writeFileSync(join(dir, 'intro.mp4'), '0123456789');
  s = await start({ port: 0, data: null, dist: dir });
  url = `http://localhost:${s.port}`;
});
after(async () => {
  await s.close();
  rmSync(dir, { recursive: true });
});
const post = (path: string, body: unknown) =>
    fetch(`${url}/api/${path}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }),
  run = (pid: string, name: string, g: Ghost) =>
    post('runs', { hill: '20th', pid: pid.padEnd(16, '0'), name, ghost: toB64(encodeGhost(g)) });
let first = '',
  key = '';

test('the clip is served in parts, which Safari insists on', async () => {
  const r = await fetch(`${url}/intro.mp4`, { headers: { Range: 'bytes=2-4' } });
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('content-range'), 'bytes 2-4/10');
  assert.equal(await r.text(), '234');
  assert.equal((await fetch(`${url}/intro.mp4`, { headers: { Range: 'bytes=10-' } })).status, 416);
  assert.equal((await fetch(`${url}/intro.mp4`)).status, 200);
});
test('a run is stored, ranked, and served back as a ghost', async () => {
  const a = await (await run('alice', 'Alice', slow)).json();
  assert.equal(a.rank, 1);
  const b = await (await run('bob', 'Bob <script>', pace)).json();
  assert.equal(b.rank, 1);
  assert.equal(b.total, 2);
  first = a.id;
  key = a.key;
  const again = await (await run('alice', 'Alice', slow)).json();
  assert.equal(again.total, 2, 'one place per rider');
  const d = await (await fetch(`${url}/api/board/20th?ms=${Math.round(slow.time * 1000)}`)).json();
  assert.deepEqual(
    d.top.map((r: { name: string }) => r.name),
    ['Bob script', 'Alice'],
  );
  assert.equal(d.next.name, 'Bob script');
  assert.equal((await (await fetch(`${url}/api/runs/${first}`)).json()).ghost, toB64(encodeGhost(slow)));
  assert.equal((await fetch(`${url}/api/runs/nope`)).status, 404);
});
test('each level has its own leaderboard, and a link remembers which', async () => {
  const two = ride(new Track(t.hill, { level: 2, news: '', seed: 1 })).ghost,
    r = await (
      await post('runs', {
        hill: '20th-2',
        pid: 'carol'.padEnd(16, '0'),
        name: 'Carol',
        ghost: toB64(encodeGhost(two)),
      })
    ).json();
  assert.equal(r.rank, 1);
  assert.equal(r.total, 1);
  assert.deepEqual(
    (await (await fetch(`${url}/api/board/20th-2`)).json()).top.map((q: { name: string }) => q.name),
    ['Carol'],
  );
  assert.equal((await (await fetch(`${url}/api/board/20th`)).json()).riders, 2);
  assert.equal((await (await fetch(`${url}/api/runs/${r.id}`)).json()).level, 2);
  assert.equal((await (await fetch(`${url}/api/runs/${first}`)).json()).level, 1);
  assert.match(await (await fetch(`${url}/?ghost=${r.id}&level=2`)).text(), /down 20th St, level 2"/);
  assert.equal((await fetch(`${url}/api/board/20th-9`)).status, 404);
});
test('bad runs are refused', async () => {
  assert.equal((await run('eve', 'Eve', { ...pace, time: 21 })).status, 422);
  assert.equal((await post('runs', '{')).status, 400);
  assert.equal((await post('runs', { hill: '20th', pid: 'x'.repeat(16), ghost: '!!' })).status, 400);
  assert.equal((await post('runs', { hill: 'mars', pid: 'x'.repeat(16), ghost: 'AA' })).status, 400);
});
test('only the rider can rename their run', async () => {
  assert.equal((await post(`runs/${first}/name`, { key: 'wrong', name: 'Hax' })).status, 403);
  assert.equal((await post(`runs/${first}/name`, { key, name: '</script><b>' })).status, 200);
});
test('challenge links carry the dare in the page, safely escaped', async () => {
  const h = await (await fetch(`${url}/?ghost=${first}`)).text();
  assert.match(h, /og:title" content="Beat \/scriptb&#39;s 0:5\d down 20th St"/);
  assert.match(h, /id="challenge">\{/);
  assert.equal(h.match(/<\/script>/g)?.length, 1);
  assert.equal((await fetch(`${url}/?ghost=gone`)).status, 200);
  for (const [old, now] of [
    ['/20th', '/'],
    ['/lombard', '/'],
    ['/20th?ghost=x&level=2', '/?ghost=x&level=2'],
  ]) {
    const r = await fetch(url + old, { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), now);
  }
});

type Msg = Record<string, any>;
function client(room: string, name: string) {
  const ws = new WebSocket(`${url.replace('http', 'ws')}/ws?room=${room}&name=${name}`),
    got: Msg[] = [];
  ws.on('message', (d) => got.push(JSON.parse(String(d))));
  ws.on('error', () => {});
  return {
    ws,
    got,
    send: (m: unknown) => ws.send(JSON.stringify(m)),
    wait: async (f: (m: Msg) => boolean) => {
      for (let i = 0; i < 300; i++) {
        const m = got.findLast(f);
        if (m) return m;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error('timed out: ' + JSON.stringify(got.slice(-3)));
    },
  };
}
test('a room starts together, relays riders, caps at 8, and reopens after the race', async () => {
  const c = Array.from({ length: 8 }, (_, i) => client('TESTR', `P${i}`));
  await Promise.all(c.map((x) => x.wait((m) => m.k === 'room' && m.players.length === 8)));
  assert.equal(new Set(c[0].got.at(-1)!.players.map((p: Msg) => p.color)).size, 8, 'eight colours');
  const extra = client('TESTR', 'Late');
  await extra.wait((m) => m.k === 'full');
  c[2].send({ k: 'level', level: 7 });
  c[2].send({ k: 'level', level: 3 });
  await c[0].wait((m) => m.k === 'room' && m.level === 3);
  c[3].send({ k: 'go' });
  const counts = await Promise.all(c.map((x) => x.wait((m) => m.k === 'count')));
  assert.deepEqual(counts.map((m) => m.lane).sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.ok(
    counts.every((m) => m.level === 3 && m.seed === counts[0].seed && Number.isInteger(m.seed)),
    'one level and one headline for everybody',
  );
  c[1].send({ k: 's', a: [1, 2, 3, 0, 0, 0, 0, 5] });
  c[1].send({ k: 's', a: [1, 'x'] });
  c[1].ws.send('junk');
  const me1 = c[1].got.findLast((m) => m.k === 'room')!.you;
  const p = await c[0].wait((m) => m.k === 'p' && m.p[me1]);
  assert.deepEqual(p.p[me1], [1, 2, 3, 0, 0, 0, 0, 5]);
  c[0].send({ k: 'fin', t: 42 });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(
    c[0].got.findLast((m) => m.k === 'room')!.players.find((q: Msg) => q.name === 'P0').fin,
    0,
    'cannot finish before enough time has passed',
  );
  for (const x of c.slice(1)) x.ws.close();
  c[0].send({ k: 'quit' });
  await c[0].wait((m) => m.k === 'room' && m.phase === 'lobby' && m.players.length === 1);
  c[0].ws.close();
});
