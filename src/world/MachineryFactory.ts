import * as THREE from 'three';
import { ACCESS_POINTS, VEHICLE_PATH_ULLAL } from '../simulation/SiteLayout';
import { MachineVariant, SectorId, Vec2 } from '../types/simulation';
import { MaterialLibrary } from './MaterialLibrary';
import { TerrainSystem } from './TerrainSystem';
import { AssetLoader } from './AssetLoader';

type DigStage =
  | 'idle'
  | 'drive_in'
  | 'relocate'
  | 'swing_test'
  | 'move_to_dig'
  | 'dig_down'
  | 'curl_fill'
  | 'lift_swing_to_truck'
  | 'dump_to_truck'
  | 'return_swing';

interface DustParticle {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  isClod?: boolean;
  isSmoke?: boolean;
  spriteMat?: THREE.SpriteMaterial;
}

interface VehicleMotion {
  curve: THREE.CatmullRomCurve3;
  length: number;
  distance: number;
  speed: number;
  maxSpeed: number;
  reverse: boolean;
}

const ULLAL_APPROACH = [
  VEHICLE_PATH_ULLAL[1],
  { x: -25.8, z: 5.5 },
  ACCESS_POINTS.vehicleGate,
  { x: -18.5, z: 5.5 },
];

const EXCAVATOR_STATIONS: Record<SectorId, Vec2> = {
  A: ACCESS_POINTS.excavatorWorkPosA,
  B: { x: 2.8, z: 12.2 },
  C: { x: -13.1, z: 8.7 },
};

const LOADING_APPROACH: Record<SectorId, Vec2[]> = {
  A: [ACCESS_POINTS.truckLoadPosA],
  B: [{ x: -17.7, z: 9.5 }, { x: -14.7, z: 12.6 }, ACCESS_POINTS.truckLoadPosB],
  C: [{ x: -17.9, z: 6.6 }, { x: -17.4, z: 9.5 }],
};

const WHEEL_RADIUS_M = 0.56;
const TRUCK_WHEELBASE_M = 4.95;
const TRACKED_TRAVEL_MPS = 1.45;
const TRUCK_TRAVEL_MPS = 2.8;

/**
 * Maquinaria Pesada Real PS5 (Draco GLB Articulados):
 *  1) Excavadora Hidráulica Caterpillar 336 (`excavator_cat336.glb`) con articulación real de
 *     `CAT_Turret`, `CAT_Boom`, `CAT_Stick` y `CAT_Bucket`, polvo real y deformación directa en `TerrainSystem`.
 *  2) Camión Volquete / Bañera 6×4 (`truck_dump.glb`) con ruedas giratorias, balizas ámbar y `DirtPile` creciente.
 *  3) Camión Grúa Palfinger (`truck_crane.glb`) con entrada real en obra, giro de pluma e izado de casetas con eslingas.
 */
export class MachineryFactory {
  public root = new THREE.Group();

  public excavatorRoot = new THREE.Group();
  private catModelGroup: THREE.Object3D | null = null;
  private catTurret: THREE.Object3D = new THREE.Group();
  private catBoom: THREE.Object3D = new THREE.Group();
  private catStick: THREE.Object3D = new THREE.Group();
  private catBucket: THREE.Object3D = new THREE.Group();
  private bucketDirtMesh!: THREE.Mesh;
  private bucketTipMarker = new THREE.Object3D();

  // Segunda variante real diferenciada (Fase 08): Retroexcavadora mixta 4×4 con estabilizadores hidráulicos!
  private backhoeModelGroup: THREE.Object3D | null = null;
  private bhTurret: THREE.Object3D | null = null;
  private bhBoom: THREE.Object3D | null = null;
  private bhStick: THREE.Object3D | null = null;
  private bhBucket: THREE.Object3D | null = null;
  private bhOutriggerL: THREE.Object3D | null = null;
  private bhOutriggerR: THREE.Object3D | null = null;
  private bhWheels: THREE.Object3D[] = [];
  private bhBucketDirtMesh: THREE.Mesh | null = null;
  private bhBucketTipMarker = new THREE.Object3D();
  private stabilizerDeploy = 0; // 0 = retraídos para traslado, 1 = apoyados en tierra para excavar

  public dumpTruckRoot = new THREE.Group();
  private dumpDirtPile: THREE.Object3D | null = null;
  private dumpWheels: THREE.Object3D[] = [];
  private dumpBeacons: THREE.MeshStandardMaterial[] = [];
  private dumpReverseMats: THREE.MeshStandardMaterial[] = [];
  private machineryWorkLightMats: THREE.MeshStandardMaterial[] = [];
  private truckBounceY = 0;
  private truckBounceVel = 0;
  private truckRollImpulse = 0;
  private exhaustTimer = 0;
  private trackDustTimer = 0;
  private pourStreamTimer = 0;
  private lowLightMode = false;

  public craneTruckRoot = new THREE.Group();
  private craneTurret: THREE.Object3D | null = null;
  private craneBoom: THREE.Object3D | null = null;
  private craneHook: THREE.Object3D | null = null;
  private craneWheels: THREE.Object3D[] = [];
  private craneCargoCabin = new THREE.Group();
  private craneCargoFences = new THREE.Group();
  private craneAnimTimer = 0;
  private craneMode: 'hidden' | 'supply_fences' | 'hoist_cabins' = 'hidden';

  public activeVariant: MachineVariant = 'crawler_excavator';
  public stage: DigStage = 'idle';
  private stageTimer = 0;
  private currentTurretYaw = 0;
  private targetTurretYaw = 0;
  private currentBoomAngle = 0;
  private targetBoomAngle = 0;
  private currentStickAngle = 0;
  private targetStickAngle = 0;
  private currentBucketAngle = 0;
  private targetBucketAngle = 0;

  private activeSector: SectorId | null = null;
  private currentDigPoint = new THREE.Vector3(-8, 0, -2);
  private bucketLoadM3 = 0;
  private sectorBucketLoads = new Map<SectorId, number>();
  public truckLoadM3 = 0;
  public readonly truckCapacityM3 = 12.0;
  private truckSector: SectorId = 'A';
  private pendingSector: SectorId | null = null;
  private truckTrip: 'outbound' | 'offsite' | 'inbound' | null = null;
  private offsiteDelay = 0;
  private excavatorMotion: VehicleMotion | null = null;
  private truckMotion: VehicleMotion | null = null;
  private craneMotion: VehicleMotion | null = null;
  private suspendedStage: DigStage | null = null;
  private swingTestElapsed = 0;
  private motionPoint = new THREE.Vector3();
  private motionTangent = new THREE.Vector3();

  private dustParticles: DustParticle[] = [];
  private dustGeo = new THREE.DodecahedronGeometry(0.14, 0);
  private dustMat = new THREE.MeshStandardMaterial({ color: '#9c7854', roughness: 0.95, transparent: true, opacity: 0.82 });
  private smokeTex?: THREE.Texture;

  public onBucketDug?: (sector: SectorId, volumeM3: number, pos: THREE.Vector3) => void;
  public onTruckDumped?: (sector: SectorId, addedM3: number, totalTruckM3: number) => void;
  public onTruckFull?: (sector: SectorId, volumeM3: number) => void;
  public onMachinePositioned?: () => void;
  public onSwingTestComplete?: () => void;
  public onSectorCompleted?: (sector: SectorId) => void;
  public onSoundEvent?: (evt: 'dig' | 'dump' | 'reverse' | 'hydraulic') => void;
  /** Guardia de estado único: jamás excava ni despacha viajes en un sector bloqueado (regresión F11!) */
  public canExcavateSector?: (sector: SectorId) => boolean;

  public build(scene: THREE.Scene, materials: MaterialLibrary, assets: AssetLoader): void {
    this.smokeTex = materials.getRadialGlowTexture('rgba(95, 102, 112, 0.65)', 'rgba(130, 138, 148, 0.14)');
    this.buildRealCat336(assets);
    this.buildRealBackhoeLoader(assets);
    this.buildRealDumpTruck(assets);
    this.buildRealCraneTruck(materials, assets);

    this.excavatorRoot.visible = false;
    this.dumpTruckRoot.visible = false;
    this.craneTruckRoot.visible = false;

    this.root.add(this.excavatorRoot, this.dumpTruckRoot, this.craneTruckRoot);
    scene.add(this.root);
  }

  private buildRealCat336(assets: AssetLoader): void {
    const catPack = assets.packs.excavatorCat336;
    if (catPack) {
      const cat = catPack.scene.clone(true);
      cat.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = o as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          // Reforzar amarillo Caterpillar industrial vibrante sobre cualquier textura pálida!
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            const sm = mat as THREE.MeshStandardMaterial;
            if (!sm) continue;
            if (/Material_12|Material_13|Material_17|yellow/i.test(sm.name)) {
              sm.color.set('#f5a600');
              sm.roughness = 0.30;
              sm.metalness = 0.22;
            }
          }
        }
      });
      this.catModelGroup = cat;
      this.excavatorRoot.add(cat);
      this.catTurret = cat.getObjectByName('CAT_Turret') ?? this.catTurret;
      this.catBoom = cat.getObjectByName('CAT_Boom') ?? this.catBoom;
      this.catStick = cat.getObjectByName('CAT_Stick') ?? this.catStick;
      this.catBucket = cat.getObjectByName('CAT_Bucket') ?? this.catBucket;
    }

    // Montón de tierra real dentro del cazo de la CAT 336 + marcador de punta para partículas de polvo
    this.bucketDirtMesh = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.62, 1),
      new THREE.MeshStandardMaterial({ color: '#7a5233', roughness: 0.96 })
    );
    this.bucketDirtMesh.scale.set(1.25, 0.72, 1.05);
    this.bucketDirtMesh.position.set(0, -0.55, 0.45);
    this.bucketDirtMesh.visible = false;
    this.catBucket.add(this.bucketDirtMesh);

    this.bucketTipMarker.position.set(0, -0.95, 0.55);
    this.catBucket.add(this.bucketTipMarker);

    // Focos LED de trabajo en cabina y pluma de la CAT 336 (activos al atardecer/lluvia!)
    const workLedMat = new THREE.MeshStandardMaterial({
      color: '#fffbeb',
      emissive: '#fef3c7',
      emissiveIntensity: 0.45,
      roughness: 0.2,
    });
    this.machineryWorkLightMats.push(workLedMat);
    const ledGeo = new THREE.BoxGeometry(0.22, 0.12, 0.08);
    const cabLedL = new THREE.Mesh(ledGeo, workLedMat);
    cabLedL.position.set(-0.62, 2.55, 1.48);
    const cabLedR = new THREE.Mesh(ledGeo, workLedMat);
    cabLedR.position.set(-0.22, 2.55, 1.48);
    this.catTurret.add(cabLedL, cabLedR);
  }

  private buildRealBackhoeLoader(assets: AssetLoader): void {
    const bhPack = assets.packs.backhoeLoader;
    if (!bhPack) return;
    const bh = bhPack.scene.clone(true);
    bh.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
      if (o.name.startsWith('Wheel_') && !o.name.endsWith('_Tire')) {
        this.bhWheels.push(o);
      }
    });
    this.bhTurret = bh.getObjectByName('CAT_Turret') ?? null;
    this.bhBoom = bh.getObjectByName('CAT_Boom') ?? null;
    this.bhStick = bh.getObjectByName('CAT_Stick') ?? null;
    this.bhBucket = bh.getObjectByName('CAT_Bucket') ?? null;
    this.bhOutriggerL = bh.getObjectByName('Outrigger_L') ?? null;
    this.bhOutriggerR = bh.getObjectByName('Outrigger_R') ?? null;

    if (this.bhBucket) {
      this.bhBucketDirtMesh = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.36, 1),
        new THREE.MeshStandardMaterial({ color: '#7a5233', roughness: 0.96 })
      );
      this.bhBucketDirtMesh.scale.set(1.15, 0.68, 0.95);
      this.bhBucketDirtMesh.position.set(0, -0.28, -0.25);
      this.bhBucketDirtMesh.visible = false;
      this.bhBucket.add(this.bhBucketDirtMesh);

      this.bhBucketTipMarker.position.set(0, -0.55, -0.35);
      this.bhBucket.add(this.bhBucketTipMarker);
    }

    bh.visible = false;
    this.backhoeModelGroup = bh;
    this.excavatorRoot.add(bh);
  }

  private buildRealDumpTruck(assets: AssetLoader): void {
    const dumpPack = assets.packs.truckDump;
    if (dumpPack) {
      const truck = dumpPack.scene.clone(true);
      truck.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          if (o.name.includes('Truck_Beacon')) {
            const m = ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).clone();
            (o as THREE.Mesh).material = m;
            this.dumpBeacons.push(m);
          }
        }
        if (o.name.startsWith('Wheel_') && o.children.length > 0) {
          this.dumpWheels.push(o);
        }
        if (o.name === 'DirtPile') {
          this.dumpDirtPile = o;
          o.visible = false;
        }
      });
      this.dumpTruckRoot.add(truck);
    }

    // Faros LED delanteros + Pilotos blancos de marcha atrás del camión bañera 6×4!
    const headMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#eef6ff',
      emissiveIntensity: 0.55,
      roughness: 0.18,
    });
    const revMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: '#ffffff',
      emissiveIntensity: 0.1,
      roughness: 0.2,
    });
    this.machineryWorkLightMats.push(headMat);
    this.dumpReverseMats.push(revMat);
    const lampGeo = new THREE.BoxGeometry(0.28, 0.12, 0.06);
    for (const sx of [-0.95, 0.95]) {
      const hl = new THREE.Mesh(lampGeo, headMat);
      hl.position.set(sx, 0.88, 3.62);
      const rl = new THREE.Mesh(lampGeo, revMat);
      rl.position.set(sx * 0.88, 0.95, -3.55);
      this.dumpTruckRoot.add(hl, rl);
    }
  }

  private buildRealCraneTruck(materials: MaterialLibrary, assets: AssetLoader): void {
    const cranePack = assets.packs.truckCrane;
    if (cranePack) {
      const truck = cranePack.scene.clone(true);
      truck.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
        if (o.name.startsWith('Wheel_') && o.children.length > 0) this.craneWheels.push(o);
      });
      this.craneTurret = truck.getObjectByName('CraneTurret') ?? null;
      this.craneBoom = truck.getObjectByName('CraneBoom') ?? null;
      this.craneHook = truck.getObjectByName('CraneHook') ?? null;
      this.craneTruckRoot.add(truck);
    }

    // 1. Carga suspendida en eslingas para Fase 04: Caseta modular 2K PBR real (`site_cabin_real.glb`) colgada con 4 eslingas!
    const cabinPack = assets.packs.siteCabinReal;
    if (cabinPack) {
      const hoisted = cabinPack.scene.clone(true);
      hoisted.scale.set(3.7 / 6.0, 1.0, 1.0);
      hoisted.rotation.y = Math.PI / 2;
      hoisted.position.set(0, -4.45, 0);
      this.craneCargoCabin.add(hoisted);
    } else {
      const cabinBody = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 2.5, 3.7),
        materials.getCabinCorrugatedPanel('#eef0ec')
      );
      cabinBody.position.set(0, -3.1, 0);
      cabinBody.castShadow = true;
      this.craneCargoCabin.add(cabinBody);
    }
    const slingMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.85, roughness: 0.35 });
    for (const [sx, sz] of [[-1.1, -1.6], [1.1, -1.6], [-1.1, 1.6], [1.1, 1.6]]) {
      const sling = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 2.35, 6), slingMat);
      sling.position.set(sx * 0.5, -0.95, sz * 0.5);
      sling.rotation.z = sx > 0 ? 0.42 : -0.42;
      sling.rotation.x = sz > 0 ? -0.52 : 0.52;
      this.craneCargoCabin.add(sling);
    }
    this.craneCargoCabin.visible = false;
    if (this.craneHook) {
      this.craneHook.add(this.craneCargoCabin);
    } else {
      this.craneTruckRoot.add(this.craneCargoCabin);
    }

    // 2. Carga sobre plataforma para Fase 02: Paquete de vallas galvanizadas + bases de hormigón
    const bundle = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.95, 3.6),
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.72, roughness: 0.38 })
    );
    bundle.position.set(0, 1.72, -1.85);
    bundle.castShadow = true;
    const basesStack = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.45, 1.3),
      materials.getConcrete(2, 2)
    );
    basesStack.position.set(0, 2.42, -1.4);
    this.craneCargoFences.add(bundle, basesStack);
    this.craneCargoFences.visible = false;
    this.craneTruckRoot.add(this.craneCargoFences);
  }

  public setMachineVariant(variant: MachineVariant): void {
    this.activeVariant = variant;
    const isBackhoe = variant === 'backhoe_loader' && !!this.backhoeModelGroup;
    if (this.catModelGroup) this.catModelGroup.visible = !isBackhoe;
    if (this.backhoeModelGroup) this.backhoeModelGroup.visible = isBackhoe;
  }

  /**
   * Cinemática inversa planar 2D coherente (alcance horizontal + cota vertical -> ángulos hidráulicos reales):
   * garantiza que los dientes del cazo desciendan hasta la cota exacta del terreno en `dig_down`
   * y se eleven con claridad sobre la bañera del camión en `dump_to_truck`.
   */
  private solveReachAngles(
    targetWorld: THREE.Vector3,
    phase: 'approach' | 'dig' | 'curl' | 'lift_truck' | 'dump_truck'
  ): { boom: number; stick: number; bucket: number } {
    const dx = targetWorld.x - this.excavatorRoot.position.x;
    const dz = targetWorld.z - this.excavatorRoot.position.z;
    const horizDist = Math.hypot(dx, dz);
    const dy = targetWorld.y - this.excavatorRoot.position.y;
    const reachFactor = THREE.MathUtils.clamp((horizDist - 3.6) / 5.4, 0, 1);
    const depthFactor = THREE.MathUtils.clamp(-dy / 2.4, -0.25, 1.15);

    if (phase === 'approach') {
      return {
        boom: THREE.MathUtils.lerp(0.02, 0.16, depthFactor) - reachFactor * 0.08,
        stick: THREE.MathUtils.lerp(-0.08, -0.34, reachFactor),
        bucket: -0.22,
      };
    }
    if (phase === 'dig') {
      return {
        boom: THREE.MathUtils.clamp(0.18 + depthFactor * 0.24 - reachFactor * 0.06, 0.12, 0.46),
        stick: THREE.MathUtils.clamp(0.24 - reachFactor * 0.36 + depthFactor * 0.08, -0.22, 0.36),
        bucket: THREE.MathUtils.clamp(0.32 + depthFactor * 0.16, 0.26, 0.56),
      };
    }
    if (phase === 'curl') {
      return {
        boom: -0.22 - depthFactor * 0.06,
        stick: 0.26 - reachFactor * 0.12,
        bucket: 0.62,
      };
    }
    if (phase === 'lift_truck') {
      const truckReach = THREE.MathUtils.clamp((horizDist - 4.2) / 4.8, 0, 1);
      return {
        boom: -0.28 - truckReach * 0.06,
        stick: THREE.MathUtils.lerp(0.06, -0.26, truckReach),
        bucket: 0.48,
      };
    }
    // dump_truck
    const truckReach = THREE.MathUtils.clamp((horizDist - 4.2) / 4.8, 0, 1);
    return {
      boom: -0.24 - truckReach * 0.04,
      stick: THREE.MathUtils.lerp(0.04, -0.28, truckReach),
      bucket: -0.52,
    };
  }

  private setBucketDirtVisible(v: boolean): void {
    this.bucketDirtMesh.visible = v;
    if (this.bhBucketDirtMesh) this.bhBucketDirtMesh.visible = v;
  }

  private getActiveBucketTipWorld(out = new THREE.Vector3()): THREE.Vector3 {
    if (this.activeVariant === 'backhoe_loader' && this.bhBucket) {
      return this.bhBucketTipMarker.getWorldPosition(out);
    }
    return this.bucketTipMarker.getWorldPosition(out);
  }

  private makeMotion(points: readonly Vec2[], maxSpeed: number, reverse = false): VehicleMotion | null {
    const positions: THREE.Vector3[] = [];
    for (const point of points) {
      const last = positions.at(-1);
      if (!last || Math.hypot(last.x - point.x, last.z - point.z) > 0.025) {
        positions.push(new THREE.Vector3(point.x, 0, point.z));
      }
    }
    if (positions.length < 2) return null;
    const curve = new THREE.CatmullRomCurve3(positions);
    return { curve, length: curve.getLength(), distance: 0, speed: 0, maxSpeed, reverse };
  }

  private followGround(root: THREE.Object3D, terrain: TerrainSystem, yaw: number, halfSpan: number, halfWidth: number): void {
    const { x, z } = root.position;
    const fx = Math.sin(yaw) * halfSpan;
    const fz = Math.cos(yaw) * halfSpan;
    const sx = Math.cos(yaw) * halfWidth;
    const sz = -Math.sin(yaw) * halfWidth;
    const frontRight = terrain.getHeightAt(x + fx + sx, z + fz + sz);
    const frontLeft = terrain.getHeightAt(x + fx - sx, z + fz - sz);
    const rearRight = terrain.getHeightAt(x - fx + sx, z - fz + sz);
    const rearLeft = terrain.getHeightAt(x - fx - sx, z - fz - sz);
    root.position.y = (frontRight + frontLeft + rearRight + rearLeft) * 0.25;
    const pitch = -Math.atan2(frontRight + frontLeft - rearRight - rearLeft, 4 * halfSpan);
    const roll = Math.atan2(frontRight + rearRight - frontLeft - rearLeft, 4 * halfWidth);
    root.rotation.set(pitch, yaw, roll, 'YXZ');
  }

  private advanceMotion(
    root: THREE.Object3D,
    motion: VehicleMotion,
    terrain: TerrainSystem,
    dt: number,
    wheels?: readonly THREE.Object3D[]
  ): boolean {
    const remaining = motion.length - motion.distance;
    const brakeMps2 = 1.35;
    const targetSpeed = Math.min(motion.maxSpeed, Math.sqrt(2 * brakeMps2 * remaining));
    motion.speed += THREE.MathUtils.clamp(targetSpeed - motion.speed, -brakeMps2 * dt, dt * 0.95);
    const step = Math.min(remaining, motion.speed * dt);
    motion.distance += step;
    const progress = motion.distance / motion.length;
    motion.curve.getPointAt(progress, this.motionPoint);
    motion.curve.getTangentAt(progress, this.motionTangent);
    const yaw = Math.atan2(this.motionTangent.x, this.motionTangent.z) + (motion.reverse ? Math.PI : 0);
    const yawDelta = Math.atan2(Math.sin(yaw - root.rotation.y), Math.cos(yaw - root.rotation.y));
    const resolvedYaw = root.rotation.y + THREE.MathUtils.clamp(yawDelta, -dt * 1.4, dt * 1.4);
    root.position.x = this.motionPoint.x;
    root.position.z = this.motionPoint.z;
    this.followGround(root, terrain, resolvedYaw, wheels ? TRUCK_WHEELBASE_M * 0.5 : 2.0, wheels ? 1.12 : 1.4);
    if (wheels) {
      const signedStep = motion.reverse ? -step : step;
      const steeringAngle = THREE.MathUtils.clamp(Math.atan2(yawDelta * TRUCK_WHEELBASE_M, Math.max(0.01, step)), -0.5, 0.5);
      for (const wheel of wheels) {
        wheel.rotation.order = 'YXZ';
        wheel.rotation.x = (wheel.rotation.x + signedStep / WHEEL_RADIUS_M) % (Math.PI * 2);
        wheel.rotation.y = wheel.name.startsWith('Wheel_F_') ? steeringAngle * (motion.reverse ? -1 : 1) : 0;
      }
    }
    if (remaining <= step + 0.001 && Math.abs(yawDelta) < 0.04) {
      for (const wheel of wheels ?? []) wheel.rotation.y = 0;
      return true;
    }
    return false;
  }

  private truckRoute(sector: SectorId): Vec2[] {
    return [...ULLAL_APPROACH, ...LOADING_APPROACH[sector]];
  }

  private dispatchLoadedTruck(): void {
    const route = this.truckRoute(this.truckSector).reverse();
    route[0] = this.dumpTruckRoot.position;
    this.truckMotion = this.makeMotion(route, TRUCK_TRAVEL_MPS, true);
    this.truckTrip = 'outbound';
    this.onSoundEvent?.('reverse');
  }

  /**
   * Cinemática de Fase 02: camión de suministro llega por Calle Ullal d'Estany con vallas y bases!
   */
  public startSupplyFencesArrival(): void {
    this.craneMode = 'supply_fences';
    this.craneAnimTimer = 0;
    this.craneTruckRoot.visible = true;
    this.craneCargoCabin.visible = false;
    this.craneCargoFences.visible = true;
    this.craneTruckRoot.position.set(-26.3, 0.02, 26.0);
    this.craneTruckRoot.rotation.y = Math.PI; // Circulando hacia el norte (-Z) por Ullal d'Estany
    this.craneMotion = this.makeMotion([this.craneTruckRoot.position, { x: -26.3, z: -4.0 }], 5.2);
    if (this.craneTurret) this.craneTurret.rotation.y = 0;
    this.onSoundEvent?.('reverse');
  }

  /**
   * Cinemática de Fase 04: camión grúa Palfinger entra por el portón abierto e iza las casetas modulares!
   */
  public setCraneTruckDeliveryActive(active: boolean): void {
    if (!active) {
      this.craneMode = 'hidden';
      this.craneTruckRoot.visible = false;
      this.craneCargoCabin.visible = false;
      this.craneCargoFences.visible = false;
      this.craneMotion = null;
      return;
    }
    this.craneMode = 'hoist_cabins';
    this.craneAnimTimer = 0;
    this.craneTruckRoot.visible = true;
    this.craneCargoFences.visible = false;
    this.craneCargoCabin.visible = false;
    this.craneCargoCabin.position.y = 0.25;
    this.craneTruckRoot.position.set(-27.0, 0.04, 5.5);
    this.craneTruckRoot.rotation.y = Math.PI * 0.5; // Entrando por el portón de Ullal hacia +X!
    this.craneMotion = this.makeMotion([
      this.craneTruckRoot.position,
      ACCESS_POINTS.vehicleGate,
      { x: -18.5, z: 5.5 },
      { x: -15.5, z: 1.6 },
      { x: -14.8, z: -3.8 },
    ], TRUCK_TRAVEL_MPS);
  }

  /**
   * Fase 09: Entrada física real de la CAT 336 y el camión bañera 6×4 a través del portón de Ullal!
   */
  public placeForPhase9(terrain: TerrainSystem, animatedEntry = false): void {
    if (animatedEntry && this.suspendedStage === 'drive_in') {
      this.stage = 'drive_in';
      this.suspendedStage = null;
      return;
    }
    if (animatedEntry && this.stage === 'drive_in') return;
    this.excavatorRoot.visible = true;
    this.dumpTruckRoot.visible = true;
    const ex = ACCESS_POINTS.excavatorWorkPosA.x;
    const ez = ACCESS_POINTS.excavatorWorkPosA.z;
    const tx = ACCESS_POINTS.truckLoadPosA.x;
    const tz = ACCESS_POINTS.truckLoadPosA.z;
    this.clearWorkCycle();
    this.truckSector = 'A';

    if (animatedEntry) {
      this.stage = 'drive_in';
      this.excavatorRoot.position.set(-26.5, 0.04, 5.5);
      this.excavatorRoot.rotation.y = Math.PI * 0.5;
      this.excavatorMotion = this.makeMotion([
        this.excavatorRoot.position,
        ACCESS_POINTS.vehicleGate,
        { x: -18.5, z: 5.5 },
        { x: -13.6, z: 4.7 },
        EXCAVATOR_STATIONS.A,
      ], TRACKED_TRAVEL_MPS);
      const truckRoute = [VEHICLE_PATH_ULLAL[0], ...this.truckRoute('A')];
      this.dumpTruckRoot.position.set(truckRoute[0].x, 0.04, truckRoute[0].z);
      this.dumpTruckRoot.rotation.y = Math.atan2(truckRoute[1].x - truckRoute[0].x, truckRoute[1].z - truckRoute[0].z);
      this.truckMotion = this.makeMotion(truckRoute, TRUCK_TRAVEL_MPS);
    } else {
      this.excavatorRoot.position.set(ex, 0, ez);
      this.followGround(this.excavatorRoot, terrain, Math.PI * 0.42, 2, 1.4);
      this.dumpTruckRoot.position.set(tx, 0, tz);
      this.followGround(this.dumpTruckRoot, terrain, Math.atan2(tx + 18.5, tz - 5.5), TRUCK_WHEELBASE_M * 0.5, 1.12);
    }
  }

  public parkForHandover(terrain: TerrainSystem): void {
    this.clearWorkCycle();
    this.excavatorRoot.visible = true;
    const px = ACCESS_POINTS.excavatorParkPos.x;
    const pz = ACCESS_POINTS.excavatorParkPos.z;
    this.excavatorRoot.position.set(px, terrain.getHeightAt(px, pz), pz);
    // Orientada hacia el interior noreste de la parcela con brazo recogido: > 4,0 m de resguardo respecto al cerramiento!
    this.excavatorRoot.rotation.set(0, Math.PI * 0.38, 0, 'YXZ');
    this.currentTurretYaw = this.targetTurretYaw = 0;
    this.currentBoomAngle = this.targetBoomAngle = -0.34;
    this.currentStickAngle = this.targetStickAngle = 0.58;
    this.currentBucketAngle = this.targetBucketAngle = 0.26;
  }

  public startSwingTest(): void {
    this.stage = 'swing_test';
    this.swingTestElapsed = 0;
    this.onSoundEvent?.('hydraulic');
  }

  private clearWorkCycle(): void {
    this.stage = 'idle';
    this.activeSector = null;
    this.pendingSector = null;
    this.suspendedStage = null;
    this.truckTrip = null;
    this.truckMotion = null;
    this.excavatorMotion = null;
    this.truckLoadM3 = 0;
    this.bucketLoadM3 = 0;
    this.sectorBucketLoads.clear();
    this.setBucketDirtVisible(false);
    this.updateTruckDirtVisual();
  }

  public reset(): void {
    this.clearWorkCycle();
    this.excavatorRoot.visible = false;
    this.dumpTruckRoot.visible = false;
    this.setCraneTruckDeliveryActive(false);
    this.currentTurretYaw = this.targetTurretYaw = 0;
    this.currentBoomAngle = this.targetBoomAngle = 0;
    this.currentStickAngle = this.targetStickAngle = 0;
    this.currentBucketAngle = this.targetBucketAngle = 0;
    for (const particle of this.dustParticles) {
      this.root.remove(particle.mesh);
      if (particle.spriteMat) particle.spriteMat.dispose();
      else if ((particle.mesh as THREE.Mesh).material) ((particle.mesh as THREE.Mesh).material as THREE.Material).dispose();
    }
    this.dustParticles.length = 0;
  }

  public startExcavatingSector(sector: SectorId, _terrain: TerrainSystem): void {
    if (this.canExcavateSector && !this.canExcavateSector(sector)) {
      this.stopImmediately();
      return;
    }
    if (this.activeSector === sector) {
      if (this.suspendedStage) {
        this.stage = this.suspendedStage;
        this.suspendedStage = null;
      }
      return;
    }
    if (this.activeSector && this.bucketLoadM3 > 0) this.sectorBucketLoads.set(this.activeSector, this.bucketLoadM3);
    this.activeSector = sector;
    this.excavatorRoot.visible = true;
    this.dumpTruckRoot.visible = true;
    this.suspendedStage = null;
    this.stageTimer = 0;
    this.bucketLoadM3 = this.sectorBucketLoads.get(sector) ?? 0;
    this.sectorBucketLoads.delete(sector);
    this.setBucketDirtVisible(this.bucketLoadM3 > 0);
    const station = EXCAVATOR_STATIONS[sector];
    const position = this.excavatorRoot.position;
    if (Math.hypot(station.x - position.x, station.z - position.z) < 0.05 && this.truckSector === sector && !this.truckTrip) {
      this.stage = this.bucketLoadM3 > 0 ? 'lift_swing_to_truck' : 'move_to_dig';
      return;
    }
    this.stage = 'relocate';
    this.pendingSector = sector;
    this.targetTurretYaw = 0;
    this.targetBoomAngle = -0.12;
    this.targetStickAngle = 0;
    // Corredor seguro de traslado interior (x = -13.8): respeta 4,7 m de resguardo respecto a la zona segura de observación (-18.5, -4.5)!
    this.excavatorMotion = Math.hypot(station.x - position.x, station.z - position.z) < 0.05 ? null : this.makeMotion([
      position,
      { x: -13.8, z: position.z },
      { x: -13.8, z: station.z },
      station,
    ], TRACKED_TRAVEL_MPS);
    if (!this.truckTrip) this.dispatchLoadedTruck();
  }

  public stopImmediately(): void {
    if (this.stage !== 'idle') this.suspendedStage = this.stage;
    this.stage = 'idle';
    this.targetTurretYaw = this.currentTurretYaw;
    this.targetBoomAngle = this.currentBoomAngle;
    this.targetStickAngle = this.currentStickAngle;
    this.targetBucketAngle = this.currentBucketAngle;
    if (this.excavatorMotion) this.excavatorMotion.speed = 0;
    if (this.truckMotion) this.truckMotion.speed = 0;
  }

  private spawnDustBurst(worldPos: THREE.Vector3, count = 20): void {
    for (let i = 0; i < count; i++) {
      const isClod = i % 3 === 0;
      const mat = this.dustMat.clone();
      if (isClod) {
        mat.color.set('#5e3b22');
        mat.transparent = false;
        mat.opacity = 1.0;
      } else {
        mat.color.set('#bfa27c');
        mat.opacity = 0.72;
      }
      const m = new THREE.Mesh(this.dustGeo, mat);
      m.position.copy(worldPos).add(
        new THREE.Vector3((Math.random() - 0.5) * 0.95, Math.random() * 0.45, (Math.random() - 0.5) * 0.95)
      );
      m.scale.setScalar(isClod ? 0.45 + Math.random() * 0.55 : 0.75 + Math.random() * 1.45);
      m.castShadow = isClod;
      this.root.add(m);
      this.dustParticles.push({
        mesh: m,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * (isClod ? 3.2 : 2.3),
          isClod ? 2.4 + Math.random() * 2.4 : 1.5 + Math.random() * 2.2,
          (Math.random() - 0.5) * (isClod ? 3.2 : 2.3)
        ),
        life: 0,
        maxLife: isClod ? 0.95 + Math.random() * 0.45 : 0.85 + Math.random() * 0.65,
        isClod,
      });
    }
  }

  private updateTruckDirtVisual(): void {
    if (!this.dumpDirtPile) return;
    const ratio = Math.min(1, this.truckLoadM3 / this.truckCapacityM3);
    this.dumpDirtPile.visible = ratio > 0.03;
    this.dumpDirtPile.scale.set(1.0, Math.max(0.15, ratio * 1.15), 1.0);
  }

  private updateTruckTrip(dt: number, terrain: TerrainSystem): void {
    if (this.truckTrip === 'offsite') {
      this.offsiteDelay = Math.max(0, this.offsiteDelay - dt);
      if (this.offsiteDelay === 0 && !this.excavatorMotion) {
        this.truckSector = this.pendingSector ?? this.truckSector;
        this.truckMotion = this.makeMotion(this.truckRoute(this.truckSector), TRUCK_TRAVEL_MPS);
        this.truckTrip = 'inbound';
      }
      return;
    }
    if (!this.truckMotion || !this.advanceMotion(this.dumpTruckRoot, this.truckMotion, terrain, dt, this.dumpWheels)) return;
    this.truckMotion = null;
    if (this.truckTrip === 'outbound') {
      const load = this.truckLoadM3;
      this.truckLoadM3 = 0;
      this.truckTrip = 'offsite';
      this.offsiteDelay = 1.5;
      this.updateTruckDirtVisual();
      if (load > 0) this.onTruckFull?.(this.truckSector, load);
      this.onTruckDumped?.(this.truckSector, 0, 0);
    } else if (this.pendingSector && (this.pendingSector !== this.truckSector || this.excavatorMotion)) {
      this.dispatchLoadedTruck();
    } else {
      this.truckTrip = null;
    }
  }

  public setLowLightMode(active: boolean): void {
    this.lowLightMode = active;
    for (const m of this.machineryWorkLightMats) {
      m.emissiveIntensity = active ? 3.8 : 0.55;
    }
  }

  /** Posiciona instantáneamente el Camión Grúa Palfinger rojo 6×4 dentro del solar en plena maniobra de izado (demo Fase 04!) */
  public placeCraneForPhase4Demo(terrain: TerrainSystem): void {
    this.craneMode = 'hoist_cabins';
    this.craneAnimTimer = 0.2;
    this.craneTruckRoot.visible = true;
    this.craneCargoFences.visible = false;
    this.craneCargoCabin.visible = true;
    this.craneCargoCabin.position.set(0, -0.35, 0);
    this.craneMotion = null;
    this.craneTruckRoot.position.set(-14.2, 0.04, -3.8);
    this.followGround(this.craneTruckRoot, terrain, Math.PI * 0.48, TRUCK_WHEELBASE_M * 0.5, 1.12);
    if (this.craneTurret) this.craneTurret.rotation.y = 0.65;
    if (this.craneBoom) this.craneBoom.rotation.x = 0.10;
  }

  /** Emite volutas suaves de humo diésel volumétrico (Sprites radiales suaves, cero polígonos facetados!) */
  private spawnExhaustPuff(worldPos: THREE.Vector3, heavy: boolean): void {
    if (this.dustParticles.length > 90 || !this.smokeTex) return;
    const sMat = new THREE.SpriteMaterial({
      map: this.smokeTex,
      color: heavy ? '#4a4f57' : '#7a828c',
      transparent: true,
      opacity: heavy ? 0.34 : 0.16,
      depthWrite: false,
      rotation: Math.random() * Math.PI * 2,
    });
    const spr = new THREE.Sprite(sMat);
    spr.position.copy(worldPos);
    const sz = heavy ? 0.62 : 0.40;
    spr.scale.set(sz, sz, 1);
    this.root.add(spr);
    this.dustParticles.push({
      mesh: spr,
      spriteMat: sMat,
      vel: new THREE.Vector3((Math.random() - 0.5) * 0.42 + 0.38, heavy ? 1.85 : 1.25, (Math.random() - 0.5) * 0.42),
      life: 0,
      maxLife: heavy ? 1.55 : 1.05,
      isSmoke: true,
    });
  }

  /** Emite un chorro continuo de tierra/grava cayendo desde la boca del cazo hacia la caja del camión */
  private spawnPourClod(worldPos: THREE.Vector3): void {
    if (this.dustParticles.length > 95) return;
    const mat = this.dustMat.clone();
    const isClod = Math.random() > 0.35;
    mat.color.set(isClod ? '#624026' : '#c0a27c');
    mat.transparent = !isClod;
    mat.opacity = isClod ? 1.0 : 0.62;
    const m = new THREE.Mesh(this.dustGeo, mat);
    m.position.copy(worldPos).add(new THREE.Vector3((Math.random() - 0.5) * 0.45, 0, (Math.random() - 0.5) * 0.45));
    m.scale.setScalar(isClod ? 0.35 + Math.random() * 0.35 : 0.7 + Math.random() * 0.8);
    m.castShadow = false;
    this.root.add(m);
    this.dustParticles.push({
      mesh: m,
      vel: new THREE.Vector3((Math.random() - 0.5) * 0.9, -1.6 - Math.random() * 1.4, (Math.random() - 0.5) * 0.9),
      life: 0,
      maxLife: 0.72,
      isClod,
    });
  }

  public update(dt: number, elapsed: number, terrain: TerrainSystem, leaveTrimBumpInB: boolean): void {
    // 1. Cinemáticas reales del Camión Grúa Palfinger + balanceo pendular físico de la caseta en eslingas!
    if (this.craneTruckRoot.visible && this.craneMode !== 'hidden') {
      if (this.craneMotion) {
        if (this.advanceMotion(this.craneTruckRoot, this.craneMotion, terrain, dt, this.craneWheels)) {
          this.craneMotion = null;
          if (this.craneMode === 'hoist_cabins') {
            this.craneCargoCabin.visible = true;
            this.onSoundEvent?.('hydraulic');
          }
        }
      } else {
        this.craneAnimTimer += dt;
        if (this.craneMode === 'supply_fences' && this.craneTurret) {
          this.craneTurret.rotation.y = Math.sin(this.craneAnimTimer * 0.8) * 0.65;
        } else if (this.craneMode === 'hoist_cabins') {
          const targetYaw = 0.65 + Math.sin(this.craneAnimTimer * 0.42) * 0.48;
          if (this.craneTurret) this.craneTurret.rotation.y = THREE.MathUtils.damp(this.craneTurret.rotation.y, targetYaw, 1.5, dt);
          const boomPitch = 0.08 + Math.sin(this.craneAnimTimer * 0.36) * 0.06;
          if (this.craneBoom) this.craneBoom.rotation.x = boomPitch;
          this.craneCargoCabin.position.y = -0.35 - Math.abs(Math.sin(this.craneAnimTimer * 0.35)) * 0.85;
          // Compensar exactamente el ángulo de la pluma para colgar 100% a plomo por gravedad + balanceo pendular suave!
          this.craneCargoCabin.rotation.z = Math.cos(this.craneAnimTimer * 1.55) * 0.022;
          this.craneCargoCabin.rotation.x = -boomPitch + Math.sin(this.craneAnimTimer * 1.15) * 0.014;
        }
      }
    }

    // 2. Parpadeo de balizas ámbar + luces blancas de marcha atrás + rebote físico de suspensión del camión bañera 6×4!
    if (this.dumpTruckRoot.visible) {
      const pulse = 0.4 + 2.4 * (0.5 + 0.5 * Math.sin(elapsed * 7.2));
      for (const bm of this.dumpBeacons) bm.emissiveIntensity = pulse;
      const reversing = !!(this.truckMotion && this.truckMotion.reverse);
      for (const rm of this.dumpReverseMats) rm.emissiveIntensity = reversing ? 4.4 : this.lowLightMode ? 0.25 : 0.08;
      // Física de suspensión amortiguada al recibir 2,5 t de tierra en la caja
      if (Math.abs(this.truckBounceY) > 0.001 || Math.abs(this.truckBounceVel) > 0.001) {
        const springAcc = -this.truckBounceY * 42 - this.truckBounceVel * 7.5;
        this.truckBounceVel += springAcc * dt;
        this.truckBounceY += this.truckBounceVel * dt;
        this.truckRollImpulse *= Math.max(0, 1 - dt * 5.2);
        this.dumpTruckRoot.position.y += this.truckBounceY;
        this.dumpTruckRoot.rotation.z += this.truckRollImpulse;
      }
    }

    // 2B. Humo diésel realista del tubo de escape (CAT 336 + Camión Bañera) y polvo tras las orugas al trasladarse!
    const excavatorWorking = this.excavatorRoot.visible && this.stage !== 'idle';
    this.exhaustTimer += dt;
    if (this.exhaustTimer > (excavatorWorking ? 0.24 : 0.65)) {
      this.exhaustTimer = 0;
      if (this.excavatorRoot.visible) {
        const exStack = new THREE.Vector3(-0.55, 2.95, -1.55).applyMatrix4(this.catTurret.matrixWorld);
        this.spawnExhaustPuff(exStack, excavatorWorking);
      }
      if (this.dumpTruckRoot.visible && (this.truckMotion || excavatorWorking)) {
        const trStack = new THREE.Vector3(-1.12, 3.05, 1.35).applyMatrix4(this.dumpTruckRoot.matrixWorld);
        this.spawnExhaustPuff(trStack, !!this.truckMotion);
      }
    }
    if (this.excavatorMotion && this.excavatorRoot.visible) {
      this.trackDustTimer += dt;
      if (this.trackDustTimer > 0.16) {
        this.trackDustTimer = 0;
        const leftTrack = new THREE.Vector3(-1.35, 0.25, -1.6).applyMatrix4(this.excavatorRoot.matrixWorld);
        const rightTrack = new THREE.Vector3(1.35, 0.25, -1.6).applyMatrix4(this.excavatorRoot.matrixWorld);
        this.spawnPourClod(leftTrack);
        this.spawnPourClod(rightTrack);
      }
    }

    // El camión mantiene espera hasta que la excavadora despeja el itinerario común.
    const activeExcWheels = this.activeVariant === 'backhoe_loader' ? this.bhWheels : undefined;
    if (this.stage === 'drive_in') {
      if (this.excavatorMotion) {
        if (this.advanceMotion(this.excavatorRoot, this.excavatorMotion, terrain, dt, activeExcWheels)) this.excavatorMotion = null;
      } else if (this.truckMotion && this.advanceMotion(this.dumpTruckRoot, this.truckMotion, terrain, dt, this.dumpWheels)) {
        this.truckMotion = null;
        this.stage = 'idle';
        this.onMachinePositioned?.();
      }
    }

    if (this.truckTrip && !this.suspendedStage) this.updateTruckTrip(dt, terrain);
    if (this.stage === 'relocate') {
      if (this.excavatorMotion && this.truckTrip === 'offsite') {
        if (this.advanceMotion(this.excavatorRoot, this.excavatorMotion, terrain, dt, activeExcWheels)) this.excavatorMotion = null;
      } else if (!this.excavatorMotion && !this.truckTrip) {
        this.pendingSector = null;
        if (this.activeSector && this.canExcavateSector && !this.canExcavateSector(this.activeSector)) {
          this.stopImmediately();
        } else {
          this.stage = this.bucketLoadM3 > 0 ? 'lift_swing_to_truck' : 'move_to_dig';
          this.stageTimer = 0;
        }
      }
    }

    // 5. Cinemática de excavación real con IK planar 2D y guardia estricto de sector bloqueado (regresión F11!)
    if (this.stage === 'swing_test') {
      this.swingTestElapsed += dt;
      this.targetTurretYaw = Math.sin(this.swingTestElapsed * 1.5) * 1.1;
      this.targetBoomAngle = -0.18;
      this.targetStickAngle = 0.22;
      this.targetBucketAngle = -0.25;
      if (this.swingTestElapsed >= 4.0) {
        this.stage = 'idle';
        this.targetTurretYaw = 0;
        this.targetBoomAngle = 0;
        this.targetStickAngle = 0;
        this.onSwingTestComplete?.();
      }
    } else if (this.stage !== 'idle' && this.stage !== 'drive_in' && this.stage !== 'relocate' && this.activeSector && !this.truckTrip) {
      // Bloqueo inmediato ante sector bloqueado (hallazgo enterrado, lluvia o tráfico): ¡0 cm³ extra ni viajes extra!
      if (this.canExcavateSector && !this.canExcavateSector(this.activeSector)) {
        this.stopImmediately();
      } else {
        this.stageTimer += dt;

        if (this.stage === 'move_to_dig') {
          const next = terrain.getNextDigTarget(this.activeSector, leaveTrimBumpInB);
          if (!next && this.truckLoadM3 > 0) {
            this.dispatchLoadedTruck();
          } else if (!next) {
            const doneSector = this.activeSector;
            this.stage = 'idle';
            this.activeSector = null;
            this.onSectorCompleted?.(doneSector);
          } else {
            this.currentDigPoint.set(next.x, terrain.getHeightAt(next.x, next.z), next.z);
            const dx = next.x - this.excavatorRoot.position.x;
            const dz = next.z - this.excavatorRoot.position.z;
            const worldYaw = Math.atan2(dx, dz);
            this.targetTurretYaw = worldYaw - this.excavatorRoot.rotation.y;
            const ik = this.solveReachAngles(this.currentDigPoint, 'approach');
            this.targetBoomAngle = ik.boom;
            this.targetStickAngle = ik.stick;
            this.targetBucketAngle = ik.bucket;
            if (this.stageTimer > 0.72) {
              this.stage = 'dig_down';
              this.stageTimer = 0;
              this.onSoundEvent?.('dig');
            }
          }
        } else if (this.stage === 'dig_down') {
          const ik = this.solveReachAngles(this.currentDigPoint, 'dig');
          this.targetBoomAngle = ik.boom;
          this.targetStickAngle = ik.stick;
          this.targetBucketAngle = ik.bucket;
          if (this.stageTimer > 0.65) {
            const remainingCap = Math.max(0, this.truckCapacityM3 - this.truckLoadM3);
            if (remainingCap <= 0.01) {
              this.dispatchLoadedTruck();
            } else {
              const dugM3 = terrain.digBucketAt(
                this.currentDigPoint.x,
                this.currentDigPoint.z,
                3.1,
                1.12,
                this.activeSector,
                leaveTrimBumpInB,
                remainingCap
              );
              this.bucketLoadM3 = dugM3;
              this.setBucketDirtVisible(dugM3 > 0);
              this.stage = 'curl_fill';
              this.stageTimer = 0;
              if (dugM3 > 0) {
                const tipPos = this.getActiveBucketTipWorld();
                this.spawnDustBurst(tipPos, 24);
                this.onBucketDug?.(this.activeSector, dugM3, this.currentDigPoint.clone());
              }
            }
          }
        } else if (this.stage === 'curl_fill') {
          const ik = this.solveReachAngles(this.currentDigPoint, 'curl');
          this.targetBoomAngle = ik.boom;
          this.targetStickAngle = ik.stick;
          this.targetBucketAngle = ik.bucket;
          if (this.stageTimer > 0.52) {
            this.stage = 'lift_swing_to_truck';
            this.stageTimer = 0;
            this.onSoundEvent?.('hydraulic');
          }
        } else if (this.stage === 'lift_swing_to_truck') {
          const dx = this.dumpTruckRoot.position.x - this.excavatorRoot.position.x;
          const dz = this.dumpTruckRoot.position.z - this.excavatorRoot.position.z;
          const truckYaw = Math.atan2(dx, dz);
          this.targetTurretYaw = truckYaw - this.excavatorRoot.rotation.y;
          const ik = this.solveReachAngles(this.dumpTruckRoot.position, 'lift_truck');
          this.targetBoomAngle = ik.boom;
          this.targetStickAngle = ik.stick;
          this.targetBucketAngle = ik.bucket;
          if (this.stageTimer > 0.92) {
            this.stage = 'dump_to_truck';
            this.stageTimer = 0;
            this.onSoundEvent?.('dump');
          }
        } else if (this.stage === 'dump_to_truck') {
          const ik = this.solveReachAngles(this.dumpTruckRoot.position, 'dump_truck');
          this.targetBoomAngle = ik.boom;
          this.targetStickAngle = ik.stick;
          this.targetBucketAngle = ik.bucket;
          // Chorro continuo realista de tierra y grava cayendo desde el cazo sobre la bañera!
          this.pourStreamTimer += dt;
          if (this.stageTimer > 0.15 && this.stageTimer < 0.55 && this.pourStreamTimer > 0.045) {
            this.pourStreamTimer = 0;
            this.spawnPourClod(this.getActiveBucketTipWorld());
          }
          if (this.stageTimer > 0.35 && this.bucketLoadM3 > 0) {
            this.setBucketDirtVisible(false);
            const bedWorld = new THREE.Vector3();
            this.dumpTruckRoot.getWorldPosition(bedWorld);
            bedWorld.y += 2.3;
            this.spawnDustBurst(bedWorld, 20);
            // Impulso físico de rebote de suspensión en el camión bañera al caer la palada de 2,5 t!
            this.truckBounceVel = -1.15;
            this.truckRollImpulse = (Math.random() > 0.5 ? 1 : -1) * 0.028;

            this.truckLoadM3 = Math.min(this.truckCapacityM3, this.truckLoadM3 + this.bucketLoadM3);
            this.updateTruckDirtVisual();
            this.onTruckDumped?.(this.activeSector, this.bucketLoadM3, this.truckLoadM3);
            this.bucketLoadM3 = 0;

            if (this.truckLoadM3 >= this.truckCapacityM3 - 0.0001) this.dispatchLoadedTruck();
          }
          if (this.stageTimer > 0.72) {
            this.stage = 'return_swing';
            this.stageTimer = 0;
          }
        } else if (this.stage === 'return_swing') {
          this.targetBoomAngle = -0.10;
          this.targetStickAngle = 0.0;
          this.targetBucketAngle = 0.0;
          if (this.stageTimer > 0.45) {
            this.stage = 'move_to_dig';
            this.stageTimer = 0;
          }
        }
      }
    }

    // Interpolación hidráulica amortiguada sobre CAT 336 y Retro Mixta (con estabilizadores desplegables!)
    const k = Math.min(1, dt * 4.4);
    let dyaw = this.targetTurretYaw - this.currentTurretYaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    this.currentTurretYaw += dyaw * k;
    this.currentBoomAngle += (this.targetBoomAngle - this.currentBoomAngle) * k;
    this.currentStickAngle += (this.targetStickAngle - this.currentStickAngle) * k;
    this.currentBucketAngle += (this.targetBucketAngle - this.currentBucketAngle) * k;

    // Micro-vibración diésel orgánica del motor en la torreta cuando la excavadora está en marcha
    const dieselVib = excavatorWorking ? Math.sin(elapsed * 38) * 0.0035 : 0;
    this.catTurret.rotation.y = this.currentTurretYaw;
    this.catTurret.rotation.z = dieselVib;
    this.catBoom.rotation.x = this.currentBoomAngle;
    this.catStick.rotation.x = this.currentStickAngle;
    this.catBucket.rotation.x = this.currentBucketAngle;

    if (this.backhoeModelGroup && this.backhoeModelGroup.visible) {
      const isTravelling = this.stage === 'drive_in' || this.stage === 'relocate';
      const targetDeploy = isTravelling ? 0 : 1;
      this.stabilizerDeploy += (targetDeploy - this.stabilizerDeploy) * Math.min(1, dt * 3.5);
      // Estabilizadores: plegados arriba (0.85 rad) en traslado, plantados firmes sobre suelo (0 rad) al excavar!
      if (this.bhOutriggerL) this.bhOutriggerL.rotation.z = (1 - this.stabilizerDeploy) * 0.85;
      if (this.bhOutriggerR) this.bhOutriggerR.rotation.z = -(1 - this.stabilizerDeploy) * 0.85;
      if (this.bhTurret) this.bhTurret.rotation.y = THREE.MathUtils.clamp(this.currentTurretYaw, -1.25, 1.25);
      if (this.bhBoom) this.bhBoom.rotation.x = -this.currentBoomAngle * 0.9;
      if (this.bhStick) this.bhStick.rotation.x = -this.currentStickAngle * 0.95;
      if (this.bhBucket) this.bhBucket.rotation.x = -this.currentBucketAngle * 0.9;
    }
    if (this.excavatorRoot.visible && this.stage !== 'drive_in' && this.stage !== 'relocate') {
      this.followGround(this.excavatorRoot, terrain, this.excavatorRoot.rotation.y, 2, 1.4);
    }

    // 6. Partículas de polvo y tierra cayendo por gravedad
    for (let i = this.dustParticles.length - 1; i >= 0; i--) {
      const p = this.dustParticles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.root.remove(p.mesh);
        if (p.spriteMat) p.spriteMat.dispose();
        else if ((p.mesh as THREE.Mesh).material) ((p.mesh as THREE.Mesh).material as THREE.Material).dispose();
        this.dustParticles.splice(i, 1);
        continue;
      }
      if (p.isSmoke && p.spriteMat) {
        // Humo diésel volumétrico asciende, se difumina y gira suavemente arrastrado por la brisa
        p.vel.y *= Math.max(0.25, 1 - dt * 0.48);
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.scale.x += dt * 1.15;
        p.mesh.scale.y += dt * 1.15;
        p.spriteMat.rotation += dt * 0.55;
        p.spriteMat.opacity = Math.max(0, 0.30 * (1 - p.life / p.maxLife));
      } else {
        p.vel.y -= (p.isClod ? 9.8 : 4.2) * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        if (p.isClod) {
          p.mesh.rotation.x += dt * 7.5;
          p.mesh.rotation.z += dt * 5.2;
        } else {
          p.mesh.scale.addScalar(dt * 1.45);
          ((p.mesh as THREE.Mesh).material as THREE.MeshStandardMaterial).opacity = 0.74 * (1 - p.life / p.maxLife);
        }
      }
    }
  }
}
