import { Vec2 } from '../types/simulation';

/**
 * Sistema de coordenadas métricas de obra (1 unidad = 1 metro)
 * Datum (0, 0, 0) en centro del solar del Centro de Salud de Peñíscola (Anexo XIX, pp. 803 & 808).
 * - Oeste (-X): Calle Ullal d'Estany (9.50 m de anchura) -> Portón de Vehículos
 * - Noreste (+X, -Z diagonal): Calle Río (6.31 m de anchura) -> Acceso Personal junto a Casetas
 */
export const SITE_POLYGON: Vec2[] = [
  { x: -22.0, z: -11.0 }, // NW (esquina C/ Ullal d'Estany - linde norte)
  { x: 1.0, z: -22.0 },   // N  (vértice acceso personal & inicio C/ Río)
  { x: 27.0, z: 4.0 },    // E  (pico sureste C/ Río - acopios)
  { x: 22.0, z: 16.0 },   // SE
  { x: -22.0, z: 16.0 },  // SW (esquina C/ Ullal d'Estany - linde sur)
];

// Ángulos reales de los bordes inclinados de la parcela
export const NW_EDGE_ANGLE = Math.atan2(-22.0 - -11.0, 1.0 - -22.0); // ~ -0.446 rad (-25.5 deg)
export const RIO_EDGE_ANGLE = Math.atan2(4.0 - -22.0, 27.0 - 1.0);   // ~ +0.785 rad (+45 deg)

export const STREET_REFS = {
  ullalCenterX: -28.0,
  ullalWidth: 9.5,
  ullalSidewalkEastX: -23.1,
  ullalSidewalkWestX: -33.8,
  rioStart: { x: 1.0, z: -22.0 },
  rioEnd: { x: 27.0, z: 4.0 },
  rioWidth: 6.31,
  // Llegando a pie desde esquina Calle Río mirando hacia Nuria y el interior abierto del solar
  playerSpawn: { x: 5.0, z: -21.6, yaw: -0.62 },
};

export const ACCESS_POINTS = {
  vehicleGate: { x: -22.0, z: 5.5, width: 5.2 },
  pedestrianGate: { x: 0.5, z: -20.8, width: 1.5 },
  waterConnection: { x: -1.5, z: -21.0 },
  sewerConnection: { x: 2.2, z: -19.8 },
  powerBoard: { x: -18.8, z: -10.3 },
  groundPit: { x: -17.4, z: -9.8 },
  musterPoint: { x: -16.8, z: -5.8 },
  surveyFixedBase: { x: -18.2, z: -1.2 },
  futureCraneCenter: { x: -1.5, z: 1.0, radius: 35.0 },
  safeObservationPad: { x: -18.5, z: -4.5, radius: 1.8 },
  excavatorWorkPosA: { x: -9.2, z: -1.6 },
  excavatorWorkPosB: { x: 4.2, z: 4.2 },
  excavatorParkPos: { x: -13.6, z: 12.2 },
  truckWaitPos: { x: -15.0, z: 5.5 },
  truckLoadPosA: { x: -14.2, z: 4.6 },
  truckLoadPosB: { x: -3.2, z: 12.6 },
  stockpileAuthorized: { x: 19.2, z: 6.8 },
  buriedServiceSpot: { x: -5.2, z: -5.6 },
  blockingVanPos: { x: -25.55, z: 7.2 },
  blockingPalletPos: { x: -14.2, z: -7.6 }, // Bloqueando salida/ruta emergencia en Fase 06
};

/**
 * Casetas exactas documentadas en lámina 808 (en metros):
 * Vestuario 6.00×2.40, Comedor 3.70×2.40, Despacho 2.55×2.40, Almacén 3.70×2.40, Primeros Auxilios 3.70×2.40, Aseos 3.00×2.40
 */
export interface CabinSpec {
  id: string;
  label: string;
  code: string;
  length: number;
  width: number;
  height: number;
  x: number;
  z: number;
  rotY: number;
  accentColor: number;
  doorSide: 'south' | 'west';
}

// A lo largo del borde NW (vector unitario: ux = 0.902, uz = -0.431 -> rotY = 0.446)
export const CABIN_SPECS: CabinSpec[] = [
  {
    id: 'aseos',
    label: 'Aseos y Duchas',
    code: 'ASEOS',
    length: 3.0,
    width: 2.4,
    height: 2.6,
    x: -15.6,
    z: -11.4,
    rotY: -NW_EDGE_ANGLE,
    accentColor: 0x2b7cb3,
    doorSide: 'south',
  },
  {
    id: 'vestuario',
    label: 'Vestuario (6,00 × 2,40 m)',
    code: 'VESTUARIO',
    length: 6.0,
    width: 2.4,
    height: 2.6,
    x: -10.8,
    z: -13.7,
    rotY: -NW_EDGE_ANGLE,
    accentColor: 0xd97706,
    doorSide: 'south',
  },
  {
    id: 'comedor',
    label: 'Comedor (3,70 × 2,40 m)',
    code: 'COMEDOR',
    length: 3.7,
    width: 2.4,
    height: 2.6,
    x: -5.6,
    z: -16.2,
    rotY: -NW_EDGE_ANGLE,
    accentColor: 0x16a34a,
    doorSide: 'south',
  },
  {
    id: 'despacho',
    label: 'Despacho Técnico (2,55 × 2,40 m)',
    code: 'DESPACHO',
    length: 2.55,
    width: 2.4,
    height: 2.6,
    x: -2.0,
    z: -17.9,
    rotY: -NW_EDGE_ANGLE,
    accentColor: 0x0284c7,
    doorSide: 'south',
  },
  {
    id: 'auxilios',
    label: 'Primeros Auxilios (3,70 × 2,40 m)',
    code: 'BOTIQUÍN',
    length: 3.7,
    width: 2.4,
    height: 2.6,
    x: 6.8,
    z: -12.6,
    rotY: -RIO_EDGE_ANGLE,
    accentColor: 0x15803d,
    doorSide: 'south',
  },
  {
    id: 'almacen',
    label: 'Almacén de Obra (3,70 × 2,40 m)',
    code: 'ALMACÉN',
    length: 3.7,
    width: 2.4,
    height: 2.6,
    x: 11.8,
    z: -7.6,
    rotY: -RIO_EDGE_ANGLE,
    accentColor: 0xb45309,
    doorSide: 'south',
  },
];

/**
 * Sectores de excavación correspondientes a la huella de cimentación del Centro de Salud (Lámina 808)
 */
export interface SectorRect {
  id: 'A' | 'B' | 'C';
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  targetDepth: number; // positivo en metros bajo cota 0
}

export const EXCAVATION_SECTORS: Record<'A' | 'B' | 'C', SectorRect> = {
  A: { id: 'A', minX: -11.5, maxX: 3.5, minZ: -6.2, maxZ: 2.2, targetDepth: 2.1 },
  B: { id: 'B', minX: -2.5, maxX: 13.5, minZ: 2.2, maxZ: 10.6, targetDepth: 2.1 },
  C: { id: 'C', minX: -11.5, maxX: -2.5, minZ: 2.2, maxZ: 8.6, targetDepth: 1.85 },
};

export const RAMP_RECT = {
  minX: -15.5,
  maxX: -11.5,
  minZ: 2.6,
  maxZ: 6.6,
};

/**
 * 8 puntos de control topográfico (P1..P8) para inspección final con Iván y Diego (Fase 12)
 */
export const TOPO_CONTROL_POINTS: Array<{ id: string; sector: 'A' | 'B' | 'C'; x: number; z: number; targetY: number }> = [
  { id: 'P1', sector: 'A', x: -9.5, z: -4.2, targetY: -2.1 },
  { id: 'P2', sector: 'A', x: -2.5, z: -4.2, targetY: -2.1 },
  { id: 'P3', sector: 'A', x: 1.5, z: 0.2, targetY: -2.1 },
  { id: 'P4', sector: 'B', x: 0.5, z: 4.5, targetY: -2.1 },
  { id: 'P5', sector: 'B', x: 8.5, z: 4.5, targetY: -2.1 },
  { id: 'P6', sector: 'B', x: 11.0, z: 8.5, targetY: -2.1 },
  { id: 'P7', sector: 'C', x: -8.5, z: 5.5, targetY: -1.85 },
  { id: 'P8', sector: 'C', x: -4.5, z: 6.5, targetY: -1.85 },
];

/**
 * Rutas peatonales y vehiculares para navegación, plano de tableta y detección de conflictos.
 * Separación física real conforme a RD 1627/1997 (pasillo peatonal de 2,0 m en zahorra compactada
 * delante de las 6 casetas sin invadir foso ni pasos de camiones).
 */
export const PEDESTRIAN_CORRIDOR: Vec2[] = [
  { x: 0.9, z: -19.8 },
  { x: 0.4, z: -16.2 },
  { x: -4.4, z: -13.5 },
  { x: -9.6, z: -11.0 },
  { x: -14.4, z: -8.6 },
  { x: -16.8, z: -5.8 }, // Punto de reunión
];

/** Ramal peatonal noreste hacia Botiquín (Primeros Auxilios) y Almacén de Obra */
export const PEDESTRIAN_CORRIDOR_EAST: Vec2[] = [
  { x: 0.4, z: -16.2 },
  { x: 4.6, z: -10.8 },
  { x: 9.6, z: -5.8 },
];

/** Pista interior de zahorra compactada para camiones bañera y camión grúa (4,6 m de anchura) */
export const VEHICLE_HAUL_TRACK: Vec2[] = [
  { x: -22.0, z: 5.5 },
  { x: -16.5, z: 5.5 },
  { x: -14.2, z: 4.6 },
  { x: -14.2, z: 12.2 },
  { x: -3.2, z: 12.6 },
];

export interface SiteObstacleOBB {
  id: string;
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  rotY: number;
}

/**
 * Obstáculos físicos estáticos 2D compartidos entre urbanización de obra y la IA de NPCs (`NpcDirector`),
 * garantizando CERO fusiones con casetas, cerramientos, cuadro eléctrico, acopios y excavación.
 */
export function getSiteStaticObstacles(flags: {
  cabinsDelivered: boolean;
  storageAndRcdPlaced: boolean;
  powerBoardInstalled: boolean;
  edgeGuardrailsPlaced: boolean;
}): SiteObstacleOBB[] {
  const obs: SiteObstacleOBB[] = [];
  if (flags.cabinsDelivered) {
    for (const c of CABIN_SPECS) {
      // +0.55 m de margen de confort alrededor de la caseta y escalón tramex
      obs.push({
        id: `cabin_${c.id}`,
        x: c.x,
        z: c.z,
        halfW: c.length * 0.5 + 0.55,
        halfD: c.width * 0.5 + 0.65,
        rotY: c.rotY,
      });
    }
  }
  if (flags.powerBoardInstalled) {
    obs.push({
      id: 'power_pad',
      x: ACCESS_POINTS.powerBoard.x - 0.6,
      z: ACCESS_POINTS.powerBoard.z + 0.2,
      halfW: 2.0,
      halfD: 1.45,
      rotY: -NW_EDGE_ANGLE,
    });
  }
  if (flags.storageAndRcdPlaced || flags.cabinsDelivered) {
    // 4 bahías limpias de acopio y contenedor RCD al este (100% dentro de la valla diagonal C/ Río!)
    obs.push(
      { id: 'bay_pallets', x: 17.9, z: -0.8, halfW: 1.9, halfD: 1.8, rotY: 0 },
      { id: 'bay_pipes',   x: 18.8, z: 2.9,  halfW: 2.0, halfD: 1.7, rotY: 0 },
      { id: 'bay_rcd',     x: 18.8, z: 12.2, halfW: 2.3, halfD: 1.7, rotY: 0 }
    );
  }
  if (flags.edgeGuardrailsPlaced) {
    // Recinto completo del foso de excavación + barandillas perimetrales
    obs.push(
      { id: 'pit_A', x: -4.0, z: -2.0, halfW: 8.6, halfD: 5.3, rotY: 0 },
      { id: 'pit_B', x: 5.5,  z: 6.4,  halfW: 9.2, halfD: 5.4, rotY: 0 },
      { id: 'pit_C', x: -7.0, z: 5.4,  halfW: 5.6, halfD: 4.3, rotY: 0 }
    );
  }
  return obs;
}

export const PEDESTRIAN_DETOUR_OUTSIDE: Vec2[] = [
  { x: 3.5, z: -21.8 },
  { x: -1.0, z: -24.5 },
  { x: -13.0, z: -18.5 },
  { x: -24.2, z: -12.5 },
  { x: -24.2, z: 17.5 },
];

export const VEHICLE_PATH_ULLAL: Vec2[] = [
  { x: -28.0, z: 22.0 },
  { x: -27.2, z: 8.0 },
  { x: -22.0, z: 5.5 }, // Portón
  { x: -15.5, z: 5.5 }, // Espera interior
  { x: -14.8, z: 1.6 }, // Carga Sector A
];

export function pointInPolygon(x: number, z: number, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, zi = poly[i].z;
    const xj = poly[j].x, zj = poly[j].z;
    const intersect = (zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
