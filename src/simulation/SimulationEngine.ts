import {
  ActiveDialogue,
  BlockReason,
  ControlPointReading,
  EarthTripRecord,
  EvidenceRecord,
  GameMode,
  MilestoneId,
  PhaseId,
  RadioMessage,
  SaveSnapshot,
  ScenarioSeed,
  SectorId,
  SectorState,
  SimTask,
  SimulationMetrics,
  SiteWorldFlags,
  Vec2,
  Vec3,
} from '../types/simulation';
import { ACCESS_POINTS, STREET_REFS } from './SiteLayout';
import { PHASE_META } from './ScriptData';

const SAVE_STORAGE_KEY = 'antes_de_cimentar_saves_v1';

export interface WorldInteractable {
  id: string;
  label: string;
  sublabel: string;
  x: number;
  z: number;
  radius: number;
  kind: 'npc' | 'inspect' | 'object';
  npcId?: string;
  urgent?: boolean;
  onInteract: () => void;
}

/**
 * Motor Único de Estado y Simulación (Fases 00–12 + 4 Hitos Persistentes):
 * Gobierna en sincronía exacta mundo 3D, tareas, bloqueos multi-motivo, radio, diálogos,
 * conciliación de tierras, topografía y guardado/carga de hitos.
 */
export class SimulationEngine {
  public mode: GameMode = 'learning';
  public seed: ScenarioSeed = 'standard';
  public phase: PhaseId = 0;
  public completedMilestones = new Set<MilestoneId>();

  public flags: SiteWorldFlags;
  public metrics: SimulationMetrics;
  public sectors: Record<SectorId, SectorState>;
  public tasks: SimTask[] = [];
  public evidences: EvidenceRecord[] = [];
  public trips: EarthTripRecord[] = [];
  public radioLog: RadioMessage[] = [];
  public activeDialogue: ActiveDialogue | null = null;
  public lastControlPoints: ControlPointReading[] = [];

  private msgCounter = 1;
  private evCounter = 1;
  private tripCounter = 1;

  // Callbacks hacia GameApp / 3D / Audio / UI
  public onStateChanged?: () => void;
  public onRadioToast?: (msg: RadioMessage) => void;
  public onAlertBanner?: (title: string, detail: string, kind: 'warn' | 'error' | 'ok' | 'info') => void;
  public onFocusDialogue?: (npcId: string | null) => void;
  public onFocusInspect?: (pos: Vec3 | null) => void;
  public onTriggerPhoto?: (title: string, normRef: string) => void;
  public onRequestWorldAction?: (action: string, payload?: unknown) => void;
  public isInObservationArea?: () => boolean;
  public getDistanceToObservationM?: () => number;

  constructor() {
    this.flags = this.createInitialFlags();
    this.metrics = this.createInitialMetrics();
    this.sectors = this.createInitialSectors();
    this.rebuildTasks();
  }

  private createInitialFlags(): SiteWorldFlags {
    return {
      firstStreetVisited: 'none',
      visitedRio: false,
      visitedUllal: false,
      inspectedCorner: false,
      inspectedManhole: false,
      inspectedConnection: false,
      dossierApproved: false,
      deliveryWindowMode: 'none',
      prematureOrderAttempted: false,

      firstFencePlaced: false,
      signPlacedWrong: false,
      signPlacedCorrect: false,
      perimeterClosed: false,
      firstPhotoTaken: false,

      gatesConfigured: false,
      pedestrianDetourPlaced: false,
      vanBlockingSweep: false,
      vanConflictResolved: 'none',
      gateSweepVerified: false,

      craneTruckDelivering: false,
      cabinsDelivered: false,
      missingModuleResolved: false,
      storageAndRcdPlaced: false,

      waterSewerInstalled: false,
      powerBoardInstalled: false,
      groundRodVerified: false,
      cableCrossingExposed: false,
      cableProtectorPlaced: false,
      floodlightGlareActive: false,
      floodlightFixed: false,
      lightOutageTested: false,
      powerTestCertified: false,
      timeOfDay: 'morning',

      palletBlockingExit: false,
      palletRelocated: false,
      firstAidAndExtinguisherChecked: false,
      musterDrillDone: false,
      roundPhotosDone: false,

      surveyStationPlaced: false,
      stakesPlaced: false,
      buriedServiceMapped: false,
      buriedQueryRegistered: false,

      machineVariant: 'crawler_excavator',
      excavationStrategy: 'clean_swing',
      edgeGuardrailsPlaced: false,
      excavationPlanApproved: false,

      machineEnteredSite: false,
      machinePositioned: false,
      truckInWaitArea: false,
      swingTestDone: false,
      radioCommand: 'hold',

      activeExcavationSector: null,
      excavationRunning: false,
      serviceIncidentTriggered: false,
      serviceIncidentInspected: false,
      serviceIncidentResolved: false,
      rainIncidentActive: false,
      pumpInstalled: false,
      trafficIncidentActive: false,
      trafficIncidentCleared: false,

      machineParkedForHandover: false,
      finalSurveyDone: false,
      trimPassRequested: false,
      trimPassCompleted: false,
      handoverSigned: false,
    };
  }

  private createInitialMetrics(): SimulationMetrics {
    return {
      simClockMinutes: 480, // 08:00
      waitMinutesSaved: 0,
      reschedulesCount: 0,
      validEvidences: 0,
      excavatedTotalM3: 0,
      truckLoadedM3: 0,
      stockpiledM3: 0,
      disposedM3: 0,
      safetyStopsCount: 0,
    };
  }

  private createInitialSectors(): Record<SectorId, SectorState> {
    return {
      A: {
        id: 'A',
        name: 'Sector A · Bloque Norte-Oeste',
        status: 'pendiente',
        targetVolumeM3: 185,
        excavatedM3: 0,
        targetDepthM: 2.1,
        currentAvgDepthM: 0,
        blockReasons: [],
        needsTrimPass: false,
      },
      B: {
        id: 'B',
        name: 'Sector B · Bloque Sur-Este',
        status: 'pendiente',
        targetVolumeM3: 205,
        excavatedM3: 0,
        targetDepthM: 2.1,
        currentAvgDepthM: 0,
        blockReasons: [],
        needsTrimPass: true, // Deja una ligera desviación en P6 para probar el repaso en Fase 12!
      },
      C: {
        id: 'C',
        name: 'Sector C · Enlace y Rampa',
        status: 'pendiente',
        targetVolumeM3: 115,
        excavatedM3: 0,
        targetDepthM: 1.85,
        currentAvgDepthM: 0,
        blockReasons: [],
        needsTrimPass: false,
      },
    };
  }

  public startNewGame(mode: GameMode, seed: ScenarioSeed): void {
    this.mode = mode;
    this.seed = seed;
    this.phase = 0;
    this.completedMilestones.clear();
    this.flags = this.createInitialFlags();
    this.metrics = this.createInitialMetrics();
    this.sectors = this.createInitialSectors();
    this.evidences = [];
    this.trips = [];
    this.radioLog = [];
    this.activeDialogue = null;
    this.rebuildTasks();

    this.pushRadio(
      'OBRA-CH1',
      'Nuria',
      'Encargada de Obra',
      'Buenos días, jefe. Acabamos de llegar a la esquina de Calle Río. El solar está limpio y sin implantar. Acércate y decidimos por dónde empezamos el reconocimiento.',
      false
    );
    this.emitChange();
  }

  public formatClock(): string {
    const mins = Math.floor(this.metrics.simClockMinutes) % (24 * 60);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  public tickClock(dt: number, tabletOpen: boolean): void {
    if (this.mode === 'learning' && (tabletOpen || this.activeDialogue)) return;
    // 1 segundo real = ~0.25 minutos de reloj de obra
    this.metrics.simClockMinutes += dt * 0.25;
  }

  public pushRadio(
    channel: RadioMessage['channel'],
    sender: string,
    role: string,
    text: string,
    urgent = false
  ): void {
    const msg: RadioMessage = {
      id: `rm_${this.msgCounter++}`,
      channel,
      sender,
      role,
      text,
      time: this.formatClock(),
      urgent,
    };
    this.radioLog.unshift(msg);
    if (this.radioLog.length > 60) this.radioLog.pop();
    this.onRadioToast?.(msg);
  }

  public addEvidence(
    title: string,
    type: EvidenceRecord['type'],
    actor: string,
    details: string,
    normRef?: string,
    imageDataUrl?: string
  ): void {
    const rec: EvidenceRecord = {
      id: `ev_${this.evCounter++}`,
      phase: this.phase,
      title,
      type,
      actor,
      timestamp: this.formatClock(),
      details,
      normRef,
      imageDataUrl,
    };
    this.evidences.unshift(rec);
    this.metrics.validEvidences = this.evidences.length;
    this.emitChange();
  }

  public openDialogue(d: ActiveDialogue): void {
    this.activeDialogue = d;
    this.onFocusDialogue?.(d.speakerId);
    this.emitChange();
  }

  public closeDialogue(): void {
    this.activeDialogue = null;
    this.onFocusDialogue?.(null);
    this.onFocusInspect?.(null);
    this.emitChange();
  }

  public getPhaseMeta() {
    return PHASE_META[this.phase];
  }

  private advancePhase(next: PhaseId, bannerTitle: string, bannerDetail: string): void {
    if (next <= this.phase) return;
    this.phase = next;
    this.rebuildTasks();
    this.onAlertBanner?.(bannerTitle, bannerDetail, 'ok');
    this.emitChange();
  }

  public emitChange(): void {
    this.rebuildTasks();
    this.onStateChanged?.();
  }

  /**
   * Comprueba si la fase actual ha cumplido TODAS sus condiciones de conformidad para avanzar
   */
  public checkPhaseProgression(playerPos: Vec3, playerYaw: number, terrainHeights: number[]): void {
    const f = this.flags;

    if (this.phase === 0 && f.visitedRio && f.visitedUllal) {
      this.advancePhase(
        1,
        'FASE 01 · RECORRER, RECONOCER Y RESERVAR',
        'Has reconocido Calle Río y Calle Ullal d’Estany. Inspecciona los 3 puntos del solar y coordina con Eva y Teresa.'
      );
      this.pushRadio(
        'LOGISTICA-CH4',
        'Teresa',
        'Operaciones',
        'Te espero cerca del vértice Norte con el expediente. Antes de mandar camión, dime qué tramo de calle necesitas.'
      );
    } else if (
      this.phase === 1 &&
      f.inspectedCorner &&
      f.inspectedManhole &&
      f.inspectedConnection &&
      f.dossierApproved &&
      f.deliveryWindowMode !== 'none'
    ) {
      this.completedMilestones.add('M1_EXPEDIENTE');
      this.saveMilestone('M1_EXPEDIENTE', 'Hito 1 · Expediente listo', playerPos, playerYaw, terrainHeights);
      this.advancePhase(
        2,
        'HITO 1 GUARDADO · FASE 02 PRIMERA VALLA Y CARTEL',
        'Implantación habilitada. Habla con Bea y Álex en C/ Río para montar el primer tramo de vallado y colocar el cartel.'
      );
      this.pushRadio(
        'OBRA-CH1',
        'Bea',
        'Oficial de Obra',
        'Ya tenemos los primeros paneles de malla y bases lastradas descargados en Calle Río. Dinos cómo arrancamos.'
      );
    } else if (this.phase === 2 && f.perimeterClosed && f.signPlacedCorrect && f.firstPhotoTaken) {
      f.vanBlockingSweep = true; // Furgoneta estacionada invade maniobra en Fase 03!
      this.advancePhase(
        3,
        'FASE 03 · DOS PUERTAS Y RECORRIDO CONTINUO',
        'Perímetro cerrado. Configura el portón de Ullal y el acceso peatonal de Río; hay una furgoneta invadiendo el giro.'
      );
      this.pushRadio(
        'MANIOBRA-CH2',
        'Lucía',
        'Señalista',
        'Atención en Ullal d’Estany: una furgoneta de reparto está aparcada invadiendo el barrido de entrada de camiones.'
      );
    } else if (this.phase === 3 && f.gatesConfigured && f.pedestrianDetourPlaced && f.vanConflictResolved !== 'none' && f.gateSweepVerified) {
      this.advancePhase(
        4,
        'FASE 04 · ENTREGA Y CASETAS',
        'Accesos segregados y verificados. Coordina con Teresa y Nuria el izado de casetas modulares y los acopios.'
      );
      this.pushRadio(
        'LOGISTICA-CH4',
        'Teresa',
        'Operaciones',
        'El camión grúa con los módulos de vestuario (6,00×2,40), comedor, despacho y aseos está listo para entrar por Ullal.'
      );
    } else if (this.phase === 4 && f.cabinsDelivered && f.missingModuleResolved && f.storageAndRcdPlaced) {
      this.advancePhase(
        5,
        'FASE 05 · AGUA, SANEAMIENTO, CUADRO Y LUZ',
        'Casetas asentadas. Acércate al cuadro provisional con Sara para redes, pasacables y prueba de focos al atardecer.'
      );
      this.pushRadio(
        'OBRA-CH1',
        'Sara',
        'Instaladora Autorizada',
        'Ya estoy junto al punto del cuadro provisional. Revisamos agua, saneamiento, toma de tierra y tendido protegido.'
      );
    } else if (
      this.phase === 5 &&
      f.waterSewerInstalled &&
      f.powerBoardInstalled &&
      f.groundRodVerified &&
      f.cableProtectorPlaced &&
      f.floodlightFixed &&
      f.powerTestCertified
    ) {
      f.timeOfDay = 'morning';
      f.palletBlockingExit = true; // Palé obstruyendo vía de evacuación en Fase 06!
      this.advancePhase(
        6,
        'FASE 06 · RONDA DE IMPLANTACIÓN Y EMERGENCIA',
        'Suministros certificados. Nuria convoca la ronda preventiva: comprueba botiquín, extintor y despeja la salida.'
      );
      this.pushRadio(
        'SEGURIDAD-CH3',
        'Nuria',
        'Encargada de Obra',
        '¡Ojo! Una descarga ha dejado un palé de sacos bloqueando el paso al punto de reunión. Míralo y dime dónde lo movemos.'
      );
    } else if (
      this.phase === 6 &&
      f.palletRelocated &&
      f.firstAidAndExtinguisherChecked &&
      f.musterDrillDone &&
      f.roundPhotosDone
    ) {
      this.completedMilestones.add('M2_RECINTO');
      this.saveMilestone('M2_RECINTO', 'Hito 2 · Recinto funcional', playerPos, playerYaw, terrainHeights);
      this.advancePhase(
        7,
        'HITO 2 GUARDADO · FASE 07 REPLANTEO Y SERVICIOS ENTERRADOS',
        'Recinto funcional validado. Reúnete con Iván (topógrafo) y Clara (arquitecta) para replantear ejes y cruzar servicios.'
      );
      this.pushRadio(
        'OBRA-CH1',
        'Iván',
        'Topógrafo',
        'He estacionado la referencia fija fuera del movimiento de tierras. Ven a revisar ejes y los registros enterrados.'
      );
    } else if (this.phase === 7 && f.surveyStationPlaced && f.stakesPlaced && f.buriedServiceMapped && f.buriedQueryRegistered) {
      this.advancePhase(
        8,
        'FASE 08 · PREPARAR LA EXCAVACIÓN',
        'Replanteo listo. Define máquina, protecciones de borde, estrategia operativa y gestión de tierras con Diego, Eva y Marta.'
      );
      this.pushRadio(
        'OBRA-CH1',
        'Diego',
        'Dirección de Ejecución',
        'Antes de encender ningún motor, confirmemos protecciones de borde, tipo de excavadora y turnos de camión con Marta.'
      );
    } else if (this.phase === 8 && f.edgeGuardrailsPlaced && f.excavationPlanApproved) {
      this.completedMilestones.add('M3_REPLANTEO');
      this.saveMilestone('M3_REPLANTEO', 'Hito 3 · Replanteo validado', playerPos, playerYaw, terrainHeights);
      this.sectors.A.status = 'habilitado';
      this.sectors.B.status = 'habilitado';
      this.sectors.C.status = 'habilitado';
      this.advancePhase(
        9,
        'HITO 3 GUARDADO · FASE 09 ENTRADA DE LA MÁQUINA',
        'Sitúate en la franja segura de Ullal y usa la Radio (R) o habla con Lucía para autorizar la entrada y prueba de giro.'
      );
      this.pushRadio(
        'MANIOBRA-CH2',
        'Lucía',
        'Señalista',
        'Portón libre. Camino de personal protegido. Mantenemos el camión fuera hasta mi aviso. Confirma maniobra por radio (R).'
      );
    } else if (this.phase === 9 && f.machineEnteredSite && f.machinePositioned && f.swingTestDone) {
      this.advancePhase(
        10,
        'FASE 10 · PRIMER CAZO Y AVANCE POR SECTORES',
        'Prueba de giro registrada. Ordena «Empezar Sector A» por Radio (R) y supervisa el vaciado desde zona segura.'
      );
      this.pushRadio(
        'MANIOBRA-CH2',
        'Joel',
        'Maquinista',
        'Máquina estabilizada y prueba de giro conforme. Cuando me des la orden por radio (R) meto el primer cazo en el Sector A.'
      );
    } else if (this.phase === 10 && f.serviceIncidentTriggered) {
      this.advancePhase(
        11,
        'FASE 11 · INCIDENCIA Y RECUPERACIÓN',
        '¡Parada por indicio de servicio enterrado en Sector A! Inspecciona desde el borde seguro y coordina con Sara.'
      );
    } else if (
      (this.phase === 10 || this.phase === 11) &&
      f.serviceIncidentResolved &&
      !f.rainIncidentActive &&
      !f.trafficIncidentActive &&
      this.sectors.A.status === 'excavado' &&
      this.sectors.B.status === 'excavado' &&
      this.sectors.C.status === 'excavado'
    ) {
      this.advancePhase(
        12,
        'FASE 12 · COTA DE ENTREGA',
        'Sectores excavados. Pide a Joel aparcar la máquina por Radio (R) y convoca a Iván y Diego para comprobar cotas P1–P8.'
      );
      this.pushRadio(
        'OBRA-CH1',
        'Diego',
        'Dirección de Ejecución',
        'Cuando la máquina quede en punto de espera, dame la última comprobación de cotas de los sectores y los justificantes de tierras.'
      );
    }
  }

  /**
   * Genera los puntos interactivos activos del mundo según la fase actual
   */
  public getWorldInteractables(): WorldInteractable[] {
    const list: WorldInteractable[] = [];
    const f = this.flags;

    // --- FASE 00: Nuria, Amelia (C/ Río) y Lucía (C/ Ullal d'Estany) ---
    list.push({
      id: 'npc_nuria',
      label: 'Hablar con Nuria (Encargada)',
      sublabel: this.phase === 0 ? 'Primer reconocimiento del solar' : 'Coordinación de cuadrillas y tajo',
      x: 2.2,
      z: -19.2,
      radius: 3.4,
      kind: 'npc',
      npcId: 'nuria',
      urgent: this.phase === 0 || this.phase === 6,
      onInteract: () => this.talkToNuria(),
    });

    list.push({
      id: 'npc_amelia',
      label: 'Hablar con Amelia (Vecina C/ Río)',
      sublabel: 'Flujo peatonal y comercios de Calle Río',
      x: 9.4,
      z: -14.8,
      radius: 3.4,
      kind: 'npc',
      npcId: 'amelia',
      urgent: this.phase === 0 && !f.visitedRio,
      onInteract: () => this.talkToAmelia(),
    });

    list.push({
      id: 'npc_lucia',
      label: 'Hablar con Lucía (Señalista)',
      sublabel: 'Giro de camiones y control en C/ Ullal d’Estany',
      x: -23.1,
      z: 2.2,
      radius: 3.6,
      kind: 'npc',
      npcId: 'lucia',
      urgent: (this.phase === 0 && !f.visitedUllal) || this.phase === 3 || this.phase === 9,
      onInteract: () => this.talkToLucia(),
    });

    // --- FASE 01: Puntos de inspección física + Eva + Teresa ---
    if (this.phase >= 1) {
      if (!f.inspectedCorner) {
        list.push({
          id: 'insp_corner',
          label: 'Inspeccionar esquina y lindero Noroeste',
          sublabel: 'Contrastar lindero físico con lámina 808',
          x: -21.5,
          z: -11.0,
          radius: 3.6,
          kind: 'inspect',
          urgent: this.phase === 1,
          onInteract: () => {
            f.inspectedCorner = true;
            this.onFocusInspect?.({ x: -22.0, y: 0.4, z: -11.0 });
            this.addEvidence('Reconocimiento de lindero NW', 'inspeccion', 'Jefe de Obra', 'Lindero C/ Ullal d’Estany libre de obstáculos fijos; ancho de acera 2,10 m.', 'TFG p. 808 · TMA/851/2021');
            this.onAlertBanner?.('Lindero NW comprobado', 'Ancho de acera medido: 2,10 m. Queda registrado en la tableta.', 'ok');
            setTimeout(() => this.onFocusInspect?.(null), 1600);
            this.emitChange();
          },
        });
      }
      if (!f.inspectedManhole) {
        list.push({
          id: 'insp_manhole',
          label: 'Inspeccionar registro de servicios existente',
          sublabel: 'Identificar tapa y trazado exterior antes de clavar nada',
          x: -23.0,
          z: -8.5,
          radius: 3.4,
          kind: 'inspect',
          urgent: this.phase === 1,
          onInteract: () => {
            f.inspectedManhole = true;
            this.onFocusInspect?.({ x: -23.0, y: 0.2, z: -8.5 });
            this.addEvidence('Identificación de registro exterior BT/Telecom', 'inspeccion', 'Jefe de Obra', 'Arqueta existente señalizada fuera de la línea de vallado.', 'RD 1627/1997 IV.C.9 · RD 614/2001');
            this.onAlertBanner?.('Registro identificado', 'Evitarás clavar picas o excavar sobre este servicio sin autorización.', 'ok');
            setTimeout(() => this.onFocusInspect?.(null), 1600);
            this.emitChange();
          },
        });
      }
      if (!f.inspectedConnection) {
        list.push({
          id: 'insp_conn',
          label: 'Inspeccionar puntos de acometida (Agua / Saneamiento)',
          sublabel: 'Vértice Norte hacia Calle Río (Lámina 808)',
          x: -1.5,
          z: -21.2,
          radius: 3.4,
          kind: 'inspect',
          urgent: this.phase === 1,
          onInteract: () => {
            f.inspectedConnection = true;
            this.onFocusInspect?.({ x: -1.5, y: 0.2, z: -21.2 });
            this.addEvidence('Puntos de conexión agua y saneamiento', 'inspeccion', 'Jefe de Obra', 'Acometidas localizadas junto al futuro acceso de personal según plano 808.', 'TFG p. 808');
            this.onAlertBanner?.('Acometidas comprobadas', 'Ubicación coherente con las futuras casetas de vestuario y aseos.', 'ok');
            setTimeout(() => this.onFocusInspect?.(null), 1600);
            this.emitChange();
          },
        });
      }

      list.push({
        id: 'npc_teresa',
        label: 'Hablar con Teresa (Operaciones)',
        sublabel: 'Paquete de arranque, citas y camión grúa',
        x: -3.8,
        z: -19.5,
        radius: 3.4,
        kind: 'npc',
        npcId: 'teresa',
        urgent: (this.phase === 1 && f.deliveryWindowMode === 'none') || this.phase === 4,
        onInteract: () => this.talkToTeresa(),
      });

      list.push({
        id: 'npc_eva',
        label: 'Hablar con Eva (Coord. Seguridad y Salud)',
        sublabel: 'Aprobación PSS, ocupación de vía y rondas',
        x: -14.2,
        z: -10.8,
        radius: 3.5,
        kind: 'npc',
        npcId: 'eva',
        urgent: (this.phase === 1 && !f.dossierApproved) || this.phase === 6 || this.phase === 8,
        onInteract: () => this.talkToEva(),
      });
    }

    // --- FASE 02+: Bea y Álex ---
    if (this.phase >= 2) {
      list.push({
        id: 'npc_bea',
        label: 'Hablar con Bea (Oficial de Obra)',
        sublabel: 'Montaje de vallas, carteles y correcciones',
        x: 5.8,
        z: -16.8,
        radius: 3.6,
        kind: 'npc',
        npcId: 'bea',
        urgent: this.phase === 2,
        onInteract: () => this.talkToBea(),
      });
    }

    // --- FASE 05+: Sara (Instaladora Eléctrica) ---
    if (this.phase >= 5) {
      list.push({
        id: 'npc_sara',
        label: 'Hablar con Sara (Instaladora Autorizada)',
        sublabel: 'Cuadro IP45, pasacables, focos y servicios',
        x: ACCESS_POINTS.powerBoard.x + 1.4,
        z: ACCESS_POINTS.powerBoard.z + 1.4,
        radius: 3.8,
        kind: 'npc',
        npcId: 'sara',
        urgent: this.phase === 5 || (this.phase === 11 && f.serviceIncidentTriggered && !f.serviceIncidentResolved),
        onInteract: () => this.talkToSara(),
      });
    }

    // --- FASE 06: Inspeccionar palé bloqueante + Botiquín/Extintor ---
    if (this.phase === 6 && f.palletBlockingExit && !f.palletRelocated) {
      list.push({
        id: 'insp_bad_pallet',
        label: 'Resolver palé en vía de evacuación',
        sublabel: 'Bloqueo detectado entre casetas y punto de reunión',
        x: ACCESS_POINTS.blockingPalletPos.x,
        z: ACCESS_POINTS.blockingPalletPos.z,
        radius: 3.5,
        kind: 'object',
        urgent: true,
        onInteract: () => this.resolveBlockingPallet(),
      });
    }
    if (this.phase === 6 && !f.firstAidAndExtinguisherChecked) {
      list.push({
        id: 'insp_extinguisher',
        label: 'Verificar Extintor ABC y Botiquín',
        sublabel: 'Ronda preventiva de emergencia',
        x: -7.8,
        z: -13.1,
        radius: 3.4,
        kind: 'inspect',
        urgent: true,
        onInteract: () => {
          f.firstAidAndExtinguisherChecked = true;
          this.addEvidence('Comprobación de extintor y botiquín', 'inspeccion', 'Jefe de Obra', 'Extintor ABC 6 kg con presión en verde y botiquín completo en caseta de primeros auxilios.', 'RD 1627/1997 IV.A.5,14');
          this.onAlertBanner?.('Medios de emergencia conformes', 'Extintor y botiquín accesibles y señalizados según RD 485/1997.', 'ok');
          this.emitChange();
        },
      });
    }

    // --- FASE 07+: Iván (Topógrafo) y Clara (Arquitecta) ---
    if (this.phase >= 7) {
      list.push({
        id: 'npc_ivan',
        label: 'Hablar con Iván (Topógrafo)',
        sublabel: 'Estación fija, ejes, servicios y cotas P1–P8',
        x: ACCESS_POINTS.surveyFixedBase.x + 1.2,
        z: ACCESS_POINTS.surveyFixedBase.z + 0.5,
        radius: 3.6,
        kind: 'npc',
        npcId: 'ivan',
        urgent: this.phase === 7 || (this.phase === 12 && !f.finalSurveyDone),
        onInteract: () => this.talkToIvan(),
      });
      list.push({
        id: 'npc_clara',
        label: 'Hablar con Clara (Arquitecta · Dir. Obra)',
        sublabel: 'Consultas técnicas y discrepancias de proyecto',
        x: -4.2,
        z: -13.2,
        radius: 3.5,
        kind: 'npc',
        npcId: 'clara',
        urgent: this.phase === 7 && f.buriedServiceMapped && !f.buriedQueryRegistered,
        onInteract: () => this.talkToClara(),
      });
    }

    // --- FASE 08+: Diego (Dir. Ejecución) y Marta (Tierras/RCD) ---
    if (this.phase >= 8) {
      list.push({
        id: 'npc_diego',
        label: 'Hablar con Diego (Dir. Ejecución)',
        sublabel: 'Plan de excavación y recepción final de cotas',
        x: -6.2,
        z: -12.4,
        radius: 3.6,
        kind: 'npc',
        npcId: 'diego',
        urgent: this.phase === 8 || this.phase === 12,
        onInteract: () => this.talkToDiego(),
      });
      list.push({
        id: 'npc_marta',
        label: 'Hablar con Marta (Gestora Tierras y RCD)',
        sublabel: 'Turnos de camión y justificantes de salida',
        x: -17.4,
        z: 8.8,
        radius: 3.6,
        kind: 'npc',
        npcId: 'marta',
        urgent: this.phase === 8 && !f.excavationPlanApproved,
        onInteract: () => this.talkToMarta(),
      });
    }

    // --- FASE 11: Inspeccionar hallazgo de servicio desde borde seguro ---
    if (this.phase === 11 && f.serviceIncidentTriggered && !f.serviceIncidentInspected) {
      list.push({
        id: 'insp_buried_hit',
        label: 'Inspeccionar indicio de servicio (desde borde seguro)',
        sublabel: 'Hallazgo en talud norte del Sector A',
        x: ACCESS_POINTS.buriedServiceSpot.x - 1.5,
        z: ACCESS_POINTS.buriedServiceSpot.z - 2.6, // En franja segura fuera del talud!
        radius: 4.5,
        kind: 'inspect',
        urgent: true,
        onInteract: () => {
          f.serviceIncidentInspected = true;
          this.onFocusInspect?.({
            x: ACCESS_POINTS.buriedServiceSpot.x,
            y: -0.7,
            z: ACCESS_POINTS.buriedServiceSpot.z,
          });
          this.addEvidence('Inspección segura de hallazgo de conducción', 'consulta', 'Jefe de Obra', 'Se observa prisma de hormigón y cinta amarilla en borde norte del Sector A. Se mantiene zona balizada y máquina parada.', 'RD 1627/1997 IV.C.9');
          this.pushRadio('OBRA-CH1', 'Tú (Jefe de Obra)', 'Jefe de Obra', 'Sara, confirmo desde zona segura un prisma con cinta de advertencia en Sector A. Acércate a verificarlo; mientras tanto evaluamos Sector B.');
          setTimeout(() => this.onFocusInspect?.(null), 1800);
          this.emitChange();
        },
      });
    }

    return list;
  }

  // ==================== DIÁLOGOS Y DECISIONES POR PERSONAJE ====================

  private talkToNuria(): void {
    const f = this.flags;
    if (this.phase === 0) {
      this.openDialogue({
        speakerId: 'nuria',
        speakerName: 'Nuria',
        speakerRole: 'Encargada de Obra',
        channel: 'TERRENO',
        text: 'Aquí tenemos el solar vacío del futuro Centro de Salud de Peñíscola. Antes de descargar ni una sola valla, dime qué calle quieres reconocer primero para organizar los accesos.',
        normNote: 'TFG Peñíscola p. 808: Acceso de vehículos por C/ Ullal d’Estany y acceso de personal hacia C/ Río.',
        choices: [
          {
            id: 'go_rio',
            label: 'Reconocer primero Calle Río (flujo peatonal y comercios)',
            hint: 'Habla con Amelia en la acera noreste',
            action: () => {
              if (f.firstStreetVisited === 'none') f.firstStreetVisited = 'rio';
              this.pushRadio('OBRA-CH1', 'Nuria', 'Encargada', 'Perfecto, ve hacia Calle Río a hablar con los vecinos y luego pásate por Ullal d’Estany con Lucía.');
              this.closeDialogue();
            },
          },
          {
            id: 'go_ullal',
            label: 'Reconocer primero Calle Ullal d’Estany (giro de camiones)',
            hint: 'Habla con Lucía en el vial oeste',
            action: () => {
              if (f.firstStreetVisited === 'none') f.firstStreetVisited = 'ullal';
              this.pushRadio('OBRA-CH1', 'Nuria', 'Encargada', 'Buen criterio, comprueba primero el radio de camiones con Lucía en Ullal d’Estany y luego revisa Calle Río.');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Ahora vuelvo', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    if (this.phase === 6) {
      this.openDialogue({
        speakerId: 'nuria',
        speakerName: 'Nuria',
        speakerRole: 'Encargada de Obra',
        channel: 'TERRENO',
        text: f.palletRelocated
          ? 'La salida ya está limpia y el botiquín y extintor revisados. ¿Lanzamos la charla de arranque y el simulacro corto de conteo en el punto de reunión?'
          : '«Dime por dónde vamos a pasar si hay una emergencia»: un palé de sacos bloquea la ruta al punto de reunión. Muévelo primero a la zona de acopios.',
        normNote: 'RD 1627/1997 Anx. IV.A.4 · Lámina 813 recorridos de evacuación.',
        choices: [
          {
            id: 'relocate_now',
            label: 'Mandar a Álex y Bea reubicar el palé a Acopios (Calle Río)',
            disabled: f.palletRelocated,
            action: () => {
              this.resolveBlockingPallet();
              this.closeDialogue();
            },
          },
          {
            id: 'muster_drill',
            label: 'Realizar charla de arranque y conteo de avatares en Punto de Reunión',
            disabled: !f.palletRelocated || !f.firstAidAndExtinguisherChecked || f.musterDrillDone,
            hint: !f.palletRelocated
              ? 'Requiere despejar el palé primero'
              : !f.firstAidAndExtinguisherChecked
                ? 'Verifica antes el extintor y botiquín'
                : 'Reúne a la cuadrilla y registra la ronda',
            action: () => {
              f.musterDrillDone = true;
              this.addEvidence('Simulacro corto y conteo en Punto de Reunión', 'inspeccion', 'Nuria / Jefe de Obra', '7/7 operarios presentes en punto de reunión exterior. Radio CH1/CH2 verificada.', 'RD 1627/1997 IV.A.4 · Ley 31/1995 art. 20');
              this.pushRadio('SEGURIDAD-CH3', 'Nuria', 'Encargada', 'Conteo completo en punto de reunión. Habla con Eva y saca la foto técnica de rutas (F) para cerrar el Hito 2.');
              this.closeDialogue();
            },
          },
          {
            id: 'photo_round',
            label: 'Registrar las 2 fotos técnicas de ronda (Rutas a pie y Portón)',
            disabled: !f.musterDrillDone || f.roundPhotosDone,
            action: () => {
              f.roundPhotosDone = true;
              this.onTriggerPhoto?.('Ronda de implantación: rutas peatonales y portón', 'RD 1627/1997 · Lámina 813');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Seguimos en campo', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    this.openDialogue({
      speakerId: 'nuria',
      speakerName: 'Nuria',
      speakerRole: 'Encargada de Obra',
      channel: 'TERRENO',
      text: `Estamos en fase ${PHASE_META[this.phase].code} (${PHASE_META[this.phase].title}). ${PHASE_META[this.phase].shortObjective}`,
      choices: [{ id: 'ok', label: 'Recibido, seguimos', action: () => this.closeDialogue() }],
    });
  }

  private talkToAmelia(): void {
    const f = this.flags;
    f.visitedRio = true;
    if (f.firstStreetVisited === 'none') f.firstStreetVisited = 'rio';
    this.addEvidence(
      'Consulta vecinal · Calle Río',
      'inspeccion',
      'Amelia (Vecina)',
      'Calle Río tiene paso escolar y comercios activos de 08:30 a 14:00; los vecinos deben poder circular sin acercarse al portón de camiones.',
      'Orden TMA/851/2021 art. 5'
    );
    this.openDialogue({
      speakerId: 'amelia',
      speakerName: 'Amelia',
      speakerRole: 'Vecina · Comercio C/ Río',
      channel: 'TERRENO',
      text: 'Buenos días. Por esta acera de Calle Río pasa todo el barrio hacia los comercios y con carritos. Si vais a vallar el solar, dejadnos el itinerario continuo y bien señalizado sin tener que cruzar por donde entren los camiones.',
      normNote: 'Orden TMA/851/2021: referencia general de itinerario peatonal accesible de 1,80 m de ancho libre o alternativa protegida.',
      choices: [
        {
          id: 'ack_amelia',
          label: 'Tomado nota: conservaremos paso peatonal continuo en Calle Río',
          action: () => {
            this.pushRadio('OBRA-CH1', 'Tú (Jefe de Obra)', 'Jefe de Obra', 'Calle Río reconocida con los vecinos: mantendremos el paso peatonal protegido y segregado del portón.');
            this.closeDialogue();
          },
        },
      ],
    });
  }

  private talkToLucia(): void {
    const f = this.flags;
    if (this.phase === 0) {
      f.visitedUllal = true;
      if (f.firstStreetVisited === 'none') f.firstStreetVisited = 'ullal';
      this.addEvidence(
        'Reconocimiento vial · Calle Ullal d’Estany',
        'inspeccion',
        'Lucía (Señalista)',
        'Vial de 9,50 m apto para portón de vehículos con maniobra guiada y visibilidad desde esquina oeste.',
        'TFG Peñíscola p. 808 · RD 1627/1997 IV.A.11'
      );
      this.openDialogue({
        speakerId: 'lucia',
        speakerName: 'Lucía',
        speakerRole: 'Señalista Designada',
        channel: 'TERRENO',
        text: 'Desde este chaflán de Calle Ullal d’Estany tengo visión limpia de los dos carriles y del giro de entrada. Con los 9,50 metros de calle, el portón de maquinaria encaja aquí sin molestar a los peatones de Calle Río.',
        choices: [
          {
            id: 'ack_lucia',
            label: 'Confirmado: reservamos Ullal d’Estany para el acceso rodado',
            action: () => {
              this.pushRadio('MANIOBRA-CH2', 'Lucía', 'Señalista', 'Copiado. Marco mi puesto de observación segura junto al futuro portón de Ullal.');
              this.closeDialogue();
            },
          },
        ],
      });
      return;
    }

    if (this.phase === 3) {
      this.openDialogue({
        speakerId: 'lucia',
        speakerName: 'Lucía',
        speakerRole: 'Señalista Designada',
        channel: 'TERRENO',
        text: f.vanConflictResolved === 'none'
          ? 'Tenemos el portón de Ullal y la puerta personal de Río listos para validar, pero esa furgoneta blanca mal aparcada invade el barrido del camión. Mover una señal no resuelve el choque físico. ¿Cómo procedemos?'
          : 'El desvío exterior y la envolvente de giro están despejados. ¿Hacemos la prueba final de apertura del portón verificando que no barre el paso peatonal?',
        normNote: 'RD 1627/1997 Anx. IV.A.10-11 y Orden TMA/851/2021 art. 39 (las hojas no pueden invadir el itinerario peatonal).',
        choices: [
          {
            id: 'cfg_gates',
            label: 'Habilitar portón doble hoja, puerta personal y desvío exterior con barreras y conos',
            disabled: f.gatesConfigured && f.pedestrianDetourPlaced,
            action: () => {
              f.gatesConfigured = true;
              f.pedestrianDetourPlaced = true;
              this.addEvidence('Configuración de accesos y desvío exterior', 'inspeccion', 'Lucía / Jefe de Obra', 'Portón 5,20 m en Ullal d’Estany, puerta independiente en Río y desvío protegido con barreras y conos.', 'RD 1627/1997 IV.A.10 · TMA/851/2021');
              this.closeDialogue();
            },
          },
          {
            id: 'van_wait',
            label: 'Aplazar la entrega 20 min hasta retirada de la furgoneta (sin alterar el desvío)',
            badge: '+20 min cita · Sin coste',
            disabled: f.vanConflictResolved !== 'none',
            action: () => {
              f.vanBlockingSweep = false;
              f.vanConflictResolved = 'rescheduled';
              this.metrics.reschedulesCount++;
              this.metrics.simClockMinutes += 20;
              this.addEvidence('Gestión de interferencia vial (espera)', 'inspeccion', 'Lucía', 'Entrega reprogramada 20 min tras aviso al titular de la furgoneta; envolvente de giro libre.', 'RD 1428/2003');
              this.onAlertBanner?.('Furgoneta retirada', 'La maniobra en Ullal d’Estany vuelve a estar libre.', 'ok');
              this.closeDialogue();
            },
          },
          {
            id: 'van_reorg',
            label: 'Reorganizar con Eva el patio interior y balizar entrada asistida (+15 min ahorrados)',
            badge: 'Ahorra espera · Validado',
            disabled: f.vanConflictResolved !== 'none',
            action: () => {
              f.vanBlockingSweep = false;
              f.vanConflictResolved = 'reorganized';
              this.metrics.waitMinutesSaved += 15;
              this.addEvidence('Reorganización de maniobra validada', 'inspeccion', 'Eva / Lucía', 'Patio de espera ampliado con conos y balizas ámbar; desvío exterior mantenido sin reducción de paso.', 'RD 1627/1997 IV.A.11');
              this.onAlertBanner?.('Maniobra reorganizada', 'Se preserva el recorrido peatonal y se ahorran 15 min de espera.', 'ok');
              this.closeDialogue();
            },
          },
          {
            id: 'verify_sweep',
            label: 'Ejecutar prueba de apertura del portón y verificar paso peatonal libre',
            disabled: !f.gatesConfigured || f.vanConflictResolved === 'none' || f.gateSweepVerified,
            action: () => {
              f.gateSweepVerified = true;
              this.onRequestWorldAction?.('test_gate_open');
              this.addEvidence('Prueba de barrido de portón conforme', 'prueba', 'Lucía / Jefe de Obra', 'Las dos hojas abren hacia el interior sin invadir la acera ni el corredor peatonal.', 'Orden TMA/851/2021 art. 39');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Cerrar', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    if (this.phase === 9) {
      const inObs = this.isInObservationArea ? this.isInObservationArea() : false;
      const obsDist = this.getDistanceToObservationM ? this.getDistanceToObservationM() : 0;
      const distNote = inObs ? 'En zona de observación segura' : `Fuera de zona (${obsDist.toFixed(1)} m · entra en el círculo seguro)`;
      this.openDialogue({
        speakerId: 'lucia',
        speakerName: 'Lucía',
        speakerRole: 'Señalista Designada',
        channel: 'TERRENO',
        text: inObs
          ? '«Portón libre. Mantengo el camión fuera hasta mi aviso.» Estás dentro de la zona señalizada de observación: ya puedes autorizar la entrada por Radio (R).'
          : `«Portón libre. Mantengo el camión fuera hasta mi aviso.» Estás a ${obsDist.toFixed(1)} m de la franja señalizada de observación; entra primero en ella para autorizar la maniobra con seguridad.`,
        choices: [
          {
            id: 'enter_machine',
            label: 'Radio: «Maniobra libre» — Entrar máquina y camión de espera',
            disabled: !inObs || f.machinePositioned || (f.machineEnteredSite && f.radioCommand === 'clear'),
            hint: distNote,
            action: () => {
              this.issueRadioCommand('enter_machine');
              this.closeDialogue();
            },
          },
          {
            id: 'swing_test',
            label: 'Radio: Solicitar prueba de figura de giro sin excavar (Joel)',
            disabled: !inObs || !f.machinePositioned || f.swingTestDone,
            hint: distNote,
            action: () => {
              this.issueRadioCommand('swing_test');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Me coloco en observación y uso la Radio (R)', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    this.openDialogue({
      speakerId: 'lucia',
      speakerName: 'Lucía',
      speakerRole: 'Señalista Designada',
      channel: 'TERRENO',
      text: 'Controlando el acceso de Ullal d’Estany y la envolvente de giro desde zona segura. Cualquier orden de parada o paso libre, pásamela por Radio (R).',
      choices: [{ id: 'ok', label: 'Gracias, Lucía', action: () => this.closeDialogue() }],
    });
  }

  private talkToTeresa(): void {
    const f = this.flags;
    if (this.phase === 1) {
      const readyForOrder = f.inspectedCorner && f.inspectedManhole && f.inspectedConnection && f.dossierApproved;
      this.openDialogue({
        speakerId: 'teresa',
        speakerName: 'Teresa',
        speakerRole: 'Operaciones y Logística',
        channel: 'TERRENO',
        text: readyForOrder
          ? '«El camión puede esperar en la base. Primero dime qué tramo de calle necesitas» y en qué ventana confirmamos la primera descarga de vallado.'
          : '«El camión puede esperar en la base.» Aún faltan comprobaciones del solar o el visto bueno del Plan de Seguridad con Eva. Si pides llegada inmediata ahora, suministros solo te dará una cita provisional.',
        normNote: 'RD 1627/1997 art. 7 (PSS aprobado antes de iniciar trabajos) y RD 1428/2003 (ocupación de vía).',
        choices: [
          {
            id: 'premature',
            label: 'Pedir llegada inmediata del camión sin esperar comprobaciones',
            disabled: readyForOrder,
            badge: 'Riesgo de rechazo',
            action: () => {
              f.prematureOrderAttempted = true;
              this.metrics.reschedulesCount++;
              this.pushRadio('LOGISTICA-CH4', 'Suministros', 'Central de Flota', 'Cita devuelta como PROVISIONAL: falta validación de ocupación de vía y expediente aprobado. Reprogramada siguiente ventana.');
              this.onAlertBanner?.('Cita devuelta como provisional', 'Completa las 3 inspecciones del solar y valida el expediente con Eva antes de confirmar descarga.', 'warn');
              this.closeDialogue();
            },
          },
          {
            id: 'window_offpeak',
            label: 'Confirmar descarga en hora valle con desvío peatonal protegido',
            badge: 'Recomendada · +10 min ahorrados',
            disabled: !readyForOrder,
            action: () => {
              f.deliveryWindowMode = 'offpeak_detour';
              this.metrics.waitMinutesSaved += 10;
              this.addEvidence('Ventana de descarga confirmada (Hora valle)', 'albaran', 'Teresa', 'Suministro de paquete inicial de vallado autorizado con conservación de paso peatonal.', 'Orden TMA/851/2021 · RD 1428/2003');
              this.closeDialogue();
            },
          },
          {
            id: 'window_delayed',
            label: 'Demorar envío 30 min para reajustar primero el patio interior',
            badge: 'Conserva acera sin desvío inicial',
            disabled: !readyForOrder,
            action: () => {
              f.deliveryWindowMode = 'delayed_reorg';
              this.metrics.simClockMinutes += 30;
              this.addEvidence('Ventana de descarga demorada (Patio interior)', 'albaran', 'Teresa', 'Descarga programada directamente dentro del solar sin afectar la acera en primera hora.', 'RD 1428/2003');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Ahora vuelvo', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    if (this.phase === 4) {
      this.openDialogue({
        speakerId: 'teresa',
        speakerName: 'Teresa',
        speakerRole: 'Operaciones y Logística',
        channel: 'TERRENO',
        text: !f.cabinsDelivered
          ? 'Aquí tienes el albarán del lote de casetas (Vestuario 6,00×2,40 m, Comedor 3,70×2,40 m, Despacho 2,55×2,40 m, Aseos, Almacén y Primeros Auxilios). El camión grúa ya está posicionado con estabilizadores.'
          : !f.missingModuleResolved
            ? 'Suministros avisa que el módulo de Primeros Auxilios llega en el segundo porte (40 min). ¿Reordenamos tareas montando ya acopios y contenedores RCD mientras llega?'
            : 'Todos los módulos y acopios están recepcionados y en sus apoyos.',
        normNote: 'Cotas exactas del Anexo XIX, Lámina 808 (Centro de Salud de Peñíscola).',
        choices: [
          {
            id: 'deliver_cabins',
            label: 'Autorizar izado y colocación de casetas (observar desde franja protegida)',
            disabled: f.cabinsDelivered,
            action: () => {
              f.craneTruckDelivering = true;
              this.onRequestWorldAction?.('crane_deliver_cabins');
              this.pushRadio('LOGISTICA-CH4', 'Teresa', 'Operaciones', 'Zona de exclusión bajo pluma activa. Observa desde fuera mientras el camión grúa deposita los módulos sobre sus apoyos.');
              setTimeout(() => {
                f.cabinsDelivered = true;
                f.craneTruckDelivering = false;
                this.addEvidence('Recepción y asiento de casetas (Lámina 808)', 'albaran', 'Teresa / Jefe de Obra', 'Vestuario 6,00×2,40 m, Comedor 3,70×2,40 m, Despacho 2,55×2,40 m, Aseos y Almacén sobre apoyos y escalones nivelados.', 'TFG p. 808 · VII Convenio arts. 231-234');
                this.onAlertBanner?.('Casetas instaladas', 'Los módulos descansan en sus apoyos con escalones en cota. Falta resolver el porte del módulo pendiente.', 'ok');
                this.emitChange();
              }, 2600);
              this.closeDialogue();
            },
          },
          {
            id: 'resolve_missing_mod',
            label: 'Reordenar tareas: montar acopios diferenciados y contenedor RCD mientras llega el porte',
            badge: '+25 min ahorrados',
            disabled: !f.cabinsDelivered || f.missingModuleResolved,
            action: () => {
              f.missingModuleResolved = true;
              f.storageAndRcdPlaced = true;
              this.metrics.waitMinutesSaved += 25;
              this.addEvidence('Acopios diferenciados y contenedor RCD', 'albaran', 'Teresa / Marta', 'Palés, tuberías, maderas y contenedor RCD situados junto a C/ Río fuera de rutas de evacuación. Módulo de Primeros Auxilios completado.', 'RD 105/2008 · TFG p. 803');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Cerrar', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    this.openDialogue({
      speakerId: 'teresa',
      speakerName: 'Teresa',
      speakerRole: 'Operaciones y Logística',
      channel: 'TERRENO',
      text: 'Flota, albaranes y presupuestos actualizados en tu tableta. Avísame cuando necesites otro porte o ajuste de turnos.',
      choices: [{ id: 'ok', label: 'Perfecto', action: () => this.closeDialogue() }],
    });
  }

  private talkToEva(): void {
    const f = this.flags;
    if (this.phase === 1) {
      this.openDialogue({
        speakerId: 'eva',
        speakerName: 'Eva',
        speakerRole: 'Coordinadora de Seguridad y Salud',
        channel: 'TERRENO',
        text: 'He revisado el Plan de Seguridad y Salud (RD 1627/1997). Al tratarse de obra pública (Centro de Salud), mi informe favorable acompaña la aprobación por la Administración adjudicadora. Confirma que mantendremos el paso peatonal protegido para emitir el acta de arranque.',
        normNote: 'RD 1627/1997 art. 7.2: En obras de Administraciones públicas, el plan será aprobado por la Administración con informe del coordinador.',
        choices: [
          {
            id: 'approve_dossier',
            label: 'Presentar evidencias de reconocimiento y recibir constancia de aprobación del PSS',
            disabled: f.dossierApproved,
            action: () => {
              f.dossierApproved = true;
              this.addEvidence('Constancia de aprobación del PSS y apertura', 'acta', 'Eva (Coord. SyS) · Administración', 'Informe favorable de coordinación y aprobación administrativa simulada del PSS y ocupación de vía.', 'RD 1627/1997 art. 7 · Orden TIN/1071/2010');
              this.onAlertBanner?.('Expediente y PSS habilitados', 'Ya puedes confirmar la ventana de descarga con Teresa.', 'ok');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Revisar documentación primero', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    if (this.phase === 8) {
      this.openDialogue({
        speakerId: 'eva',
        speakerName: 'Eva',
        speakerRole: 'Coordinadora de Seguridad y Salud',
        channel: 'TERRENO',
        text: f.edgeGuardrailsPlaced
          ? 'Barandillas de borde con rodapié (≥ 0,90 m) y torre de acceso independientes verificadas. Cumplen el Anexo IV.C.3 y la ficha preventiva de la obra.'
          : 'Antes de abrir excavación necesitamos instalar las barandillas colectivas de borde (con protección intermedia y rodapié, separadas del cerramiento perimetral) y la torre de bajada peatonal.',
        normNote: 'TFG Peñíscola Foto p. 759 (barandilla con rodapié) y Referencia Tolsá p. 369 (torre de acceso).',
        choices: [
          {
            id: 'place_guardrails',
            label: 'Ordenar montaje de barandillas de borde con rodapié y torre de acceso',
            disabled: f.edgeGuardrailsPlaced,
            action: () => {
              f.edgeGuardrailsPlaced = true;
              this.addEvidence('Protección colectiva de bordes de excavación', 'inspeccion', 'Eva (Coord. SyS)', 'Barandillas rígidas de 1,00 m con barra intermedia y rodapié amarillo-negro + torre de acceso Tolsá instaladas.', 'RD 1627/1997 IV.C.3 · VII Convenio arts. 187-188');
              this.onAlertBanner?.('Protecciones de borde colocadas', 'Ahora termina de aprobar el plan de excavación con Diego.', 'ok');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Entendido', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    this.openDialogue({
      speakerId: 'eva',
      speakerName: 'Eva',
      speakerRole: 'Coordinadora de Seguridad y Salud',
      channel: 'TERRENO',
      text: 'Mantén siempre separadas las circulaciones de maquinaria y personal, y recuerda que una parada preventiva fundada nunca es un fallo: es gestionar bien la obra.',
      choices: [{ id: 'ok', label: 'De acuerdo, Eva', action: () => this.closeDialogue() }],
    });
  }

  private talkToBea(): void {
    const f = this.flags;
    if (this.phase === 2) {
      this.openDialogue({
        speakerId: 'bea',
        speakerName: 'Bea',
        speakerRole: 'Oficial de Obra (con Álex)',
        channel: 'TERRENO',
        text: !f.firstFencePlaced
          ? 'Álex y yo ya tenemos las bases de hormigón y los paneles de malla de 3,50 m con abrazaderas. ¿Arrancamos el primer tramo por el frente de Calle Río?'
          : !f.signPlacedCorrect
            ? f.signPlacedWrong
              ? '«Míralo desde la acera. Si queda tapado por el portón abierto, lo cambiamos ahora.» Efectivamente, al abrir la hoja izquierda en Ullal el cartel queda oculto.'
              : 'Primer tramo asentado con sus dos bases en superficie firme. ¿Dónde fijamos el soporte del cartel de obra y el panel de acceso?'
            : 'Carteles legibles desde la acera y todo el perímetro listo para cerrar. No olvides sacar la primera fotografía técnica (tecla F o botón abajo).',
        normNote: 'RD 485/1997: las señales deben resultar legibles desde el recorrido público sin quedar ocultadas por hojas abiertas.',
        choices: [
          {
            id: 'place_first_fence',
            label: 'Montar primer tramo de vallado en Calle Río y comprobar bases/abrazaderas',
            disabled: f.firstFencePlaced,
            action: () => {
              f.firstFencePlaced = true;
              this.addEvidence('Primer tramo de vallado modular', 'inspeccion', 'Bea y Álex', '3 paneles de malla electrosoldada con 4 pliegues, abrazaderas y bases lastradas apoyadas a ras de suelo.', 'TFG p. 808 · RD 1627/1997 IV.A.19');
              this.onAlertBanner?.('Primer tramo montado', 'Camina alrededor para verificar bases y decide la ubicación del cartel.', 'ok');
              this.closeDialogue();
            },
          },
          {
            id: 'place_sign_wrong',
            label: 'Colocar el panel de acceso pegado a la hoja del portón en Ullal (probar solape)',
            disabled: !f.firstFencePlaced || f.signPlacedWrong || f.signPlacedCorrect,
            badge: 'Prueba de fallo visible',
            action: () => {
              f.signPlacedWrong = true;
              this.onAlertBanner?.('Conflicto visual detectado por Bea', 'El cartel queda tapado al abrir la hoja del portón. Habla con Bea para reubicarlo correctamente.', 'warn');
              this.pushRadio('OBRA-CH1', 'Bea', 'Oficial', '«Desde aquí, el cartel lo tapa la hoja abierta.» Ven a reubicarlo hacia la vista limpia de la acera.');
              this.closeDialogue();
            },
          },
          {
            id: 'place_sign_correct',
            label: 'Colocar Cartel de Obra y Paneles RD 485/1997 en ubicación despejada desde acera',
            disabled: !f.firstFencePlaced || f.signPlacedCorrect,
            action: () => {
              f.signPlacedWrong = false;
              f.signPlacedCorrect = true;
              this.addEvidence('Señalización y cartel informativo de obra', 'inspeccion', 'Bea / Jefe de Obra', 'Cartel Centro de Salud Peñíscola y paneles EPI/Prohibido paso visibles desde C/ Río y C/ Ullal sin solape.', 'RD 485/1997 · TFG p. 803');
              this.closeDialogue();
            },
          },
          {
            id: 'close_perimeter',
            label: 'Completar el cierre perimetral completo dejando huecos para ambos accesos',
            disabled: !f.signPlacedCorrect || f.perimeterClosed,
            action: () => {
              f.perimeterClosed = true;
              this.addEvidence('Cierre perimetral completo de parcela', 'inspeccion', 'Bea y Álex', 'Todo el perímetro de Peñíscola cerrado con valla modular estable y huecos reservados para portón y puerta personal.', 'RD 1627/1997 IV.A.19');
              this.closeDialogue();
            },
          },
          {
            id: 'take_first_photo',
            label: 'Tomar 1ª fotografía técnica del cierre y cartelería (o pulsa F en campo)',
            disabled: !f.perimeterClosed || f.firstPhotoTaken,
            action: () => {
              f.firstPhotoTaken = true;
              this.onTriggerPhoto?.('Cierre perimetral inicial y cartelería RD 485/1997', 'TFG pp. 803, 808');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Ahora vuelvo', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    this.openDialogue({
      speakerId: 'bea',
      speakerName: 'Bea',
      speakerRole: 'Oficial de Obra',
      channel: 'TERRENO',
      text: 'Álex y yo seguimos revisando abrazaderas, bases y protecciones para que nada se desplace con el viento.',
      choices: [{ id: 'ok', label: 'Buen trabajo', action: () => this.closeDialogue() }],
    });
  }

  private talkToSara(): void {
    const f = this.flags;
    if (this.phase === 5) {
      this.openDialogue({
        speakerId: 'sara',
        speakerName: 'Sara',
        speakerRole: 'Técnica Instaladora Autorizada (REBT)',
        channel: 'TERRENO',
        text: !f.powerBoardInstalled
          ? 'Hemos revisado las acometidas con el servicio de agua y saneamiento. ¿Instalamos la red provisional de agua/saneamiento, el cuadro eléctrico IP45 y la arqueta de puesta a tierra?'
          : !f.cableProtectorPlaced
            ? '«Ese cruce sigue ocupado, dame una ruta libre para la acometida.» El cable eléctrico cruza la franja peatonal sin pasacables mecánico. Debemos protegerlo antes de dar tensión definitiva.'
            : !f.floodlightFixed
              ? 'Ya cae la tarde en Peñíscola: mira el proyector LED. Al encenderlo está apuntando hacia Calle Ullal y deslumbra al tráfico exterior. Vamos a reorientarlo hacia el patio y registrar la prueba.'
              : '«Voy a revisar el cuadro y este cruce. La prueba se registra cuando ambos queden resueltos.» Todo listo para emitir el boletín de prueba provisional.',
        normNote: 'REBT ITC-BT-33 (IP45, puesta a tierra comprobable en arqueta, protección mecánica de cruces y alumbrado seguro).',
        choices: [
          {
            id: 'install_util',
            label: 'Instalar acometidas agua/saneamiento, cuadro IP45 y arqueta de tierra (Lámina 807)',
            disabled: f.powerBoardInstalled && f.waterSewerInstalled,
            action: () => {
              f.waterSewerInstalled = true;
              f.powerBoardInstalled = true;
              f.groundRodVerified = true;
              f.cableCrossingExposed = true; // Crea el conflicto visible del cable sin pasacables!
              this.addEvidence('Montaje de cuadro IP45, tierra, agua y saneamiento', 'inspeccion', 'Sara (Instaladora REBT)', 'Cuadro anclado, arqueta con pica de cobre y redes provisionales conectadas a casetas.', 'REBT ITC-BT-33 · TFG pp. 807-808');
              this.onAlertBanner?.('Cruce de cable sin proteger detectado', 'Un tendido eléctrico cruza el corredor peatonal. Instala un pasacables industrial antes de validar.', 'warn');
              this.closeDialogue();
            },
          },
          {
            id: 'protect_cable',
            label: 'Instalar pasacables industrial amarillo-negro en el cruce peatonal',
            disabled: !f.powerBoardInstalled || f.cableProtectorPlaced,
            action: () => {
              f.cableCrossingExposed = false;
              f.cableProtectorPlaced = true;
              f.timeOfDay = 'dusk'; // Transición cinematográfica al atardecer mediterráneo para probar focos LED!
              f.floodlightGlareActive = true;
              this.addEvidence('Protección mecánica de cruce eléctrico', 'inspeccion', 'Sara', 'Pasacables industrial instalado en cruce peatonal sin resalte peligroso.', 'REBT ITC-BT-33 · TMA/851/2021');
              this.onAlertBanner?.('Prueba al atardecer: deslumbramiento en Calle Ullal', 'El proyector LED apunta hacia la calzada exterior. Pide a Sara reorientarlo hacia el patio interior.', 'warn');
              this.closeDialogue();
            },
          },
          {
            id: 'test_outage',
            label: 'Simular caída momentánea de iluminación (comprobar aviso de seguridad)',
            disabled: !f.cableProtectorPlaced || f.powerTestCertified,
            badge: 'Ensayo opcional',
            action: () => {
              f.lightOutageTested = !f.lightOutageTested;
              this.onAlertBanner?.(
                f.lightOutageTested ? 'Fallo de alumbrado simulado' : 'Alumbrado restablecido por Sara',
                f.lightOutageTested
                  ? 'Tareas nocturnas suspendidas automáticamente hasta revisión por instaladora autorizada.'
                  : 'Diferencial rearmado y comprobado por personal habilitado.',
                f.lightOutageTested ? 'error' : 'ok'
              );
              this.closeDialogue();
            },
          },
          {
            id: 'fix_glare',
            label: 'Reorientar proyector LED hacia el patio interior y registrar prueba eléctrica',
            disabled: !f.cableProtectorPlaced || f.powerTestCertified,
            action: () => {
              f.lightOutageTested = false;
              f.floodlightGlareActive = false;
              f.floodlightFixed = true;
              f.powerTestCertified = true;
              this.addEvidence('Certificado de prueba eléctrica y alumbrado provisional', 'prueba', 'Sara (Instaladora REBT)', 'Resistencia de tierra conforme, cruce protegido con pasacables y proyector LED orientado sin deslumbrar la vía pública.', 'REBT ITC-BT-33 · RD 1627/1997 IV.A.9');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Cerrar', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    if (this.phase === 11 && f.serviceIncidentTriggered && !f.serviceIncidentResolved) {
      this.openDialogue({
        speakerId: 'sara',
        speakerName: 'Sara',
        speakerRole: 'Técnica Instaladora Autorizada',
        channel: 'TERRENO',
        text: f.serviceIncidentInspected
          ? 'He comprobado el hallazgo en el borde del Sector A con el detector de tensión y la compañía titular: se trata de una canalización antigua sin servicio activo (fuera de tensión verificada). Podemos desbloquear el Sector A con resguardo de 0,60 m.'
          : 'Antes de emitir la verificación necesito que inspecciones visualmente el hallazgo desde el borde seguro (fuera del talud) para dejar evidencia del punto exacto.',
        normNote: 'RD 614/2001 y RD 1627/1997 IV.C.9: identificación y confirmación por técnico competente antes de reanudar.',
        choices: [
          {
            id: 'clear_service_incident',
            label: 'Registrar verificación sin tensión y desbloquear Sector A',
            disabled: !f.serviceIncidentInspected,
            action: () => {
              f.serviceIncidentResolved = true;
              this.sectors.A.blockReasons = this.sectors.A.blockReasons.filter((b) => b.id !== 'buried_hit_A');
              if (this.sectors.A.blockReasons.length === 0 && this.sectors.A.status === 'bloqueado') {
                this.sectors.A.status = 'habilitado';
              }
              this.addEvidence('Desbloqueo de servicio enterrado · Sector A', 'acta', 'Sara / Compañía Titular', 'Conducción confirmada fuera de servicio y sin tensión. Sector A rehabilitado con resguardo lateral.', 'RD 614/2001 · RD 1627/1997 IV.C.9');
              this.pushRadio('OBRA-CH1', 'Sara', 'Instaladora', 'Verificación registrada. Joel puede reanudar en el Sector A cuando se lo indiques por radio (R).');
              this.onAlertBanner?.('Sector A desbloqueado', 'Condición cambiada: conducción certificada fuera de servicio. Reanuda por Radio (R).', 'ok');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Voy a inspeccionar desde el borde seguro', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    this.openDialogue({
      speakerId: 'sara',
      speakerName: 'Sara',
      speakerRole: 'Técnica Instaladora Autorizada',
      channel: 'TERRENO',
      text: 'Cuadro provisional IP45, puesta a tierra y luminarias operando dentro de parámetros nominales.',
      choices: [{ id: 'ok', label: 'Gracias, Sara', action: () => this.closeDialogue() }],
    });
  }

  private resolveBlockingPallet(): void {
    const f = this.flags;
    f.palletBlockingExit = false;
    f.palletRelocated = true;
    this.addEvidence(
      'Despeje de recorrido de evacuación',
      'inspeccion',
      'Nuria / Álex y Bea',
      'Palé de material trasladado a la zona de acopios de Calle Río; vía hacia punto de reunión 100% libre.',
      'RD 1627/1997 IV.A.4 · Lámina 813'
    );
    this.onAlertBanner?.('Salida de emergencia despejada', 'Álex y Bea han trasladado el palé a Acopios. Continúa la ronda preventiva.', 'ok');
    this.emitChange();
  }

  private talkToIvan(): void {
    const f = this.flags;
    if (this.phase === 7) {
      this.openDialogue({
        speakerId: 'ivan',
        speakerName: 'Iván',
        speakerRole: 'Topógrafo de Obra',
        channel: 'TERRENO',
        text: !f.stakesPlaced
          ? 'Tengo la estación total instalada en la base fija exterior (fuera del movimiento de tierras). ¿Replanteamos los ejes de cimentación de los Sectores A, B y C y activamos el cruce de servicios enterrados?'
          : '«Ese registro puede continuar hacia el interior. Seguimos con el sector libre mientras nos responden.» He marcado en ámbar el trazado dudoso junto al Sector A. Regístralo con Clara (arquitecta) para validar el orden.',
        normNote: 'CTE DB-SE-C · Estación de referencia fija inalterable para comparar antes y después de la excavación.',
        choices: [
          {
            id: 'do_staking',
            label: 'Instalar estación fija, colocar estacas/cordel y cruzar capa de servicios enterrados',
            disabled: f.stakesPlaced,
            action: () => {
              f.surveyStationPlaced = true;
              f.stakesPlaced = true;
              f.buriedServiceMapped = true;
              this.onRequestWorldAction?.('enable_buried_layer');
              this.addEvidence('Replanteo de ejes y cruce de servicios enterrados', 'topografia', 'Iván (Topógrafo)', 'Base topográfica fija instalada; ejes de cimentación y 8 puntos de control P1–P8 replanteados. Detectada traza dudosa en borde de Sector A.', 'CTE DB-SE-C · TFG p. 808');
              this.onAlertBanner?.('Replanteo completado', 'Detectada una traza de servicio dudosa cerca del Sector A. Consulta a Clara para dejar registro.', 'warn');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Voy a hablar con Clara', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    if (this.phase === 12) {
      this.openDialogue({
        speakerId: 'ivan',
        speakerName: 'Iván',
        speakerRole: 'Topógrafo de Obra',
        channel: 'TERRENO',
        text: !f.machineParkedForHandover
          ? 'Pide primero a Joel por Radio (R) que detenga y estacione la máquina en el punto de espera para poder levantar las cotas finales con seguridad.'
          : 'He medido los 8 puntos de control P1–P8 desde la estación fija exterior. Puedes consultar la tabla exacta de desviaciones aquí y en tu tableta.',
        choices: [
          {
            id: 'measure_final',
            label: 'Tomar lectura topográfica de control en P1–P8',
            disabled: !f.machineParkedForHandover,
            action: () => {
              this.onRequestWorldAction?.('run_final_survey');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Cerrar', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    this.openDialogue({
      speakerId: 'ivan',
      speakerName: 'Iván',
      speakerRole: 'Topógrafo de Obra',
      channel: 'TERRENO',
      text: 'La estación fija permanece intacta y calibrada. Si se pierde cualquier estaca durante la excavación, la recompongo al instante desde aquí.',
      choices: [{ id: 'ok', label: 'Perfecto, Iván', action: () => this.closeDialogue() }],
    });
  }

  private talkToClara(): void {
    const f = this.flags;
    if (this.phase === 7) {
      this.openDialogue({
        speakerId: 'clara',
        speakerName: 'Clara',
        speakerRole: 'Arquitecta · Dirección de Obra',
        channel: 'TERRENO',
        text: f.buriedServiceMapped
          ? 'He revisado el cruce que ha sacado Iván. Cualquier discrepancia con servicios enterrados debe quedar registrada como consulta técnica antes de excavar, autorizando avanzar por sectores con precaución en el borde norte del Sector A.'
          : 'Primero completa con Iván el replanteo de ejes y el cruce de planos de servicios enterrados.',
        normNote: 'Las consultas técnicas y criterios de proyecto deben quedar documentados en el expediente de obra.',
        choices: [
          {
            id: 'register_query',
            label: 'Registrar consulta técnica y validar secuencia independiente por sectores A, B y C',
            disabled: !f.buriedServiceMapped || f.buriedQueryRegistered,
            action: () => {
              f.buriedQueryRegistered = true;
              this.addEvidence('Consulta técnica registrada · Servicios en borde A', 'consulta', 'Clara (Dir. Obra)', 'Se aprueba excavación controlada por sectores independientes (A, B, C) con protocolo de parada inmediata ante cualquier indicio.', 'RD 1627/1997 IV.C.9 · CTE DB-SE-C');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Cerrar', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    this.openDialogue({
      speakerId: 'clara',
      speakerName: 'Clara',
      speakerRole: 'Arquitecta · Dirección de Obra',
      channel: 'TERRENO',
      text: 'Recuerda que en tu tableta puedes activar la capa de previsión de la Grúa Torre (radio 35 m del plano 803) para comprobar que nada estorba la futura fase de estructura.',
      choices: [{ id: 'ok', label: 'Gracias, Clara', action: () => this.closeDialogue() }],
    });
  }

  private talkToMarta(): void {
    this.openDialogue({
      speakerId: 'marta',
      speakerName: 'Marta',
      speakerRole: 'Gestora de Tierras y Residuos (RCD)',
      channel: 'TERRENO',
      text: `Llevamos ${this.metrics.excavatedTotalM3.toFixed(1)} m³ excavados, ${this.metrics.disposedM3.toFixed(1)} m³ retirados a gestor autorizado (${this.trips.length} albaranes) y ${this.metrics.stockpiledM3.toFixed(1)} m³ en acopio temporal. Cada camión de Dani sale con su justificante conciliado.`,
      normNote: 'RD 105/2008 y Ley 7/2022 art. 30: trazabilidad completa de tierras excavadas.',
      choices: [
        {
          id: 'open_marta_ok',
          label: 'Confirmar reserva de turnos de camiones bañera y trazabilidad RCD',
          action: () => {
            this.addEvidence('Plan de gestión de tierras y turnos de camión', 'albaran', 'Marta (Gestora RCD)', 'Destino autorizado validado y zona de acopio temporal de contingencia delimitada.', 'RD 105/2008 · Ley 7/2022');
            this.closeDialogue();
          },
        },
      ],
    });
  }

  private talkToDiego(): void {
    const f = this.flags;
    if (this.phase === 8) {
      this.openDialogue({
        speakerId: 'diego',
        speakerName: 'Diego',
        speakerRole: 'Arquitecto Técnico · Dirección de Ejecución',
        channel: 'TERRENO',
        text: !f.edgeGuardrailsPlaced
          ? 'Antes de aprobar el inicio de movimiento de tierras, Eva necesita verificar las barandillas colectivas de borde con rodapié.'
          : 'Protecciones listas. Elige el equipo de excavación (excavadora de orugas 22 t o retroexcavadora mixta con estabilizadores) y la secuencia logística de carga para liberar el Hito 3.',
        normNote: 'RD 1215/1997 (adecuación de equipo) y VII Convenio art. 203 (segregación en excavaciones).',
        choices: [
          {
            id: 'opt_crawler_clean',
            label: 'Excavadora de orugas (22 t) + Zona lateral con giro limpio (prioriza paso peatonal)',
            badge: 'Mayor rendimiento · Giro limpio',
            disabled: !f.edgeGuardrailsPlaced,
            action: () => {
              f.machineVariant = 'crawler_excavator';
              f.excavationStrategy = 'clean_swing';
              f.excavationPlanApproved = true;
              this.metrics.waitMinutesSaved += 20;
              this.onRequestWorldAction?.('apply_machine_variant', 'crawler_excavator');
              this.addEvidence('Aprobación de plan de excavación (Orugas 22 t)', 'acta', 'Diego / Eva / Marta', 'Autorizada excavadora hidráulica sobre orugas con zona lateral limpia y trazabilidad RCD.', 'RD 1215/1997 · CTE DB-SE-C');
              this.closeDialogue();
            },
          },
          {
            id: 'opt_backhoe_stock',
            label: 'Retroexcavadora mixta (ruedas + estabilizadores) + Turno espaciado con acopio autorizado',
            badge: 'Estabilizadores físicos · Menos esperas de camión',
            disabled: !f.edgeGuardrailsPlaced,
            action: () => {
              f.machineVariant = 'backhoe_loader';
              f.excavationStrategy = 'spaced_stockpile';
              f.excavationPlanApproved = true;
              this.metrics.waitMinutesSaved += 15;
              this.onRequestWorldAction?.('apply_machine_variant', 'backhoe_loader');
              this.addEvidence('Aprobación de plan de excavación (Retro mixta)', 'acta', 'Diego / Eva / Marta', 'Autorizada retroexcavadora mixta con apoyo de estabilizadores y acopio temporal validado.', 'RD 1215/1997 · RD 105/2008');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Primero hablaré con Eva', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    if (this.phase === 12) {
      const nonCompliant = this.lastControlPoints.filter((p) => !p.compliant);
      const reconciledM3 = Math.round((this.metrics.disposedM3 + this.metrics.stockpiledM3) * 10) / 10;
      const unexplainedM3 = Math.max(0, Math.round((this.metrics.excavatedTotalM3 - reconciledM3) * 10) / 10);
      const earthReconciled = unexplainedM3 <= 0.5 && this.metrics.truckLoadedM3 < 0.1;

      const canSign =
        f.machineParkedForHandover &&
        f.finalSurveyDone &&
        nonCompliant.length === 0 &&
        this.trips.length > 0 &&
        earthReconciled &&
        f.serviceIncidentResolved &&
        !f.rainIncidentActive;

      let statusMsg = '«Dame la última comprobación del sector B y el destino del camión.» ';
      if (!f.machineParkedForHandover) {
        statusMsg += 'La máquina sigue activa; aparca primero a Joel en el punto de espera por Radio (R).';
      } else if (!f.finalSurveyDone) {
        statusMsg += 'Pide a Iván que ejecute el levantamiento topográfico final de P1–P8.';
      } else if (nonCompliant.length > 0) {
        statusMsg += `ATENCIÓN: Hay una desviación de cota en ${nonCompliant.map((p) => `${p.id} (${p.deviationM > 0 ? '+' : ''}${p.deviationM.toFixed(2)} m)`).join(', ')}. La entrega permanece BLOQUEADA hasta realizar un repaso aprobado con Joel y repetir medición.`;
      } else if (!earthReconciled) {
        statusMsg += `ATENCIÓN: Quedan ${unexplainedM3.toFixed(1)} m³ sin conciliar (o carga pendiente en caja) entre volumen excavado (${this.metrics.excavatedTotalM3.toFixed(1)} m³) y justificantes RCD/acopio (${reconciledM3.toFixed(1)} m³). Concilia la salida final con Marta antes de firmar.`;
      } else {
        statusMsg += '«Con el fondo comprobado y la salida registrada, cierro la entrega.» Todas las cotas P1–P8, taludes, protecciones y el balance de tierras (0,0 m³ sin explicar) están conformes.';
      }

      this.openDialogue({
        speakerId: 'diego',
        speakerName: 'Diego',
        speakerRole: 'Arquitecto Técnico · Dirección de Ejecución',
        channel: 'TERRENO',
        text: statusMsg,
        normNote: 'La aceptación queda bloqueada ante cualquier desviación P1–P8, incidencia abierta o volumen de tierras sin conciliar (RD 105/2008).',
        choices: [
          {
            id: 'req_trim',
            label: 'Solicitar repaso puntual a Joel en zona alta del Sector B (P6) y re-medir',
            disabled: !f.finalSurveyDone || nonCompliant.length === 0 || f.trimPassCompleted,
            badge: 'Corrige desviación P6',
            action: () => {
              this.onRequestWorldAction?.('execute_trim_pass');
              this.closeDialogue();
            },
          },
          ...(!earthReconciled && f.finalSurveyDone && nonCompliant.length === 0
            ? [
                {
                  id: 'reconcile_earth',
                  label: `Despachar resto (${unexplainedM3.toFixed(1)} m³) y cerrar justificantes RCD con Marta`,
                  badge: 'Balance 0,0 m³',
                  action: () => {
                    this.onRequestWorldAction?.('reconcile_residual_earth');
                    this.closeDialogue();
                  },
                },
              ]
            : []),
          {
            id: 'sign_handover',
            label: 'FIRMAR ACTA: «Excavación aceptada para cimentación»',
            disabled: !canSign || f.handoverSigned,
            badge: canSign ? 'Cierra el capítulo' : 'Bloqueado',
            action: () => {
              this.onRequestWorldAction?.('sign_final_handover');
              this.closeDialogue();
            },
          },
          { id: 'close', label: 'Cerrar', action: () => this.closeDialogue() },
        ],
      });
      return;
    }

    this.openDialogue({
      speakerId: 'diego',
      speakerName: 'Diego',
      speakerRole: 'Arquitecto Técnico · Dir. Ejecución',
      channel: 'TERRENO',
      text: 'Controlando geometría de excavación y estabilidad de bordes desde el perímetro.',
      choices: [{ id: 'ok', label: 'Perfecto', action: () => this.closeDialogue() }],
    });
  }

  /**
   * Órdenes por Radio de Obra (tecla R) — unificadas con UI y ejecutadas una sola vez
   */
  private pauseMachinery(command: 'hold' | 'stop'): void {
    this.flags.radioCommand = command;
    this.flags.excavationRunning = false;
    const activeSector = this.flags.activeExcavationSector;
    if (activeSector && this.sectors[activeSector].status === 'excavando') {
      this.sectors[activeSector].status = 'pausado';
    }
    this.onRequestWorldAction?.('machine_stop');
  }

  public issueRadioCommand(cmd: string): void {
    const f = this.flags;
    if (cmd === 'hold') {
      this.pauseMachinery('hold');
      this.pushRadio('MANIOBRA-CH2', 'Tú (Jefe de Obra)', 'Jefe de Obra', '«Mantener espera». Todo vehículo permanece fuera de zona hasta nueva confirmación.');
      this.emitChange();
    } else if (cmd === 'stop') {
      this.pauseMachinery('stop');
      this.metrics.safetyStopsCount++;
      this.pushRadio('SEGURIDAD-CH3', 'Joel', 'Maquinista', 'Maquinaria detenida. Mantenemos posición hasta recibir una nueva orden.', true);
      this.emitChange();
    } else if (cmd === 'enter_machine' || cmd === 'swing_test') {
      if (this.phase !== 9 || !f.gateSweepVerified) return;
      if (this.isInObservationArea && !this.isInObservationArea()) {
        const dist = this.getDistanceToObservationM ? this.getDistanceToObservationM() : 0;
        this.onAlertBanner?.(
          'Maniobra en espera · Fuera de zona segura',
          `Estás a ${dist.toFixed(1)} m de la franja señalizada de observación (máx. ${ACCESS_POINTS.safeObservationPad.radius.toFixed(1)} m). Entra en ella antes de autorizar.`,
          'warn'
        );
        return;
      }
      if (cmd === 'enter_machine') {
        if (f.machinePositioned || (f.machineEnteredSite && f.radioCommand === 'clear')) return;
        f.radioCommand = 'clear';
        f.machineEnteredSite = true;
        this.onRequestWorldAction?.('enter_machine');
        this.pushRadio('MANIOBRA-CH2', 'Lucía', 'Señalista', 'Paso libre. Entra la excavadora y el camión espera su turno.');
      } else {
        if (!f.machineEnteredSite || !f.machinePositioned || f.swingTestDone) return;
        f.radioCommand = 'clear';
        this.onRequestWorldAction?.('swing_test');
        this.pushRadio('MANIOBRA-CH2', 'Joel', 'Maquinista', 'Comienzo la prueba de giro en vacío. Mantened la envolvente despejada.');
      }
      this.emitChange();
    } else if (cmd === 'start_sector_A' || cmd === 'start_sector_B' || cmd === 'start_sector_C') {
      if ((this.phase !== 10 && this.phase !== 11) || !f.machinePositioned || !f.swingTestDone) return;
      const sec = cmd.slice(-1) as SectorId;
      const st = this.sectors[sec];
      if (st.status === 'bloqueado' || st.blockReasons.length > 0) {
        this.onAlertBanner?.(
          `Sector ${sec} bloqueado`,
          st.blockReasons.map((r) => `${r.title} (${r.resolution})`).join(' · '),
          'error'
        );
        return;
      }
      if (f.rainIncidentActive && !f.pumpInstalled) {
        this.onAlertBanner?.(
          'Excavación pausada por lluvia y agua en fondo',
          'Instala la bomba de achique y valida drenaje antes de reanudar.',
          'error'
        );
        return;
      }
      if (f.trafficIncidentActive && !f.trafficIncidentCleared) {
        this.onAlertBanner?.(
          'Maniobra bloqueada por vehículo en portón',
          'Coordina con Lucía la retirada del vehículo en Ullal d’Estany antes de mover camiones.',
          'error'
        );
        return;
      }
      if (st.status === 'excavado') {
        this.onAlertBanner?.(`Sector ${sec} ya excavado`, 'Elige otro sector pendiente o pasa a inspección final.', 'info');
        return;
      }
      if (f.excavationRunning) {
        if (f.activeExcavationSector !== sec) {
          this.onAlertBanner?.('Excavación en curso', 'Detén la maniobra antes de cambiar de sector.', 'warn');
        }
        return;
      }
      f.activeExcavationSector = sec;
      f.excavationRunning = true;
      f.radioCommand = 'clear';
      st.status = 'excavando';
      this.onRequestWorldAction?.('start_excavating', sec);
      this.pushRadio('MANIOBRA-CH2', 'Joel', 'Maquinista', `Recibido: empezamos vaciado del Sector ${sec}. Lucía controla el giro y Dani entra a carga.`);
      this.emitChange();
    } else if (cmd === 'park_machine') {
      f.excavationRunning = false;
      f.activeExcavationSector = null;
      f.machineParkedForHandover = true;
      this.onRequestWorldAction?.('park_machine');
      this.pushRadio('MANIOBRA-CH2', 'Joel', 'Maquinista', 'Máquina detenida y estacionada en el punto de espera. Cazo apoyado en suelo, paso libre para topografía.');
      this.emitChange();
    } else if (cmd === 'install_pump') {
      f.pumpInstalled = true;
      f.rainIncidentActive = false;
      for (const s of Object.values(this.sectors)) {
        s.blockReasons = s.blockReasons.filter((b) => b.id !== 'rain_water');
        if (s.blockReasons.length === 0 && s.status === 'bloqueado') s.status = 'habilitado';
      }
      this.onRequestWorldAction?.('toggle_rain_pump', true);
      this.addEvidence('Control de aguas y bomba de achique', 'inspeccion', 'Nuria / Jefe de Obra', 'Bomba de achique instalada con evacuación controlada y taludes verificados tras lluvia.', 'TFG Foto p. 756 · RD 1627/1997 IV.C.9');
      this.onAlertBanner?.('Achique completado', 'Fondo drenado y taludes estables. Puedes reanudar los sectores libres.', 'ok');
      this.emitChange();
    } else if (cmd === 'clear_traffic_incident') {
      f.trafficIncidentCleared = true;
      f.trafficIncidentActive = false;
      for (const s of Object.values(this.sectors)) {
        s.blockReasons = s.blockReasons.filter((b) => b.id !== 'traffic_block');
        if (s.blockReasons.length === 0 && s.status === 'bloqueado') s.status = 'habilitado';
      }
      this.onRequestWorldAction?.('clear_traffic_incident');
      this.addEvidence('Despeje de acceso Ullal d’Estany', 'inspeccion', 'Lucía', 'Vehículo ajeno retirado; maniobra de volquetes restablecida.', 'RD 1428/2003');
      this.onAlertBanner?.('Acceso despejado', 'Lucía confirma vía libre en Ullal d’Estany.', 'ok');
      this.emitChange();
    } else if (cmd === 'trigger_alt_rain') {
      this.triggerRainIncident();
    } else if (cmd === 'trigger_alt_traffic') {
      this.triggerTrafficIncident();
    }
  }

  public triggerServiceIncidentInA(): void {
    const f = this.flags;
    if (f.serviceIncidentTriggered) return;
    f.serviceIncidentTriggered = true;
    this.metrics.safetyStopsCount++;

    const reason: BlockReason = {
      id: 'buried_hit_A',
      title: 'Indicio de conducción enterrada en talud Sector A',
      actor: 'Sara (Instaladora) y Servicios',
      location: 'Borde norte Sector A (-5.2, -5.6)',
      locationPos: { x: ACCESS_POINTS.buriedServiceSpot.x, z: ACCESS_POINTS.buriedServiceSpot.z },
      resolution: 'Inspeccionar desde borde seguro y validar con Sara (puedes continuar en Sector B mientras tanto).',
      category: 'servicios',
    };
    this.sectors.A.status = 'bloqueado';
    this.sectors.A.blockReasons.push(reason);

    this.pauseMachinery('stop');
    this.pushRadio('SEGURIDAD-CH3', 'Lucía', 'Señalista', '¡PARADA INMEDIATA! El cazo ha sacado cinta amarilla y hormigón en el borde del Sector A. Joel, cazo abajo.', true);
    this.pushRadio('MANIOBRA-CH2', 'Joel', 'Maquinista', '«Cazo abajo, sector parado.» El terreno queda estable. Espero confirmación desde zona segura.', true);
    this.onAlertBanner?.(
      'INCIDENCIA EN SECTOR A · PARADA DE SEGURIDAD',
      'Sector A bloqueado por indicio de servicio. Inspecciona desde borde seguro o continúa en el Sector B independiente.',
      'error'
    );

    // Según semilla reproducible, también puede añadir lluvia o bloqueo de tráfico (bloqueo multi-motivo real!)
    if (this.seed !== 'standard') {
      const incident = this.seed;
      setTimeout(() => {
        if (this.flags !== f) return;
        if (incident === 'rain') this.triggerRainIncident();
        else this.triggerTrafficIncident();
      }, 6000);
    }

    this.emitChange();
  }

  public triggerRainIncident(): void {
    const f = this.flags;
    if (f.rainIncidentActive || f.pumpInstalled) return;
    f.rainIncidentActive = true;
    this.pauseMachinery('stop');
    this.onRequestWorldAction?.('start_rain');

    const reason: BlockReason = {
      id: 'rain_water',
      title: 'Lluvia e infiltración freática (Marjal Peñíscola)',
      actor: 'Nuria / Jefe de Obra',
      location: 'Fondo de excavación',
      resolution: 'Ordenar por Radio (R) instalación de bomba de achique y verificar estabilidad de bordes.',
      category: 'seguridad',
    };
    for (const s of Object.values(this.sectors)) {
      if (s.status !== 'excavado' && !s.blockReasons.some((r) => r.id === 'rain_water')) {
        s.blockReasons.push(reason);
        s.status = 'bloqueado';
      }
    }
    this.pushRadio('SEGURIDAD-CH3', 'Eva', 'Coord. Seguridad', 'Incidencia meteorológica: agua en el fondo de excavación. Instala la bomba de achique por Radio (R) antes de seguir.', true);
    this.onAlertBanner?.('LLUVIA Y FREÁTICO ACTIVO', 'Dos motivos pueden pausar un sector a la vez. Instala la bomba de achique por Radio (R).', 'warn');
    this.emitChange();
  }

  public triggerTrafficIncident(): void {
    const f = this.flags;
    if (f.trafficIncidentActive || f.trafficIncidentCleared) return;
    f.trafficIncidentActive = true;
    this.pauseMachinery('stop');
    this.onRequestWorldAction?.('start_traffic_incident');

    const reason: BlockReason = {
      id: 'traffic_block',
      title: 'Vehículo bloqueando maniobra de salida de camiones',
      actor: 'Lucía (Señalista)',
      location: 'Portón C/ Ullal d’Estany',
      resolution: 'Autorizar despeje y gestión de tráfico por Radio (R).',
      category: 'circulacion',
    };
    for (const s of Object.values(this.sectors)) {
      if (s.status !== 'excavado' && !s.blockReasons.some((r) => r.id === 'traffic_block')) {
        s.blockReasons.push(reason);
        s.status = 'bloqueado';
      }
    }
    this.pushRadio('MANIOBRA-CH2', 'Lucía', 'Señalista', 'Vehículo detenido frente al portón de Ullal. Paramos ciclos de camión hasta despejar la boca.', true);
    this.onAlertBanner?.('MANIOBRA BLOQUEADA EN ULLAL', 'Despeja la incidencia de tráfico desde el menú de Radio (R).', 'warn');
    this.emitChange();
  }

  public recordEarthTrip(sector: SectorId, volumeM3: number, silent = false): void {
    // Regla física estricta (regresión 39,3 m³ en caja de 12 m³): ningún viaje individual puede superar 12,0 m³!
    let remaining = Math.round(Math.max(0, volumeM3) * 10) / 10;
    if (remaining <= 0.05) return;
    let lastTrip: EarthTripRecord | null = null;
    while (remaining > 0.05) {
      const chunk = Math.min(12.0, Math.round(remaining * 10) / 10);
      remaining = Math.round(Math.max(0, remaining - chunk) * 10) / 10;
      const dest =
        this.flags.excavationStrategy === 'spaced_stockpile' && this.trips.length % 3 === 2
          ? 'acopio_temporal'
          : 'vertedero_autorizado';
      const trip: EarthTripRecord = {
        id: `tr_${this.tripCounter}`,
        sector,
        truckPlate: `482${this.tripCounter % 10}-MJV`,
        driver: 'Dani',
        volumeM3: chunk,
        destination: dest,
        manifestId: `RCD-PEN-2026-${String(this.tripCounter).padStart(3, '0')}`,
        validatedBy: 'Marta',
        time: this.formatClock(),
      };
      this.tripCounter++;
      this.trips.unshift(trip);
      if (dest === 'vertedero_autorizado') {
        this.metrics.disposedM3 = Math.round((this.metrics.disposedM3 + trip.volumeM3) * 10) / 10;
      } else {
        this.metrics.stockpiledM3 = Math.round((this.metrics.stockpiledM3 + trip.volumeM3) * 10) / 10;
      }
      lastTrip = trip;
    }
    if (!silent && lastTrip) {
      this.pushRadio(
        'LOGISTICA-CH4',
        'Marta',
        'Gestora Tierras',
        `Justificante ${lastTrip.manifestId} registrado: ${lastTrip.volumeM3} m³ de Sector ${sector} -> ${lastTrip.destination === 'vertedero_autorizado' ? 'Gestor autorizado' : 'Acopio temporal'}.`
      );
    }
    this.emitChange();
  }

  public reconcileResidualEarth(sector: SectorId, residualM3: number, silent = false): void {
    const clean = Math.round(Math.max(0, residualM3) * 10) / 10;
    if (clean <= 0.05) return;
    this.metrics.truckLoadedM3 = 0;
    this.recordEarthTrip(sector, clean, silent);
  }

  private rebuildTasks(): void {
    const f = this.flags;
    const mk = (
      id: string,
      phase: PhaseId,
      title: string,
      actor: string,
      location: string,
      done: boolean,
      active: boolean,
      blockReasons: BlockReason[] = [],
      normRef?: string
    ): SimTask => ({
      id,
      phase,
      title,
      actor,
      location,
      dependencies: [],
      status: blockReasons.length > 0 ? 'bloqueada' : done ? 'entregada' : active ? 'en_curso' : 'prevista',
      blockReasons,
      normRef,
    });

    const p0 = this.phase;
    this.tasks = [
      mk('t00', 0, 'Reconocimiento de C/ Río y C/ Ullal d’Estany', 'Nuria, Amelia, Lucía', 'Perímetro exterior', f.visitedRio && f.visitedUllal, p0 === 0, [], 'TFG p. 803'),
      mk('t01', 1, 'Inspección de lindero, registro y acometidas + PSS', 'Eva, Teresa', 'Solar y accesos', f.dossierApproved && f.deliveryWindowMode !== 'none', p0 === 1, [], 'RD 1627/1997'),
      mk('t02', 2, 'Primer tramo de vallado, cartel sin solape y 1ª foto', 'Bea, Álex', 'Frente C/ Río', f.perimeterClosed && f.signPlacedCorrect && f.firstPhotoTaken, p0 === 2, f.signPlacedWrong ? [{ id: 'sign_overlap', title: 'Cartel tapado por hoja del portón', actor: 'Bea', location: 'C/ Ullal', resolution: 'Reubicar cartel hacia la vista libre de acera', category: 'circulacion' }] : [], 'RD 485/1997'),
      mk('t03', 3, 'Portón Ullal, puerta Río, desvío y barrido libre', 'Lucía, Eva', 'Ambos accesos', f.gateSweepVerified, p0 === 3, f.vanBlockingSweep ? [{ id: 'van_sweep', title: 'Furgoneta invade barrido del portón', actor: 'Lucía', location: 'C/ Ullal d’Estany', resolution: 'Aplazar cita o reorganizar maniobra con Eva', category: 'circulacion' }] : [], 'TMA/851/2021'),
      mk('t04', 4, 'Izado y asiento de casetas (808), acopios y RCD', 'Teresa, Marta', 'Borde NW y C/ Río', f.cabinsDelivered && f.missingModuleResolved, p0 === 4, [], 'TFG p. 808'),
      mk('t05', 5, 'Agua, saneamiento, cuadro IP45, pasacables y focos', 'Sara', 'Cuadro y corredor', f.powerTestCertified, p0 === 5, [
        ...(f.cableCrossingExposed ? [{ id: 'cable_cross', title: 'Cable sin proteger en paso peatonal', actor: 'Sara', location: 'Corredor casetas', resolution: 'Instalar pasacables industrial', category: 'seguridad' as const }] : []),
        ...(f.floodlightGlareActive && !f.floodlightFixed ? [{ id: 'glare', title: 'Proyector LED deslumbra a la calle', actor: 'Sara', location: 'Patio Oeste', resolution: 'Reorientar foco hacia el interior del solar', category: 'seguridad' as const }] : []),
      ], 'REBT ITC-BT-33'),
      mk('t06', 6, 'Ronda preventiva, despeje de evacuación y simulacro', 'Nuria, Eva', 'Punto de reunión', f.musterDrillDone && f.roundPhotosDone, p0 === 6, f.palletBlockingExit && !f.palletRelocated ? [{ id: 'pallet_exit', title: 'Palé bloqueando vía de evacuación', actor: 'Nuria', location: 'Paso hacia punto reunión', resolution: 'Trasladar palé a Acopios', category: 'seguridad' }] : [], 'TFG p. 813'),
      mk('t07', 7, 'Replanteo topográfico y registro de servicios enterrados', 'Iván, Clara', 'Estación fija y ejes', f.buriedQueryRegistered, p0 === 7, [], 'CTE DB-SE-C'),
      mk('t08', 8, 'Barandillas de borde, elección de máquina y plan RCD', 'Diego, Eva, Marta', 'Perímetro excavación', f.excavationPlanApproved, p0 === 8, [], 'RD 1215/1997'),
      mk('t09', 9, 'Entrada guiada de máquina y prueba de giro en vacío', 'Lucía, Joel, Dani', 'Portón Ullal', f.swingTestDone, p0 === 9, [], 'RD 1627/1997 IV.C.7'),
      mk('t10', 10, 'Excavación controlada Sectores A, B y C + tierras', 'Joel, Dani, Marta', 'Vaso excavación', this.sectors.A.status === 'excavado' && this.sectors.B.status === 'excavado' && this.sectors.C.status === 'excavado', p0 === 10 || p0 === 11, [...this.sectors.A.blockReasons, ...this.sectors.B.blockReasons], 'RD 105/2008'),
      mk('t12', 12, 'Comprobación topográfica P1–P8 y acta de entrega', 'Iván, Diego', 'Estación fija y vaso', f.handoverSigned, p0 === 12, [], 'CTE DB-SE-C'),
    ];
  }

  // ==================== GUARDADO Y CARGA POR HITOS ====================

  public saveMilestone(
    milestone: MilestoneId,
    label: string,
    playerPos: Vec3,
    playerYaw: number,
    terrainHeights: number[]
  ): void {
    const snap: SaveSnapshot = {
      version: 2,
      savedAt: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
      milestone,
      milestoneLabel: label,
      phase: this.phase,
      mode: this.mode,
      seed: this.seed,
      flags: JSON.parse(JSON.stringify(this.flags)),
      metrics: JSON.parse(JSON.stringify(this.metrics)),
      sectors: JSON.parse(JSON.stringify(this.sectors)),
      evidences: JSON.parse(JSON.stringify(this.evidences)),
      trips: JSON.parse(JSON.stringify(this.trips)),
      lastControlPoints: JSON.parse(JSON.stringify(this.lastControlPoints)),
      terrainHeights,
      playerPos: { ...playerPos },
      playerYaw,
    };
    const all = this.listSaves();
    all[milestone] = snap;
    try {
      localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(all));
    } catch (err) {
      // Si el almacenamiento está lleno por miniaturas antiguas, conservar TODOS los registros + foto final y P1–P8!
      try {
        for (const s of Object.values(all)) {
          if (!s) continue;
          let keptFinalPhoto = false;
          s.evidences = (s.evidences ?? []).map((ev) => {
            if (ev.imageDataUrl && !keptFinalPhoto && (ev.title.includes('Acta final') || s === snap)) {
              keptFinalPhoto = true;
              return ev;
            }
            const { imageDataUrl: _drop, ...rest } = ev;
            return rest;
          });
        }
        localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(all));
      } catch {
        console.warn('No se pudo persistir guardado en localStorage:', err);
      }
    }
  }

  public listSaves(): Partial<Record<MilestoneId, SaveSnapshot>> {
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  public getLatestSave(): SaveSnapshot | null {
    const all = this.listSaves();
    const order: MilestoneId[] = ['M4_EXCAVACION', 'M3_REPLANTEO', 'M2_RECINTO', 'M1_EXPEDIENTE'];
    for (const m of order) {
      if (all[m]) return all[m]!;
    }
    return null;
  }

  public loadSnapshot(snap: SaveSnapshot): void {
    this.phase = snap.phase;
    this.mode = snap.mode;
    this.seed = snap.seed;
    this.flags = JSON.parse(JSON.stringify(snap.flags));
    this.metrics = JSON.parse(JSON.stringify(snap.metrics));
    this.sectors = JSON.parse(JSON.stringify(snap.sectors));
    this.evidences = JSON.parse(JSON.stringify(snap.evidences ?? []));
    this.trips = JSON.parse(JSON.stringify(snap.trips ?? []));
    this.lastControlPoints = JSON.parse(JSON.stringify(snap.lastControlPoints ?? []));
    this.metrics.validEvidences = this.evidences.length;
    this.evCounter = this.evidences.length + 1;
    this.tripCounter = this.trips.length + 1;
    this.activeDialogue = null;
    this.completedMilestones.clear();
    if (this.phase >= 2) this.completedMilestones.add('M1_EXPEDIENTE');
    if (this.phase >= 7) this.completedMilestones.add('M2_RECINTO');
    if (this.phase >= 9) this.completedMilestones.add('M3_REPLANTEO');
    if (this.flags.handoverSigned) this.completedMilestones.add('M4_EXCAVACION');
    this.rebuildTasks();
    this.emitChange();
  }

  /**
   * Carga directa de un estado coherente de capítulo para práctica o demostración de hitos
   */
  public jumpToPracticeStage(stage: 'phase02' | 'phase04_crane' | 'phase05_dusk' | 'phase10_dig' | 'phase12_final'): void {
    this.flags = this.createInitialFlags();
    this.metrics = this.createInitialMetrics();
    this.sectors = this.createInitialSectors();
    this.evidences = [];
    this.trips = [];
    this.activeDialogue = null;
    this.completedMilestones.clear();

    const f = this.flags;
    // Base completada hasta Fase 02
    f.visitedRio = true;
    f.visitedUllal = true;
    f.firstStreetVisited = 'rio';
    f.inspectedCorner = true;
    f.inspectedManhole = true;
    f.inspectedConnection = true;
    f.dossierApproved = true;
    f.deliveryWindowMode = 'offpeak_detour';
    this.completedMilestones.add('M1_EXPEDIENTE');

    if (stage === 'phase02') {
      this.phase = 2;
      f.firstFencePlaced = true;
      f.signPlacedCorrect = true;
      this.addEvidence('Primer tramo de vallado y cartel RD 485/1997', 'inspeccion', 'Bea y Álex', 'Paneles con bases lastradas y cartel visible desde acera.', 'TFG p. 808');
      this.emitChange();
      return;
    }

    // Completado hasta Fase 04 (Camión grúa Palfinger izando casetas modulares + acopios!)
    f.firstFencePlaced = true;
    f.signPlacedCorrect = true;
    f.perimeterClosed = true;
    f.firstPhotoTaken = true;
    f.gatesConfigured = true;
    f.pedestrianDetourPlaced = true;
    f.vanConflictResolved = 'reorganized';
    f.gateSweepVerified = true;

    if (stage === 'phase04_crane') {
      this.phase = 4;
      f.craneTruckDelivering = true;
      f.cabinsDelivered = true;
      f.storageAndRcdPlaced = true;
      this.metrics.simClockMinutes = 10 * 60 + 15;
      this.addEvidence('Entrada de camión grúa Palfinger e izado de casetas', 'inspeccion', 'Teresa / Marta', 'Estabilizadores apoyados, zona de cargas suspendidas acotada y descarga de módulos 808.', 'TFG p. 808 · RD 1215/1997');
      this.pushRadio('LOGISTICA-CH4', 'Teresa', 'Logística y Transporte', 'Camión grúa Palfinger en posición interior con estabilizadores calzados. Iniciando izado controlado del módulo.');
      this.emitChange();
      return;
    }

    // Completado hasta Fase 05 (Implantación + atardecer con focos LED y pasacables)
    f.cabinsDelivered = true;
    f.missingModuleResolved = true;
    f.storageAndRcdPlaced = true;
    f.waterSewerInstalled = true;
    f.powerBoardInstalled = true;
    f.groundRodVerified = true;
    f.cableProtectorPlaced = true;

    if (stage === 'phase05_dusk') {
      this.phase = 5;
      f.timeOfDay = 'dusk';
      f.floodlightFixed = true;
      this.metrics.simClockMinutes = 19 * 60 + 45;
      this.addEvidence('Prueba nocturna de alumbrado provisional y pasacables', 'prueba', 'Sara (REBT)', 'Proyector LED orientado al patio sin deslumbrar la vía pública; cruce de cable protegido.', 'REBT ITC-BT-33');
      this.pushRadio('OBRA-CH1', 'Sara', 'Instaladora Autorizada', 'Focos LED encendidos y orientados hacia el patio interior. Casetas y pasacables visibles al atardecer.');
      this.emitChange();
      return;
    }

    // Completado hasta Fase 10 (Excavación activa con máquina y camión bañera)
    f.floodlightFixed = true;
    f.powerTestCertified = true;
    f.timeOfDay = 'morning';
    f.palletRelocated = true;
    f.firstAidAndExtinguisherChecked = true;
    f.musterDrillDone = true;
    f.roundPhotosDone = true;
    this.completedMilestones.add('M2_RECINTO');

    f.surveyStationPlaced = true;
    f.stakesPlaced = true;
    f.buriedServiceMapped = true;
    f.buriedQueryRegistered = true;
    f.edgeGuardrailsPlaced = true;
    f.excavationPlanApproved = true;
    this.completedMilestones.add('M3_REPLANTEO');

    f.machineEnteredSite = true;
    f.machinePositioned = true;
    f.truckInWaitArea = true;
    f.swingTestDone = true;
    this.sectors.A.status = 'habilitado';
    this.sectors.B.status = 'habilitado';
    this.sectors.C.status = 'habilitado';

    if (stage === 'phase10_dig') {
      this.phase = 10;
      this.metrics.simClockMinutes = 11 * 60 + 15;
      this.metrics.waitMinutesSaved = 45;
      this.addEvidence('Recinto funcional y replanteo validados', 'acta', 'Eva / Iván / Diego', 'Implantación completa, barandillas de borde y máquina lista para vaciado.', 'RD 1627/1997');
      this.emitChange();
      return;
    }

    // Fase 12: Excavación completa con incidencia resuelta y lista para medición/firma final
    this.phase = 12;
    f.serviceIncidentTriggered = true;
    f.serviceIncidentInspected = true;
    f.serviceIncidentResolved = true;
    f.machineParkedForHandover = true;
    this.sectors.A.status = 'excavado';
    this.sectors.B.status = 'excavado';
    this.sectors.C.status = 'excavado';
    this.metrics.simClockMinutes = 16 * 60 + 20;
    this.metrics.waitMinutesSaved = 60;
    this.emitChange();
  }

  /**
   * Devuelve el destino prioritario actual para la brújula sutil del HUD (ayuda contextual discreta)
   */
  public getPrimaryWaypoint(): { label: string; pos: Vec2 } | null {
    const observation = { label: 'Zona de observación', pos: ACCESS_POINTS.safeObservationPad };
    if (this.phase === 9) return observation;
    const items = this.getWorldInteractables();
    const urgent = items.find((i) => i.id === 'insp_buried_hit') ?? items.find((i) => i.urgent);
    if (urgent) return { label: urgent.label, pos: { x: urgent.x, z: urgent.z } };
    if (this.phase === 10 || this.phase === 11) {
      return observation;
    }
    return null;
  }
}
