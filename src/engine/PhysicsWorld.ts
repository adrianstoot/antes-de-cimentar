import RAPIER from '@dimforge/rapier3d-compat';

export interface StaticBoxCollider {
  id: string;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
}

export interface SweepZone {
  id: string;
  x: number;
  z: number;
  radius: number;
  active: boolean;
  label: string;
}

/**
 * Capa física con paso fijo (60 Hz) sobre Rapier3D:
 * - Cuerpo cinemático con CharacterController para el Jefe de Obra
 * - Colisionadores reales para edificios, vallas, portón (con apertura dinámica), casetas, maquinaria y obstáculos
 * - Sensores de envolvente de barrido (swing envelope) y detección de invasión de maniobra
 */
export class PhysicsWorld {
  public world!: RAPIER.World;
  public playerBody!: RAPIER.RigidBody;
  public playerCollider!: RAPIER.Collider;
  public characterController!: RAPIER.KinematicCharacterController;

  private staticColliders = new Map<string, StaticBoxCollider>();
  public sweepZones = new Map<string, SweepZone>();

  public async init(spawnX: number, spawnY: number, spawnZ: number): Promise<void> {
    await RAPIER.init();
    const gravity = { x: 0.0, y: -9.81, z: 0.0 };
    this.world = new RAPIER.World(gravity);

    // Suelo base plano amplio (la altura fina en el solar la sincronizamos con TerrainSystem.getHeightAt)
    const groundDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0);
    const groundBody = this.world.createRigidBody(groundDesc);
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(120, 0.5, 120), groundBody);

    // Cápsula cinemática del jugador (radio 0.36m, altura total ~1.78m)
    const playerDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawnX, spawnY + 0.9, spawnZ);
    this.playerBody = this.world.createRigidBody(playerDesc);
    this.playerCollider = this.world.createCollider(RAPIER.ColliderDesc.capsule(0.54, 0.36), this.playerBody);

    this.characterController = this.world.createCharacterController(0.06);
    this.characterController.enableAutostep(0.35, 0.25, true);
    this.characterController.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.characterController.setSlideEnabled(true);
  }

  public addStaticBox(
    id: string,
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    rotY = 0
  ): void {
    this.removeStaticBox(id);
    const desc = RAPIER.RigidBodyDesc.fixed().setTranslation(cx, cy, cz);
    if (rotY !== 0) {
      desc.setRotation({ x: 0, y: Math.sin(rotY * 0.5), z: 0, w: Math.cos(rotY * 0.5) });
    }
    const body = this.world.createRigidBody(desc);
    const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz), body);
    this.staticColliders.set(id, { id, body, collider });
  }

  public removeStaticBox(id: string): void {
    const existing = this.staticColliders.get(id);
    if (existing) {
      this.world.removeRigidBody(existing.body);
      this.staticColliders.delete(id);
    }
  }

  public setSweepZone(id: string, x: number, z: number, radius: number, active: boolean, label: string): void {
    this.sweepZones.set(id, { id, x, z, radius, active, label });
  }

  public checkSweepInvasion(px: number, pz: number): SweepZone | null {
    for (const z of this.sweepZones.values()) {
      if (!z.active) continue;
      if (Math.hypot(px - z.x, pz - z.z) < z.radius) {
        return z;
      }
    }
    return null;
  }

  public movePlayer(
    dx: number,
    dz: number,
    terrainHeightFn: (x: number, z: number) => number,
    preventPitFall = true
  ): { x: number; y: number; z: number } {
    const cur = this.playerBody.translation();

    // Evitar que el jugador caiga involuntariamente al fondo de excavación si está bordeando el talud activo
    let desiredDx = dx;
    let desiredDz = dz;
    if (preventPitFall) {
      const nextH = terrainHeightFn(cur.x + dx, cur.z + dz);
      const curH = terrainHeightFn(cur.x, cur.z);
      if (curH > -0.35 && nextH < -0.55) {
        // Deslizar a lo largo del borde sin caer
        const nextHX = terrainHeightFn(cur.x + dx, cur.z);
        const nextHZ = terrainHeightFn(cur.x, cur.z + dz);
        if (nextHX < -0.55) desiredDx = 0;
        if (nextHZ < -0.55) desiredDz = 0;
      }
    }

    this.characterController.computeColliderMovement(this.playerCollider, {
      x: desiredDx,
      y: 0,
      z: desiredDz,
    });
    const corrected = this.characterController.computedMovement();

    // Límites exteriores de la manzana transitable
    const nx = Math.max(-44, Math.min(44, cur.x + corrected.x));
    const nz = Math.max(-36, Math.min(34, cur.z + corrected.z));
    const groundY = terrainHeightFn(nx, nz);

    this.playerBody.setNextKinematicTranslation({ x: nx, y: groundY + 0.9, z: nz });
    this.world.step();

    return { x: nx, y: groundY, z: nz };
  }

  public teleportPlayer(x: number, y: number, z: number): void {
    this.playerBody.setTranslation({ x, y: y + 0.9, z }, true);
    this.playerBody.setNextKinematicTranslation({ x, y: y + 0.9, z });
    this.world.step();
  }

  public step(): void {
    this.world.step();
  }
}
