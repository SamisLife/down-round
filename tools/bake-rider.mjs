// Dresses and simplifies the CC0 MakeHuman body into the rider and the people on the pavement: public/art/people.bin
import { readFile, writeFile } from 'node:fs/promises';
import { brotliCompressSync } from 'node:zlib';
const D = new URL('../data/art/body/', import.meta.url),
  txt = (f) => readFile(new URL(f, D), 'utf8');
const [obj, skel, wts] = [
  await txt('base.obj'),
  JSON.parse(await txt('default.mhskel')),
  JSON.parse(await txt('default_weights.mhw')).weights,
];
const V0 = [],
  VT = [],
  F = [];
let grp = '';
for (const l of obj.split('\n')) {
  const p = l.trim().split(/\s+/);
  if (p[0] === 'v') V0.push(p.slice(1, 4).map(Number));
  else if (p[0] === 'vt') VT.push([+p[1], +p[2]]);
  else if (p[0] === 'g') grp = p[1];
  else if (p[0] === 'f' && grp === 'body') F.push(p.slice(1).map((c) => c.split('/').map((n) => +n - 1)));
}
const target = async (f) =>
  (await txt(f))
    .split('\n')
    .filter((l) => l && l[0] !== '#')
    .map((l) => l.split(/\s+/).map(Number));
const [mA, mB, fA, fB] = await Promise.all(
  ['male', 'female'].flatMap((g) => [
    target(`caucasian-${g}-young.target`),
    target(`universal-${g}-young-averagemuscle-averageweight.target`),
  ]),
);
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
  sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len = (a) => Math.hypot(...a),
  norm = (a) => {
    const l = len(a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };
const BONES = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'armL',
  'foreL',
  'handL',
  'thighL',
  'shinL',
  'footL',
  'armR',
  'foreR',
  'handR',
  'thighR',
  'shinR',
  'footR',
];
const owner = (b) => {
  const s = b.endsWith('.R') ? 'R' : 'L',
    n = b.replace(/\.[LR]$/, '');
  if (/^(root|pelvis)/.test(n)) return 'hips';
  if (/^spine0[45]/.test(n)) return 'spine';
  if (/^(spine|breast|clavicle|shoulder)/.test(n)) return 'chest';
  if (/^neck0[12]/.test(n)) return 'neck';
  if (/^upperarm/.test(n)) return 'arm' + s;
  if (/^lowerarm/.test(n)) return 'fore' + s;
  if (/^(wrist|finger|metacarpal)/.test(n)) return 'hand' + s;
  if (/^upperleg/.test(n)) return 'thigh' + s;
  if (/^lowerleg/.test(n)) return 'shin' + s;
  if (/^(foot|toe)/.test(n)) return 'foot' + s;
  return 'head';
};
const rot = (v, k, a) => {
  const c = Math.cos(a),
    s = Math.sin(a),
    q = cross(k, v),
    d = dot(k, v) * (1 - c);
  return [v[0] * c + q[0] * s + k[0] * d, v[1] * c + q[1] * s + k[1] * d, v[2] * c + q[2] * s + k[2] * d];
};

function body(female, height) {
  const V = V0.map((v) => [...v]);
  for (const t of female ? [fA, fB] : [mA, mB]) for (const [i, x, y, z] of t) V[i] = add(V[i], [x, y, z]);
  let lo = 1e9,
    hi = -1e9;
  for (const f of F)
    for (const [v] of f) {
      lo = Math.min(lo, V[v][1]);
      hi = Math.max(hi, V[v][1]);
    }
  const k = height / (hi - lo);
  for (let i = 0; i < V.length; i++) {
    const [x, y, z] = V[i];
    V[i] = [z * k, (y - lo) * k, -x * k];
  } // forward is +x, the right hand is +z
  const J = (n) => {
      const l = skel.joints[n];
      return l.reduce((a, i) => add(a, V[i], 1 / l.length), [0, 0, 0]);
    },
    head = (b) => J(skel.bones[b].head),
    tail = (b) => J(skel.bones[b].tail);
  // Fingers close round a handlebar; done here once, so the game needs one hand bone.
  const G = new Map();
  for (const s of ['L', 'R']) {
    const across = norm(sub(head(`finger5-1.${s}`), head(`finger2-1.${s}`)));
    for (let f = 1; f <= 5; f++) {
      let chain = [];
      for (let q = 1; q <= 3; q++) {
        const b = `finger${f}-${q}.${s}`,
          a = f === 1 ? [0.1, 0.35, 0.45][q - 1] : [1.05, 1.25, 0.7][q - 1],
          ax = f === 1 ? norm(sub(tail(`finger1-3.${s}`), head(`finger1-1.${s}`))) : across;
        chain = [
          ...chain,
          [head(b), f === 1 ? norm(cross(ax, across)) : ax, a * (s === 'L' ? 1 : -1) * (f === 1 ? 1 : 1)],
        ];
        G.set(b, chain);
      }
    }
  }
  const curl = (p, b) => {
    const c = G.get(b);
    if (!c) return p;
    for (let i = c.length - 1; i >= 0; i--) p = add(rot(sub(p, c[i][0]), c[i][1], c[i][2]), c[i][0]);
    return p;
  };
  const w = V.map(() => ({})),
    fw = V.map(() => []);
  for (const [b, l] of Object.entries(wts)) {
    const o = owner(b);
    for (const [i, x] of l) {
      w[i][o] = (w[i][o] ?? 0) + x;
      if (/^finger/.test(b)) fw[i].push([b, x]);
    }
  }
  const P = V.map((v, i) => {
    let r = 0,
      o = [0, 0, 0];
    for (const [b, x] of fw[i]) {
      o = add(o, curl(v, b), x);
      r += x;
    }
    return add(o, v, 1 - Math.min(1, r));
  });
  const joints = {
    hips: J(skel.bones.root.head),
    spine: head('spine05'),
    chest: head('spine03'),
    neck: head('neck01'),
    head: head('head'),
    top: [0, height, 0],
  };
  for (const s of ['L', 'R'])
    Object.assign(joints, {
      ['arm' + s]: head(`upperarm01.${s}`),
      ['fore' + s]: head(`lowerarm01.${s}`),
      ['hand' + s]: head(`wrist.${s}`),
      ['knuckle' + s]: head(`finger3-1.${s}`),
      ['palm' + s]: norm(
        cross(sub(head(`finger2-1.${s}`), head(`wrist.${s}`)), sub(head(`finger5-1.${s}`), head(`wrist.${s}`))),
      ).map((v) => v * (s === 'L' ? 1 : -1)),
      ['thigh' + s]: head(`upperleg01.${s}`),
      ['shin' + s]: head(`lowerleg01.${s}`),
      ['foot' + s]: head(`foot.${s}`),
      ['toe' + s]: tail(`toe2-1.${s}`),
    });
  return { P, w, joints };
}
const noise = (x, y, z) =>
  Math.sin(x * 1.7 + Math.sin(y * 1.3) * 1.5) *
  Math.sin(y * 2.1 + Math.sin(z * 1.9) * 1.2) *
  Math.cos(z * 1.6 + x * 0.7);
// Regions: 0 skin, 1 shirt, 2 jeans, 3 shoe, 4 sole, 5 hair, 6 belt
function dress({ P, w, joints: J }, female) {
  const used = new Set(F.flat().map((c) => c[0])),
    nb = new Map();
  for (const v of used) nb.set(v, new Set());
  for (const f of F)
    f.forEach((c, i) => {
      const n = f[(i + 1) % f.length][0];
      nb.get(c[0]).add(n);
      nb.get(n).add(c[0]);
    });
  const dom = (i) => Object.entries(w[i]).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'hips',
    along = (p, a, b) => {
      const d = sub(b, a);
      return dot(sub(p, a), d) / dot(d, d);
    },
    waist = J.hips[1] + 0.045,
    reg = Array(P.length).fill(-1);
  for (const i of used) {
    const p = P[i],
      b = dom(i),
      s = b.at(-1);
    let r = 0;
    if (/arm/.test(b)) r = along(p, J['arm' + s], J['fore' + s]) < 0.6 ? 1 : 0;
    else if (b === 'chest') r = 1;
    else if (/^(spine|hips|thigh)/.test(b)) r = p[1] > waist - 0.05 ? 1 : 2;
    else if (/shin/.test(b)) r = p[1] > J['foot' + s][1] + 0.035 ? 2 : 3;
    else if (/foot/.test(b)) r = 3;
    else if (b === 'neck') r = p[1] < J.neck[1] - 0.005 && Math.hypot(p[0] - J.neck[0], p[2]) > 0.068 ? 1 : 0;
    else if (b === 'head')
      r =
        (p[0] < J.head[0] - 0.035 && p[1] > J.head[1] + 0.005) ||
        (p[1] > J.head[1] + 0.085 && p[0] < J.head[0] + 0.055 - Math.max(0, 0.16 - (p[1] - J.head[1])) * 0.5)
          ? 5
          : 0;
    if (b === 'chest' && p[1] > J.neck[1] + 0.012) r = 0;
    reg[i] = r;
  }
  // Edges between garments follow the body mesh in zigzags; even them out into clean hems.
  const faceReg = F.map((f) => {
      const c = {};
      for (const [i] of f) c[reg[i]] = (c[reg[i]] ?? 0) + 1;
      return +Object.entries(c).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
    }),
    at = new Map();
  F.forEach((f, k) => f.forEach(([i]) => (at.get(i) ?? at.set(i, new Set()).get(i)).add(faceReg[k])));
  const edge = new Set([...at].filter(([, r]) => r.size > 1 && !r.has(5)).map(([i]) => i)),
    hems = (Q) => {
      for (let t = 0; t < 24; t++) {
        const o = new Map();
        for (const i of edge) {
          const l = [...nb.get(i)].filter((j) => edge.has(j));
          if (l.length < 2) continue;
          let m = [0, 0, 0];
          for (const j of l) m = add(m, Q[j], 1 / l.length);
          o.set(i, add(Q[i], sub(m, Q[i]), 0.5));
        }
        for (const [i, v] of o) Q[i] = v;
      }
    };
  const normals = (Q) => {
    const n = Q.map(() => [0, 0, 0]);
    for (const f of F) {
      const a = Q[f[0][0]],
        c = cross(sub(Q[f[1][0]], a), sub(Q[f[2][0]], a)),
        d = f[3] ? cross(sub(Q[f[2][0]], a), sub(Q[f[3][0]], a)) : [0, 0, 0];
      for (const q of f) n[q[0]] = add(add(n[q[0]], c), d);
    }
    return n.map(norm);
  };
  const relax = (Q, set, it, k = 0.5) => {
    for (let t = 0; t < it; t++) {
      const o = new Map();
      for (const i of set) {
        let m = [0, 0, 0];
        const l = nb.get(i);
        for (const j of l) m = add(m, Q[j], 1 / l.size);
        o.set(i, add(Q[i], sub(m, Q[i]), k));
      }
      for (const [i, v] of o) Q[i] = v;
    }
  };
  const Q = P.map((p) => [...p]),
    of = (...r) => [...used].filter((i) => r.includes(reg[i])),
    N0 = normals(P),
    shoe = of(3),
    cloth = of(1, 2);
  // Clothes: smooth away the anatomy, float off the skin, then fold.
  relax(Q, cloth, 9);
  hems(Q);
  // Then lay every hem exactly on its cutting line, so no tooth of the body mesh shows.
  for (const i of edge) {
    const r = at.get(i),
      b = dom(i),
      s = P[i][2] > 0 ? 'R' : 'L';
    if (r.has(1) && r.has(2)) Q[i][1] = waist - 0.05;
    else if (r.has(2) && r.has(3)) Q[i][1] = J['foot' + s][1] + 0.035;
    else if (r.has(1) && r.has(0) && /arm|fore/.test(b)) {
      const a = J['arm' + s],
        d = sub(J['fore' + s], a),
        t = dot(sub(Q[i], a), d) / dot(d, d);
      Q[i] = add(Q[i], d, 0.6 - t);
    }
  }
  for (const i of cloth)
    if (!edge.has(i)) {
      let m = [0, 0, 0];
      const l = nb.get(i);
      for (const j of l) m = add(m, Q[j], 1 / l.size);
      Q[i] = add(Q[i], sub(m, Q[i]), 0.5);
    }
  const N1 = normals(Q),
    H0 = new Map([...edge].map((i) => [i, [...Q[i]]]));
  for (const i of cloth) {
    const p = P[i],
      b = dom(i),
      s = b.at(-1);
    let o, fold;
    if (reg[i] === 1) {
      if (/arm/.test(b)) {
        const t = along(p, J['arm' + s], J['fore' + s]);
        o = 0.012 + 0.017 * Math.max(0, t);
        fold = 0.006 * noise(p[0] * 34, p[1] * 26, p[2] * 20);
      } else {
        const h = Math.max(0, (J.chest[1] + 0.12 - p[1]) / 0.42);
        o = 0.013 + 0.026 * Math.min(1, h) + (N1[i][0] < 0 ? 0.008 : 0);
        fold = 0.0075 * noise(p[0] * 16 + p[1] * 9, p[1] * 15, p[2] * 21 + p[1] * 14);
      }
    } else {
      const t = /shin/.test(b)
        ? 1 + along(p, J['shin' + s], J['foot' + s])
        : /thigh/.test(b)
          ? along(p, J['thigh' + s], J['shin' + s])
          : 0;
      o = 0.006 + 0.012 * Math.max(0, t - 0.3) - (p[1] > waist - 0.09 ? 0.004 : 0);
      const knee = Math.exp(-((t - 1) ** 2) * 22),
        hem = Math.max(0, t - 1.45);
      fold = (0.0022 + 0.0055 * knee + 0.013 * hem) * noise(p[0] * 9, p[1] * 44, p[2] * 9 + p[1] * 10);
    }
    Q[i] = add(Q[i], N1[i], o + fold);
  }
  // Points on a cutting line belong to both garments, so give them one even offset instead of alternating between the two.
  const line = [...edge].filter((i) => {
      const r = at.get(i);
      return (r.has(1) && (r.has(2) || (r.has(0) && /arm|fore/.test(dom(i))))) || (r.has(2) && r.has(3));
    }),
    onLine = new Set(line),
    snap = () => {
      for (const i of line) {
        const r = at.get(i),
          s = P[i][2] > 0 ? 'R' : 'L';
        if (r.has(1) && r.has(2)) Q[i][1] = waist - 0.05;
        else if (r.has(2)) Q[i][1] = J['foot' + s][1] + 0.035;
        else {
          const a = J['arm' + s],
            d = sub(J['fore' + s], a);
          Q[i] = add(Q[i], d, 0.6 - dot(sub(Q[i], a), d) / dot(d, d));
        }
      }
    };
  for (const i of line) {
    const r = at.get(i),
      n = r.has(2) ? norm([N1[i][0], 0, N1[i][2]]) : N1[i];
    Q[i] = add(H0.get(i), n, r.has(1) ? (r.has(2) ? 0.021 : 0.017) : 0.016);
  }
  snap();
  for (let t = 0; t < 30; t++) {
    const o = new Map();
    for (const i of line) {
      if (t > 7 && !(at.get(i).has(1) && at.get(i).has(2))) continue;
      const l = [...nb.get(i)].filter((j) => onLine.has(j));
      if (l.length < 2) continue;
      let m = [0, 0, 0];
      for (const j of l) m = add(m, Q[j], 1 / l.length);
      const k = add(Q[i], sub(m, Q[i]), 0.5);
      o.set(i, k);
    }
    for (const [i, v] of o) Q[i] = v;
    if (t < 26)
      for (const i of line)
        Q[i] = add(
          Q[i],
          norm([N1[i][0], 0, N1[i][2]]),
          at.get(i).has(2) && at.get(i).has(1) ? 0.0006 : t < 8 ? 0.0012 : 0,
        );
    snap();
  }
  for (const i of shoe) {
    const s = P[i][2] > 0 ? 'R' : 'L',
      y = P[i][1];
    Q[i] = add(P[i], N0[i], 0.011);
    if (y < 0.02) Q[i][1] = Math.min(Q[i][1], 0.004);
    void s;
  }
  relax(Q, shoe, 7, 0.6);
  {
    const N2 = normals(Q);
    for (const i of shoe) {
      Q[i] = add(Q[i], N2[i], 0.008);
      if (Q[i][1] < 0.018) {
        Q[i][1] = -0.012;
      }
      if (Q[i][1] < 0.022) reg[i] = 4;
    }
  }
  for (const i of of(5)) Q[i] = add(Q[i], N0[i], 0.012 + 0.006 * noise(P[i][0] * 40, P[i][1] * 40, P[i][2] * 40));
  if (female) for (const i of of(5)) if (P[i][0] < J.head[0] - 0.03) Q[i] = add(Q[i], N0[i], 0.02);
  // Cloth moves as one piece: blend the bone weights of neighbouring points, and let the shirt follow the back rather than the legs.
  for (const i of used)
    if (reg[i] === 1 || (edge.has(i) && at.get(i).has(1))) {
      const o = {};
      for (const [b, x] of Object.entries(w[i])) {
        const k = /^thigh/.test(b) ? 'hips' : b;
        o[k] = (o[k] ?? 0) + x;
      }
      w[i] = o;
    }
  const ease = (a, b, x) => {
    x = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return x * x * (3 - 2 * x);
  };
  for (let t = 0; t < 14; t++) {
    const o = new Map();
    for (const i of cloth) {
      if (/arm|fore/.test(dom(i)) && t > 4) continue;
      const l = [...nb.get(i)].filter((j) => (reg[j] === 1) === (reg[i] === 1) || edge.has(i)),
        m = {};
      for (const j of [i, i, ...l])
        for (const [b, x] of Object.entries(w[j])) if (!(reg[i] === 1 && /^thigh/.test(b))) m[b] = (m[b] ?? 0) + x;
      const T = Object.values(m).reduce((p, q) => p + q, 0);
      for (const b in m) m[b] /= T;
      o.set(i, m);
    }
    for (const [i, m] of o) w[i] = m;
  }
  for (const i of used)
    if ((reg[i] === 1 || edge.has(i)) && at.get(i).has(1) && !(at.get(i).has(0) && P[i][1] > 1.4)) {
      const y = Q[i][1],
        sp = ease(0.9, 1.04, y),
        ch = ease(1.04, 1.24, y),
        arms = Object.entries(w[i]).filter(([b]) => /^(arm|fore)/.test(b)),
        k = Math.max(0, 1 - arms.reduce((a, [, x]) => a + x, 0) - (w[i].neck ?? 0));
      w[i] = {
        ...Object.fromEntries(arms),
        neck: w[i].neck ?? 0,
        hips: k * (1 - sp),
        spine: k * sp * (1 - ch),
        chest: k * sp * ch,
      };
    }
  // Loose cloth hangs past each cutting line: a shirt tail over the jeans, open sleeves, trouser legs over the shoes.
  const extra = [],
    sides = new Map();
  F.forEach((f, k) =>
    f.forEach((c, i) => {
      const a = c[0],
        b = f[(i + 1) % f.length][0],
        q = `${Math.min(a, b)}/${Math.max(a, b)}`;
      (sides.get(q) ?? sides.set(q, []).get(q)).push([k, c, f[(i + 1) % f.length]]);
    }),
  );
  const NH = normals(Q),
    rows = new Map(),
    jeans = of(2);
  const row = (i, kind) => {
    const q = i + '/' + kind;
    let o = rows.get(q);
    if (o) return o;
    const s = P[i][2] > 0 ? 'R' : 'L',
      out = kind === 'sleeve' ? NH[i] : norm([NH[i][0], 0, NH[i][2]]),
      along = kind === 'sleeve' ? norm(sub(J['fore' + s], J['arm' + s])) : [0, -1, 0],
      wob = noise(P[i][0] * 30, 3, P[i][2] * 30),
      steps = {
        tail: [
          [0.01, 0.01],
          [0.013 + 0.003 * wob, 0.036],
          [0.015 + 0.006 * wob, 0.066 + 0.005 * wob],
        ],
        sleeve: [
          [0.007, 0.012],
          [0.009, 0.025],
          [0.011 + 0.003 * wob, 0.04],
        ],
        cuff: [
          [0.008, 0.008],
          [0.011, 0.018],
          [0.014, 0.03],
        ],
      }[kind];
    o = steps.map(([a, d]) => {
      let q = add(add(Q[i], out, a), along, d);
      if (kind === 'tail') {
        const cx = J.hips[0] + 0.04,
          g = Math.atan2(q[2], q[0] - cx);
        let r = Math.hypot(q[2], q[0] - cx);
        for (const j of jeans)
          if (Math.abs(Q[j][1] - q[1]) < 0.03) {
            const e = Math.abs(
              Math.atan2(
                Math.sin(Math.atan2(Q[j][2], Q[j][0] - cx) - g),
                Math.cos(Math.atan2(Q[j][2], Q[j][0] - cx) - g),
              ),
            );
            if (e < 0.22) r = Math.max(r, Math.hypot(Q[j][2], Q[j][0] - cx) + a + 0.004);
          }
        q = [cx + Math.cos(g) * r, q[1], Math.sin(g) * r];
      }
      Q.push(q);
      w.push(w[i]);
      reg.push?.(0);
      return Q.length - 1;
    });
    rows.set(q, o);
    return o;
  };
  for (const l of sides.values()) {
    if (l.length < 2) continue;
    const [p, q] = l,
      rp = faceReg[p[0]],
      rq = faceReg[q[0]];
    if (rp === rq) continue;
    const up =
      (rp === 1 && (rq === 2 || rq === 0)) || (rp === 2 && rq === 3)
        ? p
        : (rq === 1 && (rp === 2 || rp === 0)) || (rq === 2 && rp === 3)
          ? q
          : null;
    if (!up) continue;
    const r = faceReg[up[0]],
      o = up === p ? rq : rp,
      kind = r === 2 ? 'cuff' : o === 2 ? 'tail' : 'sleeve';
    if (kind === 'sleeve' && !/arm|fore/.test(dom(up[1][0]))) continue;
    const [a, b] = [up[1], up[2]],
      A = row(a[0], kind),
      B = row(b[0], kind);
    extra.push(
      [r, [b, a, [A[0], a[1]], [B[0], b[1]]]],
      [
        r,
        [
          [B[0], b[1]],
          [A[0], a[1]],
          [A[1], a[1]],
          [B[1], b[1]],
        ],
      ],
      [
        r,
        [
          [B[1], b[1]],
          [A[1], a[1]],
          [A[2], a[1]],
          [B[2], b[1]],
        ],
      ],
    );
  }
  return { Q, reg, w, J, nb, extra };
}
// Greedy half-edge collapse. Seams between garments and in the texture map are kept, everything else may go.
function mesh({ Q, reg, w, extra }, tris, seams = true) {
  const key = new Map(),
    v = [],
    T = [],
    freg = (f) => {
      const c = {};
      for (const [i] of f) c[reg[i]] = (c[reg[i]] ?? 0) + 1;
      return +Object.entries(c).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
    };
  const id = (c, r) => {
    const k = seams ? `${c[0]}/${c[1]}/${r}` : `${c[0]}/${r}`;
    let i = key.get(k);
    if (i === undefined) {
      key.set(k, (i = v.length));
      v.push({ s: c[0], t: c[1], r });
    }
    return i;
  };
  for (const f of F) {
    const r = freg(f),
      q = f.map((c) => id(c, r));
    T.push([q[0], q[1], q[2]]);
    if (q.length > 3) T.push([q[0], q[2], q[3]]);
  }
  for (const [r, f] of extra) {
    const q = f.map((c) => id(c, r));
    T.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]);
  }
  const copies = new Map();
  for (const a of v) copies.set(a.s, (copies.get(a.s) ?? 0) + 1);
  const pos = (i) => Q[v[i].s],
    at = v.map(() => new Set());
  T.forEach((t, i) => t.forEach((a) => at[a].add(i)));
  let live = T.length;
  const alive = T.map(() => true);
  const fn = (a, b, c) => cross(sub(b, a), sub(c, a));
  while (live > tris) {
    const cand = [];
    for (let a = 0; a < v.length; a++) {
      if (!at[a].size || copies.get(v[a].s) > 1 || v[a].s >= V0.length) continue;
      const n = [...at[a]].map((t) => {
          const [x, y, z] = T[t].map(pos);
          return norm(fn(x, y, z));
        }),
        ns = new Set();
      for (const t of at[a]) for (const b of T[t]) if (b !== a) ns.add(b);
      let best = 1e9,
        to = -1;
      const face = v[a].r === 0 && /./.test('') ? 1 : 1;
      for (const b of ns) {
        const e = sub(pos(b), pos(a));
        let c = 0;
        for (const m of n) c = Math.max(c, Math.abs(dot(e, m)));
        c = c * 3 + len(e) * 0.12;
        if (c * face < best) {
          best = c * face;
          to = b;
        }
      }
      cand.push([best, a, to]);
    }
    cand.sort((p, q) => p[0] - q[0]);
    const touched = new Set();
    let n = 0;
    for (const [, a, b] of cand) {
      if (live <= tris) break;
      if (n > cand.length * 0.12) break;
      if (touched.has(a) || touched.has(b)) continue;
      let ok = true;
      for (const t of at[a]) {
        if (T[t].includes(b)) continue;
        const o = T[t].map(pos),
          m = T[t].map((x) => pos(x === a ? b : x)),
          n0 = norm(fn(...o)),
          n1 = fn(...m);
        if (len(n1) < 1e-9 || dot(n0, norm(n1)) < 0.35) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (const t of [...at[a]]) {
        for (const x of T[t]) touched.add(x);
        if (T[t].includes(b)) {
          alive[t] = false;
          live--;
          for (const x of T[t]) at[x].delete(t);
        } else {
          T[t] = T[t].map((x) => (x === a ? b : x));
          at[b].add(t);
        }
      }
      at[a].clear();
      n++;
    }
    if (!n) break;
  }
  const map = new Map(),
    out = [],
    idx = [];
  T.forEach((t, i) => {
    if (alive[i])
      for (const a of t) {
        if (!map.has(a)) {
          map.set(a, out.length);
          out.push(v[a]);
        }
        idx.push(map.get(a));
      }
  });
  // Smooth normals across copies of the same point.
  const ns = new Map();
  for (let i = 0; i < idx.length; i += 3) {
    const s = [0, 1, 2].map((k) => out[idx[i + k]].s),
      n = fn(...s.map((k) => Q[k]));
    for (const k of s) ns.set(k, add(ns.get(k) ?? [0, 0, 0], n));
  }
  return {
    idx,
    out: out.map((o) => {
      const l = Object.entries(w[o.s])
          .sort((a, b) => b[1] - a[1])
          .slice(0, 4),
        t = l.reduce((a, b) => a + b[1], 0) || 1;
      return {
        p: Q[o.s],
        n: norm(ns.get(o.s)),
        uv: VT[o.t] ?? [0, 0],
        r: o.r,
        b: l.map((x) => BONES.indexOf(x[0])),
        w: l.map((x) => x[1] / t),
      };
    }),
  };
}
// Pack.
const secs = {},
  bufs = [];
let off = 0;
const put = (n, a) => {
  const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength),
    pad = (4 - (off % 4)) % 4;
  if (pad) {
    bufs.push(Buffer.alloc(pad));
    off += pad;
  }
  secs[n] = [a.constructor.name, off, a.length];
  bufs.push(b);
  off += b.length;
};
const pack = (n, m, skin) => {
  put(n + '_p', Int16Array.from(m.out.flatMap((o) => o.p.map((v) => Math.round(v * 12000)))));
  put(n + '_n', Int8Array.from(m.out.flatMap((o) => o.n.map((v) => Math.round(v * 127)))));
  put(n + '_u', Int16Array.from(m.out.flatMap((o) => o.uv.map((v) => Math.round(v * 16000)))));
  put(n + '_r', Uint8Array.from(m.out.map((o) => o.r)));
  if (skin) {
    put(n + '_b', Uint8Array.from(m.out.flatMap((o) => [0, 1, 2, 3].map((k) => Math.max(0, o.b[k] ?? 0)))));
    put(
      n + '_w',
      Uint8Array.from(
        m.out.flatMap((o) => {
          const q = [0, 1, 2, 3].map((k) => Math.round((o.w[k] ?? 0) * 255));
          q[0] += 255 - q.reduce((a, b) => a + b, 0);
          return q;
        }),
      ),
    );
  }
  put(n + '_i', Uint16Array.from(m.idx));
  console.log(n, m.out.length, 'verts', m.idx.length / 3, 'tris');
};
const him = dress(body(false, 1.78), false);
pack('hero', mesh(him, 13000), true);
pack('lite', mesh(him, 3600, false), true);
// Bystanders: arms swung down or raised from the reference pose, weight on one leg.
const pose = (d, arms, turn) => {
  const { Q, w, J } = d,
    W = Q.map((p, i) => {
      if (!w[i]) return p;
      let o = [0, 0, 0],
        t = 0;
      for (const [b, x] of Object.entries(w[i])) {
        let q = p;
        const s = b.at(-1),
          z = s === 'R' ? 1 : -1,
          [up, fwd, bend] = arms[s] ?? [0, 0, 0];
        if (/^(fore|hand)/.test(b))
          q = add(
            rot(sub(q, J['fore' + s]), norm(cross(sub(J['hand' + s], J['fore' + s]), [1, 0, 0])), -bend),
            J['fore' + s],
          );
        if (/^(arm|fore|hand)/.test(b)) {
          q = add(rot(sub(q, J['arm' + s]), [1, 0, 0], up * z), J['arm' + s]);
          q = add(rot(sub(q, J['arm' + s]), [0, 0, 1], fwd), J['arm' + s]);
        }
        if (/^(head|neck)/.test(b)) q = add(rot(sub(q, J.neck), [0, 1, 0], turn), J.neck);
        o = add(o, q, x);
        t += x;
      }
      return t > 0.01 ? add([0, 0, 0], o, 1 / t) : p;
    });
  return { ...d, Q: W };
};
const her = dress(body(true, 1.67), true);
const down = 0.62;
pack('crowd0', mesh(pose(him, { L: [down, 0.1, 0.25], R: [down, -0.05, 0.3] }, 0.2), 1300, false));
pack('crowd1', mesh(pose(her, { L: [down, 0.2, 1.5], R: [down, 0.05, 0.2] }, -0.25), 1300, false));
pack('crowd2', mesh(pose(him, { L: [-1.9, 0.3, 0.4], R: [-1.75, 0.2, 0.5] }, 0), 1300, false));
pack('crowd3', mesh(pose(her, { L: [down, 0, 0.25], R: [-1.7, 0.3, 0.3] }, 0.1), 1300, false));
const meta = { secs, joints: him.J, bones: BONES };
let head = Buffer.from(JSON.stringify(meta, (_, v) => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v)));
head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 32)]);
const L4 = Buffer.alloc(4);
L4.writeUInt32LE(head.length);
const bin = Buffer.concat([L4, head, ...bufs]);
await writeFile(new URL('../public/art/people.bin', import.meta.url), bin);
console.log('people.bin', bin.length >> 10, 'KB,', brotliCompressSync(bin).length >> 10, 'KB brotli');
console.log(
  Object.entries(him.J)
    .map(([k, v]) => `${k} ${v.map((x) => x.toFixed(2))}`)
    .join(' | '),
);
