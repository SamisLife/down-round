import * as THREE from 'three';
import { L, Mesher } from './geo.ts';
import { cast } from './light.ts';
import { mat, shared } from './material.ts';
import { bellAngle } from './bell-motion.ts';

// A few broad studio lights and a dark floor reflected in turned brass.
// The moving highlights use only the surface normal and view direction.
function brass() {
  return new THREE.ShaderMaterial({
    uniforms: { uFilm: shared.uFilm },
    vertexShader: `varying vec3 n, eye; attribute vec3 color; varying vec3 tint;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        eye=-p.xyz; n=normalMatrix*normal; tint=color;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `varying vec3 n,eye,tint; uniform float uFilm;
      void main(){
        vec3 N=normalize(n), V=normalize(eye), r=reflect(-V,N);
        float rim=1.-max(0.,dot(N,V));
        float soft=0.5+0.5*r.y;
        float strip=pow(max(0.,dot(r,normalize(vec3(-.7,.32,.86)))),12.);
        float key=exp(-125.*(r.x+.57)*(r.x+.57))*smoothstep(-.5,.2,r.z);
        float edge=exp(-95.*(r.x-.76)*(r.x-.76));
        float line=exp(-55.*(r.y+.23)*(r.y+.23));
        vec3 c=tint*(.064+.49*soft*soft+1.06*strip+2.75*key+.94*edge+.25*line+.56*rim*rim)
          +vec3(.83,.85,1.)*(.6*key*key+.17*edge+.14*rim*rim);
        if(uFilm>.5) c=sqrt(c/(1.+c));
        else c=pow(c/(.46+c),vec3(.55));
        gl_FragColor=vec4(c,1.);
      }`,
  });
}

const lever = 0.405;
const up = new THREE.Vector3(0, 1, 0);
export class OpeningBell {
  private shell = new THREE.Group();
  private striker = new THREE.Group();
  private cord: THREE.Mesh;
  private anchor = new THREE.Vector3();
  private delta = new THREE.Vector3();
  readonly grip = new THREE.Vector3();

  constructor(root: THREE.Group) {
    const metal = brass(),
      body = new Mesher(),
      mount = new Mesher(),
      bob = new Mesher();
    const spindle = (m: Mesher, a: [number, number, number], b: [number, number, number], r: number, s = r) =>
      m.tube(a, b, r, s, '#df9c41', 16);
    const add = (parent: THREE.Group, m: Mesher) => parent.add(cast(new THREE.Mesh(m.build(), metal), 'solid', true));
    // Section from inside the dome, over the rolled lip and back up to the crown.
    const profile = [
      [0.001, -0.117],
      [0.078, -0.128],
      [0.106, -0.17],
      [0.125, -0.3],
      [0.146, -0.377],
      [0.186, -0.449],
      [0.225, -0.485],
      [0.25, -0.493],
      [0.259, -0.489],
      [0.26, -0.477],
      [0.254, -0.466],
      [0.227, -0.453],
      [0.196, -0.421],
      [0.182, -0.396],
      [0.183, -0.39],
      [0.182, -0.384],
      [0.175, -0.381],
      [0.153, -0.32],
      [0.136, -0.2],
      [0.133, -0.17],
      [0.139, -0.165],
      [0.138, -0.155],
      [0.13, -0.151],
      [0.12, -0.132],
      [0.096, -0.112],
      [0.048, -0.098],
      [0.041, -0.091],
      [0.041, -0.079],
      [0.001, -0.079],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    body.geometry(new THREE.LatheGeometry(profile, 48), (x, y, z) => {
      const r = Math.hypot(x, z);
      const k =
        (r < 0.13 && y < -0.17) || (r < 0.17 && y < -0.38) || (r < 0.226 && y < -0.45)
          ? 0.24
          : [0.381, 0.151, 0.466].some((h) => Math.abs(h + y) < 0.0001)
            ? 0.43
            : 1;
      return [k, 0.415 * k, 0.078 * k];
    });
    spindle(body, [0, -0.085, 0], [0, 0.018, 0], 0.033);
    spindle(body, [0, 0, 0], [-lever, 0, 0], 0.021, 0.013);
    spindle(body, [-lever, 0, 0], [-lever, -0.017, 0], 0.024);
    add(this.shell, body);
    spindle(bob, [0, -0.1, 0], [0, -0.417, 0], 0.009, 0.014);
    bob.geometry(new THREE.SphereGeometry(0.046, 14, 10).translate(0, -0.417, 0), () => [0.14, 0.077, 0.034]);
    add(this.striker, bob);
    this.shell.position.set(0.88, 2.01, 0.245);
    this.striker.position.copy(this.shell.position);
    root.add(this.shell, this.striker);

    // Place the bracket behind the swinging rim. Its shaft ends at the common pivot.
    spindle(mount, [1.17, 1.17, -0.055], [1.17, 1.202, -0.055], 0.112, 0.097);
    spindle(mount, [1.17, 1.202, -0.055], [1.17, 1.268, -0.055], 0.069, 0.036);
    spindle(mount, [1.17, 1.268, -0.055], [1.17, 2.012, -0.055], 0.031, 0.023);
    for (const y of [1.26, 1.29, 1.94, 1.975, 2.03])
      spindle(mount, [1.17, y, -0.055], [1.17, y + 0.014, -0.055], 0.043);
    spindle(mount, [1.17, 2.01, -0.055], [0.88, 2.01, -0.055], 0.03, 0.029);
    spindle(mount, [0.88, 2.01, -0.055], [0.88, 2.01, 0.282], 0.036);
    spindle(mount, [0.88, 2.01, 0.282], [0.88, 2.01, 0.292], 0.022);
    add(root, mount);
    const braid = new Mesher().use(L.NONE, 0.73);
    braid.tube([0, 0, 0], [0, 1, 0], 0.009, 0.009, '#a12d20', 8);
    braid.tube([0, -0.125, 0], [0, 0.06, 0], 0.016, 0.015, '#7c1b14', 10);
    for (const y of [-0.14, 0.06]) braid.tube([0, y, 0], [0, y + 0.015, 0], 0.022, 0.021, '#da9b41', 10);
    this.cord = new THREE.Mesh(braid.build(), mat());
    root.add(this.cord);
  }

  update(time: number) {
    const angle = bellAngle(time);
    this.shell.rotation.z = angle;
    this.striker.rotation.z = bellAngle(time, true);
    this.anchor.copy(this.shell.position);
    this.anchor.x -= lever * Math.cos(angle);
    this.anchor.y -= lever * Math.sin(angle);
    this.grip.copy(this.anchor);
    this.grip.y -= 0.407;
    this.grip.z -= 0.035;
  }

  hold(hand: THREE.Vector3, contact: number) {
    this.cord.position.copy(this.grip).lerp(hand, contact);
    this.delta.subVectors(this.anchor, this.cord.position);
    this.cord.scale.y = this.delta.length();
    this.cord.quaternion.setFromUnitVectors(up, this.delta.normalize());
  }
}
