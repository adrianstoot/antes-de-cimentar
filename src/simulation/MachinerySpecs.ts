import { MachineVariant, SectorId } from '../types/simulation';
import { ACCESS_POINTS, STREET_REFS } from './SiteLayout';

export interface MachineSpecParam {
  label: string;
  measured: number;
  target: number;
  unit: string;
  tolerance: number;
  source: string;
  isDidactic?: boolean;
}

export interface MachineTechnicalSheet {
  id: 'crawler_excavator' | 'backhoe_loader' | 'dump_truck' | 'crane_truck' | 'auxiliary_set';
  name: string;
  modelRef: string;
  category: string;
  summary: string;
  normativeRefs: Array<{ code: string; title: string; url: string }>;
  params: MachineSpecParam[];
}

export interface EnvelopeCheckItem {
  id: string;
  label: string;
  measured: number;
  required: number;
  unit: string;
  comparator: '>=' | '<=';
  passed: boolean;
  source: string;
  blockCause?: string;
}

export const NORMATIVE_SOURCES = {
  RD1627: {
    code: 'RD 1627/1997 Anx. IV',
    title: 'Disposiciones mínimas de seguridad y salud en obras (circulación y movimiento de tierras)',
    url: 'https://www.boe.es/buscar/act.php?id=BOE-A-1997-22614',
  },
  RD1215: {
    code: 'RD 1215/1997 Anx. II',
    title: 'Equipos de trabajo móviles y de elevación de cargas',
    url: 'https://www.boe.es/eli/es/rd/1997/07/18/1215/con',
  },
  TMA851: {
    code: 'Orden TMA/851/2021 arts. 5 y 39',
    title: 'Condiciones básicas de accesibilidad en itinerarios peatonales y obras en vía pública',
    url: 'https://www.boe.es/eli/es/o/2021/07/23/tma851/con',
  },
  TFG808: {
    code: 'TFG Peñíscola Anx. XIX (pp. 803, 808)',
    title: 'Plano de implantación Centro de Salud de Peñíscola · Cotas de accesos y casetas',
    url: './docs/lamina_808.png',
  },
};

/**
 * Fichas técnicas trazables en unidades SI (Megaprompt Sección 4):
 * Cada parámetro distingue valor medido en malla 3D, objetivo de fabricante/plano, tolerancia y fuente.
 */
export const MACHINE_TECHNICAL_SHEETS: MachineTechnicalSheet[] = [
  {
    id: 'crawler_excavator',
    name: 'Excavadora hidráulica de orugas',
    modelRef: 'Caterpillar 336 (calibrada a clase urbana 22–36 t)',
    category: 'Movimiento de tierras · Tracción diferencial por orugas',
    summary: 'Giro continuo 360° de torreta, alcance efectivo 9,8 m, cazo de 1,45 m³ (didáctico acelerado en ciclos) y presión específica baja sobre tierra húmeda.',
    normativeRefs: [NORMATIVE_SOURCES.RD1215, NORMATIVE_SOURCES.RD1627],
    params: [
      { label: 'Masa operativa', measured: 22800, target: 22500, unit: 'kg', tolerance: 1500, source: 'Ficha clase 22 t / PSS obra' },
      { label: 'Ancho de cadenas', measured: 2.98, target: 3.00, unit: 'm', tolerance: 0.12, source: 'Geometría GLB calibrada 1:1' },
      { label: 'Radio de giro trasero (contrapeso)', measured: 3.15, target: 3.20, unit: 'm', tolerance: 0.15, source: 'Envolvente torreta CAT 336' },
      { label: 'Alcance máximo del cazo', measured: 9.80, target: 9.85, unit: 'm', tolerance: 0.25, source: 'Cinemática pluma+balancín+cazo' },
      { label: 'Profundidad útil de excavación', measured: 2.40, target: 2.10, unit: 'm', tolerance: 0.35, source: 'Cota cimentación TFG (-2,10 m)' },
      { label: 'Radio de exclusión de barrido', measured: 6.80, target: 6.80, unit: 'm', tolerance: 0.20, source: 'RD 1627/1997 IV.C.7 · PSS', isDidactic: false },
      { label: 'Velocidad traslación en solar', measured: 1.45, target: 1.50, unit: 'm/s', tolerance: 0.15, source: 'Límite interior obra (5,4 km/h)' },
    ],
  },
  {
    id: 'backhoe_loader',
    name: 'Retroexcavadora mixta con estabilizadores',
    modelRef: 'Clase 8,4 t · 4×4 con patas estabilizadoras hidráulicas',
    category: 'Excavación selectiva y apoyo en zanjas',
    summary: 'Diferencia traslado sobre neumáticos, nivelación sobre placas estabilizadoras y excavación con implemento trasero.',
    normativeRefs: [NORMATIVE_SOURCES.RD1215, NORMATIVE_SOURCES.RD1627],
    params: [
      { label: 'Masa operativa', measured: 8420, target: 8400, unit: 'kg', tolerance: 300, source: 'Ficha técnica retro mixta 4×4' },
      { label: 'Batalla entre ejes', measured: 2.17, target: 2.17, unit: 'm', tolerance: 0.05, source: 'Ficha fabricante clase 3CX' },
      { label: 'Ancho estabilizadores desplegados', measured: 3.10, target: 3.10, unit: 'm', tolerance: 0.10, source: 'Apoyo sobre placas de reparto' },
      { label: 'Alcance implemento trasero', measured: 5.85, target: 5.90, unit: 'm', tolerance: 0.15, source: 'Cinemática brazo retro' },
      { label: 'Capacidad cazo trasero', measured: 0.45, target: 0.45, unit: 'm³', tolerance: 0.05, source: 'Cazo estándar 600 mm' },
    ],
  },
  {
    id: 'dump_truck',
    name: 'Camión volquete / bañera 6×4',
    modelRef: 'Chasis 3 ejes 26 t MMA · Caja basculante 12,0 m³',
    category: 'Transporte y retirada de tierras (RCD)',
    summary: 'Dirección Ackermann eje delantero, giro de ruedas sincronizado a distancia recorrida, suspensión y límite estricto de carga de 12,0 m³.',
    normativeRefs: [NORMATIVE_SOURCES.RD1627, NORMATIVE_SOURCES.TFG808],
    params: [
      { label: 'Longitud total', measured: 8.12, target: 8.10, unit: 'm', tolerance: 0.15, source: 'Malla GLB calibrada 1:1' },
      { label: 'Anchura exterior carrocería', measured: 2.52, target: 2.55, unit: 'm', tolerance: 0.05, source: 'Reglamento General Vehículos' },
      { label: 'Batalla (eje delantero a tándem)', measured: 4.95, target: 4.95, unit: 'm', tolerance: 0.10, source: 'Constante cinemática Ackermann' },
      { label: 'Radio de giro exterior mínimo', measured: 8.90, target: 9.00, unit: 'm', tolerance: 0.30, source: 'C/ Ullal d’Estany 9,50 m' },
      { label: 'Capacidad útil máxima de caja', measured: 12.0, target: 12.0, unit: 'm³', tolerance: 0.01, source: 'Límite estricto MMA 26 t (esponj. 1,25)' },
      { label: 'Carga útil nominal (tierra 1,75 t/m³)', measured: 21000, target: 21000, unit: 'kg', tolerance: 500, source: 'Densidad tierras arcillosas Peñíscola', isDidactic: true },
      { label: 'Velocidad máxima en maniobra interior', measured: 2.80, target: 2.78, unit: 'm/s', tolerance: 0.10, source: 'Límite 10 km/h en recinto' },
    ],
  },
  {
    id: 'crane_truck',
    name: 'Camión grúa autocargante 6×2',
    modelRef: 'Plataforma + pluma articulada Palfinger con estabilizadores',
    category: 'Izado de casetas modulares y descarga de vallado',
    summary: 'Vínculo único gancho-eslingas-carga, placas de apoyo bajo estabilizadores y zona balizada bajo pluma.',
    normativeRefs: [NORMATIVE_SOURCES.RD1215, NORMATIVE_SOURCES.TFG808],
    params: [
      { label: 'Longitud total', measured: 8.40, target: 8.40, unit: 'm', tolerance: 0.15, source: 'Malla GLB 1:1' },
      { label: 'Alcance hidráulico en izado', measured: 11.2, target: 11.0, unit: 'm', tolerance: 0.40, source: 'Posicionamiento casetas borde NW' },
      { label: 'Masa módulo vestuario (6,00×2,40 m)', measured: 2650, target: 2650, unit: 'kg', tolerance: 150, source: 'Cota Lámina 808 · Módulo acero' },
      { label: 'Ángulo máximo eslingas 4 ramales', measured: 45, target: 60, unit: '°', tolerance: 15, source: 'RD 1215/1997 Anx. II.3' },
    ],
  },
  {
    id: 'auxiliary_set',
    name: 'Equipos auxiliares (Grupo, Bomba, Focos LED)',
    modelRef: 'Grupo 45 kVA · Bomba sumergible 18 m³/h · Torre LED IP65',
    category: 'Suministro provisional y control de aguas',
    summary: 'Cuadro provisional IP45 con diferencial 30 mA, arqueta de puesta a tierra verificable y achique controlado del nivel freático del Marjal.',
    normativeRefs: [NORMATIVE_SOURCES.RD1627],
    params: [
      { label: 'Protección cuadro provisional', measured: 45, target: 45, unit: 'IP', tolerance: 0, source: 'REBT ITC-BT-33' },
      { label: 'Caudal bomba de achique', measured: 18.0, target: 18.0, unit: 'm³/h', tolerance: 1.0, source: 'Control freático Marjal Peñíscola' },
      { label: 'Resguardo iluminación hacia vial', measured: 100, target: 100, unit: '%', tolerance: 0, source: 'Sin deslumbramiento C/ Ullal' },
    ],
  },
];

export function getMachineSheet(variant: MachineVariant): MachineTechnicalSheet {
  return MACHINE_TECHNICAL_SHEETS.find((s) => s.id === variant) ?? MACHINE_TECHNICAL_SHEETS[0];
}

/**
 * Verificación independiente en unidades SI de la envolvente barrida y condiciones de autorización
 * para la maniobra en Calle Ullal d'Estany (Megaprompt Sección 4).
 */
export function verifyManeuverEnvelope(opts: {
  gateOpen: boolean;
  vanBlocking: boolean;
  trafficIncident: boolean;
  rainActive: boolean;
  pedestrianDetourPlaced: boolean;
  playerDistToObsM: number;
  luciaVisibleToDriver: boolean;
  sectorBlockedReason?: string | null;
  activeSector?: SectorId | null;
}): EnvelopeCheckItem[] {
  const truckWidthM = 2.52;
  const gateClearWidthM = opts.gateOpen ? ACCESS_POINTS.vehicleGate.width : 0.0;
  const lateralMarginM = Math.max(0, (gateClearWidthM - truckWidthM) * 0.5);
  const effectiveStreetM = opts.vanBlocking || opts.trafficIncident ? STREET_REFS.ullalWidth - 3.6 : STREET_REFS.ullalWidth;
  const pedWidthM = opts.pedestrianDetourPlaced ? 2.05 : 1.15;

  return [
    {
      id: 'gate_width',
      label: 'Ancho libre portón C/ Ullal (hojas abiertas)',
      measured: Number(gateClearWidthM.toFixed(2)),
      required: 4.5,
      unit: 'm',
      comparator: '>=',
      passed: gateClearWidthM >= 4.5,
      source: NORMATIVE_SOURCES.TFG808.code,
      blockCause: gateClearWidthM < 4.5 ? 'Portón cerrado o apertura incompleta' : undefined,
    },
    {
      id: 'lateral_margin',
      label: 'Resguardo lateral por lado (volquete 2,52 m)',
      measured: Number(lateralMarginM.toFixed(2)),
      required: 0.75,
      unit: 'm',
      comparator: '>=',
      passed: lateralMarginM >= 0.75,
      source: NORMATIVE_SOURCES.RD1627.code,
      blockCause: lateralMarginM < 0.75 ? 'Resguardo lateral insuficiente en paso de portón' : undefined,
    },
    {
      id: 'street_sweep',
      label: 'Ancho útil de giro en C/ Ullal d’Estany',
      measured: Number(effectiveStreetM.toFixed(2)),
      required: 8.5,
      unit: 'm',
      comparator: '>=',
      passed: effectiveStreetM >= 8.5,
      source: NORMATIVE_SOURCES.TFG808.code,
      blockCause: effectiveStreetM < 8.5 ? 'Vehículo ajeno invadiendo radio de barrido exterior' : undefined,
    },
    {
      id: 'ped_clearance',
      label: 'Itinerario peatonal accesible segregado',
      measured: Number(pedWidthM.toFixed(2)),
      required: 1.8,
      unit: 'm',
      comparator: '>=',
      passed: pedWidthM >= 1.8,
      source: NORMATIVE_SOURCES.TMA851.code,
      blockCause: pedWidthM < 1.8 ? 'Desvío peatonal exterior sin balizar (< 1,80 m)' : undefined,
    },
    {
      id: 'obs_distance',
      label: 'Distancia del Jefe de Obra a franja segura',
      measured: Number(opts.playerDistToObsM.toFixed(2)),
      required: ACCESS_POINTS.safeObservationPad.radius,
      unit: 'm',
      comparator: '<=',
      passed: opts.playerDistToObsM <= ACCESS_POINTS.safeObservationPad.radius,
      source: 'PSS Obra · Puesto de dirección de maniobra',
      blockCause: opts.playerDistToObsM > ACCESS_POINTS.safeObservationPad.radius ? 'Fuera de la zona señalizada de observación' : undefined,
    },
    {
      id: 'signaller_los',
      label: 'Visibilidad directa señalista Lucía ↔ conductor',
      measured: opts.luciaVisibleToDriver ? 1 : 0,
      required: 1,
      unit: 'ok',
      comparator: '>=',
      passed: opts.luciaVisibleToDriver,
      source: NORMATIVE_SOURCES.RD1627.code,
      blockCause: !opts.luciaVisibleToDriver ? 'Señalista fuera de línea visual del conductor' : undefined,
    },
    {
      id: 'drainage_ground',
      label: 'Estabilidad taludes y fondo sin inundación',
      measured: opts.rainActive ? 0 : 1,
      required: 1,
      unit: 'ok',
      comparator: '>=',
      passed: !opts.rainActive,
      source: NORMATIVE_SOURCES.RD1627.code,
      blockCause: opts.rainActive ? 'Lluvia / nivel freático sin achicar' : undefined,
    },
  ];
}
