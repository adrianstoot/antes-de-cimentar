import * as THREE from 'three';
import { ACCESS_POINTS, SITE_POLYGON } from '../simulation/SiteLayout';
import { MaterialLibrary } from './MaterialLibrary';
import {
  RIO_CENTER, RIO_JUNCTION_Z, RIO_ORIGIN, RIO_STRAIGHT_START_X, RIO_WIDTH, SIDEWALK_SURFACE_Y, STREET_SURFACE_Y,
  ULLAL_CENTER, ULLAL_NORTH_STRAIGHT_Z, ULLAL_WIDTH, rioWorldPoint, streetPoint,
} from './StreetPlan';

type PlanPoint = readonly [x: number, z: number];
type Axis = THREE.Curve<THREE.Vector3>;
const ROAD = STREET_SURFACE_Y;
const WALK = SIDEWALK_SURFACE_Y;
const HALF_ULLAL = ULLAL_WIDTH / 2;
const HALF_RIO = RIO_WIDTH / 2;
const ULLAL_CROSSINGS = [-31.5, -13, 18.5];
const RIO_CROSSINGS = [-13.5, 14.5];

export function buildUrbanStreets(group: THREE.Group, materials: MaterialLibrary): (x: number, z: number) => number {
  const asphalt = materials.getAsphalt(1, 1);
  const pavers = materials.getSidewalk(1, 1);
  const kerb = materials.getGraniteCurb(1, 1);
  const paving = materials.loadPolyHavenPBR('concrete_tiles_02');
  const plaza = new THREE.MeshStandardMaterial({
    map: paving.map, normalMap: paving.normalMap, normalScale: new THREE.Vector2(0.25, 0.25),
    roughnessMap: paving.roughnessMap, roughness: 0.9, color: '#b8afa0',
  });
  const subgrade = materials.loadPolyHavenPBR('dirt_aerial_02');
  const verge = new THREE.MeshStandardMaterial({
    map: subgrade.map, normalMap: subgrade.normalMap, normalScale: new THREE.Vector2(0.12, 0.12),
    roughness: 0.98, color: '#a69a7c',
  });
  const planting = verge.clone();
  planting.color.set('#73764f');
  verge.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      #ifdef USE_MAP
        mat2 rotated = mat2(0.63, -0.78, 0.78, 0.63);
        vec3 soil = texture2D(map, vMapUv).rgb;
        vec3 mixedSoil = mix(soil, texture2D(map, rotated * vMapUv * 0.73 + vec2(0.32, 0.69)).rgb, 0.64);
        float grit = dot(mixedSoil, vec3(0.30, 0.59, 0.11));
        float cover = 0.48 + 0.17 * sin(0.81 * vMapUv.x + cos(vMapUv.y * 0.42))
                           + 0.12 * cos(0.73 * vMapUv.y - 0.35 * vMapUv.x);
        vec3 tones = mix(vec3(0.38, 0.36, 0.29), vec3(0.28, 0.32, 0.23), cover);
        diffuseColor.rgb *= tones * (0.84 + 0.43 * grit);
      #endif
    `);
  };
  verge.customProgramCacheKey = () => 'urban-verge-photo-mix';
  const walkable: THREE.Mesh[] = [];

  const addSurface = (geometry: THREE.BufferGeometry, mat: THREE.Material, tile: number): THREE.Mesh => {
    const position = geometry.getAttribute('position');
    const uv = new Float32Array(position.count * 2);
    for (let i = 0; i < position.count; i++) {
      uv[i * 2] = position.getX(i) / tile;
      uv[i * 2 + 1] = -position.getZ(i) / tile;
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute('uv1', geometry.getAttribute('uv'));
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  const shape = (points: readonly PlanPoint[]): THREE.Shape => new THREE.Shape(
    points.map(([x, z]) => new THREE.Vector2(x, -z)),
  );
  const region = (
    points: readonly PlanPoint[], y: number, mat: THREE.Material, tile: number,
    holes: readonly (readonly PlanPoint[])[] = [],
  ): void => {
    const outline = shape(points);
    outline.holes = holes.map((hole) => shape(hole));
    const g = new THREE.ShapeGeometry(outline);
    g.rotateX(-Math.PI / 2);
    g.translate(0, y, 0);
    const mesh = addSurface(g, mat, tile);
    if (y >= ROAD) walkable.push(mesh);
  };

  const rect = (x0: number, z0: number, x1: number, z1: number, y: number, mat: THREE.Material, tile: number) =>
    region([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y, mat, tile);

  const ribbon = (
    axis: Axis, start: number, end: number, a: number, b: number, mat: THREE.Material, tile: number,
    grade: (x: number, z: number, offset: number) => number, face = false,
  ): void => {
    const segments = Math.ceil((end - start) / 0.48);
    const xyz: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const d = THREE.MathUtils.lerp(start, end, i / segments);
      for (const offset of [a, b]) {
        const p = streetPoint(axis, d, offset);
        // Two existing façades taper toward Ullal. Tuck the eastern kerb in at those points.
        if (axis === ULLAL_CENTER && offset < -4.5) {
          const inset = (z: number) => 0.19 * (1 - THREE.MathUtils.smoothstep(Math.abs(p.z - z), 0.7, 2.8));
          p.x -= Math.max(inset(-37.1), inset(47.35));
        }
        const y = grade(p.x, p.z, offset);
        xyz.push(p.x, face && offset === b ? ROAD - 0.009 : y, p.z);
      }
      if (i === segments) continue;
      const k = i * 2;
      indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    geometry.setIndex(indices);
    const mesh = addSurface(geometry, mat, tile);
    if (!face) walkable.push(mesh);
  };

  const kerbFace = new THREE.MeshStandardMaterial({
    color: '#8a8378', map: kerb.map, roughness: 0.96, side: THREE.DoubleSide,
  });
  const curbWidth = 0.16;
  const ullalLength = ULLAL_CENTER.getLength();
  const rioLength = RIO_CENTER.getLength();
  const ullalDist = (z: number) => ULLAL_CENTER.curves[0].getLength() + ULLAL_CENTER.curves[1].getLength() + z - ULLAL_NORTH_STRAIGHT_Z;
  const rioDist = (localX: number) => RIO_CENTER.curves.slice(0, 3).reduce((sum, curve) => sum + curve.getLength(), 0) + localX - RIO_STRAIGHT_START_X;

  // The earth platform excludes the excavation and the lagoon. Asphalt only covers the roadway.
  region([[-187, -182], [177, -182], [177, 179], [-187, 179]], -0.035, verge, 6, [
    SITE_POLYGON.map(({ x, z }) => [x, z] as const),
    [[-74, -36], [-56.5, -36], [-56.5, 0], [-41.5, 0], [-41.5, 52], [-74, 52]],
  ]);
  ribbon(ULLAL_CENTER, 0, ullalLength, -HALF_ULLAL, HALF_ULLAL, asphalt, 4.2, () => ROAD);
  // Cut at the edge of Ullal to avoid overlapping asphalt or a height seam at the junction.
  ribbon(RIO_CENTER, HALF_ULLAL, rioLength, -HALF_RIO, HALF_RIO, asphalt, 4.2, () => ROAD);
  for (const [axis, start, end, edge] of [
    [ULLAL_CENTER, 0, ullalLength, HALF_ULLAL], [ULLAL_CENTER, 0, ullalLength, -HALF_ULLAL],
    [RIO_CENTER, HALF_ULLAL, rioLength, HALF_RIO], [RIO_CENTER, HALF_ULLAL, rioLength, -HALF_RIO],
  ] as const) {
    const lip = edge + Math.sign(edge) * 0.09;
    ribbon(axis, start, end, Math.min(edge, lip), Math.max(edge, lip), asphalt, 4.2, () => ROAD - 0.006);
  }

  const ramp = (coord: number, positions: readonly number[]) =>
    Math.min(1, ...positions.map((center) => THREE.MathUtils.smoothstep(Math.abs(coord - center), 1.38, 2.45)));
  const walk = (
    axis: Axis, start: number, end: number, edge: number, outer: number,
    grade: (x: number, z: number, offset: number) => number,
  ) => {
    const curb = edge + Math.sign(outer - edge) * curbWidth;
    ribbon(axis, start, end, Math.min(edge, curb), Math.max(edge, curb), kerb, 1.25, grade);
    ribbon(axis, start, end, Math.min(curb, outer), Math.max(curb, outer), pavers, 1.85, grade);
    // Both samples follow the road-edge curve. The second pair of vertices forms the exposed riser.
    ribbon(axis, start, end, edge, edge, kerbFace, 1.25, grade, true);
  };
  const ullalGrade = (x: number, z: number, offset: number) => {
    const crossing = ramp(z, ULLAL_CROSSINGS);
    const gate = offset < 0
      ? THREE.MathUtils.smoothstep(Math.abs(z - ACCESS_POINTS.vehicleGate.z), 2.68, 3.8) : 1;
    const across = THREE.MathUtils.smoothstep(Math.abs(offset) - HALF_ULLAL, 0.1, 1.8);
    return ROAD + 0.008 + (WALK - ROAD - 0.008) * Math.max(Math.min(crossing, gate), across * 0.82);
  };
  const rioGrade = (x: number, z: number, offset: number) => {
    const localX = (x - RIO_ORIGIN.x + z - RIO_ORIGIN.z) * Math.SQRT1_2;
    const across = THREE.MathUtils.smoothstep(Math.abs(offset) - HALF_RIO, 0.1, 1.9);
    return ROAD + 0.008 + (WALK - ROAD - 0.008) * Math.max(ramp(localX, RIO_CROSSINGS), across * 0.82);
  };
  walk(ULLAL_CENTER, 0, ullalLength, HALF_ULLAL, HALF_ULLAL + 2.27, ullalGrade);
  for (const [from, to] of [[0, ullalDist(RIO_JUNCTION_Z - HALF_RIO)], [ullalDist(RIO_JUNCTION_Z + HALF_RIO), ullalLength]]) {
    walk(ULLAL_CENTER, from, to, -HALF_ULLAL, -HALF_ULLAL - 1.95, ullalGrade);
  }
  // The two ends return into Ullal's pavement at the same grade. Río's curb meets at the carriageway edge.
  for (const [edge, outer] of [[-HALF_RIO, -6.8], [HALF_RIO, 5.2]]) {
    walk(RIO_CENTER, 6.7, rioLength, edge, outer, rioGrade);
    const a = streetPoint(RIO_CENTER, HALF_ULLAL, edge);
    const b = streetPoint(RIO_CENTER, 6.7, edge);
    const c = streetPoint(RIO_CENTER, 6.7, edge + Math.sign(outer) * curbWidth);
    const d = streetPoint(RIO_CENTER, HALF_ULLAL, edge + Math.sign(outer) * curbWidth);
    region([[a.x, a.z], [b.x, b.z], [c.x, c.z], [d.x, d.z]], WALK + 0.001, kerb, 1.25);
    const cornerEdge = streetPoint(RIO_CENTER, 6.7, outer);
    // This short fan extends beyond the end of Ullal's paving only where Río's pavement is wider.
    if (Math.abs(outer - edge) > 1.95) region([
      [-23.95, a.z + Math.sign(outer) * 1.94], [cornerEdge.x, a.z + Math.sign(outer) * 1.94],
      [cornerEdge.x, cornerEdge.z], [-23.95, cornerEdge.z],
    ], WALK - 0.001, pavers, 1.85);
  }

  // Paved frontages are continuous around the plot and between the shop doors and the street.
  region([[-22, -11], [1, -22], [3, -23], [0, -25.35], [-22, -14.1]], WALK - 0.002, pavers, 1.85);
  region([[-22, 16], [22, 16], [27, 4], [28.85, 5.85], [23.65, 18.35], [-22, 18.35]],
    WALK - 0.002, pavers, 1.85);
  region([[-22, -11], [-22, -16.3], [-15.6, -16.7], [-15.1, -14.25]], WALK - 0.003, pavers, 1.85);

  const rioFrontage = [
    rioWorldPoint(-13, -8.37), rioWorldPoint(71, -8.37),
    rioWorldPoint(71, -13.1), rioWorldPoint(-13, -13.1),
  ].map(({ x, z }) => [x, z] as const);
  region(rioFrontage, 0.075, plaza, 2.15);
  rect(-41.55, -2, -35.55, 53.5, 0.104, pavers, 1.85);
  rect(-84, -36, -74, 53.5, 0.104, pavers, 1.85);
  rect(-21.95, 18.35, 13.2, 33.25, 0.025, plaza, 2.15);
  rect(-17.5, 19.2, 9.5, 28.5, 0.031, asphalt, 4.2);
  rect(-21.95, 28.5, 22.5, 33.1, 0.103, pavers, 1.85);
  rect(-56.05, -34.5, -35.68, -1, 0.02, asphalt, 4.2);
  // East shoulder passage and the relocated residential frontage.
  region([[23.65, 18.35], [28.85, 5.85], [35.5, 11.6], [40.7, 18.9], [33.3, 25.8], [22.5, 24.7]],
    0.082, plaza, 2.15);
  region([[75.5, -8.0], [99.2, 1.9], [87.6, 27.8], [69.0, 20.0]], 0.067, plaza, 2.15);
  region([[69, 27], [93, 30], [120, 35.5], [120, 47.8], [96, 42.8], [84, 38.3], [69, 32.4]], 0.062, plaza, 2.15);
  region([[67, 55], [79, 56], [96, 60.5], [112, 61], [112, 75], [66, 72]], 0.062, plaza, 2.15);

  const bed = (x: number, z: number, rx: number, rz: number) => {
    const disk = (a: number, b: number) => Array.from({ length: 28 }, (_, i) => {
      const angle = i * Math.PI / 14;
      return [x + a * Math.cos(angle), z + b * Math.sin(angle)] as const;
    });
    region(disk(rx + 0.18, rz + 0.18), 0.137, kerb, 1.25);
    region(disk(rx, rz), 0.141, planting, 3.5);
  };
  bed(-16.4, -54.7, 5.55, 5.05);
  bed(29.8, 14.8, 1.35, 1.25);
  bed(28.8, 24.9, 3.35, 1.65);
  bed(34.15, 19.65, 1.3, 0.86);
  bed(59.3, 14.3, 2.3, 1.4);
  bed(66.2, 46.6, 2.2, 1.7);
  bed(73, 54.2, 2.1, 1.6);

  const paintWhite = materials.getRoadPaintMaterial('#e6e3db');
  const paintBlue = materials.getRoadPaintMaterial('#4b86a9');
  type Mark = [x: number, y: number, z: number, width: number, depth: number, angle: number];
  const white: Mark[] = [];
  const blue: Mark[] = [];
  const addMark = (list: Mark[], axis: Axis, distance: number, offset: number, w: number, length: number, y = ROAD + 0.006) => {
    const p = streetPoint(axis, distance, offset);
    const v = axis.getTangent(distance / axis.getLength());
    list.push([p.x, y, p.z, w, length, Math.atan2(v.x, v.z)]);
  };
  for (let distance = 6; distance < ullalLength - 4.5; distance += 5.5) {
    const z = streetPoint(ULLAL_CENTER, distance, 0).z;
    if (Math.abs(z - RIO_JUNCTION_Z) > 5.4 && ULLAL_CROSSINGS.every((cz) => Math.abs(z - cz) > 3.2)) {
      addMark(white, ULLAL_CENTER, distance, 0, 0.12, 2.35);
    }
  }
  for (const z of ULLAL_CROSSINGS) {
    for (let side = -4.18; side <= 4.18; side += 0.83) addMark(white, ULLAL_CENTER, ullalDist(z), side, 0.40, 2.8);
  }
  addMark(white, ULLAL_CENTER, ullalDist(-10.2), -2.37, 4.12, 0.23);
  addMark(white, ULLAL_CENTER, ullalDist(-15.8), 2.37, 4.12, 0.23);
  for (let d = 13; d < rioLength - 2; d += 5.5) {
    if (RIO_CROSSINGS.every((x) => Math.abs(d - rioDist(x)) > 2.9)) addMark(white, RIO_CENTER, d, 0, 0.12, 2.3);
  }
  for (const x of RIO_CROSSINGS) {
    for (let side = -2.63; side <= 2.7; side += 0.74) addMark(white, RIO_CENTER, rioDist(x), side, 0.34, 2.7);
  }
  addMark(white, RIO_CENTER, rioDist(-16.4), 1.57, 2.75, 0.22);
  addMark(white, RIO_CENTER, rioDist(-10.6), -1.57, 2.75, 0.22);
  // Give-way line at Río's mouth, plus painted bays in the two public parking areas.
  addMark(white, RIO_CENTER, 8.7, -1.57, 2.84, 0.22);
  for (let z = -31; z <= -4; z += 2.75) {
    for (const x of [-38.5, -51]) white.push([x, 0.027, z, 4.8, 0.09, 0]);
  }
  for (let x = -15.5; x <= 8.6; x += 2.65) blue.push([x, 0.037, 21.8, 0.09, 4.9, 0]);

  const drawMarks = (marks: Mark[], mat: THREE.Material) => {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mesh = new THREE.InstancedMesh(g, mat, marks.length);
    const dummy = new THREE.Object3D();
    marks.forEach(([x, y, z, w, depth, angle], i) => {
      dummy.position.set(x, y, z);
      dummy.scale.set(w, 1, depth);
      dummy.rotation.y = angle;
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  drawMarks(white, paintWhite);
  drawMarks(blue, paintBlue);

  const tactile = materials.getTactilePaving();
  const tactileAt = (axis: Axis, distance: number, offset: number, grade: typeof rioGrade) => {
    const p = streetPoint(axis, distance, offset);
    const tangent = axis.getTangent(distance / axis.getLength());
    const tile = new THREE.Mesh(new THREE.BoxGeometry(0.63, 0.009, 2.56), tactile);
    tile.position.set(p.x, grade(p.x, p.z, offset) + 0.008, p.z);
    tile.rotation.y = Math.atan2(tangent.x, tangent.z);
    tile.receiveShadow = true;
    group.add(tile);
  };
  for (const z of ULLAL_CROSSINGS) {
    for (const s of [-1, 1]) tactileAt(ULLAL_CENTER, ullalDist(z), s * (HALF_ULLAL + 0.69), ullalGrade);
  }
  for (const x of RIO_CROSSINGS) {
    for (const s of [-1, 1]) tactileAt(RIO_CENTER, rioDist(x), s * (HALF_RIO + 0.69), rioGrade);
  }

  const pmr = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 1.65), new THREE.MeshStandardMaterial({
    map: materials.createRoadDecalTexture('pmr'), roughness: 0.87,
  }));
  pmr.rotation.x = -Math.PI / 2;
  pmr.position.set(-14.18, 0.039, 21.8);
  group.add(pmr);

  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 0.26);
  const hits: THREE.Intersection[] = [];
  return (x, z) => {
    ray.ray.origin.set(x, 0.24, z);
    hits.length = 0;
    for (const mesh of walkable) {
      const bounds = mesh.geometry.boundingBox!;
      if (x >= bounds.min.x && x <= bounds.max.x && z >= bounds.min.z && z <= bounds.max.z) {
        mesh.raycast(ray, hits);
      }
    }
    let height = 0;
    for (const hit of hits) height = Math.max(height, hit.point.y);
    return height;
  };
}
