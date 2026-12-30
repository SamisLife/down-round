// Runs live in one SQLite file (built into Node). A leaderboard shows each rider's best.
import { revalued } from '../shared/money.ts';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';

export interface Row {
  id: string;
  name: string;
  ms: number;
}
export class Store {
  private db: DatabaseSync;
  constructor(dir: string | null) {
    if (dir) mkdirSync(dir, { recursive: true });
    // Named after the game's first title. Renaming it would orphan leaderboards that already exist.
    this.db = new DatabaseSync(dir ? `${dir}/hillbomb.db` : ':memory:');
    this.db
      .exec(`PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, hill TEXT NOT NULL, rider TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL, ms INTEGER NOT NULL, ghost BLOB NOT NULL, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS by_time ON runs (hill, ms); CREATE INDEX IF NOT EXISTS by_rider ON runs (hill, rider, ms);`);
    this.grow();
  }
  /** Databases from before a column existed get it now; the runs in them stay as they are. */
  private grow() {
    const has = this.db.prepare('PRAGMA table_info(runs)').all() as { name: string }[];
    if (!has.some((c) => c.name === 'worth')) this.db.exec('ALTER TABLE runs ADD COLUMN worth REAL');
    // Once: valuations from when a wild run went into the thousands of trillions, in today's money.
    const { user_version: v } = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (v >= 1) return;
    this.db.exec('BEGIN');
    const put = this.db.prepare('UPDATE runs SET worth = ? WHERE id = ?');
    for (const r of this.db.prepare('SELECT id, worth FROM runs WHERE worth > 1e10').all() as {
      id: string;
      worth: number;
    }[])
      put.run(revalued(r.worth), r.id);
    this.db.exec('PRAGMA user_version = 1; COMMIT');
  }
  private hash(s: string) {
    return createHash('sha256').update(s).digest('hex').slice(0, 24);
  }
  add(hill: string, pid: string, name: string, ms: number, ghost: Uint8Array, worth: number | null = null) {
    const id = randomBytes(6).toString('base64url'),
      key = randomBytes(9).toString('base64url'),
      rider = this.hash(pid);
    this.db
      .prepare('INSERT INTO runs (id, hill, rider, key, name, ms, ghost, at, worth) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id, hill, rider, this.hash(key), name, ms, ghost, Date.now(), worth);
    const best = (
      this.db.prepare('SELECT MIN(ms) AS m FROM runs WHERE hill=? AND rider=?').get(hill, rider) as { m: number }
    ).m;
    const rank =
      (
        this.db
          .prepare(
            'SELECT COUNT(*) AS n FROM (SELECT rider, MIN(ms) AS m FROM runs WHERE hill=? GROUP BY rider) WHERE m < ?',
          )
          .get(hill, best) as { n: number }
      ).n + 1;
    return { id, key, rank, best, total: this.riders(hill) };
  }
  riders(hill: string) {
    return (this.db.prepare('SELECT COUNT(DISTINCT rider) AS n FROM runs WHERE hill=?').get(hill) as { n: number }).n;
  }
  rename(id: string, key: string, name: string) {
    const r = this.db.prepare('SELECT rider, hill FROM runs WHERE id=? AND key=?').get(id, this.hash(key)) as
      { rider: string; hill: string } | undefined;
    if (!r) return false;
    this.db.prepare('UPDATE runs SET name=? WHERE hill=? AND rider=?').run(name, r.hill, r.rider);
    return true;
  }
  get(id: string) {
    return this.db.prepare('SELECT id, hill, name, ms, ghost, worth FROM runs WHERE id=?').get(id) as
      (Row & { hill: string; ghost: Uint8Array; worth: number | null }) | undefined;
  }
  /** Each rider's fastest run. (SQLite returns the row that holds the MIN.) */
  top(hill: string, n = 20) {
    return (
      this.db
        .prepare('SELECT id, name, MIN(ms) AS ms FROM runs WHERE hill=? GROUP BY rider ORDER BY ms, at LIMIT ?')
        .all(hill, n) as unknown as Row[]
    ).map((r) => ({ id: r.id, name: r.name, ms: r.ms }));
  }
  /** The next rider up from a given time: who to chase after you beat the pace bot. */
  next(hill: string, ms: number) {
    const r = this.db
      .prepare(
        'SELECT id, name, ms FROM (SELECT id, name, MIN(ms) AS ms FROM runs WHERE hill=? GROUP BY rider) WHERE ms < ? ORDER BY ms DESC LIMIT 1',
      )
      .get(hill, ms) as Row | undefined;
    return r ? { ...r } : null;
  }
  close() {
    this.db.close();
  }
}
