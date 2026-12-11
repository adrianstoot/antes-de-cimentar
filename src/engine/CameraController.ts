import * as THREE from 'three';

export type CameraMode = 'explore' | 'dialogue' | 'inspect' | 'observation' | 'overview' | 'cinematic';

interface CinematicShot {
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  lookFrom: THREE.Vector3;
  lookTo: THREE.Vector3;
  fov: number;
  duration: number;
  elapsed: number;
  onComplete?: () => void;
}

const UP = new THREE.Vector3(0, 1, 0);
const LENS_PROBES = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const;

/** Cámara al hombro, encuadres de campo y tomas dirigidas. */
export class CameraController {
  public camera: THREE.PerspectiveCamera;
  public yaw = 0.7;
  public pitch = 0.24;
  public shoulderSide = 1;
  public mode: CameraMode = 'explore';
  public sensitivity = 1.0;
  public reducedMotion = false;
  public onPlayerProximityFade?: (alpha: number) => void;

  private currentShoulder = 1;
  private autoShoulderTarget = 1;
  private currentPos = new THREE.Vector3();
  private currentLookAt = new THREE.Vector3();
  private currentFov = 50;
  private initialized = false;

  private focusTarget = new THREE.Vector3();
  private focusAnchor = new THREE.Vector3();
  private activeShot: CinematicShot | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly collisionMeshes: THREE.Object3D[] = [];
  private readonly collisionHits: THREE.Intersection[] = [];
  private readonly collisionDirection = new THREE.Vector3();
  private readonly collisionRight = new THREE.Vector3();
  private readonly collisionUp = new THREE.Vector3();
  private readonly probeOrigin = new THREE.Vector3();
  private readonly terrainProbe = new THREE.Vector3();
  private readonly pushCameraMesh = (object: THREE.Object3D): void => {
    if ((object as THREE.Mesh).isMesh) this.collisionMeshes.push(object);
  };
  private bobTimer = 0;
  private motionTime = 0;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  public toggleShoulder(): void {
    this.shoulderSide *= -1;
    this.autoShoulderTarget = this.shoulderSide;
  }

  public isCinematicActive(): boolean {
    return this.mode === 'cinematic' && this.activeShot !== null;
  }

  public addLookDelta(dx: number, dy: number): void {
    if (this.mode === 'cinematic') return;
    if (this.mode === 'overview') {
      this.yaw -= dx * 0.0022 * this.sensitivity;
      this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.0018 * this.sensitivity, 0.35, 1.15);
      return;
    }
    this.yaw -= dx * 0.0024 * this.sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.0020 * this.sensitivity, -0.32, 0.92);
  }

  /**
   * Plano cinematográfico Sobre el Hombro (Over-The-Shoulder — exacto a la Imagen de Referencia 2!):
   * Sitúa la cámara justo detrás-derecha del hombro izquierdo del jugador (dejando en primer término izquierdo
   * su casco blanco con arnés trasero y chaleco amarillo) enfocando al interlocutor en tercio derecho (FOV 35°).
   */
  public setDialogueFocus(playerPos: THREE.Vector3, npcPos: THREE.Vector3, npcHeadPos?: THREE.Vector3): void {
    this.mode = 'dialogue';
    const eyeY = npcHeadPos ? npcHeadPos.y - 0.05 : npcPos.y + 1.54;

    // Vector unitario desde el NPC hacia el jugador
    const toPlayer = new THREE.Vector3().subVectors(playerPos, npcPos).setY(0);
    const dist = toPlayer.length();
    if (dist < 0.05) toPlayer.set(0, 0, 1);
    else toPlayer.divideScalar(dist);

    // Vector lateral derecho mirando desde el jugador hacia el NPC
    const camRight = new THREE.Vector3(toPlayer.z, 0, -toPlayer.x);

    // Encuadre OTS cinematográfico garantizado (jugador siempre ~1.05 m delante de la lente en tercio izq., hablante en tercio der.!)
    const otsBackDist = Math.max(2.65, dist + 1.12);
    this.focusAnchor
      .copy(npcPos)
      .addScaledVector(toPlayer, otsBackDist)
      .addScaledVector(camRight, 0.56);
    this.focusAnchor.y = eyeY + 0.05;

    // Apuntar al rostro/hombros del interlocutor desplazado levemente para que quede 100% libre sobre la caja de diálogo!
    this.focusTarget
      .set(npcPos.x, eyeY - 0.18, npcPos.z)
      .addScaledVector(camRight, -0.14);
  }

  public setInspectFocus(objectWorldPos: THREE.Vector3, playerPos: THREE.Vector3): void {
    this.mode = 'inspect';
    this.focusTarget.copy(objectWorldPos);
    const dir = new THREE.Vector3().subVectors(objectWorldPos, playerPos).setY(0);
    if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
    dir.normalize();
    const right = new THREE.Vector3(-dir.z, 0, dir.x);
    this.focusAnchor
      .copy(objectWorldPos)
      .addScaledVector(dir, -2.5)
      .addScaledVector(right, 0.55);
    this.focusAnchor.y = Math.max(objectWorldPos.y + 0.95, playerPos.y + 1.42);
  }

  public startCinematic(
    fromPos: THREE.Vector3,
    toPos: THREE.Vector3,
    lookFrom: THREE.Vector3,
    lookTo: THREE.Vector3,
    durationSec: number,
    fov = 42,
    onComplete?: () => void
  ): void {
    this.mode = 'cinematic';
    this.snapImmediate();
    this.activeShot = {
      fromPos: fromPos.clone(),
      toPos: toPos.clone(),
      lookFrom: lookFrom.clone(),
      lookTo: lookTo.clone(),
      fov,
      duration: Math.max(1.2, durationSec),
      elapsed: 0,
      onComplete,
    };
  }

  public skipCinematic(): void {
    if (!this.activeShot) return;
    const cb = this.activeShot.onComplete;
    this.activeShot = null;
    this.mode = 'explore';
    this.snapImmediate();
    cb?.();
  }

  public clearSpecialMode(): void {
    if (this.mode === 'dialogue' || this.mode === 'inspect') {
      this.mode = 'explore';
    }
  }

  public snapImmediate(): void {
    this.initialized = false;
  }

  public toggleOverview(): void {
    if (this.mode === 'cinematic') return;
    this.mode = this.mode === 'overview' ? 'explore' : 'overview';
    this.snapImmediate();
  }

  private measureArmClearance(
    pivot: THREE.Vector3,
    position: THREE.Vector3,
    terrainHeight: (x: number, z: number) => number
  ): number {
    const direction = this.collisionDirection.subVectors(position, pivot);
    const distance = direction.length();
    if (distance < 0.025) return distance;
    direction.divideScalar(distance);

    const right = this.collisionRight.crossVectors(direction, UP).normalize();
    if (right.lengthSq() < 0.01) right.set(1, 0, 0);
    const up = this.collisionUp.crossVectors(right, direction);
    const nearHalfHeight = this.camera.near * Math.tan(THREE.MathUtils.degToRad(this.currentFov * 0.5));
    const halfWidth = Math.max(0.16, nearHalfHeight * this.camera.aspect + 0.05);
    const halfHeight = Math.max(0.13, nearHalfHeight + 0.05);
    const setback = this.camera.near + 0.10;
    let allowedDistance = distance;

    for (const [horizontal, vertical] of LENS_PROBES) {
      this.probeOrigin.copy(pivot)
        .addScaledVector(right, halfWidth * horizontal)
        .addScaledVector(up, halfHeight * vertical);
      this.raycaster.set(this.probeOrigin, direction);
      this.raycaster.far = allowedDistance + setback;
      this.collisionHits.length = 0;
      const hit = this.raycaster.intersectObjects(this.collisionMeshes, false, this.collisionHits)[0];
      if (hit) allowedDistance = Math.min(allowedDistance, Math.max(0.025, hit.distance - setback));
    }

    // Sample the arm up to the lens. A rise between the player and camera can occlude both ends.
    const samples = Math.ceil(allowedDistance / 0.22);
    for (let step = 1; step <= samples; step++) {
      const sampleDistance = (allowedDistance * step) / samples;
      this.terrainProbe.copy(pivot).addScaledVector(direction, sampleDistance);
      const { x, y, z } = this.terrainProbe;
      if (y >= terrainHeight(x, z) + 0.28) continue;
      allowedDistance = Math.max(0.025, (allowedDistance * (step - 1)) / samples);
      break;
    }
    return allowedDistance;
  }

  private collectCollisionMeshes(collidables: THREE.Object3D[]): void {
    this.collisionMeshes.length = 0;
    for (const root of collidables) {
      if (!root.visible) continue;
      root.updateWorldMatrix(true, true);
      root.traverseVisible(this.pushCameraMesh);
    }
  }

  private constrainFieldCamera(
    pivot: THREE.Vector3,
    position: THREE.Vector3,
    collidables: THREE.Object3D[],
    terrainHeight: (x: number, z: number) => number
  ): number {
    this.collectCollisionMeshes(collidables);
    const direction = this.collisionDirection.subVectors(position, pivot);
    const distance = direction.length();
    if (distance < 0.025) return distance;
    const allowedDistance = this.measureArmClearance(pivot, position, terrainHeight);
    direction.subVectors(position, pivot).normalize();
    position.copy(pivot).addScaledVector(direction, allowedDistance);
    return allowedDistance;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    playerSpeed: number,
    inObservationZone: boolean,
    collidables: THREE.Object3D[],
    terrainHeightFn: (x: number, z: number) => number,
    machineShake = 0
  ): void {
    if (this.mode === 'explore' && inObservationZone) {
      this.mode = 'observation';
    } else if (this.mode === 'observation' && !inObservationZone) {
      this.mode = 'explore';
    }

    this.motionTime += dt;

    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();
    const pivot = new THREE.Vector3(playerPos.x, playerPos.y + 1.56, playerPos.z);
    let desiredFov = 50;
    let finishShot = false;

    if (this.mode === 'cinematic' && this.activeShot) {
      this.activeShot.elapsed += dt;
      const rawT = Math.min(1, this.activeShot.elapsed / this.activeShot.duration);
      // Curva cinematográfica ease-in-out cúbica suave + verificación anti-penetración en fachadas/terreno
      const smoothT = rawT * rawT * (3 - 2 * rawT);
      desiredPos.lerpVectors(this.activeShot.fromPos, this.activeShot.toPos, smoothT);
      desiredLook.lerpVectors(this.activeShot.lookFrom, this.activeShot.lookTo, smoothT);
      const minY = terrainHeightFn(desiredPos.x, desiredPos.z) + 1.25;
      if (desiredPos.y < minY) desiredPos.y = minY;
      if (collidables.length > 0) {
        this.collectCollisionMeshes(collidables);
        const toCam = this.collisionDirection.subVectors(desiredPos, desiredLook);
        const cinDist = toCam.length();
        if (cinDist > 0.5) {
          toCam.divideScalar(cinDist);
          this.raycaster.set(desiredLook, toCam);
          this.raycaster.far = cinDist;
          this.collisionHits.length = 0;
          const hit = this.raycaster.intersectObjects(this.collisionMeshes, false, this.collisionHits)[0];
          if (hit && hit.distance < cinDist - 0.4) {
            // Elevar suavemente sobre la obstrucción (valla/caseta/fachada) manteniendo la línea de visión limpia!
            desiredPos.y += Math.min(4.5, (cinDist - hit.distance) * 0.45 + 1.2);
          }
        }
      }
      desiredFov = this.activeShot.fov;

      finishShot = rawT >= 1;
    } else if (this.mode === 'overview') {
      const dist = 44;
      const elev = Math.max(0.56, this.pitch);
      desiredLook.set(-2, 0, -2);
      desiredPos.set(
        desiredLook.x + Math.sin(this.yaw) * Math.cos(elev) * dist,
        Math.sin(elev) * dist + 4,
        desiredLook.z + Math.cos(this.yaw) * Math.cos(elev) * dist
      );
      desiredFov = 46;
    } else if (this.mode === 'dialogue' || this.mode === 'inspect') {
      desiredPos.copy(this.focusAnchor);
      desiredLook.copy(this.focusTarget);
      if (!this.reducedMotion) {
        // Respiración cinematográfica sutil cámara en mano estilo GTA VI / cine documental!
        desiredPos.x += Math.sin(this.motionTime * 0.65) * 0.032;
        desiredPos.y += Math.cos(this.motionTime * 0.92) * 0.022;
        desiredLook.y += Math.sin(this.motionTime * 0.78) * 0.012;
      }
      desiredFov = this.mode === 'dialogue' ? 35 : 40;
      const groundAtCam = terrainHeightFn(desiredPos.x, desiredPos.z);
      desiredPos.y = Math.max(desiredPos.y, groundAtCam + 0.9);
    } else {
      const isObs = this.mode === 'observation';
      const armDist = isObs ? 5.1 : 3.55 + Math.min(0.45, playerSpeed * 0.08);
      const shoulderMag = isObs ? 0.55 : 0.68;
      desiredFov = isObs ? 58 : 49 + Math.min(5, playerSpeed * 0.85);

      const backDir = new THREE.Vector3(
        Math.sin(this.yaw) * Math.cos(this.pitch),
        Math.sin(this.pitch),
        Math.cos(this.yaw) * Math.cos(this.pitch)
      ).normalize();
      const rightDir = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

      // Respaldo automático de hombro opuesto en esquinas estrechas (vallas/casetas/fachadas):
      if (collidables.length > 0) {
        this.collectCollisionMeshes(collidables);
        const prefPos = pivot.clone().addScaledVector(rightDir, shoulderMag * this.shoulderSide).addScaledVector(backDir, armDist);
        const prefClear = this.measureArmClearance(pivot, prefPos, terrainHeightFn);
        if (prefClear < 1.45) {
          const altPos = pivot.clone().addScaledVector(rightDir, -shoulderMag * this.shoulderSide).addScaledVector(backDir, armDist);
          const altClear = this.measureArmClearance(pivot, altPos, terrainHeightFn);
          this.autoShoulderTarget = altClear > prefClear + 0.45 ? -this.shoulderSide : this.shoulderSide;
        } else {
          this.autoShoulderTarget = this.shoulderSide;
        }
      } else {
        this.autoShoulderTarget = this.shoulderSide;
      }

      this.currentShoulder += (this.autoShoulderTarget - this.currentShoulder) * Math.min(1, dt * 6.5);
      const shoulderOffset = shoulderMag * this.currentShoulder;
      const shoulderPivot = pivot.clone().addScaledVector(rightDir, shoulderOffset);
      desiredPos.copy(shoulderPivot).addScaledVector(backDir, armDist);

      const forwardDir = new THREE.Vector3(-Math.sin(this.yaw), -Math.sin(this.pitch) * 0.45, -Math.cos(this.yaw));
      desiredLook.copy(shoulderPivot).addScaledVector(forwardDir, 6.5);

      if (!this.reducedMotion) {
        if (playerSpeed > 0.25) {
          this.bobTimer += dt * (5.2 + playerSpeed * 1.1);
          const bobAmp = 0.016 * Math.min(1, playerSpeed / 3.5);
          desiredPos.y += Math.sin(this.bobTimer * 2) * bobAmp;
          desiredPos.addScaledVector(rightDir, Math.cos(this.bobTimer) * bobAmp * 0.55);
        }
        if (machineShake > 0.001) {
          desiredPos.x += Math.sin(this.motionTime * 28) * 0.5 * machineShake;
          desiredPos.y += Math.sin(this.motionTime * 35) * 0.5 * machineShake;
        }
      }
    }

    if (!this.initialized) {
      this.currentPos.copy(desiredPos);
      this.currentLookAt.copy(desiredLook);
      this.currentFov = desiredFov;
      this.initialized = true;
    } else {
      const smoothPos = this.mode === 'cinematic' ? 5.2 : this.mode === 'dialogue' ? 7.5 : this.reducedMotion ? 16 : 9.5;
      const smoothLook = this.mode === 'cinematic' ? 6.0 : this.mode === 'dialogue' ? 9.0 : this.reducedMotion ? 18 : 11.5;
      this.currentPos.lerp(desiredPos, Math.min(1, dt * smoothPos));
      this.currentLookAt.lerp(desiredLook, Math.min(1, dt * smoothLook));
      this.currentFov += (desiredFov - this.currentFov) * Math.min(1, dt * 6.5);
    }

    // Retract after interpolation so the rendered camera stays on the player's side of the obstruction.
    // Keeping this shorter arm as the next frame's starting point yields a smooth release.
    if (this.mode !== 'cinematic' && this.mode !== 'overview') {
      const actualDist = this.constrainFieldCamera(pivot, this.currentPos, collidables, terrainHeightFn);
      if (this.mode === 'explore' || this.mode === 'observation') {
        const fade = actualDist < 0.95 ? THREE.MathUtils.clamp((actualDist - 0.30) / 0.65, 0.28, 1.0) : 1.0;
        this.onPlayerProximityFade?.(fade);
      } else {
        this.onPlayerProximityFade?.(1.0);
      }
    } else {
      this.onPlayerProximityFade?.(1.0);
    }

    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
    if (finishShot) this.skipCinematic();
  }
}
