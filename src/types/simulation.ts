export type GameMode = 'learning' | 'coordination';
export type ScenarioSeed = 'standard' | 'rain' | 'traffic';

export type TaskStatus =
  | 'prevista'
  | 'comprobada'
  | 'ordenada'
  | 'en_curso'
  | 'pausada'
  | 'bloqueada'
  | 'entregada';

export type MilestoneId =
  | 'M1_EXPEDIENTE'
  | 'M2_RECINTO'
  | 'M3_REPLANTEO'
  | 'M4_EXCAVACION';

export type PhaseId =
  | 0
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12;

export type MachineVariant = 'crawler_excavator' | 'backhoe_loader';
export type ExcavationStrategy = 'clean_swing' | 'spaced_stockpile';
export type SectorId = 'A' | 'B' | 'C';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BlockReason {
  id: string;
  title: string;
  actor: string;
  location: string;
  locationPos?: Vec2;
  resolution: string;
  category: 'seguridad' | 'servicios' | 'circulacion' | 'topografia' | 'documentacion' | 'logistica';
}

export interface SimTask {
  id: string;
  phase: PhaseId;
  title: string;
  actor: string;
  location: string;
  dependencies: string[];
  status: TaskStatus;
  blockReasons: BlockReason[];
  evidence?: string;
  normRef?: string;
}

export interface EvidenceRecord {
  id: string;
  phase: PhaseId;
  title: string;
  type: 'foto' | 'inspeccion' | 'acta' | 'albaran' | 'topografia' | 'consulta' | 'prueba';
  actor: string;
  timestamp: string;
  details: string;
  imageDataUrl?: string;
  normRef?: string;
}

export interface EarthTripRecord {
  id: string;
  sector: SectorId;
  truckPlate: string;
  driver: string;
  volumeM3: number;
  destination: 'vertedero_autorizado' | 'acopio_temporal';
  manifestId: string;
  validatedBy: string;
  time: string;
}

export interface RadioMessage {
  id: string;
  channel: 'OBRA-CH1' | 'MANIOBRA-CH2' | 'SEGURIDAD-CH3' | 'LOGISTICA-CH4' | 'TERRENO';
  sender: string;
  role: string;
  text: string;
  time: string;
  urgent?: boolean;
}

export interface DialogueChoice {
  id: string;
  label: string;
  hint?: string;
  consequence?: string;
  badge?: string;
  disabled?: boolean;
  action: () => void;
}

export interface ActiveDialogue {
  speakerId: string;
  speakerName: string;
  speakerRole: string;
  channel: 'TERRENO' | 'RADIO';
  text: string;
  normNote?: string;
  choices: DialogueChoice[];
}

export interface TabletLayerFlags {
  perimeter: boolean;
  pedestrianRoutes: boolean;
  vehicleEnvelope: boolean;
  utilitiesWater: boolean;
  utilitiesPower: boolean;
  buriedServices: boolean;
  excavationSectors: boolean;
  emergencyEvac: boolean;
  futureCrane35m: boolean;
}

export interface AccessibilitySettings {
  mouseSensitivity: number;
  reducedMotion: boolean;
  subtitles: boolean;
  masterVolume: number;
  ambientVolume: number;
  sfxVolume: number;
  radioVolume: number;
}

export interface SectorState {
  id: SectorId;
  name: string;
  status: 'pendiente' | 'habilitado' | 'excavando' | 'pausado' | 'bloqueado' | 'excavado' | 'aceptado';
  targetVolumeM3: number;
  excavatedM3: number;
  targetDepthM: number;
  currentAvgDepthM: number;
  blockReasons: BlockReason[];
  needsTrimPass: boolean;
}

export interface ControlPointReading {
  id: string;
  sector: SectorId;
  x: number;
  z: number;
  targetY: number;
  measuredY: number;
  deviationM: number;
  compliant: boolean;
}

export interface SiteWorldFlags {
  // Phase 00-01
  firstStreetVisited: 'none' | 'rio' | 'ullal';
  visitedRio: boolean;
  visitedUllal: boolean;
  inspectedCorner: boolean;
  inspectedManhole: boolean;
  inspectedConnection: boolean;
  dossierApproved: boolean;
  deliveryWindowMode: 'none' | 'offpeak_detour' | 'delayed_reorg';
  prematureOrderAttempted: boolean;

  // Phase 02
  firstFencePlaced: boolean;
  signPlacedWrong: boolean;
  signPlacedCorrect: boolean;
  perimeterClosed: boolean;
  firstPhotoTaken: boolean;

  // Phase 03
  gatesConfigured: boolean;
  pedestrianDetourPlaced: boolean;
  vanBlockingSweep: boolean;
  vanConflictResolved: 'none' | 'rescheduled' | 'reorganized';
  gateSweepVerified: boolean;

  // Phase 04
  craneTruckDelivering: boolean;
  cabinsDelivered: boolean;
  missingModuleResolved: boolean;
  storageAndRcdPlaced: boolean;

  // Phase 05
  waterSewerInstalled: boolean;
  powerBoardInstalled: boolean;
  groundRodVerified: boolean;
  cableCrossingExposed: boolean;
  cableProtectorPlaced: boolean;
  floodlightGlareActive: boolean;
  floodlightFixed: boolean;
  lightOutageTested: boolean;
  powerTestCertified: boolean;
  timeOfDay: 'morning' | 'midday' | 'golden_hour' | 'dusk';

  // Phase 06
  palletBlockingExit: boolean;
  palletRelocated: boolean;
  firstAidAndExtinguisherChecked: boolean;
  musterDrillDone: boolean;
  roundPhotosDone: boolean;

  // Phase 07
  surveyStationPlaced: boolean;
  stakesPlaced: boolean;
  buriedServiceMapped: boolean;
  buriedQueryRegistered: boolean;

  // Phase 08
  machineVariant: MachineVariant;
  excavationStrategy: ExcavationStrategy;
  edgeGuardrailsPlaced: boolean;
  excavationPlanApproved: boolean;

  // Phase 09
  machineEnteredSite: boolean;
  machinePositioned: boolean;
  truckInWaitArea: boolean;
  swingTestDone: boolean;
  radioCommand: 'hold' | 'clear' | 'stop';

  // Phase 10-11
  activeExcavationSector: SectorId | null;
  excavationRunning: boolean;
  serviceIncidentTriggered: boolean;
  serviceIncidentInspected: boolean;
  serviceIncidentResolved: boolean;
  rainIncidentActive: boolean;
  pumpInstalled: boolean;
  trafficIncidentActive: boolean;
  trafficIncidentCleared: boolean;

  // Phase 12
  machineParkedForHandover: boolean;
  finalSurveyDone: boolean;
  trimPassRequested: boolean;
  trimPassCompleted: boolean;
  handoverSigned: boolean;
}

export interface SimulationMetrics {
  simClockMinutes: number; // starts at 08:00 (480)
  waitMinutesSaved: number;
  reschedulesCount: number;
  validEvidences: number;
  excavatedTotalM3: number;
  truckLoadedM3: number;
  stockpiledM3: number;
  disposedM3: number;
  safetyStopsCount: number;
}

export interface SaveSnapshot {
  version: number;
  savedAt: string;
  milestone: MilestoneId;
  milestoneLabel: string;
  phase: PhaseId;
  mode: GameMode;
  seed: ScenarioSeed;
  flags: SiteWorldFlags;
  metrics: SimulationMetrics;
  sectors: Record<SectorId, SectorState>;
  evidences: EvidenceRecord[];
  trips: EarthTripRecord[];
  lastControlPoints?: ControlPointReading[];
  terrainHeights: number[];
  playerPos: Vec3;
  playerYaw: number;
}
