import type { Loc, Track } from '../shared/track.ts';
import { TICK, type Other, type Sim } from '../shared/physics.ts';
import {
  F_AIR,
  F_BRAKE,
  F_CRASH,
  GHOST_HZ,
  sampleGhost,
  snapshot,
  type Ghost,
  type GhostFrame,
} from '../shared/ghost.ts';
import { FRONT_AXLE, REAR_AXLE } from '../shared/dimensions.ts';
import type { Splits } from '../shared/match.ts';
import type { Target } from './camera.ts';
import type { Rider } from './rider.ts';
import type { State } from './ui.ts';

const PEER_DELAY_SECONDS = 0.15;
const FORK_EXTENSION = 0.1;
const AXLE_HEIGHT_BIAS = 0.03;
// Preserve the calibrated, rounded interpolation weight used in recorded runs.
const RIDER_WEIGHT = 0.431;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export interface Rival {
  name: string;
  color: string;
  ghost: Ghost;
  rider: Rider;
  prog: Float32Array;
  loc: Loc;
  frame: GhostFrame;
  prevYaw: number;
  main: boolean;
  hidden?: boolean;
}
export interface Stance {
  x: number;
  y: number;
  z: number;
  yaw: number;
  lean: number;
  travel: number;
  flip: number;
}
export interface Peer {
  rider: Rider;
  name: string;
  color: string;
  gold: boolean;
  buf: number[][];
  /** Their clock minus ours, in seconds. */
  off: number | null;
  /** Where they line up, in metres from the middle of the road. */
  slot: number;
  loc: Loc;
  s: number;
  /** When they got to each metre of the street, and where the last news of them was. */
  cuts: Splits;
  at: Loc;
  /** When we last heard of them, on this page's clock. */
  heard: number;
  /** They have been ahead of you, and you have been past them, in this level. */
  led: boolean;
  passed: boolean;
  /** As drawn: for a camera that follows them, on their clock, with the news it was drawn from. */
  view: Target | null;
  time: number;
  now: number[] | null;
  /** Their clock as used for drawing: it follows `off` without jumping. */
  clock: number | null;
  /** How much of the delay is made up for, 0 to 1: side by side you see them where they are now, not where they were. */
  lead: number;
  /** Where they were drawn last and how fast they went, and what is left of a jump in the news. */
  drawn: { x: number; z: number; vx: number; vz: number } | null;
  slip: { x: number; y: number; z: number };
  /** How high they were drawn last, and how fast that was changing. */
  rise: { y: number; v: number } | null;
  /** Close enough to touch: where they are at time `t` of your ride. */
  live: (Other & { t: number }) | null;
  /** When you two last touched, and when you last pushed them, on the clock of your ride. */
  touched: number;
  shoved: number;
  /** The investors after them, with the time of the news. */
  suits: { t: number; a: number[] }[];
}

/** Projects local, recorded and network riders onto the same road surface. */
export class RiderView {
  private readonly track: Track;
  private readonly cameraPosition: { x: number; z: number };
  constructor(track: Track, cameraPosition: { x: number; z: number }) {
    this.track = track;
    this.cameraPosition = cameraPosition;
  }
  /** Rest both wheels on the road: the ground under each axle sets how high and how steep the bike sits. */
  seat(x: number, z: number, yaw: number, location: Loc) {
    const heightAt = (offset: number) => {
        const contact = this.track.locate(
          x + Math.cos(yaw) * offset,
          z + Math.sin(yaw) * offset,
          location.s,
          this.wheel,
        );
        return this.track.height(contact.s, contact.d);
      },
      rearHeight = heightAt(REAR_AXLE),
      centerHeight = heightAt(0);
    let frontHeight = heightAt(FRONT_AXLE);
    // Limit fork extension as the front wheel clears the lip of a ramp.
    frontHeight = Math.max(
      frontHeight,
      centerHeight + (centerHeight - rearHeight) * (FRONT_AXLE / -REAR_AXLE) - FORK_EXTENSION,
    );
    return {
      up: rearHeight + (frontHeight - rearHeight) * RIDER_WEIGHT + AXLE_HEIGHT_BIAS,
      pitch: Math.atan2(frontHeight - rearHeight, 1.16),
    };
  }
  private wheel: Loc = { s: 0, d: 0, tx: 1, tz: 0, hw: 0 };
  poseSim(
    accumulator: number,
    rider: Rider,
    sim: Sim,
    previous: Stance,
    sit: { v: number },
    dt: number,
    x: number,
    y0: number,
    z: number,
    look = 0,
  ) {
    const alpha = accumulator / TICK,
      ground = this.track.height(sim.loc.s, sim.loc.d);
    const heading = sim.crash > 0 ? sim.yaw + sim.crashSpin : sim.yaw,
      yaw = previous.yaw + Math.atan2(Math.sin(heading - previous.yaw), Math.cos(heading - previous.yaw)) * alpha,
      flip = previous.flip + Math.atan2(Math.sin(sim.flip - previous.flip), Math.cos(sim.flip - previous.flip)) * alpha;
    const support = this.seat(x, z, yaw, sim.loc),
      flying = sim.air || sim.crash > 0;
    sit.v += ((flying ? AXLE_HEIGHT_BIAS : support.up - y0) - sit.v) * (1 - Math.exp(-dt * 22));
    const y = y0 + sit.v;
    rider.pose(
      {
        x,
        y,
        z,
        ground: flying ? Math.min(ground, y0) : support.up - AXLE_HEIGHT_BIAS,
        yaw,
        lean: lerp(previous.lean, sim.lean, alpha),
        pitch: sim.air ? Math.max(-0.32, Math.atan2(sim.vy, Math.max(4, sim.v)) * 0.7) : support.pitch,
        flags: snapshot(sim).flags,
        impact: sim.impact,
        why: sim.why,
        speed: sim.v,
        steer: sim.steer,
        bump: sim.bump,
        flip,
        look,
        time: sim.t + accumulator,
        s: sim.loc.s,
      },
      dt,
    );
  }
  poseGhost(rival: Rival, time: number, dt: number, clearOf?: { x: number; z: number }) {
    const ghost = rival.ghost,
      end = ghost.frames.length / GHOST_HZ,
      frame = sampleGhost(ghost, time, rival.frame);
    this.track.locate(frame.x, frame.z, rival.loc.s, rival.loc);
    if (Math.abs(rival.loc.s - this.progAt(rival, time)) > 8)
      this.track.locate(frame.x, frame.z, this.progAt(rival, time), rival.loc);
    const index = Math.min(ghost.frames.length - 2, Math.max(0, Math.floor(time * GHOST_HZ - 1))),
      before = ghost.frames[index],
      after = ghost.frames[index + 1],
      speed = time > end ? 0 : Math.hypot(after.x - before.x, after.z - before.z) * GHOST_HZ,
      ground = this.track.height(rival.loc.s, rival.loc.d),
      turn = Math.atan2(Math.sin(frame.yaw - rival.prevYaw), Math.cos(frame.yaw - rival.prevYaw));
    rival.prevYaw = frame.yaw;
    const support = this.seat(frame.x, frame.z, frame.yaw, rival.loc);
    rival.rider.pose(
      {
        x: frame.x,
        y: Math.max(ground, support.up) + frame.h,
        z: frame.z,
        ground,
        yaw: frame.yaw,
        lean: frame.lean,
        pitch: support.pitch,
        flags: frame.flags,
        flip: frame.flip,
        speed,
        steer: Math.max(-1, Math.min(1, turn / Math.max(dt, 0.008) / 2)),
        time,
        s: rival.loc.s,
      },
      dt,
    );
    rival.rider.visible = time < end + 0.6 && !rival.hidden;
    if (clearOf) {
      const distance = Math.hypot(frame.x - clearOf.x, frame.z - clearOf.z);
      if (distance < 0.45 || Math.hypot(frame.x - this.cameraPosition.x, frame.z - this.cameraPosition.z) < 1.5)
        rival.rider.visible = false;
      rival.rider.fade(Math.min(0.42, 0.04 + distance * 0.09), Math.max(0, Math.min(0.92, (distance - 2.5) * 0.35)));
    }
  }
  private progAt(rival: Rival, time: number) {
    return rival.prog[Math.max(0, Math.min(rival.prog.length - 1, Math.round(time * GHOST_HZ - 1)))];
  }
  /** Seconds behind (+) or ahead (-) of a ghost at the same spot on the street. */
  gap(rival: Rival, s: number, t: number) {
    const progress = rival.prog;
    let low = 0,
      high = progress.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (progress[mid] < s) low = mid + 1;
      else high = mid;
    }
    const previous = progress[Math.max(0, low - 1)],
      next = progress[low],
      fraction = next > previous ? (s - previous) / (next - previous) : 0;
    return t - (low + Math.min(1, Math.max(0, fraction))) / GHOST_HZ;
  }

  /** How high above sea level a friend was at one piece of news. Their height above the road alone would throw them up and down where a ramp ends in between. */
  private altitude(a: number[], near: number) {
    let y = this.altitudes.get(a);
    if (y === undefined) {
      const at = this.track.locate(a[1], a[2], near, this.wheel);
      this.altitudes.set(a, (y = this.track.height(at.s, at.d) + Math.max(0, a[3])));
    }
    return y;
  }
  private altitudes = new WeakMap<number[], number>();
  /** Other riders, drawn 150 ms in the past so there is always a pair of samples to blend. */
  movePeers(peers: Map<number, Peer>, state: State, time: number, dt: number, you: Sim | null = null) {
    const now = performance.now() / 1000;
    for (const peer of peers.values()) {
      if (peer.off === null || peer.clock === null || Math.abs(peer.off - peer.clock) > 0.5) peer.clock = peer.off;
      else peer.clock += Math.max(-dt * 0.1, Math.min(dt * 0.1, peer.off - peer.clock));
      const samples = peer.buf,
        sampleTime = state === 'replay' ? time : now + (peer.clock ?? 0) - PEER_DELAY_SECONDS;
      peer.live = null;
      if (!samples.length) {
        peer.drawn = peer.rise = null;
        peer.lead = 0;
        peer.rider.visible = state === 'count' || state === 'lobby' || (state === 'race' && time < 1);
        if (peer.rider.group.visible) {
          const start = this.track.point(this.track.start, peer.slot),
            a = this.track.at(this.track.start);
          peer.rider.pose(
            {
              x: start.x,
              y: start.y,
              z: start.z,
              ground: start.y,
              yaw: Math.atan2(a.tz, a.tx),
              lean: 0,
              pitch: this.track.grade(this.track.start),
              flags: 0,
              speed: 0,
              steer: 0,
            },
            dt,
          );
        }
        continue;
      }
      let index = samples.length - 1;
      while (index > 0 && samples[index][0] > sampleTime) index--;
      // The next piece of news is late: go on as the last two had it, for a moment.
      if (index && index === samples.length - 1) index--;
      const a = samples[index],
        b = samples[Math.min(samples.length - 1, index + 1)],
        fraction =
          b[0] > a[0] ? Math.max(0, Math.min(state === 'replay' ? 1 : 3, (sampleTime - a[0]) / (b[0] - a[0]))) : 0,
        latest = fraction >= 1 ? b : a,
        interpolate = (j: number) => lerp(a[j], b[j], fraction);
      let x = interpolate(1),
        z = interpolate(2);
      this.track.locate(x, z, peer.loc.s, peer.loc);
      if (Math.hypot(this.track.at(peer.loc.s).x - x, this.track.at(peer.loc.s).z - z) > 14)
        peer.loc = this.track.locateGlobal(x, z);
      const since = Math.max(0.03, b[0] - a[0]),
        moving = b[0] > a[0] && fraction < 3,
        vx = moving ? (b[1] - a[1]) / since : 0,
        vz = moving ? (b[2] - a[2]) / since : 0;
      let turned = 0;
      if (state !== 'replay') {
        const l = peer.loc,
          vs = vx * l.tx + vz * l.tz,
          vd = vz * l.tx - vx * l.tz,
          stale = you ? time - lerp(a[0], b[0], fraction) : 0,
          flat = (s: number) => this.track.ramp(s, l.d) < 0.02,
          near =
            you &&
            stale > 0 &&
            stale < 0.6 &&
            Math.abs(l.s + vs * stale - you.loc.s) < 14 &&
            !((a[6] | b[6]) & (F_AIR | F_CRASH)) &&
            flat(l.s) &&
            flat(l.s + vs * stale) &&
            flat(l.s + vs * stale + 5);
        peer.lead += Math.max(-dt * 1.6, Math.min(dt * 1.6, (near ? 1 : 0) - peer.lead));
        const k = peer.lead * peer.lead * (3 - 2 * peer.lead) * Math.max(0, Math.min(0.6, stale));
        if (k > 0) {
          const ds = vs * k,
            dd = Math.max(-0.8, Math.min(0.8, vd * k * 0.7)),
            from = this.track.point(l.s, l.d),
            to = this.track.point(l.s + ds, l.d + dd),
            t0 = this.track.at(l.s),
            t1 = this.track.at(l.s + ds);
          x += to.x - from.x;
          z += to.z - from.z;
          turned = Math.atan2(t0.tx * t1.tz - t0.tz * t1.tx, t0.tx * t1.tx + t0.tz * t1.tz);
        }
        // News that comes late moves them all at once: let them glide there instead.
        const d = peer.drawn,
          slip = peer.slip;
        if (d) {
          const jx = d.x + d.vx * dt - x,
            jz = d.z + d.vz * dt - z,
            far = Math.hypot(jx, jz);
          if (far > 8) slip.x = slip.z = 0;
          else if (far > 0.12) {
            slip.x += jx;
            slip.z += jz;
          }
        }
        peer.drawn = { x, z, vx, vz };
        const fade = Math.exp(-dt * 6);
        x += slip.x *= fade;
        z += slip.z *= fade;
        this.track.locate(x, z, l.s, l);
        if (near && you && peer.lead > 0.7)
          peer.live = { t: time, s: l.s, d: l.d, y: this.track.height(l.s, l.d) + Math.max(0, interpolate(3)), vs, vd };
      }
      peer.s = peer.loc.s;
      const ground = this.track.height(peer.loc.s, peer.loc.d);
      peer.rider.name(Math.hypot(x - this.cameraPosition.x, z - this.cameraPosition.z));
      peer.rider.visible = true;
      const yaw = interpolate(4) + turned,
        support = this.seat(x, z, yaw, peer.loc),
        flying = !!((a[6] | b[6]) & F_AIR),
        level = flying
          ? Math.max(ground, lerp(this.altitude(a, peer.loc.s), this.altitude(b, peer.loc.s), fraction))
          : Math.max(ground, support.up) + Math.max(0, interpolate(3));
      let up = level;
      if (state !== 'replay') {
        const was = peer.rise,
          jump = was ? was.y + was.v * dt - level : 0;
        if (Math.abs(jump) > 0.15 && Math.abs(jump) < 4) peer.slip.y += jump;
        peer.rise = {
          y: level,
          v: was && dt > 0 && Math.abs(jump) < 0.15 ? (level - was.y) / dt : (was?.v ?? 0) * 0.5,
        };
        peer.slip.y *= Math.exp(-dt * 9);
        up = Math.max(ground, level + peer.slip.y);
      }
      peer.rider.pose(
        {
          x,
          y: up + (flying ? AXLE_HEIGHT_BIAS : 0),
          z,
          ground,
          yaw,
          lean: interpolate(5),
          pitch: support.pitch,
          flags: latest[6],
          flip: a.length > 8 && b.length > 8 ? interpolate(8) : 0,
          speed: interpolate(7),
          steer: Math.max(-1, Math.min(1, (b[4] - a[4]) * 6)),
          time: sampleTime,
          s: peer.loc.s,
        },
        dt,
      );
      const down = peer.rider.busy && peer.rider.down,
        spot = peer.rider.busy ? peer.rider.spot : { x, y: up, z },
        way = Math.hypot(b[1] - a[1], b[2] - a[2]);
      peer.time = sampleTime;
      peer.now = latest;
      peer.view = {
        x: spot.x,
        y: spot.y,
        z: spot.z,
        // Where they are going, not where the bike points: that turns round in a trick.
        travel: way > 0.05 ? Math.atan2(b[2] - a[2], b[1] - a[1]) : (peer.view?.travel ?? interpolate(4)),
        speed: interpolate(7),
        lean: interpolate(5),
        boost: 0,
        rough: this.track.isCrooked(peer.s) ? 0.8 : 0,
        crash: down,
        s: peer.s,
        steer: 0,
        air: !!(latest[6] & F_AIR),
        braking: !!(latest[6] & F_BRAKE),
      };
    }
  }
}
