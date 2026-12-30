// A weighted yoke and a loose iron striker share a pivot. Integrate once at
// fixed intervals so a long frame never skips a contact or changes its time.
export const RING = 2.9;
const HZ = 240,
  LIMIT = 0.375,
  DURATION = 9;
const shell = new Float32Array(HZ * DURATION),
  iron = new Float32Array(shell.length);
export const strikes: { at: number; speed: number }[] = [];

function simulate() {
  let angle = 0,
    speed = 0,
    bob = 0,
    velocity = 0;
  // Two deliberate pulls and one lighter tug on the lever.
  const pulls = [
    [0, 37],
    [1.14, 23],
    [2.24, 16],
  ];
  for (let i = 1; i < shell.length; i++) {
    const t = i / HZ;
    let torque = 0;
    for (const [start, force] of pulls) {
      const phase = (t - start) / 0.18;
      if (phase > 0 && phase < 1) torque += force * Math.sin(Math.PI * phase);
    }
    speed += (torque - 32 * Math.sin(angle) - 2.6 * speed) / HZ;
    velocity += (-23.4 * Math.sin(bob) - 1.7 * velocity) / HZ;
    angle += speed / HZ;
    bob += velocity / HZ;
    const side = Math.sign(bob - angle);
    if (Math.abs(bob - angle) > LIMIT) {
      bob = angle + side * LIMIT;
      const impact = (velocity - speed) * side;
      if (impact > 0) {
        // Normal impulse with a light clapper and a partly elastic rebound.
        const impulse = (1.43 * impact * side) / 1.085;
        velocity -= impulse;
        speed += impulse * 0.085;
        if (impact > 0.65) strikes.push({ at: t, speed: impact });
      }
    }
    shell[i] = angle;
    iron[i] = bob;
  }
  const start = RING - strikes[0].at;
  for (const hit of strikes) hit.at += start;
  return start;
}
const start = simulate();
export function bellAngle(time: number, clapper = false) {
  const data = clapper ? iron : shell;
  const frame = (time - start) * HZ;
  if (frame <= 0 || frame >= data.length - 1) return 0;
  const i = Math.floor(frame);
  return data[i] + (data[i + 1] - data[i]) * (frame - i);
}
