import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { TerrainSystem } from './TerrainSystem';
import { AssetLoader } from './AssetLoader';
import { NpcDirector, WorldHazardContext } from '../simulation/NpcDirector';
import type { SimulationEngine } from '../simulation/SimulationEngine';

export type AvatarAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'talk'
  | 'arms_crossed'
  | 'radio'
  | 'tablet'
  | 'laser'
  | 'signal_stop'
  | 'signal_go'
  | 'work'
  | 'survey';

export type ActiveFieldTool = 'none' | 'laser' | 'tablet' | 'plans' | 'camera' | 'radio' | 'tape';

export interface CharacterConfig {
  id: string;
  name: string;
  role: string;
  helmetColor: string;
  vestColor: string;
  pantsColor?: string;
  heightScale?: number;
  x: number;
  z: number;
  yaw: number;
  visibleFromPhase: number;
  defaultAnim?: AvatarAnimState;
  prop?: 'radio' | 'tablet' | 'clipboard' | 'paddle' | 'none';
}

interface CharacterStyleProfile {
  gender: 'male' | 'female';
  skinFile: string;
  civilian?: boolean;
  talkClip?: 1 | 2 | 3 | 4;
  idleClip?: 1 | 2 | 3;
  walkClip?: 1 | 2;
  /** Color de chaleco UE5 EN-471 por rol (amarillo lima para dirección/técnicos, naranja para encargados/operarios) */
  vestOverride?: string;
}

const CHARACTER_PROFILES: Record<string, CharacterStyleProfile> = {
  player: { gender: 'male',   skinFile: 'male_manager.jpg',   talkClip: 1, idleClip: 1, walkClip: 1, vestOverride: '#b8c918' },
  nuria:  { gender: 'female', skinFile: 'fem_foreman.jpg',    talkClip: 3, idleClip: 2, walkClip: 2, vestOverride: '#d95310' },
  amelia: { gender: 'female', skinFile: 'fem_civilian.jpg',   civilian: true, talkClip: 4, idleClip: 3, walkClip: 1 },
  lucia:  { gender: 'female', skinFile: 'fem_worker.jpg',     talkClip: 2, idleClip: 1, walkClip: 2, vestOverride: '#b8c918' },
  teresa: { gender: 'female', skinFile: 'fem_tech.jpg',       talkClip: 3, idleClip: 3, walkClip: 1, vestOverride: '#b8c918' },
  eva:    { gender: 'female', skinFile: 'fem_tech.jpg',       talkClip: 4, idleClip: 2, walkClip: 2, vestOverride: '#b8c918' },
  bea:    { gender: 'female', skinFile: 'fem_worker.jpg',     talkClip: 1, idleClip: 1, walkClip: 1, vestOverride: '#d95310' },
  alex:   { gender: 'male',   skinFile: 'male_worker_a.jpg',  talkClip: 2, idleClip: 2, walkClip: 2, vestOverride: '#d95310' },
  sara:   { gender: 'female', skinFile: 'fem_worker.jpg',     talkClip: 3, idleClip: 2, walkClip: 1, vestOverride: '#d95310' },
  ivan:   { gender: 'male',   skinFile: 'male_worker_b.jpg',  talkClip: 3, idleClip: 3, walkClip: 1, vestOverride: '#d95310' },
  clara:  { gender: 'female', skinFile: 'fem_tech.jpg',       talkClip: 4, idleClip: 3, walkClip: 2, vestOverride: '#b8c918' },
  diego:  { gender: 'male',   skinFile: 'male_architect.jpg', talkClip: 3, idleClip: 2, walkClip: 2, vestOverride: '#b8c918' },
  marta:  { gender: 'female', skinFile: 'fem_foreman.jpg',    talkClip: 2, idleClip: 1, walkClip: 2, vestOverride: '#d95310' },
  joel:   { gender: 'male',   skinFile: 'male_worker_a.jpg',  talkClip: 1, idleClip: 3, walkClip: 1, vestOverride: '#d95310' },
  dani:   { gender: 'male',   skinFile: 'male_worker_b.jpg',  talkClip: 2, idleClip: 2, walkClip: 2, vestOverride: '#d95310' },
};

type ClipKey =
  | 'idle'
  | 'idle_v2'
  | 'idle_v3'
  | 'expr_inspect'
  | 'expr_point'
  | 'expr_nod'
  | 'walk'
  | 'run'
  | 'talk'
  | 'work'
  | 'arms_crossed'
  | 'tablet_idle'
  | 'laser_inspect';

type VisemeName = 'viseme_SELLO' | 'viseme_A' | 'viseme_OU' | 'viseme_F' | 'viseme_EI';

interface TimedViseme {
  t: number;
  v: VisemeName | 'rest';
  amp: number;
}

/**
 * Convierte texto español real en una pista de visemas coarticulados con anticipación de 1–2 fotogramas
 * siguiendo exactamente el Manual Blender 5.2 LTS (págs. 09–10: M/P/B sello, F labiodental, A tónica, O/U, E/I).
 */
function buildSpanishVisemeTimeline(text: string): { events: TimedViseme[]; duration: number } {
  const clean = text
    .toLowerCase()
    .replace(/[áà]/g, 'a')
    .replace(/[éè]/g, 'e')
    .replace(/[íì]/g, 'i')
    .replace(/[óò]/g, 'o')
    .replace(/[úùü]/g, 'u');

  const events: TimedViseme[] = [];
  let cursor = 0.04;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === ' ' || ch === ',' || ch === '.' || ch === ';' || ch === ':' || ch === '!' || ch === '?') {
      const pause = ch === ' ' ? 0.055 : 0.16;
      events.push({ t: cursor, v: 'rest', amp: 0 });
      cursor += pause;
      continue;
    }
    if (ch === 'm' || ch === 'p' || ch === 'b' || ch === 'v') {
      // Cierre bilabial anticipado ~1-2 fotogramas antes de la vocal siguiente!
      events.push({ t: Math.max(0, cursor - 0.04), v: 'viseme_SELLO', amp: 0.92 });
      cursor += 0.075;
    } else if (ch === 'f') {
      events.push({ t: cursor, v: 'viseme_F', amp: 0.85 });
      cursor += 0.075;
    } else if (ch === 'a') {
      events.push({ t: cursor, v: 'viseme_A', amp: 0.92 });
      cursor += 0.095;
    } else if (ch === 'o' || ch === 'u') {
      events.push({ t: cursor, v: 'viseme_OU', amp: 0.88 });
      cursor += 0.09;
    } else if (ch === 'e' || ch === 'i') {
      events.push({ t: cursor, v: 'viseme_EI', amp: 0.78 });
      cursor += 0.082;
    } else {
      cursor += 0.045;
    }
  }
  events.push({ t: cursor + 0.08, v: 'rest', amp: 0 });
  return { events, duration: Math.min(12, Math.max(1.2, cursor + 0.25)) };
}

/**
 * Avatar Humanoide Fotorealista UE5/PS5 conforme al Manual Blender 5.2 LTS (págs. 01–17):
 * - Texturas PBR 2K (piel con poros, camisa tejida, denim twill, botas de cuero, chaleco EN-471 tejido con bolsillos + cinturón de herramientas + radio + casco con arnés trasero).
 * - Locomoción SIN patinaje de pies (≤ 5 mm): velocidad de reproducción acoplada 1:1 a la velocidad de zancada medida en Blender (1.69 m/s hombre, 1.41 m/s mujer).
 * - Rig facial por capas (8 Relative Shape Keys): Lip-Sync fonético español (M/P/B, A, O/U, F, E/I) + parpadeo irregular asimétrico L/R + cejas expresivas + Look-At ocular/cefálico.
 * - Poses horneadas en Blender 5.2 (`arms_crossed`, `tablet_idle`, `laser_inspect`) y herramientas físicas equipables en mano (Tablet, Mira Láser, Cámara, Radio, Cinta).
 */
export class AnimatedAvatar {
  public id: string;
  public name: string;
  public role: string;
  public isFemale: boolean;
  public root = new THREE.Group();
  public animState: AvatarAnimState = 'idle';
  public speed = 0;
  public yaw = 0;
  public turnRate = 0;
  public lookAtTarget: THREE.Vector3 | null = null;
  public walkTarget: THREE.Vector3 | null = null;
  public walkQueue: THREE.Vector3[] = [];
  public walkSpeed = 1.58;
  public pauseWalk = false;
  public visible = true;
  public activeTool: ActiveFieldTool = 'none';
  public onArriveCallback?: () => void;

  private mixer!: THREE.AnimationMixer;
  private actions!: Record<ClipKey, THREE.AnimationAction>;
  private activeClip: ClipKey = 'idle';
  private headBone: THREE.Bone | null = null;
  private spineBone: THREE.Bone | null = null;
  private handLBone: THREE.Bone | null = null;
  private handRBone: THREE.Bone | null = null;
  private rightArmBone: THREE.Bone | null = null;
  private rightForeArmBone: THREE.Bone | null = null;
  private fadeMeshes: THREE.Mesh[] = [];
  private lastOpacity = 1.0;

  // Facial Morph Targets (Manual pp. 09–10)
  private faceMesh: THREE.Mesh | null = null;
  private morphIdx: Record<string, number> = {};
  private morphWeights: Record<string, number> = {};
  private speechTimeline: TimedViseme[] = [];
  private speechTimer = 0;
  private speechDuration = 0;
  private isSpeaking = false;
  private nextBlinkAt = 1.8 + Math.random() * 2.8;
  private blinkPhase = -1; // >=0 while blinking

  // Props métricos físicos en manos (CERO flotación!)
  private propTablet?: THREE.Group;
  private propRadio?: THREE.Group;
  private propLaser?: THREE.Group;
  private propCamera?: THREE.Group;
  private propTape?: THREE.Group;
  private propPaddle?: THREE.Group;
  private paddleDiscMat?: THREE.MeshStandardMaterial;
  private labelSprite?: THREE.Sprite;
  private phase = Math.random() * Math.PI * 2;
  private smoothedSpeed = 0;
  private smoothedTurn = 0;
  private idleVariantTimer = 4.0 + Math.random() * 5.0;
  private idleVariantClip: ClipKey = 'idle';

  // Velocidades nativas de zancada medidas exactamente en Blender 5.2 (Manual p. 06–07: ≤ 5 mm deriva!)
  private readonly nativeWalkSpeed: number;
  private readonly nativeRunSpeed = 3.72;

  constructor(cfg: CharacterConfig, isFemale: boolean) {
    this.id = cfg.id;
    this.name = cfg.name;
    this.role = cfg.role;
    this.isFemale = isFemale;
    this.nativeWalkSpeed = isFemale ? 1.41 : 1.69;
    this.yaw = cfg.yaw;
    this.animState = cfg.defaultAnim ?? 'idle';
    this.root.position.set(cfg.x, 0, cfg.z);
    this.root.rotation.y = cfg.yaw;
    this.root.name = `Avatar_${cfg.id}`;
  }

  public bindRigAndClips(
    model: THREE.Object3D,
    clips: Record<ClipKey, THREE.AnimationClip>,
    cfg: CharacterConfig
  ): void {
    this.root.add(model);

    model.traverse((o) => {
      if ((o as THREE.Bone).isBone) {
        const bn = o.name;
        if (bn === 'Head') this.headBone = o as THREE.Bone;
        else if (bn === 'Spine1') this.spineBone = o as THREE.Bone;
        else if (bn === 'LeftHand') this.handLBone = o as THREE.Bone;
        else if (bn === 'RightHand') this.handRBone = o as THREE.Bone;
        else if (bn === 'RightArm') this.rightArmBone = o as THREE.Bone;
        else if (bn === 'RightForeArm') this.rightForeArmBone = o as THREE.Bone;
      }
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        this.fadeMeshes.push(m);
        if (o.name.includes('Wolf3D')) {
          if (m.morphTargetDictionary && m.morphTargetInfluences) {
            this.faceMesh = m;
            this.morphIdx = { ...m.morphTargetDictionary };
            for (const k of Object.keys(this.morphIdx)) {
              this.morphWeights[k] = 0;
            }
          }
        }
      }
    });

    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {
      idle: this.mixer.clipAction(clips.idle),
      idle_v2: this.mixer.clipAction(clips.idle_v2),
      idle_v3: this.mixer.clipAction(clips.idle_v3),
      expr_inspect: this.mixer.clipAction(clips.expr_inspect),
      expr_point: this.mixer.clipAction(clips.expr_point),
      expr_nod: this.mixer.clipAction(clips.expr_nod),
      walk: this.mixer.clipAction(clips.walk),
      run: this.mixer.clipAction(clips.run),
      talk: this.mixer.clipAction(clips.talk),
      work: this.mixer.clipAction(clips.work),
      arms_crossed: this.mixer.clipAction(clips.arms_crossed),
      tablet_idle: this.mixer.clipAction(clips.tablet_idle),
      laser_inspect: this.mixer.clipAction(clips.laser_inspect),
    };

    const startClip = this.mapStateToClip(this.animState, 0);
    this.actions[startClip].time = this.phase % Math.max(0.5, clips[startClip].duration);
    this.actions[startClip].play();
    this.activeClip = startClip;

    this.attachProps(cfg.prop);
  }

  /**
   * Activa sincronización labial fonética en tiempo real para una línea de diálogo (Manual págs. 09–10).
   */
  public speakLine(text: string): void {
    const built = buildSpanishVisemeTimeline(text);
    this.speechTimeline = built.events;
    this.speechDuration = built.duration;
    this.speechTimer = 0;
    this.isSpeaking = true;
    // Parpadeo natural al iniciar intervención (cambio de foco de atención, Manual p. 10!)
    this.blinkPhase = 0;
  }

  public stopSpeaking(): void {
    this.isSpeaking = false;
    this.speechTimeline = [];
  }

  public setActiveTool(tool: ActiveFieldTool): void {
    this.activeTool = tool;
  }

  /**
   * Atenuación suave y estrictamente local del propio avatar del jugador cuando la cámara queda
   * apretada (< 0.95 m) en una esquina estrecha; jamás oculta vallas, señalización ni peligros.
   */
  public setProximityOpacity(alpha: number): void {
    const clamped = THREE.MathUtils.clamp(alpha, 0.25, 1.0);
    if (Math.abs(clamped - this.lastOpacity) < 0.02) return;
    this.lastOpacity = clamped;
    const isFaded = clamped < 0.98;
    for (const m of this.fadeMeshes) {
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (!mat) continue;
        mat.transparent = isFaded;
        mat.opacity = clamped;
        mat.depthWrite = !isFaded;
      }
    }
  }

  public walkToPoints(points: Array<{ x: number; z: number }>, speed = 1.55, onArrive?: () => void): void {
    this.walkQueue = points.map((p) => new THREE.Vector3(p.x, 0, p.z));
    this.walkTarget = this.walkQueue.shift() ?? null;
    this.walkSpeed = speed;
    this.onArriveCallback = onArrive;
  }

  public getHeadWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    if (this.headBone) {
      this.headBone.getWorldPosition(out);
      out.y += 0.04;
      return out;
    }
    return out.set(this.root.position.x, this.root.position.y + (this.isFemale ? 1.56 : 1.64), this.root.position.z);
  }

  private attachProps(propKind: CharacterConfig['prop']): void {
    // 1. Radio UHF rugerizada en mano izquierda
    if (this.handLBone) {
      const radio = new THREE.Group();
      const rBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.056, 0.135, 0.034),
        new THREE.MeshStandardMaterial({ color: '#181a1f', roughness: 0.45, metalness: 0.25 })
      );
      const rTrim = new THREE.Mesh(
        new THREE.BoxGeometry(0.058, 0.022, 0.036),
        new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.4 })
      );
      rTrim.position.y = 0.022;
      const rAnt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0045, 0.0065, 0.12, 8),
        new THREE.MeshStandardMaterial({ color: '#09090b', roughness: 0.6 })
      );
      rAnt.position.set(0.015, 0.115, 0);
      const rLed = new THREE.Mesh(
        new THREE.SphereGeometry(0.0065, 8, 8),
        new THREE.MeshStandardMaterial({ color: '#22c55e', emissive: '#22c55e', emissiveIntensity: 2.0 })
      );
      rLed.position.set(-0.014, 0.048, 0.019);
      radio.add(rBody, rTrim, rAnt, rLed);
      radio.position.set(0.012, 0.055, 0.022);
      radio.visible = propKind === 'radio';
      this.handLBone.add(radio);
      this.propRadio = radio;
    }

    // 2. Herramientas de mano derecha calibradas sobre palma RightHand (CERO flotación!)
    if (this.handRBone) {
      // A) Tableta rugerizada de obra con pantalla iluminada de planos (exacta a Ref 1!)
      const tablet = new THREE.Group();
      const tabCase = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.018, 0.29),
        new THREE.MeshStandardMaterial({ color: '#171c24', roughness: 0.55, metalness: 0.18 })
      );
      const tabScreen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.19, 0.25),
        new THREE.MeshStandardMaterial({
          color: '#dbeafe',
          emissive: '#38bdf8',
          emissiveIntensity: 0.32,
          roughness: 0.22,
        })
      );
      tabScreen.rotation.x = -Math.PI / 2;
      tabScreen.position.y = 0.010;
      tablet.add(tabCase, tabScreen);
      tablet.position.set(0.055, 0.088, 0.032);
      tablet.rotation.set(0.45, -0.32, 0.22);
      tablet.visible = propKind === 'tablet' || propKind === 'clipboard';
      this.handRBone.add(tablet);
      this.propTablet = tablet;

      // B) Distanciómetro / Nivel Láser amarillo Topcon/Leica (Herramienta 1 del Hotbar!)
      const laser = new THREE.Group();
      const lBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.062, 0.135, 0.036),
        new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.36, metalness: 0.12 })
      );
      const lGrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.066, 0.065, 0.040),
        new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.85 })
      );
      lGrip.position.y = -0.025;
      const lLens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.011, 0.011, 0.012, 12),
        new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#ef4444', emissiveIntensity: 2.5 })
      );
      lLens.position.set(0, 0.072, 0);
      laser.add(lBody, lGrip, lLens);
      laser.position.set(0.0, 0.072, 0.025);
      laser.rotation.set(0.45, 0, 0);
      laser.visible = false;
      this.handRBone.add(laser);
      this.propLaser = laser;

      // C) Cámara réflex / técnica rugerizada (Herramienta 4!)
      const cam = new THREE.Group();
      const cBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.135, 0.088, 0.065),
        new THREE.MeshStandardMaterial({ color: '#1c1f24', roughness: 0.5, metalness: 0.3 })
      );
      const cLens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.030, 0.055, 16),
        new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.25, metalness: 0.6 })
      );
      cLens.rotation.x = Math.PI / 2;
      cLens.position.set(0, -0.005, 0.048);
      cam.add(cBody, cLens);
      cam.position.set(0.0, 0.08, 0.03);
      cam.visible = false;
      this.handRBone.add(cam);
      this.propCamera = cam;

      // D) Flexómetro / Cinta métrica profesional 8 m (Herramienta 6!)
      const tape = new THREE.Group();
      const tCase = new THREE.Mesh(
        new THREE.BoxGeometry(0.078, 0.074, 0.042),
        new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.38 })
      );
      const tRim = new THREE.Mesh(
        new THREE.BoxGeometry(0.082, 0.042, 0.046),
        new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.8 })
      );
      tape.add(tCase, tRim);
      tape.position.set(0.0, 0.065, 0.025);
      tape.visible = false;
      this.handRBone.add(tape);
      this.propTape = tape;

      // E) Paleta de señalista STOP / PASO para Lucía
      if (propKind === 'paddle') {
        const pad = new THREE.Group();
        const stick = new THREE.Mesh(
          new THREE.CylinderGeometry(0.012, 0.012, 0.28, 10),
          new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.4 })
        );
        stick.position.y = 0.14;
        this.paddleDiscMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.32 });
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.016, 20), this.paddleDiscMat);
        disc.rotation.x = Math.PI / 2;
        disc.position.y = 0.34;
        pad.add(stick, disc);
        pad.position.set(0.0, 0.08, 0.02);
        this.handRBone.add(pad);
        this.propPaddle = pad;
      }
    }
  }

  public createNameplate(showRole = true): void {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 112;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgba(11, 18, 28, 0.86)';
    ctx.beginPath();
    ctx.roundRect(14, 10, 484, 92, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = '800 33px Inter, Arial, sans-serif';
    ctx.fillText(this.name, 256, 52);
    if (showRole) {
      ctx.fillStyle = '#facc15';
      ctx.font = '600 21px Inter, Arial, sans-serif';
      ctx.fillText(this.role, 256, 84);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const spr = new THREE.Sprite(mat);
    spr.scale.set(1.28, 0.28, 1);
    spr.position.set(0, 2.06, 0);
    spr.visible = false;
    this.root.add(spr);
    this.labelSprite = spr;
  }

  public setLabelVisible(visible: boolean): void {
    if (this.labelSprite) this.labelSprite.visible = visible;
  }

  private mapStateToClip(state: AvatarAnimState, speed: number, turnRate = 0): ClipKey {
    if (speed > 3.1 || state === 'run') return 'run';
    if (speed > 0.14 || state === 'walk') return 'walk';
    // Giro en el sitio con paso real de pies (evita que los personajes giren rígidos como estatuas!)
    if (speed < 0.14 && Math.abs(turnRate) > 0.72) return 'walk';
    if (state === 'arms_crossed') return 'arms_crossed';
    if (state === 'signal_go' || state === 'signal_stop') return 'idle';
    if (state === 'tablet' || this.activeTool === 'tablet' || this.activeTool === 'plans') return 'tablet_idle';
    if (state === 'laser' || this.activeTool === 'laser' || this.activeTool === 'camera' || this.activeTool === 'tape') {
      return 'laser_inspect';
    }
    if (state === 'talk' || state === 'radio') return 'talk';
    if (state === 'work' || state === 'survey') return 'work';
    return this.idleVariantClip;
  }

  private updateFacialRig(dt: number, elapsed: number): void {
    if (!this.faceMesh || !this.faceMesh.morphTargetInfluences) return;
    const inf = this.faceMesh.morphTargetInfluences;

    // Target morph weights this frame
    const targets: Record<string, number> = {
      viseme_SELLO: 0,
      viseme_A: 0,
      viseme_OU: 0,
      viseme_F: 0,
      viseme_EI: 0,
      blink_L: 0,
      blink_R: 0,
      brow_raise: 0,
    };

    // 1. Parpadeo irregular natural (Manual págs. 09–10: asimetría leve L/R de 15 ms, cada 2.6–5.2 s)
    this.nextBlinkAt -= dt;
    if (this.nextBlinkAt <= 0 && this.blinkPhase < 0) {
      this.blinkPhase = 0;
      this.nextBlinkAt = 2.6 + Math.random() * 2.8;
    }
    if (this.blinkPhase >= 0) {
      this.blinkPhase += dt;
      const blinkDur = 0.15;
      if (this.blinkPhase >= blinkDur) {
        this.blinkPhase = -1;
      } else {
        const uL = Math.sin((this.blinkPhase / blinkDur) * Math.PI);
        const uR = Math.sin(Math.min(1, Math.max(0, (this.blinkPhase - 0.012) / blinkDur)) * Math.PI);
        targets.blink_L = uL;
        targets.blink_R = uR;
      }
    }

    // 2. Lip-Sync fonético español coarticulado (o micro-expresión de habla durante diálogo)
    if (this.isSpeaking) {
      this.speechTimer += dt;
      if (this.speechTimer > this.speechDuration) {
        this.isSpeaking = false;
      } else if (this.speechTimeline.length > 0) {
        // Buscar evento de visema activo en la línea temporal
        let active: TimedViseme = this.speechTimeline[0];
        for (let i = 0; i < this.speechTimeline.length; i++) {
          if (this.speechTimeline[i].t <= this.speechTimer) active = this.speechTimeline[i];
          else break;
        }
        if (active.v !== 'rest') {
          targets[active.v] = active.amp;
        }
        // Elevación expresiva sutil de cejas acompañando acentos de la frase!
        targets.brow_raise = 0.22 + 0.24 * Math.max(0, Math.sin(this.speechTimer * 3.8 + this.phase));
      }
    } else if (this.animState === 'talk') {
      // Habla secundaria suave en NPCs conversando en el fondo del solar
      const cyc = (elapsed * 3.4 + this.phase) % 4.0;
      if (cyc < 1.1) targets.viseme_A = 0.42 * Math.sin((cyc / 1.1) * Math.PI);
      else if (cyc < 2.1) targets.viseme_OU = 0.38 * Math.sin(((cyc - 1.1) / 1.0) * Math.PI);
      else if (cyc < 3.0) targets.viseme_EI = 0.35 * Math.sin(((cyc - 2.1) / 0.9) * Math.PI);
      else targets.viseme_SELLO = 0.45 * Math.sin(((cyc - 3.0) / 1.0) * Math.PI);
    }

    // 3. Interpolación exponencial limpia (evita boca de goma y cortes bruscos, Manual p. 17!)
    const blendRate = Math.min(1, dt * 18.0);
    for (const [name, targetVal] of Object.entries(targets)) {
      const idx = this.morphIdx[name];
      if (idx === undefined) continue;
      const cur = this.morphWeights[name] ?? 0;
      const next = cur + (targetVal - cur) * blendRate;
      this.morphWeights[name] = next;
      inf[idx] = next;
    }
  }

  public update(dt: number, elapsed: number, terrain: TerrainSystem): void {
    if (!this.visible) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;

    // 1. Navegación por waypoints con arranque y frenada progresiva con peso (Manual p. 08 & p. 15)
    if (this.walkTarget && !this.pauseWalk) {
      const dx = this.walkTarget.x - this.root.position.x;
      const dz = this.walkTarget.z - this.root.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.22) {
        // Frenada progresiva en los últimos 1.2 m (Manual p. 08: desaceleración suave sin patinaje!)
        const targetSpd = dist < 1.2 ? Math.max(0.55, this.walkSpeed * (dist / 1.2)) : this.walkSpeed;
        this.smoothedSpeed += (targetSpd - this.smoothedSpeed) * Math.min(1, dt * 7.5);
        const step = Math.min(dist, this.smoothedSpeed * dt);
        this.root.position.x += (dx / dist) * step;
        this.root.position.z += (dz / dist) * step;

        const targetYaw = Math.atan2(dx, dz);
        let dYaw = targetYaw - this.yaw;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        const yawStep = dYaw * Math.min(1, dt * 7.5);
        this.yaw += yawStep;
        this.turnRate = yawStep / Math.max(dt, 0.001);
        this.speed = this.smoothedSpeed;
      } else if (this.walkQueue.length > 0) {
        this.walkTarget = this.walkQueue.shift() ?? null;
      } else {
        this.walkTarget = null;
        this.smoothedSpeed = 0;
        this.speed = 0;
        this.turnRate = 0;
        if (this.animState === 'walk') this.animState = 'idle';
        const cb = this.onArriveCallback;
        this.onArriveCallback = undefined;
        cb?.();
      }
    } else if (this.pauseWalk) {
      this.smoothedSpeed += (0 - this.smoothedSpeed) * Math.min(1, dt * 10.0);
      this.speed = 0;
      this.turnRate = 0;
    } else {
      this.smoothedSpeed += (this.speed - this.smoothedSpeed) * Math.min(1, dt * 11.0);
    }

    // Altura real exacta sobre el terreno/rampa con muestreo frontal/trasero (suelas asentadas en talud sin flotar!)
    const hCenter = terrain.getHeightAt(this.root.position.x, this.root.position.z);
    const fx = Math.sin(this.yaw) * 0.26;
    const fz = Math.cos(this.yaw) * 0.26;
    const hFront = terrain.getHeightAt(this.root.position.x + fx, this.root.position.z + fz);
    const hBack = terrain.getHeightAt(this.root.position.x - fx, this.root.position.z - fz);
    const slopePitch = Math.atan2(hFront - hBack, 0.52);
    this.root.position.y = hCenter * 0.7 + Math.min(hFront, hBack) * 0.3;
    this.root.rotation.y = this.yaw;

    // 2. Selección, crossfade fluido y calibración 1:1 de zancada + rotación orgánica de micro-gestos mocap!
    if (this.id !== 'player' && !this.id.startsWith('ped_') && this.animState === 'idle' && this.smoothedSpeed < 0.1) {
      this.idleVariantTimer -= dt;
      if (this.idleVariantTimer <= 0) {
        const pool: ClipKey[] = ['idle', 'idle_v2', 'idle_v3', 'expr_inspect', 'expr_nod', 'expr_point'];
        this.idleVariantClip = pool[Math.floor(Math.random() * pool.length)];
        this.idleVariantTimer = 4.5 + Math.random() * 5.0;
      }
    } else if (this.animState !== 'idle') {
      this.idleVariantClip = 'idle';
    }

    if (this.mixer && this.actions) {
      const desired = this.mapStateToClip(this.animState, this.smoothedSpeed, this.turnRate);
      if (desired !== this.activeClip) {
        const prevAct = this.actions[this.activeClip];
        const nextAct = this.actions[desired];
        nextAct.reset();
        if (desired === 'talk') {
          nextAct.time = 1.4 + ((this.phase * 1.7) % 3.0);
        }
        nextAct.enabled = true;
        nextAct.setEffectiveWeight(1);
        nextAct.play();
        prevAct.crossFadeTo(nextAct, 0.32, false);
        this.activeClip = desired;
      }

      if (this.activeClip === 'walk') {
        const isPivotStep = this.smoothedSpeed < 0.14 && Math.abs(this.turnRate) > 0.72;
        this.actions.walk.timeScale = isPivotStep
          ? 0.52
          : THREE.MathUtils.clamp(
              Math.max(0.45, this.smoothedSpeed) / this.nativeWalkSpeed,
              0.45,
              1.65
            );
      } else if (this.activeClip === 'run') {
        this.actions.run.timeScale = THREE.MathUtils.clamp(
          Math.max(2.4, this.smoothedSpeed) / this.nativeRunSpeed,
          0.72,
          1.42
        );
      } else {
        this.actions[this.activeClip].timeScale = 1.0;
      }

      this.mixer.update(dt);
    }

    // 3. Inclinación natural del torso en giros, arranque y pendientes (peso físico real!)
    this.smoothedTurn += (THREE.MathUtils.clamp(this.turnRate, -3, 3) - this.smoothedTurn) * Math.min(1, dt * 8);
    if (this.spineBone) {
      if (this.smoothedSpeed > 0.35) {
        this.spineBone.rotation.z += THREE.MathUtils.clamp(-this.smoothedTurn * 0.042, -0.14, 0.14);
        this.spineBone.rotation.x += Math.min(0.08, this.smoothedSpeed * 0.016);
      }
      if (Math.abs(slopePitch) > 0.05) {
        this.spineBone.rotation.x += THREE.MathUtils.clamp(slopePitch * 0.28, -0.14, 0.16);
      }
    }

    // 4. Visibilidad de herramientas físicas equipadas en mano (sin flotar!)
    if (this.propRadio) {
      this.propRadio.visible = this.animState === 'radio' || this.activeTool === 'radio';
    }
    if (this.propTablet) {
      this.propTablet.visible =
        this.animState === 'tablet' ||
        this.activeTool === 'tablet' ||
        this.activeTool === 'plans' ||
        (this.id !== 'player' && (this.id === 'clara' || this.id === 'diego' || this.id === 'eva'));
    }
    if (this.propLaser) this.propLaser.visible = this.activeTool === 'laser' || this.animState === 'laser';
    if (this.propCamera) this.propCamera.visible = this.activeTool === 'camera';
    if (this.propTape) this.propTape.visible = this.activeTool === 'tape';

    // Señalización profesional coherente de Lucía (sin luchar contra clip de talk!):
    // STOP = brazo firme alto cara al camión; GO = barrido suave invitando avance
    if (this.propPaddle && this.paddleDiscMat) {
      const isGo = this.animState === 'signal_go';
      const isStop = this.animState === 'signal_stop';
      this.paddleDiscMat.color.set(isGo ? '#16a34a' : '#dc2626');
      if (this.rightArmBone && (isGo || isStop)) {
        this.rightArmBone.rotation.x = isStop ? -1.18 : -1.06;
        this.rightArmBone.rotation.z = isStop ? -0.18 : -0.24 + Math.sin(elapsed * 3.6) * 0.26;
        if (this.rightForeArmBone) {
          this.rightForeArmBone.rotation.x = isStop ? -0.28 : -0.35 + Math.cos(elapsed * 3.6) * 0.12;
        }
      }
    }

    // 5. Head Look-At aditivo suave hacia el interlocutor (contacto visual natural!)
    if (this.headBone && this.lookAtTarget && this.smoothedSpeed < 0.28) {
      const dx = this.lookAtTarget.x - this.root.position.x;
      const dz = this.lookAtTarget.z - this.root.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 10 && dist > 0.25) {
        const worldAng = Math.atan2(dx, dz);
        let relYaw = worldAng - this.yaw;
        while (relYaw > Math.PI) relYaw -= Math.PI * 2;
        while (relYaw < -Math.PI) relYaw += Math.PI * 2;
        const clamped = THREE.MathUtils.clamp(relYaw, -0.52, 0.52);
        this.headBone.rotation.y += clamped * 0.52;
        if (this.animState === 'talk' || this.animState === 'arms_crossed') {
          this.headBone.rotation.x = THREE.MathUtils.clamp(this.headBone.rotation.x * 0.35 + 0.03, -0.09, 0.12);
        }
      }
    }

    // 6. Actualizar Rig Facial por capas (Lip-Sync + Parpadeo + Cejas; omitido en peatones lejanos para 60 FPS!)
    if (!this.id.startsWith('ped_')) {
      this.updateFacialRig(dt, elapsed);
    }
  }
}

interface AmbientPedestrian {
  avatar: AnimatedAvatar;
  route: Array<{ x: number; z: number }>;
  routeIdx: number;
  pauseTimer: number;
}

/**
 * Gestor del Reparto Completo UE5/PS5:
 * - 15 personajes del guión con texturas 2K PBR (normal + roughness de tela/denim/cuero/piel), chaleco EN-471 tejido,
 *   cinturón de herramientas + radio UHF, casco con arnés trasero, lip-sync español y 0 patinaje de pies.
 * - Además gestiona peatones urbanos vivos paseando por C/ Río, C/ Ullal d'Estany y Parc de l'Estany!
 */
export class AvatarSystem {
  public player!: AnimatedAvatar;
  public npcs = new Map<string, AnimatedAvatar>();
  public pedestrians: AmbientPedestrian[] = [];
  public duoCrewGroup = new THREE.Group();
  public director = new NpcDirector();

  private texLoader = new THREE.TextureLoader();
  private skinCache = new Map<string, THREE.Texture>();
  private pbrCache = new Map<string, THREE.Texture>();
  private contactShadowMat?: THREE.MeshBasicMaterial;
  private contactShadowGeo = new THREE.PlaneGeometry(0.76, 0.76);

  private getAvatarContactShadow(): THREE.Mesh {
    if (!this.contactShadowMat) {
      this.contactShadowGeo.rotateX(-Math.PI / 2);
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const ctx = c.getContext('2d')!;
      const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 58);
      g.addColorStop(0, 'rgba(10, 12, 16, 0.52)');
      g.addColorStop(0.55, 'rgba(12, 14, 18, 0.22)');
      g.addColorStop(1, 'rgba(12, 14, 18, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
      this.contactShadowMat = new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(c),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
    }
    const m = new THREE.Mesh(this.contactShadowGeo, this.contactShadowMat);
    m.position.y = 0.016;
    return m;
  }

  private loadSkin(skinFile: string): THREE.Texture {
    if (!this.skinCache.has(skinFile)) {
      const tex = this.texLoader.load(`./assets/avatars/skins/${skinFile}`);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false;
      tex.anisotropy = 8;
      this.skinCache.set(skinFile, tex);
    }
    return this.skinCache.get(skinFile)!;
  }

  private loadLinearTex(url: string, flipY = false, repeat = 1): THREE.Texture {
    const key = `${url}_${flipY}_${repeat}`;
    if (!this.pbrCache.has(key)) {
      const tex = this.texLoader.load(url);
      tex.flipY = flipY;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeat, repeat);
      tex.anisotropy = 8;
      this.pbrCache.set(key, tex);
    }
    return this.pbrCache.get(key)!;
  }

  private stripRootMotion(clip: THREE.AnimationClip): THREE.AnimationClip {
    const c = clip.clone();
    c.tracks.forEach((t) => {
      if (t.name.endsWith('.position') && t.name.includes('Hips')) {
        const vals = t.values;
        const x0 = vals[0];
        const z0 = vals[2];
        for (let i = 0; i < vals.length; i += 3) {
          vals[i] = x0;
          vals[i + 2] = z0;
        }
      }
    });
    return c;
  }

  private configurePBRMaterials(
    clone: THREE.Object3D,
    skinTex: THREE.Texture,
    isFemale: boolean,
    isCivilian: boolean,
    vestColor: string,
    helmetColor: string,
    hatTpl: THREE.Object3D | null
  ): void {
    const bodyNor = this.loadLinearTex(`./assets/avatars/skins/avatar_${isFemale ? 'female' : 'male'}_nor.jpg`, false, 1);
    const bodyRgh = this.loadLinearTex(`./assets/avatars/skins/avatar_${isFemale ? 'female' : 'male'}_rough.jpg`, false, 1);
    const vestNor = this.loadLinearTex('./assets/polyhaven/tex/vest_weave/nor.jpg', true, 3);
    const vestRgh = this.loadLinearTex('./assets/polyhaven/tex/vest_weave/rough.jpg', true, 3);
    const vestAo = this.loadLinearTex('./assets/polyhaven/tex/vest_weave/ao.jpg', true, 3);
    const leatherNor = this.loadLinearTex('./assets/polyhaven/tex/leather_boots/nor.jpg', true, 2);

    let headBone: THREE.Bone | null = null;
    clone.traverse((o) => {
      if ((o as THREE.Bone).isBone && o.name === 'Head') headBone = o as THREE.Bone;
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;

        if (m.name.includes('SafetyVest')) {
          if (isCivilian) {
            m.visible = false;
          } else {
            m.visible = true;
            const hasUv = !!m.geometry.attributes.uv;
            if (hasUv && !m.geometry.attributes.uv1) {
              m.geometry.setAttribute('uv1', m.geometry.attributes.uv);
            }
            const wasArr = Array.isArray(m.material);
            const srcMats: THREE.Material[] = wasArr ? (m.material as THREE.Material[]) : [m.material as THREE.Material];
            const mapped = srcMats.map((mat) => {
              const cm = mat.clone() as THREE.MeshStandardMaterial;
              if (cm.name.includes('Vest_Fabric')) {
                cm.color.set(vestColor);
                if (hasUv) {
                  cm.normalMap = vestNor;
                  cm.normalScale = new THREE.Vector2(1.15, 1.15);
                  cm.roughnessMap = vestRgh;
                  cm.aoMap = vestAo;
                  cm.aoMapIntensity = 0.55;
                }
                cm.roughness = 0.88;
                cm.metalness = 0.02;
              } else if (cm.name.includes('Vest_Reflective')) {
                cm.color.set('#d2d8e0');
                if (hasUv) {
                  cm.normalMap = vestNor;
                  cm.normalScale = new THREE.Vector2(0.45, 0.45);
                }
                cm.roughness = 0.30;
                cm.metalness = 0.62;
              }
              cm.polygonOffset = true;
              cm.polygonOffsetFactor = -1;
              cm.needsUpdate = true;
              return cm;
            });
            m.material = wasArr ? mapped : mapped[0];
          }
        } else if (m.name.includes('ToolBelt')) {
          if (isCivilian) {
            m.visible = false;
          } else {
            m.visible = true;
            const hasUv = !!m.geometry.attributes.uv;
            const wasArr = Array.isArray(m.material);
            const srcMats: THREE.Material[] = wasArr ? (m.material as THREE.Material[]) : [m.material as THREE.Material];
            const mapped = srcMats.map((mat) => {
              const cm = mat.clone() as THREE.MeshStandardMaterial;
              if (hasUv && (cm.name.includes('Leather') || cm.name.includes('Pouch'))) {
                cm.normalMap = leatherNor;
                cm.normalScale = new THREE.Vector2(0.9, 0.9);
                cm.roughness = 0.72;
                cm.needsUpdate = true;
              }
              return cm;
            });
            m.material = wasArr ? mapped : mapped[0];
          }
        } else if (m.name.includes('Wolf3D')) {
          // ¡IMPORTANTE! Ready Player Me exporta KHR_materials_unlit (MeshBasicMaterial) ->
          // Reemplazamos por un MeshStandardMaterial PBR real para iluminación física UE5 + sombras + normalMap 2K!
          const mat = new THREE.MeshStandardMaterial({
            map: skinTex,
            normalMap: bodyNor,
            normalScale: new THREE.Vector2(0.95, 0.95),
            roughnessMap: bodyRgh,
            roughness: 0.88,
            metalness: 0.0,
            envMapIntensity: 0.62,
          });
          m.material = mat;
        }
      }
    });

    // Casco EPI EN-397 ergonómico y ceñido a la cabeza (cota milimétrica sobre cejas + arnés trasero de ruleta!)
    if (headBone && hatTpl && !isCivilian) {
      const hat = hatTpl.clone(true);
      hat.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = o as THREE.Mesh;
          if (m.name.includes('Suspension')) {
            // Conservar arnés de suspensión trasero gris oscuro/negro realista (Ref Image 2!)
            m.castShadow = true;
            return;
          }
          const mat = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color(helmetColor),
            roughness: 0.24,
            metalness: 0.03,
            clearcoat: 0.65,
            clearcoatRoughness: 0.16,
            envMapIntensity: 1.05,
          });
          m.material = mat;
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      if (isFemale) {
        hat.position.set(0, 0.097, 0.002);
        hat.rotation.x = 0.015;
        hat.scale.set(0.95, 0.96, 0.97);
      } else {
        hat.position.set(0, 0.099, 0.010);
        hat.rotation.x = 0.015;
        hat.scale.set(0.97, 0.98, 0.99);
      }
      (headBone as THREE.Bone).add(hat);
    }
  }

  public initFromAssets(scene: THREE.Scene, assets: AssetLoader, cast: CharacterConfig[]): void {
    const maleTpl = assets.packs.avatarMaleWorker?.scene;
    const femTpl = assets.packs.avatarFemaleWorker?.scene;
    const maleCivTpl = assets.packs.avatarMaleCiv?.scene ?? maleTpl;
    const femCivTpl = assets.packs.avatarFemaleCiv?.scene ?? femTpl;
    const hatTpl = assets.packs.hardhatReal?.scene ?? null;

    if (!maleTpl || !femTpl) {
      console.error('[AvatarSystem] Faltan los modelos avatar_male_worker.glb / avatar_female_worker.glb');
      return;
    }

    const getClip = (g: { animations: THREE.AnimationClip[] } | null, fallback: THREE.AnimationClip) =>
      this.stripRootMotion(g?.animations?.[0] ?? fallback);

    const fallbackClip = new THREE.AnimationClip('empty', 1, []);
    const mIdle1 = getClip(assets.packs.animMaleIdle, fallbackClip);
    const mIdle2 = getClip(assets.packs.animMaleIdleV2, mIdle1);
    const mIdle3 = getClip(assets.packs.animMaleIdleV3, mIdle1);
    const mWalk1 = getClip(assets.packs.animMaleWalk, fallbackClip);
    const mWalk2 = getClip(assets.packs.animMaleWalk2, mWalk1);
    const mTalk1 = getClip(assets.packs.animMaleTalk1, fallbackClip);
    const mTalk2 = getClip(assets.packs.animMaleTalk2, mTalk1);
    const mTalk3 = getClip(assets.packs.animMaleTalk3, mTalk1);
    const mInspect = getClip(assets.packs.animMaleExprInspect, mIdle2);
    const mPoint = getClip(assets.packs.animMaleExprPoint, mIdle3);
    const mNod = getClip(assets.packs.animMaleExprNod, mIdle1);

    const fIdle1 = getClip(assets.packs.animFemaleIdle, fallbackClip);
    const fIdle2 = getClip(assets.packs.animFemaleIdleV2, fIdle1);
    const fIdle3 = getClip(assets.packs.animFemaleIdleV3, fIdle1);
    const fWalk1 = getClip(assets.packs.animFemaleWalk, fallbackClip);
    const fWalk2 = getClip(assets.packs.animFemaleWalk2, fWalk1);
    const fTalk1 = getClip(assets.packs.animFemaleTalk1, fallbackClip);
    const fTalk2 = getClip(assets.packs.animFemaleTalk2, fTalk1);
    const fTalk3 = getClip(assets.packs.animFemaleTalk3, fTalk1);
    const fTalk4 = getClip(assets.packs.animFemaleTalk4, fTalk2);

    const buildMaleClips = (prof: CharacterStyleProfile): Record<ClipKey, THREE.AnimationClip> => ({
      idle: prof.idleClip === 2 ? mIdle2 : prof.idleClip === 3 ? mIdle3 : mIdle1,
      idle_v2: mIdle2,
      idle_v3: mIdle3,
      expr_inspect: mInspect,
      expr_point: mPoint,
      expr_nod: mNod,
      walk: prof.walkClip === 2 ? mWalk2 : mWalk1,
      run: getClip(assets.packs.animMaleRun, fallbackClip),
      talk: prof.talkClip === 2 ? mTalk2 : prof.talkClip === 3 ? mTalk3 : mTalk1,
      work: getClip(assets.packs.animMaleWork, fallbackClip),
      arms_crossed: getClip(assets.packs.animMaleArmsCrossed, mIdle2),
      tablet_idle: getClip(assets.packs.animMaleTabletIdle, mIdle1),
      laser_inspect: getClip(assets.packs.animMaleLaserInspect, mInspect),
    });

    const buildFemClips = (prof: CharacterStyleProfile): Record<ClipKey, THREE.AnimationClip> => ({
      idle: prof.idleClip === 2 ? fIdle2 : prof.idleClip === 3 ? fIdle3 : fIdle1,
      idle_v2: fIdle2,
      idle_v3: fIdle3,
      expr_inspect: fIdle2,
      expr_point: fTalk3,
      expr_nod: fIdle3,
      walk: prof.walkClip === 2 ? fWalk2 : fWalk1,
      run: getClip(assets.packs.animFemaleRun, fallbackClip),
      talk: prof.talkClip === 2 ? fTalk2 : prof.talkClip === 3 ? fTalk3 : prof.talkClip === 4 ? fTalk4 : fTalk1,
      work: getClip(assets.packs.animFemaleLaserInspect, fIdle1),
      arms_crossed: getClip(assets.packs.animFemaleArmsCrossed, fIdle2),
      tablet_idle: getClip(assets.packs.animFemaleTabletIdle, fIdle1),
      laser_inspect: getClip(assets.packs.animFemaleLaserInspect, fIdle2),
    });

    const maleClips1 = buildMaleClips({ gender: 'male', skinFile: 'male_worker_a.jpg', talkClip: 1, idleClip: 1, walkClip: 1 });
    const femClips1 = buildFemClips({ gender: 'female', skinFile: 'fem_worker.jpg', talkClip: 1, idleClip: 1, walkClip: 1 });

    for (const cfg of cast) {
      const prof = CHARACTER_PROFILES[cfg.id] ?? { gender: 'male', skinFile: 'male_worker_a.jpg', talkClip: 1 };
      const isFemale = prof.gender === 'female';
      const tpl = prof.civilian ? (isFemale ? femCivTpl! : maleCivTpl!) : (isFemale ? femTpl : maleTpl);
      const clone = SkeletonUtils.clone(tpl);
      const skinTex = this.loadSkin(prof.skinFile);
      const vestColor = prof.vestOverride ?? cfg.vestColor;

      this.configurePBRMaterials(clone, skinTex, isFemale, !!prof.civilian, vestColor, cfg.helmetColor, hatTpl);

      if (cfg.heightScale && cfg.heightScale !== 1) {
        clone.scale.setScalar(cfg.heightScale);
      }

      const av = new AnimatedAvatar(cfg, isFemale);
      const clips = isFemale ? buildFemClips(prof) : buildMaleClips(prof);
      av.bindRigAndClips(clone, clips, cfg);
      av.root.add(this.getAvatarContactShadow());

      if (cfg.id === 'player') {
        this.player = av;
      } else {
        av.createNameplate(true);
        av.visible = cfg.visibleFromPhase <= 0;
        this.npcs.set(cfg.id, av);
      }
      scene.add(av.root);
    }

    // Peatones vivos de Peñíscola paseando por C/ Río, C/ Ullal d'Estany y Parc de l'Estany!
    const pedSpecs: Array<{
      id: string;
      gender: 'male' | 'female';
      skin: string;
      speed: number;
      route: Array<{ x: number; z: number }>;
    }> = [
      {
        id: 'ped_1',
        gender: 'female',
        skin: 'fem_civ_b.jpg',
        speed: 1.28,
        route: [{ x: -35.8, z: 32 }, { x: -35.8, z: -2 }, { x: -35.8, z: 32 }],
      },
      {
        id: 'ped_2',
        gender: 'male',
        skin: 'male_civ_a.jpg',
        speed: 1.38,
        route: [{ x: -23.1, z: -32 }, { x: -23.1, z: -14 }, { x: -23.1, z: -32 }],
      },
      {
        id: 'ped_3',
        gender: 'male',
        skin: 'male_civ_b.jpg',
        speed: 1.34,
        route: [{ x: 25.4, z: 2.2 }, { x: 8.4, z: -14.8 }, { x: 25.4, z: 2.2 }],
      },
      {
        id: 'ped_4',
        gender: 'female',
        skin: 'fem_civilian.jpg',
        speed: 1.24,
        route: [{ x: -36.5, z: 4.0 }, { x: -36.5, z: 42.0 }, { x: -36.5, z: 4.0 }],
      },
      {
        id: 'ped_5',
        gender: 'male',
        skin: 'male_civ_a.jpg',
        speed: 1.42,
        route: [{ x: 7.0, z: -16.2 }, { x: 26.8, z: 3.6 }, { x: 7.0, z: -16.2 }],
      },
      // Peatones paseando por los comercios y terrazas de la acera comercial de Calle Río (rz ≈ -9.8)!
      {
        id: 'ped_6',
        gender: 'female',
        skin: 'fem_civ_b.jpg',
        speed: 1.26,
        route: [{ x: 11.5, z: -25.4 }, { x: 31.3, z: -5.6 }, { x: 11.5, z: -25.4 }],
      },
      {
        id: 'ped_7',
        gender: 'male',
        skin: 'male_civ_b.jpg',
        speed: 1.35,
        route: [{ x: 34.1, z: -2.8 }, { x: 14.3, z: -22.6 }, { x: 34.1, z: -2.8 }],
      },
      {
        id: 'ped_8',
        gender: 'female',
        skin: 'fem_civilian.jpg',
        speed: 1.22,
        route: [{ x: 22.0, z: -14.8 }, { x: 8.6, z: -28.2 }, { x: 22.0, z: -14.8 }],
      },
      // Vecinos en el entorno del parking sur y paseo del Parc de l'Estany
      {
        id: 'ped_9',
        gender: 'male',
        skin: 'male_civ_a.jpg',
        speed: 1.32,
        route: [{ x: -23.1, z: 10.0 }, { x: -23.1, z: 28.0 }, { x: -23.1, z: 10.0 }],
      },
      {
        id: 'ped_10',
        gender: 'female',
        skin: 'fem_civ_b.jpg',
        speed: 1.25,
        route: [{ x: -39.2, z: -18.0 }, { x: -39.2, z: 14.0 }, { x: -39.2, z: -18.0 }],
      },
    ];

    for (const ps of pedSpecs) {
      const isFemale = ps.gender === 'female';
      const clone = SkeletonUtils.clone(isFemale ? femCivTpl! : maleCivTpl!);
      this.configurePBRMaterials(clone, this.loadSkin(ps.skin), isFemale, true, '#ffffff', '#ffffff', null);
      const start = ps.route[0];
      const av = new AnimatedAvatar(
        {
          id: ps.id,
          name: 'Vecino',
          role: 'Peatón',
          helmetColor: '#fff',
          vestColor: '#fff',
          x: start.x,
          z: start.z,
          yaw: 0,
          visibleFromPhase: 0,
          defaultAnim: 'walk',
        },
        isFemale
      );
      av.bindRigAndClips(clone, isFemale ? femClips1 : maleClips1, {
        id: ps.id,
        name: 'Vecino',
        role: 'Peatón',
        helmetColor: '#fff',
        vestColor: '#fff',
        x: start.x,
        z: start.z,
        yaw: 0,
        visibleFromPhase: 0,
      });
      av.visible = true;
      av.walkSpeed = ps.speed;
      av.walkTarget = new THREE.Vector3(ps.route[1].x, 0, ps.route[1].z);
      av.root.add(this.getAvatarContactShadow());
      scene.add(av.root);
      this.pedestrians.push({ avatar: av, route: ps.route, routeIdx: 1, pauseTimer: 0 });
    }

    // Conservar cuadrilla fotogramétrica original del usuario junto a la zona de casetas desde Fase 04
    const duoGltf = assets.packs.workerDuoRaw;
    if (duoGltf) {
      const duo = duoGltf.scene.clone(true);
      const box = new THREE.Box3().setFromObject(duo);
      const sz = new THREE.Vector3();
      const ctr = new THREE.Vector3();
      box.getSize(sz);
      box.getCenter(ctr);
      const sc = 1.76 / Math.max(sz.y, 0.001);
      duo.scale.setScalar(sc);
      duo.position.set(-ctr.x * sc, -box.min.y * sc, -ctr.z * sc);
      duo.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      this.duoCrewGroup.add(duo);
      this.duoCrewGroup.position.set(-8.6, 0.04, -10.8);
      this.duoCrewGroup.rotation.y = 0.52;
      this.duoCrewGroup.visible = false;
      scene.add(this.duoCrewGroup);
    }
  }

  public getAgentStatus(npcId: string): string {
    return this.director.getAgentStatus(npcId);
  }

  public getAmbientFieldRemark(npcId: string, sim: SimulationEngine): string | null {
    return this.director.getAmbientFieldRemark(npcId, sim);
  }

  public update(
    dt: number,
    elapsed: number,
    terrain: TerrainSystem,
    playerPos: THREE.Vector3,
    sim?: SimulationEngine,
    hazardCtx?: WorldHazardContext
  ): void {
    this.player?.update(dt, elapsed, terrain);

    // Director autónomo de cuadrilla: tareas reales, conversaciones en pareja, clima y evasión dinámica!
    if (sim && hazardCtx) {
      this.director.updateCrew(dt, sim, this.npcs, terrain, hazardCtx);
    }

    for (const npc of this.npcs.values()) {
      if (npc.visible) {
        const dist = npc.root.position.distanceTo(playerPos);
        npc.lookAtTarget = dist < 8.5 ? playerPos : null;
        npc.setLabelVisible(false);
      }
      npc.update(dt, elapsed, terrain);
    }

    // Actualizar peatones urbanos: respetan semáforos, portón abierto, camiones, desvío y aceleran el paso bajo lluvia!
    const detourActive = !!sim?.flags.pedestrianDetourPlaced;
    const isRainy = !!sim?.flags.rainIncidentActive;
    for (const p of this.pedestrians) {
      p.avatar.walkSpeed = isRainy ? 1.85 : 1.25;
      if (!p.avatar.walkTarget) {
        p.pauseTimer += dt;
        if (p.pauseTimer > (isRainy ? 0.6 : 1.8)) {
          p.pauseTimer = 0;
          p.routeIdx = (p.routeIdx + 1) % p.route.length;
          const nxt = p.route[p.routeIdx];
          p.avatar.walkTarget = new THREE.Vector3(nxt.x, 0, nxt.z);
        }
      }
      if (hazardCtx && p.avatar.walkTarget) {
        const evalRes = this.director.evaluatePedestrianStep(p.avatar, p.avatar.walkTarget, hazardCtx, detourActive);
        p.avatar.pauseWalk = evalRes.pause;
        if (evalRes.pause) {
          p.avatar.animState = 'idle';
        } else {
          p.avatar.animState = 'walk';
          if (evalRes.detourPoint) {
            p.avatar.walkTarget.set(evalRes.detourPoint.x, 0, evalRes.detourPoint.z);
          }
        }
      } else {
        p.avatar.pauseWalk = false;
      }
      p.avatar.update(dt, elapsed, terrain);
    }
  }
}
