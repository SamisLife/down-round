// Three.js tests an InstancedMesh as one object. A long street can put all
// the pedestrians or a whole bank of grass in view just for one instance.
import * as THREE from 'three';

const transform = new THREE.Matrix4();
const sphere = new THREE.Sphere();

class Batch {
  private bounds: Float32Array;
  private matrices: Float32Array;
  private colors?: Float32Array;
  private count = 0;
  private clipped = false;
  readonly mesh: THREE.InstancedMesh;
  private readonly moving: boolean;
  private readonly padding: number;
  private planes: THREE.Plane[] = [];

  constructor(mesh: THREE.InstancedMesh, moving: boolean, padding: number) {
    this.mesh = mesh;
    this.moving = moving;
    this.padding = padding;
    const n = mesh.instanceMatrix.count;
    this.bounds = new Float32Array(n * 4);
    this.matrices = new Float32Array(n * 16);
    if (mesh.instanceColor) this.colors = new Float32Array(n * 3);
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    if (moving) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    } else {
      if (!mesh.boundingSphere) mesh.computeBoundingSphere();
      this.measure(n);
    }
  }

  private measure(n: number) {
    for (let i = 0; i < n; i++) {
      this.mesh.getMatrixAt(i, transform);
      sphere.copy(this.mesh.geometry.boundingSphere!).applyMatrix4(transform);
      sphere.center.toArray(this.bounds, i * 4);
      this.bounds[i * 4 + 3] = sphere.radius + this.padding + 0.01;
    }
  }

  // Keep order, including the original prefix selected by the grass density setting.
  clip(view: THREE.Frustum) {
    const mesh = this.mesh,
      n = mesh.count;
    if (!n || !mesh.visible || !mesh.parent?.visible) return false;
    // Only test the planes cutting through this batch. Distant blocks
    // often need no per-instance work at all.
    const planes = this.planes;
    planes.length = 0;
    if (this.moving) {
      this.measure(n);
      planes.push(...view.planes);
    } else {
      const group = mesh.boundingSphere!;
      const radius = group.radius + this.padding + 0.01;
      for (const plane of view.planes) {
        const d = plane.distanceToPoint(group.center);
        if (d < -radius) return false; // Three already rejects the full mesh.
        if (d < radius) planes.push(plane);
      }
      if (!planes.length) return false;
    }
    const bounds = this.bounds,
      matrices = mesh.instanceMatrix.array,
      colors = mesh.instanceColor?.array;
    let kept = 0;
    instances: for (let i = 0; i < n; i++) {
      const offset = i * 4;
      const x = bounds[offset],
        y = bounds[offset + 1],
        z = bounds[offset + 2],
        radius = bounds[offset + 3];
      for (let k = 0; k < planes.length; k++) {
        const p = planes[k],
          normal = p.normal;
        if (normal.x * x + normal.y * y + normal.z * z + p.constant < -radius) continue instances;
      }
      for (let j = 0; j < 16; j++) this.matrices[kept * 16 + j] = matrices[i * 16 + j];
      if (colors && this.colors) for (let j = 0; j < 3; j++) this.colors[kept * 3 + j] = colors[i * 3 + j];
      kept++;
    }
    if (kept === n) return false;
    this.count = n;
    mesh.count = kept;
    if (!kept) mesh.visible = false;
    this.clipped = true;
    if (kept) this.swap();
    return true;
  }

  // Reuse the same GPU buffers. Both swaps mark them dirty so the next
  // render, including a reflection bake, always receives the right data.
  private swap() {
    const { instanceMatrix, instanceColor } = this.mesh;
    const m = instanceMatrix.array;
    instanceMatrix.array = this.matrices;
    this.matrices = m as Float32Array;
    this.send(instanceMatrix);
    if (instanceColor && this.colors) {
      const c = instanceColor.array;
      instanceColor.array = this.colors;
      this.colors = c as Float32Array;
      this.send(instanceColor);
    }
  }

  // Only what will be drawn has to reach the GPU.
  private send(a: THREE.InstancedBufferAttribute) {
    a.clearUpdateRanges();
    if (this.clipped) a.addUpdateRange(0, this.mesh.count * a.itemSize);
    a.needsUpdate = true;
  }

  restore() {
    this.clipped = false;
    if (this.mesh.count) this.swap();
    this.mesh.visible = true;
    this.mesh.count = this.count;
  }
}

/** World-space batches with only matrix and optional tint per instance.
 * Shadow maps, reflections and animation always see the complete arrays. */
export class Visibility {
  private batches: Batch[] = [];
  private clipped: Batch[] = [];
  private view = new THREE.Frustum();
  private vp = new THREE.Matrix4();

  add(mesh: THREE.InstancedMesh, moving = false, padding = 0) {
    this.batches.push(new Batch(mesh, moving, padding));
  }

  remove(mesh: THREE.InstancedMesh) {
    this.batches = this.batches.filter((b) => b.mesh !== mesh);
  }

  clip(cam: THREE.Camera) {
    cam.updateMatrixWorld();
    this.view.setFromProjectionMatrix(this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const batch of this.batches) if (batch.clip(this.view)) this.clipped.push(batch);
  }

  restore() {
    for (const batch of this.clipped) batch.restore();
    this.clipped.length = 0;
  }
}
