import * as THREE from 'three';
import { MaterialLibrary } from './MaterialLibrary';
import { PhysicsWorld } from '../engine/PhysicsWorld';

const blocks = [
  { x: 78.8, z: 31.7, width: 13.8, depth: 6.1, floors: 3, finish: 0 },
  { x: 95.1, z: 37.5, width: 17, depth: 8.5, floors: 4, finish: 1 },
  { x: 113, z: 41.9, width: 12, depth: 9, floors: 3, finish: 2 },
  { x: 78, z: 62.2, width: 13.5, depth: 8, floors: 3, finish: 2 },
  { x: 94, z: 66.2, width: 16, depth: 9.5, floors: 4, finish: 0 },
] as const;

/** Lower-detail residential blocks beyond the playable town frontage. */
export function buildUrbanBackdrop(group: THREE.Group, materials: MaterialLibrary, physics: PhysicsWorld): void {
  const plaster = materials.loadPolyHavenPBR('white_stucco_02', 3, 2.5);
  const tile = materials.loadPolyHavenPBR('clay_roof_tiles_02', 3, 1);
  const wall = ['#d3c7b1', '#dbd6c6', '#ba9c83'].map((color) => new THREE.MeshStandardMaterial({
    color, map: plaster.map, normalMap: plaster.normalMap,
    normalScale: new THREE.Vector2(0.27, 0.27), roughness: 0.94,
  }));
  const base = new THREE.MeshStandardMaterial({ color: '#897e6b', map: plaster.map, roughness: 0.95 });
  const trim = new THREE.MeshStandardMaterial({ color: '#b8af9e', roughness: 0.88 });
  const window = new THREE.MeshStandardMaterial({ color: '#465056', roughness: 0.43, envMapIntensity: 0.55 });
  const shutter = materials.getShutterMaterial();
  const roof = new THREE.MeshStandardMaterial({ color: '#a77a64', map: tile.map, roughness: 0.91 });
  const boxes = new Map<THREE.Material, Array<[number, number, number, number, number, number, number]>>();
  function box(mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, angle = 0): void {
    if (!boxes.has(mat)) boxes.set(mat, []);
    boxes.get(mat)!.push([x, y, z, w, h, d, angle]);
  }
  const storey = 2.84;
  for (const [i, block] of blocks.entries()) {
    const { x, z, width, depth, floors, finish } = block;
    const height = floors * storey + 0.08;
    box(wall[finish], x, height * 0.5, z, width, height, depth);
    box(base, x, 0.36, z, width + 0.06, 0.7, depth + 0.06);
    box(trim, x, height - 0.13, z, width + 0.42, 0.20, depth + 0.44);

    const half = depth * 0.5 + 0.25;
    const rise = 0.9 + depth * 0.10;
    const slope = Math.hypot(half, rise);
    for (const dir of [-1, 1]) {
      const roofPanel = new THREE.Mesh(new THREE.BoxGeometry(width + 0.65, 0.12, slope), roof);
      roofPanel.position.set(x, height + rise * 0.5, z + dir * half * 0.5);
      roofPanel.rotation.x = dir * Math.atan2(rise, half);
      roofPanel.receiveShadow = true;
      group.add(roofPanel);
    }
    const gable = new THREE.ShapeGeometry(new THREE.Shape([
      new THREE.Vector2(-depth / 2, 0), new THREE.Vector2(depth / 2, 0), new THREE.Vector2(0, rise),
    ]));
    for (const side of [-1, 1]) {
      const end = new THREE.Mesh(gable, wall[finish]);
      end.position.set(x + side * width * 0.5, height, z);
      end.rotation.y = side * Math.PI / 2;
      group.add(end);
    }
    for (let floor = 0; floor < floors; floor++) {
      const y = floor * storey + 1.53;
      const frontBays = Math.floor(width / 2.32);
      for (let bay = 0; bay < frontBays; bay++) {
        const px = x + ((bay + 0.5) / frontBays - 0.5) * (width - 0.62);
        for (const face of [-1, 1]) {
          const pz = z + face * (depth / 2 + 0.035);
          const h = floor === 0 ? 1.84 : 1.31;
          box(trim, px, y, pz, 1.39, h + 0.16, 0.10);
          box(window, px, y, pz + face * 0.058, 1.16, h, 0.043);
          box(trim, px, y - h / 2, pz + face * 0.078, 1.43, 0.081, 0.236);
          const cover = floor > 0 ? ((i + floor * 2 + bay + face * 3 + 15) % 4) * 0.26 : 0;
          if (cover) box(shutter, px, y + (h - cover) / 2, pz + face * 0.086, 1.15, cover, 0.025);
        }
      }
      for (const side of [-1, 1]) {
        for (const row of [-1, 1]) {
          const px = x + side * (width / 2 + 0.055);
          const pz = z + row * depth * 0.22;
          box(trim, px, y, pz, 1.15, 1.44, 0.12, Math.PI / 2);
          box(window, px + side * 0.065, y, pz, 0.93, 1.24, 0.025, Math.PI / 2);
        }
      }
    }
    physics.addStaticBox(`street_backdrop_${i}`, x, height / 2, z, width / 2, height / 2, depth / 2);
  }
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const dummy = new THREE.Object3D();
  for (const [material, entries] of boxes) {
    const mesh = new THREE.InstancedMesh(geometry, material, entries.length);
    entries.forEach(([x, y, z, width, height, depth, angle], index) => {
      dummy.position.set(x, y, z);
      dummy.rotation.y = angle;
      dummy.scale.set(width, height, depth);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}
