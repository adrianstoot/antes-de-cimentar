import * as THREE from 'three';
import { RIO_EDGE_ANGLE } from '../simulation/SiteLayout';

export const ULLAL_X = -28.7;
export const ULLAL_WIDTH = 9.5;
export const RIO_JUNCTION_Z = -19.5;
export const RIO_WIDTH = 6.31;
export const STREET_SURFACE_Y = 0.005;
export const SIDEWALK_SURFACE_Y = 0.12;
export const RIO_ORIGIN = { x: 14, z: -9 };
export const RIO_LANE_AXIS = -5.2;

const point = (x: number, z: number) => new THREE.Vector3(x, 0, z);

export function rioWorldPoint(x: number, z = RIO_LANE_AXIS): THREE.Vector3 {
  const c = Math.cos(RIO_EDGE_ANGLE);
  const s = Math.sin(RIO_EDGE_ANGLE);
  return point(RIO_ORIGIN.x + c * x - s * z, RIO_ORIGIN.z + s * x + c * z);
}

export const ULLAL_CENTER = new THREE.CurvePath<THREE.Vector3>();
const north = point(-33.5, -102);
const northBend = point(-33.5, -57);
export const ULLAL_NORTH_STRAIGHT_Z = -43;
const northStraight = point(ULLAL_X, ULLAL_NORTH_STRAIGHT_Z);
const southStraight = point(ULLAL_X, 44);
const southBend = point(-24.9, 62);
ULLAL_CENTER.add(new THREE.LineCurve3(north, northBend));
ULLAL_CENTER.add(new THREE.CubicBezierCurve3(northBend, point(-33.5, -50.2), point(ULLAL_X, -51), northStraight));
ULLAL_CENTER.add(new THREE.LineCurve3(northStraight, southStraight));
ULLAL_CENTER.add(new THREE.CubicBezierCurve3(southStraight, point(ULLAL_X, 49), point(-24.9, 55), southBend));
ULLAL_CENTER.add(new THREE.LineCurve3(southBend, point(-24.9, 91)));

export const RIO_CENTER = new THREE.CurvePath<THREE.Vector3>();
const junction = point(ULLAL_X, RIO_JUNCTION_Z);
const junctionExit = point(-22, RIO_JUNCTION_Z);
export const RIO_STRAIGHT_START_X = -18;
const rioStraight = rioWorldPoint(RIO_STRAIGHT_START_X);
const rioOutletBend = rioWorldPoint(73);
RIO_CENTER.add(new THREE.LineCurve3(junction, junctionExit));
RIO_CENTER.add(new THREE.CubicBezierCurve3(junctionExit, point(-14.6, -19.5), point(-12, -28), point(-3.2, -28.5)));
RIO_CENTER.add(new THREE.CubicBezierCurve3(point(-3.2, -28.5), point(0.7, -28.72), rioWorldPoint(-22.5), rioStraight));
RIO_CENTER.add(new THREE.LineCurve3(rioStraight, rioOutletBend));
RIO_CENTER.add(new THREE.CubicBezierCurve3(rioOutletBend, rioWorldPoint(84), point(95, 55), point(111, 55)));

export function streetPoint(
  axis: THREE.Curve<THREE.Vector3>,
  distance: number,
  offset: number,
): THREE.Vector3 {
  const t = THREE.MathUtils.clamp(distance / axis.getLength(), 0, 1);
  const p = axis.getPoint(t);
  const tangent = axis.getTangent(t);
  return p.addScaledVector(point(-tangent.z, tangent.x), offset);
}
