import * as THREE from 'three';
import {
  ACCESS_POINTS,
  CABIN_SPECS,
  EXCAVATION_SECTORS,
  NW_EDGE_ANGLE,
  PEDESTRIAN_CORRIDOR,
  PEDESTRIAN_CORRIDOR_EAST,
  PEDESTRIAN_DETOUR_OUTSIDE,
  RIO_EDGE_ANGLE,
  SITE_POLYGON,
  TOPO_CONTROL_POINTS,
  VEHICLE_HAUL_TRACK,
} from '../simulation/SiteLayout';
import { SiteWorldFlags } from '../types/simulation';
import { PhysicsWorld } from '../engine/PhysicsWorld';
import { AssetLoader } from './AssetLoader';
import { MaterialLibrary } from './MaterialLibrary';

/**
 * Construye y sincroniza todos los elementos físicos de la obra en el mundo 3D:
 * cada decisión del jugador hace aparecer/mover físicamente vallas, carteles, portones,
 * casetas (cotas exactas lámina 808), instalaciones provisionales (lámina 807),
 * replanteo topográfico, barandillas de borde, bomba de achique y capa futura de grúa 35m.
 */
export class SiteObjectsFactory {
  public root = new THREE.Group();

  // Grupos controlados por estado de simulación
  public firstFenceGroup = new THREE.Group();
  public fullPerimeterGroup = new THREE.Group();
  public signWrongGroup = new THREE.Group();
  public signCorrectGroup = new THREE.Group();
  public vehicleGateGroup = new THREE.Group();
  public pedestrianGateGroup = new THREE.Group();
  public pedestrianDetourGroup = new THREE.Group();
  public interiorCorridorGroup = new THREE.Group();
  public cabinsGroup = new THREE.Group();
  public storageGroup = new THREE.Group();
  public blockingPalletGroup = new THREE.Group();
  public relocatedPalletGroup = new THREE.Group();
  public powerAndGroundGroup = new THREE.Group();
  public cableExposedGroup = new THREE.Group();
  public cableProtectedGroup = new THREE.Group();
  public waterSewerGroup = new THREE.Group();
  public floodlightGroup = new THREE.Group();
  public musterAndSafetyGroup = new THREE.Group();
  public surveyAndStakesGroup = new THREE.Group();
  public buriedOverlayGroup = new THREE.Group();
  public edgeGuardrailsGroup = new THREE.Group();
  public discoveredServiceGroup = new THREE.Group();
  public pumpGroup = new THREE.Group();
  public futureCraneGroup = new THREE.Group();
  public observationArea = new THREE.Group();
  public sweepEnvelopeVisual = new THREE.Group();
  public haulRutsGroup = new THREE.Group();
  public interactionBeacons = new Map<string, THREE.Group>();

  // Partes animables
  private gateLeafLeft!: THREE.Group;
  private gateLeafRight!: THREE.Group;
  private gateOpenTarget = 0; // 0 cerrado, 1 abierto
  private gateOpenCurrent = 0;
  private floodlightHead!: THREE.Group;
  private floodlightSpot!: THREE.SpotLight;
  private floodlightBeam!: THREE.Mesh;
  private floodlightGlareHalo!: THREE.Mesh;
  private beaconsAmber: THREE.Mesh[] = [];
  private cabinInteriorLights: THREE.PointLight[] = [];
  private cabinPorchGlowMats: THREE.SpriteMaterial[] = [];
  private cabinPorchLensMats: THREE.MeshStandardMaterial[] = [];
  private windsockSegments: THREE.Mesh[] = [];
  private surveyLaserPivot?: THREE.Group;
  private pumpWaterSplash?: THREE.Mesh;
  private dustMotes?: THREE.Points;
  private isRainyNow = false;

  private physics!: PhysicsWorld;
  private cabinCollisionAdded = false;
  private perimeterCollisionAdded = false;
  private blockingPalletCollisionAdded = false;
  private fenceRevealTimer = -1;
  private cabinDropTimer = -1;

  constructor() {
    this.root.name = 'SiteObjectsRoot';
  }

  public build(
    scene: THREE.Scene,
    materials: MaterialLibrary,
    assets: AssetLoader,
    physics: PhysicsWorld
  ): void {
    this.physics = physics;

    this.buildFirstFenceAndSigns(materials);
    this.buildFullPerimeterAndGates(materials, assets);
    this.buildPedestrianDetourAndCorridor(materials, assets);
    this.buildCabinsAndMuster(materials, assets);
    this.buildStorageAndPallets(materials, assets);
    this.buildUtilitiesPowerWaterLights(materials, assets);
    this.buildSurveyAndBuriedServices(materials, assets);
    this.buildEdgeGuardrailsAndRampAccess(materials, assets);
    this.buildDiscoveredServiceAndPump(materials);
    this.buildFutureCraneLayer(assets);
    this.buildObservationArea(materials, assets);
    this.buildSweepEnvelopeVisual();
    this.buildHaulLaneRutsAndDustMotes(materials);

    const groups = [
      this.firstFenceGroup,
      this.fullPerimeterGroup,
      this.signWrongGroup,
      this.signCorrectGroup,
      this.vehicleGateGroup,
      this.pedestrianGateGroup,
      this.pedestrianDetourGroup,
      this.interiorCorridorGroup,
      this.cabinsGroup,
      this.storageGroup,
      this.blockingPalletGroup,
      this.relocatedPalletGroup,
      this.powerAndGroundGroup,
      this.cableExposedGroup,
      this.cableProtectedGroup,
      this.waterSewerGroup,
      this.floodlightGroup,
      this.musterAndSafetyGroup,
      this.surveyAndStakesGroup,
      this.buriedOverlayGroup,
      this.edgeGuardrailsGroup,
      this.discoveredServiceGroup,
      this.pumpGroup,
      this.futureCraneGroup,
      this.observationArea,
      this.sweepEnvelopeVisual,
      this.haulRutsGroup,
    ];
    for (const g of groups) {
      g.visible = false;
      this.root.add(g);
    }

    scene.add(this.root);
    this.optimizeSiteStaticShadows();
  }

  /** Optimiza draw calls de sombra sin sacrificar calidad: evita sombras en planos de carteles, calcas rasantes y pequeños pies */
  private optimizeSiteStaticShadows(): void {
    const groupsNoShadow = [this.haulRutsGroup, this.buriedOverlayGroup, this.sweepEnvelopeVisual];
    for (const g of groupsNoShadow) {
      g.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = false;
      });
    }
  }

  /**
   * Crea un panel modular de valla de malla electrosoldada (3.5m × 2.0m) con 2 bases de hormigón y abrazaderas
   */
  private createFencePanel(materials: MaterialLibrary, width = 3.5, height = 2.0): THREE.Group {
    const g = new THREE.Group();
    const galv = materials.getGalvanizedSteel();
    const conc = materials.getConcrete();
    const meshMat = materials.getFenceMeshMaterial();
    const capMat = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.7 });

    // Dos bases lastradas de hormigón apoyadas en Y=0
    for (const sx of [-width / 2 + 0.08, width / 2 - 0.08]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.62), conc);
      base.position.set(sx, 0.08, 0);
      base.castShadow = true;
      base.receiveShadow = true;
      g.add(base);

      // Poste vertical galvanizado encajado en la base
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, height, 8), galv);
      post.position.set(sx, height / 2 + 0.08, 0);
      post.castShadow = true;
      g.add(post);

      // Capuchón negro superior
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.029, 0.04, 8), capMat);
      cap.position.set(sx, height + 0.09, 0);
      g.add(cap);

      // Abrazaderas de unión metálicas
      for (const cy of [0.45, height - 0.25]) {
        const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.07), galv);
        clamp.position.set(sx, cy, 0);
        g.add(clamp);
      }
    }

    // Largueros horizontal superior e inferior
    const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, width - 0.12, 8), galv);
    topRail.rotation.z = Math.PI / 2;
    topRail.position.set(0, height - 0.02, 0);
    const botRail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, width - 0.12, 8), galv);
    botRail.rotation.z = Math.PI / 2;
    botRail.position.set(0, 0.22, 0);
    g.add(topRail, botRail);

    // Paño de malla electrosoldada + malla verde oscura de ocultación (fiel a Refs 2 y 3!)
    const meshPlane = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.16, height - 0.24), meshMat);
    meshPlane.position.set(0, height / 2 + 0.09, 0.012);
    meshPlane.receiveShadow = true;
    const privacyPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(width - 0.20, height - 0.30),
      materials.getGreenPrivacyMesh()
    );
    privacyPlane.position.set(0, height / 2 + 0.09, -0.008);
    privacyPlane.castShadow = true;
    privacyPlane.receiveShadow = true;
    g.add(meshPlane, privacyPlane);

    return g;
  }

  private createSignBoard(
    materials: MaterialLibrary,
    kind: Parameters<MaterialLibrary['createSignTexture']>[0],
    w: number,
    h: number,
    standHeight = 2.0,
    customText?: string
  ): THREE.Group {
    const g = new THREE.Group();
    const galv = materials.getGalvanizedSteel();
    const tex = materials.createSignTexture(kind, customText);
    const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.08 });
    const backMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.5, metalness: 0.4 });

    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.045), galv);
    frame.position.y = standHeight;
    frame.castShadow = true;
    g.add(frame);

    const front = new THREE.Mesh(new THREE.PlaneGeometry(w, h), faceMat);
    front.position.set(0, standHeight, 0.026);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), backMat);
    back.position.set(0, standHeight, -0.026);
    back.rotation.y = Math.PI;
    g.add(front, back);

    const legOffsets = w > 1.1 ? [-w * 0.42, w * 0.42] : [0];
    for (const lx of legOffsets) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.055, standHeight, 0.055), galv);
      leg.position.set(lx, standHeight / 2, 0);
      leg.castShadow = false;
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.65), galv);
      foot.position.set(lx, 0.025, 0);
      foot.castShadow = false;
      g.add(leg, foot);
    }

    return g;
  }

  private createMountedSign(
    materials: MaterialLibrary,
    kind: Parameters<MaterialLibrary['createSignTexture']>[0],
    w: number,
    h: number,
    customText?: string
  ): THREE.Group {
    const g = new THREE.Group();
    const tex = materials.createSignTexture(kind, customText);
    const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.32, metalness: 0.08 });
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.03, h + 0.03, 0.022),
      new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.45, metalness: 0.65 })
    );
    plate.castShadow = false;
    const front = new THREE.Mesh(new THREE.PlaneGeometry(w, h), faceMat);
    front.position.z = 0.013;
    const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), faceMat);
    back.position.z = -0.013;
    back.rotation.y = Math.PI;
    g.add(plate, front, back);
    return g;
  }

  private buildObservationArea(materials: MaterialLibrary, assets: AssetLoader): void {
    const { x, z, radius } = ACCESS_POINTS.safeObservationPad;
    this.observationArea.position.set(x, 0, z);
    const marking = new THREE.Mesh(
      new THREE.RingGeometry(radius - 0.075, radius, 48),
      new THREE.MeshBasicMaterial({ color: '#91bd90', transparent: true, opacity: 0.8, depthWrite: false })
    );
    marking.rotation.x = -Math.PI / 2;
    marking.position.y = 0.025;
    this.observationArea.add(marking);

    const sign = this.createSignBoard(materials, 'observation_area', 1.18, 0.88, 1.46);
    sign.position.set(-radius, 0, 0);
    sign.rotation.y = Math.PI / 2;
    this.observationArea.add(sign);

    const cone = assets.extractNormalized(assets.packs.siteCollection, 'Orange_Cone', 0.6, { fixZUp: true });
    if (cone) {
      for (const zOffset of [-1.4, 1.4]) {
        const marker = cone.clone(true);
        marker.position.set(-1.15, 0, zOffset);
        this.observationArea.add(marker);
      }
    }
  }

  private buildFirstFenceAndSigns(materials: MaterialLibrary): void {
    // Primer tramo de prueba junto a Calle Río (3 paneles de valla con bases + abrazaderas)
    const start = new THREE.Vector3(3.2, 0, -19.8);
    const dir = new THREE.Vector3(1, 0, 1).normalize();
    for (let i = 0; i < 3; i++) {
      const p = this.createFencePanel(materials, 3.5, 2.0);
      const center = start.clone().addScaledVector(dir, i * 3.5 + 1.75);
      p.position.copy(center);
      p.rotation.y = -RIO_EDGE_ANGLE;
      this.firstFenceGroup.add(p);
    }

    // Cartel mal ubicado (demasiado pegado a la hoja abierta del portón -> Bea avisa en Fase 02!)
    const wrongBoard = this.createSignBoard(materials, 'access_panel', 1.45, 1.05, 1.4);
    wrongBoard.position.set(-22.25, 0, 2.55); // Justo donde barre/tapa la hoja izquierda al abrir
    wrongBoard.rotation.y = -Math.PI / 2;
    this.signWrongGroup.add(wrongBoard);

    // Cartel informativo grande de obra + Panel de acceso correctamente ubicados y legibles desde la acera!
    const projectBoard = this.createSignBoard(materials, 'project_board', 2.4, 1.75, 2.05);
    projectBoard.position.set(4.5, 0, -18.7);
    projectBoard.rotation.y = -RIO_EDGE_ANGLE + Math.PI;
    this.signCorrectGroup.add(projectBoard);

    const accessRio = this.createSignBoard(materials, 'access_panel', 1.45, 1.05, 1.45);
    accessRio.position.set(-1.3, 0, -21.2);
    accessRio.rotation.y = 0.35 + Math.PI;
    this.signCorrectGroup.add(accessRio);

    const trucksUllal = this.createSignBoard(materials, 'trucks_exit', 1.35, 1.0, 1.75);
    trucksUllal.position.set(-22.35, 0, 9.6); // Fuera del barrido del portón!
    trucksUllal.rotation.y = -Math.PI / 2;
    this.signCorrectGroup.add(trucksUllal);
  }

  private buildFullPerimeterAndGates(materials: MaterialLibrary, assets: AssetLoader): void {
    // Cerrar todo el polígono SITE_POLYGON dejando huecos exactos en Portón Vehículos y Puerta Personal
    const edges: Array<[THREE.Vector2, THREE.Vector2]> = [];
    for (let i = 0; i < SITE_POLYGON.length; i++) {
      const a = SITE_POLYGON[i];
      const b = SITE_POLYGON[(i + 1) % SITE_POLYGON.length];
      edges.push([new THREE.Vector2(a.x, a.z), new THREE.Vector2(b.x, b.z)]);
    }

    const panelLen = 3.5;
    const panels: Array<{ px: number; pz: number; rotY: number; step: number }> = [];
    for (const [a, b] of edges) {
      const total = a.distanceTo(b);
      const count = Math.max(1, Math.floor(total / panelLen));
      const step = total / count;
      const angle = Math.atan2(b.y - a.y, b.x - a.x);

      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const px = a.x + (b.x - a.x) * t;
        const pz = a.y + (b.y - a.y) * t;

        // Dejar hueco en Portón de Vehículos (x=-22, z=5.5, ancho 5.2m)
        if (Math.abs(px - ACCESS_POINTS.vehicleGate.x) < 0.8 && Math.abs(pz - ACCESS_POINTS.vehicleGate.z) < 2.9) {
          continue;
        }
        // Dejar hueco en Puerta Peatonal (x=0.5, z=-20.8, ancho 2.2m)
        if (Math.hypot(px - ACCESS_POINTS.pedestrianGate.x, pz - ACCESS_POINTS.pedestrianGate.z) < 2.3) {
          continue;
        }
        panels.push({ px, pz, rotY: -angle, step });
      }
    }

    // ¡INSTANCING 60 FPS! 45 paneles de valla (630 mallas antes -> 5 InstancedMesh ahora = 126x menos draw calls!)
    const nPanels = panels.length;
    const height = 2.0;
    const galvFence = materials.getGalvanizedSteel();
    const concFence = materials.getConcrete();
    const meshFenceMat = materials.getFenceMeshMaterial();
    const privFenceMat = materials.getGreenPrivacyMesh();

    const imBase = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, 0.16, 0.62), concFence, nPanels * 2);
    const imPost = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.026, 0.026, height, 6), galvFence, nPanels * 2);
    const imRail = new THREE.InstancedMesh(new THREE.BoxGeometry(1.0, 0.036, 0.036), galvFence, nPanels * 2);
    const imMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.0, height - 0.24), meshFenceMat, nPanels);
    const imPriv = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.0, height - 0.30), privFenceMat, nPanels);
    imBase.castShadow = true; imBase.receiveShadow = true;
    imPost.castShadow = true;
    imPriv.castShadow = true; imPriv.receiveShadow = true;

    const pObj = new THREE.Object3D();
    const cObj = new THREE.Object3D();
    const mW = new THREE.Matrix4();
    let bi = 0;
    panels.forEach((pl, idx) => {
      pObj.position.set(pl.px, 0, pl.pz);
      pObj.rotation.set(0, pl.rotY, 0);
      pObj.scale.set(1, 1, 1);
      pObj.updateMatrix();

      for (const sx of [-pl.step * 0.5 + 0.08, pl.step * 0.5 - 0.08]) {
        cObj.position.set(sx, 0.08, 0); cObj.rotation.set(0, 0, 0); cObj.scale.set(1, 1, 1); cObj.updateMatrix();
        mW.multiplyMatrices(pObj.matrix, cObj.matrix);
        imBase.setMatrixAt(bi, mW);

        cObj.position.set(sx, height * 0.5 + 0.08, 0); cObj.updateMatrix();
        mW.multiplyMatrices(pObj.matrix, cObj.matrix);
        imPost.setMatrixAt(bi, mW);
        bi++;
      }

      // Larguero superior e inferior
      cObj.position.set(0, height - 0.02, 0); cObj.scale.set(pl.step - 0.12, 1, 1); cObj.updateMatrix();
      mW.multiplyMatrices(pObj.matrix, cObj.matrix);
      imRail.setMatrixAt(idx * 2, mW);
      cObj.position.set(0, 0.22, 0); cObj.updateMatrix();
      mW.multiplyMatrices(pObj.matrix, cObj.matrix);
      imRail.setMatrixAt(idx * 2 + 1, mW);

      // Malla metálica + ocultación verde
      cObj.position.set(0, height * 0.5 + 0.09, 0.012); cObj.scale.set(pl.step - 0.16, 1, 1); cObj.updateMatrix();
      mW.multiplyMatrices(pObj.matrix, cObj.matrix);
      imMesh.setMatrixAt(idx, mW);
      cObj.position.set(0, height * 0.5 + 0.09, -0.008); cObj.scale.set(pl.step - 0.20, 1, 1); cObj.updateMatrix();
      mW.multiplyMatrices(pObj.matrix, cObj.matrix);
      imPriv.setMatrixAt(idx, mW);
    });
    for (const im of [imBase, imPost, imRail, imMesh, imPriv]) {
      im.instanceMatrix.needsUpdate = true;
      this.fullPerimeterGroup.add(im);
    }

    // --- PORTÓN DE VEHÍCULOS DE DOBLE HOJA (Calle Ullal d'Estany, x=-22, z=5.5) ---
    const galv = materials.getGalvanizedSteel();
    const gateSheetMat = materials.getCabinCorrugatedPanel('#cfd5dc');
    const stripeMat = materials.getHazardStripeMaterial();
    const postMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.72, roughness: 0.35 });

    this.vehicleGateGroup.position.set(ACCESS_POINTS.vehicleGate.x, 0, ACCESS_POINTS.vehicleGate.z);

    // Pilares laterales robustos con baliza ámbar superior
    for (const sz of [-2.75, 2.75]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.35, 0.22), postMat);
      pillar.position.set(0, 1.175, sz);
      pillar.castShadow = true;
      this.vehicleGateGroup.add(pillar);

      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.09, 0.16, 12),
        new THREE.MeshStandardMaterial({
          color: '#f59e0b',
          emissive: '#f59e0b',
          emissiveIntensity: 1.5,
          roughness: 0.2,
        })
      );
      beacon.position.set(0, 2.43, sz);
      this.vehicleGateGroup.add(beacon);
      this.beaconsAmber.push(beacon);
    }

    // Hoja Izquierda (pivote en z = -2.65, abre hacia interior +X)
    this.gateLeafLeft = new THREE.Group();
    this.gateLeafLeft.position.set(0, 0, -2.65);
    const leafL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.05, 2.62), gateSheetMat);
    leafL.position.set(0, 1.08, 1.31);
    leafL.castShadow = true;
    const stripL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.2, 2.55), stripeMat);
    stripL.position.set(0, 1.08, 1.31);
    this.gateLeafLeft.add(leafL, stripL);
    this.vehicleGateGroup.add(this.gateLeafLeft);

    // Hoja Derecha (pivote en z = +2.65, abre hacia interior +X)
    this.gateLeafRight = new THREE.Group();
    this.gateLeafRight.position.set(0, 0, 2.65);
    const leafR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.05, 2.62), gateSheetMat);
    leafR.position.set(0, 1.08, -1.31);
    leafR.castShadow = true;
    const stripR = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.2, 2.55), stripeMat);
    stripR.position.set(0, 1.08, -1.31);
    this.gateLeafRight.add(leafR, stripR);
    this.vehicleGateGroup.add(this.gateLeafRight);

    // Arco de barrido de hojas pintado en suelo interior para claridad visual
    const arcGeo = new THREE.RingGeometry(2.5, 2.65, 24, 1, 0, Math.PI / 2);
    arcGeo.rotateX(-Math.PI / 2);
    const arcMat = new THREE.MeshBasicMaterial({ color: '#facc15', transparent: true, opacity: 0.65, side: THREE.DoubleSide });
    const arc1 = new THREE.Mesh(arcGeo, arcMat);
    arc1.position.set(0, 0.04, -2.65);
    const arc2 = new THREE.Mesh(arcGeo, arcMat);
    arc2.position.set(0, 0.04, 2.65);
    arc2.rotation.y = -Math.PI / 2;
    this.vehicleGateGroup.add(arc1, arc2);

    // --- LAVA-RUEDAS METÁLICO GALVANIZADO (CONTROL DE BARRO OBLIGATORIO EN OBRA URBANA ESPAÑOLA!) ---
    const washGroup = new THREE.Group();
    const washTray = new THREE.Mesh(
      new THREE.BoxGeometry(3.1, 0.05, 4.4),
      new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.65, metalness: 0.55 })
    );
    washTray.position.set(1.9, 0.025, 0);
    washTray.receiveShadow = true;
    washGroup.add(washTray);
    // Parrilla sacudidora de perfiles galvanizados (1 InstancedMesh -> 1 draw call!)
    const barGeo = new THREE.BoxGeometry(0.055, 0.045, 4.15);
    const imWashBars = new THREE.InstancedMesh(barGeo, galv, 14);
    imWashBars.receiveShadow = true;
    const wd = new THREE.Object3D();
    for (let i = 0; i < 14; i++) {
      wd.position.set(0.60 + i * 0.20, 0.055, 0);
      wd.updateMatrix();
      imWashBars.setMatrixAt(i, wd.matrix);
    }
    imWashBars.instanceMatrix.needsUpdate = true;
    washGroup.add(imWashBars);
    // Mamparas laterales antisalpicaduras amarillas + manguera azul de lavado
    const splashMat = new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.48, metalness: 0.25 });
    for (const sz of [-2.28, 2.28]) {
      const guard = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.52, 0.07), splashMat);
      guard.position.set(1.9, 0.26, sz);
      guard.castShadow = true;
      washGroup.add(guard);
    }
    const washPipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 3.0, 8),
      new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.42 })
    );
    washPipe.rotation.z = Math.PI / 2;
    washPipe.position.set(1.9, 0.50, -2.18);
    washGroup.add(washPipe);
    this.vehicleGateGroup.add(washGroup);

    // --- PUERTA PEATONAL INDEPENDIENTE (Vértice Calle Río) ---
    this.pedestrianGateGroup.position.set(ACCESS_POINTS.pedestrianGate.x, 0, ACCESS_POINTS.pedestrianGate.z);
    this.pedestrianGateGroup.rotation.y = -RIO_EDGE_ANGLE;
    for (const sx of [-0.85, 0.85]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.25, 0.1), galv);
      p.position.set(sx, 1.125, 0);
      p.castShadow = true;
      this.pedestrianGateGroup.add(p);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.14, 0.12), galv);
    lintel.position.set(0, 2.24, 0);
    this.pedestrianGateGroup.add(lintel);

    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.98, 0.06), materials.getCabinCorrugatedPanel('#15803d'));
    doorPanel.position.set(-0.22, 1.04, 0.55);
    doorPanel.rotation.y = 0.72; // Puerta abierta en ángulo controlado con acceso visible
    doorPanel.castShadow = true;
    this.pedestrianGateGroup.add(doorPanel);

    const pedSign = this.createSignBoard(materials, 'emergency_exit', 0.9, 0.42, 2.48);
    pedSign.position.set(0, 0, 0);
    this.pedestrianGateGroup.add(pedSign);

    // Señalética normativa oficial española RD 485/1997 + RD 1627/1997 en ambos accesos!
    const epiUllal = this.createMountedSign(materials, 'epi_mandatory_panel', 0.92, 0.68);
    epiUllal.position.set(-0.08, 1.55, -3.55);
    epiUllal.rotation.y = -Math.PI / 2;
    const speed10Ullal = this.createMountedSign(materials, 'speed_10', 0.72, 0.56);
    speed10Ullal.position.set(-0.08, 1.55, 3.55);
    speed10Ullal.rotation.y = -Math.PI / 2;
    const prohibUllal = this.createMountedSign(materials, 'prohibit_entry', 0.72, 0.56);
    prohibUllal.position.set(0.18, 1.55, -3.55);
    prohibUllal.rotation.y = Math.PI / 2;
    this.vehicleGateGroup.add(epiUllal, speed10Ullal, prohibUllal);

    const epiRio = this.createMountedSign(materials, 'epi_mandatory_panel', 0.92, 0.68);
    epiRio.position.set(-1.55, 1.52, -0.05);
    epiRio.rotation.y = Math.PI;
    const walkRio = this.createMountedSign(materials, 'walkway_ped', 0.85, 0.62);
    walkRio.position.set(1.52, 1.52, 0.08);
    this.pedestrianGateGroup.add(epiRio, walkRio);

    // Tablón fotorealista NVIDIA SimReady de Seguridad y Salud en el acceso personal (orientado hacia el patio!)
    const hseEntrance = assets.getNormalizedWhole(assets.packs.srHseBoard, 1.44);
    if (hseEntrance) {
      hseEntrance.position.set(1.65, 0.56, 0.92);
      hseEntrance.rotation.y = Math.PI * 0.5 - 0.35;
      this.pedestrianGateGroup.add(hseEntrance);
    }
  }

  private buildPedestrianDetourAndCorridor(materials: MaterialLibrary, assets: AssetLoader): void {
    const gravelPedMat = materials.getCompactedGravelMaterial(4, 1);
    const gravelHaulMat = materials.getCompactedGravelMaterial(5, 2);
    const curbMat = materials.getHazardStripeMaterial();
    const metalRailTpl = assets.getNormalizedWhole(assets.packs.srMetalGuardrail, 1.08);

    // 1. VÍA PEATONAL INTERIOR EN ZAHORRA COMPACTADA (2,0 m de anchura + bordillos + barreras metálicas SimReady!)
    const buildGravelWalkway = (pts: Array<{ x: number; z: number }>, width: number, addGuardrailSide: -1 | 1 | 0) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const ang = Math.atan2(b.z - a.z, b.x - a.x);
        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;

        const base = new THREE.Mesh(new THREE.BoxGeometry(len + 0.35, 0.055, width), gravelPedMat);
        base.position.set(mx, 0.028, mz);
        base.rotation.y = -ang;
        base.receiveShadow = true;
        this.interiorCorridorGroup.add(base);

        // Bordillos delimitadores amarillo/negro a ras de vía peatonal (RD 485/1997)
        for (const side of [-1, 1]) {
          const curb = new THREE.Mesh(new THREE.BoxGeometry(len + 0.3, 0.072, 0.09), curbMat);
          curb.position.set(
            mx - Math.sin(ang) * side * (width * 0.5 + 0.045),
            0.036,
            mz + Math.cos(ang) * side * (width * 0.5 + 0.045)
          );
          curb.rotation.y = -ang;
          curb.receiveShadow = true;
          this.interiorCorridorGroup.add(curb);
        }

        // Barrera metálica peatonal NVIDIA SimReady SÓLO del lado hacia el foso/obra (jamás bloqueando puertas de casetas!)
        if (addGuardrailSide !== 0 && metalRailTpl && len > 2.4) {
          const count = Math.max(1, Math.floor(len / 3.4));
          for (let s = 0; s < count; s++) {
            const t = (s + 0.5) / count;
            const px = a.x + (b.x - a.x) * t - Math.sin(ang) * addGuardrailSide * (width * 0.5 + 0.24);
            const pz = a.z + (b.z - a.z) * t + Math.cos(ang) * addGuardrailSide * (width * 0.5 + 0.24);
            const rail = metalRailTpl.clone(true);
            rail.position.set(px, 0.02, pz);
            rail.rotation.y = -ang;
            this.interiorCorridorGroup.add(rail);
          }
        }
      }
    };

    // Corredor principal NW (Acceso Personal -> Despacho -> Comedor -> Vestuario -> Aseos -> Punto Reunión)
    buildGravelWalkway(PEDESTRIAN_CORRIDOR, 2.0, 1);
    // Ramal peatonal NE hacia Botiquín (Primeros Auxilios) y Almacén
    buildGravelWalkway(PEDESTRIAN_CORRIDOR_EAST, 1.85, 0);

    // Señales peatonales RD 485/1997 a lo largo del pasillo seguro
    const pedWalkSign = this.createSignBoard(materials, 'walkway_ped', 0.88, 0.62, 1.85);
    pedWalkSign.position.set(-4.2, 0, -11.9);
    pedWalkSign.rotation.y = 0.42;
    const evacSign = this.createSignBoard(materials, 'emergency_exit', 0.88, 0.58, 1.85);
    evacSign.position.set(-11.8, 0, -8.8);
    evacSign.rotation.y = 0.48;
    this.interiorCorridorGroup.add(pedWalkSign, evacSign);

    // 2. PISTA INTERIOR DE ACARREO DE VEHÍCULOS EN ZAHORRA COMPACTADA (4,6 m de anchura desde Portón C/ Ullal!)
    for (let i = 0; i < VEHICLE_HAUL_TRACK.length - 1; i++) {
      const a = VEHICLE_HAUL_TRACK[i];
      const b = VEHICLE_HAUL_TRACK[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const ang = Math.atan2(b.z - a.z, b.x - a.x);
      const track = new THREE.Mesh(new THREE.BoxGeometry(len + 1.2, 0.048, 4.6), gravelHaulMat);
      track.position.set((a.x + b.x) * 0.5, 0.024, (a.z + b.z) * 0.5);
      track.rotation.y = -ang;
      track.receiveShadow = true;
      this.interiorCorridorGroup.add(track);
    }

    // 3. Desvío exterior de peatones con barreras reales NVIDIA SimReady + conos y New Jersey 2K!
    const simBarricadeTpl = assets.getNormalizedWhole(assets.packs.srRoadBarricade, 1.05);
    const simOrangeFenceTpl = assets.getNormalizedWhole(assets.packs.srOrangeFenceBarrier, 1.92);
    const coneTemplate = assets.extractNormalized(assets.packs.siteCollection, 'Orange_Cone', 0.72, { fixZUp: true });
    const concreteBarrierTpl = assets.getNormalizedWhole(assets.packs.phRoadBarrier2 ?? assets.packs.phRoadBarrier, 0.86);

    for (let i = 0; i < PEDESTRIAN_DETOUR_OUTSIDE.length - 1; i++) {
      const a = PEDESTRIAN_DETOUR_OUTSIDE[i];
      const b = PEDESTRIAN_DETOUR_OUTSIDE[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const ang = Math.atan2(b.z - a.z, b.x - a.x);
      const count = Math.max(2, Math.floor(len / 4.4));
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        const px = a.x + (b.x - a.x) * t;
        const pz = a.z + (b.z - a.z) * t;
        if (Math.abs(px + 24.2) < 1 && Math.abs(pz - ACCESS_POINTS.vehicleGate.z) < 3.6) continue;

        if (k % 2 === 0 && simBarricadeTpl) {
          const bClone = simBarricadeTpl.clone(true);
          bClone.position.set(px - 0.45, 0.04, pz);
          bClone.rotation.y = -ang;
          this.pedestrianDetourGroup.add(bClone);
          // Baliza LED ámbar parpadeante sobre barrera vial de desvío peatonal (RD 485/1997!)
          const roadBeacon = new THREE.Mesh(
            new THREE.CylinderGeometry(0.055, 0.062, 0.12, 8),
            new THREE.MeshStandardMaterial({ color: '#f59e0b', emissive: '#f59e0b', emissiveIntensity: 1.8, roughness: 0.2 })
          );
          roadBeacon.position.set(px - 0.45, 1.12, pz);
          this.pedestrianDetourGroup.add(roadBeacon);
          this.beaconsAmber.push(roadBeacon);
        } else if (coneTemplate) {
          const cClone = coneTemplate.clone(true);
          cClone.position.set(px - 0.45, 0.04, pz);
          cClone.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = false; });
          this.pedestrianDetourGroup.add(cClone);
        }
      }
    }

    if (concreteBarrierTpl) {
      for (const [nx, nz] of [[-24.6, 1.4], [-24.6, 9.8]]) {
        const nj = concreteBarrierTpl.clone(true);
        nj.position.set(nx, 0.02, nz);
        nj.rotation.y = Math.PI / 2;
        this.pedestrianDetourGroup.add(nj);
      }
    }
    if (simOrangeFenceTpl) {
      for (const [ox, oz] of [[-20.8, 1.8], [-20.8, 9.2]]) {
        const bf = simOrangeFenceTpl.clone(true);
        bf.position.set(ox, 0.02, oz);
        bf.rotation.y = Math.PI / 2;
        this.pedestrianDetourGroup.add(bf);
      }
    }
    if (coneTemplate) {
      for (const [cx, cz] of [[-23.5, 2.5], [-23.5, 8.5], [-19.2, 2.5], [-19.2, 8.5]]) {
        const c = coneTemplate.clone(true);
        c.position.set(cx, 0.02, cz);
        this.pedestrianDetourGroup.add(c);
      }
    }
  }

  /**
   * Construye las 6 casetas modulares con cotas EXACTAS de la lámina 808 (Peñíscola)
   * usando nuestra caseta arquitectónica 2K PBR real (`site_cabin_real.glb`: chapa grecada real,
   * ventanas retranqueadas con interior visible y rejas de seguridad, puerta con visera y escalón tramex,
   * equipo AC en cubierta) + estaciones de seguridad fotorealistas NVIDIA SimReady (Botiquín, Extintor, Lavaojos, Tablón HSE).
   */
  private buildCabinsAndMuster(materials: MaterialLibrary, assets: AssetLoader): void {
    const cabinTpl = assets.packs.siteCabinReal?.scene ?? null;

    for (const spec of CABIN_SPECS) {
      const cg = new THREE.Group();
      const scaleX = spec.length / 6.0;

      if (cabinTpl) {
        const realCabin = cabinTpl.clone(true);
        realCabin.scale.set(scaleX, 1.0, 1.0);
        realCabin.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
          }
        });
        cg.add(realCabin);
      } else {
        const fallback = new THREE.Mesh(
          new THREE.BoxGeometry(spec.length, spec.height, spec.width),
          materials.getCabinCorrugatedPanel('#e6e8e4')
        );
        fallback.position.y = spec.height * 0.5 + 0.16;
        fallback.castShadow = true;
        cg.add(fallback);
      }

      // Franja superior identificativa del uso según código cromático del Plan de Implantación (Lámina 808)
      const accentBar = new THREE.Mesh(
        new THREE.BoxGeometry(spec.length + 0.06, 0.12, spec.width + 0.06),
        new THREE.MeshStandardMaterial({ color: spec.accentColor, roughness: 0.42, metalness: 0.25 })
      );
      accentBar.position.y = 0.16 + spec.height - 0.16;
      cg.add(accentBar);

      // Rótulo identificativo oficial sobre la puerta de acceso (+Z local)
      const doorX = -2.04 * scaleX;
      const labelMesh = this.createMountedSign(materials, 'cabin_label', 0.96, 0.36, spec.code);
      labelMesh.position.set(doorX, 0.16 + 2.38, spec.width * 0.5 + 0.08);
      cg.add(labelMesh);

      if (spec.id === 'auxilios') {
        const faSign = this.createMountedSign(materials, 'first_aid', 0.68, 0.48);
        faSign.position.set(0.65 * scaleX, 0.16 + 2.15, spec.width * 0.5 + 0.09);
        cg.add(faSign);
      }

      // Aplique estanco exterior LED sobre cada puerta de caseta (se enciende en Hora Dorada y Atardecer!)
      const porchHousing = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.12, 0.10),
        new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.45, metalness: 0.65 })
      );
      porchHousing.position.set(doorX, 0.16 + 2.15, spec.width * 0.5 + 0.06);
      const porchLensMat = new THREE.MeshStandardMaterial({
        color: '#fef3c7',
        emissive: '#ffcf70',
        emissiveIntensity: 0.05,
        roughness: 0.2,
      });
      this.cabinPorchLensMats.push(porchLensMat);
      const porchLens = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.03), porchLensMat);
      porchLens.position.set(doorX, 0.16 + 2.14, spec.width * 0.5 + 0.11);
      const porchGlowMat = new THREE.SpriteMaterial({
        map: materials.getRadialGlowTexture('rgba(255, 240, 190, 0.95)', 'rgba(255, 178, 72, 0.25)'),
        color: '#ffd98a',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.cabinPorchGlowMats.push(porchGlowMat);
      const porchGlow = new THREE.Sprite(porchGlowMat);
      porchGlow.position.set(doorX, 0.16 + 2.14, spec.width * 0.5 + 0.18);
      porchGlow.scale.set(1.15, 1.15, 1);
      cg.add(porchHousing, porchLens, porchGlow);

      // Luz cálida interior de caseta (encendida al atardecer con suministro eléctrico en Fase 05)
      const pt = new THREE.PointLight(0xffefc7, 0, 8, 1.8);
      pt.position.set(0, 0.16 + 1.9, spec.width * 0.5 + 0.72);
      cg.add(pt);
      this.cabinInteriorLights.push(pt);

      cg.position.set(spec.x, 0, spec.z);
      cg.rotation.y = spec.rotY;
      this.cabinsGroup.add(cg);
    }

    // --- MESA TÉCNICA EXTERIOR DE REPLANTEO Y PLANOS JUNTO AL DESPACHO DE OBRA (con plano desplegado + bidón agua!) ---
    const briefTable = new THREE.Group();
    const woodMat = materials.getFormworkWood(2, 1);
    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.06, 0.92), woodMat);
    tableTop.position.y = 0.84;
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;
    briefTable.add(tableTop);
    for (const [lx, lz] of [[-0.76, -0.36], [0.76, -0.36], [-0.76, 0.36], [0.76, 0.36]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.84, 0.06), woodMat);
      leg.position.set(lx, 0.42, lz);
      briefTable.add(leg);
    }
    // Plano arquitectónico A1 extendido con pesas en las esquinas
    const blueprintSheet = new THREE.Mesh(
      new THREE.PlaneGeometry(1.18, 0.72),
      new THREE.MeshStandardMaterial({ color: '#eff6ff', roughness: 0.75 })
    );
    blueprintSheet.rotation.x = -Math.PI / 2;
    blueprintSheet.position.set(-0.14, 0.876, 0);
    // Tubo portaplanos azul + dispensador de agua potable junto a Comedor/Despacho
    const tubeBlue = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 0.76, 10),
      new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.42 })
    );
    tubeBlue.rotation.z = Math.PI / 2;
    tubeBlue.rotation.y = 0.25;
    tubeBlue.position.set(0.45, 0.91, -0.22);
    const jugWater = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.38, 12),
      new THREE.MeshPhysicalMaterial({ color: '#bae6fd', roughness: 0.12, transparent: true, opacity: 0.78 })
    );
    jugWater.position.set(0.68, 1.06, 0.18);
    briefTable.add(blueprintSheet, tubeBlue, jugWater);
    briefTable.position.set(-1.3, 0.02, -16.8);
    briefTable.rotation.y = -NW_EDGE_ANGLE;
    this.cabinsGroup.add(briefTable);

    // --- PUNTO DE REUNIÓN Y EQUIPOS DE EMERGENCIA FOTOREALISTAS NVIDIA SIMREADY (RD 485/1997 · Fase 06) ---
    const musterSign = this.createSignBoard(materials, 'muster_point', 1.32, 0.92, 2.25);
    musterSign.position.set(ACCESS_POINTS.musterPoint.x - 1.15, 0, ACCESS_POINTS.musterPoint.z - 0.85);
    musterSign.rotation.y = 0.65;
    this.musterAndSafetyGroup.add(musterSign);

    const musterPad = new THREE.Mesh(
      new THREE.RingGeometry(1.75, 2.02, 32),
      new THREE.MeshBasicMaterial({ color: '#22c55e', side: THREE.DoubleSide })
    );
    musterPad.rotation.x = -Math.PI / 2;
    musterPad.position.set(ACCESS_POINTS.musterPoint.x, 0.05, ACCESS_POINTS.musterPoint.z);
    this.musterAndSafetyGroup.add(musterPad);

    // 1. Estación móvil fotorealista de Primeros Auxilios NVIDIA SimReady junto a Caseta Botiquín (`auxilios`)!
    const faTrolley = assets.getNormalizedWhole(assets.packs.srFirstAidTrolley, 1.82);
    if (faTrolley) {
      faTrolley.position.set(4.5, 0.03, -12.6);
      faTrolley.rotation.y = -RIO_EDGE_ANGLE;
      this.musterAndSafetyGroup.add(faTrolley);
    }
    // 2. Estación autónoma lavaojos de emergencia NVIDIA SimReady junto a Primeros Auxilios!
    const eyewash = assets.getNormalizedWhole(assets.packs.srEyewashStation, 1.52);
    if (eyewash) {
      eyewash.position.set(3.4, 0.03, -13.6);
      eyewash.rotation.y = -RIO_EDGE_ANGLE;
      this.musterAndSafetyGroup.add(eyewash);
    }
    // 3. Puesto contra incendios NVIDIA SimReady (extintor en pedestal rojo reglamentario + señal RD 485/1997!)
    const extStand = assets.getNormalizedWhole(assets.packs.srExtinguisherStand, 1.24);
    if (extStand) {
      extStand.position.set(-7.6, 0.03, -13.4);
      extStand.rotation.y = -NW_EDGE_ANGLE;
      this.musterAndSafetyGroup.add(extStand);
      const extSign = this.createSignBoard(materials, 'extinguisher', 0.56, 0.42, 1.65);
      extSign.position.set(-7.6, 0.02, -13.85);
      extSign.rotation.y = -NW_EDGE_ANGLE;
      this.musterAndSafetyGroup.add(extSign);
    }
    // 4. Tablón informativo HSE Seguridad y Salud NVIDIA SimReady montado plano en paralelo a la fachada de Vestuario!
    const hseMuster = assets.getNormalizedWhole(assets.packs.srHseBoard, 1.42);
    if (hseMuster) {
      hseMuster.position.set(-12.6, 0.68, -12.35);
      hseMuster.rotation.y = -NW_EDGE_ANGLE + Math.PI * 0.5;
      this.musterAndSafetyGroup.add(hseMuster);
    }
    // 5. Señal plegable Poly Haven junto a Aseos y Duchas
    const wetSign = assets.getNormalizedWhole(assets.packs.phWetFloorSign, 0.72);
    if (wetSign) {
      wetSign.position.set(-15.8, 0.03, -9.8);
      wetSign.rotation.y = 0.6;
      this.musterAndSafetyGroup.add(wetSign);
    }

    // 6. Maletín botiquín fotogramétrico real Poly Haven junto a Primeros Auxilios + Placa oficial de Teléfonos 112!
    const medBox = assets.getNormalizedWhole(assets.packs.phMedicalBox, 0.34);
    if (medBox) {
      medBox.position.set(4.5, 0.92, -12.6);
      medBox.rotation.y = -RIO_EDGE_ANGLE;
      this.musterAndSafetyGroup.add(medBox);
    }
    const emergencyBoard = new THREE.Group();
    const emFrame = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.80, 0.04), materials.getGalvanizedSteel());
    emFrame.position.y = 1.65;
    const emFace = new THREE.Mesh(
      new THREE.PlaneGeometry(1.0, 0.74),
      new THREE.MeshStandardMaterial({ map: materials.createEmergencyPhoneBoardTexture(), roughness: 0.32 })
    );
    emFace.position.set(0, 1.65, 0.028);
    const emBack = new THREE.Mesh(
      new THREE.PlaneGeometry(1.0, 0.74),
      new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.5, metalness: 0.4 })
    );
    emBack.position.set(0, 1.65, -0.028);
    emBack.rotation.y = Math.PI;
    const emLeg = new THREE.Mesh(new THREE.BoxGeometry(0.052, 1.26, 0.052), materials.getGalvanizedSteel());
    emLeg.position.y = 0.63;
    emergencyBoard.add(emFrame, emFace, emBack, emLeg);
    emergencyBoard.position.set(ACCESS_POINTS.musterPoint.x + 1.55, 0, ACCESS_POINTS.musterPoint.z - 1.15);
    emergencyBoard.rotation.y = 0.42;
    this.musterAndSafetyGroup.add(emergencyBoard);

    // 7. MANGA DE VIENTO ROJA/BLANCA ANIMADA DE SEGURIDAD PARA IZAJES Y VIENTO MEDITERRÁNEO (junto a Punto de Reunión!)
    const wsGroup = new THREE.Group();
    const wsMast = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.044, 4.4, 8), materials.getGalvanizedSteel());
    wsMast.position.y = 2.2;
    wsMast.castShadow = true;
    wsGroup.add(wsMast);
    const wsRed = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.78, side: THREE.DoubleSide });
    const wsWhite = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.82, side: THREE.DoubleSide });
    for (let s = 0; s < 5; s++) {
      const r1 = 0.20 - s * 0.024;
      const r2 = 0.20 - (s + 1) * 0.024;
      const segGeo = new THREE.CylinderGeometry(r2, r1, 0.28, 10, 1, true);
      segGeo.rotateZ(-Math.PI / 2);
      segGeo.translate(0.14, 0, 0);
      const seg = new THREE.Mesh(segGeo, s % 2 === 0 ? wsRed : wsWhite);
      seg.position.set(0.06 + s * 0.27, 4.18, 0);
      wsGroup.add(seg);
      this.windsockSegments.push(seg);
    }
    wsGroup.position.set(-18.6, 0, -4.6);
    wsGroup.rotation.y = -0.35;
    this.musterAndSafetyGroup.add(wsGroup);
  }

  /**
   * ZONA ESTE DE ACOPIOS Y PUNTO LIMPIO RCD COMPLETAMENTE REORGANIZADA (4 BAHÍAS LIMPIAS + PASILLO LIBRE ≥ 2,6 m!):
   * - CERO objetos colapsados, CERO tuberías verticales absurdas, CERO jaulas de cimentación fuera de sitio!
   * - Bahía 1 (x=19.6, z=-2.2): Material paletizado (Palé retractilado SimReady + Cemento + Bloques + Apilador SimReady + Carro taller)
   * - Bahía 2 (x=19.6, z=2.2):  Tuberías PVC horizontales + Tablones + Andamio móvil SimReady + Escalera aluminio + Carretilla SimReady
   * - Bahía 3 (x=19.2, z=6.8):  Acopio temporal autorizado de tierras excavadas (perímetro delimitado + conos)
   * - Bahía 4 (x=18.8, z=12.2): Punto Limpio RCD (RD 105/2008) con Contenedor azul aislado + Depósito IBC 1000L + Bidones + Contenedor ruedas
   */
  private buildStorageAndPallets(materials: MaterialLibrary, assets: AssetLoader): void {
    const padMat = materials.getCompactedGravelMaterial(3, 3);
    const spPack = assets.packs.sitePropsUe5;
    const cloneSiteProp = (name: string): THREE.Object3D | null => {
      const f = spPack?.scene.getObjectByName(name);
      return f ? f.clone(true) : null;
    };

    // --- BAHÍA 1: MATERIAL PALETIZADO (100% dentro de la valla diagonal C/ Río x - z <= 21.0, pasillo libre >= 2.2 m!) ---
    const pad1 = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.04, 3.2), padMat);
    pad1.position.set(17.9, 0.02, -0.8);
    pad1.receiveShadow = true;
    this.storageGroup.add(pad1);

    const srPal = assets.getNormalizedWhole(assets.packs.srWrappedPallet, 1.18);
    if (srPal) {
      srPal.position.set(17.7, 0.04, -1.6);
      srPal.rotation.y = 0.06;
      this.storageGroup.add(srPal);
    }
    const cementPal = cloneSiteProp('CementBag_Pallet');
    if (cementPal) {
      cementPal.position.set(18.9, 0.04, -0.8);
      cementPal.rotation.y = -0.04;
      this.storageGroup.add(cementPal);
    }
    const blockPal = cloneSiteProp('ConcreteBlock_Pallet');
    if (blockPal) {
      blockPal.position.set(17.7, 0.04, 0.1);
      blockPal.rotation.y = 0.04;
      this.storageGroup.add(blockPal);
    }
    const forklift = assets.getNormalizedWhole(assets.packs.srForklift, 2.00);
    if (forklift) {
      forklift.position.set(16.2, 0.04, -1.2);
      forklift.rotation.y = Math.PI * 0.55;
      this.storageGroup.add(forklift);
    }
    const toolCart = assets.getNormalizedWhole(assets.packs.phToolCart, 0.92);
    if (toolCart) {
      toolCart.position.set(19.1, 0.04, 0.4);
      toolCart.rotation.y = -0.35;
      this.storageGroup.add(toolCart);
    }
    const signBay1 = this.createSignBoard(materials, 'storage_zone', 1.02, 0.70, 1.85, 'MATERIAL PALETIZADO');
    signBay1.position.set(16.4, 0, -2.6);
    signBay1.rotation.y = -Math.PI * 0.42;
    this.storageGroup.add(signBay1);

    // --- BAHÍA 2: TUBERÍAS, ANDAMIO Y AUXILIARES (100% dentro de valla diagonal C/ Río!) ---
    const pad2 = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.04, 3.2), padMat);
    pad2.position.set(18.8, 0.02, 2.9);
    pad2.receiveShadow = true;
    this.storageGroup.add(pad2);

    const pvcPipes = assets.getNormalizedWhole(assets.packs.phPlasticPipes, 0.46);
    if (pvcPipes) {
      pvcPipes.position.set(18.4, 0.04, 2.0);
      pvcPipes.rotation.y = 0.04;
      this.storageGroup.add(pvcPipes);
    }
    const planks = assets.extractNormalized(assets.packs.siteAssetPack, 'Planks', 0.56, {
      fixZUp: true,
      targetMaxDimM: 2.6,
    });
    if (planks) {
      planks.position.set(18.8, 0.04, 3.2);
      planks.rotation.y = 0.05;
      this.storageGroup.add(planks);
    }
    const scaffold = assets.getNormalizedWhole(assets.packs.srScaffold, 2.05);
    if (scaffold) {
      scaffold.position.set(20.4, 0.04, 2.6);
      scaffold.rotation.y = Math.PI * 0.5;
      this.storageGroup.add(scaffold);
    }
    const srWheelbarrow = assets.getNormalizedWhole(assets.packs.srWheelbarrow, 0.72);
    if (srWheelbarrow) {
      srWheelbarrow.position.set(17.2, 0.04, 3.8);
      srWheelbarrow.rotation.y = -0.85;
      this.storageGroup.add(srWheelbarrow);
    }
    const ladderAlu = assets.getNormalizedWhole(assets.packs.phLadderMetal, 2.50);
    if (ladderAlu) {
      ladderAlu.position.set(20.5, 0.04, 4.1);
      ladderAlu.rotation.set(0.18, -Math.PI * 0.45, 0);
      this.storageGroup.add(ladderAlu);
    }
    const toolbox = assets.getNormalizedWhole(assets.packs.phMetalToolbox, 0.34);
    if (toolbox) {
      toolbox.position.set(17.3, 0.04, 2.4);
      toolbox.rotation.y = 0.4;
      this.storageGroup.add(toolbox);
    }
    const signBay2 = this.createSignBoard(materials, 'storage_zone', 1.02, 0.70, 1.85, 'TUBERÍA Y AUXILIARES');
    signBay2.position.set(16.9, 0, 1.3);
    signBay2.rotation.y = -Math.PI * 0.5;
    this.storageGroup.add(signBay2);

    // --- BAHÍA 3: ACOPIO TEMPORAL AUTORIZADO DE TIERRAS (x = 19.2, z = 6.8) ---
    const stockBorder = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 2.82, 4),
      new THREE.MeshBasicMaterial({ color: '#eab308', side: THREE.DoubleSide })
    );
    stockBorder.rotation.x = -Math.PI / 2;
    stockBorder.rotation.z = Math.PI / 4;
    stockBorder.position.set(ACCESS_POINTS.stockpileAuthorized.x, 0.04, ACCESS_POINTS.stockpileAuthorized.z);
    this.storageGroup.add(stockBorder);

    const coneTpl = assets.extractNormalized(assets.packs.siteCollection, 'Orange_Cone', 0.65, { fixZUp: true });
    if (coneTpl) {
      for (const [dx, dz] of [[-2.0, -2.0], [2.0, -2.0], [-2.0, 2.0], [2.0, 2.0]]) {
        const cn = coneTpl.clone(true);
        cn.position.set(ACCESS_POINTS.stockpileAuthorized.x + dx, 0.03, ACCESS_POINTS.stockpileAuthorized.z + dz);
        this.storageGroup.add(cn);
      }
    }

    // --- BAHÍA 4: PUNTO LIMPIO RCD (RD 105/2008) COMPLETAMENTE DESPEJADO (x = 18.8, z = 12.2) ---
    const pad4 = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.04, 3.8), padMat);
    pad4.position.set(18.8, 0.02, 12.2);
    pad4.receiveShadow = true;
    this.storageGroup.add(pad4);

    const rcd = assets.extractNormalized(assets.packs.siteCollection, 'Contener', 1.55, {
      fixZUp: true,
      targetMaxDimM: 3.6,
    });
    if (rcd) {
      rcd.position.set(19.0, 0.04, 12.2);
      rcd.rotation.y = Math.PI * 0.5;
      this.storageGroup.add(rcd);
    }
    const ibcTank = assets.getNormalizedWhole(assets.packs.srIbcTank, 1.18);
    if (ibcTank) {
      ibcTank.position.set(16.6, 0.04, 13.3);
      this.storageGroup.add(ibcTank);
    }
    const wasteBin = assets.getNormalizedWhole(assets.packs.srWasteBin, 1.06);
    if (wasteBin) {
      wasteBin.position.set(16.6, 0.04, 11.4);
      wasteBin.rotation.y = -Math.PI * 0.5;
      this.storageGroup.add(wasteBin);
    }
    const phBarrel = assets.getNormalizedWhole(assets.packs.phBarrel2 ?? assets.packs.phBarrel, 0.92);
    if (phBarrel) {
      const b1 = phBarrel.clone(true); b1.position.set(21.1, 0.04, 10.6);
      const b2 = phBarrel.clone(true); b2.position.set(21.1, 0.04, 11.4);
      this.storageGroup.add(b1, b2);
    }
    const crate = assets.getNormalizedWhole(assets.packs.phPlasticCrate, 0.34);
    if (crate) {
      crate.position.set(21.0, 0.04, 12.8);
      this.storageGroup.add(crate);
    }
    const signRcd = this.createSignBoard(materials, 'rcd_zone', 1.12, 0.76, 1.90);
    signRcd.position.set(16.6, 0, 10.2);
    signRcd.rotation.y = -Math.PI * 0.5;
    this.storageGroup.add(signRcd);

    // Extintor fotogramétrico adicional Poly Haven en el Punto Limpio / Zona Este (respaldo contraincendios RD 1627/1997!)
    const extRcd = assets.getNormalizedWhole(assets.packs.phExtinguisher, 0.62);
    if (extRcd) {
      extRcd.position.set(16.5, 0.04, 10.65);
      this.storageGroup.add(extRcd);
    }

    // Barreras New Jersey 2K protegiendo la entrada de camiones (C/ Ullal interior)
    const nj2k = assets.getNormalizedWhole(assets.packs.phRoadBarrier2 ?? assets.packs.phRoadBarrier, 0.88);
    if (nj2k) {
      for (const [nx, nz, ry] of [[-19.2, 1.2, Math.PI / 2], [-19.2, 9.8, Math.PI / 2]]) {
        const b = nj2k.clone(true);
        b.position.set(nx, 0.04, nz);
        b.rotation.y = ry;
        this.storageGroup.add(b);
      }
    }

    // Palé MAL COLOCADO bloqueando la salida de emergencia en Fase 06 + su ubicación correcta tras reubicar!
    const makeIncidentPallet = () => {
      const p = assets.getNormalizedWhole(assets.packs.srWrappedPallet, 1.05);
      if (p) return p;
      return cloneSiteProp('CementBag_Pallet') ?? new THREE.Mesh(
        new THREE.BoxGeometry(1.2, 0.85, 1.0),
        new THREE.MeshStandardMaterial({ color: '#d4c9b8', roughness: 0.85 })
      );
    };
    const badPallet = makeIncidentPallet();
    badPallet.position.set(ACCESS_POINTS.blockingPalletPos.x, 0.04, ACCESS_POINTS.blockingPalletPos.z);
    badPallet.rotation.y = 0.35;
    const warnRing = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.15, 24),
      new THREE.MeshBasicMaterial({ color: '#ef4444', side: THREE.DoubleSide })
    );
    warnRing.rotation.x = -Math.PI / 2;
    warnRing.position.set(ACCESS_POINTS.blockingPalletPos.x, 0.055, ACCESS_POINTS.blockingPalletPos.z);
    this.blockingPalletGroup.add(badPallet, warnRing);

    const goodPallet = makeIncidentPallet();
    goodPallet.position.set(18.0, 0.04, 0.9);
    this.relocatedPalletGroup.add(goodPallet);
  }

  /**
   * Fase 05 (Plano 807 + ITC-BT-33): Cuadro eléctrico IP45, grupo electrógeno GLB real,
   * arqueta de tierra con pica, agua, saneamiento, cables 3D, pasacables y proyectores LED orientables.
   */
  private buildUtilitiesPowerWaterLights(materials: MaterialLibrary, assets: AssetLoader): void {
    const galv = materials.getGalvanizedSteel();
    const conc = materials.getConcrete();

    // 1. CUADRO ELÉCTRICO PROVISIONAL IP45 (modelo fotogramétrico real Poly Haven power_box_01 + señal riesgo eléctrico!)
    const board = new THREE.Group();
    const realPowerBox = assets.getNormalizedWhole(assets.packs.phPowerBox, 1.56);
    if (realPowerBox) {
      board.add(realPowerBox);
    } else {
      const grayMetal = new THREE.MeshStandardMaterial({ color: '#8f969d', metalness: 0.55, roughness: 0.44 });
      const cabinet = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.88, 0.46), grayMetal);
      cabinet.position.y = 1.15;
      cabinet.castShadow = true;
      board.add(cabinet);
    }
    const hvSign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.38, 0.28),
      new THREE.MeshStandardMaterial({ map: materials.createSignTexture('high_voltage'), roughness: 0.35 })
    );
    hvSign.position.set(0, 1.22, 0.30);
    board.add(hvSign);
    board.position.set(ACCESS_POINTS.powerBoard.x, 0, ACCESS_POINTS.powerBoard.z);
    board.rotation.y = -NW_EDGE_ANGLE;
    // Alfombra aislante dieléctrica reglamentaria frente al cuadro IP45 (REBT ITC-BT-33!)
    const dielecMat = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.02, 0.85),
      new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.92 })
    );
    dielecMat.position.set(0, 0.015, 0.68);
    dielecMat.receiveShadow = true;
    board.add(dielecMat);
    this.powerAndGroundGroup.add(board);

    // Tubo corrugado rojo armado reglamentario (REBT) derivando línea hacia la línea de casetas
    const conduitCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ACCESS_POINTS.powerBoard.x + 0.3, 0.05, ACCESS_POINTS.powerBoard.z - 0.1),
      new THREE.Vector3(-16.2, 0.05, -13.0),
      new THREE.Vector3(-11.2, 0.05, -15.4),
      new THREE.Vector3(-5.8, 0.05, -17.6),
    ]);
    const redConduit = new THREE.Mesh(
      new THREE.TubeGeometry(conduitCurve, 28, 0.042, 8, false),
      new THREE.MeshStandardMaterial({ color: '#b91c1c', roughness: 0.62 })
    );
    this.powerAndGroundGroup.add(redConduit);

    // 2. Grupo Electrógeno portátil REAL + carro de soldadura Poly Haven + extintor SimReady en zona eléctrica
    const gen = assets.getNormalizedWhole(assets.packs.generator, 0.88, true);
    if (gen) {
      gen.position.set(ACCESS_POINTS.powerBoard.x - 1.5, 0, ACCESS_POINTS.powerBoard.z + 0.6);
      gen.rotation.y = 0.5;
      this.powerAndGroundGroup.add(gen);
    }
    const weldCart = assets.getNormalizedWhole(assets.packs.phWeldingCart, 1.15);
    if (weldCart) {
      weldCart.position.set(ACCESS_POINTS.powerBoard.x + 1.1, 0.03, ACCESS_POINTS.powerBoard.z - 0.8);
      weldCart.rotation.y = -0.5;
      this.powerAndGroundGroup.add(weldCart);
    }
    const extPower = assets.getNormalizedWhole(assets.packs.srExtinguisherStand, 1.18);
    if (extPower) {
      extPower.position.set(ACCESS_POINTS.powerBoard.x - 0.5, 0.03, ACCESS_POINTS.powerBoard.z + 1.45);
      extPower.rotation.y = 0.4;
      this.powerAndGroundGroup.add(extPower);
    }

    // 3. ARQUETA DE REGISTRO DE PUESTA A TIERRA + PICA DE COBRE (Lámina 807)
    const pitGroup = new THREE.Group();
    const pitFrame = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.46), conc);
    pitFrame.position.y = 0.03;
    const pitLid = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.04, 0.38),
      new THREE.MeshStandardMaterial({ color: '#52525b', metalness: 0.65, roughness: 0.48 })
    );
    pitLid.position.y = 0.055;
    // Conductor de cobre visto llegando desde el cuadro a la arqueta
    const copperMat = new THREE.MeshStandardMaterial({ color: '#b45309', metalness: 0.85, roughness: 0.28 });
    const groundWire = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.5, 8), copperMat);
    groundWire.rotation.z = Math.PI / 2;
    groundWire.position.set(-0.75, 0.04, -0.2);
    groundWire.rotation.y = 0.32;
    pitGroup.add(pitFrame, pitLid, groundWire);
    pitGroup.position.set(ACCESS_POINTS.groundPit.x, 0, ACCESS_POINTS.groundPit.z);
    this.powerAndGroundGroup.add(pitGroup);

    // 4. TENDIDO DE CABLE 3D (con cruce expuesto vs. protegido por pasacables industrial amarillo-negro!)
    const cableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ACCESS_POINTS.powerBoard.x, 0.04, ACCESS_POINTS.powerBoard.z + 0.3),
      new THREE.Vector3(-15.5, 0.04, -9.2),
      new THREE.Vector3(-12.5, 0.04, -9.5), // Cruza la franja peatonal!
      new THREE.Vector3(-9.5, 0.04, -10.8),
      new THREE.Vector3(-5.5, 0.04, -14.2),
    ]);
    const cableGeo = new THREE.TubeGeometry(cableCurve, 40, 0.035, 8, false);
    const cableMat = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.72 });
    const cableMeshA = new THREE.Mesh(cableGeo, cableMat);
    const cableMeshB = new THREE.Mesh(cableGeo, cableMat);
    this.cableExposedGroup.add(cableMeshA);

    // Alerta roja en cruce sin proteger
    const cableWarn = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.72, 20),
      new THREE.MeshBasicMaterial({ color: '#ef4444', side: THREE.DoubleSide })
    );
    cableWarn.rotation.x = -Math.PI / 2;
    cableWarn.position.set(-12.5, 0.055, -9.5);
    this.cableExposedGroup.add(cableWarn);

    // Versión protegida con Pasacables Industrial amarillo-negro sobre el paso peatonal!
    this.cableProtectedGroup.add(cableMeshB);
    const protectorGroup = new THREE.Group();
    const rampBlack = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.075, 0.56),
      new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.85 })
    );
    rampBlack.position.y = 0.038;
    const lidYellow = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.085, 0.24),
      new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.5 })
    );
    lidYellow.position.y = 0.045;
    protectorGroup.add(rampBlack, lidYellow);
    protectorGroup.position.set(-12.5, 0, -9.5);
    protectorGroup.rotation.y = 0.3;
    this.cableProtectedGroup.add(protectorGroup);

    // 5. RED PROVISIONAL DE AGUA (PE azul + contador) Y SANEAMIENTO (PVC naranja + arqueta)
    const waterCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ACCESS_POINTS.waterConnection.x, 0.05, ACCESS_POINTS.waterConnection.z),
      new THREE.Vector3(-4.5, 0.05, -18.5),
      new THREE.Vector3(-10.5, 0.05, -15.5),
      new THREE.Vector3(-15.5, 0.05, -13.0),
    ]);
    const waterPipe = new THREE.Mesh(
      new THREE.TubeGeometry(waterCurve, 32, 0.04, 8, false),
      new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.45 })
    );
    this.waterSewerGroup.add(waterPipe);

    // Pedestal de contador provisional con grifo
    const meterPost = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.85, 0.18), galv);
    meterPost.position.set(ACCESS_POINTS.waterConnection.x, 0.425, ACCESS_POINTS.waterConnection.z + 0.5);
    const valveRed = new THREE.Mesh(
      new THREE.TorusGeometry(0.06, 0.015, 8, 12),
      new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.4 })
    );
    valveRed.position.set(ACCESS_POINTS.waterConnection.x, 0.78, ACCESS_POINTS.waterConnection.z + 0.62);
    this.waterSewerGroup.add(meterPost, valveRed);

    // Tubería saneamiento PVC teja + arqueta enrasada
    const sewerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-15.2, 0.04, -12.6),
      new THREE.Vector3(-8.0, 0.04, -16.8),
      new THREE.Vector3(ACCESS_POINTS.sewerConnection.x, 0.04, ACCESS_POINTS.sewerConnection.z),
    ]);
    const sewerPipe = new THREE.Mesh(
      new THREE.TubeGeometry(sewerCurve, 32, 0.065, 10, false),
      new THREE.MeshStandardMaterial({ color: '#c2410c', roughness: 0.52 })
    );
    const sewerPit = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.55), conc);
    sewerPit.position.set(ACCESS_POINTS.sewerConnection.x, 0.03, ACCESS_POINTS.sewerConnection.z + 0.3);
    this.waterSewerGroup.add(sewerPipe, sewerPit);

    // 6. PROYECTOR LED TRIPLE FOTOREALISTA NVIDIA SIMREADY (`srTripodFlood`) orientable!
    const tripod = new THREE.Group();
    const realFlood = assets.getNormalizedWhole(assets.packs.srTripodFlood ?? assets.packs.phFloodLights, 2.45);
    this.floodlightHead = new THREE.Group();
    if (realFlood) {
      this.floodlightHead.position.y = 0;
      this.floodlightHead.add(realFlood);
      const ledGlow = new THREE.Mesh(
        new THREE.PlaneGeometry(0.44, 0.22),
        new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fffbeb', emissiveIntensity: 3.8 })
      );
      ledGlow.position.set(0, 2.38, 0.16);
      this.floodlightHead.add(ledGlow);
    } else {
      this.floodlightHead.position.y = 2.6;
      const housing = new THREE.Mesh(
        new THREE.BoxGeometry(0.54, 0.32, 0.14),
        new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45, metalness: 0.5 })
      );
      this.floodlightHead.add(housing);
    }

    const beamGeo = new THREE.ConeGeometry(2.1, 6.8, 16, 1, true);
    beamGeo.translate(0, -3.4, 0);
    beamGeo.rotateX(-Math.PI / 2);
    const beamMat = new THREE.MeshBasicMaterial({
      color: '#ffe6a8',
      transparent: true,
      opacity: 0.06,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
    });
    this.floodlightBeam = new THREE.Mesh(beamGeo, beamMat);
    this.floodlightBeam.position.set(0, realFlood ? 2.38 : 0, 0.18);
    this.floodlightBeam.renderOrder = 10;
    this.floodlightHead.add(this.floodlightBeam);

    this.floodlightGlareHalo = new THREE.Mesh(
      new THREE.CircleGeometry(3.2, 24),
      new THREE.MeshBasicMaterial({ color: '#ef4444', transparent: true, opacity: 0.28, side: THREE.DoubleSide })
    );
    this.floodlightGlareHalo.rotation.x = -Math.PI / 2;
    this.floodlightGlareHalo.position.set(-26.5, 0.06, -4.5);
    this.floodlightGroup.add(this.floodlightGlareHalo);

    this.floodlightSpot = new THREE.SpotLight(0xfff5dc, 62, 36, Math.PI / 4, 0.45, 1.3);
    this.floodlightSpot.position.set(0, realFlood ? 2.42 : 0, 0.18);
    this.floodlightSpot.target.position.set(0, -0.4, 11);
    this.floodlightHead.add(this.floodlightSpot, this.floodlightSpot.target);

    tripod.add(this.floodlightHead);
    tripod.position.set(-19.4, 0, -6.8);
    this.floodlightGroup.add(tripod);
  }

  /**
   * Fase 07: Estación total topográfica 3D UE5 (trípode amarillo Topcon/Leica -> Refs 2 & 3!) +
   * retícula real de estacas de madera y cordel blanco 3D tenso + zapatas de muestra y servicios enterrados.
   */
  private buildSurveyAndBuriedServices(materials: MaterialLibrary, assets: AssetLoader): void {
    const spPack = assets.packs.sitePropsUe5;
    const tsClone = spPack?.scene.getObjectByName('TotalStation_Tripod')?.clone(true);
    if (tsClone) {
      tsClone.position.set(ACCESS_POINTS.surveyFixedBase.x, 0.04, ACCESS_POINTS.surveyFixedBase.z);
      tsClone.rotation.y = Math.PI * 0.45;
      this.surveyAndStakesGroup.add(tsClone);
      // Segunda estación láser móvil junto al borde norte del replanteo (como en Refs 2 & 3!)
      const ts2 = tsClone.clone(true);
      ts2.position.set(4.8, 0.04, -7.8);
      ts2.rotation.y = -0.65;
      this.surveyAndStakesGroup.add(ts2);
    }

    // Haz láser topográfico verde 3D activo proyectado desde la Estación Total de Iván sobre el vaso de excavación!
    this.surveyLaserPivot = new THREE.Group();
    this.surveyLaserPivot.position.set(ACCESS_POINTS.surveyFixedBase.x, 1.48, ACCESS_POINTS.surveyFixedBase.z);
    const laserGeo = new THREE.CylinderGeometry(0.008, 0.008, 18.5, 6);
    laserGeo.rotateX(Math.PI / 2);
    laserGeo.translate(0, 0, 9.25);
    const laserBeam = new THREE.Mesh(
      laserGeo,
      new THREE.MeshBasicMaterial({
        color: '#22c55e',
        transparent: true,
        opacity: 0.46,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.surveyLaserPivot.add(laserBeam);
    this.surveyAndStakesGroup.add(this.surveyLaserPivot);

    // ¡INSTANCING 60 FPS! Estacas de madera + setas protectoras de seguridad + cordel blanco 3D en solo 3 InstancedMesh (antes ~95 draw calls!)
    const woodMat = materials.getFormworkWood(1, 1);
    const tipOrange = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.38 });
    const cordMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.72, emissive: '#e2e8f0', emissiveIntensity: 0.14 });

    const stakeCoords: Array<[number, number]> = [];
    const cordRuns: Array<[number, number, number, number, number]> = [];
    const rects = [EXCAVATION_SECTORS.A, EXCAVATION_SECTORS.B, EXCAVATION_SECTORS.C];
    for (const r of rects) {
      const pts: Array<[number, number]> = [
        [r.minX, r.minZ],
        [r.maxX, r.minZ],
        [r.maxX, r.maxZ],
        [r.minX, r.maxZ],
      ];
      for (let i = 0; i < 4; i++) {
        const [x1, z1] = pts[i];
        const [x2, z2] = pts[(i + 1) % 4];
        stakeCoords.push([x1, z1]);
        cordRuns.push([x1, z1, x2, z2, 0.44]);
        if (Math.hypot(x2 - x1, z2 - z1) > 7.5) {
          stakeCoords.push([(x1 + x2) * 0.5, (z1 + z2) * 0.5]);
        }
      }
      const mx = (r.minX + r.maxX) * 0.5;
      const mz = (r.minZ + r.maxZ) * 0.5;
      cordRuns.push([mx, r.minZ - 0.6, mx, r.maxZ + 0.6, 0.38]);
      cordRuns.push([r.minX - 0.6, mz, r.maxX + 0.6, mz, 0.38]);
    }

    const imStakes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.065, 0.68, 0.065), woodMat, stakeCoords.length);
    const imCaps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.056, 0.044, 0.095, 8), tipOrange, stakeCoords.length);
    const imCords = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.009, 0.009, 1.0, 5), cordMat, cordRuns.length);
    imStakes.castShadow = false;
    imCaps.castShadow = false;
    imCords.castShadow = false;
    const sd = new THREE.Object3D();
    stakeCoords.forEach(([x, z], i) => {
      sd.position.set(x, 0.34, z);
      sd.rotation.set(0, 0, 0);
      sd.scale.set(1, 1, 1);
      sd.updateMatrix();
      imStakes.setMatrixAt(i, sd.matrix);
      sd.position.set(x, 0.68, z);
      sd.updateMatrix();
      imCaps.setMatrixAt(i, sd.matrix);
    });
    cordRuns.forEach(([x1, z1, x2, z2, y], i) => {
      const len = Math.max(0.1, Math.hypot(x2 - x1, z2 - z1));
      sd.position.set((x1 + x2) * 0.5, y, (z1 + z2) * 0.5);
      sd.rotation.set(0, -Math.atan2(z2 - z1, x2 - x1), Math.PI / 2);
      sd.scale.set(1, len, 1);
      sd.updateMatrix();
      imCords.setMatrixAt(i, sd.matrix);
    });
    imStakes.instanceMatrix.needsUpdate = true;
    imCaps.instanceMatrix.needsUpdate = true;
    imCords.instanceMatrix.needsUpdate = true;
    this.surveyAndStakesGroup.add(imStakes, imCaps, imCords);

    // (Eliminadas las antiguas jaulas de ferralla/zapatas en superficie: estamos en fase ANTES DE CIMENTAR!)

    // Hitos de control topográfico P1..P8 (marcas de aerosol amarillo/verde)
    const ptMat = new THREE.MeshBasicMaterial({ color: '#38bdf8', side: THREE.DoubleSide });
    for (const p of TOPO_CONTROL_POINTS) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.28, 16), ptMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(p.x, 0.05, p.z);
      this.surveyAndStakesGroup.add(m);
    }

    // Capa de servicios enterrados (confirmado=azul, pendiente/dudoso=ámbar en borde Sector A, fuera de servicio=gris)
    const makeBuriedBand = (pts: THREE.Vector3[], color: number) => {
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 24, 0.09, 8, false),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8 })
      );
      return tube;
    };
    // Confirmado (agua norte exterior)
    this.buriedOverlayGroup.add(
      makeBuriedBand(
        [new THREE.Vector3(-22, 0.08, -11), new THREE.Vector3(-11, 0.08, -16), new THREE.Vector3(1, 0.08, -21)],
        0x38bdf8
      )
    );
    // Pendiente / Dudoso (roza el borde norte del Sector A -> causa del hallazgo de Fase 11!)
    this.buriedOverlayGroup.add(
      makeBuriedBand(
        [
          new THREE.Vector3(-12.5, 0.08, -9.2),
          new THREE.Vector3(ACCESS_POINTS.buriedServiceSpot.x, 0.08, ACCESS_POINTS.buriedServiceSpot.z),
          new THREE.Vector3(2.5, 0.08, -7.8),
        ],
        0xf59e0b
      )
    );
    // Fuera de operación (antigua conducción sur)
    this.buriedOverlayGroup.add(
      makeBuriedBand(
        [new THREE.Vector3(-16, 0.08, 13.5), new THREE.Vector3(4, 0.08, 14.0), new THREE.Vector3(18, 0.08, 12.2)],
        0x94a3b8
      )
    );
    void materials;
  }

  /**
   * Fase 08: Barandillas de protección de borde de excavación (BATCHED en 3 InstancedMesh -> ahorro de 75+ draw calls!)
   * + Torre de acceso peatonal equipada con escalera de aluminio real Poly Haven (`phLadderMetal`) + portilla de seguridad!
   */
  private buildEdgeGuardrailsAndRampAccess(materials: MaterialLibrary, assets: AssetLoader): void {
    const galv = materials.getGalvanizedSteel();
    const toeMat = materials.getHazardStripeMaterial();

    const runs: Array<[number, number, number, number, ('danger_fall' | 'danger_machinery' | 'prohibit_suspended')?]> = [
      [-12.2, -6.9, 4.2, -6.9, 'danger_fall'],      // Borde norte Sector A
      [4.2, -6.9, 4.2, 1.6, 'danger_machinery'],    // Escalón interior
      [4.2, 1.6, 14.3, 1.6, 'danger_fall'],         // Borde norte Sector B
      [14.3, 1.6, 14.3, 11.4, 'danger_fall'],       // Borde este Sector B (frente a pasillo acopios)
      [14.3, 11.4, -3.2, 11.4, 'danger_fall'],      // Borde sur Sector B
      [-3.2, 11.4, -12.2, 9.3, 'danger_machinery'], // Borde sur Sector C
      [-12.2, -6.9, -12.2, -4.4],                   // Tramo norte borde oeste
    ];

    const railMatrices: THREE.Matrix4[] = [];
    const toeMatrices: THREE.Matrix4[] = [];
    const postMatrices: THREE.Matrix4[] = [];
    const pO = new THREE.Object3D();
    const cO = new THREE.Object3D();
    const mW = new THREE.Matrix4();

    for (const [x1, z1, x2, z2, mountSign] of runs) {
      const len = Math.hypot(x2 - x1, z2 - z1);
      const ang = Math.atan2(z2 - z1, x2 - x1);
      pO.position.set((x1 + x2) * 0.5, 0, (z1 + z2) * 0.5);
      pO.rotation.set(0, -ang, 0);
      pO.scale.set(1, 1, 1);
      pO.updateMatrix();

      // Pasamanos superior + listón intermedio
      for (const ry of [1.02, 0.56]) {
        cO.position.set(0, ry, 0);
        cO.rotation.set(0, 0, Math.PI / 2);
        cO.scale.set(1, len, 1);
        cO.updateMatrix();
        mW.multiplyMatrices(pO.matrix, cO.matrix);
        railMatrices.push(mW.clone());
      }
      // Rodapié amarillo-negro reglamentario
      cO.position.set(0, 0.09, 0);
      cO.rotation.set(0, 0, 0);
      cO.scale.set(len, 1, 1);
      cO.updateMatrix();
      mW.multiplyMatrices(pO.matrix, cO.matrix);
      toeMatrices.push(mW.clone());

      // Postes cada 2.4 m
      const posts = Math.max(2, Math.ceil(len / 2.4));
      for (let i = 0; i <= posts; i++) {
        const px = -len * 0.5 + (i / posts) * len;
        cO.position.set(px, 0.53, 0);
        cO.rotation.set(0, 0, 0);
        cO.scale.set(1, 1, 1);
        cO.updateMatrix();
        mW.multiplyMatrices(pO.matrix, cO.matrix);
        postMatrices.push(mW.clone());
      }

      // Señalización oficial española RD 485/1997 / ISO 7010 fijada directamente sobre la barandilla!
      if (mountSign && len >= 4.5) {
        const signCount = len > 12 ? 2 : 1;
        for (let s = 0; s < signCount; s++) {
          const sx = signCount === 2 ? (s === 0 ? -len * 0.26 : len * 0.26) : 0;
          const kind = signCount === 2 && s === 1 ? 'danger_machinery' : mountSign;
          const plaque = this.createMountedSign(materials, kind, 0.64, 0.48);
          const wx = (x1 + x2) * 0.5 + Math.cos(ang) * sx - Math.sin(ang) * 0.045;
          const wz = (z1 + z2) * 0.5 + Math.sin(ang) * sx + Math.cos(ang) * 0.045;
          plaque.position.set(wx, 0.78, wz);
          plaque.rotation.y = -ang;
          this.edgeGuardrailsGroup.add(plaque);
        }
      }
    }

    const imRails = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.024, 0.024, 1.0, 6), galv, railMatrices.length);
    const imToes = new THREE.InstancedMesh(new THREE.BoxGeometry(1.0, 0.16, 0.035), toeMat, toeMatrices.length);
    const imPosts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.024, 0.024, 1.06, 6), galv, postMatrices.length);
    imToes.castShadow = true;
    imToes.receiveShadow = true;
    imPosts.castShadow = true;
    railMatrices.forEach((m, i) => imRails.setMatrixAt(i, m));
    toeMatrices.forEach((m, i) => imToes.setMatrixAt(i, m));
    postMatrices.forEach((m, i) => imPosts.setMatrixAt(i, m));
    imRails.instanceMatrix.needsUpdate = true;
    imToes.instanceMatrix.needsUpdate = true;
    imPosts.instanceMatrix.needsUpdate = true;
    this.edgeGuardrailsGroup.add(imRails, imToes, imPosts);

    // Balizas ámbar parpadeantes en las esquinas críticas de acceso a rampa de excavación!
    for (const [bx, bz] of [[-12.2, -4.4], [-12.2, 9.3], [14.3, 1.6]]) {
      const bc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.065, 0.14, 10),
        new THREE.MeshStandardMaterial({ color: '#f59e0b', emissive: '#f59e0b', emissiveIntensity: 1.8, roughness: 0.2 })
      );
      bc.position.set(bx, 1.13, bz);
      this.edgeGuardrailsGroup.add(bc);
      this.beaconsAmber.push(bc);
    }

    // Señal de cargas suspendidas junto al área de grúa / descarga
    const suspSign = this.createSignBoard(materials, 'prohibit_suspended', 0.85, 0.64, 1.92);
    suspSign.position.set(-14.8, 0, -2.2);
    suspSign.rotation.y = Math.PI * 0.5;
    this.edgeGuardrailsGroup.add(suspSign);

    // Torre de acceso peatonal al foso (Referencia Tolsá) equipada con escalera de aluminio real Poly Haven + portilla abatible!
    const tower = new THREE.Group();
    for (const sx of [-0.65, 0.65]) {
      for (const sz of [-0.65, 0.65]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 2.8, 8), galv);
        p.position.set(sx, 0.7, sz);
        p.castShadow = true;
        tower.add(p);
      }
    }
    const plat = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.08, 1.35), galv);
    plat.position.y = 0.05;
    tower.add(plat);
    // Portilla amarilla de cierre automático superior
    const swingGate = new THREE.Mesh(
      new THREE.BoxGeometry(1.22, 0.88, 0.04),
      new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.45, metalness: 0.35 })
    );
    swingGate.position.set(0, 0.56, -0.65);
    tower.add(swingGate);

    const realLadder = assets.getNormalizedWhole(assets.packs.phLadderMetal, 2.55);
    if (realLadder) {
      realLadder.position.set(0, -1.92, 0.72);
      realLadder.rotation.set(-0.34, 0, 0);
      tower.add(realLadder);
    } else {
      const ladder = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.5, 0.06), toeMat);
      ladder.position.set(0, -0.7, 0.35);
      ladder.rotation.x = 0.35;
      tower.add(ladder);
    }
    tower.position.set(2.5, 0, -7.8);
    this.edgeGuardrailsGroup.add(tower);
  }

  /**
   * Fase 11: Conducción enterrada descubierta físicamente en el talud del Sector A + Bomba de achique (Foto 05!)
   */
  private buildDiscoveredServiceAndPump(materials: MaterialLibrary): void {
    const conc = materials.getConcrete();
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 3.6, 14), conc);
    pipe.rotation.z = Math.PI / 2;
    pipe.rotation.y = 0.25;
    pipe.position.set(ACCESS_POINTS.buriedServiceSpot.x, -0.85, ACCESS_POINTS.buriedServiceSpot.z);
    pipe.castShadow = true;

    const tape = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 0.04, 0.26),
      materials.getHazardStripeMaterial()
    );
    tape.rotation.y = 0.25;
    tape.position.set(ACCESS_POINTS.buriedServiceSpot.x, -0.62, ACCESS_POINTS.buriedServiceSpot.z);

    // Baliza de alerta roja en el hallazgo
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.15, 24),
      new THREE.MeshBasicMaterial({ color: '#ef4444', side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(ACCESS_POINTS.buriedServiceSpot.x, -0.5, ACCESS_POINTS.buriedServiceSpot.z);

    this.discoveredServiceGroup.add(pipe, tape, ring);

    // Bomba de achique + pozo corrugado + manguera de evacuación (fiel a la Foto 05 de Peñíscola!)
    const sumpMat = new THREE.MeshStandardMaterial({ color: '#27272a', roughness: 0.72 });
    const sump = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.9, 18), sumpMat);
    sump.position.set(-7.2, -1.1, 0.4);
    const pumpBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.48, 0.42),
      new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.35, metalness: 0.4 })
    );
    pumpBody.position.set(-13.0, 0.24, -1.2);
    pumpBody.castShadow = true;
    const hoseCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-7.2, -0.4, 0.4),
      new THREE.Vector3(-10.5, 0.08, -0.4),
      new THREE.Vector3(-13.0, 0.25, -1.2),
      new THREE.Vector3(-16.5, 0.06, -5.0),
    ]);
    const hose = new THREE.Mesh(
      new THREE.TubeGeometry(hoseCurve, 28, 0.06, 8, false),
      new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.4 })
    );
    // Halo de barro húmedo + descarga pulsante de agua en la boca de evacuación de la bomba de achique!
    const mudHalo = new THREE.Mesh(
      new THREE.CircleGeometry(1.45, 20),
      new THREE.MeshStandardMaterial({ color: '#332920', roughness: 0.25, transparent: true, opacity: 0.75, depthWrite: false })
    );
    mudHalo.rotation.x = -Math.PI / 2;
    mudHalo.position.set(-16.6, 0.055, -5.05);
    this.pumpWaterSplash = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.42, 16),
      new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.65, depthWrite: false, side: THREE.DoubleSide })
    );
    this.pumpWaterSplash.rotation.x = -Math.PI / 2;
    this.pumpWaterSplash.position.set(-16.6, 0.068, -5.05);
    this.pumpGroup.add(sump, pumpBody, hose, mudHalo, this.pumpWaterSplash);
  }

  /** Huellas de rodadura de camiones y orugas de excavadora + motas doradas de polvo mediterráneo en suspensión! */
  private buildHaulLaneRutsAndDustMotes(materials: MaterialLibrary): void {
    const truckRutTex = materials.getTireRutDecalTexture('truck');
    truckRutTex.repeat.set(1, 4);
    const truckRutMat = new THREE.MeshBasicMaterial({
      map: truckRutTex,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (let i = 0; i < VEHICLE_HAUL_TRACK.length - 1; i++) {
      const a = VEHICLE_HAUL_TRACK[i];
      const b = VEHICLE_HAUL_TRACK[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const ang = Math.atan2(b.z - a.z, b.x - a.x);
      const decal = new THREE.Mesh(new THREE.PlaneGeometry(3.2, len), truckRutMat);
      decal.rotation.x = -Math.PI / 2;
      decal.rotation.z = -ang - Math.PI / 2;
      decal.position.set((a.x + b.x) * 0.5, 0.058, (a.z + b.z) * 0.5);
      this.haulRutsGroup.add(decal);
    }

    // Huellas metálicas de orugas CAT 336 en la zona de acceso y rampa al foso
    const trackTex = materials.getTireRutDecalTexture('tracks');
    trackTex.repeat.set(1, 3);
    const trackMat = new THREE.MeshBasicMaterial({
      map: trackTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const rampTracks = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 8.8), trackMat);
    rampTracks.rotation.x = -Math.PI / 2;
    rampTracks.rotation.z = Math.PI / 2;
    rampTracks.position.set(-14.2, 0.06, 2.2);
    this.haulRutsGroup.add(rampTracks);

    // Motas doradas de polvo ambiental flotando en la luz mediterránea sobre el solar (0 impacto FPS!)
    const moteCount = 140;
    const positions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      positions[i * 3] = -18 + Math.random() * 36;
      positions[i * 3 + 1] = 0.5 + Math.random() * 5.2;
      positions[i * 3 + 2] = -14 + Math.random() * 28;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: '#fde8c2',
      size: 0.055,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.dustMotes = new THREE.Points(geo, mat);
    this.root.add(this.dustMotes);
  }

  /**
   * Capa futura de previsión: Grúa torre Liebherr del GLB real del usuario + radio de giro de 35 m (Lámina 803)
   */
  private buildFutureCraneLayer(assets: AssetLoader): void {
    const holoMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.36,
      wireframe: true,
    });

    const crane = assets.getNormalizedWhole(assets.packs.crane, 24.0, false);
    if (crane) {
      crane.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          (o as THREE.Mesh).material = holoMat;
          o.castShadow = false;
        }
      });
      crane.position.set(ACCESS_POINTS.futureCraneCenter.x, 0, ACCESS_POINTS.futureCraneCenter.z);
      crane.rotation.y = -0.35;
      this.futureCraneGroup.add(crane);
    }

    // Círculo exacto de radio = 35 m documentado en lámina 803 a ras de suelo
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(34.7, 35.0, 96),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.78, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(ACCESS_POINTS.futureCraneCenter.x, 0.14, ACCESS_POINTS.futureCraneCenter.z);
    this.futureCraneGroup.add(ring);
  }

  private buildSweepEnvelopeVisual(): void {
    // Visualización translúcida de la envolvente de giro de maquinaria (se enciende cuando la máquina opera)
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(6.8, 7.2, 48),
      new THREE.MeshBasicMaterial({ color: '#f97316', transparent: true, opacity: 0.65, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    const fill = new THREE.Mesh(
      new THREE.CircleGeometry(6.8, 48),
      new THREE.MeshBasicMaterial({ color: '#f97316', transparent: true, opacity: 0.1, side: THREE.DoubleSide })
    );
    fill.rotation.x = -Math.PI / 2;
    fill.position.y = 0.06;
    this.sweepEnvelopeVisual.add(ring, fill);
  }

  public setSweepVisual(x: number, z: number, radius: number, visible: boolean): void {
    this.sweepEnvelopeVisual.visible = visible;
    this.sweepEnvelopeVisual.position.set(x, 0, z);
    const sc = radius / 7.0;
    this.sweepEnvelopeVisual.scale.set(sc, 1, sc);
  }

  public setFutureCraneVisible(visible: boolean): void {
    this.futureCraneGroup.visible = visible;
  }

  public setBuriedOverlayVisible(visible: boolean): void {
    this.buriedOverlayGroup.visible = visible;
  }

  /**
   * Sincroniza absolutamente todos los elementos 3D y colisiones físicas con los flags de la simulación
   */
  public syncWithFlags(flags: SiteWorldFlags, gateShouldBeOpen: boolean): void {
    this.firstFenceGroup.visible = flags.firstFencePlaced && !flags.perimeterClosed;
    this.fullPerimeterGroup.visible = flags.perimeterClosed;
    this.signWrongGroup.visible = flags.signPlacedWrong && !flags.signPlacedCorrect;
    this.signCorrectGroup.visible = flags.signPlacedCorrect;
    this.vehicleGateGroup.visible = flags.gatesConfigured || flags.perimeterClosed;
    this.pedestrianGateGroup.visible = flags.gatesConfigured || flags.perimeterClosed;
    this.pedestrianDetourGroup.visible = flags.pedestrianDetourPlaced;
    this.interiorCorridorGroup.visible = flags.gatesConfigured;

    this.cabinsGroup.visible = flags.cabinsDelivered;
    this.storageGroup.visible = flags.storageAndRcdPlaced || flags.cabinsDelivered;
    this.musterAndSafetyGroup.visible = flags.cabinsDelivered;
    this.blockingPalletGroup.visible = flags.palletBlockingExit && !flags.palletRelocated;
    this.relocatedPalletGroup.visible = flags.palletRelocated;

    this.powerAndGroundGroup.visible = flags.powerBoardInstalled;
    this.waterSewerGroup.visible = flags.waterSewerInstalled;
    this.cableExposedGroup.visible = flags.powerBoardInstalled && flags.cableCrossingExposed && !flags.cableProtectorPlaced;
    this.cableProtectedGroup.visible = flags.powerBoardInstalled && flags.cableProtectorPlaced;

    // Proyector LED: encendido SOLO al atardecer/crepúsculo (jamás con haz blanco a pleno sol del mediodía!)
    this.floodlightGroup.visible = flags.powerBoardInstalled;
    const isDarkTime = flags.timeOfDay === 'dusk' || flags.timeOfDay === 'golden_hour';
    const isLightOn = flags.powerBoardInstalled && isDarkTime && !flags.lightOutageTested;
    this.floodlightSpot.intensity = isLightOn ? 32 : 0;
    this.floodlightSpot.visible = isLightOn;
    this.floodlightBeam.visible = false;
    if (flags.floodlightGlareActive && !flags.floodlightFixed) {
      // Orientado hacia Calle Ullal d'Estany (-X) generando deslumbramiento al tráfico!
      this.floodlightHead.rotation.y = -Math.PI / 2;
      this.floodlightGlareHalo.visible = isLightOn;
    } else {
      // Orientado correctamente hacia el interior del solar (+X / +Z)
      this.floodlightHead.rotation.y = Math.PI * 0.35;
      this.floodlightGlareHalo.visible = false;
    }

    // Luces interiores cálidas + apliques estancos de puerta en casetas (Hora Dorada y Atardecer!)
    const isDuskLit = flags.powerBoardInstalled && !flags.lightOutageTested && flags.timeOfDay === 'dusk';
    const isPorchLit = flags.powerBoardInstalled && !flags.lightOutageTested && isDarkTime;
    const cabinLightIntensity = isDuskLit ? 8 : 0;
    for (const pl of this.cabinInteriorLights) {
      pl.intensity = cabinLightIntensity;
      pl.visible = isDuskLit;
    }
    for (const lm of this.cabinPorchLensMats) {
      lm.emissiveIntensity = isDuskLit ? 3.4 : isPorchLit ? 1.8 : 0.05;
    }
    for (const gm of this.cabinPorchGlowMats) {
      gm.opacity = isDuskLit ? 0.78 : isPorchLit ? 0.42 : 0.0;
    }
    this.cabinsGroup.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
        if (mat && mat.roughness < 0.25 && mat.color && mat.color.b > mat.color.r * 1.15) {
          mat.emissive.set(isDuskLit ? '#f59e0b' : '#000000');
          mat.emissiveIntensity = isDuskLit ? 0.55 : 0;
        }
      }
    });

    this.surveyAndStakesGroup.visible = flags.surveyStationPlaced || flags.stakesPlaced;
    this.edgeGuardrailsGroup.visible = flags.edgeGuardrailsPlaced;
    this.discoveredServiceGroup.visible = flags.serviceIncidentTriggered;
    this.pumpGroup.visible = flags.pumpInstalled;
    this.haulRutsGroup.visible = flags.machineEnteredSite || flags.machinePositioned || flags.machineParkedForHandover;
    this.isRainyNow = flags.rainIncidentActive;
    if (this.dustMotes) {
      this.dustMotes.visible = !flags.rainIncidentActive && flags.timeOfDay !== 'dusk';
    }

    this.gateOpenTarget = gateShouldBeOpen ? 1 : 0;

    // Sincronizar colisiones físicas en Rapier para casetas, cerramiento y palé bloqueante
    if (flags.cabinsDelivered && !this.cabinCollisionAdded) {
      for (const c of CABIN_SPECS) {
        this.physics.addStaticBox(`cabin_${c.id}`, c.x, c.height / 2, c.z, c.length / 2, c.height / 2, c.width / 2, c.rotY);
      }
      this.cabinCollisionAdded = true;
    } else if (!flags.cabinsDelivered && this.cabinCollisionAdded) {
      for (const c of CABIN_SPECS) this.physics.removeStaticBox(`cabin_${c.id}`);
      this.cabinCollisionAdded = false;
    }

    if (flags.perimeterClosed && !this.perimeterCollisionAdded) {
      // Colisionadores ligeros del perímetro respetando huecos de accesos
      this.physics.addStaticBox('perim_south', 0, 1.0, 16.0, 22.0, 1.0, 0.25, 0);
      this.physics.addStaticBox('perim_west_n', -22.0, 1.0, -4.5, 0.25, 1.0, 6.8, 0);
      this.physics.addStaticBox('perim_west_s', -22.0, 1.0, 12.2, 0.25, 1.0, 3.8, 0);
      this.perimeterCollisionAdded = true;
    } else if (!flags.perimeterClosed && this.perimeterCollisionAdded) {
      this.physics.removeStaticBox('perim_south');
      this.physics.removeStaticBox('perim_west_n');
      this.physics.removeStaticBox('perim_west_s');
      this.perimeterCollisionAdded = false;
    }

    if (flags.palletBlockingExit && !flags.palletRelocated && !this.blockingPalletCollisionAdded) {
      this.physics.addStaticBox(
        'bad_pallet',
        ACCESS_POINTS.blockingPalletPos.x,
        0.5,
        ACCESS_POINTS.blockingPalletPos.z,
        0.7,
        0.5,
        0.6,
        0.35
      );
      this.blockingPalletCollisionAdded = true;
    } else if ((!flags.palletBlockingExit || flags.palletRelocated) && this.blockingPalletCollisionAdded) {
      this.physics.removeStaticBox('bad_pallet');
      this.blockingPalletCollisionAdded = false;
    }
  }

  public triggerFenceReveal(): void {
    this.fenceRevealTimer = 0;
  }

  public triggerCabinDropReveal(): void {
    this.cabinDropTimer = 0;
  }

  public update(dt: number, elapsed: number): void {
    // 0A. Montaje progresivo de vallas panel por panel (Fase 02)
    if (this.fenceRevealTimer >= 0 && this.firstFenceGroup.visible) {
      this.fenceRevealTimer += dt;
      const children = this.firstFenceGroup.children;
      let allDone = true;
      children.forEach((child, idx) => {
        const t = THREE.MathUtils.clamp((this.fenceRevealTimer - idx * 0.42) / 0.45, 0, 1);
        child.visible = t > 0.01;
        const ease = 1 - Math.pow(1 - t, 3);
        child.scale.setScalar(0.35 + 0.65 * ease);
        if (t < 1) allDone = false;
      });
      if (allDone) this.fenceRevealTimer = -1;
    }

    // 0B. Descenso progresivo de casetas modulares con grúa (Fase 04)
    if (this.cabinDropTimer >= 0 && this.cabinsGroup.visible) {
      this.cabinDropTimer += dt;
      const children = this.cabinsGroup.children;
      let allDone = true;
      children.forEach((child, idx) => {
        const t = THREE.MathUtils.clamp((this.cabinDropTimer - idx * 0.55) / 0.65, 0, 1);
        child.visible = t > 0.01;
        const ease = 1 - Math.pow(1 - t, 3);
        child.position.y = (1 - ease) * 3.8;
        if (t < 1) allDone = false;
      });
      if (allDone) this.cabinDropTimer = -1;
    }

    // Animación suave de apertura/cierre de las dos hojas del portón de Ullal d'Estany
    this.gateOpenCurrent += (this.gateOpenTarget - this.gateOpenCurrent) * Math.min(1, dt * 4.5);
    const angle = this.gateOpenCurrent * (Math.PI * 0.48);
    if (this.gateLeafLeft && this.gateLeafRight) {
      this.gateLeafLeft.rotation.y = angle;
      this.gateLeafRight.rotation.y = -angle;
    }

    // Parpadeo realista de balizas ámbar en el portón
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5.2);
    for (const b of this.beaconsAmber) {
      const m = b.material as THREE.MeshStandardMaterial;
      m.emissiveIntensity = 0.4 + pulse * 2.4;
    }

    // Pulso suave de la envolvente activa
    if (this.sweepEnvelopeVisual.visible) {
      const fill = this.sweepEnvelopeVisual.children[1] as THREE.Mesh;
      (fill.material as THREE.MeshBasicMaterial).opacity = 0.08 + 0.06 * Math.sin(elapsed * 3.5);
    }

    // Manga de viento ondeando con ráfagas reales (más enérgica bajo lluvia!)
    if (this.musterAndSafetyGroup.visible && this.windsockSegments.length > 0) {
      const windForce = this.isRainyNow ? 2.1 : 1.0;
      const baseDroop = this.isRainyNow ? -0.05 : -0.22;
      for (let i = 0; i < this.windsockSegments.length; i++) {
        const seg = this.windsockSegments[i];
        const wave = Math.sin(elapsed * 4.4 * windForce - i * 0.72);
        seg.rotation.z = baseDroop * (1 + i * 0.14) + wave * 0.09 * windForce;
        seg.rotation.y = Math.cos(elapsed * 2.8 * windForce - i * 0.55) * 0.14 * windForce;
      }
    }

    // Barrido sutil del haz láser verde de la Estación Total de Iván sobre los puntos P1–P8 del foso
    if (this.surveyAndStakesGroup.visible && this.surveyLaserPivot) {
      this.surveyLaserPivot.rotation.y = 0.72 + Math.sin(elapsed * 0.42) * 0.48;
      this.surveyLaserPivot.rotation.x = -0.10 + Math.cos(elapsed * 0.65) * 0.03;
    }

    // Pulso animado del caudal de descarga de la bomba de achique
    if (this.pumpGroup.visible && this.pumpWaterSplash) {
      const sc = 0.65 + ((elapsed * 1.8) % 1) * 1.15;
      this.pumpWaterSplash.scale.set(sc, 1, sc);
      (this.pumpWaterSplash.material as THREE.MeshBasicMaterial).opacity = Math.max(0.05, 0.72 * (1 - ((elapsed * 1.8) % 1)));
    }

    // Deriva orgánica de motas doradas de polvo mediterráneo en suspensión solar
    if (this.dustMotes && this.dustMotes.visible) {
      const pos = this.dustMotes.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i) + dt * (0.28 + (i % 5) * 0.06);
        const y = pos.getY(i) + Math.sin(elapsed * 0.9 + i * 0.7) * dt * 0.14;
        const z = pos.getZ(i) + Math.cos(elapsed * 0.7 + i * 0.5) * dt * 0.12;
        if (x > 18) x = -18;
        pos.setXYZ(i, x, THREE.MathUtils.clamp(y, 0.4, 5.5), z);
      }
      pos.needsUpdate = true;
    }
  }
}
