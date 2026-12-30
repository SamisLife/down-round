// Chase camera (speed lives here: FOV, shake, lag) and the finish replay's trackside shots.
import * as THREE from 'three';
import type { Track } from '../shared/track.ts';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (dt: number, k: number) => 1 - Math.exp(-dt * k);
export interface Target {
  x: number;
  y: number;
  z: number;
  travel: number;
  speed: number;
  lean: number;
  boost: number;
  rough: number;
  crash: boolean;
  s: number;
  steer: number;
  air: boolean;
  braking?: boolean;
  sliding?: boolean;
}

export class Chase {
  readonly cam: THREE.PerspectiveCamera;
  private track: Track;
  private yaw = 0;
  private fov = 52;
  private dist = 4;
  private brake = 0;
  private shoulder = 0;
  private y = 0;
  private roll = 0;
  private kick = 0;
  private t = 0;
  private wide = 0;
  private lip = 0;
  private look = new THREE.Vector3();
  private from = { p: new THREE.Vector3(), q: new THREE.Quaternion(), k: 0 };
  /** Fly down from wherever the camera is now instead of cutting. */
  swoop() {
    this.from.p.copy(this.cam.position);
    this.from.q.copy(this.cam.quaternion);
    this.from.k = 1;
  }
  /** Slide the picture up on tall screens so panels at the bottom do not cover the rider. `side`: how much of a wide screen a panel on the right takes. */
  lift(on: boolean, side = 0) {
    const c = this.cam;
    if (on && c.aspect < 1) c.setViewOffset(100, 100 / c.aspect, 0, (side ? 30 : 17) / c.aspect, 100, 100 / c.aspect);
    else if (on && side) c.setViewOffset(100, 100 / c.aspect, side * 50, 0, 100, 100 / c.aspect);
    else if (c.view?.enabled) c.clearViewOffset();
  }
  calm = false; // reduced motion: no shake, gentler FOV
  constructor(cam: THREE.PerspectiveCamera, track: Track) {
    this.cam = cam;
    this.track = track;
  }
  bump(k: number) {
    this.kick = Math.min(1.2, this.kick + k);
  }
  snap(p: Target) {
    this.from.k = 0;
    this.yaw = p.travel;
    this.y = p.y;
    this.fov = 52;
    this.dist = 3.55;
    this.brake = 0;
    this.shoulder = 0;
    this.wide = this.lip = 0;
    this.roll = 0;
    this.kick = 0;
  }
  /** Vertical FOV that keeps the street readable on tall phone screens. */
  private vfov(f: number) {
    const a = this.cam.aspect;
    if (a >= 1.2) return f;
    const min = 50 + (f - 66) * 0.6,
      h = (2 * Math.atan(Math.tan((f * Math.PI) / 360) * a) * 180) / Math.PI;
    return h >= min ? f : Math.min(104, (2 * Math.atan(Math.tan((min * Math.PI) / 360) / a) * 180) / Math.PI);
  }

  update(p: Target, dt: number) {
    this.t += dt;
    const k = Math.min(1, p.speed / 23),
      k2 = k * k;
    // Look into the bend: aim partly at where the street goes next.
    const ahead = this.track.at(p.s + 6 + p.speed * 0.62),
      to = Math.atan2(ahead.tz, ahead.tx);
    const want = p.travel + wrap(to - p.travel) * (p.sliding ? 0.56 : 0.4);
    this.yaw += Math.max(-dt * 4, Math.min(dt * 4, wrap(want - this.yaw) * ease(dt, p.crash ? 2 : 6.5))); // never whips round, even if you are knocked sideways
    this.wide += ((p.crash ? 1 : 0) - this.wide) * ease(dt, p.crash ? 5 : 2.2);
    // Follow the road through a skid. Close up as the rider sheds speed,
    // then let the bike pull away as the rear tyre finds grip again.
    const brake = this.calm || p.air || p.crash ? 0 : p.sliding ? 1 : p.braking ? 0.65 : 0;
    this.brake += (brake - this.brake) * ease(dt, brake > this.brake ? 6 : 3.8);
    const distance = 3.55 - 0.23 * k - this.brake * 0.48;
    this.dist += ((p.crash ? 4.1 : p.air ? 3.85 : distance) - this.dist) * ease(dt, 4);
    this.fov +=
      (53 +
        (this.calm ? 7 : 14) * (0.4 * k + 0.6 * k2) +
        (p.boost > 0 ? (this.calm ? 1 : 4) : 0) +
        (p.air && !this.calm ? 2 : 0) -
        this.brake * 2 -
        this.fov) *
      ease(dt, 4.5);
    this.y += (p.y - this.y) * ease(dt, p.air ? 9 : 14); // in the air the camera lags a little, so you see the bike rise
    // Lead with a little of the open lane. Ease back to centre in portrait and during tricks.
    const room = THREE.MathUtils.smoothstep(this.cam.aspect, 0.65, 1.5);
    const side = (this.calm ? 0.16 : 0.27 - p.lean * (0.8 + this.brake * 0.65)) * room * (p.air ? 0.4 : 1);
    this.shoulder += (side - this.shoulder) * ease(dt, 3.8);
    this.roll += (p.lean * (this.calm ? 0.04 : 0.115) - this.roll) * ease(dt, 7);
    this.kick *= Math.exp(-dt * 6);
    const cx = Math.cos(this.yaw),
      cz = Math.sin(this.yaw),
      h = 2.01 - 0.16 * k - 0.16 * this.brake + this.wide * 0.22,
      // Down on the pavement: watch from the pavement, not from behind the trees and the parked cars.
      here = this.track.locate(p.x, p.z, p.s),
      walk = THREE.MathUtils.smoothstep(Math.abs(here.d), here.hw - 0.3, here.hw + 0.8),
      off = this.wide * 1.5 * (1 - 0.8 * walk) + this.shoulder * (1 - this.wide),
      c = this.cam;
    let lift = 0,
      x = p.x - cx * this.dist - cz * off,
      z = p.z - cz * this.dist + cx * off; // a step to the side in a fall, so the bike does not land in front of the lens
    const l = this.track.locate(x, z, Math.max(0, p.s - this.dist));
    {
      const out = Math.max(0, Math.abs(l.d) - Math.max(1, l.hw - 1.8)) * this.wide * (1 - walk) * Math.sign(l.d);
      x += l.tz * out;
      z -= l.tx * out;
      lift = Math.min(0.8, Math.abs(out) * 0.5); // and high enough to see over the parked cars
    } // stay out of the trees
    const ramp = this.track.ramp(l.s, l.d);
    this.lip += (ramp - this.lip) * ease(dt, ramp > this.lip ? 14 : 2.5); // look over the end of a ramp, not through it
    c.position.set(x, Math.max(this.y + h + lift, this.track.at(l.s).y + 1.15 + this.lip), z);
    // Aim farther along the road than the fork. Average the grade across
    // a wheelbase and beyond to keep the horizon steady over sharp crests.
    const lead = 7 - 5.6 * this.wide,
      grade = (ahead.y - this.track.at(p.s).y) / (6 + p.speed * 0.62),
      height = this.y + 0.84 - k * 0.32 + grade * lead * 0.5 - this.wide * 0.63;
    this.look.set(p.x + cx * lead, height, p.z + cz * lead);
    c.up.set(0, 1, 0);
    c.lookAt(this.look);
    if (!this.calm) {
      const a = (0.00035 + 0.0026 * k2) * (p.air ? 0.35 : 1 + p.rough) + this.kick * 0.028,
        t = this.t;
      c.rotateX((Math.sin(t * 47) + Math.sin(t * 31.7 + 1)) * a * 0.5);
      c.rotateY((Math.sin(t * 41 + 2) + Math.sin(t * 27.3)) * a * 0.4);
      c.position.y += Math.sin(t * 53) * a * 0.6;
    }
    c.rotateZ(-this.roll);
    if (this.from.k > 0) {
      this.from.k = Math.max(0, this.from.k - dt / 1.1);
      const e = this.from.k * this.from.k * (3 - 2 * this.from.k);
      c.position.lerp(this.from.p, e);
      c.quaternion.slerp(this.from.q, e);
    }
    const f = this.vfov(this.fov);
    if (Math.abs(c.fov - f) > 0.05) {
      c.fov = f;
      c.updateProjectionMatrix();
    }
  }

  /** The postcard: the switchbacks from above Hyde St, drifting round to the Golden Gate and back. */
  title(p: Target, t: number) {
    const c = this.cam,
      tx = Math.cos(p.travel),
      tz = Math.sin(p.travel),
      q = t % 26,
      w = this.calm ? 0 : THREE.MathUtils.smootherstep(q, 9, 14) * (1 - THREE.MathUtils.smootherstep(q, 19, 24)),
      sway = Math.sin(t * 0.3) * 0.8;
    c.position.set(
      p.x - tx * (8.5 - 2 * w),
      p.y + 10.5 + Math.sin((w * Math.PI) / 2) * 12,
      p.z - tz * 8.5 + 1.6 + sway,
    );
    c.up.set(0, 1, 0);
    const a = -0.12 - w * (this.track.course.startups ? 1.5 : 2.62),
      d = 60,
      drop = -23 + 21.5 * w; // swing north over Alcatraz, then west
    c.lookAt(c.position.x + Math.cos(a) * d, c.position.y + drop, c.position.z + Math.sin(a) * d);
    const f = this.vfov(62 - 32 * w);
    if (Math.abs(c.fov - f) > 0.05) {
      c.fov = f;
      c.updateProjectionMatrix();
    }
  }
  private side = 0;
  private trail = new THREE.Vector3();
  /** Run after a wheel that has decided to go on without you. */
  follow(w: THREE.Vector3, t: number) {
    const c = this.cam,
      tr = this.track,
      l = tr.locateGlobal(w.x, w.z),
      cs = l.s - 2.9;
    let d = l.d + 0.9;
    for (const q of tr.course.startups?.coins ?? []) {
      const k = Math.max(0, 1 - Math.abs(q.s - cs) / 7),
        side = Math.sign(d - q.d) || 1,
        clear = q.d + side * (q.r + 0.9);
      if (k && Math.abs(d - q.d) < q.r + 0.9) d += (clear - d) * Math.min(1, k * 2);
    }
    const a = tr.point(cs, d);
    this.trail.set(a.x, Math.max(a.y + 0.75, w.y + 0.25), a.z);
    if (t < 0.05) c.position.copy(this.trail);
    else c.position.lerp(this.trail, 0.2);
    c.up.set(0, 1, 0);
    const b = tr.at(l.s + 3);
    c.lookAt((w.x * 3 + b.x) / 4, w.y + 0.25, (w.z * 3 + b.z) / 4);
    c.fov = this.vfov(54);
    c.updateProjectionMatrix();
  }
  /** A trackside shot. `u` runs 0..1 through the shot; (s, d) is where the camera stands. */
  shot(
    kind: 'low' | 'pan' | 'front' | 'finish' | 'stage' | 'wheel' | 'bell',
    s: number,
    u: number,
    p: { x: number; y: number; z: number; yaw: number },
  ) {
    const c = this.cam,
      tr = this.track;
    let fov = 46;
    c.up.set(0, 1, 0);
    const yc = tr.course.startups;
    if (kind === 'bell' && yc?.bell) {
      const a = tr.point(yc.bell.s + 19 - 3 * u, 2.6 - 1.2 * u);
      c.position.set(a.x, a.y + 2.2, a.z);
      fov = 58 - 6 * u;
    } else if (kind === 'stage' && yc) {
      const a = tr.point(yc.judges.s + 8.6, 4.2 - u);
      c.position.set(a.x, a.y + 2.1, a.z);
      fov = 72 - 12 * u;
    } else if (kind === 'low' && yc) {
      const q = tr.locate(p.x, p.z, s),
        a = tr.point(s + 6, s > yc.hall[0] ? 0 : (this.side ||= q.d > 0 ? -1 : 1) * 1.7);
      c.position.set(a.x, a.y + 1.05, a.z);
      fov = 52 - 10 * u;
    } else if (kind === 'low') {
      const a = tr.point(s + 5, tr.isCrooked(s) ? tr.at(s + 5).hw + 0.75 : 4.6);
      c.position.set(a.x, a.y + (tr.isCrooked(s) ? 1.25 : 0.55), a.z);
      fov = 50 - 10 * u;
    } else if (kind === 'pan') {
      const a = tr.point(s, 0),
        t = tr.at(s),
        under = yc?.signs.some((q) => q.s > s - 1 && q.s < s + 10);
      c.position.set(a.x + t.tx * 9 - t.tz * 3, a.y + (under ? 2.2 : 4.6), a.z + t.tz * 9 + t.tx * 3);
      fov = 44;
    } else if (kind === 'front') {
      const a = p.yaw + 0.75 - u * 0.9;
      c.position.set(p.x + Math.cos(a) * 3.3, 0, p.z + Math.sin(a) * 3.3);
      const l = tr.locate(c.position.x, c.position.z, s);
      c.position.y = Math.max(p.y + 0.55, tr.at(l.s).y + 0.5);
      fov = 56;
    } else {
      const a = tr.point(tr.finish + (tr.course.startups ? 2.6 : 5.2 + u * 1.6), -2.3 + u * 0.8);
      c.position.set(a.x, a.y + 0.95, a.z);
      fov = 50 - 8 * u;
    }
    c.lookAt(p.x, p.y + (kind === 'stage' ? -0.5 : kind === 'bell' ? 1.6 : 0.95), p.z);
    c.fov = Math.min(88, this.vfov(fov) * (c.aspect < 1 ? 1.12 : 1));
    c.updateProjectionMatrix();
  }
}
