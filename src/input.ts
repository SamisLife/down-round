// Keyboard and touch, folded into one Input. Touch: hold a side to steer, swipe up to jump, swipe down to backflip, swipe down and hold to brake.
import type { Input, Sim } from '../shared/physics.ts';

/** A swipe: this many pixels up or down, within this many milliseconds. */
const FAR = 34,
  QUICK = 300,
  ROUND = Math.PI * 2;
/** One finger on the glass. `down`: it has swiped down, and brakes until it lets go. `path`: where it was lately. */
interface Finger {
  side: -1 | 1;
  down: boolean;
  done: boolean;
  since: number;
  path: { y: number; t: number }[];
}

export class Controls {
  readonly state: Input = { steer: 0, tuck: false, brake: false };
  touch = matchMedia('(pointer: coarse)').matches;
  onKey: (k: string, e: KeyboardEvent) => void = () => {};
  private keys = new Set<string>();
  private fingers = new Map<number, Finger>();
  private quiet = 0;
  private hop = false;
  /** Seconds left in which a swipe down still means the ramp ahead. In the air it lasts until the bike has gone round. */
  private flick = 0;
  private flew = false;
  constructor(el: HTMLElement) {
    const typing = (e: Event) => e.target instanceof HTMLInputElement;
    addEventListener('keydown', (e) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^(Arrow|Space)/.test(e.code) && !(e.target instanceof HTMLButtonElement && e.code === 'Space'))
        e.preventDefault();
      if (!e.repeat) {
        this.keys.add(e.code);
        if (e.code === 'Space') this.hop = true;
        this.onKey(e.code, e);
      }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
      this.fingers.clear();
      this.held = false;
    });
    const side = (e: PointerEvent) => (e.clientX < innerWidth / 2 ? -1 : 1) as -1 | 1;
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      this.touch = true;
      this.fingers.set(e.pointerId, {
        side: side(e),
        down: false,
        done: false,
        since: 0,
        path: [{ y: e.clientY, t: e.timeStamp }],
      });
      el.setPointerCapture?.(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => this.swipe(e));
    for (const t of ['pointerup', 'pointercancel'] as const)
      el.addEventListener(t, (e) => {
        if (t === 'pointerup') this.swipe(e); // a quick one may be over before it was seen to move
        this.fingers.delete(e.pointerId);
      });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    for (const t of ['touchstart', 'touchmove', 'gesturestart'])
      el.addEventListener(t, (e) => e.preventDefault(), { passive: false });
  }
  /** One swipe per touch, also from a thumb that was steering. */
  private swipe(e: PointerEvent) {
    const f = this.fingers.get(e.pointerId);
    if (!f || f.done) return;
    // The last place from before the window stays: a thumb that lay still sends nothing.
    while (f.path.length > 1 && e.timeStamp - f.path[1].t > QUICK) f.path.shift();
    const now = { y: e.clientY, t: e.timeStamp },
      lately = f.path.map((p) => p.y);
    f.path.push(now);
    if (Math.max(...lately) - now.y > FAR) {
      this.hop = f.done = true;
      this.flick = 0;
    } else if (now.y - Math.min(...lately) > FAR) {
      f.down = f.done = true;
      this.flick = 0.5;
    }
  }
  /** Looking over your shoulder, for as long as you hold it. */
  get back() {
    return this.held || this.keys.has('KeyC') || this.keys.has('KeyQ');
  }
  /** A thumb is on the button for that. */
  held = false;
  /** True once per jump. */
  takeHop() {
    const h = this.hop;
    this.hop = false;
    return h;
  }
  read(dt: number, sim: Pick<Sim, 'air' | 'launching' | 'flip'>): Input {
    const k = this.keys,
      has = (...c: string[]) => c.some((x) => k.has(x)),
      s = this.state;
    s.steer = (has('ArrowRight', 'KeyD') ? 1 : 0) - (has('ArrowLeft', 'KeyA') ? 1 : 0);
    s.tuck = has('ArrowUp', 'KeyW');
    s.brake = has('ArrowDown', 'KeyS');
    if (this.fingers.size) {
      const v = [...this.fingers.values()];
      for (const f of v) f.since += dt;
      if (v.some((f) => f.down)) s.brake = true; // in the air, that flips the bike
      // The thumb that came last counts. In the air it waits a moment: it may be about to swipe, which is not a spin.
      s.steer = v.findLast((f) => !f.down && (!sim.air || f.since > 0.08))?.side ?? 0;
      this.quiet = 0;
    } else if (this.touch && !k.size) {
      this.quiet += dt;
      s.tuck = this.quiet > 0.3 && !sim.air;
    } // on phones you tuck by letting go
    if (this.flick > 0) {
      if (this.flew && !sim.air)
        this.flick = 0; // landed
      else if (sim.air || sim.launching) {
        if (sim.flip > ROUND * 0.9)
          this.flick = 0; // once round, and the rest comes by itself
        else s.brake = true;
      } else this.flick -= dt;
    }
    this.flew = sim.air;
    return s;
  }
  reset() {
    this.quiet = this.flick = 0;
    this.hop = this.flew = false;
  }
}
