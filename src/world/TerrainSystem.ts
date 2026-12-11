import * as THREE from 'three';
import {
  CABIN_SPECS,
  EXCAVATION_SECTORS,
  pointInPolygon,
  RAMP_RECT,
  SITE_POLYGON,
  TOPO_CONTROL_POINTS,
} from '../simulation/SiteLayout';
import { ControlPointReading, SectorId } from '../types/simulation';
import { MaterialLibrary } from './MaterialLibrary';
import { AssetLoader } from './AssetLoader';

interface GroundPropInstance {
  mesh: THREE.InstancedMesh;
  index: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  inCabinZone: boolean;
}

/**
 * Terreno Deformable PBR Fotogramétrico (Single Source of Truth):
 * - Usa texturas PBR fotogramétricas reales de Poly Haven (dirt_aerial_02 + excavated_soil_wall + brown_mud_02)
 *   con Normal Maps, Roughness Maps y AO Maps reales.
 * - Poblado orgánicamente con hierbas secas, matorrales mediterráneos y cantos rodados fotogramétricos CC0
 *   que desaparecen automáticamente cuando el jugador coloca casetas o excava esas zonas!
 * - Suelo + Colisión + Altura a pie + Volumetría real m³ + Topografía P1–P8 desde una única malla.
 */
export class TerrainSystem {
  public readonly gridSize = 160;
  public readonly worldSize = 56;
  public readonly halfSize = 28;
  public readonly cellSize: number;

  public heights: Float32Array;
  public initialHeights: Float32Array;
  public sectorMask: Int8Array;
  public mesh: THREE.Mesh;
  public waterMesh: THREE.Mesh;
  public spoilMoundMesh: THREE.Mesh;
  public scatterGroup = new THREE.Group();

  private geometry: THREE.PlaneGeometry;
  private colors: Float32Array;
  private dirty = false;
  private groundInstances: GroundPropInstance[] = [];
  private instDummy = new THREE.Object3D();
  private terrainMat!: THREE.MeshStandardMaterial;
  private terrainShaderUniforms?: { uRainWetness: { value: number } };
  private pitWaterMat!: THREE.MeshPhysicalMaterial;

  // Tonos de modulación sobre la textura fotogramétrica real (dirt_aerial_02)
  private readonly cSurfaceDry = new THREE.Color('#e6ddd0');
  private readonly cSubClay = new THREE.Color('#a46846');
  private readonly cDeepWet = new THREE.Color('#4a372a');
  private readonly cRampGravel = new THREE.Color('#bdb6a8');

  constructor(materials: MaterialLibrary) {
    this.cellSize = this.worldSize / this.gridSize;
    const vertCount = (this.gridSize + 1) * (this.gridSize + 1);
    this.heights = new Float32Array(vertCount);
    this.initialHeights = new Float32Array(vertCount);
    this.sectorMask = new Int8Array(vertCount);
    this.colors = new Float32Array(vertCount * 3);

    this.geometry = new THREE.PlaneGeometry(this.worldSize, this.worldSize, this.gridSize, this.gridSize);
    this.geometry.rotateX(-Math.PI / 2);
    // Copiar uv a uv1 para soporte de aoMap en Three.js
    this.geometry.setAttribute('uv1', this.geometry.attributes.uv);

    this.initializeBaseline();
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));

    const dirtPBR = materials.loadPolyHavenPBR('dirt_aerial_02', 9, 9);
    const excavPBR = materials.loadPolyHavenPBR('excavated_soil_wall', 14, 14);

    const mat = new THREE.MeshStandardMaterial({
      map: dirtPBR.map,
      normalMap: dirtPBR.normalMap,
      normalScale: new THREE.Vector2(0.66, 0.66),
      roughnessMap: dirtPBR.roughnessMap,
      aoMap: dirtPBR.aoMap,
      aoMapIntensity: 0.72,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.78,
    });

    // Shader PBR multi-estrato 4K anti-tiling + estratigrafía caliza/arcilla en taludes + respuesta física de humedad por lluvia!
    const rainWetUniform = { value: 0.0 };
    this.terrainShaderUniforms = { uRainWetness: rainWetUniform };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uExcavMap = { value: excavPBR.map };
      shader.uniforms.uExcavNor = { value: excavPBR.normalMap };
      shader.uniforms.uRainWetness = rainWetUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vWorldTerrainPos;\nvarying vec3 vWorldTerrainNor;`)
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>\nvWorldTerrainPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWorldTerrainNor = normalize(mat3(modelMatrix) * objectNormal);`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\nuniform sampler2D uExcavMap;\nuniform sampler2D uExcavNor;\nuniform float uRainWetness;\nvarying vec3 vWorldTerrainPos;\nvarying vec3 vWorldTerrainNor;`
        )
        .replace(
          '#include <map_fragment>',
          `
          #ifdef USE_MAP
            vec2 uvA = vWorldTerrainPos.xz * 0.21;
            mat2 rot37 = mat2(0.7986, -0.6018, 0.6018, 0.7986);
            vec2 uvB = (rot37 * vWorldTerrainPos.xz) * 0.108 + vec2(3.7, 1.9);
            vec2 uvC = (transpose(rot37) * vWorldTerrainPos.xz) * 0.34 + vec2(0.37, 0.84);
            float patchNoise = 0.5 + 0.5 * sin(vWorldTerrainPos.x * 0.31 + sin(vWorldTerrainPos.z * 0.27) * 1.4);
            vec4 drySample = mix(texture2D(map, uvA), texture2D(map, uvB), 0.39 + 0.29 * patchNoise);
            drySample = mix(drySample, texture2D(map, uvC), 0.34);
            drySample.rgb = mix(drySample.rgb, vec3(0.27, 0.20, 0.13), 0.24);
            // Proyección estratificada lateral sobre taludes y cortes verticales de excavación (bandas reales de arcilla/marga caliza!)
            float steepness = 1.0 - clamp(abs(vWorldTerrainNor.y), 0.0, 1.0);
            vec2 wallUV = vec2((vWorldTerrainPos.x + vWorldTerrainPos.z) * 0.32, vWorldTerrainPos.y * 0.65);
            vec4 wallSample = texture2D(uExcavMap, wallUV);
            float strataWave = sin(vWorldTerrainPos.y * 7.5 + sin(vWorldTerrainPos.x * 0.45 + vWorldTerrainPos.z * 0.35) * 0.6);
            vec3 strataTint = mix(vec3(0.84, 0.74, 0.62), vec3(1.10, 0.98, 0.84), smoothstep(-0.6, 0.7, strataWave));
            wallSample.rgb *= mix(vec3(1.0), strataTint, clamp(steepness * 1.35, 0.0, 0.75));
            vec4 floorCutSample = texture2D(uExcavMap, vWorldTerrainPos.xz * 0.24 + vec2(0.4, 0.2));
            float cutBlend = clamp(smoothstep(-0.12, -0.58, vWorldTerrainPos.y) + steepness * 1.15, 0.0, 1.0);
            vec4 cutFinal = mix(floorCutSample, wallSample, clamp(steepness * 1.6, 0.0, 1.0));
            vec4 sampledDiffuseColor = mix(drySample, cutFinal, cutBlend);
            // Oscurecimiento natural de tierra húmeda en fondo de foso y bajo lluvia
            float dampZone = clamp(uRainWetness * 0.85 + smoothstep(-1.45, -2.05, vWorldTerrainPos.y) * 0.42, 0.0, 1.0);
            sampledDiffuseColor.rgb *= mix(1.0, 0.66, dampZone);
            diffuseColor *= sampledDiffuseColor;
          #endif
          `
        );
    };
    mat.customProgramCacheKey = () => 'excavation-soil-strata';
    this.terrainMat = mat;

    this.mesh = new THREE.Mesh(this.geometry, mat);
    this.mesh.receiveShadow = true;
    this.mesh.name = 'SiteTerrain';
    this.scatterGroup.name = 'NaturalSiteScatter';

    // Montón realista 3D de tierras excavadas (acopio temporal que crece según m³ excavados -> Ref Image 3!)
    const moundGeo = new THREE.ConeGeometry(3.2, 2.1, 24, 6);
    const mPos = moundGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < mPos.count; i++) {
      const mx = mPos.getX(i);
      const my = mPos.getY(i);
      const mz = mPos.getZ(i);
      const lump = 1.0 + 0.12 * Math.sin(mx * 1.8 + mz * 1.3) * Math.cos(my * 2.1);
      mPos.setXYZ(i, mx * lump, my + 1.05, mz * lump);
    }
    moundGeo.computeVertexNormals();
    const moundMat = new THREE.MeshStandardMaterial({
      map: excavPBR.map,
      normalMap: excavPBR.normalMap,
      normalScale: new THREE.Vector2(1.8, 1.8),
      roughnessMap: excavPBR.roughnessMap,
      color: '#a97b56',
      roughness: 0.96,
    });
    this.spoilMoundMesh = new THREE.Mesh(moundGeo, moundMat);
    // Situado exactamente dentro de la bahía autorizada de acopio temporal de tierras (sin solapar casetas ni RCD!)
    this.spoilMoundMesh.position.set(19.2, 0.02, 6.8);
    this.spoilMoundMesh.scale.set(0.01, 0.01, 0.01);
    this.spoilMoundMesh.castShadow = true;
    this.spoilMoundMesh.receiveShadow = true;
    this.spoilMoundMesh.visible = false;
    this.scatterGroup.add(this.spoilMoundMesh);

    const waterGeo = new THREE.PlaneGeometry(34, 24);
    waterGeo.rotateX(-Math.PI / 2);
    const pitNor = materials.loadPolyHavenPBR('brown_mud_02', 8, 6).normalMap;
    this.pitWaterMat = new THREE.MeshPhysicalMaterial({
      color: '#463f30',
      roughness: 0.06,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      reflectivity: 0.96,
      normalMap: pitNor,
      normalScale: new THREE.Vector2(0.18, 0.18),
      transparent: true,
      opacity: 0.86,
      envMapIntensity: 1.65,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, this.pitWaterMat);
    this.waterMesh.position.set(1.0, -2.5, 2.0);
    this.waterMesh.visible = false;
    this.waterMesh.receiveShadow = true;
  }

  public setRainWetness(active: boolean): void {
    const wet = active ? 1.0 : 0.0;
    if (this.terrainShaderUniforms) {
      this.terrainShaderUniforms.uRainWetness.value = wet;
    }
    this.terrainMat.roughness = active ? 0.56 : 0.94;
    this.terrainMat.envMapIntensity = active ? 1.38 : 0.78;
  }

  public updateWaterAnim(elapsed: number): void {
    if (this.waterMesh.visible && this.pitWaterMat.normalMap) {
      this.pitWaterMat.normalMap.offset.set((elapsed * 0.025) % 1, (elapsed * 0.018) % 1);
    }
  }

  /**
   * Construye un mechón 3D geométrico orgánico de hierba seca costera mediterránea (cero tarjetas negras alpha!)
   * -> 12 briznas curvadas cónicas con degradado de raíz ocre a puntas verde-oliva/dorado (solo 36 tris/mechón!).
   */
  private createMediterraneanGrassTuftGeometry(): THREE.BufferGeometry {
    const positions: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    const baseCol = new THREE.Color('#6c6838');
    const tipColA = new THREE.Color('#98a64c');
    const tipColB = new THREE.Color('#c6b46a');

    const blades = 11;
    for (let i = 0; i < blades; i++) {
      const ang = (i / blades) * Math.PI * 2 + (i % 3) * 0.25;
      const rad = 0.04 + (i % 3) * 0.045;
      const bx = Math.cos(ang) * rad;
      const bz = Math.sin(ang) * rad;
      const h = 0.16 + ((i * 37) % 10) * 0.018;
      const lean = 0.08 + ((i * 19) % 7) * 0.018;
      const w = 0.022;
      const tx = -Math.sin(ang) * w;
      const tz = Math.cos(ang) * w;
      const dx = Math.cos(ang) * lean;
      const dz = Math.sin(ang) * lean;
      const tipCol = i % 2 === 0 ? tipColA : tipColB;

      // Two-segment curved tapering grass blade (3 triangles = crisp silhouette from all angles!)
      const p0 = [bx - tx, 0, bz - tz];
      const p1 = [bx + tx, 0, bz + tz];
      const pm0 = [bx + dx * 0.45 - tx * 0.55, h * 0.52, bz + dz * 0.45 - tz * 0.55];
      const pm1 = [bx + dx * 0.45 + tx * 0.55, h * 0.52, bz + dz * 0.45 + tz * 0.55];
      const pt = [bx + dx, h, bz + dz];

      const pushTri = (a: number[], b: number[], c: number[], ca: THREE.Color, cb: THREE.Color, cc: THREE.Color) => {
        positions.push(...a, ...b, ...c);
        normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
        colors.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
      };
      const midCol = baseCol.clone().lerp(tipCol, 0.55);
      pushTri(p0, p1, pm1, baseCol, baseCol, midCol);
      pushTri(p0, pm1, pm0, baseCol, midCol, midCol);
      pushTri(pm0, pm1, pt, midCol, midCol, tipCol);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Llena el solar baldío con matojos 3D de hierba costera mediterránea y cantos rodados optimizados
   * usando InstancedMesh (¡solo 2 draw calls y ~12k tris en total -> 0 tarjetas negras y 60 FPS reales!).
   */
  public populateNaturalGroundDetail(assets: AssetLoader): void {
    const extractFirstMesh = (
      tpl: THREE.Group | null,
      tintHex?: string
    ): { geo: THREE.BufferGeometry; mat: THREE.Material } | null => {
      if (!tpl) return null;
      tpl.updateMatrixWorld(true);
      let found: THREE.Mesh | null = null;
      tpl.traverse((o) => {
        if (!found && (o as THREE.Mesh).isMesh) found = o as THREE.Mesh;
      });
      if (!found) return null;
      const fm = found as THREE.Mesh;
      const geo = fm.geometry.clone();
      geo.applyMatrix4(fm.matrixWorld);
      const srcMat = Array.isArray(fm.material) ? fm.material[0] : fm.material;
      const mat = srcMat.clone() as THREE.MeshStandardMaterial;
      mat.metalness = 0.0;
      mat.roughness = 0.92;
      if (tintHex) mat.color.multiply(new THREE.Color(tintHex));
      return { geo, mat };
    };

    const grassSpec = {
      geo: this.createMediterraneanGrassTuftGeometry(),
      mat: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.0,
        side: THREE.DoubleSide,
      }),
    };
    const stone = extractFirstMesh(assets.getNormalizedWhole(assets.packs.phStone, 0.20), '#d6cec0');

    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const nearCabin = (x: number, z: number) =>
      CABIN_SPECS.some((c) => Math.hypot(x - c.x, z - c.z) < Math.max(c.length, c.width) * 0.65);

    const spawnInstanced = (
      spec: { geo: THREE.BufferGeometry; mat: THREE.Material } | null,
      placements: Array<{ x: number; z: number; scale: number; rotY: number }>
    ) => {
      if (!spec || placements.length === 0) return;
      const im = new THREE.InstancedMesh(spec.geo, spec.mat, placements.length);
      im.castShadow = false;
      im.receiveShadow = true;
      placements.forEach((p, idx) => {
        const y = this.getHeightAt(p.x, p.z) - 0.012;
        this.instDummy.position.set(p.x, y, p.z);
        this.instDummy.rotation.set(0, p.rotY, 0);
        this.instDummy.scale.setScalar(p.scale);
        this.instDummy.updateMatrix();
        im.setMatrixAt(idx, this.instDummy.matrix);
        this.groundInstances.push({
          mesh: im,
          index: idx,
          x: p.x,
          y,
          z: p.z,
          rotY: p.rotY,
          scale: p.scale,
          inCabinZone: nearCabin(p.x, p.z),
        });
      });
      im.instanceMatrix.needsUpdate = true;
      this.scatterGroup.add(im);
    };

    const grassPlaces: Array<{ x: number; z: number; scale: number; rotY: number }> = [];
    const stonePlaces: Array<{ x: number; z: number; scale: number; rotY: number }> = [];

    // 1. Clústeres naturales de hierba seca costera mediterránea (verde-oliva/dorado en bordes y zonas baldías!)
    for (let i = 0; i < 68; i++) {
      const x = -20.2 + rand() * 44;
      const z = -19.2 + rand() * 33.2;
      if (!pointInPolygon(x, z, SITE_POLYGON)) continue;
      if (Math.hypot(x - 2.2, z + 19.2) < 4.2) continue;
      grassPlaces.push({ x, z, scale: 0.78 + rand() * 0.95, rotY: rand() * Math.PI * 2 });
    }

    // 2. Cantos rodados y piedras calizas mediterráneas dispersas sobre el solar baldío (180 tris/piedra!)
    for (let i = 0; i < 58; i++) {
      const x = -20.5 + rand() * 44;
      const z = -19.5 + rand() * 33.5;
      if (!pointInPolygon(x, z, SITE_POLYGON)) continue;
      if (Math.hypot(x - 2.2, z + 19.2) < 3.0) continue;
      stonePlaces.push({ x, z, scale: 0.42 + rand() * 0.85, rotY: rand() * Math.PI * 2 });
    }

    spawnInstanced(grassSpec, grassPlaces);
    spawnInstanced(stone, stonePlaces);
  }

  /**
   * Limpia vegetación y piedras automáticamente en zonas ya implantadas (casetas/acopios) o excavadas
   */
  public syncScatterVisibility(cabinsDelivered: boolean, perimeterClosed: boolean): void {
    const touched = new Set<THREE.InstancedMesh>();
    for (const p of this.groundInstances) {
      const h = this.getHeightAt(p.x, p.z);
      const isExcavated = h < -0.15;
      const clearedByCabins = cabinsDelivered && (p.inCabinZone || (p.x < -12 && p.z < -4));
      const clearedByGate = perimeterClosed && p.x < -14 && Math.abs(p.z - 5.5) < 4.5;
      const visible = !isExcavated && !clearedByCabins && !clearedByGate;
      this.instDummy.position.set(p.x, visible ? p.y : -20, p.z);
      this.instDummy.rotation.set(0, p.rotY, 0);
      this.instDummy.scale.setScalar(visible ? p.scale : 0.0001);
      this.instDummy.updateMatrix();
      p.mesh.setMatrixAt(p.index, this.instDummy.matrix);
      touched.add(p.mesh);
    }
    for (const im of touched) im.instanceMatrix.needsUpdate = true;
  }

  private initializeBaseline(): void {
    const pos = this.geometry.attributes.position as THREE.BufferAttribute;
    const cols = this.gridSize + 1;

    for (let iz = 0; iz <= this.gridSize; iz++) {
      for (let ix = 0; ix <= this.gridSize; ix++) {
        const idx = iz * cols + ix;
        const x = pos.getX(idx);
        const z = pos.getZ(idx);

        const inSite = pointInPolygon(x, z, SITE_POLYGON);
        // Relieve suave natural SIEMPRE positivo (+0.03..+0.12 m) dentro del solar -> CERO óvalos grises de asfalto!
        // Fuera de parcela desciende limpiamente a -0.28 m bajo las aceras/calzadas.
        const distCenter = Math.hypot(x, z);
        const subtleBump = !inSite
          ? -0.28
          : distCenter < 16
            ? 0.065 + Math.sin(x * 0.28) * Math.cos(z * 0.34) * 0.038 + Math.sin(x * 0.72 + z * 0.55) * 0.015
            : 0.038;

        this.heights[idx] = subtleBump;
        this.initialHeights[idx] = subtleBump;
        pos.setY(idx, subtleBump);

        let mask = 0;
        if (
          x >= EXCAVATION_SECTORS.A.minX &&
          x <= EXCAVATION_SECTORS.A.maxX &&
          z >= EXCAVATION_SECTORS.A.minZ &&
          z <= EXCAVATION_SECTORS.A.maxZ
        ) {
          mask = 1;
        } else if (
          x >= EXCAVATION_SECTORS.B.minX &&
          x <= EXCAVATION_SECTORS.B.maxX &&
          z >= EXCAVATION_SECTORS.B.minZ &&
          z <= EXCAVATION_SECTORS.B.maxZ
        ) {
          mask = 2;
        } else if (
          x >= EXCAVATION_SECTORS.C.minX &&
          x <= EXCAVATION_SECTORS.C.maxX &&
          z >= EXCAVATION_SECTORS.C.minZ &&
          z <= EXCAVATION_SECTORS.C.maxZ
        ) {
          mask = 3;
        } else if (
          x >= RAMP_RECT.minX &&
          x <= RAMP_RECT.maxX &&
          z >= RAMP_RECT.minZ &&
          z <= RAMP_RECT.maxZ
        ) {
          mask = 4;
        }
        this.sectorMask[idx] = mask;
        this.updateVertexColor(idx, 0, mask === 4, x, z);
      }
    }
    pos.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  private updateVertexColor(idx: number, cutDepth: number, isRamp: boolean, x = 0, z = 0): void {
    const tmp = new THREE.Color();
    if (isRamp && cutDepth > 0.05) {
      tmp.copy(this.cRampGravel);
    } else if (cutDepth <= 0.06) {
      // Manchas orgánicas de tierra más clara/oscura en superficie baldía
      const organic = 0.88 + 0.14 * Math.sin(x * 0.19 + z * 0.13) * Math.cos(z * 0.24 - x * 0.11);
      tmp.copy(this.cSurfaceDry).multiplyScalar(organic);
    } else if (cutDepth < 1.1) {
      const t = Math.min(1, cutDepth / 1.1);
      tmp.copy(this.cSurfaceDry).lerp(this.cSubClay, t);
    } else {
      const t = Math.min(1, (cutDepth - 1.1) / 1.0);
      tmp.copy(this.cSubClay).lerp(this.cDeepWet, t);
    }
    this.colors[idx * 3] = tmp.r;
    this.colors[idx * 3 + 1] = tmp.g;
    this.colors[idx * 3 + 2] = tmp.b;
  }

  public exteriorHeightAt: (x: number, z: number) => number = () => 0.04;

  public getHeightAt(x: number, z: number): number {
    if (Math.abs(x) >= this.halfSize || Math.abs(z) >= this.halfSize || !pointInPolygon(x, z, SITE_POLYGON)) {
      return this.exteriorHeightAt(x, z);
    }
    const fx = (x + this.halfSize) / this.cellSize;
    const fz = (z + this.halfSize) / this.cellSize;
    const ix = Math.max(0, Math.min(this.gridSize - 1, Math.floor(fx)));
    const iz = Math.max(0, Math.min(this.gridSize - 1, Math.floor(fz)));
    const tx = fx - ix;
    const tz = fz - iz;
    const cols = this.gridSize + 1;

    const h00 = this.heights[iz * cols + ix];
    const h10 = this.heights[iz * cols + (ix + 1)];
    const h01 = this.heights[(iz + 1) * cols + ix];
    const h11 = this.heights[(iz + 1) * cols + (ix + 1)];

    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }

  public digBucketAt(
    wx: number,
    wz: number,
    radius: number,
    cutStep: number,
    allowedSector: SectorId,
    leaveTrimBump = false,
    maxVolumeM3 = Infinity
  ): number {
    if (maxVolumeM3 <= 0) return 0;
    const allowedCode = allowedSector === 'A' ? 1 : allowedSector === 'B' ? 2 : 3;
    const rect = EXCAVATION_SECTORS[allowedSector];
    const pos = this.geometry.attributes.position as THREE.BufferAttribute;
    const colAttr = this.geometry.attributes.color as THREE.BufferAttribute;
    const cols = this.gridSize + 1;
    const cellArea = this.cellSize * this.cellSize;

    const minIx = Math.max(1, Math.floor((wx - radius + this.halfSize) / this.cellSize));
    const maxIx = Math.min(this.gridSize - 1, Math.ceil((wx + radius + this.halfSize) / this.cellSize));
    const minIz = Math.max(1, Math.floor((wz - radius + this.halfSize) / this.cellSize));
    const maxIz = Math.min(this.gridSize - 1, Math.ceil((wz + radius + this.halfSize) / this.cellSize));

    const cuts: { index: number; deltaH: number }[] = [];
    let potentialVolume = 0;

    for (let iz = minIz; iz <= maxIz; iz++) {
      for (let ix = minIx; ix <= maxIx; ix++) {
        const idx = iz * cols + ix;
        const mask = this.sectorMask[idx];
        const vx = pos.getX(idx);
        const vz = pos.getZ(idx);

        // Permitir fusión limpia sobre la costura interior entre sectores colindantes (A/B/C) para que NUNCA quede un tabique fino de tierra!
        let isSeamBlend = false;
        if (mask !== allowedCode && !(allowedSector === 'C' && mask === 4)) {
          if (mask === 1 || mask === 2 || mask === 3) {
            const nearRectX = vx >= rect.minX - 0.95 && vx <= rect.maxX + 0.95;
            const nearRectZ = vz >= rect.minZ - 0.95 && vz <= rect.maxZ + 0.95;
            if (nearRectX && nearRectZ) {
              isSeamBlend = true;
            } else {
              continue;
            }
          } else {
            continue;
          }
        }

        const dist = Math.hypot(vx - wx, vz - wz);
        if (dist > radius) continue;

        const ownSector: SectorId = mask === 1 ? 'A' : mask === 2 ? 'B' : 'C';
        const ownRect = EXCAVATION_SECTORS[ownSector];
        let targetY = -ownRect.targetDepth;
        if (mask === 4) {
          const t = Math.max(0, Math.min(1, (vx - RAMP_RECT.minX) / (RAMP_RECT.maxX - RAMP_RECT.minX)));
          targetY = -t * 1.85;
        } else {
          // Respetar talud natural SÓLO en bordes exteriores reales del vaso (jamás en costuras interiores A-B, A-C o B-C!)
          const edgeDistMinX = ownSector === 'B' ? 99 : vx - ownRect.minX;
          const edgeDistMaxX = ownSector === 'C' ? 99 : ownRect.maxX - vx;
          const edgeDistMinZ = ownSector === 'B' || ownSector === 'C' ? (vx > EXCAVATION_SECTORS.A.maxX ? vz - ownRect.minZ : 99) : vz - ownRect.minZ;
          const edgeDistMaxZ = ownSector === 'A' ? 99 : ownRect.maxZ - vz;
          const minEdge = Math.min(edgeDistMinX, edgeDistMaxX, edgeDistMinZ, edgeDistMaxZ);
          if (minEdge < ownRect.targetDepth * 0.42) {
            targetY = -Math.max(0.18, (minEdge / (ownRect.targetDepth * 0.42)) * ownRect.targetDepth);
          }
          if (leaveTrimBump && ownSector === 'B' && Math.hypot(vx - 11.0, vz - 8.5) < 2.2) {
            targetY = Math.max(targetY, -1.78);
          }
          // En la transición entre B (-2.10 m) y C (-1.85 m) sobre x = -2.5, rampa suave continua de 0.9 m sin escalón brusco!
          if (ownSector === 'B' && vx < -1.6 && vz >= 2.2) {
            const blendT = Math.max(0, Math.min(1, (vx - -2.5) / 0.9));
            targetY = Math.max(targetY, -(1.85 + blendT * 0.25));
          }
        }

        const falloff = Math.pow(0.5 * (1 + Math.cos((dist / radius) * Math.PI)), 0.75);
        const currentY = this.heights[idx];
        if (currentY <= targetY + 0.005) continue;

        const nextY = Math.max(targetY, currentY - cutStep * (isSeamBlend ? 1.15 : 1.38) * (0.48 + 0.52 * falloff));
        const deltaH = currentY - nextY;
        cuts.push({ index: idx, deltaH });
        potentialVolume += deltaH * cellArea;
      }
    }

    if (potentialVolume <= 0) return 0;

    // Scale the whole cut so a full truck cannot remove more ground than it can carry.
    const cutRatio = Math.min(1, maxVolumeM3 / potentialVolume);
    for (const { index, deltaH } of cuts) {
      const nextY = this.heights[index] - deltaH * cutRatio;
      this.heights[index] = nextY;
      pos.setY(index, nextY);
      const cutDepth = this.initialHeights[index] - nextY;
      this.updateVertexColor(index, cutDepth, this.sectorMask[index] === 4, pos.getX(index), pos.getZ(index));
    }
    this.dirty = true;

    if (this.dirty) {
      pos.needsUpdate = true;
      colAttr.needsUpdate = true;
      this.geometry.computeVertexNormals();
      this.dirty = false;
      this.syncScatterVisibility(true, true);
    }

    return potentialVolume * cutRatio;
  }

  public getNextDigTarget(sector: SectorId, leaveTrimBump = false): { x: number; z: number; remainingM3: number } | null {
    const code = sector === 'A' ? 1 : sector === 'B' ? 2 : 3;
    const rect = EXCAVATION_SECTORS[sector];
    const pos = this.geometry.attributes.position as THREE.BufferAttribute;
    const cols = this.gridSize + 1;
    const cellArea = this.cellSize * this.cellSize;

    let bestX = (rect.minX + rect.maxX) * 0.5;
    let bestZ = (rect.minZ + rect.maxZ) * 0.5;
    let bestDelta = 0;
    let remaining = 0;

    for (let iz = 1; iz < this.gridSize; iz++) {
      for (let ix = 1; ix < this.gridSize; ix++) {
        const idx = iz * cols + ix;
        const mask = this.sectorMask[idx];
        if (mask !== code && !(sector === 'C' && mask === 4)) continue;
        const vx = pos.getX(idx);
        const vz = pos.getZ(idx);

        let targetY = -rect.targetDepth;
        if (mask === 4) {
          const t = Math.max(0, Math.min(1, (vx - RAMP_RECT.minX) / (RAMP_RECT.maxX - RAMP_RECT.minX)));
          targetY = -t * 1.85;
        } else {
          const edgeDistMinX = sector === 'B' ? 99 : vx - rect.minX;
          const edgeDistMaxX = sector === 'C' ? 99 : rect.maxX - vx;
          const edgeDistMinZ = sector === 'B' || sector === 'C' ? (vx > EXCAVATION_SECTORS.A.maxX ? vz - rect.minZ : 99) : vz - rect.minZ;
          const edgeDistMaxZ = sector === 'A' ? 99 : rect.maxZ - vz;
          const minEdge = Math.min(edgeDistMinX, edgeDistMaxX, edgeDistMinZ, edgeDistMaxZ);
          if (minEdge < rect.targetDepth * 0.42) {
            targetY = -Math.max(0.18, (minEdge / (rect.targetDepth * 0.42)) * rect.targetDepth);
          }
          if (leaveTrimBump && sector === 'B' && Math.hypot(vx - 11.0, vz - 8.5) < 2.2) {
            targetY = Math.max(targetY, -1.78);
          }
          if (sector === 'B' && vx < -1.6 && vz >= 2.2) {
            const blendT = Math.max(0, Math.min(1, (vx - -2.5) / 0.9));
            targetY = Math.max(targetY, -(1.85 + blendT * 0.25));
          }
        }

        const delta = this.heights[idx] - targetY;
        if (delta > 0.08) {
          remaining += delta * cellArea;
          if (delta > bestDelta) {
            bestDelta = delta;
            bestX = vx;
            bestZ = vz;
          }
        }
      }
    }

    if (bestDelta < 0.08) return null;
    return { x: bestX, z: bestZ, remainingM3: remaining };
  }

  public computeSectorVolumeM3(sector: SectorId): { excavatedM3: number; avgDepthM: number } {
    const code = sector === 'A' ? 1 : sector === 'B' ? 2 : 3;
    const cellArea = this.cellSize * this.cellSize;
    let vol = 0;
    let count = 0;
    let depthSum = 0;
    for (let i = 0; i < this.heights.length; i++) {
      if (this.sectorMask[i] === code || (sector === 'C' && this.sectorMask[i] === 4)) {
        const d = Math.max(0, this.initialHeights[i] - this.heights[i]);
        vol += d * cellArea;
        depthSum += d;
        count++;
      }
    }
    return { excavatedM3: Math.round(vol * 10) / 10, avgDepthM: count ? Math.round((depthSum / count) * 100) / 100 : 0 };
  }

  public readControlPoints(): ControlPointReading[] {
    return TOPO_CONTROL_POINTS.map((p) => {
      const measuredY = Math.round(this.getHeightAt(p.x, p.z) * 100) / 100;
      const deviationM = Math.round((measuredY - p.targetY) * 100) / 100;
      return {
        id: p.id,
        sector: p.sector,
        x: p.x,
        z: p.z,
        targetY: p.targetY,
        measuredY,
        deviationM,
        compliant: Math.abs(deviationM) <= 0.14,
      };
    });
  }

  public setGroundwaterLevel(active: boolean, levelY = -1.65): void {
    this.waterMesh.visible = active;
    if (active) this.waterMesh.position.y = levelY;
  }

  public updateSpoilMound(excavatedM3: number): void {
    if (excavatedM3 < 4) {
      this.spoilMoundMesh.visible = false;
      return;
    }
    this.spoilMoundMesh.visible = true;
    const t = Math.min(1.25, 0.28 + excavatedM3 / 340);
    this.spoilMoundMesh.scale.set(t * 1.15, t * 0.95, t * 1.08);
  }

  public exportHeights(): number[] {
    return Array.from(this.heights, (v) => Math.round(v * 1000) / 1000);
  }

  public importHeights(data: number[]): void {
    if (data.length !== this.heights.length) return;
    const pos = this.geometry.attributes.position as THREE.BufferAttribute;
    const colAttr = this.geometry.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < data.length; i++) {
      this.heights[i] = data[i];
      pos.setY(i, data[i]);
      const cutDepth = Math.max(0, this.initialHeights[i] - data[i]);
      this.updateVertexColor(i, cutDepth, this.sectorMask[i] === 4, pos.getX(i), pos.getZ(i));
    }
    pos.needsUpdate = true;
    colAttr.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}
