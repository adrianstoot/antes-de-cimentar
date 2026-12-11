import * as THREE from 'three';

/**
 * Distance along an oriented lane, in metres. The same geometry drives position,
 * heading, stop lines and the projection of cars and pedestrians onto the lane.
 */
export class TrafficRoute {
  readonly length: number;
  private readonly offsets = [0];

  constructor(private readonly points: readonly THREE.Vector3[]) {
    for (let i = 1; i < points.length; i++) {
      this.offsets.push(this.offsets[i - 1] + points[i - 1].distanceTo(points[i]));
    }
    this.length = this.offsets.at(-1)!;
  }

  sample(distance: number, position: THREE.Vector3, direction: THREE.Vector3): void {
    const along = THREE.MathUtils.clamp(distance, 0, this.length);
    let lo = 0;
    let hi = this.points.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (this.offsets[mid] > along) hi = mid;
      else lo = mid;
    }
    direction.subVectors(this.points[hi], this.points[lo]).normalize();
    position.copy(this.points[lo]).addScaledVector(direction, along - this.offsets[lo]);
  }

  project(x: number, z: number): { distance: number; lateral: number } {
    let bestDistanceSq = Infinity;
    let bestAlong = 0;
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1];
      const b = this.points[i];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lengthSq = dx * dx + dz * dz;
      const t = THREE.MathUtils.clamp(((x - a.x) * dx + (z - a.z) * dz) / lengthSq, 0, 1);
      const ex = x - (a.x + t * dx);
      const ez = z - (a.z + t * dz);
      const distanceSq = ex * ex + ez * ez;
      if (distanceSq < bestDistanceSq) {
        bestDistanceSq = distanceSq;
        bestAlong = THREE.MathUtils.lerp(this.offsets[i - 1], this.offsets[i], t);
      }
    }
    return { distance: bestAlong, lateral: Math.sqrt(bestDistanceSq) };
  }
}

function laneAt(road: THREE.Curve<THREE.Vector3>, u: number, offset: number): THREE.Vector3 {
  const tangent = road.getTangentAt(u);
  return road.getPointAt(u).addScaledVector(new THREE.Vector3(-tangent.z, 0, tangent.x), offset);
}

export function makeStreetRoutes(
  ullal: THREE.Curve<THREE.Vector3>,
  rio: THREE.Curve<THREE.Vector3>,
  ullalWidth: number,
  rioWidth: number,
  parkedVan: { x: number; z: number },
): { north: TrafficRoute; south: TrafficRoute; east: TrafficRoute; west: TrafficRoute; van: TrafficRoute; merge: THREE.Vector3 } {
  const ullalSegments = Math.ceil(ullal.getLength() / 0.7);
  const northLane: THREE.Vector3[] = [];
  const southLane: THREE.Vector3[] = [];
  for (let i = 0; i <= ullalSegments; i++) {
    const u = i / ullalSegments;
    northLane.push(laneAt(ullal, 1 - u, -ullalWidth / 4));
    southLane.push(laneAt(ullal, u, ullalWidth / 4));
  }

  const junction = rio.getPointAt(0);
  const length = rio.getLength();
  const northboundX = junction.x + ullalWidth / 4;
  const nearTurn = new THREE.Vector3(northboundX, junction.y, junction.z + 4.25);
  const merge = new THREE.Vector3(northboundX, junction.y, junction.z - 5.3);
  // At this distance the two lane centres have cleared the Ullal carriageway.
  const split = 6.6;
  const eastStart = laneAt(rio, split / length, rioWidth / 4);
  const westStart = laneAt(rio, split / length, -rioWidth / 4);
  const tangent = rio.getTangentAt(split / length);
  const eastTurn = new THREE.CubicBezierCurve3(
    nearTurn,
    nearTurn.clone().add(new THREE.Vector3(0, 0, -2.45)),
    eastStart.clone().addScaledVector(tangent, -2.35),
    eastStart,
  ).getPoints(18);
  const westTurn = new THREE.CubicBezierCurve3(
    westStart,
    westStart.clone().addScaledVector(tangent, -2.65),
    merge.clone().add(new THREE.Vector3(0, 0, 2.9)),
    merge,
  ).getPoints(18);
  const eastLane: THREE.Vector3[] = [];
  const westLane: THREE.Vector3[] = [];
  const segments = Math.ceil((length - split) / 0.7);
  for (let i = 1; i <= segments; i++) {
    const u = THREE.MathUtils.lerp(split / length, 1, i / segments);
    eastLane.push(laneAt(rio, u, rioWidth / 4));
    westLane.push(laneAt(rio, u, -rioWidth / 4));
  }
  const vanPullout = new THREE.CubicBezierCurve3(
    new THREE.Vector3(parkedVan.x, 0, parkedVan.z),
    new THREE.Vector3(parkedVan.x, 0, parkedVan.z - 2.8),
    new THREE.Vector3(northboundX, 0, parkedVan.z - 6.6),
    new THREE.Vector3(northboundX, 0, parkedVan.z - 9.0),
  ).getPoints(18);
  return {
    north: new TrafficRoute(northLane),
    south: new TrafficRoute(southLane),
    east: new TrafficRoute([...northLane.filter((p) => p.z > nearTurn.z + 0.03), ...eastTurn, ...eastLane]),
    west: new TrafficRoute([...westLane.reverse(), ...westTurn, ...northLane.filter((p) => p.z < merge.z - 0.03)]),
    van: new TrafficRoute([...vanPullout, ...northLane.filter((p) => p.z < parkedVan.z - 9.03)]),
    merge,
  };
}
