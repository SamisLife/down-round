// Keyboard and touch, folded into one Input. Touch: hold a side to steer, both sides to skid, swipe up to jump.
import type { Input } from '../shared/physics.ts';

export class Controls {
  readonly state: Input = { steer: 0, tuck: false, brake: false, slide: false };
  touch = matchMedia('(pointer: coarse)').matches;
  onKey: (k: string, e: KeyboardEvent) => void = () => {};
  private keys = new Set<string>();
  private fingers = new Map<number, -1 | 1>();
  private first: -1 | 1 = 1;
  private quiet = 0;
  private hop = false;
  private from = new Map<number, { y: number; t: number }>();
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
    });
    const side = (e: PointerEvent) => (e.clientX < innerWidth / 2 ? -1 : 1) as -1 | 1;
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      this.touch = true;
      const s = side(e);
      if (!this.fingers.size) this.first = s;
      this.fingers.set(e.pointerId, s);
      el.setPointerCapture?.(e.pointerId);
      this.from.set(e.pointerId, { y: e.clientY, t: e.timeStamp });
    });
    el.addEventListener('pointermove', (e) => {
      const f = this.from.get(e.pointerId);
      if (f && f.y - e.clientY > 34 && e.timeStamp - f.t < 300) {
        this.hop = true;
        this.from.delete(e.pointerId);
      }
    });
    for (const t of ['pointerup', 'pointercancel'] as const)
      el.addEventListener(t, (e) => {
        this.from.delete(e.pointerId);
        this.fingers.delete(e.pointerId);
        const [last] = this.fingers.values();
        if (last) this.first = last;
      });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    for (const t of ['touchstart', 'touchmove', 'gesturestart'])
      el.addEventListener(t, (e) => e.preventDefault(), { passive: false });
  }
  /** True once per jump. */
  takeHop() {
    const h = this.hop;
    this.hop = false;
    return h;
  }
  read(dt: number, air = false): Input {
    const k = this.keys,
      has = (...c: string[]) => c.some((x) => k.has(x)),
      s = this.state;
    s.steer = (has('ArrowRight', 'KeyD') ? 1 : 0) - (has('ArrowLeft', 'KeyA') ? 1 : 0);
    s.tuck = has('ArrowUp', 'KeyW');
    s.brake = has('ArrowDown', 'KeyS');
    s.slide = has('ShiftLeft', 'ShiftRight');
    if (this.fingers.size) {
      const v = [...this.fingers.values()],
        l = v.includes(-1),
        r = v.includes(1);
      s.slide = l && r;
      s.steer = l && r ? this.first : r ? 1 : -1;
      this.quiet = 0;
    } else if (this.touch && !k.size) {
      this.quiet += dt;
      s.tuck = this.quiet > 0.3 && !air;
    } // on phones you tuck by letting go
    // In the air both sides flip the bike.
    if (air && this.fingers.size && s.slide) {
      s.brake = true;
      s.slide = false;
      s.steer = 0;
    }
    return s;
  }
  reset() {
    this.quiet = 0;
    this.hop = false;
  }
}
