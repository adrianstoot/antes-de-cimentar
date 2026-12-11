import * as THREE from 'three';

import {
  AccessibilitySettings,
  GameMode,
  SaveSnapshot,
  ScenarioSeed,
  SectorId,
} from '../types/simulation';
import { ACCESS_POINTS, STREET_REFS } from '../simulation/SiteLayout';
import { CAST_CONFIGS } from '../simulation/ScriptData';
import { SimulationEngine, WorldInteractable } from '../simulation/SimulationEngine';
import { MaterialLibrary } from '../world/MaterialLibrary';
import { TerrainSystem } from '../world/TerrainSystem';
import { AssetLoader } from '../world/AssetLoader';
import { EnvironmentBuilder } from '../world/EnvironmentBuilder';
import { SiteObjectsFactory } from '../world/SiteObjectsFactory';
import { MachineryFactory } from '../world/MachineryFactory';
import { ActiveFieldTool, AvatarSystem } from '../world/AvatarSystem';
import { PhysicsWorld } from './PhysicsWorld';
import { CameraController } from './CameraController';
import { InputManager } from './InputManager';
import { AudioEngine } from './AudioEngine';
import { HudOverlay, LiveToolReadout, ProjectedWorldMarker } from '../ui/HudOverlay';
import { DialoguePanel } from '../ui/DialoguePanel';
import { TabletUI } from '../ui/TabletUI';

/**
 * Orquestador maestro del simulador «ANTES DE CIMENTAR».
 * Orden de actualización determinista:
 *   Entradas -> Física (fixed-step 60 Hz) -> Simulación e interferencias -> Animación -> Cámara -> UI -> Render.
 */
export class GameApp {
  private canvas: HTMLCanvasElement;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;

  private materials!: MaterialLibrary;
  private terrain!: TerrainSystem;
  private assets!: AssetLoader;
  private env!: EnvironmentBuilder;
  private siteObjects!: SiteObjectsFactory;
  private machinery!: MachineryFactory;
  private avatars!: AvatarSystem;
  private physics!: PhysicsWorld;
  private camCtrl!: CameraController;
  private input!: InputManager;
  private audio!: AudioEngine;
  public sim!: SimulationEngine;

  private hud!: HudOverlay;
  private dialogueUI!: DialoguePanel;
  private tabletUI!: TabletUI;
  private pauseRoot!: HTMLElement;
  private cinematicOverlay!: HTMLElement;
  private activeDialogueNpcId: string | null = null;
  private prevEventFlags = {
    firstFencePlaced: false,
    perimeterClosed: false,
    vanResolved: false,
    cabinsDelivered: false,
    palletRelocated: false,
    musterDrillDone: false,
    floodlightFixed: false,
  };
  private suppressCinematics = false;

  // Baliza 3D discreta sobre el siguiente punto objetivo
  private waypointBeacon!: THREE.Group;

  private running = false;
  private paused = false;
  private clock = new THREE.Clock();
  private accumulator = 0;
  private readonly fixedDt = 1 / 60;
  private hudRefreshTimer = 0;
  private minimapRefreshTimer = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private liveFps = 60;
  private gateTestOpenTimer = 0;
  private sweepAlertCooldown = 0;
  private machineShake = 0;

  private playerPos = new THREE.Vector3(STREET_REFS.playerSpawn.x, 0, STREET_REFS.playerSpawn.z);
  private playerVel = new THREE.Vector2(0, 0);
  private playerYaw = STREET_REFS.playerSpawn.yaw;
  private nearestInteractable: WorldInteractable | null = null;
  private collidableCameraObjects: THREE.Object3D[] = [];
  private activeTool: ActiveFieldTool = 'none';
  private tapeOrigin: THREE.Vector3 | null = null;
  private projVec = new THREE.Vector3();
  private ambientRemarkCooldown = 14;
  private lastRemarkNpcId = '';
  private stepPuffs: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; life: number; maxLife: number }> = [];
  private stepPuffGeo = new THREE.DodecahedronGeometry(0.085, 0);

  private settings: AccessibilitySettings = {
    mouseSensitivity: 1.0,
    reducedMotion: false,
    subtitles: true,
    masterVolume: 0.75,
    ambientVolume: 0.45,
    sfxVolume: 0.8,
    radioVolume: 0.85,
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  public async bootstrap(): Promise<void> {
    const bar = document.getElementById('loading-bar') as HTMLElement | null;
    const status = document.getElementById('loading-status') as HTMLElement | null;
    const setLoad = (pct: number, text: string) => {
      if (bar) bar.style.width = `${pct}%`;
      if (status) status.textContent = text;
    };

    setLoad(4, 'Inicializando WebGL2, ACES Filmic y compositor HDR…');

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.12, 600);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false, // Swapchain nativo sin copia de backbuffer -> +40% FPS en Chrome/Windows!
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.45));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Librería PBR Fotogramétrica y Terreno deformable unificado
    this.materials = new MaterialLibrary();
    this.terrain = new TerrainSystem(this.materials);
    this.scene.add(this.terrain.mesh, this.terrain.waterMesh, this.terrain.scatterGroup);

    // Física Rapier3D
    setLoad(10, 'Inicializando motor físico Rapier3D…');
    this.physics = new PhysicsWorld();
    await this.physics.init(this.playerPos.x, 0, this.playerPos.z);

    // Cargar todos los 7 GLBs del usuario + 11 modelos fotogramétricos CC0 de Poly Haven
    this.assets = new AssetLoader();
    await this.assets.loadAll((pct, msg) => setLoad(pct, msg));

    // Poblar solar baldío con vegetación seca mediterránea y cantos rodados reales
    this.terrain.populateNaturalGroundDetail(this.assets);

    // Cargar HDRIs 2K fotográficos reales y construir trama urbana de Peñíscola
    setLoad(90, 'Cargando cielos HDRI 2K fotográficos y arquitectura de Peñíscola…');
    this.env = new EnvironmentBuilder(this.scene, this.renderer);
    await this.env.loadHDRIs();
    this.env.build(this.materials, this.physics, this.assets);
    this.terrain.exteriorHeightAt = this.env.streetHeightAt;

    // Objetos de obra y maquinaria pesada
    this.siteObjects = new SiteObjectsFactory();
    this.siteObjects.build(this.scene, this.materials, this.assets, this.physics);

    this.machinery = new MachineryFactory();
    this.machinery.build(this.scene, this.materials, this.assets);

    // Avatares Ready Player Me con Captura de Movimiento Real + Chaleco 3D Skinned + Casco Usuario
    setLoad(95, 'Inicializando avatares con captura de movimiento profesional y chalecos 3D…');
    this.avatars = new AvatarSystem();
    this.avatars.initFromAssets(this.scene, this.assets, CAST_CONFIGS);

    // Baliza vertical discreta para orientar al objetivo actual
    this.buildWaypointBeacon();

    // Cámara GTA 6, entradas y audio (proxies ultraligeros + maquinaria y barandillas en colisión de cámara!)
    this.camCtrl = new CameraController(this.camera);
    this.camCtrl.onPlayerProximityFade = (alpha) => this.avatars.player?.setProximityOpacity(alpha);
    this.input = new InputManager(this.canvas);
    this.audio = new AudioEngine();
    this.collidableCameraObjects = [
      ...this.env.cameraColliders,
      this.siteObjects.cabinsGroup,
      this.siteObjects.firstFenceGroup,
      this.siteObjects.fullPerimeterGroup,
      this.siteObjects.vehicleGateGroup,
      this.siteObjects.pedestrianGateGroup,
      this.siteObjects.edgeGuardrailsGroup,
      this.machinery.excavatorRoot,
      this.machinery.dumpTruckRoot,
      this.machinery.craneTruckRoot,
    ];

    // Motor de simulación y UI
    this.sim = new SimulationEngine();
    this.hud = new HudOverlay(document.getElementById('hud-root')!);
    this.dialogueUI = new DialoguePanel(document.getElementById('dialogue-root')!);
    this.tabletUI = new TabletUI(document.getElementById('tablet-root')!);
    this.pauseRoot = document.getElementById('pause-root')!;
    this.buildCinematicOverlay();

    this.wireCallbacks();
    this.bindWindowEvents();

    // Render inicial de fondo para la pantalla de título cinematográfica
    this.camCtrl.mode = 'overview';
    this.camCtrl.yaw = 0.55;
    this.camCtrl.pitch = 0.42;
    this.camCtrl.update(0.016, this.playerPos, 0, false, [], (x, z) => this.terrain.getHeightAt(x, z));
    this.renderer.render(this.scene, this.camera);

    setLoad(100, 'Escenario listo · Centro de Salud de Peñíscola');
    this.showStartMenu();

    // Hook limpio para verificación y pruebas de usuario/QA
    (window as unknown as Record<string, unknown>).__OBRA_APP__ = this;
  }

  private buildCinematicOverlay(): void {
    const el = document.createElement('div');
    el.id = 'cinematic-overlay';
    el.innerHTML = `
      <div class="cin-bar cin-bar-top"></div>
      <div class="cin-bar cin-bar-bot">
        <div class="cin-caption">
          <span class="cin-kicker" id="cin-kicker">EVENTO EN OBRA</span>
          <span class="cin-title" id="cin-title"></span>
        </div>
        <button class="cin-skip" id="cin-btn-skip">Saltar cinemática (Espacio / Esc)</button>
      </div>
    `;
    document.body.appendChild(el);
    this.cinematicOverlay = el;
    el.querySelector('#cin-btn-skip')?.addEventListener('click', () => this.skipActiveCinematic());
  }

  private playCinematicEvent(
    kicker: string,
    title: string,
    fromPos: THREE.Vector3,
    toPos: THREE.Vector3,
    lookFrom: THREE.Vector3,
    lookTo: THREE.Vector3,
    durationSec: number,
    fov = 42,
    onDone?: () => void
  ): void {
    if (this.suppressCinematics) {
      onDone?.();
      return;
    }
    const kEl = this.cinematicOverlay.querySelector('#cin-kicker');
    const tEl = this.cinematicOverlay.querySelector('#cin-title');
    if (kEl) kEl.textContent = kicker;
    if (tEl) tEl.textContent = title;
    this.cinematicOverlay.classList.add('active');
    this.camCtrl.startCinematic(fromPos, toPos, lookFrom, lookTo, durationSec, fov, () => {
      this.cinematicOverlay.classList.remove('active');
      onDone?.();
    });
  }

  private skipActiveCinematic(): void {
    if (this.camCtrl.isCinematicActive()) {
      this.cinematicOverlay.classList.remove('active');
      this.camCtrl.skipCinematic();
    }
  }

  private snapshotPrevFlags(): void {
    const f = this.sim.flags;
    this.prevEventFlags = {
      firstFencePlaced: f.firstFencePlaced,
      perimeterClosed: f.perimeterClosed,
      vanResolved: f.vanConflictResolved !== 'none',
      cabinsDelivered: f.cabinsDelivered,
      palletRelocated: f.palletRelocated,
      musterDrillDone: f.musterDrillDone,
      floodlightFixed: f.floodlightFixed,
    };
  }

  private buildWaypointBeacon(): void {
    // Aro sutil a ras de suelo sin columna vertical intrusiva (estética cinematográfica limpia)
    this.waypointBeacon = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.72, 28),
      new THREE.MeshBasicMaterial({ color: '#facc15', transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    this.waypointBeacon.add(ring);
    this.scene.add(this.waypointBeacon);
  }

  private showStartMenu(): void {
    const loaderBlock = document.getElementById('loading-progress-block') as HTMLElement | null;
    const startPanel = document.getElementById('start-panel') as HTMLElement;
    const btnNew = document.getElementById('btn-start-new') as HTMLButtonElement;
    const btnCont = document.getElementById('btn-continue-save') as HTMLButtonElement;
    const contLabel = document.getElementById('continue-label') as HTMLElement | null;
    const seedSel = document.getElementById('seed-select') as HTMLSelectElement;

    if (loaderBlock) loaderBlock.style.display = 'none';
    startPanel.style.display = 'flex';
    const latest = this.sim.getLatestSave();
    if (latest) {
      btnCont.style.display = 'flex';
      if (contLabel) {
        contLabel.textContent = `CONTINUAR · ${latest.milestoneLabel}`;
      }
      btnCont.onclick = () => {
        this.audio.unlock();
        this.loadFromSnapshot(latest);
        this.enterGameplay();
      };
    }

    btnNew.onclick = () => {
      this.audio.unlock();
      const modeInput = document.querySelector<HTMLInputElement>('input[name="gameMode"]:checked');
      const mode: GameMode = (modeInput?.value as GameMode) ?? 'learning';
      const seed = (seedSel.value as ScenarioSeed) ?? 'standard';
      this.machinery.reset();
      this.sim.startNewGame(mode, seed);
      this.resetPlayerToSpawn();
      this.suppressCinematics = true;
      this.snapshotPrevFlags();
      this.syncWorldWithSim();
      this.suppressCinematics = false;
      this.enterGameplay();
    };
  }

  private enterGameplay(): void {
    const ls = document.getElementById('loading-screen');
    if (ls) ls.style.display = 'none';
    this.camCtrl.mode = 'explore';
    // La cámara mira hacia (-sin(camYaw), -cos(camYaw)); jugador mira hacia (+sin(playerYaw), +cos(playerYaw))
    // => camYaw = playerYaw + Math.PI coloca la cámara exactamente DETRÁS DEL HOMBRO estilo GTA 6 mirando al solar y a Nuria!
    this.camCtrl.yaw = STREET_REFS.playerSpawn.yaw + Math.PI;
    this.camCtrl.pitch = 0.14;
    this.camCtrl.snapImmediate();
    this.renderHudNow();
    if (!this.running) {
      this.running = true;
      this.clock.start();
      this.loop();
    }
  }

  private resetPlayerToSpawn(): void {
    this.playerPos.set(STREET_REFS.playerSpawn.x, 0, STREET_REFS.playerSpawn.z);
    this.playerYaw = STREET_REFS.playerSpawn.yaw;
    this.physics.teleportPlayer(this.playerPos.x, 0, this.playerPos.z);
  }

  private handlePracticeJump(stage: 'phase02' | 'phase04_crane' | 'phase05_dusk' | 'phase10_dig' | 'phase12_final'): void {
    this.skipActiveCinematic();
    this.machinery.reset();
    this.suppressCinematics = true;
    this.camCtrl.mode = 'explore'; // Volver siempre a cámara 3ª persona al hombro
    this.sim.jumpToPracticeStage(stage);
    this.snapshotPrevFlags();
    // Resetear terreno primero
    this.terrain.importHeights(Array.from(this.terrain.initialHeights));

    if (stage === 'phase02') {
      this.physics.teleportPlayer(7.5, 0.04, -20.5);
      this.playerPos.set(7.5, 0.04, -20.5);
      this.camCtrl.yaw = 0.7;
      this.camCtrl.pitch = 0.14;
      this.camCtrl.snapImmediate();
    } else if (stage === 'phase04_crane') {
      this.machinery.placeCraneForPhase4Demo(this.terrain);
      this.physics.teleportPlayer(-3.4, 0.04, 3.6);
      this.playerPos.set(-3.4, 0.04, 3.6);
      this.playerYaw = -1.05;
      this.camCtrl.yaw = 2.15;
      this.camCtrl.pitch = 0.14;
      this.camCtrl.snapImmediate();
    } else if (stage === 'phase05_dusk') {
      this.physics.teleportPlayer(-6.5, 0.04, 1.5);
      this.playerPos.set(-6.5, 0.04, 1.5);
      this.playerYaw = -2.42;
      this.camCtrl.yaw = 0.72;
      this.camCtrl.pitch = 0.16;
      this.camCtrl.snapImmediate();
    } else if (stage === 'phase10_dig') {
      this.physics.teleportPlayer(-2.5, 0.04, -10.5);
      this.playerPos.set(-2.5, 0.04, -10.5);
      this.playerYaw = -0.58;
      this.camCtrl.yaw = 2.56;
      this.camCtrl.pitch = 0.20;
      this.camCtrl.snapImmediate();
      this.machinery.placeForPhase9(this.terrain, false);
      this.sim.issueRadioCommand('start_sector_A');
    } else if (stage === 'phase12_final') {
      // Esculpir realmente los 3 sectores A, B y C en el heightfield unificado!
      for (const sec of ['A', 'B', 'C'] as const) {
        let guard = 0;
        while (guard++ < 140) {
          const next = this.terrain.getNextDigTarget(sec, sec === 'B');
          if (!next) break;
          this.terrain.digBucketAt(next.x, next.z, 3.2, 1.1, sec, sec === 'B');
        }
      }
      this.syncTerrainVolumes();
      // Conciliar exactamente el volumen excavado real en viajes <= 12,0 m³ por sector (0,0 m³ sin explicar!)
      for (const sec of ['A', 'B', 'C'] as const) {
        this.sim.recordEarthTrip(sec, this.sim.sectors[sec].excavatedM3, true);
      }
      this.machinery.parkForHandover(this.terrain);
      this.physics.teleportPlayer(-12.6, 0.04, -5.8);
      this.playerPos.set(-12.6, 0.04, -5.8);
      this.playerYaw = 0.78;
      this.camCtrl.yaw = -2.35;
      this.camCtrl.pitch = 0.18;
      this.camCtrl.snapImmediate();
    }
    this.syncWorldWithSim();
    this.suppressCinematics = false;
    this.renderHudNow();
  }

  private loadFromSnapshot(snap: SaveSnapshot): void {
    this.suppressCinematics = true;
    this.machinery.reset();
    this.sim.loadSnapshot(snap);
    this.snapshotPrevFlags();
    this.terrain.importHeights(snap.terrainHeights);
    this.playerPos.set(snap.playerPos.x, snap.playerPos.y, snap.playerPos.z);
    this.playerYaw = snap.playerYaw;
    this.physics.teleportPlayer(snap.playerPos.x, snap.playerPos.y, snap.playerPos.z);
    this.machinery.setMachineVariant(snap.flags.machineVariant);
    if (snap.flags.machineEnteredSite) this.machinery.placeForPhase9(this.terrain, false);
    if (snap.flags.machineParkedForHandover) this.machinery.parkForHandover(this.terrain);
    this.syncWorldWithSim();
    this.suppressCinematics = false;
    this.hud.showBanner('Hito restaurado', `${snap.milestoneLabel} cargado con terreno, evidencias y estado completos.`, 'ok');
  }

  private wireCallbacks(): void {
    this.sim.onStateChanged = () => {
      this.syncWorldWithSim();
      const meta = this.sim.getPhaseMeta();
      this.dialogueUI.render(
        this.sim.activeDialogue,
        this.sim.activeDialogue ? { title: meta.title, detail: meta.shortObjective } : undefined
      );
      // Activar Lip-Sync fonético español en vivo en cada intervención del diálogo!
      if (this.sim.activeDialogue && this.activeDialogueNpcId) {
        this.avatars.npcs.get(this.activeDialogueNpcId)?.speakLine(this.sim.activeDialogue.text);
      }
      this.sim.checkPhaseProgression(
        { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
        this.playerYaw,
        this.terrain.exportHeights()
      );
      if (this.tabletUI.isOpen) {
        this.tabletUI.render(this.sim, this.terrain, this.playerPos, this.settings);
      }
      this.renderHudNow();
    };

    this.sim.onRadioToast = (msg) => {
      this.audio.playRadioSquelch(msg.urgent);
      this.hud.showSubtitle(msg);
      this.renderHudNow();
    };

    this.sim.onAlertBanner = (title, detail, kind) => {
      this.hud.showBanner(title, detail, kind);
      this.renderHudNow();
    };

    this.sim.onFocusDialogue = (npcId) => {
      if (!npcId) {
        if (this.activeDialogueNpcId) {
          const prevNpc = this.avatars.npcs.get(this.activeDialogueNpcId);
          const cfg = CAST_CONFIGS.find((c) => c.id === this.activeDialogueNpcId);
          if (prevNpc) {
            prevNpc.stopSpeaking();
            if (cfg) prevNpc.animState = cfg.defaultAnim ?? 'idle';
          }
          this.activeDialogueNpcId = null;
        }
        this.camCtrl.clearSpecialMode();
        this.avatars.player.animState = 'idle';
        return;
      }
      this.input.releasePointerLock();
      this.activeDialogueNpcId = npcId;
      const npc = this.avatars.npcs.get(npcId);
      if (npc) {
        // Sin teletransporte del jugador: orientar suavemente cara a cara desde su posición real!
        const toNpc = Math.atan2(npc.root.position.x - this.playerPos.x, npc.root.position.z - this.playerPos.z);
        this.playerYaw = toNpc;
        this.avatars.player.yaw = toNpc;
        this.avatars.player.root.rotation.y = toNpc;
        const foremanIds = new Set(['nuria', 'diego', 'clara', 'ivan', 'joel', 'marta']);
        npc.animState = foremanIds.has(npcId) ? 'arms_crossed' : 'talk';
        if (this.sim.activeDialogue) {
          npc.speakLine(this.sim.activeDialogue.text);
        }
        // Encuadre cinematográfico Sobre el Hombro adaptado a las posiciones reales
        this.camCtrl.setDialogueFocus(this.playerPos, npc.root.position, npc.getHeadWorldPosition());
      }
    };

    this.sim.onFocusInspect = (pos) => {
      if (!pos) {
        this.camCtrl.clearSpecialMode();
        return;
      }
      this.camCtrl.setInspectFocus(new THREE.Vector3(pos.x, pos.y, pos.z), this.playerPos);
    };

    this.sim.onTriggerPhoto = (title, normRef) => {
      this.captureTechnicalPhoto(title, normRef);
    };

    this.sim.isInObservationArea = () => this.isInObservationArea();
    this.sim.getDistanceToObservationM = () => {
      const pad = ACCESS_POINTS.safeObservationPad;
      return Math.hypot(this.playerPos.x - pad.x, this.playerPos.z - pad.z);
    };
    this.machinery.canExcavateSector = (sec) => {
      const st = this.sim.sectors[sec];
      return (
        st.status !== 'bloqueado' &&
        st.blockReasons.length === 0 &&
        !this.sim.flags.rainIncidentActive &&
        !this.sim.flags.trafficIncidentActive
      );
    };
    this.sim.onRequestWorldAction = (action, payload) => {
      if (action === 'test_gate_open') {
        this.gateTestOpenTimer = 6.5;
        const lucia = this.avatars.npcs.get('lucia');
        if (lucia) lucia.animState = 'signal_go';
        this.playCinematicEvent(
          'FASE 03 · COMPROBACIÓN DE PORTÓN',
          'Apertura de doble hoja en C/ Ullal d’Estany con barrido despejado y Lucía señalizando',
          new THREE.Vector3(-29.5, 3.2, 13.5),
          new THREE.Vector3(-26.8, 2.8, 0.5),
          new THREE.Vector3(-22.0, 1.4, 5.5),
          new THREE.Vector3(-21.5, 1.5, 5.5),
          4.2,
          42
        );
      } else if (action === 'crane_deliver_cabins') {
        this.gateTestOpenTimer = 7.0;
        this.machinery.setCraneTruckDeliveryActive(true);
        this.siteObjects.triggerCabinDropReveal();
        this.playCinematicEvent(
          'FASE 04 · IZADO DE CASETAS MODULARES (LÁMINA 808)',
          'Camión grúa Palfinger accede por el portón y deposita vestuario, comedor, despacho y botiquín',
          new THREE.Vector3(-23.5, 6.2, 11.5),
          new THREE.Vector3(-4.5, 5.4, -3.5),
          new THREE.Vector3(-15.5, 2.4, -4.5),
          new THREE.Vector3(-9.5, 2.0, -13.5),
          6.0,
          44,
          () => this.machinery.setCraneTruckDeliveryActive(false)
        );
      } else if (action === 'enable_buried_layer') {
        this.tabletUI.layers.buriedServices = true;
        this.siteObjects.setBuriedOverlayVisible(true);
      } else if (action === 'apply_machine_variant') {
        this.machinery.setMachineVariant(payload as 'crawler_excavator' | 'backhoe_loader');
      } else if (action === 'enter_machine') {
        this.gateTestOpenTimer = 6.5;
        this.machinery.placeForPhase9(this.terrain, true);
        this.audio.playMachineryEvent('reverse', 10);
        const lucia = this.avatars.npcs.get('lucia');
        if (lucia) lucia.animState = 'signal_go';
        this.playCinematicEvent(
          'FASE 09 · ENTRADA DE MAQUINARIA PESADA',
          'Excavadora Caterpillar 336 y camión volquete 6×4 acceden guiados por la señalista Lucía',
          new THREE.Vector3(-29.5, 4.2, 14.5),
          new THREE.Vector3(-19.5, 4.6, -4.5),
          new THREE.Vector3(-22.0, 1.8, 5.5),
          new THREE.Vector3(-11.5, 1.8, 1.5),
          5.0,
          44
        );
      } else if (action === 'swing_test') {
        if (this.machinery.stage === 'idle') this.machinery.startSwingTest();
      } else if (action === 'start_excavating') {
        this.machinery.startExcavatingSector(payload as SectorId, this.terrain);
      } else if (action === 'machine_stop') {
        this.machinery.stopImmediately();
      } else if (action === 'park_machine') {
        this.machinery.parkForHandover(this.terrain);
      } else if (action === 'start_rain') {
        this.env.setRainy(true);
        this.terrain.setRainWetness(true);
        this.terrain.setGroundwaterLevel(true, -1.62);
        this.audio.setRainAudio(true);
        this.machinery.setLowLightMode(true);
        document.body.classList.add('weather-rain');
      } else if (action === 'toggle_rain_pump') {
        this.env.setRainy(false);
        this.terrain.setRainWetness(false);
        this.terrain.setGroundwaterLevel(false);
        this.audio.setRainAudio(false);
        this.machinery.setLowLightMode(this.sim.flags.timeOfDay === 'dusk' || this.sim.flags.timeOfDay === 'golden_hour');
        document.body.classList.remove('weather-rain');
      } else if (action === 'start_traffic_incident') {
        this.env.trafficBlockCar.visible = true;
      } else if (action === 'clear_traffic_incident') {
        this.env.trafficBlockCar.visible = false;
      } else if (action === 'run_final_survey') {
        this.sim.lastControlPoints = this.terrain.readControlPoints();
        this.sim.flags.finalSurveyDone = true;
        const fails = this.sim.lastControlPoints.filter((p) => !p.compliant);
        this.sim.addEvidence(
          'Levantamiento topográfico de control (P1–P8)',
          'topografia',
          'Iván (Topógrafo)',
          fails.length
            ? `Detectada desviación de cota en ${fails.map((p) => `${p.id} (${p.deviationM.toFixed(2)} m)`).join(', ')}. Se solicita repaso.`
            : 'Los 8 puntos P1–P8 cumplen la tolerancia de cota del escenario (±0,14 m).',
          'CTE DB-SE-C'
        );
        this.hud.showBanner(
          fails.length ? 'Desviación topográfica detectada en P6' : 'Cotas P1–P8 conformes',
          fails.length
            ? 'Habla con Diego para autorizar el repaso puntual en el Sector B antes de firmar entrega.'
            : 'Todas las cotas cumplen tolerancia. Habla con Diego para firmar el acta final.',
          fails.length ? 'warn' : 'ok'
        );
        this.sim.emitChange();
      } else if (action === 'execute_trim_pass') {
        this.sim.flags.trimPassRequested = true;
        // Repaso real del cazo sobre el punto P6 (11.0, 8.5) del Sector B + conciliación exacta del sobrante!
        const prevExc = this.sim.metrics.excavatedTotalM3;
        const extraM3 = this.terrain.digBucketAt(11.0, 8.5, 3.2, 0.55, 'B', false);
        this.sim.sectors.B.needsTrimPass = false;
        this.sim.flags.trimPassCompleted = true;
        this.syncTerrainVolumes();
        const deltaM3 = Math.max(extraM3, this.sim.metrics.excavatedTotalM3 - prevExc);
        if (deltaM3 > 0.05) {
          this.sim.reconcileResidualEarth('B', deltaM3);
        }
        this.sim.lastControlPoints = this.terrain.readControlPoints();
        this.sim.addEvidence(
          'Repaso puntual de fondo Sector B (P6) y re-medición',
          'topografia',
          'Joel / Iván',
          `Repaso ejecutado (${deltaM3.toFixed(1)} m³ ajustados y conciliados con Marta). Nueva lectura P1–P8 100% conforme.`,
          'CTE DB-SE-C · RD 105/2008'
        );
        this.hud.showBanner('Repaso completado y conciliado', 'P6 en cota exacta y tierras cuadradas. Ya puedes firmar con Diego.', 'ok');
        this.sim.emitChange();
      } else if (action === 'reconcile_residual_earth') {
        this.syncTerrainVolumes();
        const reconciled = this.sim.metrics.disposedM3 + this.sim.metrics.stockpiledM3;
        const residual = Math.max(0, Math.round((this.sim.metrics.excavatedTotalM3 - reconciled) * 10) / 10);
        this.machinery.truckLoadM3 = 0;
        this.sim.reconcileResidualEarth('C', residual);
        this.hud.showBanner('Tierras conciliadas (0,0 m³)', `Justificantes cerrados con Marta por ${residual.toFixed(1)} m³ remanentes.`, 'ok');
        this.sim.emitChange();
      } else if (action === 'sign_final_handover') {
        this.sim.flags.handoverSigned = true;
        this.sim.sectors.A.status = 'aceptado';
        this.sim.sectors.B.status = 'aceptado';
        this.sim.sectors.C.status = 'aceptado';
        this.sim.completedMilestones.add('M4_EXCAVACION');
        this.sim.addEvidence(
          'ACTA FINAL: Excavación aceptada para cimentación',
          'acta',
          'Diego / Clara / Eva / Jefe de Obra',
          'Excavación del Centro de Salud de Peñíscola entregada conforme con protecciones, cotas P1–P8 y justificantes RCD cuadrados.',
          'RD 1627/1997 · CTE DB-SE-C · RD 105/2008'
        );
        // Capturar la fotografía técnica final ANTES de guardar el Hito 4 para que persista al recargar!
        this.captureTechnicalPhoto('Acta final: Excavación aceptada para cimentación', 'Hito 4 · CTE DB-SE-C');
        this.sim.saveMilestone(
          'M4_EXCAVACION',
          'Hito 4 · Excavación aceptada',
          { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
          this.playerYaw,
          this.terrain.exportHeights()
        );
        this.camCtrl.clearSpecialMode();
        this.playCinematicEvent(
          'HITO 4 · OBRA ENTREGADA EN PEÑÍSCOLA',
          'Excavación del Centro de Salud aceptada para cimentación · Panorámica final de emplazamiento',
          new THREE.Vector3(-27.0, 23.0, 23.0),
          new THREE.Vector3(19.0, 26.0, -18.0),
          new THREE.Vector3(-2.0, 0.0, 1.0),
          new THREE.Vector3(-4.0, 0.0, 0.0),
          7.5,
          46
        );
        this.sim.emitChange();
      }
    };

    // Callbacks de la maquinaria real excavando el terreno
    this.machinery.onMachinePositioned = () => {
      this.sim.flags.machinePositioned = true;
      this.sim.flags.truckInWaitArea = true;
      this.sim.pushRadio('MANIOBRA-CH2', 'Lucía', 'Señalista', 'Excavadora posicionada y camión en espera. Ya podemos comprobar el giro.');
      this.sim.emitChange();
    };

    this.machinery.onSwingTestComplete = () => {
      this.sim.flags.swingTestDone = true;
      this.sim.addEvidence('Prueba de figura de giro en vacío', 'prueba', 'Joel / Lucía', 'Envolvente despejada y contacto estable comprobado antes de excavar.', 'RD 1215/1997');
      this.sim.emitChange();
    };

    this.machinery.onBucketDug = (sector, vol, _pos) => {
      this.machineShake = 0.032;
      this.syncTerrainVolumes();
      this.sim.metrics.truckLoadedM3 = Math.round((this.machinery.truckLoadM3 + vol) * 10) / 10;
      // Disparar incidencia programada en Sector A cuando alcance ~35 m³ excavados!
      if (sector === 'A' && !this.sim.flags.serviceIncidentTriggered && this.sim.sectors.A.excavatedM3 >= 34) {
        this.sim.triggerServiceIncidentInA();
      }
    };

    this.machinery.onTruckDumped = (_sec, _added, total) => {
      this.sim.metrics.truckLoadedM3 = total;
      this.renderHudNow();
    };

    this.machinery.onTruckFull = (sector, loadedM3) => {
      this.sim.recordEarthTrip(sector, loadedM3);
    };

    this.machinery.onSectorCompleted = (sector) => {
      this.sim.sectors[sector].status = 'excavado';
      this.sim.flags.excavationRunning = false;
      this.sim.flags.activeExcavationSector = null;
      this.syncTerrainVolumes();
      this.sim.pushRadio(
        'MANIOBRA-CH2',
        'Joel',
        'Maquinista',
        `Sector ${sector} completado hasta cota de excavación (${this.sim.sectors[sector].excavatedM3.toFixed(1)} m³). Espero siguiente orden por radio (R).`
      );
      this.hud.showBanner(`Sector ${sector} completado`, 'Ordena el siguiente sector pendiente por Radio (R) o pasa a entrega.', 'ok');
      this.sim.emitChange();
    };

    this.machinery.onSoundEvent = (evt) => {
      const dist = this.playerPos.distanceTo(this.machinery.excavatorRoot.position);
      this.audio.playMachineryEvent(evt, dist);
    };

    // Callbacks UI
    this.hud.onRadioOrder = (cmd) => {
      this.audio.unlock();
      this.sim.issueRadioCommand(cmd);
      this.renderHudNow();
    };
    this.hud.onOpenTablet = () => this.toggleTablet();
    this.hud.onTakePhoto = () => this.triggerManualPhoto();
    this.hud.onToggleOverview = () => this.camCtrl.toggleOverview();
    this.hud.onSelectTool = (tool) => this.selectFieldTool(tool);
    this.hud.onTogglePause = () => this.togglePause();

    this.tabletUI.onLayersChanged = (layers) => {
      this.siteObjects.setFutureCraneVisible(layers.futureCrane35m);
      this.siteObjects.setBuriedOverlayVisible(layers.buriedServices);
    };
    this.tabletUI.onLoadSave = (snap) => this.loadFromSnapshot(snap);
    this.tabletUI.onPracticeJump = (stage) => this.handlePracticeJump(stage);
    this.tabletUI.onSettingsChanged = (s) => {
      this.settings = s;
      this.camCtrl.sensitivity = s.mouseSensitivity;
      this.camCtrl.reducedMotion = s.reducedMotion;
      this.hud.subtitlesEnabled = s.subtitles;
      this.audio.volumes = {
        master: s.masterVolume,
        ambient: s.ambientVolume,
        sfx: s.sfxVolume,
        radio: s.radioVolume,
      };
      this.audio.applyVolumes();
    };
  }

  private syncTerrainVolumes(): void {
    let total = 0;
    for (const id of ['A', 'B', 'C'] as const) {
      const r = this.terrain.computeSectorVolumeM3(id);
      this.sim.sectors[id].excavatedM3 = r.excavatedM3;
      this.sim.sectors[id].currentAvgDepthM = r.avgDepthM;
      total += r.excavatedM3;
    }
    this.sim.metrics.excavatedTotalM3 = Math.round(total * 10) / 10;
    this.terrain.updateSpoilMound(this.sim.metrics.excavatedTotalM3);
  }

  private selectFieldTool(tool: ActiveFieldTool): void {
    this.audio.unlock();
    if (tool === 'plans') {
      this.activeTool = 'plans';
      this.avatars.player.setActiveTool('plans');
      if (!this.tabletUI.isOpen) this.toggleTablet();
      this.renderHudNow();
      return;
    }
    if (tool === 'camera') {
      this.activeTool = 'camera';
      this.avatars.player.setActiveTool('camera');
      this.triggerManualPhoto();
      this.renderHudNow();
      return;
    }
    if (tool === 'radio') {
      const opening = !this.hud.isRadioOpen();
      this.hud.toggleRadioMenu(opening);
      this.activeTool = opening ? 'radio' : 'none';
      this.avatars.player.setActiveTool(this.activeTool);
      this.avatars.player.animState = opening ? 'radio' : 'idle';
      this.renderHudNow();
      return;
    }
    if (tool === 'tablet') {
      if (this.activeTool === 'tablet') {
        this.toggleTablet();
      } else {
        this.activeTool = 'tablet';
        this.avatars.player.setActiveTool('tablet');
        this.hud.showBanner('📱 Tableta de obra equipada', 'Pulsa 2 de nuevo o Tab para abrir los planos y el expediente del TFG.', 'info');
      }
      this.renderHudNow();
      return;
    }
    if (tool === 'tape') {
      this.activeTool = this.activeTool === 'tape' ? 'none' : 'tape';
      this.tapeOrigin = this.activeTool === 'tape' ? this.playerPos.clone() : null;
      this.avatars.player.setActiveTool(this.activeTool);
      this.renderHudNow();
      return;
    }
    // Mira láser (toggle)
    this.activeTool = this.activeTool === tool ? 'none' : tool;
    this.avatars.player.setActiveTool(this.activeTool);
    this.renderHudNow();
  }

  private computeLiveToolReadout(): LiveToolReadout {
    const out: LiveToolReadout = { activeTool: this.activeTool };
    if (this.activeTool === 'laser') {
      const dist = 4.2;
      const tx = this.playerPos.x + Math.sin(this.playerYaw) * dist;
      const tz = this.playerPos.z + Math.cos(this.playerYaw) * dist;
      out.laserElevationM = this.terrain.getHeightAt(tx, tz);
      out.laserDistanceM = dist;
      out.laserSector = tx < -21 ? "C/ Ullal d'Estany" : tz < -16 ? 'C/ Río' : 'Parcela Centro de Salud';
    } else if (this.activeTool === 'tape' && this.tapeOrigin) {
      out.tapeDistanceM = Math.hypot(this.playerPos.x - this.tapeOrigin.x, this.playerPos.z - this.tapeOrigin.z);
    }
    return out;
  }

  private syncWorldWithSim(): void {
    const f = this.sim.flags;
    const gateOpen =
      this.gateTestOpenTimer > 0 ||
      f.craneTruckDelivering ||
      (this.sim.phase >= 9 && f.machineEnteredSite && !f.machineParkedForHandover);

    this.siteObjects.syncWithFlags(f, gateOpen);
    const pad = ACCESS_POINTS.safeObservationPad;
    this.siteObjects.observationArea.visible = this.sim.phase >= 9 && !f.machineParkedForHandover;
    this.siteObjects.observationArea.position.y = this.terrain.getHeightAt(pad.x, pad.z);
    this.terrain.syncScatterVisibility(f.cabinsDelivered, f.perimeterClosed);
    this.terrain.setRainWetness(f.rainIncidentActive);
    this.env.setTimeOfDay(f.timeOfDay);
    this.env.setRainy(f.rainIncidentActive);
    this.audio.setRainAudio(f.rainIncidentActive);
    this.machinery.setLowLightMode(f.timeOfDay === 'dusk' || f.timeOfDay === 'golden_hour' || f.rainIncidentActive);
    document.body.classList.toggle('weather-rain', f.rainIncidentActive);
    document.body.classList.toggle('time-dusk', f.timeOfDay === 'dusk');

    // Disparar eventos y cinemáticas vivas en 3D ante transiciones reales de obra!
    if (!this.suppressCinematics) {
      // 1) FASE 02: Llegada del camión de suministro y montaje físico del primer tramo por Bea y Álex!
      if (f.firstFencePlaced && !this.prevEventFlags.firstFencePlaced) {
        this.machinery.startSupplyFencesArrival();
        this.siteObjects.triggerFenceReveal();
        const bea = this.avatars.npcs.get('bea');
        const alex = this.avatars.npcs.get('alex');
        bea?.walkToPoints([{ x: 3.8, z: -18.5 }, { x: 8.8, z: -13.5 }], 1.75, () => {
          if (bea) bea.animState = 'work';
        });
        alex?.walkToPoints([{ x: 6.2, z: -16.2 }, { x: 11.4, z: -11.0 }], 1.85, () => {
          if (alex) alex.animState = 'work';
        });
        this.playCinematicEvent(
          'FASE 02 · IMPLANTACIÓN DEL PRIMER TRAMO',
          'Llega camión de suministro por C/ Ullal mientras Bea y Álex montan bases y vallas en C/ Río',
          new THREE.Vector3(14.5, 4.0, -23.5),
          new THREE.Vector3(2.5, 3.6, -24.5),
          new THREE.Vector3(8.5, 1.2, -14.5),
          new THREE.Vector3(5.5, 1.2, -16.8),
          5.2,
          42,
          () => this.machinery.setCraneTruckDeliveryActive(false)
        );
      }

      // 2) FASE 03: Retirada física de la furgoneta Sprinter mal aparcada calle abajo!
      const vanNowResolved = f.vanConflictResolved !== 'none';
      if (vanNowResolved && !this.prevEventFlags.vanResolved && this.env.blockingVan.visible) {
        this.env.triggerBlockingVanDriveAway();
        this.playCinematicEvent(
          'FASE 03 · DESPEJE DEL ACCESO RODADO',
          'La furgoneta arranca y despeja el barrido del portón en Calle Ullal d’Estany',
          new THREE.Vector3(-19.5, 2.8, 12.5),
          new THREE.Vector3(-23.5, 3.4, -2.5),
          new THREE.Vector3(-25.0, 1.4, 6.0),
          new THREE.Vector3(-27.0, 1.4, -14.0),
          4.2,
          42
        );
      }

      // 3) FASE 05: Sara ajusta el proyector LED al atardecer para eliminar deslumbramiento
      if (f.floodlightFixed && !this.prevEventFlags.floodlightFixed) {
        const sara = this.avatars.npcs.get('sara');
        sara?.walkToPoints([{ x: -16.2, z: -8.6 }], 1.6, () => {
          if (sara) sara.animState = 'work';
        });
      }

      // 4) FASE 06: Álex y Bea retiran físicamente el palé que bloqueaba la ruta de evacuación
      if (f.palletRelocated && !this.prevEventFlags.palletRelocated) {
        const alex = this.avatars.npcs.get('alex');
        const bea = this.avatars.npcs.get('bea');
        alex?.walkToPoints(
          [{ x: ACCESS_POINTS.blockingPalletPos.x, z: ACCESS_POINTS.blockingPalletPos.z }, { x: 14.5, z: 4.5 }],
          1.95
        );
        bea?.walkToPoints(
          [{ x: ACCESS_POINTS.blockingPalletPos.x + 1.2, z: ACCESS_POINTS.blockingPalletPos.z }, { x: 15.8, z: 5.2 }],
          1.9
        );
      }

      // 5) FASE 06: Simulacro de evacuación — toda la cuadrilla acude al Punto de Reunión!
      if (f.musterDrillDone && !this.prevEventFlags.musterDrillDone) {
        const mp = ACCESS_POINTS.musterPoint;
        const crewOffsets: Array<[string, number, number]> = [
          ['nuria', -1.2, 0.8],
          ['eva', 1.2, 0.6],
          ['bea', -0.4, 1.8],
          ['alex', 0.8, 1.9],
          ['sara', -1.6, -0.6],
        ];
        for (const [id, ox, oz] of crewOffsets) {
          this.avatars.npcs.get(id)?.walkToPoints([{ x: mp.x + ox, z: mp.z + oz }], 2.2);
        }
        this.playCinematicEvent(
          'FASE 06 · SIMULACRO DE EVACUACIÓN',
          'La cuadrilla se reúne físicamente en el Punto de Reunión para conteo y verificación radio',
          new THREE.Vector3(-11.0, 3.8, -1.5),
          new THREE.Vector3(-13.2, 3.2, -9.8),
          new THREE.Vector3(mp.x, 1.4, mp.z),
          new THREE.Vector3(mp.x, 1.3, mp.z),
          4.5,
          42
        );
      }
    }
    this.snapshotPrevFlags();

    // Mostrar furgoneta bloqueante solo si está activa o en plena animación de salida
    if (!this.env.blockingVanDrivingAway) {
      this.env.blockingVan.visible = f.vanBlockingSweep && f.vanConflictResolved === 'none';
      if (this.env.blockingVan.visible) {
        this.env.blockingVan.position.set(ACCESS_POINTS.blockingVanPos.x, 0.007, ACCESS_POINTS.blockingVanPos.z);
        this.env.blockingVan.rotation.y = Math.PI;
      }
    }

    // Visibilidad de personajes según la fase actual
    for (const cfg of CAST_CONFIGS) {
      if (cfg.id === 'player') continue;
      const npc = this.avatars.npcs.get(cfg.id);
      if (npc) {
        npc.visible = this.sim.phase >= cfg.visibleFromPhase;
        // Joel se sube a la cabina al entrar la máquina (ocultamos su avatar a pie)
        if (cfg.id === 'joel' && f.machineEnteredSite && !f.machineParkedForHandover) {
          npc.visible = false;
        }
        // Animación de Lucía según estado de maniobra
        if (cfg.id === 'lucia' && this.sim.phase >= 9) {
          npc.animState = f.excavationRunning || f.radioCommand === 'clear' ? 'signal_go' : 'signal_stop';
        }
      }
    }

    // Mostrar cuadrilla fotogramétrica de apoyo (constructionworkerduo3dmodel.glb) desde Fase 04
    this.avatars.duoCrewGroup.visible = f.cabinsDelivered;

    this.updateMachineSweep();
  }

  private triggerManualPhoto(): void {
    const f = this.sim.flags;
    if (this.sim.phase === 2 && f.perimeterClosed && !f.firstPhotoTaken) {
      f.firstPhotoTaken = true;
      this.captureTechnicalPhoto('1ª Fotografía técnica: cierre perimetral y cartel', 'TFG pp. 803, 808 · RD 485/1997');
      this.sim.emitChange();
      return;
    }
    if (this.sim.phase === 6 && f.musterDrillDone && !f.roundPhotosDone) {
      f.roundPhotosDone = true;
      this.captureTechnicalPhoto('Fotografía técnica: rutas peatonales y portón', 'TFG p. 813 · RD 1627/1997');
      this.sim.emitChange();
      return;
    }
    this.captureTechnicalPhoto(`Registro fotográfico · Fase ${this.sim.getPhaseMeta().code}`, this.sim.getPhaseMeta().normRefs.join(' · '));
  }

  private captureTechnicalPhoto(title: string, normRef: string): void {
    this.audio.playCameraShutter();
    const flash = document.getElementById('photo-flash');
    if (flash) {
      flash.classList.add('flash');
      setTimeout(() => flash.classList.remove('flash'), 260);
    }
    // Captura real reducida del canvas 3D (renderizamos justo antes para no necesitar preserveDrawingBuffer: true!)
    let dataUrl: string | undefined;
    try {
      this.renderer.render(this.scene, this.camera);
      const tmp = document.createElement('canvas');
      tmp.width = 480;
      tmp.height = 270;
      const ctx = tmp.getContext('2d')!;
      ctx.drawImage(this.canvas, 0, 0, 480, 270);
      dataUrl = tmp.toDataURL('image/jpeg', 0.78);
    } catch {
      dataUrl = undefined;
    }
    this.sim.addEvidence(title, 'foto', 'Jefe de Obra', `Capturada en obra a las ${this.sim.formatClock()} desde (${this.playerPos.x.toFixed(1)}, ${this.playerPos.z.toFixed(1)}).`, normRef, dataUrl);
    this.hud.showBanner('📷 Fotografía técnica registrada', `${title} archivada en la Tableta (Tab).`, 'ok');
  }

  private toggleTablet(): void {
    if (this.sim.activeDialogue) return;
    if (this.tabletUI.isOpen) {
      this.tabletUI.close();
      this.avatars.player.animState = 'idle';
    } else {
      this.input.releasePointerLock();
      this.hud.toggleRadioMenu(false);
      this.avatars.player.animState = 'tablet';
      this.tabletUI.open(this.sim, this.terrain, this.playerPos, this.settings);
    }
  }

  private togglePause(): void {
    if (this.tabletUI.isOpen) {
      this.tabletUI.close();
      return;
    }
    if (this.sim.activeDialogue) {
      this.sim.closeDialogue();
      return;
    }
    if (this.hud.isRadioOpen()) {
      this.hud.toggleRadioMenu(false);
      this.renderHudNow();
      return;
    }
    this.paused = !this.paused;
    if (this.paused) {
      this.input.releasePointerLock();
      this.pauseRoot.classList.add('open');
      this.pauseRoot.innerHTML = `
        <div class="pause-card p5-modal">
          <h2>OBRA EN PAUSA</h2>
          <p>Centro de Salud de Peñíscola · Fase ${this.sim.getPhaseMeta().code}</p>
          <div class="pause-actions">
            <button id="p-resume" class="p5-cta-primary"><span class="cta-index">01</span><span class="cta-label">REANUDAR EN CAMPO</span><span class="cta-arrow">▸</span></button>
            <button id="p-tablet" class="p5-cta-secondary"><span class="cta-index">02</span><span class="cta-label">TABLETA, PLANOS E HITOS (TAB)</span><span class="cta-arrow">▸</span></button>
            <button id="p-restart" class="p5-cta-secondary"><span class="cta-index">03</span><span class="cta-label">REINICIAR DESDE FASE 00</span><span class="cta-arrow">▸</span></button>
          </div>
          <div class="controls-strip">
            <span><kbd>WASD</kbd> Caminar</span><span><kbd>Shift</kbd> Paso rápido</span>
            <span><kbd>Q</kbd> Cambiar hombro</span><span><kbd>E</kbd> Interactuar</span>
            <span><kbd>R</kbd> Radio</span><span><kbd>Tab</kbd> Tableta</span>
            <span><kbd>F</kbd> Foto</span><span><kbd>V</kbd> Vista general</span>
          </div>
        </div>
      `;
      this.pauseRoot.querySelector('#p-resume')?.addEventListener('click', () => this.togglePause());
      this.pauseRoot.querySelector('#p-tablet')?.addEventListener('click', () => {
        this.togglePause();
        this.toggleTablet();
      });
      this.pauseRoot.querySelector('#p-restart')?.addEventListener('click', () => {
        this.togglePause();
        this.machinery.reset();
        this.sim.startNewGame(this.sim.mode, this.sim.seed);
        this.terrain.importHeights(Array.from(this.terrain.initialHeights));
        this.resetPlayerToSpawn();
        this.syncWorldWithSim();
      });
    } else {
      this.pauseRoot.classList.remove('open');
      this.pauseRoot.innerHTML = '';
    }
  }

  private getCurrentStreetLabel(): string {
    const x = this.playerPos.x;
    const z = this.playerPos.z;
    if (x < -21.5) return 'CALLE ULLAL D’ESTANY';
    if (x - z > 20 && z < 8) return 'CALLE RÍO';
    if (z < -17) return 'ACCESO PERSONAL · C/ RÍO';
    if (Math.hypot(x - ACCESS_POINTS.musterPoint.x, z - ACCESS_POINTS.musterPoint.z) < 4.5) return 'PUNTO DE REUNIÓN';
    if (x > 13 && z > -5) return 'ZONA DE ACOPIOS Y RCD';
    return 'INTERIOR DEL SOLAR · PEÑÍSCOLA';
  }

  private renderHudNow(): void {
    this.hud.render(
      this.sim,
      this.playerPos,
      this.nearestInteractable,
      this.camCtrl.mode,
      this.getCurrentStreetLabel(),
      this.computeLiveToolReadout()
    );
  }

  private projectWorldPoint(wx: number, wy: number, wz: number): { x: number; y: number; visible: boolean } {
    this.projVec.set(wx, wy, wz).project(this.camera);
    const inFront = this.projVec.z >= -1 && this.projVec.z <= 1;
    const x = (this.projVec.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-this.projVec.y * 0.5 + 0.5) * window.innerHeight;
    const onScreen = inFront && x > 24 && x < window.innerWidth - 24 && y > 24 && y < window.innerHeight - 24;
    return { x, y, visible: onScreen };
  }

  private updateHudFrame60fps(elapsed: number, frameDt: number): void {
    const hideOverlays = this.paused || this.tabletUI.isOpen || !!this.sim.activeDialogue || this.camCtrl.isCinematicActive();

    this.minimapRefreshTimer += frameDt;
    const redrawMinimap = this.minimapRefreshTimer >= 0.055;
    if (redrawMinimap) this.minimapRefreshTimer = 0;

    const npcDots: Array<{ x: number; z: number; isPrimary?: boolean }> = [];
    const wp = this.sim.getPrimaryWaypoint();
    if (redrawMinimap && !hideOverlays) {
      for (const npc of this.avatars.npcs.values()) {
        if (!npc.visible) continue;
        const isPrimary = wp ? Math.hypot(npc.root.position.x - wp.pos.x, npc.root.position.z - wp.pos.z) < 2.5 : false;
        npcDots.push({ x: npc.root.position.x, z: npc.root.position.z, isPrimary });
      }
    }

    // Proyectar marcador flotante `[E] Hablar` / `[E] Inspeccionar` + estado vivo de tarea del operario!
    let interactMarker: ProjectedWorldMarker | null = null;
    if (this.nearestInteractable && !hideOverlays) {
      const it = this.nearestInteractable;
      const wy = this.terrain.getHeightAt(it.x, it.z) + (it.kind === 'npc' ? 2.18 : 1.45);
      const p = this.projectWorldPoint(it.x, wy, it.z);
      if (p.visible) {
        const shortVerb = it.kind === 'npc' ? `Hablar · ${it.label.replace(/^Hablar con\s+/i, '')}` : it.label;
        const liveSub = it.npcId ? this.avatars.getAgentStatus(it.npcId) : undefined;
        interactMarker = { x: p.x, y: p.y, visible: true, label: shortVerb, sublabel: liveSub, kind: 'interact' };
      }
    }

    // Proyectar diamante azul `?` de misión sobre el objetivo principal (visible incluso durante diálogo OTS como Ref Image 2!)
    let missionMarker: ProjectedWorldMarker | null = null;
    if (wp && !this.sim.flags.handoverSigned && !this.paused && !this.tabletUI.isOpen && !this.camCtrl.isCinematicActive()) {
      const wy = this.terrain.getHeightAt(wp.pos.x, wp.pos.z) + 2.28;
      const p = this.projectWorldPoint(wp.pos.x, wy, wp.pos.z);
      if (p.visible) {
        missionMarker = { x: p.x, y: p.y, visible: true, label: '?', kind: 'mission' };
      }
    }

    this.hud.updateLiveFrame(
      this.sim,
      this.playerPos.x,
      this.playerPos.z,
      this.playerYaw,
      this.camCtrl.yaw,
      npcDots,
      elapsed,
      interactMarker,
      missionMarker,
      hideOverlays,
      redrawMinimap
    );
  }

  private bindWindowEvents(): void {
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });

    // Navegación completa por teclado en Diálogos (W/S, ↑/↓, E/Enter/Espacio para confirmar, 1-5 atajos)
    // y salto de cinemática con Espacio / Esc!
    window.addEventListener('keydown', (e) => {
      if (this.camCtrl.isCinematicActive()) {
        if (e.code === 'Space' || e.code === 'Escape') {
          e.preventDefault();
          this.skipActiveCinematic();
        }
        return;
      }
      if (!this.sim.activeDialogue) {
        if (e.repeat || this.paused || this.tabletUI.isOpen) return;
        // Atajos de Barra de Herramientas (1–6), Planos (P) y Ayuda (H)!
        if (e.key === '1') { this.selectFieldTool('laser'); return; }
        if (e.key === '2') { this.selectFieldTool('tablet'); return; }
        if (e.key === '3' || e.code === 'KeyP') { this.selectFieldTool('plans'); return; }
        if (e.key === '4') { this.selectFieldTool('camera'); return; }
        if (e.key === '5') { this.selectFieldTool('radio'); return; }
        if (e.key === '6') { this.selectFieldTool('tape'); return; }
        if (e.code === 'KeyH') {
          this.hud.toggleHelpModal();
          this.renderHudNow();
          return;
        }
        return;
      }
      if (e.repeat) return;

      if (e.code === 'KeyW' || e.code === 'ArrowUp' || e.code === 'KeyA' || e.code === 'ArrowLeft') {
        e.preventDefault();
        this.dialogueUI.moveSelection(-1);
        return;
      }
      if (e.code === 'KeyS' || e.code === 'ArrowDown' || e.code === 'KeyD' || e.code === 'ArrowRight') {
        e.preventDefault();
        this.dialogueUI.moveSelection(1);
        return;
      }
      if (e.code === 'KeyE' || e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        this.audio.unlock();
        this.dialogueUI.confirmSelected();
        return;
      }
      const idx = parseInt(e.key, 10) - 1;
      if (idx >= 0 && idx < this.sim.activeDialogue.choices.length) {
        this.audio.unlock();
        this.dialogueUI.selectNumber(idx);
      }
    });
  }

  private stepSimulation(dt: number, elapsed: number): void {
    const uiBlocking =
      this.paused || this.tabletUI.isOpen || !!this.sim.activeDialogue || this.camCtrl.isCinematicActive();
    this.input.uiBlocksGameplay = uiBlocking;
    const act = this.input.poll();

    if (act.pausePressed) {
      this.togglePause();
      return;
    }
    if (this.paused) return;

    if (act.tabletPressed) {
      this.toggleTablet();
      return;
    }

    if (!uiBlocking) {
      if (act.shoulderPressed) this.camCtrl.toggleShoulder();
      if (act.overviewPressed) this.camCtrl.toggleOverview();
      if (act.photoPressed) this.triggerManualPhoto();
      if (act.radioPressed) {
        this.audio.unlock();
        this.hud.toggleRadioMenu();
        this.avatars.player.animState = this.hud.isRadioOpen() ? 'radio' : 'idle';
        this.renderHudNow();
      }
      if (act.lookDeltaX !== 0 || act.lookDeltaY !== 0) {
        this.camCtrl.addLookDelta(act.lookDeltaX, act.lookDeltaY);
      }

      // 1. Movimiento natural con inercia del Jefe de Obra relativo a la cámara
      const forward = new THREE.Vector2(-Math.sin(this.camCtrl.yaw), -Math.cos(this.camCtrl.yaw));
      const right = new THREE.Vector2(Math.cos(this.camCtrl.yaw), -Math.sin(this.camCtrl.yaw));
      const wish = new THREE.Vector2(
        forward.x * act.moveForward + right.x * act.moveRight,
        forward.y * act.moveForward + right.y * act.moveRight
      );
      const maxSpeed = act.sprint ? 5.2 : 2.95;
      if (wish.lengthSq() > 0.001) {
        wish.normalize().multiplyScalar(maxSpeed);
      }
      // Aceleración/desaceleración orgánica
      const accel = wish.lengthSq() > 0.01 ? 10.5 : 13.0;
      this.playerVel.lerp(wish, Math.min(1, dt * accel));

      const speed = this.playerVel.length();
      if (speed > 0.08) {
        const prevYaw = this.playerYaw;
        const targetYaw = Math.atan2(this.playerVel.x, this.playerVel.y);
        let dYaw = targetYaw - this.playerYaw;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        this.playerYaw += dYaw * Math.min(1, dt * 11.5);
        this.avatars.player.turnRate = (this.playerYaw - prevYaw) / dt;
      } else {
        this.avatars.player.turnRate = 0;
      }

      // 2. Física Rapier3D paso fijo + contacto real con TerrainSystem
      const moved = this.physics.movePlayer(
        this.playerVel.x * dt,
        this.playerVel.y * dt,
        (x, z) => this.terrain.getHeightAt(x, z),
        true
      );
      this.playerPos.set(moved.x, moved.y, moved.z);
      this.avatars.player.root.position.copy(this.playerPos);
      this.avatars.player.yaw = this.playerYaw;
      this.avatars.player.speed = speed;
      if (!this.hud.isRadioOpen()) {
        this.avatars.player.animState = speed > 3.7 ? 'run' : speed > 0.2 ? 'walk' : 'idle';
      }

      const playerSurface: 'asphalt' | 'gravel' | 'dirt' | 'wet' = this.sim.flags.rainIncidentActive
        ? 'wet'
        : this.playerPos.x < -21.5 || this.playerPos.z < -19.5 || this.playerPos.z > 16.5
          ? 'asphalt'
          : this.sim.flags.gatesConfigured &&
              ((this.playerPos.z < -7.5 && this.playerPos.x < 6) || (this.playerPos.x < -12 && this.playerPos.z > 2 && this.playerPos.z < 12))
            ? 'gravel'
            : 'dirt';
      const stepped = this.audio.playFootstep(speed, dt, playerSurface);
      // Pequeña nube de polvo bajo las botas del Jefe de Obra al caminar sobre tierra/zahorra o salpicadura en lluvia!
      if (stepped && speed > 1.2 && playerSurface !== 'asphalt' && this.stepPuffs.length < 24) {
        const isWet = playerSurface === 'wet';
        const pMat = new THREE.MeshStandardMaterial({
          color: isWet ? '#a5c4dc' : playerSurface === 'gravel' ? '#b8b2a6' : '#b89670',
          roughness: isWet ? 0.25 : 0.96,
          transparent: true,
          opacity: isWet ? 0.55 : 0.42,
          depthWrite: false,
        });
        const puff = new THREE.Mesh(this.stepPuffGeo, pMat);
        puff.position.set(
          this.playerPos.x + (Math.random() - 0.5) * 0.26,
          this.playerPos.y + 0.08,
          this.playerPos.z + (Math.random() - 0.5) * 0.26
        );
        puff.scale.setScalar(isWet ? 0.65 : 0.95);
        this.scene.add(puff);
        this.stepPuffs.push({
          mesh: puff,
          vel: new THREE.Vector3((Math.random() - 0.5) * 0.5, isWet ? 0.85 : 0.45, (Math.random() - 0.5) * 0.5),
          life: 0,
          maxLife: isWet ? 0.36 : 0.55,
        });
      }

      // Comentarios breves contextuales de cuadrilla al caminar cerca de un operario trabajando (vida realista sin saturar!)
      this.ambientRemarkCooldown = Math.max(0, this.ambientRemarkCooldown - dt);
      if (this.ambientRemarkCooldown <= 0 && !this.sim.activeDialogue && this.hud.subtitlesEnabled) {
        for (const [npcId, av] of this.avatars.npcs.entries()) {
          if (!av.visible || npcId === this.lastRemarkNpcId) continue;
          const d = Math.hypot(av.root.position.x - this.playerPos.x, av.root.position.z - this.playerPos.z);
          if (d < 4.4) {
            const remark = this.avatars.getAmbientFieldRemark(npcId, this.sim);
            if (remark) {
              this.lastRemarkNpcId = npcId;
              this.ambientRemarkCooldown = 26;
              av.speakLine(remark);
              const meta = this.sim.getWorldInteractables().find((w) => w.npcId === npcId);
              const sender = meta ? meta.label.replace(/^Hablar con\s+/i, '') : npcId.toUpperCase();
              this.hud.showSubtitle({
                id: `amb_${Date.now()}`,
                channel: 'TERRENO',
                sender,
                role: 'Comentario de campo',
                text: remark,
                time: this.sim.formatClock(),
              });
              break;
            }
          }
        }
      }

      // 3. Detección física de invasión de envolvente de barrido de maquinaria (¡PARADA AUTOMÁTICA!)
      //    Jamás dispara falso positivo si el Jefe de Obra está dentro de la zona segura de observación!
      if (this.sweepAlertCooldown > 0) this.sweepAlertCooldown -= dt;
      const invaded = this.isInObservationArea()
        ? null
        : this.physics.checkSweepInvasion(this.playerPos.x, this.playerPos.z);
      if (invaded && this.sweepAlertCooldown <= 0) {
        this.sweepAlertCooldown = 4.0;
        this.sim.issueRadioCommand('stop');
        // Devolver al jugador suavemente a la franja segura de observación con explicación (como manda el guion!)
        const sx = ACCESS_POINTS.safeObservationPad.x;
        const sz = ACCESS_POINTS.safeObservationPad.z;
        const sy = this.terrain.getHeightAt(sx, sz);
        this.physics.teleportPlayer(sx, sy, sz);
        this.playerPos.set(sx, sy, sz);
        this.hud.showBanner(
          '⛔ PARADA POR INVASIÓN DE ENVOLVENTE',
          `Has entrado en «${invaded.label}». Joel detuvo el brazo y has regresado a la franja segura de observación.`,
          'error'
        );
      }

      // 4. Selección inteligente de interactuable: usa posición EN VIVO de NPCs patrullando + orientación de cámara + urgencia!
      const items = this.sim.getWorldInteractables();
      const camFwdX = -Math.sin(this.camCtrl.yaw);
      const camFwdZ = -Math.cos(this.camCtrl.yaw);
      let best: WorldInteractable | null = null;
      let bestScore = Infinity;
      for (const it of items) {
        let ix = it.x;
        let iz = it.z;
        if (it.npcId) {
          const liveNpc = this.avatars.npcs.get(it.npcId);
          if (liveNpc && liveNpc.visible) {
            ix = liveNpc.root.position.x;
            iz = liveNpc.root.position.z;
            it.x = ix;
            it.z = iz;
          }
        }
        const dx = ix - this.playerPos.x;
        const dz = iz - this.playerPos.z;
        const d = Math.hypot(dx, dz);
        if (d <= it.radius) {
          const dot = d > 0.05 ? (dx * camFwdX + dz * camFwdZ) / d : 1;
          const score = d - dot * 1.15 - (it.urgent ? 0.85 : 0);
          if (score < bestScore) {
            bestScore = score;
            best = it;
          }
        }
      }
      this.nearestInteractable = best;

      if (act.interactPressed && best) {
        this.audio.unlock();
        best.onInteract();
      }
    }

    // Reloj de obra y temporizador de prueba de portón
    this.sim.tickClock(dt, this.tabletUI.isOpen);
    if (this.gateTestOpenTimer > 0) {
      this.gateTestOpenTimer = Math.max(0, this.gateTestOpenTimer - dt);
      if (this.gateTestOpenTimer === 0) this.syncWorldWithSim();
    }

    // Actualizar animaciones del mundo 3D con contexto vivo de peligros y tráfico para NpcDirector
    const gateOpenNow =
      this.gateTestOpenTimer > 0 ||
      this.sim.flags.craneTruckDelivering ||
      (this.sim.phase >= 9 && this.sim.flags.machineEnteredSite && !this.sim.flags.machineParkedForHandover);
    this.env.update(dt, elapsed, this.sim.phase >= 9 && this.sim.flags.machineEnteredSite, this.playerPos);
    this.siteObjects.update(dt, elapsed);
    this.terrain.updateWaterAnim(elapsed);
    this.machinery.update(dt, elapsed, this.terrain, this.sim.sectors.B.needsTrimPass);

    // Actualizar motas de polvo / salpicaduras bajo las botas del jugador
    for (let i = this.stepPuffs.length - 1; i >= 0; i--) {
      const sp = this.stepPuffs[i];
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        this.scene.remove(sp.mesh);
        (sp.mesh.material as THREE.Material).dispose();
        this.stepPuffs.splice(i, 1);
        continue;
      }
      sp.mesh.position.addScaledVector(sp.vel, dt);
      sp.vel.y -= 1.2 * dt;
      sp.mesh.scale.addScalar(dt * 1.4);
      (sp.mesh.material as THREE.MeshStandardMaterial).opacity = Math.max(0, 0.42 * (1 - sp.life / sp.maxLife));
    }
    this.avatars.update(dt, elapsed, this.terrain, this.playerPos, this.sim, {
      playerPos: this.playerPos,
      activeDialogueNpcId: this.activeDialogueNpcId,
      gateOpen: gateOpenNow,
      truckPos: this.machinery.dumpTruckRoot.visible ? this.machinery.dumpTruckRoot.position : null,
      truckActive: this.machinery.dumpTruckRoot.visible && this.machinery.stage !== 'idle',
      excavatorPos: this.machinery.excavatorRoot.visible ? this.machinery.excavatorRoot.position : null,
      excavatorSweepRadius: this.machinery.stage === 'drive_in' || this.machinery.stage === 'relocate' ? 3.2 : 6.8,
      excavatorActive: this.machinery.excavatorRoot.visible && this.machinery.stage !== 'idle',
      trafficRedForVehicles: this.env.isTrafficRedForVehicles(),
    });

    this.updateMachineSweep();

    // Aro de orientación ultra-discreto: se oculta automáticamente al acercarse (< 5.5 m) para no romper el fotorrealismo!
    const wp = this.sim.getPrimaryWaypoint();
    if (wp && !this.sim.flags.handoverSigned) {
      const distWp = Math.hypot(wp.pos.x - this.playerPos.x, wp.pos.z - this.playerPos.z);
      this.waypointBeacon.visible = distWp > 5.5;
      const wy = this.terrain.getHeightAt(wp.pos.x, wp.pos.z);
      this.waypointBeacon.position.set(wp.pos.x, wy, wp.pos.z);
      const pulse = 1 + Math.sin(elapsed * 3.5) * 0.1;
      this.waypointBeacon.scale.set(pulse, 1, pulse);
    } else {
      this.waypointBeacon.visible = false;
    }

    // Cámara 3ª persona estilo GTA 6
    const inObsZone = this.sim.phase >= 9 && this.isInObservationArea();
    this.machineShake = Math.max(0, this.machineShake - dt * 0.08);
    this.camCtrl.update(
      dt,
      this.playerPos,
      this.playerVel.length(),
      inObsZone,
      this.collidableCameraObjects,
      (x, z) => this.terrain.getHeightAt(x, z),
      this.machineShake
    );

    // Refresco throttled del HUD (6 Hz para no re-renderizar DOM en cada frame)
    this.hudRefreshTimer += dt;
    if (this.hudRefreshTimer >= 0.16) {
      this.hudRefreshTimer = 0;
      this.renderHudNow();
    }
  }

  private isInObservationArea(): boolean {
    const pad = ACCESS_POINTS.safeObservationPad;
    return Math.hypot(this.playerPos.x - pad.x, this.playerPos.z - pad.z) <= pad.radius;
  }

  private updateMachineSweep(): void {
    const stage = this.machinery.stage;
    const travelling = stage === 'drive_in' || stage === 'relocate';
    const active = stage !== 'idle';
    const position = this.machinery.excavatorRoot.position;
    const radius = travelling ? 3.2 : 6.8;
    this.siteObjects.setSweepVisual(position.x, position.z, radius, active && !travelling);
    this.physics.setSweepZone(
      'excavator_sweep', position.x, position.z, radius, active,
      travelling ? 'Excavadora en desplazamiento' : 'Envolvente de giro de excavadora'
    );
  }

  private loop = (): void => {
    requestAnimationFrame(this.loop);
    const rawDt = this.clock.getDelta();
    const frameDt = Math.min(0.05, rawDt);
    const elapsed = this.clock.elapsedTime;

    // Medición ligera de FPS + Draw Calls + Triángulos en tiempo real (cero impacto CPU!)
    this.fpsFrames++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.5) {
      this.liveFps = Math.round(this.fpsFrames / this.fpsAccum);
      const info = this.renderer.info.render;
      (window as unknown as Record<string, unknown>).__LIVE_FPS__ = this.liveFps;
      (window as unknown as Record<string, unknown>).__PERF__ = {
        fps: this.liveFps,
        calls: info.calls,
        triangles: info.triangles,
      };
      const hudRoot = document.getElementById('hud-root');
      if (hudRoot) {
        hudRoot.setAttribute('data-fps', String(this.liveFps));
        hudRoot.setAttribute('data-calls', String(info.calls));
        hudRoot.setAttribute('data-tris', String(info.triangles));
      }
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    this.accumulator += frameDt;
    let steps = 0;
    while (this.accumulator >= this.fixedDt && steps < 3) {
      this.stepSimulation(this.fixedDt, elapsed);
      this.accumulator -= this.fixedDt;
      steps++;
    }
    if (steps === 3) this.accumulator = 0;

    this.updateHudFrame60fps(elapsed, frameDt);
    this.renderer.render(this.scene, this.camera);
  };
}
