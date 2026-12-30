import { revalued } from '../shared/money.ts';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import WebSocket from 'ws';
import { start } from '../server/index.ts';
import { Store } from '../server/db.ts';
import { encodeGhost, toB64, type Ghost } from '../shared/ghost.ts';
import { ride, track } from './helpers.ts';
import { Track } from '../shared/track.ts';
import { LEVELS } from '../shared/course.ts';
import { LEVEL_WITH, Splits, arrival, fallCost, pay, points, slot } from '../shared/match.ts';
import { Sim } from '../shared/physics.ts';
import { drive } from '../shared/bot.ts';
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

test('a challenge link has its own picture, with the time and the valuation', async () => {
  const sent = async (worth: unknown, name = 'Zoë & Co') =>
      (
        await (
          await post('runs', {
            hill: '20th',
            pid: 'dana'.padEnd(16, '0'),
            name,
            ghost: toB64(encodeGhost(slow)),
            worth,
          })
        ).json()
      ).id as string,
    seen = async (id: string) => {
      const h = await (await fetch(`${url}/?ghost=${id}`)).text(),
        of = (p: string) =>
          (new RegExp(`property="og:${p}" content="([^"]*)"`).exec(h)?.[1] ?? '').replace(/&#(\d+);/g, (_, n) =>
            String.fromCharCode(n),
          );
      return { image: of('image'), about: of('description') };
    };
  const id = await sent(2.5e9),
    a = await seen(id);
  assert.equal(a.image, `${url}/card/${id}.jpg?by=Zo%C3%AB+%26+Co`);
  assert.match(a.about, /^0:5\d\.\d\d, at a valuation of \$2\.5B\. Race Zoë & Co's ghost/);
  const r = await fetch(a.image),
    pic = Buffer.from(await r.arrayBuffer());
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.ok(pic.length < 300_000, 'WhatsApp shows nothing bigger');
  const { default: sharp } = await import('sharp'),
    m = await sharp(pic).metadata();
  assert.deepEqual([m.width, m.height], [1200, 630]);
  const plain = Buffer.from(await (await fetch((await seen(await sent('lots', '小明'))).image)).arrayBuffer());
  assert.ok(plain.length > 10_000 && !plain.equals(pic), 'no valuation, and a name without letters for it');
  for (const bad of [-1, 1e30, null, Infinity])
    assert.doesNotMatch((await seen(await sent(bad))).about, /valuation/, String(bad));
  const gone = await fetch(`${url}/card/gone.jpg`, { redirect: 'manual' });
  assert.equal(gone.status, 302);
  assert.equal(gone.headers.get('location'), '/share-20th.jpg');
});
test('a database from before valuations keeps its runs', () => {
  const old = mkdtempSync(join(tmpdir(), 'dr-old-')),
    db = new DatabaseSync(join(old, 'hillbomb.db'));
  db.exec(`CREATE TABLE runs (id TEXT PRIMARY KEY, hill TEXT NOT NULL, rider TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL, ms INTEGER NOT NULL, ghost BLOB NOT NULL, at INTEGER NOT NULL);
    INSERT INTO runs VALUES ('abc', '20th.2', 'r', 'k', 'Early', 47510, x'00', 1);
    ALTER TABLE runs ADD COLUMN worth REAL;
    INSERT INTO runs VALUES ('wild', '20th.2', 'w', 'k', 'Wild', 47510, x'00', 1, 1.4784e16), ('mild', '20th.2', 'm', 'k', 'Mild', 47510, x'00', 1, 2.5e9)`);
  db.close();
  for (let i = 0; i < 2; i++) {
    const w = new Store(old);
    assert.equal(w.get('abc')?.name, 'Early');
    assert.equal(w.get('abc')?.worth, null);
    assert.ok(Math.abs(w.get('wild')!.worth! / revalued(1.4784e16) - 1) < 1e-9, 'once, not every time it opens');
    assert.equal(w.get('mild')?.worth, 2.5e9);
    const { id } = w.add('20th.2', 'p', 'New', 50000, new Uint8Array(1), 3e6);
    assert.equal(w.get(id)?.worth, 3e6);
    w.close();
  }
  rmSync(old, { recursive: true });
});

type Msg = Record<string, any>;
function client(room: string, name: string, at = url, seat = '') {
  const ws = new WebSocket(`${at.replace('http', 'ws')}/ws?room=${room}&name=${name}&seat=${seat}`),
    got: Msg[] = [];
  ws.on('message', (d) => got.push(JSON.parse(String(d))));
  ws.on('error', () => {});
  const wait = async (f: (m: Msg) => boolean) => {
    for (let i = 0; i < 300; i++) {
      const m = got.findLast(f);
      if (m) return m;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error('timed out: ' + JSON.stringify(got.slice(-3)));
  };
  return {
    ws,
    got,
    wait,
    send: (m: unknown) => ws.send(JSON.stringify(m)),
    /** Waits until the room as it is now looks like this. */
    room: (f: (m: Msg) => boolean) => wait((m) => m === got.findLast((q) => q.k === 'room') && f(m)),
    of: (n: string) => got.findLast((m) => m.k === 'room')!.players.find((p: Msg) => p.name === n) as Msg,
  };
}
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('a room starts together, relays riders, and has eight seats', async () => {
  const c: ReturnType<typeof client>[] = [];
  for (let i = 0; i < 8; i++) {
    c.push(client('TESTR', `P${i}`));
    await c[i].wait((m) => m.k === 'room');
  }
  const all = await c[0].room((m) => m.players.length === 8);
  assert.equal(new Set(all.players.map((p: Msg) => p.color)).size, 8, 'eight colours');
  await client('TESTR', 'Late').wait((m) => m.k === 'full');
  assert.match(await (await fetch(`${url}/?room=TESTR`)).text(), /og:title" content="P0 wants to race you down/);
  c[3].send({ k: 'go' });
  await nap(60);
  assert.equal(c[3].got.findLast((m) => m.k === 'room')!.phase, 'lobby', 'only the host starts');
  c[0].send({ k: 'go' });
  const counts = await Promise.all(c.map((x) => x.wait((m) => m.k === 'count')));
  assert.deepEqual(counts.map((m) => m.lane).sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.ok(
    counts.every((m) => m.level === 1 && m.of === 8 && m.seed === counts[0].seed && Number.isInteger(m.seed)),
    'one level and one headline for everybody',
  );
  c[1].send({ k: 's', a: [1, 2, 3, 0, 0, 0, 0, 5] });
  c[1].send({ k: 's', a: [1, 'x'] });
  c[1].ws.send('junk');
  // Investors ride along with the news, and a push reaches the one who is pushed, if the two can be touching.
  c[2].send({ k: 's', a: [1, 4, 3, 0, 0, 0, 0, 5], b: [0, 1, 2, 0, 0, 0, 9, 2] });
  c[3].send({ k: 's', a: [1, 90, 3, 0, 0, 0, 0, 5], b: [0, 'x'] });
  const id = (i: number) => c[i].got.findLast((m) => m.k === 'room')!.you as number;
  const news = await c[0].wait((m) => m.k === 'p' && m.p[id(2)] && m.p[id(3)] && m.p[id(1)]);
  assert.deepEqual(news.b, { [id(2)]: [0, 1, 2, 0, 0, 0, 9, 2] });
  c[3].send({ k: 'push', to: id(2), a: [0, 2, 3, 1] }); // far away
  c[1].send({ k: 'push', to: id(2), a: [0, 2, 3] });
  c[1].send({ k: 'push', to: id(2), a: [0, 2, 3, 1] });
  c[1].send({ k: 'push', to: id(2), a: [0, 9, 9, 1] }); // too soon after the last one
  await c[2].wait((m) => m.k === 'push');
  await nap(40);
  assert.deepEqual(
    c[2].got.filter((m) => m.k === 'push'),
    [{ k: 'push', from: id(1), a: [0, 2, 3, 1] }],
  );
  const me1 = c[1].got.findLast((m) => m.k === 'room')!.you;
  const p = await c[0].wait((m) => m.k === 'p' && m.p[me1]);
  assert.deepEqual(p.p[me1], [1, 2, 3, 0, 0, 0, 0, 5]);
  c[0].send({ k: 'fin', t: 42, p: 9000, f: 0 });
  await nap(80);
  assert.equal(c[0].of('P0').fin, 0, 'cannot finish before enough time has passed');
  for (const x of c.slice(1)) x.ws.close(4000);
  c[0].send({ k: 'quit' });
  await c[0].room((m) => m.phase === 'lobby' && m.players.length === 1);
  c[0].ws.close(4000);
});
test('a match: five levels, one valuation, a winner, and a rematch', async () => {
  const quick = await start({ port: 0, data: null, dist: dir, hurry: true }),
    at = `http://localhost:${quick.port}`,
    a = client('MATCH', 'Sami', at, 'a'.repeat(24));
  await a.wait((m) => m.k === 'room');
  let b = client('MATCH', 'Maya', at, 'b'.repeat(24));
  await b.room((m) => m.players.length === 2);
  a.send({ k: 'go' });
  let sami = 0,
    maya = 0;
  for (const level of LEVELS) {
    for (const x of [a, b]) {
      const c = await x.wait((m) => m.k === 'count' && m.level === level);
      assert.equal(c.base, x === a ? sami : maya, 'you come in with what you had');
    }
    await b.room((m) => m.phase === 'race' && m.level === level);
    a.send({ k: 'fin', t: 47, p: 3000, f: 0 });
    await b.room(() => b.of('Sami').fin === 47);
    a.send({ k: 'ready' });
    await nap(20);
    assert.equal(a.got.findLast((m) => m.k === 'room')!.phase, 'race', 'nobody goes on without the others');
    if (level === 2) {
      // The line drops in the middle of a ride: the seat and the money are still there.
      b.ws.terminate();
      await a.room(() => a.of('Maya').away);
      b = client('MATCH', 'Maya', at, 'b'.repeat(24));
      await b.room((m) => m.players.length === 2 && b.of('Maya').racing);
      assert.equal(b.of('Maya').base, maya);
    }
    b.send({ k: 'fin', t: 55, p: 2000, f: 2 });
    const last = level === LEVELS.at(-1);
    await b.room((m) => m.phase === (last ? 'final' : 'break'));
    sami += points(3000, 0, level);
    maya += points(2000, 8, level);
    assert.deepEqual([b.of('Sami').total, b.of('Maya').total], [sami, maya]);
    assert.equal(b.of('Maya').falls, 2);
    if (!last) b.send({ k: 'ready' });
  }
  assert.deepEqual([a.of('Sami').wins, a.of('Maya').wins], [1, 0]);
  assert.equal(points(3000, 0, 5), 2 * points(3000, 0, 1), 'the IPO counts double');
  assert.ok(Number.isInteger(a.got.findLast((m) => m.k === 'room')!.seed), 'whoever looks on sees the same street');
  b.send({ k: 'ready' });
  a.got.length = 0;
  a.send({ k: 'ready' });
  assert.equal((await a.wait((m) => m.k === 'count' && m.level === 1)).base, 0, 'a rematch starts from nothing');
  assert.equal((await a.room((m) => m.phase === 'race')).players[0].wins, 1, 'and remembers who won');
  // Somebody who comes in half-way rides from the next level, level with whoever is last.
  const late = client('MATCH', 'Kim', at);
  await late.room((m) => m.players.length === 3);
  assert.equal(late.of('Kim').racing, false);
  a.send({ k: 'fin', t: 50, p: 1000, f: 0 });
  b.send({ k: 'quit' });
  const end = await late.room((m) => m.phase === 'break');
  assert.ok(end.next > 10_000 && end.next < 20_000, 'the next level does not wait for ever');
  assert.equal(late.of('Maya').out, true);
  await quick.close();
});
test('getting there first and fast pays more', () => {
  assert.equal(pay(15, 0), 1);
  assert.equal(pay(15, LEVEL_WITH), 1, 'side by side is not late');
  assert.ok(pay(18, 0) > pay(15, 0) && pay(15, 0) > pay(10, 0));
  assert.ok(pay(15, 2) < 1 && pay(15, 6) < pay(15, 2));
  assert.equal(pay(15, 11), pay(15, 60), 'and never less than half for being late');
  assert.equal(arrival(null), 0);
  assert.ok(arrival(0) > arrival(0.1) && arrival(0.1) > arrival(5) && arrival(5) > arrival(20));
  assert.equal(arrival(50), 0);
  const c = new Splits(60);
  c.add(70, 2);
  c.add(68, 2.5); // rolling back changes nothing
  c.add(90, 4);
  assert.ok(Math.abs(c.when(65)! - 1) < 0.01 && Math.abs(c.when(80)! - 3) < 0.01);
  assert.equal(c.when(91), null);
  // The same ride, alone in front and six seconds late.
  const ride = (behind: number, match = true) => {
    const s = new Sim(track());
    s.match = match;
    s.behind = behind;
    while (!s.finished && s.t < 90) s.step(drive(s));
    return s;
  };
  const first = ride(0),
    late = ride(6),
    alone = ride(6, false);
  assert.equal(first.finished, late.finished, 'the ride itself is the same');
  assert.ok(late.score < first.score * 0.8 && late.score > first.score * 0.6, `${late.score} of ${first.score}`);
  assert.equal(alone.score, ride(0, false).score, 'a ride alone pays what it always did');
});
test('falling in a match costs money and about three seconds, and the ride goes on', () => {
  const road = track(),
    s = new Sim(road);
  s.match = true;
  while (s.loc.s < road.start + 200) s.step(drive(s));
  const before = s.score;
  (s as unknown as { wipeout: (w: string) => void }).wipeout('car');
  assert.equal(s.lost, fallCost(before));
  assert.equal(s.score, before - s.lost);
  const t0 = s.t;
  while (s.crash > 0) s.step(drive(s));
  assert.ok(s.t - t0 > 1.8 && s.t - t0 < 2.6, `${s.t - t0} s`);
  while (!s.finished && s.t < 90) s.step(drive(s));
  assert.ok(s.finished > 0 && s.finished < 65);
  assert.ok(fallCost(0) === 0 && fallCost(300) === 300 && fallCost(1000) === 400 && fallCost(5000) === 1000);
  for (const n of [1, 2, 5, 8]) for (let i = 0; i < n; i++) assert.ok(Math.abs(slot(i, n)) <= 4.01);
});
