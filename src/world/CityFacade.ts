import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MaterialLibrary } from './MaterialLibrary';

const relocatedBlocks = [
  {
    origin: new THREE.Vector2(44.2, 10.7),
    width: 13.11,
    depth: 23.75,
    axis: new THREE.Vector2(12.2, 4.8).normalize(),
    offset: new THREE.Vector3(37.5, 0, -13),
  },
  {
    origin: new THREE.Vector2(-32.72, -73.05),
    width: 32,
    depth: 14,
    axis: new THREE.Vector2(32, -3.84).normalize(),
    offset: new THREE.Vector3(12, 0, 0),
  },
];

const facadeFinishes = {
  Stucco_CoastalWht: ['white_stucco_02', '#f4eee3', 2.4, 2.4, 0.26],
  Stucco_Cream: ['white_stucco_02', '#edddbc', 2.4, 2.4, 0.25],
  Stucco_IceWhite: ['white_stucco_02', '#e3e7e5', 2.4, 2.4, 0.24],
  Plaster_Peach: ['white_stucco_02', '#e6bb9d', 2.4, 2.4, 0.32],
  Plaster_OchreSand: ['white_stucco_02', '#d2bd9a', 2.4, 2.4, 0.31],
  Plaster_Terracotta: ['white_stucco_02', '#c38d74', 2.4, 2.4, 0.34],
  Trim_Terracotta: ['white_stucco_02', '#b88062', 2, 2, 0.26],
  Trim_Limestone: ['white_stucco_02', '#e3daca', 2, 2, 0.24],
  Plinth_Granite: ['brick_wall_02', '#beb1a1', 1.8, 1.31, 0.44],
  Plinth_Sandstone: ['brick_wall_02', '#d4c7b1', 1.8, 1.31, 0.38],
} as const;

type AwningFinish = 'marine' | 'clay' | 'sand';

export interface BuildingColliderBox {
  center: THREE.Vector3;
  halfSize: THREE.Vector3;
  yaw: number;
}

/** Recover the individual parts of an asset exported as one primitive per material. */
function connectedParts(geometry: THREE.BufferGeometry): number[][] {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const parent = Int32Array.from({ length: position.count }, (_, i) => i);
  const representative = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const join = (a: number, b: number) => {
    parent[representative(a)] = representative(b);
  };

  // Draco preserves duplicate positions across hard normals and UV seams.
  const byPosition = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const key = `${position.getX(i)},${position.getY(i)},${position.getZ(i)}`;
    const previous = byPosition.get(key);
    if (previous === undefined) byPosition.set(key, i);
    else join(previous, i);
  }
  const count = index?.count ?? position.count;
  for (let i = 0; i < count; i += 3) {
    const a = index?.getX(i) ?? i;
    join(a, index?.getX(i + 1) ?? i + 1);
    join(a, index?.getX(i + 2) ?? i + 2);
  }
  const parts = new Map<number, number[]>();
  for (let i = 0; i < position.count; i++) {
    const id = representative(i);
    const part = parts.get(id);
    if (part) part.push(i);
    else parts.set(id, [i]);
  }
  return [...parts.values()];
}

function separateStreetFootprint(mesh: THREE.Mesh, parts: readonly number[][], shape: typeof relocatedBlocks[number]): void {
  const position = mesh.geometry.getAttribute('position');
  const normals = mesh.geometry.getAttribute('normal');
  const inverse = mesh.matrixWorld.clone().invert();
  const translation = shape.offset.clone().applyMatrix3(new THREE.Matrix3().setFromMatrix4(inverse));
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();
  let moved = false;
  for (const part of parts) {
    let minU = Infinity;
    let minV = Infinity;
    let maxU = -Infinity;
    let maxV = -Infinity;
    let wallAxis = false;
    for (const i of part) {
      point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      const x = point.x - shape.origin.x;
      const z = point.z - shape.origin.y;
      const u = x * shape.axis.x + z * shape.axis.y;
      const v = -x * shape.axis.y + z * shape.axis.x;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
      if (normals && !wallAxis) {
        normal.fromBufferAttribute(normals, i).applyMatrix3(normalMatrix);
        const horizontal = Math.hypot(normal.x, normal.z);
        const along = Math.abs(normal.x * shape.axis.x + normal.z * shape.axis.y);
        const across = Math.abs(-normal.x * shape.axis.y + normal.z * shape.axis.x);
        wallAxis = horizontal > 0.15 && Math.max(along, across) > 0.9995 * horizontal;
      }
    }
    const u = (minU + maxU) * 0.5;
    const v = (minV + maxV) * 0.5;
    // Include balcony projections, and use the façade's angle to keep the neighboring blocks in place.
    if (!wallAxis || u < -2 || u > shape.width + 2 || v < -2 || v > shape.depth + 2) continue;
    for (const i of part) {
      point.fromBufferAttribute(position, i).add(translation);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    moved = true;
  }
  if (moved) position.needsUpdate = true;
}

/** The city model includes one plain interior shell per building, without balcony projections. */
function fitBuildingBoxes(mesh: THREE.Mesh, parts: readonly number[][]): BuildingColliderBox[] {
  const normal = mesh.geometry.getAttribute('normal');
  if (!normal) return [];
  const position = mesh.geometry.getAttribute('position');
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const boxes: BuildingColliderBox[] = [];
  for (const part of parts) {
    const side = new THREE.Vector3();
    const sample = new THREE.Vector3();
    for (const index of part) {
      sample.fromBufferAttribute(normal, index).applyMatrix3(normalMatrix).normalize();
      if (Math.abs(sample.y) < 0.06 && Math.abs(sample.x) > Math.abs(side.x)) side.copy(sample);
    }
    if (side.lengthSq() < 0.5) continue;
    side.y = 0;
    side.normalize();
    if (side.x < 0) side.negate();
    let yaw = -Math.atan2(side.z, side.x);
    const snappedYaw = Math.round(yaw / (Math.PI / 4)) * (Math.PI / 4);
    if (Math.abs(yaw - snappedYaw) < 0.004) {
      yaw = snappedYaw;
      side.set(Math.cos(yaw), 0, -Math.sin(yaw));
    }
    const depth = new THREE.Vector3(-side.z, 0, side.x);
    const local = new THREE.Box3();
    const world = new THREE.Vector3();
    for (const index of part) {
      world.fromBufferAttribute(position, index).applyMatrix4(mesh.matrixWorld);
      local.expandByPoint(sample.set(world.dot(side), world.y, world.dot(depth)));
    }
    const halfSize = local.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    if (Math.min(halfSize.x, halfSize.y, halfSize.z) < 1) continue;
    const midpoint = local.getCenter(sample);
    const center = side.clone().multiplyScalar(midpoint.x).addScaledVector(depth, midpoint.z);
    center.y = midpoint.y;
    boxes.push({ center, halfSize, yaw });
  }
  return boxes;
}

function mapFacadeInMetres(mesh: THREE.Mesh, width: number, height: number): void {
  const position = mesh.geometry.getAttribute('position');
  const normal = mesh.geometry.getAttribute('normal');
  if (!normal) return;
  const uv = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
  const weather = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    n.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix);
    const planLength = Math.hypot(n.x, n.z);
    if (Math.abs(n.y) > 0.7 || planLength < 0.1) {
      uv.setXY(i, p.x / width, -p.z / height);
    } else {
      uv.setXY(i, (p.x * n.z - p.z * n.x) / (planLength * width), p.y / height);
    }
    const groundWear = 1 - 0.16 * Math.exp(-Math.max(0, p.y) * 1.5);
    const ageing = 0.972 + 0.028 * Math.cos(p.x * 0.38 + p.z * 0.22) * Math.sin(p.y * 0.63 + p.z * 0.57);
    weather.setXYZ(i, groundWear * ageing, groundWear * ageing, groundWear * ageing);
  }
  mesh.geometry.setAttribute('uv', uv);
  mesh.geometry.setAttribute('color', weather);
}

const clothColors: Record<AwningFinish, [string, string, string]> = {
  marine: ['#536d77', '#ddd3b9', '#9caa9f'],
  clay: ['#9d5a48', '#e7d4b8', '#bd927b'],
  sand: ['#c5ad87', '#e5d8bf', '#857d67'],
};

function awningFabric(finish: AwningFinish): THREE.MeshStandardMaterial {
  const [canvas, context] = makeCanvas(384, 96);
  const [main, stripe, edge] = clothColors[finish];
  context.fillStyle = main;
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (let x = 14; x < canvas.width; x += 32) {
    context.fillStyle = edge;
    context.fillRect(x - 3, 0, 9, canvas.height);
    context.fillStyle = stripe;
    context.fillRect(x - 1, 0, 5, canvas.height);
  }
  for (let x = 0; x < canvas.width; x += 2) {
    context.fillStyle = x % 4 ? 'rgba(255,255,255,0.07)' : 'rgba(20,15,12,0.085)';
    context.fillRect(x, 0, 1, canvas.height);
  }
  for (let y = 0; y < canvas.height; y += 2) {
    context.fillStyle = y % 4 ? 'rgba(255,255,255,0.08)' : 'rgba(20,15,12,0.07)';
    context.fillRect(0, y, canvas.width, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return new THREE.MeshStandardMaterial({
    name: `Canvas ${finish}`, map: tex, roughness: 0.98, side: THREE.DoubleSide,
  });
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext('2d')!];
}

function makeClothPanel(
  across: number,
  down: number,
  vertex: (u: number, v: number) => [number, number, number],
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const faces: number[] = [];
  for (let y = 0; y <= down; y++) {
    for (let x = 0; x <= across; x++) {
      const u = x / across;
      const v = y / down;
      pos.push(...vertex(u, v));
      uv.push(u, 1 - v);
      if (y === down || x === across) continue;
      const a = y * (across + 1) + x;
      const b = a + across + 1;
      faces.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  return geometry;
}

class AwningBatch {
  private readonly fabrics: Record<AwningFinish, THREE.BufferGeometry[]> = { marine: [], clay: [], sand: [] };
  private readonly iron: THREE.BufferGeometry[] = [];

  add(mesh: THREE.Mesh, components: readonly number[][], isMarine: boolean): void {
    const pos = mesh.geometry.getAttribute('position');
    for (const part of components) {
      const pts = part.map((i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
      const box = new THREE.Box3().setFromPoints(pts);
      // The old front strip has a different height band. Each remaining sloped panel is one awning.
      if (box.max.y - box.min.y < 0.29) continue;
      const high = pts.filter((p) => p.y > box.max.y - 0.055);
      const low = pts.filter((p) => p.y < box.min.y + 0.055);
      const rear = new THREE.Box3().setFromPoints(high).getCenter(new THREE.Vector3());
      const front = new THREE.Box3().setFromPoints(low).getCenter(new THREE.Vector3());
      const outward = front.clone().sub(rear);
      outward.y = 0;
      const originalDepth = outward.length();
      if (originalDepth < 0.35 || originalDepth > 1.7) continue;
      outward.normalize();
      const right = new THREE.Vector3(outward.z, 0, -outward.x);
      const highU = high.map((p) => p.clone().sub(rear).dot(right));
      const width = Math.max(...highU) - Math.min(...highU);
      if (width < 1 || width > 4.5) continue;
      const isShop = rear.y < 3.2;
      // Upper floors keep a sparse selection of projecting shades with enough space below.
      if (!isShop && ((Math.round(rear.x * 2) + Math.round(rear.z * 3)) & 3) !== 0) continue;
      const finish = Math.abs(Math.round(rear.x * 3 + rear.z * 2)) % 5 === 0 ? 'sand' : isMarine ? 'marine' : 'clay';
      this.build(rear, outward, right, width, originalDepth, rear.y - front.y, finish, isShop);
    }
  }

  private build(
    rear: THREE.Vector3, outward: THREE.Vector3, right: THREE.Vector3,
    width: number, depth: number, drop: number, finish: AwningFinish, shop: boolean,
  ): void {
    const matrix = new THREE.Matrix4().makeBasis(right, new THREE.Vector3(0, 1, 0), outward);
    matrix.setPosition(rear);
    const panel = makeClothPanel(24, 5, (u, t) => {
      const x = (u - 0.5) * width;
      const sag = Math.sin(Math.PI * t) * (0.055 + 0.006 * Math.cos(Math.PI * 12 * u));
      return [x, -drop * t - sag, depth * t];
    });
    this.fabrics[finish].push(panel.applyMatrix4(matrix));

    const valance = makeClothPanel(48, 1, (u, t) => [
      (u - 0.5) * width,
      -drop + 0.014 - t * ((shop ? 0.16 : 0.095) + 0.031 * Math.abs(Math.sin(u * Math.PI * 12))),
      depth + 0.017 + t * 0.009 * Math.sin(u * Math.PI * 12),
    ]);
    this.fabrics[finish].push(valance.applyMatrix4(matrix));

    const bar = (x: number, y: number, z: number, w: number, h: number, d: number) => {
      this.iron.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z).applyMatrix4(matrix));
    };
    bar(0, 0.016, -0.035, width + 0.08, 0.09, 0.105);
    bar(0, -drop - 0.007, depth, width + 0.033, 0.038, 0.038);
    for (const side of [-1, 1]) {
      const x = side * width * 0.39;
      bar(x, -0.09, -0.11, 0.115, 0.26, 0.21);
      const start = new THREE.Vector3(x, -0.22, -0.07);
      const knee = new THREE.Vector3(x * 0.76, -drop - 0.10, depth * 0.46);
      const end = new THREE.Vector3(x * 0.91, -drop - 0.022, depth - 0.028);
      for (const [a, b] of [[start, knee], [knee, end]]) {
        const dir = b.clone().sub(a);
        const arm = new THREE.BoxGeometry(0.033, dir.length(), 0.037);
        arm.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
        const center = a.clone().lerp(b, 0.5);
        this.iron.push(arm.translate(center.x, center.y, center.z).applyMatrix4(matrix));
      }
    }
  }

  attach(city: THREE.Object3D): void {
    const attachBatch = (parts: THREE.BufferGeometry[], material: THREE.Material) => {
      if (!parts.length) return;
      const joined = mergeGeometries(parts);
      parts.forEach((g) => g.dispose());
      if (!joined) return;
      const mesh = new THREE.Mesh(joined, material);
      mesh.name = material.name;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      city.add(mesh);
    };
    for (const finish of Object.keys(this.fabrics) as AwningFinish[]) {
      if (this.fabrics[finish].length) attachBatch(this.fabrics[finish], awningFabric(finish));
    }
    attachBatch(this.iron, new THREE.MeshStandardMaterial({
      name: 'Awning rollers and brackets', color: '#66645f', roughness: 0.55, metalness: 0.32,
    }));
  }
}

export function refitCityFacades(city: THREE.Object3D, materials: MaterialLibrary): BuildingColliderBox[] {
  const awnings = new AwningBatch();
  const buildingBoxes: BuildingColliderBox[] = [];
  const finishes = new Map<string, THREE.MeshStandardMaterial>();
  const railFinish = new THREE.MeshStandardMaterial({ color: '#424443', roughness: 0.56, metalness: 0.32 });
  const frameFinish = new THREE.MeshStandardMaterial({ color: '#3d4241', roughness: 0.54, metalness: 0.25 });
  city.updateMatrixWorld(true);
  city.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const name = mesh.material.name;
    if (name.startsWith('Balc_Foliage') || name.startsWith('Balc_TerracottaPot') || name.startsWith('Roundabout_') || name === 'Shop_PharmCross') {
      mesh.visible = false;
      return;
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const finish = facadeFinishes[name as keyof typeof facadeFinishes];
    const isAwning = name.startsWith('Shop_Awning');
    const isBuilding = !name.startsWith('Bridge_') && !name.startsWith('Marjal_');
    if (isBuilding) {
      mesh.geometry = mesh.geometry.clone();
      const components = connectedParts(mesh.geometry);
      for (const shape of relocatedBlocks) separateStreetFootprint(mesh, components, shape);
      if (name === 'Win_Interior') buildingBoxes.push(...fitBuildingBoxes(mesh, components));
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
      if (isAwning) {
        awnings.add(mesh, components, name.endsWith('Blue'));
        mesh.visible = false;
        mesh.geometry.dispose();
        return;
      }
    }
    if (finish) {
      const [texture, color, width, height, normalStrength] = finish;
      let material = finishes.get(name);
      if (!material) {
        const pbr = materials.loadPolyHavenPBR(texture);
        material = new THREE.MeshStandardMaterial({
          name, color, map: pbr.map, normalMap: pbr.normalMap, roughnessMap: pbr.roughnessMap,
          normalScale: new THREE.Vector2(normalStrength, normalStrength),
          roughness: 0.94, envMapIntensity: 0.55, vertexColors: true,
        });
        finishes.set(name, material);
      }
      mapFacadeInMetres(mesh, width, height);
      mesh.material = material;
    } else if (name === 'Win_Glass') {
      mesh.material = materials.getBuildingGlassMaterial();
    } else if (name === 'Shop_Interior') {
      mesh.material = materials.getShopfrontGlassMaterial();
    } else if (name === 'Win_Persiana') {
      mesh.material = materials.getShutterMaterial();
    } else if (name === 'Win_FrameDark') {
      mesh.material = frameFinish;
    } else if (name === 'Balc_IronRail') {
      mesh.material = railFinish;
    }
  });
  awnings.attach(city);
  return buildingBoxes;
}
