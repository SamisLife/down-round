import type { Loc, Track } from '../shared/track.ts';
import { TICK, type Sim } from '../shared/physics.ts';
import { F_AIR, F_BRAKE, GHOST_HZ, sampleGhost, snapshot, type Ghost, type GhostFrame } from '../shared/ghost.ts';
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

  /** Other riders, drawn 150 ms in the past so there is always a pair of samples to blend. */
  movePeers(peers: Map<number, Peer>, state: State, time: number, dt: number) {
    const now = performance.now() / 1000;
    for (const peer of peers.values()) {
      const samples = peer.buf,
        sampleTime = state === 'replay' ? time : now + (peer.off ?? 0) - PEER_DELAY_SECONDS;
      if (!samples.length) {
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
      const a = samples[index],
        b = samples[Math.min(samples.length - 1, index + 1)],
        fraction = b[0] > a[0] ? Math.max(0, Math.min(1.5, (sampleTime - a[0]) / (b[0] - a[0]))) : 0,
        interpolate = (j: number) => lerp(a[j], b[j], fraction),
        x = interpolate(1),
        z = interpolate(2);
      this.track.locate(x, z, peer.loc.s, peer.loc);
      if (Math.hypot(this.track.at(peer.loc.s).x - x, this.track.at(peer.loc.s).z - z) > 14)
        peer.loc = this.track.locateGlobal(x, z);
      peer.s = peer.loc.s;
      const ground = this.track.height(peer.loc.s, peer.loc.d);
      peer.rider.name(Math.hypot(x - this.cameraPosition.x, z - this.cameraPosition.z));
      peer.rider.visible = true;
      const support = this.seat(x, z, interpolate(4), peer.loc);
      peer.rider.pose(
        {
          x,
          y: Math.max(ground, support.up) + Math.max(0, interpolate(3)),
          z,
          ground,
          yaw: interpolate(4),
          lean: interpolate(5),
          pitch: support.pitch,
          flags: a[6],
          flip: a.length > 8 && b.length > 8 ? interpolate(8) : 0,
          speed: interpolate(7),
          steer: Math.max(-1, Math.min(1, (b[4] - a[4]) * 6)),
          time: sampleTime,
          s: peer.loc.s,
        },
        dt,
      );
      const down = peer.rider.busy && peer.rider.down,
        spot = peer.rider.busy ? peer.rider.spot : { x, y: ground + Math.max(0, interpolate(3)), z },
        way = Math.hypot(b[1] - a[1], b[2] - a[2]);
      peer.time = sampleTime;
      peer.now = a;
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
        air: !!(a[6] & F_AIR),
        braking: !!(a[6] & F_BRAKE),
      };
    }
  }
}
