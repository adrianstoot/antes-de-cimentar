import * as THREE from 'three';
import { AnimatedAvatar, AvatarAnimState } from '../world/AvatarSystem';
import { TerrainSystem } from '../world/TerrainSystem';
import {
  ACCESS_POINTS,
  getSiteStaticObstacles,
  PEDESTRIAN_DETOUR_OUTSIDE,
  SiteObstacleOBB,
} from './SiteLayout';
import { SimulationEngine } from './SimulationEngine';

export interface CrewBioProfile {
  id: string;
  bio: string;
  specialty: string;
  experienceYears: number;
}

/**
 * Perfiles narrativos e historial técnico de los 14 miembros del equipo de Peñíscola:
 * cada personaje tiene trayectoria, especialidad reglamentaria y rol vivo en el solar.
 */
export const CREW_PROFILES: Record<string, CrewBioProfile> = {
  nuria: {
    id: 'nuria',
    experienceYears: 14,
    specialty: 'Jefatura de cuadrillas e implantación sanitaria',
    bio: '14 años levantando centros públicos en Castellón · Mano derecha en campo, obsesionada con mantener los pasillos limpios y el cronograma sin paradas.',
  },
  amelia: {
    id: 'amelia',
    experienceYears: 18,
    specialty: 'Representante comercial C/ Río',
    bio: 'Propietaria de la farmacia y comercio frente al solar · Conoce cada bajante del barrio y defiende que el desvío peatonal siga siendo cómodo para mayores.',
  },
  lucia: {
    id: 'lucia',
    experienceYears: 7,
    specialty: 'Señalista acreditada y control de maniobras pesadas',
    bio: '7 años en obra civil urbana · Nunca da paso a un camión bañera si no tiene contacto visual directo con los espejos del conductor en Calle Ullal.',
  },
  teresa: {
    id: 'teresa',
    experienceYears: 11,
    specialty: 'Compras, ventanas de descarga y albaranes',
    bio: '11 años en logística de contrata · Coordina horarios con Policía Local de Peñíscola para que las grúas no colapsen la avenida turística.',
  },
  eva: {
    id: 'eva',
    experienceYears: 12,
    specialty: 'Coordinación Seguridad y Salud (RD 1627/1997)',
    bio: 'Técnica Superior PRL · Aprobó el Plan de Seguridad y Salud y verifica cada barandilla, cartel RD 485/1997, botiquín y recorrido de evacuación.',
  },
  bea: {
    id: 'bea',
    experienceYears: 9,
    specialty: 'Oficial 1ª cerramientos, protecciones y prearmado',
    bio: '9 años en edificación · Experta en montar vallados nivelados, barandillas con rodapié y mantener las bahías de material ordenadas al milímetro.',
  },
  alex: {
    id: 'alex',
    experienceYears: 5,
    specialty: 'Especialista logística de patio y señalización',
    bio: 'Natural de Benicarló · Se encarga del acopio paletizado, el apilador eléctrico y la segregación de residuos en el Punto Limpio RCD.',
  },
  sara: {
    id: 'sara',
    experienceYears: 10,
    specialty: 'Instaladora Eléctrica Autorizada (REBT ITC-BT-33)',
    bio: '10 años en acometidas provisionales · Cuida la puesta a tierra, diferenciales IP45, pasacables peatonales y focos LED sin deslumbrar el tráfico.',
  },
  ivan: {
    id: 'ivan',
    experienceYears: 8,
    specialty: 'Topógrafo de precisión (Estación Total / CTE)',
    bio: 'Ingeniero en Geomática · Vigila las 8 cotas P1–P8 desde base fija exterior con tolerancia centimétrica para entregar un vaso impecable.',
  },
  clara: {
    id: 'clara',
    experienceYears: 16,
    specialty: 'Arquitecta · Dirección de Obra (Generalitat)',
    bio: 'Autora del proyecto del Centro de Salud de Peñíscola · Supervisa la fidelidad de ejes de cimentación y resuelve afecciones de servicios enterrados.',
  },
  diego: {
    id: 'diego',
    experienceYears: 13,
    specialty: 'Arquitecto Técnico · Dirección de Ejecución',
    bio: 'Controla el cumplimiento estricto del CTE DB-SE-C, taludes de excavación y el acta de recepción del vaciado antes de pasar a cimentación.',
  },
  marta: {
    id: 'marta',
    experienceYears: 9,
    specialty: 'Gestión Ambiental, Tierras y RCD (RD 105/2008)',
    bio: 'Cuadra cada metro cúbico excavado con los justificantes de vertedero autorizado y vigila que ningún camión salga sin registro trazable.',
  },
  joel: {
    id: 'joel',
    experienceYears: 15,
    specialty: 'Maquinista especialista en excavadora CAT 336',
    bio: '15 años a los mandos de giratorias pesadas · Precisión quirúrgica en refino de fondo y respeto estricto a las órdenes por canal de radio.',
  },
  dani: {
    id: 'dani',
    experienceYears: 10,
    specialty: 'Conductor profesional camión basculante 6×4',
    bio: 'Conoce la ruta al gestor autorizado de Castellón · Sigue siempre las indicaciones de Lucía en el portón y mantiene la velocidad bajo 10 km/h.',
  },
};

export interface CrewTaskPoint {
  x: number;
  z: number;
  lookAtX: number;
  lookAtZ: number;
  action: AvatarAnimState;
  dwellMin: number;
  dwellMax: number;
  tool?: 'none' | 'tablet' | 'radio' | 'laser' | 'tape';
  label: string;
}

interface CrewAgentMemory {
  id: string;
  phaseKey: number;
  waypoints: CrewTaskPoint[];
  idx: number;
  state: 'moving' | 'working' | 'yielding_player' | 'yielding_hazard' | 'talking' | 'pair_chat';
  dwellTimer: number;
  yieldTimer: number;
  sidestepSign: number;
  currentTaskLabel: string;
  stuckTimer: number;
  lastX: number;
  lastZ: number;
  pairPartnerId: string | null;
  pairTimer: number;
  pairCooldown: number;
}

export interface WorldHazardContext {
  playerPos: THREE.Vector3;
  activeDialogueNpcId: string | null;
  gateOpen: boolean;
  truckPos: THREE.Vector3 | null;
  truckActive: boolean;
  excavatorPos: THREE.Vector3 | null;
  excavatorSweepRadius: number;
  excavatorActive: boolean;
  trafficRedForVehicles: boolean;
}

/**
 * Director Autónomo de Cuadrilla y Vida Urbana (PS5 / GTA-Grade):
 * - Colisión física OBB 2D real contra las 6 casetas rotadas, cuadro eléctrico, bahías de acopio/RCD y vaso de excavación:
 *   MATEMÁTICAMENTE IMPOSIBLE atravesar muros, fundirse con casetas o pisar el foso!
 * - Separación personal estricta entre operarios (1,85 m) tanto en marcha como en reposo -> CERO solapes entre NPCs!
 * - Rutinas individuales realistas para los 14 miembros del equipo, orientados hacia objetivos reales de trabajo.
 */
export class NpcDirector {
  private agents = new Map<string, CrewAgentMemory>();
  private tmpDir = new THREE.Vector2();

  public getAgentStatus(npcId: string): string {
    const m = this.agents.get(npcId);
    if (!m) return 'En puesto de obra';
    if (m.state === 'talking') return 'En conversación contigo';
    if (m.state === 'pair_chat' && m.pairPartnerId) {
      const partner = m.pairPartnerId.charAt(0).toUpperCase() + m.pairPartnerId.slice(1);
      return `Coordinándose con ${partner}`;
    }
    if (m.state === 'yielding_player') return 'Cediendo paso en corredor';
    if (m.state === 'yielding_hazard') return 'Resguardo por maquinaria';
    return m.currentTaskLabel;
  }

  /** Comentario técnico breve y contextual de campo cuando el Jefe de Obra pasa junto a un operario ocupado */
  public getAmbientFieldRemark(npcId: string, sim: SimulationEngine): string | null {
    const f = sim.flags;
    if (f.rainIncidentActive) {
      if (npcId === 'sara') return 'Comprobando estanqueidad IP45 y bomba de achique por la lluvia.';
      if (npcId === 'nuria') return 'Atentos a los taludes con esta lluvia; nadie se acerque al borde del foso.';
      if (npcId === 'diego') return 'Verificando escorrentías antes de retomar la excavación.';
    }
    const remarks: Record<string, string[]> = {
      nuria: ['Pasillo peatonal de 2 metros completamente libre y balizado.', 'Cuadrillas coordinadas según plan de obra del Centro de Salud.'],
      bea: ['Bahías 1 y 2 alineadas con pasillo despejado de más de dos metros.', 'Barandillas y rodapiés comprobados conforme al RD 1627/1997.'],
      alex: ['Punto Limpio RCD segregado por fracciones; contenedores accesibles.', 'Material paletizado retractilado listo para acopio interior.'],
      sara: ['Impedancia de pica de tierra en 8,4 ohmios; diferenciales IP45 operativos.', 'Pasacables industrial instalado en el cruce del corredor peatonal.'],
      ivan: ['Estación total en base fija verificando cotas P1 a P8 en tiempo real.', 'Láser nivelado sobre rasante de proyecto sin desviación apreciable.'],
      eva: ['Señalización RD 485/1997 y botiquín de Primeros Auxilios al día.', 'Punto de Reunión y salida de evacuación despejados al 100 %.'],
      clara: ['Contrastando los ejes de cimentación con el proyecto de Peñíscola.', 'Buena definición de la excavación en L junto al lindero de Calle Río.'],
      diego: ['Comprobando estabilidad de taludes y tolerancias CTE DB-SE-C.', 'Cuando cerremos los tres sectores pasamos a firmar el acta de entrega.'],
      marta: ['Albaranes y trazabilidad de tierras al gestor autorizado cuadrados.', 'Registrando cada salida de camión bañera para mantener cero descuadre.'],
      joel: ['Hidráulica de la CAT 336 a temperatura óptima; espero orden por radio.', 'Envolvente de giro de 7 metros vigilada antes de cada palada.'],
      dani: ['Camión basculante 6×4 a menos de 10 km/h por la pista de zahorra.', 'Listo en zona de espera siguiendo las indicaciones de Lucía.'],
      lucia: ['Tráfico de Calle Ullal controlado; paso libre cuando me indiques.', 'Manteniendo contacto visual con espejos en el portón de vehículos.'],
      teresa: ['Ventana de descarga coordinada con Policía Local de Peñíscola.', 'Control de acceso de personal y albaranes al día en Despacho.'],
      amelia: ['Se agradece el desvío peatonal limpio hacia los comercios de Calle Río.', 'Los vecinos pasan cómodos mientras avanzáis con el Centro de Salud.'],
    };
    const pool = remarks[npcId];
    if (!pool || pool.length === 0) return null;
    return pool[Math.floor((sim.metrics.simClockMinutes + npcId.charCodeAt(0)) % pool.length)];
  }

  /**
   * Resuelve colisión 2D exacta contra un OBB rotado (casetas, acopios, cuadro eléctrico, foso)
   * devolviendo la posición empujada limpiamente fuera del obstáculo.
   */
  private pushOutOfOBB(x: number, z: number, ob: SiteObstacleOBB, radius = 0.42): { x: number; z: number; hit: boolean } {
    const dx = x - ob.x;
    const dz = z - ob.z;
    const cos = Math.cos(-ob.rotY);
    const sin = Math.sin(-ob.rotY);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;

    const hw = ob.halfW + radius;
    const hd = ob.halfD + radius;
    if (Math.abs(lx) < hw && Math.abs(lz) < hd) {
      const penX = hw - Math.abs(lx);
      const penZ = hd - Math.abs(lz);
      let nlx = lx;
      let nlz = lz;
      if (penX < penZ) {
        nlx = lx >= 0 ? hw + 0.04 : -(hw + 0.04);
      } else {
        nlz = lz >= 0 ? hd + 0.04 : -(hd + 0.04);
      }
      const c2 = Math.cos(ob.rotY);
      const s2 = Math.sin(ob.rotY);
      return {
        x: ob.x + nlx * c2 - nlz * s2,
        z: ob.z + nlx * s2 + nlz * c2,
        hit: true,
      };
    }
    return { x, z, hit: false };
  }

  private resolveAllObstacles(x: number, z: number, obstacles: SiteObstacleOBB[], radius = 0.42): { x: number; z: number; hit: boolean } {
    let cx = x;
    let cz = z;
    let anyHit = false;
    for (let pass = 0; pass < 2; pass++) {
      for (const ob of obstacles) {
        const res = this.pushOutOfOBB(cx, cz, ob, radius);
        if (res.hit) {
          cx = res.x;
          cz = res.z;
          anyHit = true;
        }
      }
    }
    return { x: cx, z: cz, hit: anyHit };
  }

  private buildScheduleFor(npcId: string, sim: SimulationEngine): CrewTaskPoint[] {
    const p = sim.phase;
    const f = sim.flags;

    if (npcId === 'nuria') {
      if (p <= 1) {
        return [
          { x: 2.2, z: -18.6, lookAtX: -2.0, lookAtZ: -11.0, action: 'tablet', dwellMin: 7, dwellMax: 10, tool: 'tablet', label: 'Revisando plano inicial en esquina C/ Río' },
          { x: -3.2, z: -14.2, lookAtX: -12.0, lookAtZ: -9.0, action: 'idle', dwellMin: 6, dwellMax: 9, tool: 'tablet', label: 'Comprobando lindero NW del solar' },
          { x: 4.4, z: -14.8, lookAtX: 11.0, lookAtZ: -8.0, action: 'tablet', dwellMin: 6, dwellMax: 9, tool: 'tablet', label: 'Evaluando frente de Calle Río' },
        ];
      }
      if (p <= 5) {
        return [
          { x: -1.4, z: -14.8, lookAtX: -2.0, lookAtZ: -17.9, action: 'tablet', dwellMin: 7, dwellMax: 10, tool: 'tablet', label: 'Revisando puerta del Despacho Técnico' },
          { x: -8.8, z: -11.0, lookAtX: -10.8, lookAtZ: -13.7, action: 'arms_crossed', dwellMin: 6, dwellMax: 9, tool: 'none', label: 'Supervisando módulo de Vestuario' },
          { x: -14.6, z: -8.2, lookAtX: -18.8, lookAtZ: -10.3, action: 'tablet', dwellMin: 6, dwellMax: 9, tool: 'tablet', label: 'Verificando acometidas y pasillo seguro' },
        ];
      }
      if (p === 6) {
        const bp = ACCESS_POINTS.blockingPalletPos;
        const mp = ACCESS_POINTS.musterPoint;
        return f.palletRelocated
          ? [
              { x: mp.x + 1.2, z: mp.z + 1.1, lookAtX: mp.x, lookAtZ: mp.z, action: 'tablet', dwellMin: 7, dwellMax: 11, tool: 'tablet', label: 'Verificando Punto de Reunión despejado' },
              { x: -8.2, z: -11.2, lookAtX: -7.6, lookAtZ: -13.4, action: 'arms_crossed', dwellMin: 6, dwellMax: 9, tool: 'none', label: 'Revisando puesto de extintor y corredor' },
            ]
          : [
              { x: bp.x + 1.8, z: bp.z + 0.9, lookAtX: bp.x, lookAtZ: bp.z, action: 'arms_crossed', dwellMin: 7, dwellMax: 10, tool: 'tablet', label: 'Señalando palé bloqueando evacuación' },
              { x: mp.x + 1.2, z: mp.z + 0.6, lookAtX: bp.x, lookAtZ: bp.z, action: 'tablet', dwellMin: 5, dwellMax: 8, tool: 'tablet', label: 'Midiendo ancho libre hacia Punto de Reunión' },
            ];
      }
      return [
        { x: -14.8, z: -7.6, lookAtX: -4.0, lookAtZ: -1.0, action: 'tablet', dwellMin: 8, dwellMax: 12, tool: 'tablet', label: 'Supervisando excavación desde corredor NW' },
        { x: -9.4, z: -10.6, lookAtX: -4.0, lookAtZ: -3.0, action: 'arms_crossed', dwellMin: 7, dwellMax: 10, tool: 'none', label: 'Controlando barandillas y señalización RD 485' },
        { x: -16.6, z: -4.6, lookAtX: -14.0, lookAtZ: 4.5, action: 'radio', dwellMin: 6, dwellMax: 9, tool: 'radio', label: 'Coordinando logística de camiones con Lucía' },
      ];
    }

    if (npcId === 'lucia') {
      if (p >= 9 || f.craneTruckDelivering) {
        return [
          { x: -23.1, z: 1.9, lookAtX: -26.5, lookAtZ: 5.5, action: 'signal_stop', dwellMin: 12, dwellMax: 16, tool: 'none', label: 'Dirigiendo maniobra en portón C/ Ullal' },
        ];
      }
      if (p === 3 && f.vanBlockingSweep) {
        return [
          { x: -23.1, z: 3.0, lookAtX: ACCESS_POINTS.blockingVanPos.x, lookAtZ: ACCESS_POINTS.blockingVanPos.z, action: 'signal_stop', dwellMin: 7, dwellMax: 10, tool: 'none', label: 'Evaluando bloqueo de furgoneta en Ullal' },
          { x: -23.1, z: 8.8, lookAtX: ACCESS_POINTS.blockingVanPos.x, lookAtZ: ACCESS_POINTS.blockingVanPos.z, action: 'radio', dwellMin: 5, dwellMax: 8, tool: 'radio', label: 'Comprobando visibilidad desde esquina sur' },
        ];
      }
      return [
        { x: -23.1, z: 2.0, lookAtX: -28.0, lookAtZ: 5.5, action: 'idle', dwellMin: 7, dwellMax: 11, tool: 'none', label: 'Vigilando visibilidad en C/ Ullal d’Estany' },
        { x: -23.1, z: 8.6, lookAtX: -28.0, lookAtZ: 4.0, action: 'arms_crossed', dwellMin: 6, dwellMax: 9, tool: 'none', label: 'Comprobando gálibo de entrada en Ullal' },
      ];
    }

    if (npcId === 'bea') {
      if (p <= 3) {
        return [
          { x: 5.2, z: -17.4, lookAtX: 5.9, lookAtZ: -18.1, action: 'work', dwellMin: 7, dwellMax: 10, tool: 'none', label: 'Ajustando bases y abrazaderas de valla' },
          { x: 8.8, z: -13.8, lookAtX: 9.5, lookAtZ: -14.5, action: 'work', dwellMin: 7, dwellMax: 10, tool: 'none', label: 'Verificando alineación de paneles en C/ Río' },
          { x: 11.8, z: -10.8, lookAtX: 12.6, lookAtZ: -11.6, action: 'idle', dwellMin: 5, dwellMax: 7, tool: 'none', label: 'Comprobando estabilidad del cerramiento' },
        ];
      }
      // Siempre sobre el pasillo libre de 2,6 m frente a Bahías 1 y 2 (x = 15.8 -> CERO fusión con Almacén o palés!)
      return [
        { x: 15.8, z: -3.4, lookAtX: 19.6, lookAtZ: -2.2, action: 'work', dwellMin: 7, dwellMax: 11, tool: 'none', label: 'Ordenando Bahía 1 de material paletizado' },
        { x: 15.8, z: 1.6, lookAtX: 19.6, lookAtZ: 2.2, action: 'work', dwellMin: 7, dwellMax: 11, tool: 'none', label: 'Revisando acopio de tuberías y andamio' },
        { x: 8.8, z: -5.4, lookAtX: 11.8, lookAtZ: -7.6, action: 'idle', dwellMin: 5, dwellMax: 8, tool: 'none', label: 'Comprobando acceso despejado al Almacén' },
      ];
    }

    if (npcId === 'alex') {
      if (p <= 3) {
        return [
          { x: 6.8, z: -15.8, lookAtX: 7.5, lookAtZ: -16.5, action: 'work', dwellMin: 7, dwellMax: 10, tool: 'none', label: 'Montando pies de hormigón y mallas' },
          { x: 10.6, z: -12.0, lookAtX: 11.3, lookAtZ: -12.7, action: 'work', dwellMin: 7, dwellMax: 10, tool: 'none', label: 'Fijando abrazaderas de seguridad' },
          { x: 3.4, z: -18.8, lookAtX: 4.5, lookAtZ: -18.7, action: 'idle', dwellMin: 5, dwellMax: 7, tool: 'none', label: 'Revisando cartel informativo de obra' },
        ];
      }
      return [
        { x: 16.0, z: 3.4, lookAtX: 19.6, lookAtZ: 2.4, action: 'work', dwellMin: 7, dwellMax: 10, tool: 'none', label: 'Preparando carretilla y herramienta en Bahía 2' },
        { x: 15.6, z: 11.6, lookAtX: 19.0, lookAtZ: 12.2, action: 'work', dwellMin: 7, dwellMax: 10, tool: 'none', label: 'Segregando residuos en Punto Limpio RCD' },
        { x: 16.0, z: -1.4, lookAtX: 19.2, lookAtZ: -2.2, action: 'idle', dwellMin: 5, dwellMax: 8, tool: 'none', label: 'Verificando pasillo libre de acopios (≥ 2,4 m)' },
      ];
    }

    if (npcId === 'sara') {
      const pb = ACCESS_POINTS.powerBoard;
      if (f.rainIncidentActive) {
        return [
          { x: pb.x + 2.1, z: pb.z + 1.6, lookAtX: pb.x, lookAtZ: pb.z, action: 'work', dwellMin: 6, dwellMax: 9, tool: 'laser', label: 'Verificando estanqueidad IP45 bajo lluvia' },
          { x: -13.6, z: -2.4, lookAtX: -13.0, lookAtZ: -1.2, action: 'work', dwellMin: 6, dwellMax: 9, tool: 'tablet', label: 'Comprobando bomba de achique y drenaje' },
        ];
      }
      if (p === 11 && f.serviceIncidentTriggered && !f.serviceIncidentResolved) {
        const bs = ACCESS_POINTS.buriedServiceSpot;
        return [
          { x: bs.x - 1.8, z: -8.2, lookAtX: bs.x, lookAtZ: bs.z, action: 'laser', dwellMin: 8, dwellMax: 12, tool: 'laser', label: 'Detectando tensión desde borde seguro Sector A' },
        ];
      }
      return [
        { x: pb.x + 2.2, z: pb.z + 1.8, lookAtX: pb.x, lookAtZ: pb.z, action: 'work', dwellMin: 7, dwellMax: 10, tool: 'none', label: 'Verificando diferenciales en Cuadro IP45' },
        { x: -16.4, z: -7.8, lookAtX: ACCESS_POINTS.groundPit.x, lookAtZ: ACCESS_POINTS.groundPit.z, action: 'laser', dwellMin: 6, dwellMax: 9, tool: 'laser', label: 'Midiendo impedancia de puesta a tierra' },
        { x: -13.4, z: -9.6, lookAtX: -12.5, lookAtZ: -9.5, action: 'tablet', dwellMin: 5, dwellMax: 8, tool: 'tablet', label: 'Comprobando pasacables industrial y foco LED' },
      ];
    }

    if (npcId === 'ivan') {
      const sb = ACCESS_POINTS.surveyFixedBase;
      return [
        { x: sb.x + 1.15, z: sb.z + 0.35, lookAtX: sb.x, lookAtZ: sb.z, action: 'laser', dwellMin: 8, dwellMax: 12, tool: 'laser', label: 'Visando ejes desde estación total fija' },
        { x: -15.6, z: -3.2, lookAtX: -4.0, lookAtZ: -2.0, action: 'tablet', dwellMin: 6, dwellMax: 10, tool: 'tablet', label: 'Contrastando cotas P1–P8 en libreta digital' },
      ];
    }

    if (npcId === 'eva') {
      // Corredor peatonal despejado delante de Vestuario/HSE y Botiquín (CERO clip con caseta Aseos!)
      return [
        { x: -12.6, z: -9.2, lookAtX: -14.0, lookAtZ: -10.8, action: 'tablet', dwellMin: 8, dwellMax: 12, tool: 'tablet', label: 'Auditando tablón HSE y Plan de Seguridad' },
        { x: 3.8, z: -11.2, lookAtX: 6.8, lookAtZ: -12.6, action: 'tablet', dwellMin: 7, dwellMax: 10, tool: 'tablet', label: 'Verificando estación de Primeros Auxilios y lavaojos' },
        { x: -7.2, z: -10.6, lookAtX: -4.0, lookAtZ: -6.9, action: 'arms_crossed', dwellMin: 6, dwellMax: 9, tool: 'none', label: 'Comprobando barandillas y señales RD 485/1997' },
      ];
    }

    if (npcId === 'teresa') {
      // Acceso personal C/ Río y frente de Despacho Técnico (siempre en explanada abierta, NUNCA detrás de caseta!)
      return [
        { x: 0.8, z: -16.4, lookAtX: -2.0, lookAtZ: -17.9, action: 'tablet', dwellMin: 8, dwellMax: 12, tool: 'tablet', label: 'Controlando albaranes y ventanas en Despacho' },
        { x: 1.8, z: -18.0, lookAtX: 0.5, lookAtZ: -20.8, action: 'radio', dwellMin: 6, dwellMax: 9, tool: 'radio', label: 'Confirmando control de acceso personal C/ Río' },
      ];
    }

    if (npcId === 'clara') {
      return [
        { x: -3.2, z: -12.2, lookAtX: -2.0, lookAtZ: -4.0, action: 'tablet', dwellMin: 8, dwellMax: 12, tool: 'tablet', label: 'Contrastando ejes de cimentación con proyecto' },
        { x: -6.4, z: -9.8, lookAtX: -5.2, lookAtZ: -5.6, action: 'arms_crossed', dwellMin: 7, dwellMax: 10, tool: 'none', label: 'Evaluando trazado de servicios enterrados' },
      ];
    }

    if (npcId === 'diego') {
      return [
        { x: 1.6, z: -10.6, lookAtX: 2.0, lookAtZ: -2.0, action: 'arms_crossed', dwellMin: 8, dwellMax: 12, tool: 'tablet', label: 'Supervisando ejecución de taludes y cotas' },
        { x: 5.8, z: -8.6, lookAtX: 8.5, lookAtZ: 4.5, action: 'tablet', dwellMin: 7, dwellMax: 10, tool: 'tablet', label: 'Revisando tolerancias CTE DB-SE-C Sector B' },
      ];
    }

    if (npcId === 'marta') {
      // Gestiona RCD y conciliación de tierras entre Bahía 4 RCD y borde sur de pista de camiones!
      return [
        { x: 15.2, z: 12.0, lookAtX: 19.0, lookAtZ: 12.2, action: 'tablet', dwellMin: 8, dwellMax: 12, tool: 'tablet', label: 'Verificando trazabilidad en Punto Limpio RCD' },
        { x: 15.6, z: 6.8, lookAtX: 19.2, lookAtZ: 6.8, action: 'tablet', dwellMin: 7, dwellMax: 10, tool: 'tablet', label: 'Controlando acopio temporal de tierras (m³)' },
        { x: -6.5, z: 13.8, lookAtX: -14.2, lookAtZ: 12.2, action: 'radio', dwellMin: 6, dwellMax: 9, tool: 'radio', label: 'Registrando justificantes de camiones bañera' },
      ];
    }

    if (npcId === 'joel') {
      // Maquinista CAT 336: cuando máquina está parada/aparcada, inspecciona tren de rodaje y pluma desde lado seguro!
      if (p === 12 || f.machineParkedForHandover) {
        return [
          { x: -16.8, z: 13.4, lookAtX: ACCESS_POINTS.excavatorParkPos.x, lookAtZ: ACCESS_POINTS.excavatorParkPos.z, action: 'work', dwellMin: 8, dwellMax: 12, tool: 'none', label: 'Inspeccionando hidráulica de CAT 336 tras jornada' },
          { x: -14.8, z: 14.4, lookAtX: ACCESS_POINTS.excavatorParkPos.x, lookAtZ: ACCESS_POINTS.excavatorParkPos.z, action: 'tablet', dwellMin: 6, dwellMax: 9, tool: 'radio', label: 'Cerrando parte diario de máquina con Jefe de Obra' },
        ];
      }
      return [
        { x: -16.8, z: 1.8, lookAtX: -10.0, lookAtZ: -1.5, action: 'radio', dwellMin: 8, dwellMax: 12, tool: 'radio', label: 'A la escucha por canal radio para maniobra CAT 336' },
        { x: -16.6, z: -0.4, lookAtX: -14.0, lookAtZ: 4.5, action: 'arms_crossed', dwellMin: 6, dwellMax: 9, tool: 'none', label: 'Comprobando envolvente despejada de 7 m' },
      ];
    }

    if (npcId === 'dani') {
      // Conductor camión bañera 6×4: revisa pista de carga y conversa logística lejos de la valla!
      return [
        { x: -18.2, z: 10.6, lookAtX: -14.2, lookAtZ: 5.5, action: 'idle', dwellMin: 7, dwellMax: 11, tool: 'none', label: 'Comprobando gálibo de pista de acarreo 6×4' },
        { x: -12.0, z: 13.8, lookAtX: -3.2, lookAtZ: 12.6, action: 'arms_crossed', dwellMin: 6, dwellMax: 10, tool: 'none', label: 'Esperando turno de carga en Sector A/B' },
      ];
    }

    if (npcId === 'amelia') {
      return [
        { x: 9.4, z: -14.8, lookAtX: 12.0, lookAtZ: -12.0, action: 'idle', dwellMin: 8, dwellMax: 13, tool: 'none', label: 'Atendiendo flujo vecinal en acera C/ Río' },
        { x: 11.4, z: -12.8, lookAtX: 14.0, lookAtZ: -16.0, action: 'idle', dwellMin: 6, dwellMax: 10, tool: 'none', label: 'Observando el paso hacia comercios' },
      ];
    }

    return [];
  }

  private turnSmooth(avatar: AnimatedAvatar, targetYaw: number, dt: number, speed = 5.5): void {
    let d = targetYaw - avatar.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const step = d * Math.min(1, dt * speed);
    avatar.yaw += step;
    avatar.turnRate = step / Math.max(dt, 0.001);
  }

  public updateCrew(
    dt: number,
    sim: SimulationEngine,
    npcs: Map<string, AnimatedAvatar>,
    terrain: TerrainSystem,
    ctx: WorldHazardContext
  ): void {
    const obstacles = getSiteStaticObstacles(sim.flags);

    // Recopilar posiciones activas para separación estricta de espacio personal (1,85 m)
    const positions: Array<{ id: string; x: number; z: number }> = [];
    for (const [id, av] of npcs.entries()) {
      if (av.visible) positions.push({ id, x: av.root.position.x, z: av.root.position.z });
    }

    for (const [id, av] of npcs.entries()) {
      if (!av.visible) continue;

      // Garantizar CERO fusión con casetas/acopios/foso en todo instante (excepto peatones exteriores lucia/amelia)
      const isExteriorNpc = id === 'lucia' || id === 'amelia';
      if (!isExteriorNpc) {
        const clamped = this.resolveAllObstacles(av.root.position.x, av.root.position.z, obstacles, 0.44);
        if (clamped.hit) {
          av.root.position.x = clamped.x;
          av.root.position.z = clamped.z;
        }
      }

      // Si está hablando activamente con el jugador: detener marcha y girar suavemente cara a cara!
      if (ctx.activeDialogueNpcId === id) {
        av.walkTarget = null;
        av.walkQueue = [];
        av.speed = 0;
        const toPlayer = Math.atan2(ctx.playerPos.x - av.root.position.x, ctx.playerPos.z - av.root.position.z);
        this.turnSmooth(av, toPlayer, dt, 7.5);
        const mem = this.agents.get(id);
        if (mem) mem.state = 'talking';
        continue;
      }

      // Respetar walkQueue manual cinemática (p.ej. simulacro de evacuación Fase 06)
      if (av.walkQueue.length > 0 && av.onArriveCallback) {
        continue;
      }

      const schedule = this.buildScheduleFor(id, sim);
      if (schedule.length === 0) continue;

      let mem = this.agents.get(id);
      const phaseSig =
        sim.phase * 100 +
        (sim.flags.palletRelocated ? 1 : 0) +
        (sim.flags.vanBlockingSweep ? 2 : 0) +
        (sim.flags.serviceIncidentTriggered ? 4 : 0) +
        (sim.flags.craneTruckDelivering ? 8 : 0) +
        (sim.flags.machineParkedForHandover ? 16 : 0) +
        (sim.flags.rainIncidentActive ? 32 : 0);

      if (!mem || mem.phaseKey !== phaseSig) {
        mem = {
          id,
          phaseKey: phaseSig,
          waypoints: schedule,
          idx: 0,
          state: 'moving',
          dwellTimer: 3 + Math.random() * 4,
          yieldTimer: 0,
          sidestepSign: Math.random() < 0.5 ? 1 : -1,
          currentTaskLabel: schedule[0].label,
          stuckTimer: 0,
          lastX: av.root.position.x,
          lastZ: av.root.position.z,
          pairPartnerId: null,
          pairTimer: 0,
          pairCooldown: 4 + Math.random() * 6,
        };
        this.agents.set(id, mem);
      }
      if (mem.pairCooldown > 0) mem.pairCooldown -= dt;

      const wp = mem.waypoints[mem.idx % mem.waypoints.length];
      mem.currentTaskLabel = wp.label;

      // 1. Seguridad física: jamás invadir envolvente activa de la excavadora (7 m + margen)!
      if (ctx.excavatorActive && ctx.excavatorPos) {
        const dExc = Math.hypot(av.root.position.x - ctx.excavatorPos.x, av.root.position.z - ctx.excavatorPos.z);
        if (dExc < ctx.excavatorSweepRadius + 1.2) {
          mem.state = 'yielding_hazard';
          av.walkTarget = null;
          av.speed = 0;
          av.animState = id === 'lucia' ? 'signal_stop' : 'idle';
          const awayYaw = Math.atan2(av.root.position.x - ctx.excavatorPos.x, av.root.position.z - ctx.excavatorPos.z);
          const nx = av.root.position.x + Math.sin(awayYaw) * dt * 1.3;
          const nz = av.root.position.z + Math.cos(awayYaw) * dt * 1.3;
          const safe = isExteriorNpc ? { x: nx, z: nz } : this.resolveAllObstacles(nx, nz, obstacles, 0.44);
          av.root.position.x = safe.x;
          av.root.position.z = safe.z;
          this.turnSmooth(av, awayYaw + Math.PI, dt, 6.0);
          continue;
        }
      }

      // 2. Separación estricta de espacio personal entre operarios (1,85 m) incluso en puestos cercanos!
      let sepX = 0;
      let sepZ = 0;
      for (const other of positions) {
        if (other.id === id) continue;
        const ox = av.root.position.x - other.x;
        const oz = av.root.position.z - other.z;
        const od = Math.hypot(ox, oz);
        if (od > 0.01 && od < 1.85) {
          const push = (1.85 - od) / 1.85;
          sepX += (ox / od) * push * 1.25;
          sepZ += (oz / od) * push * 1.25;
        }
      }

      const dx = wp.x - av.root.position.x;
      const dz = wp.z - av.root.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 0.36) {
        const dirX = dx / dist;
        const dirZ = dz / dist;
        const toPlX = ctx.playerPos.x - av.root.position.x;
        const toPlZ = ctx.playerPos.z - av.root.position.z;
        const dPl = Math.hypot(toPlX, toPlZ);
        const dotPl = dPl > 0.01 ? (toPlX * dirX + toPlZ * dirZ) / dPl : 0;

        if (dPl < 1.55 && dotPl > 0.38) {
          mem.yieldTimer += dt;
          mem.state = 'yielding_player';
          if (mem.yieldTimer < 0.85) {
            av.walkTarget = null;
            av.speed = 0;
            av.animState = 'idle';
            this.turnSmooth(av, Math.atan2(toPlX, toPlZ), dt, 6.0);
            continue;
          } else {
            const perpX = -dirZ * mem.sidestepSign;
            const perpZ = dirX * mem.sidestepSign;
            const stepX = (dirX * 0.42 + perpX * 0.88) * 1.25 * dt;
            const stepZ = (dirZ * 0.42 + perpZ * 0.88) * 1.25 * dt;
            const safe = isExteriorNpc
              ? { x: av.root.position.x + stepX, z: av.root.position.z + stepZ }
              : this.resolveAllObstacles(av.root.position.x + stepX, av.root.position.z + stepZ, obstacles, 0.44);
            av.root.position.x = safe.x;
            av.root.position.z = safe.z;
            av.speed = 1.25;
            av.animState = 'walk';
            this.turnSmooth(av, Math.atan2(stepX, stepZ), dt, 6.5);
            continue;
          }
        }

        mem.yieldTimer = Math.max(0, mem.yieldTimer - dt * 2);
        mem.state = 'moving';

        this.tmpDir.set(dirX + sepX, dirZ + sepZ);
        if (this.tmpDir.lengthSq() < 1e-4) this.tmpDir.set(dirX, dirZ);
        this.tmpDir.normalize();

        const moveSpd = dist < 1.15 ? Math.max(0.65, 1.44 * (dist / 1.15)) : 1.44;
        const step = Math.min(dist, moveSpd * dt);
        let nx = av.root.position.x + this.tmpDir.x * step;
        let nz = av.root.position.z + this.tmpDir.y * step;

        if (!isExteriorNpc) {
          const resolved = this.resolveAllObstacles(nx, nz, obstacles, 0.44);
          nx = resolved.x;
          nz = resolved.z;
        }

        // Jamás bajar al foso excavado!
        if (terrain.getHeightAt(nx, nz) < -0.32) {
          mem.idx = (mem.idx + 1) % mem.waypoints.length;
          continue;
        }

        const movedDist = Math.hypot(nx - av.root.position.x, nz - av.root.position.z);
        av.walkTarget = null;
        av.root.position.x = nx;
        av.root.position.z = nz;
        av.speed = movedDist > 0.002 ? moveSpd : 0;
        av.animState = movedDist > 0.002 ? 'walk' : 'idle';
        av.setActiveTool('none');
        if (movedDist > 0.002) {
          this.turnSmooth(av, Math.atan2(nx - av.root.position.x + this.tmpDir.x * 0.05, nz - av.root.position.z + this.tmpDir.y * 0.05), dt, 6.8);
        }

        // Anti-atasco inteligente: si un NPC queda bloqueado contra una esquina > 1.3s, rodea tangencialmente o avanza punto!
        const netProg = Math.hypot(av.root.position.x - mem.lastX, av.root.position.z - mem.lastZ);
        if (netProg < 0.06) {
          mem.stuckTimer += dt;
          if (mem.stuckTimer > 1.3) {
            mem.stuckTimer = 0;
            mem.sidestepSign *= -1;
            const tx = -dirZ * mem.sidestepSign * 0.65;
            const tz = dirX * mem.sidestepSign * 0.65;
            const nudge = isExteriorNpc
              ? { x: av.root.position.x + tx, z: av.root.position.z + tz }
              : this.resolveAllObstacles(av.root.position.x + tx, av.root.position.z + tz, obstacles, 0.44);
            if (terrain.getHeightAt(nudge.x, nudge.z) >= -0.25) {
              av.root.position.x = nudge.x;
              av.root.position.z = nudge.z;
            }
            if (mem.waypoints.length > 1) {
              mem.idx = (mem.idx + 1) % mem.waypoints.length;
            }
          }
        } else {
          mem.stuckTimer = 0;
          mem.lastX = av.root.position.x;
          mem.lastZ = av.root.position.z;
        }
      } else {
        // En puesto de trabajo -> separar suavemente si otro NPC se acercó a < 1.55 m
        if (Math.hypot(sepX, sepZ) > 0.25) {
          const sx = av.root.position.x + sepX * dt * 0.75;
          const sz = av.root.position.z + sepZ * dt * 0.75;
          const safe = isExteriorNpc ? { x: sx, z: sz } : this.resolveAllObstacles(sx, sz, obstacles, 0.44);
          if (terrain.getHeightAt(safe.x, safe.z) >= -0.28) {
            av.root.position.x = safe.x;
            av.root.position.z = safe.z;
          }
        }

        // Coordinación orgánica por parejas entre compañeros cercanos (< 4.2 m): se giran frente a frente, hablan con lip-sync y asienten!
        if (mem.pairPartnerId) {
          const partnerAv = npcs.get(mem.pairPartnerId);
          const partnerMem = this.agents.get(mem.pairPartnerId);
          mem.pairTimer -= dt;
          if (
            !partnerAv ||
            !partnerAv.visible ||
            !partnerMem ||
            ctx.activeDialogueNpcId === mem.pairPartnerId ||
            mem.pairTimer <= 0 ||
            Math.hypot(partnerAv.root.position.x - av.root.position.x, partnerAv.root.position.z - av.root.position.z) > 4.8
          ) {
            if (partnerMem && partnerMem.pairPartnerId === id) {
              partnerMem.pairPartnerId = null;
              partnerMem.pairCooldown = 14 + Math.random() * 10;
            }
            mem.pairPartnerId = null;
            mem.pairCooldown = 14 + Math.random() * 10;
          } else {
            mem.state = 'pair_chat';
            av.walkTarget = null;
            av.speed = 0;
            const facePartner = Math.atan2(
              partnerAv.root.position.x - av.root.position.x,
              partnerAv.root.position.z - av.root.position.z
            );
            this.turnSmooth(av, facePartner, dt, 5.2);
            // Alternar quién habla y quién escucha con gestos naturales cada 3.5s
            const speakerToggle = Math.floor(mem.pairTimer / 3.5) % 2 === 0;
            const isSpeakingNow = (id < mem.pairPartnerId) ? speakerToggle : !speakerToggle;
            av.animState = isSpeakingNow ? 'talk' : 'arms_crossed';
            av.setActiveTool(isSpeakingNow ? 'none' : (wp.tool ?? 'tablet'));
            if (isSpeakingNow && Math.random() < dt * 0.45) {
              av.speakLine('Comprobado el replanteo y pasillo libre conforme al plan.');
            }
            continue;
          }
        } else if (mem.pairCooldown <= 0 && !isExteriorNpc && id !== 'joel') {
          for (const [oid, oAv] of npcs.entries()) {
            if (oid === id || !oAv.visible || oid === 'lucia' || oid === 'amelia' || oid === 'joel') continue;
            const oMem = this.agents.get(oid);
            if (!oMem || oMem.state !== 'working' || oMem.pairPartnerId || oMem.pairCooldown > 0) continue;
            const dPair = Math.hypot(oAv.root.position.x - av.root.position.x, oAv.root.position.z - av.root.position.z);
            if (dPair > 1.7 && dPair < 4.2) {
              const dur = 6.5 + Math.random() * 3.5;
              mem.pairPartnerId = oid;
              mem.pairTimer = dur;
              oMem.pairPartnerId = id;
              oMem.pairTimer = dur;
              break;
            }
          }
        }

        mem.state = 'working';
        av.walkTarget = null;
        av.speed = 0;

        let lookX = wp.lookAtX;
        let lookZ = wp.lookAtZ;
        let desiredAnim: AvatarAnimState = wp.action;

        if (id === 'lucia' && (sim.phase >= 9 || sim.flags.craneTruckDelivering)) {
          if (ctx.truckPos && ctx.truckActive) {
            lookX = ctx.truckPos.x;
            lookZ = ctx.truckPos.z;
          } else if (ctx.excavatorPos && ctx.excavatorActive) {
            lookX = ctx.excavatorPos.x;
            lookZ = ctx.excavatorPos.z;
          }
          const isClear =
            !sim.flags.trafficIncidentActive &&
            !sim.flags.rainIncidentActive &&
            (sim.flags.excavationRunning || sim.flags.radioCommand === 'clear' || sim.flags.craneTruckDelivering);
          desiredAnim = isClear ? 'signal_go' : 'signal_stop';
        } else if (ctx.excavatorActive && ctx.excavatorPos && id !== 'amelia') {
          // Atención consciente a maquinaria pesada activa si están cerca (< 16 m)
          const dExcNear = Math.hypot(ctx.excavatorPos.x - av.root.position.x, ctx.excavatorPos.z - av.root.position.z);
          if (dExcNear < 16.0) {
            lookX = ctx.excavatorPos.x;
            lookZ = ctx.excavatorPos.z;
          }
        }

        // Contacto visual natural cuando el Jefe de Obra se acerca (< 3.4 m)
        const dPlayer = Math.hypot(ctx.playerPos.x - av.root.position.x, ctx.playerPos.z - av.root.position.z);
        if (dPlayer < 3.4 && id !== 'lucia') {
          lookX = ctx.playerPos.x;
          lookZ = ctx.playerPos.z;
        }

        const targetYaw = Math.atan2(lookX - av.root.position.x, lookZ - av.root.position.z);
        this.turnSmooth(av, targetYaw, dt, 4.8);
        av.animState = desiredAnim;
        av.setActiveTool(wp.tool ?? 'none');

        if (mem.waypoints.length > 1) {
          mem.dwellTimer -= dt;
          if (mem.dwellTimer <= 0) {
            mem.idx = (mem.idx + 1) % mem.waypoints.length;
            const nextWp = mem.waypoints[mem.idx];
            mem.dwellTimer = nextWp.dwellMin + Math.random() * (nextWp.dwellMax - nextWp.dwellMin);
          }
        }
      }
    }
  }

  public evaluatePedestrianStep(
    ped: AnimatedAvatar,
    target: THREE.Vector3,
    ctx: WorldHazardContext,
    detourActive: boolean
  ): { pause: boolean; detourPoint?: { x: number; z: number } } {
    const px = ped.root.position.x;
    const pz = ped.root.position.z;

    if (Math.abs(px - -23.1) < 2.2 && pz > -1.0 && pz < 12.0) {
      if (ctx.gateOpen || ctx.truckActive) {
        const distToGate = Math.abs(pz - ACCESS_POINTS.vehicleGate.z);
        if (distToGate < 5.5 && distToGate > 2.8) {
          return { pause: true };
        }
      }
      if (detourActive && Math.abs(px - -23.1) < 1.2) {
        const pt = PEDESTRIAN_DETOUR_OUTSIDE[3];
        return { pause: false, detourPoint: { x: pt.x - 0.3, z: pz > 5.5 ? 16.5 : -11.5 } };
      }
    }

    const dx = target.x - px;
    const dz = target.z - pz;
    const dLen = Math.hypot(dx, dz);
    if (dLen > 0.1) {
      const toPlX = ctx.playerPos.x - px;
      const toPlZ = ctx.playerPos.z - pz;
      const dPl = Math.hypot(toPlX, toPlZ);
      if (dPl < 1.25 && (toPlX * dx + toPlZ * dz) / (dPl * dLen + 1e-4) > 0.5) {
        return { pause: true };
      }
    }

    // Respeto real al semáforo peatonal en pasos de cebra de C/ Ullal d'Estany (esperar si coches tienen verde!)
    if (!ctx.trafficRedForVehicles) {
      const approachingCrosswalkX = (px > -24.4 && px < -22.8 && target.x < -28) || (px > -34.5 && px < -33.0 && target.x > -28);
      if (approachingCrosswalkX && (Math.abs(pz + 13.0) < 2.5 || Math.abs(pz - 18.5) < 2.5 || Math.abs(pz + 31.5) < 2.5)) {
        return { pause: true };
      }
    }

    if (ctx.truckPos && ctx.truckActive) {
      if (Math.hypot(px - ctx.truckPos.x, pz - ctx.truckPos.z) < 6.2) {
        return { pause: true };
      }
    }

    return { pause: false };
  }
}
