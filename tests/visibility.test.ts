import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { Visibility } from '../src/world/visibility.ts';

const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
const place = (x: number, z = -5) => new THREE.Matrix4().makeTranslation(x, 0, z);
function batch(xs: number[]) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), xs.length);
  new THREE.Scene().add(mesh);
  xs.forEach((x, i) => mesh.setMatrixAt(i, place(x)));
  return mesh;
}

test('culling respects the density limit and keeps tints in sync with visible instances', () => {
  const view = new Visibility();
  const mesh = batch([-20, 1, 20, 5.4, 0]);
  for (let i = 0; i < 5; i++) mesh.setColorAt(i, new THREE.Color(i, 0, 0));
  const matrices = mesh.instanceMatrix.array,
    colors = mesh.instanceColor!.array;
  view.add(mesh);
  mesh.count = 4;
  view.clip(camera);
  assert.equal(mesh.count, 2);
  assert.equal(mesh.instanceMatrix.array[12], 1);
  assert.equal(mesh.instanceMatrix.array[28], Math.fround(5.4)); // straddling the frame
  assert.deepEqual([...mesh.instanceColor!.array.slice(0, 6)], [1, 0, 0, 3, 0, 0]);
  view.restore();
  assert.equal(mesh.count, 4);
  assert.equal(mesh.instanceMatrix.array, matrices);
  assert.equal(mesh.instanceColor!.array, colors);
});

test('a moving batch outside the camera returns immediately and keeps its full shadow geometry', () => {
  const view = new Visibility();
  const mesh = batch([-20, 20]);
  mesh.frustumCulled = false;
  view.add(mesh, true);
  view.clip(camera);
  assert.equal(mesh.visible, false);
  view.restore();
  assert.equal(mesh.count, 2);
  assert.equal(mesh.visible, true);
  mesh.setMatrixAt(1, place(0));
  view.clip(camera);
  assert.equal(mesh.visible, true);
  assert.equal(mesh.count, 1);
  assert.equal(mesh.instanceMatrix.array[12], 0);
  view.restore();
  assert.equal(mesh.instanceMatrix.array[12], -20);
  assert.equal(mesh.count, 2);
});

test('only the instances in view are sent to the GPU, and the whole list again afterwards', () => {
  const view = new Visibility();
  const mesh = batch([-20, 1, 20, 0]);
  view.add(mesh);
  view.clip(camera);
  assert.deepEqual(mesh.instanceMatrix.updateRanges, [{ start: 0, count: 32 }]);
  view.restore();
  assert.deepEqual(mesh.instanceMatrix.updateRanges, []);
});

test('a batch that was taken away is left alone', () => {
  const view = new Visibility();
  const mesh = batch([-20, 0]);
  view.add(mesh, true);
  view.remove(mesh);
  view.clip(camera);
  assert.equal(mesh.count, 2);
});
