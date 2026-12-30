// One small Node server: the game files, the ghost/leaderboard API, pictures for shared links, and live rooms. Dependencies: ws, and sharp for the pictures.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompress, brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { WebSocketServer } from 'ws';
import { parseHill } from '../shared/hill.ts';
import { Track } from '../shared/track.ts';
import { decodeGhost, fromB64, toB64, VERSION } from '../shared/ghost.ts';
import { COURSE } from '../shared/physics.ts';
import { HILLS as NAMES, LEVELS, MODES, board, levelOf, modeOf, type HillId } from '../shared/course.ts';
import { clock as exact, money } from '../shared/money.ts';
import { checkRun, cleanName } from '../shared/validate.ts';
import { Cards } from './card.ts';
import { Store } from './db.ts';
import { Rooms } from './rooms.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url)),
  BOARDS = new Set<string>(LEVELS.flatMap((l) => MODES.map((m) => board(l, m))));
/** What a shared link says. */
const ABOUT: Record<HillId, { street: string; text: string; image: string }> = {
  '20th': {
    street: '20th St',
    text: 'Jump Reddit, Dropbox, Airbnb, Coinbase and a street full of Dashers, then ride through the Y Combinator office. One fall and you get the email. A fan-made parody. No install, no sign-up.',
    image: 'share-20th.jpg',
  },
};
/** New physics or a new layout gets a new leaderboard; runs from before stay stored under the old name. */
const course = (hill: string) => `${hill}.${COURSE}`;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.bin': 'application/octet-stream',
  '.ghost': 'application/octet-stream',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};
/** The valuation is for show and comes from the page. It has to be a sum that somebody could reach. */
const valued = (v: unknown) => (typeof v === 'number' && v >= 5e4 && v <= 1e16 ? v : null);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

export function start(o: { port?: number; data?: string | null; dist?: string; hurry?: boolean } = {}) {
  const dist = o.dist ?? join(ROOT, 'dist'),
    store = new Store(o.data === undefined ? (process.env.DATA_DIR ?? join(ROOT, 'data')) : o.data),
    rooms = new Rooms(o.hurry),
    cards = new Cards();
  const tracks: Record<string, Track> = Object.fromEntries(
    LEVELS.map((level) => {
      const b = readFileSync(join(ROOT, `public/data/${NAMES[0]}.bin`));
      return [
        board(level),
        new Track(parseHill(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer), {
          level,
          news: '',
          seed: 1,
        }),
      ];
    }),
  );
  // Files are held in memory: gzipped at once so the server is up immediately, then squeezed harder in the background.
  const files = new Map<string, { raw: Buffer; br?: Buffer; gz?: Buffer; type: string }>();
  const walk = (dir: string, base = '') => {
    for (const n of readdirSync(dir)) {
      const f = join(dir, n);
      if (statSync(f).isDirectory()) walk(f, `${base}/${n}`);
      else {
        const type = TYPES[extname(n)] ?? 'application/octet-stream',
          raw = readFileSync(f),
          z = /\.(html|js|css|bin|svg|webmanifest)$/.test(n);
        const f2: { raw: Buffer; br?: Buffer; gz?: Buffer; type: string } = {
          raw,
          type,
          gz: z ? gzipSync(raw) : undefined,
        };
        files.set(`${base}/${n}`, f2);
        if (z)
          brotliCompress(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }, (e, out) => {
            if (!e) f2.br = out;
          });
      }
    }
  };
  if (existsSync(dist)) walk(dist);
  const buckets = new Map<string, { n: number; at: number }>();
  const ip = (q: IncomingMessage) =>
    (process.env.TRUST_PROXY
      ? String(q.headers['x-forwarded-for'] ?? '')
          .split(',')
          .at(-1)
          ?.trim()
      : '') ||
    q.socket.remoteAddress ||
    '?';
  const limited = (k: string, max: number) => {
    const now = Date.now(),
      e = buckets.get(k);
    if (!e || now - e.at > 60_000) {
      if (buckets.size > 20_000) buckets.clear();
      buckets.set(k, { n: 1, at: now });
      return false;
    }
    return ++e.n > max;
  };

  const json = (r: ServerResponse, code: number, v: unknown, cache = 'no-store') => {
    const s = JSON.stringify(v);
    r.writeHead(code, {
      'Content-Type': 'application/json',
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff',
    }).end(s);
  };
  const body = (q: IncomingMessage) =>
    new Promise<Record<string, unknown>>((ok, no) => {
      let n = 0;
      const c: Buffer[] = [];
      q.on('data', (d: Buffer) => {
        n += d.length;
        if (n > 80_000) {
          no(new Error('too big'));
          q.destroy();
        } else c.push(d);
      });
      q.on('end', () => {
        try {
          const v = JSON.parse(Buffer.concat(c).toString());
          if (!v || typeof v !== 'object') throw 0;
          ok(v);
        } catch {
          no(new Error('bad json'));
        }
      });
      q.on('error', no);
    });
  const run = (id: string) => {
    const r = store.get(id);
    return r
      ? {
          id: r.id,
          name: r.name,
          ms: r.ms,
          level: levelOf(r.hill.split('.')[0]),
          mode: modeOf(r.hill.split('.')[0]),
          ghost: toB64(new Uint8Array(r.ghost)),
        }
      : null;
  };
  /** What the picture of a challenge shows. */
  const dare = (id: string) => {
    const r = store.get(id);
    return r
      ? {
          name: r.name,
          time: decodeGhost(new Uint8Array(r.ghost)).time,
          worth: r.worth,
          level: levelOf(r.hill.split('.')[0]),
          mode: modeOf(r.hill.split('.')[0]),
        }
      : null;
  };
  /** /card/ID.jpg. Without the ride, or if it cannot be drawn, the picture of the game itself. */
  async function card(q: IncomingMessage, r: ServerResponse, id: string) {
    try {
      const d = dare(id);
      if (!d || limited('card' + ip(q), 60)) throw null;
      const pic = await cards.get(d);
      r.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Content-Length': pic.length,
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      }).end(q.method === 'HEAD' ? undefined : pic);
    } catch (e) {
      if (e) console.error('No picture for a challenge:', e);
      r.writeHead(302, { Location: `/${ABOUT[NAMES[0]].image}`, 'Cache-Control': 'no-store' }).end();
    }
  }

  async function api(q: IncomingMessage, r: ServerResponse, u: URL) {
    const p = u.pathname.split('/').slice(2);
    if (q.method === 'GET' && p[0] === 'board' && BOARDS.has(p[1])) {
      const ms = Number(u.searchParams.get('ms')),
        h = course(p[1]);
      return json(r, 200, { top: store.top(h), riders: store.riders(h), next: ms > 0 ? store.next(h, ms) : null });
    }
    if (q.method === 'GET' && p[0] === 'runs' && p[1]) {
      const g = run(p[1]);
      return g ? json(r, 200, g) : json(r, 404, { error: 'That ghost no longer exists.' });
    }
    if (q.method === 'POST' && p[0] === 'runs' && !p[1]) {
      if (limited('run' + ip(q), 30)) return json(r, 429, { error: 'Too many runs in a minute. Try again shortly.' });
      const m = await body(q);
      if (
        !BOARDS.has(String(m.hill)) ||
        typeof m.ghost !== 'string' ||
        typeof m.pid !== 'string' ||
        m.pid.length < 12 ||
        m.pid.length > 80
      )
        return json(r, 400, { error: 'Missing fields.' });
      let bytes: Uint8Array, g;
      try {
        bytes = fromB64(m.ghost);
        g = decodeGhost(bytes);
      } catch {
        return json(r, 400, { error: 'Unreadable ghost.' });
      }
      if (bytes[0] !== VERSION)
        return json(r, 409, { error: 'The course has changed since this page was opened. Reload to post times.' });
      const bad = checkRun(tracks[board(levelOf(String(m.hill)))], g);
      if (bad) return json(r, 422, { error: `Run rejected: ${bad}.` });
      return json(
        r,
        201,
        store.add(course(String(m.hill)), m.pid, cleanName(m.name), Math.round(g.time * 1000), bytes, valued(m.worth)),
      );
    }
    if (q.method === 'POST' && p[0] === 'runs' && p[2] === 'name') {
      if (limited('name' + ip(q), 40)) return json(r, 429, { error: 'Slow down.' });
      const m = await body(q);
      return store.rename(p[1], String(m.key ?? ''), cleanName(m.name))
        ? json(r, 200, { name: cleanName(m.name) })
        : json(r, 403, { error: 'Not your run.' });
    }
    if (p[0] === 'health') return json(r, 200, { ok: true, rooms: rooms.size });
    return json(r, 404, { error: 'Not found.' });
  }
  function page(q: IncomingMessage, r: ServerResponse, u: URL) {
    const hill = NAMES[0],
      { street, text, image } = ABOUT[hill];
    const f = files.get('/index.html');
    if (!f) {
      r.writeHead(503).end('Run "npm run build" first.');
      return;
    }
    // Challenge links carry the ghost in the page itself, so the race is ready without a second request.
    const id = u.searchParams.get('ghost'),
      g = id ? run(id) : null,
      room = u.searchParams.get('room'),
      host = room ? rooms.host(room.toUpperCase()) : null;
    const origin =
      process.env.PUBLIC_URL ??
      `${process.env.TRUST_PROXY && q.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${/^[\w.:[\]-]+$/.test(q.headers.host ?? '') ? q.headers.host : 'localhost'}`;
    const title = g
      ? `Beat ${g.name}'s ${clock(g.ms)} down ${street}${g.level > 1 ? `, level ${g.level}` : ''}${g.mode === 'medium' ? '' : `, on ${g.mode === 'hard' ? 'Hard' : 'Easy'}`}`
      : room
        ? host
          ? `${host} wants to race you down ${street}`
          : `Race me down ${street}, live`
        : `Down Round: ${street}`;
    // The name is in the address of the picture: apps remember pictures, and a rider may still change their name.
    const d = g ? dare(g.id) : null,
      pic = g ? `card/${g.id}.jpg?${new URLSearchParams({ by: g.name })}` : image,
      about = d
        ? `${exact(d.time)}${d.worth ? `, at a valuation of ${money(d.worth)}` : ''}. Race ${d.name}'s ghost in your browser. No install, no sign-up. A fan-made parody.`
        : text;
    const meta = `<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(about)}"><meta property="og:type" content="website"><meta property="og:image" content="${esc(`${origin}/${pic}`)}"><meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(d ? `${title}: ${exact(d.time)}${d.worth ? ` and ${money(d.worth)}` : ''}` : title)}"><meta name="twitter:card" content="summary_large_image"><meta name="description" content="${esc(about)}">`;
    const html = f.raw
      .toString()
      .replace(
        '<!--META-->',
        () =>
          meta +
          (g
            ? `<script type="application/json" id="challenge">${JSON.stringify(g).replaceAll('<', '\\u003c')}</script>`
            : ''),
      );
    const br = /\bbr\b/.test(String(q.headers['accept-encoding'])),
      out = br ? brotliCompressSync(html, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }) : Buffer.from(html);
    r.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      Vary: 'Accept-Encoding',
      'X-Content-Type-Options': 'nosniff',
      ...(br ? { 'Content-Encoding': 'br' } : {}),
    }).end(out);
  }
  const server = createServer((q, r) => {
    let u: URL;
    try {
      u = new URL(q.url ?? '/', 'http://x');
    } catch {
      r.writeHead(400).end();
      return;
    }
    if (u.pathname.startsWith('/api/')) {
      api(q, r, u).catch((e) => {
        if (!r.headersSent)
          json(r, e?.message === 'bad json' || e?.message === 'too big' ? 400 : 500, { error: 'Request failed.' });
      });
      return;
    }
    if (q.method !== 'GET' && q.method !== 'HEAD') {
      r.writeHead(405).end();
      return;
    }
    const of = /^\/card\/([\w-]{1,16})\.jpg$/.exec(u.pathname);
    if (of) return void card(q, r, of[1]);
    const f = files.get(u.pathname);
    if (f && u.pathname !== '/index.html') {
      const ae = String(q.headers['accept-encoding']),
        part = f.type === 'video/mp4' && /^bytes=(\d+)-(\d*)$/.exec(String(q.headers.range)), // Safari plays nothing without this
        enc = f.br && /\bbr\b/.test(ae) ? 'br' : f.gz && /gzip/.test(ae) ? 'gzip' : '';
      if (part) {
        const a = Number(part[1]),
          b = Math.min(f.raw.length - 1, part[2] ? Number(part[2]) : Infinity);
        if (a > b) return void r.writeHead(416, { 'Content-Range': `bytes */${f.raw.length}` }).end();
        r.writeHead(206, {
          'Content-Type': f.type,
          'Content-Range': `bytes ${a}-${b}/${f.raw.length}`,
          'Content-Length': b - a + 1,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'public, max-age=3600',
        }).end(f.raw.subarray(a, b + 1));
        return;
      }
      r.writeHead(200, {
        'Content-Type': f.type,
        'Cache-Control': u.pathname.startsWith('/assets/')
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600',
        Vary: 'Accept-Encoding',
        'X-Content-Type-Options': 'nosniff',
        ...(enc ? { 'Content-Encoding': enc } : {}),
      }).end(enc === 'br' ? f.br : enc ? f.gz : f.raw);
      return;
    }
    if (u.pathname === '/') return page(q, r, u);
    r.writeHead(302, { Location: `/${u.search}` }).end(); // old addresses had the street in them: keep their ghost or room
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  server.on('upgrade', (q, sock, head) => {
    let u: URL;
    try {
      u = new URL(q.url ?? '/', 'http://x');
    } catch {
      sock.destroy();
      return;
    }
    const code = u.searchParams.get('room') ?? '';
    if (u.pathname !== '/ws' || !/^[A-Z]{4,6}$/.test(code) || limited('ws' + ip(q), 60)) {
      sock.destroy();
      return;
    }
    wss.handleUpgrade(q, sock, head, (ws) =>
      rooms.join(
        code,
        ws,
        u.searchParams.get('name') ?? '',
        u.searchParams.get('seat') ?? '',
        u.searchParams.has('gold'),
      ),
    );
  });
  return new Promise<{ port: number; close: () => Promise<void> }>((ok) =>
    server.listen(o.port ?? Number(process.env.PORT ?? 8787), () => {
      const a = server.address();
      ok({
        port: typeof a === 'object' && a ? a.port : 0,
        close: () =>
          new Promise((d) => {
            rooms.close();
            wss.close();
            server.closeAllConnections();
            server.close(() => {
              store.close();
              d();
            });
          }),
      });
    }),
  );
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await start();
  console.log(`Down Round on http://localhost:${s.port}`);
  for (const g of ['SIGINT', 'SIGTERM'] as const)
    process.on(g, () => {
      setTimeout(() => process.exit(0), 1500).unref();
      void s.close().then(() => process.exit(0));
    });
}
