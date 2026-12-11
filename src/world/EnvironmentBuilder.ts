import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { ACCESS_POINTS, RIO_EDGE_ANGLE } from '../simulation/SiteLayout';
import { PhysicsWorld } from '../engine/PhysicsWorld';
import { MaterialLibrary } from './MaterialLibrary';
import { AssetLoader } from './AssetLoader';
import { SkyAtmosphereSystem } from './SkyAtmosphereSystem';
import { buildUrbanStreets } from './UrbanStreets';
import { buildUrbanBackdrop } from './UrbanBackdrop';
import { RIO_CENTER, RIO_ORIGIN, RIO_WIDTH, rioWorldPoint, streetPoint, STREET_SURFACE_Y, ULLAL_CENTER, ULLAL_WIDTH, ULLAL_X } from './StreetPlan';
import { makeStreetRoutes, TrafficRoute } from './TrafficRoute';
import { prepareVehicleMaterials } from './VehicleMaterials';
import { refitCityFacades } from './CityFacade';

type VehicleKind = 'su7' | 'gclass' | 'suv' | 'van';
const ROAD_MANHOLE_BASE = STREET_SURFACE_Y - 0.005;

interface CarLightRig {
  headMat: THREE.MeshStandardMaterial;
  tailMat: THREE.MeshStandardMaterial;
  headPoolMat: THREE.MeshBasicMaterial;
  bodyTiltObj: THREE.Object3D;
}

interface AmbientCar {
  group: THREE.Group;
  route: TrafficRoute;
  routeId: 'north' | 'south' | 'east' | 'west';
  distance: number;
  speed: number;
  currentSpeed: number;
  length: number;
  halfWidth: number;
  respawnDelay: number;
  signalLines: number[];
  workZoneLine?: number;
  lights: CarLightRig;
}

interface LagoonDuck {
  group: THREE.Group;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  speed: number;
  phase: number;
}

interface TrafficLightRig {
  redMats: THREE.MeshStandardMaterial[];
  amberMats: THREE.MeshStandardMaterial[];
  greenMats: THREE.MeshStandardMaterial[];
  pedRedMat?: THREE.MeshStandardMaterial;
  pedGreenMat?: THREE.MeshStandardMaterial;
}

/**
 * Entorno Urbano Real de Peñíscola — Recreación Milimétrica PS5 / GTA 6:
 * - Arquitectura 3D real modelada en Blender 5.2 (`peniscola_city.glb` Draco): 13 edificios mediterráneos
 *   con ventanas rehundidas 28 cm, persianas, balcones 3D con barandillas, comercios, toldos, equipos A/C,
 *   bajantes y cubiertas de teja cerámica (fiel a vista satelital Esri Z19 y fotos reales 01/04/06 del TFG).
 * - Parc de l'Estany (Marjal de Peñíscola): laguna turquesa con reflejo físico, muro de mampostería,
 *   pasarela de madera arqueada, paseo peatonal con bancos/farolas y aparcamiento público NW.
 * - Semáforos urbanos españoles 3D (`traffic_light.glb`) con ciclo Rojo/Ámbar/Verde sincronizado con el tráfico real.
 * - Coches y furgonetas 3D reales en Draco (BMW M2, Xiaomi SU7, Mercedes G-Class, Mercedes Sprinter).
 * - Suelo exterior perforado exactamente con `SITE_POLYGON`: CERO óvalos grises ni z-fighting en el solar.
 */
export class EnvironmentBuilder {
  public group = new THREE.Group();
  public sunLight!: THREE.DirectionalLight;
  public hemiLight!: THREE.HemisphereLight;
  public fillLight!: THREE.DirectionalLight;

  public blockingVan!: THREE.Group;
  public trafficBlockCar!: THREE.Group;
  public rainPoints!: THREE.LineSegments;
  public streetLampsLights: THREE.PointLight[] = [];
  public skyDome!: SkyAtmosphereSystem;
  public cameraColliders: THREE.Object3D[] = [];
  private rioGroup = new THREE.Group();
  private lastSunDir = new THREE.Vector3(0.55, 0.54, -0.64);
  private materialsRef?: MaterialLibrary;

  // Estado animado para la salida real de la furgoneta en Fase 03
  public blockingVanDrivingAway = false;
  private blockingVanDistance = 0;
  private blockingVanSpeed = 0;

  private palmCrowns: Array<{ obj: THREE.Object3D; phase: number; amp: number }> = [];
  private ambientCars: AmbientCar[] = [];
  private readonly trafficDirection = new THREE.Vector3();
  private readonly trafficSpawnPosition = new THREE.Vector3();
  private trafficMerge?: THREE.Vector3;
  private trafficMergeYield = 0;
  private blockingVanPath?: TrafficRoute;
  private blockingVanLights?: CarLightRig;
  private blockingVanSignalLine = 0;
  private trafficLights: TrafficLightRig[] = [];
  private seagulls: Array<{ group: THREE.Group; lw: THREE.Mesh; rw: THREE.Mesh; radius: number; speed: number; y: number; phase: number; cx: number; cz: number }> = [];
  private lagoonDucks: LagoonDuck[] = [];
  private lagoonShaderMat?: THREE.ShaderMaterial;
  private medSeaShaderMat?: THREE.ShaderMaterial;
  private rainSplashes?: THREE.InstancedMesh;
  private rainSplashData: Array<{ x: number; z: number; phase: number }> = [];
  private rainPuddlesGroup = new THREE.Group();
  private lampGlowMats: THREE.SpriteMaterial[] = [];
  private lampPoolMats: THREE.MeshBasicMaterial[] = [];
  private shopSignMats: THREE.MeshStandardMaterial[] = [];
  private rainWetnessTarget = 0;
  private rainWetnessCurrent = 0;
  private splashDummy = new THREE.Object3D();
  private trafficCycleTimer = 0;
  private trafficRedActive = false;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private pmremGenerator: THREE.PMREMGenerator;
  private rgbeLoader = new RGBELoader();
  private hdriCache = new Map<string, { env: THREE.Texture; bg: THREE.Texture }>();
  private currentTimeOfDay = '';

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileEquirectangularShader();
    this.group.name = 'PeniscolaEnvironment';
  }

  public async loadHDRIs(): Promise<void> {
    const mapList: Array<[string, string]> = [
      ['morning', './assets/polyhaven/hdri/day_ibl_1k.hdr'],
      ['golden_hour', './assets/polyhaven/hdri/golden_ibl_1k.hdr'],
      ['dusk', './assets/polyhaven/hdri/dusk_ibl_1k.hdr'],
      ['rain', './assets/polyhaven/hdri/rain_ibl_1k.hdr'],
    ];
    await Promise.all(
      mapList.map(async ([key, url]) => {
        try {
          const tex = await this.rgbeLoader.loadAsync(url);
          tex.mapping = THREE.EquirectangularReflectionMapping;
          const envRT = this.pmremGenerator.fromEquirectangular(tex);
          this.hdriCache.set(key, { env: envRT.texture, bg: tex });
        } catch (err) {
          console.warn(`[HDRI] Error cargando ${url}:`, err);
        }
      })
    );
  }

  public build(materials: MaterialLibrary, physics: PhysicsWorld, assets: AssetLoader): void {
    this.materialsRef = materials;
    this.setupLighting();
    this.skyDome = new SkyAtmosphereSystem();
    this.scene.add(this.skyDome.mesh);
    this.buildStreetsSidewalksAndParcEstany(materials);
    this.buildPeniscola3DCity(assets, physics, materials);
    buildUrbanBackdrop(this.group, materials, physics);
    this.buildTrafficLightsAndFurniture(assets, materials);
    this.buildCalleRioLifeAndTerraces(materials, assets);
    this.buildFoliagePalmsAndTrees(assets);
    this.buildStreetPlanting(assets);
    this.buildLagoonWildlifeAndReeds();
    this.buildRealDracoVehicles(assets, materials);
    this.buildCoastalSeagulls();
    this.buildRainSystem(materials);
    this.setTimeOfDay('morning');
    this.scene.add(this.group);
    this.freezeStaticSceneMatrices();
  }

  /** Congela matrices de mundo en mallas estáticas para multiplicar el rendimiento CPU a 60 FPS! */
  private freezeStaticSceneMatrices(): void {
    const dynamicSet = new Set<THREE.Object3D>([
      this.blockingVan,
      this.trafficBlockCar,
      this.rainPoints,
      this.rainPuddlesGroup,
      ...(this.rainSplashes ? [this.rainSplashes] : []),
      ...this.ambientCars.map((c) => c.group),
      ...this.palmCrowns.map((p) => p.obj),
      ...this.seagulls.map((s) => s.group),
      ...this.lagoonDucks.map((d) => d.group),
    ]);
    this.group.updateMatrixWorld(true);
    this.group.traverse((obj) => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (dynamicSet.has(cur)) return;
        cur = cur.parent;
      }
      if ((obj as THREE.Mesh).isMesh) {
        obj.matrixAutoUpdate = false;
      }
    });
  }

  private setupLighting(): void {
    // Iluminación hiperreal mediterránea de PC con mapa de sombras 4096×4096 CEÑIDO AL SOLAR (d=46 -> 2.2x mayor nitidez!)
    this.sunLight = new THREE.DirectionalLight(0xfff0d4, 5.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(4096, 4096);
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 195;
    const d = 46;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00028;
    this.sunLight.shadow.normalBias = 0.024;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Rebote atmosférico cielo azul cobalto ↔ tierra cálida mediterránea (calibrado estilo UE5 Lumen)
    this.hemiLight = new THREE.HemisphereLight(0x82c4ff, 0x9b744c, 0.48);
    this.scene.add(this.hemiLight);

    // Contra-luz suave celeste para moldear volúmenes en sombra (estética GTA VI / PS5!)
    this.fillLight = new THREE.DirectionalLight(0x9ecfff, 0.38);
    this.fillLight.position.set(-42, 24, -30);
    this.scene.add(this.fillLight);

    this.scene.fog = new THREE.FogExp2(0x98c9f0, 0.00024);
  }

  public setTimeOfDay(tod: 'morning' | 'midday' | 'golden_hour' | 'dusk'): void {
    if (this.currentTimeOfDay === tod) return;
    this.currentTimeOfDay = tod;

    const hdriKey = this.rainPoints?.visible
      ? 'rain'
      : tod === 'dusk'
        ? 'dusk'
        : tod === 'golden_hour'
          ? 'golden_hour'
          : 'morning';
    const hdri = this.hdriCache.get(hdriKey);
    if (hdri) {
      this.scene.environment = hdri.env;
      this.scene.background = null;
    }

    let elevation = 36;
    let azimuth = 128;

    if (tod === 'morning' || tod === 'midday') {
      elevation = tod === 'midday' ? 52 : 36;
      azimuth = tod === 'midday' ? 156 : 126;
      this.sunLight.color.setHex(0xfff1d6);
      this.sunLight.intensity = 5.1;
      this.hemiLight.intensity = 0.52;
      this.fillLight.intensity = 0.34;
      this.scene.environmentIntensity = 0.88;
      (this.scene.fog as THREE.FogExp2).color.setHex(0xb7c7d5);
      (this.scene.fog as THREE.FogExp2).density = 0.0040;
      this.renderer.toneMappingExposure = 1.06;
    } else if (tod === 'golden_hour') {
      elevation = 11.5;
      azimuth = 246;
      this.sunLight.color.setHex(0xff9a48);
      this.sunLight.intensity = 4.2;
      this.hemiLight.intensity = 0.32;
      this.fillLight.intensity = 0.22;
      this.scene.environmentIntensity = 0.72;
      (this.scene.fog as THREE.FogExp2).color.setHex(0xdc9a68);
      (this.scene.fog as THREE.FogExp2).density = 0.0045;
      this.renderer.toneMappingExposure = 1.04;
    } else {
      elevation = 3.0;
      azimuth = 262;
      this.sunLight.color.setHex(0xff7842);
      this.sunLight.intensity = 0.48;
      this.hemiLight.intensity = 0.22;
      this.fillLight.intensity = 0.14;
      this.scene.environmentIntensity = 0.34;
      (this.scene.fog as THREE.FogExp2).color.setHex(0x0f1c34);
      (this.scene.fog as THREE.FogExp2).density = 0.0050;
      this.renderer.toneMappingExposure = 1.02;
    }

    const phi = THREE.MathUtils.degToRad(90 - elevation);
    const theta = THREE.MathUtils.degToRad(azimuth);
    this.lastSunDir.setFromSphericalCoords(1, phi, theta);
    this.sunLight.position.copy(this.lastSunDir).multiplyScalar(84);

    this.skyDome?.setState(tod, this.lastSunDir, this.rainPoints?.visible ?? false);

    // Farolas cálidas encendidas al atardecer y hora dorada + halos volumétricos + ventanas habitadas + rótulos luminosos!
    const duskFactor = tod === 'dusk' ? 1.0 : tod === 'golden_hour' ? 0.52 : 0.0;
    const lampIntensity = tod === 'dusk' ? 24 : tod === 'golden_hour' ? 11 : 0;
    for (let i = 0; i < this.streetLampsLights.length; i++) {
      const l = this.streetLampsLights[i];
      l.intensity = lampIntensity;
      l.visible = lampIntensity > 0.1 && i < 6;
    }
    for (const gm of this.lampGlowMats) gm.opacity = duskFactor * 0.85;
    for (const pm of this.lampPoolMats) pm.opacity = duskFactor * 0.44;
    for (const sm of this.shopSignMats) sm.emissiveIntensity = THREE.MathUtils.lerp(0.08, 0.95, duskFactor);
    this.materialsRef?.setCityWindowIllumination(duskFactor);

    // Actualizar dirección solar y cielo reflejado en shaders de agua (Parc de l'Estany + Mar Mediterráneo)
    if (this.lagoonShaderMat) {
      this.lagoonShaderMat.uniforms.uSunDir.value.copy(this.lastSunDir).normalize();
      this.lagoonShaderMat.uniforms.uSunColor.value.copy(this.sunLight.color);
      this.lagoonShaderMat.uniforms.uSkyColor.value.set(
        tod === 'dusk' ? '#2c4166' : tod === 'golden_hour' ? '#ebaa75' : '#8ac8f6'
      );
    }
    if (this.medSeaShaderMat) {
      this.medSeaShaderMat.uniforms.uSunDir.value.copy(this.lastSunDir).normalize();
      this.medSeaShaderMat.uniforms.uSkyColor.value.set(
        tod === 'dusk' ? '#243a5e' : tod === 'golden_hour' ? '#e8a876' : '#82c4f4'
      );
    }
  }

  public setRainy(active: boolean): void {
    this.rainPoints.visible = active;
    if (this.rainSplashes) this.rainSplashes.visible = active;
    this.rainPuddlesGroup.visible = active;
    this.rainWetnessTarget = active ? 1.0 : 0.0;
    const tod = (this.currentTimeOfDay || 'morning') as 'morning' | 'midday' | 'golden_hour' | 'dusk';
    const hdri = this.hdriCache.get(active ? 'rain' : tod === 'dusk' ? 'dusk' : tod === 'golden_hour' ? 'golden_hour' : 'morning');
    if (hdri) this.scene.environment = hdri.env;
    this.sunLight.intensity = active ? 1.65 : tod === 'dusk' ? 0.48 : tod === 'golden_hour' ? 4.2 : 5.1;
    this.skyDome?.setState(tod, this.lastSunDir, active);
  }

  public streetHeightAt: (x: number, z: number) => number = () => 0;

  private buildStreetsSidewalksAndParcEstany(materials: MaterialLibrary): void {
    this.streetHeightAt = buildUrbanStreets(this.group, materials);
    this.rioGroup.position.set(RIO_ORIGIN.x, 0, RIO_ORIGIN.z);
    this.rioGroup.rotation.y = -RIO_EDGE_ANGLE;
    this.group.add(this.rioGroup);

    const lagoonBed = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 98),
      new THREE.MeshStandardMaterial({ color: '#183631', roughness: 0.96 })
    );
    lagoonBed.rotation.x = -Math.PI / 2;
    lagoonBed.position.set(-58, -1.65, 8);
    this.group.add(lagoonBed);

    this.lagoonShaderMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.55, 0.54, -0.64).normalize() },
        uSunColor: { value: new THREE.Color('#fff1d6') },
        uSkyColor: { value: new THREE.Color('#8ac8f6') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec3 vWorldPos;
        varying vec2 vUv;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uSkyColor;

        float waveHeight(vec2 p, float t) {
          float w = 0.0;
          w += sin(p.x * 1.15 + t * 1.25 + sin(p.y * 0.55) * 0.8) * 0.38;
          w += sin(p.y * 1.65 - t * 1.05 + p.x * 0.45) * 0.30;
          w += sin((p.x - p.y) * 2.85 + t * 2.15) * 0.16;
          w += cos((p.x + p.y) * 4.4 - t * 2.75) * 0.09;
          return w;
        }

        void main() {
          vec2 p = vWorldPos.xz;
          float e = 0.14;
          float h0 = waveHeight(p, uTime);
          float hx = waveHeight(p + vec2(e, 0.0), uTime);
          float hz = waveHeight(p + vec2(0.0, e), uTime);
          vec3 N = normalize(vec3((h0 - hx) * 0.28, 1.0, (h0 - hz) * 0.28));

          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunDir);
          vec3 H = normalize(L + V);

          // Schlick Fresnel físico para reflejo celeste rasante
          float NoV = max(dot(N, V), 0.001);
          float fresnel = 0.03 + 0.92 * pow(1.0 - NoV, 4.2);

          // Absorción Beer-Lambert: turquesa esmeralda somero junto al muro de piedra ↔ verde-azul profundo al centro
          float edgeX = min(vUv.x, 1.0 - vUv.x);
          float edgeY = min(vUv.y, 1.0 - vUv.y);
          float shoreDist = min(edgeX * 38.0, edgeY * 94.0);
          float depthT = smoothstep(0.4, 7.5, shoreDist);
          vec3 shallowCol = vec3(0.09, 0.46, 0.42);
          vec3 deepCol    = vec3(0.03, 0.20, 0.25);
          vec3 waterBody  = mix(shallowCol, deepCol, depthT);

          // Cáusticas sutiles de fondo en la franja somera
          float caust = pow(0.5 + 0.5 * sin(p.x * 2.6 + uTime * 1.8) * cos(p.y * 2.3 - uTime * 1.4), 3.0);
          waterBody += vec3(0.08, 0.22, 0.18) * caust * (1.0 - depthT) * 0.65;

          // Reflejo celeste + destellos especulares del sol mediterráneo sobre las micro-olas
          vec3 skyRefl = mix(uSkyColor * 0.72, uSkyColor * 1.12, smoothstep(0.0, 1.0, fresnel));
          vec3 col = mix(waterBody, skyRefl, clamp(fresnel * 0.85, 0.10, 0.88));

          float specBroad = pow(max(dot(N, H), 0.0), 42.0) * 0.45;
          float specGlint = pow(max(dot(N, H), 0.0), 260.0) * 2.6;
          col += uSunColor * (specBroad + specGlint) * smoothstep(0.02, 0.20, L.y);

          // Espuma blanca orgánica lamiendo el muro perimetral de mampostería
          float foamWave = sin(p.y * 1.7 + uTime * 2.2 + sin(p.x * 1.9) * 1.1) * 0.5 + 0.5;
          float foam = (1.0 - smoothstep(0.0, 1.15, shoreDist)) * (0.45 + 0.55 * foamWave);
          col = mix(col, vec3(0.86, 0.93, 0.95), clamp(foam * 0.72, 0.0, 0.78));

          gl_FragColor = vec4(col, 0.92);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const lagoonWater = new THREE.Mesh(new THREE.PlaneGeometry(38, 94, 1, 1), this.lagoonShaderMat);
    lagoonWater.rotation.x = -Math.PI / 2;
    lagoonWater.position.set(-57.5, -0.50, 8);
    this.group.add(lagoonWater);

    // Franja distante del Mar Mediterráneo al Este con brillo animado + Silueta costera de la Sierra de Irta!
    this.medSeaShaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.55, 0.54, -0.64).normalize() },
        uSkyColor: { value: new THREE.Color('#82c4f4') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec3 vWorldPos;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSkyColor;
        void main() {
          vec2 p = vWorldPos.xz * 0.14;
          float rip = sin(p.x * 2.2 + uTime * 1.4) * cos(p.y * 1.9 - uTime * 1.1);
          vec3 N = normalize(vec3(rip * 0.08, 1.0, rip * 0.06));
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fres = 0.12 + 0.78 * pow(1.0 - max(dot(N, V), 0.0), 3.5);
          vec3 deepSea = vec3(0.04, 0.28, 0.46);
          vec3 col = mix(deepSea, uSkyColor * 0.86, fres);
          float glint = pow(max(dot(N, normalize(normalize(uSunDir) + V)), 0.0), 120.0) * 1.8;
          col += vec3(1.0, 0.95, 0.84) * glint;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const medSea = new THREE.Mesh(new THREE.PlaneGeometry(240, 360), this.medSeaShaderMat);
    medSea.rotation.x = -Math.PI / 2;
    medSea.position.set(175, -0.35, 10);
    this.group.add(medSea);

    // Silueta montañosa distante de la Sierra de Irta / cabo costero al Sur-Sureste (horizonte real de Peñíscola!)
    const ridgeGeo = new THREE.PlaneGeometry(280, 26, 28, 2);
    const rPos = ridgeGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < rPos.count; i++) {
      const rx = rPos.getX(i);
      const ry = rPos.getY(i);
      if (ry > 0) {
        const crest =
          10.5 +
          Math.sin(rx * 0.032 + 0.8) * 6.5 +
          Math.cos(rx * 0.075) * 3.2 -
          Math.pow(rx / 145, 2) * 14.0;
        rPos.setY(i, Math.max(0.5, crest));
      }
    }
    ridgeGeo.computeVertexNormals();
    const ridgeMat = new THREE.MeshBasicMaterial({ color: '#6b85a0', transparent: true, opacity: 0.42, fog: true });
    const irtaRidge = new THREE.Mesh(ridgeGeo, ridgeMat);
    irtaRidge.position.set(60, 4.5, 178);
    irtaRidge.rotation.y = Math.PI;
    this.group.add(irtaRidge);

  }

  private buildPeniscola3DCity(assets: AssetLoader, physics: PhysicsWorld, materials: MaterialLibrary): void {
    const cityGltf = assets.packs.peniscolaCity;
    if (cityGltf) {
      const city = cityGltf.scene.clone(true);
      const buildingBoxes = refitCityFacades(city, materials);
      this.group.add(city);
      // Compartir las envolventes del modelo entre el controlador del jugador y la cámara.
      const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
      buildingBoxes.forEach(({ center, halfSize, yaw }, index) => {
        const [x, y, z] = center.toArray();
        const [hx, hy, hz] = halfSize.toArray();
        physics.addStaticBox(`bldg_city_${index}`, x, y, z, hx, hy, hz, yaw);
        const box = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2), proxyMat);
        box.position.copy(center);
        box.rotation.y = yaw;
        box.updateMatrixWorld(true);
        this.cameraColliders.push(box);
      });
    }
    physics.addStaticBox('lagoon_guard_s', -41.5, 1.0, 24.0, 0.6, 1.5, 25.0);
    physics.addStaticBox('lagoon_guard_w', -56.5, 1.0, -18.0, 0.6, 1.5, 18.0);
  }

  private buildTrafficLightsAndFurniture(assets: AssetLoader, materials: MaterialLibrary): void {
    // --- 1. SEMÁFOROS URBANOS ESPAÑOLES 3D (100% SOBRE ACERA, JAMÁS EN CALZADA!) ---
    const tlPack = assets.packs.trafficLight;
    if (tlPack) {
      const addTL = (parent: THREE.Object3D, x: number, z: number, rotY: number) => {
        const tl = tlPack.scene.clone(true);
        tl.position.set(x, 0.12, z);
        tl.rotation.y = rotY;
        const rig: TrafficLightRig = { redMats: [], amberMats: [], greenMats: [] };
        tl.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            const m = o as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
            if (m.name.startsWith('Lens_')) {
              const cm = (m.material as THREE.MeshStandardMaterial).clone();
              m.material = cm;
              if (m.name.includes('Lens_Red')) rig.redMats.push(cm);
              else if (m.name.includes('Lens_Amber')) rig.amberMats.push(cm);
              else if (m.name.includes('Lens_Green')) rig.greenMats.push(cm);
              else if (m.name.includes('PedRed')) rig.pedRedMat = cm;
              else if (m.name.includes('PedGreen')) rig.pedGreenMat = cm;
            }
          }
        });
        parent.add(tl);
        this.trafficLights.push(rig);
      };
      // C/ Ullal d'Estany (estrictamente sobre aceras x=-23.5 y x=-33.8!)
      addTL(this.group, -23.5, -10.8, 0);
      addTL(this.group, -33.8, -15.4, Math.PI);
      addTL(this.group, -23.5, -34.2, 0.15);
      // C/ Río (sobre la acera comercial lejana rx=-16.5, rz=-8.85 -> deja 100% despejada la visual del jugador en spawn!)
      addTL(this.rioGroup, -16.5, -8.85, Math.PI * 0.5);
    }

    // --- 2. FAROLAS EUROPEAS DE BÁCULO ESBELTO, BANCOS, PAPELERAS, ARMARIOS ELÉCTRICOS Y TAPAS REALES ---
    // (street_lamp.glb es báculo completo esbelto; street_lamp_02 era farol de pared que se deformaba a 5m!)
    const lampClassicTpl = assets.getNormalizedWhole(assets.packs.phLamp, 4.55);
    const lampModernTpl = assets.getNormalizedWhole(assets.packs.phLamp, 4.75) ?? lampClassicTpl;
    const benchTpl = assets.getNormalizedWhole(assets.packs.phBench, 0.88);
    const trashTpl = assets.getNormalizedWhole(assets.packs.phTrashCan, 0.94);
    const planterTpl = assets.getNormalizedWhole(assets.packs.phPlanter, 0.72);
    const util1Tpl = assets.getNormalizedWhole(assets.packs.phUtilityBox1, 1.42);
    const util2Tpl = assets.getNormalizedWhole(assets.packs.phUtilityBox2, 1.32);
    const manholeRealTpl = assets.getNormalizedWhole(assets.packs.phManholeCover, 0.06);

    // Farolas C/ Ullal d'Estany + Parc de l'Estany + halos volumétricos y charcos de luz cálida en suelo al atardecer!
    const lampGlowTex = materials.getRadialGlowTexture('rgba(255, 236, 178, 0.95)', 'rgba(255, 168, 66, 0.35)');
    const lampPoolGeo = new THREE.PlaneGeometry(7.2, 7.2);
    lampPoolGeo.rotateX(-Math.PI / 2);
    const addLampGlowAndPool = (parent: THREE.Object3D, lx: number, lz: number) => {
      const sMat = new THREE.SpriteMaterial({
        map: lampGlowTex,
        color: '#ffd584',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const spr = new THREE.Sprite(sMat);
      spr.position.set(lx, 4.55, lz);
      spr.scale.set(2.4, 2.4, 1);
      parent.add(spr);
      this.lampGlowMats.push(sMat);

      const pMat = new THREE.MeshBasicMaterial({
        map: lampGlowTex,
        color: '#ffb85c',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const pool = new THREE.Mesh(lampPoolGeo, pMat);
      pool.position.set(lx, 0.135, lz);
      parent.add(pool);
      this.lampPoolMats.push(pMat);
    };

    const ullalLamps: Array<[number, number, number, boolean]> = [
      [-23.4, -24.0, 0, true],
      [-23.4, -6.5, 0, true],
      [-23.4, 15.5, 0, true],
      [-34.2, -26.0, Math.PI, true],
      [-34.2, -1.0, Math.PI, true],
      [-34.2, 22.0, Math.PI, true],
      [-40.2, 10.0, -Math.PI / 2, false],
      [-40.2, 30.0, -Math.PI / 2, false],
      [-5.5, 29.3, 0, true],
    ];
    for (const [lx, lz, ry, modern] of ullalLamps) {
      const tpl = modern ? lampModernTpl : lampClassicTpl;
      if (tpl) {
        const lp = tpl.clone(true);
        lp.position.set(lx, 0.12, lz);
        lp.rotation.y = ry;
        if (lx < -36) lp.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = false; });
        this.group.add(lp);
      }
      addLampGlowAndPool(this.group, lx, lz);
      const pt = new THREE.PointLight(0xffb454, 0, 24, 1.65);
      pt.position.set(lx, 4.75, lz);
      pt.visible = false;
      this.group.add(pt);
      this.streetLampsLights.push(pt);
    }
    // Farolas de Calle Río: estrictamente sobre la acera comercial lejana (rz = -9.05, fuera de pasos de cebra!)
    for (const rx of [-6.0, 6.0, 22.0, 34.0]) {
      if (lampModernTpl) {
        const lp = lampModernTpl.clone(true);
        lp.position.set(rx, 0.12, -9.05);
        lp.rotation.y = Math.PI * 0.5;
        this.rioGroup.add(lp);
      }
      addLampGlowAndPool(this.rioGroup, rx, -9.05);
      const pt = new THREE.PointLight(0xffb454, 0, 24, 1.65);
      pt.position.set(rx, 4.75, -9.05);
      pt.visible = false;
      this.rioGroup.add(pt);
      this.streetLampsLights.push(pt);
    }

    // Armarios urbanos eléctricos y telecom reales (Poly Haven CC0) sobre aceras (nunca bloqueando pasos!)
    if (util1Tpl) {
      for (const [ux, uz, ry] of [[-23.0, -25.85, -Math.PI / 2], [-34.6, -18.5, Math.PI / 2]]) {
        const u = util1Tpl.clone(true);
        u.position.set(ux, 0.12, uz);
        u.rotation.y = ry;
        this.group.add(u);
      }
    }
    if (util2Tpl) {
      const uRio = util2Tpl.clone(true);
      uRio.position.set(-14.2, 0.12, -10.8);
      uRio.rotation.y = 0;
      this.rioGroup.add(uRio);
    }
    // Tapas de registro de fundición reales (Poly Haven CC0) enrasadas en el asfalto
    if (manholeRealTpl) {
      for (const [mx, mz] of [[-28.7, -21.0], [-28.7, 2.5], [-28.7, 24.0]]) {
        const mh = manholeRealTpl.clone(true);
        mh.position.set(mx, ROAD_MANHOLE_BASE, mz);
        mh.scale.set(1.13, 0.31, 1.13);
        this.group.add(mh);
      }
      for (const rx of [-4.0, 9.0, 22.0]) {
        const mh = manholeRealTpl.clone(true);
        mh.position.set(rx, ROAD_MANHOLE_BASE, -5.2);
        mh.scale.set(1.13, 0.31, 1.13);
        this.rioGroup.add(mh);
      }
    }

    // Bancos: Paseo Parc de l'Estany + acera comercial Calle Río (rz = -10.55)
    if (benchTpl) {
      for (const [bx, bz, ry] of [[-39.6, 6.0, Math.PI / 2], [-39.6, 16.0, Math.PI / 2], [-39.6, 26.0, Math.PI / 2]]) {
        const b = benchTpl.clone(true);
        b.position.set(bx, 0.12, bz);
        b.rotation.y = ry;
        this.group.add(b);
      }
      for (const rx of [-2.0, 9.5, 26.5]) {
        const b = benchTpl.clone(true);
        b.position.set(rx, 0.12, -10.55);
        b.rotation.y = 0;
        this.rioGroup.add(b);
      }
    }

    // Papeleras: estrictamente sobre aceras (rz = -9.15 en Calle Río!)
    if (trashTpl) {
      for (const [tx, tz] of [[-34.4, -8], [-39.4, 13]]) {
        const tr = trashTpl.clone(true);
        tr.position.set(tx, 0.12, tz);
        this.group.add(tr);
      }
      for (const rx of [-8.5, 4.0, 20.0]) {
        const tr = trashTpl.clone(true);
        tr.position.set(rx, 0.12, -9.15);
        this.rioGroup.add(tr);
      }
    }

    // Jardineras: estrictamente sobre la acera comercial amplia (rz = -10.45, lejos de pasos de cebra!)
    if (planterTpl) {
      for (const [px, pz, ry] of [[-34.6, 4.0, 0], [-34.6, 24.0, 0]]) {
        const pl = planterTpl.clone(true);
        pl.position.set(px, 0.12, pz);
        pl.rotation.y = ry;
        this.group.add(pl);
      }
      for (const rx of [1.5, 19.0, 31.0]) {
        const pl = planterTpl.clone(true);
        pl.position.set(rx, 0.12, -10.45);
        this.rioGroup.add(pl);
      }
    }

    // --- 3. MICRODETALLE URBANO +7 LOD (100% ALINEADO SOBRE ACERAS Y BORDILLOS -> CERO PROPS EN CALZADA O SOLAR!) ---
    const uPack = assets.packs.urbanPropsUe5;
    if (uPack) {
      const cloneNamed = (name: string): THREE.Object3D | null => {
        const found = uPack.scene.getObjectByName(name);
        return found ? found.clone(true) : null;
      };

      // A) Islas de Contenedores Municipales de Peñíscola (acera oeste C/ Ullal + bahía sur + acera comercial amplia C/ Río)
      for (const [wx, wz, wry] of [[-35.2, -22.5, Math.PI / 2], [-22.6, 23.8, -Math.PI / 2]]) {
        const w = cloneNamed('WasteIsland_Peniscola');
        if (w) { w.position.set(wx, 0.12, wz); w.rotation.y = wry; this.group.add(w); }
      }
      const wRio = cloneNamed('WasteIsland_Peniscola');
      if (wRio) { wRio.position.set(28.0, 0.12, -10.6); wRio.rotation.y = 0; this.rioGroup.add(wRio); }

      // B) Bolardos de fundición protegiendo estrictamente el borde de acera junto a pasos de cebra (NUNCA dentro del solar!)
      for (const [bx, bz] of [
        [-23.75, -15.4], [-23.75, -10.6], [-23.75, 16.0], [-23.75, 21.0],
        [-33.65, -15.4], [-33.65, -10.6], [-33.65, 16.0], [-33.65, 21.0],
      ]) {
        const b = cloneNamed('Bollard_Urban');
        if (b) { b.position.set(bx, 0.12, bz); this.group.add(b); }
      }
      // Bolardos de Calle Río en coordenadas locales exactas de bordillo (despejando llegada spawn rx=-15.3!)
      for (const [rx, rz] of [
        [-10.8, -1.78], [-5.2, -1.78], [2.5, -1.78], [12.0, -1.78], [17.0, -1.78],
        [-15.8, -8.65], [-11.2, -8.65], [12.0, -8.65], [17.0, -8.65],
      ]) {
        const b = cloneNamed('Bollard_Urban');
        if (b) { b.position.set(rx, 0.12, rz); this.rioGroup.add(b); }
      }

      // C) Imbornales metálicos enrasados junto al bordillo + alcantarillas circulares en eje de calzada (castShadow=false -> ahorro GPU!)
      const disableShadow = (root: THREE.Object3D) => {
        root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = false; });
      };
      for (const [gx, gz, ry] of [[-24.28, -24.5, Math.PI / 2], [-24.28, -6.0, Math.PI / 2], [-24.28, 12.0, Math.PI / 2], [-33.15, -20.0, Math.PI / 2], [-33.15, 6.0, Math.PI / 2]]) {
        const sg = cloneNamed('StormGrate_Urban');
        if (sg) { sg.position.set(gx, 0.008, gz); sg.rotation.y = ry; disableShadow(sg); this.group.add(sg); }
      }
      for (const [rx, rz] of [[-7.0, -2.35], [7.0, -2.35], [-7.0, -8.05], [7.0, -8.05]]) {
        const sg = cloneNamed('StormGrate_Urban');
        if (sg) { sg.position.set(rx, 0.008, rz); disableShadow(sg); this.rioGroup.add(sg); }
      }
      if (!manholeRealTpl) for (const [mx, mz] of [[-28.7, -21.0], [-28.7, 2.5], [-28.7, 24.0]]) {
        const mh = cloneNamed('Manhole_Urban');
        if (mh) { mh.position.set(mx, 0.006, mz); disableShadow(mh); this.group.add(mh); }
      }
      if (!manholeRealTpl) for (const rx of [-4.0, 9.0, 22.0]) {
        const mh = cloneNamed('Manhole_Urban');
        if (mh) { mh.position.set(rx, 0.006, -5.2); disableShadow(mh); this.rioGroup.add(mh); }
      }

      // D) Señales verticales S-13 y Límite 30 estrictamente en acera
      for (const [sx, sz, ry] of [[-23.5, -10.8, 0], [-33.9, -15.4, Math.PI]]) {
        const sc = cloneNamed('StreetSign_Crosswalk');
        if (sc) { sc.position.set(sx, 0.12, sz); sc.rotation.y = ry; this.group.add(sc); }
      }
      const scRio = cloneNamed('StreetSign_Crosswalk');
      if (scRio) { scRio.position.set(-10.8, 0.12, -8.75); scRio.rotation.y = Math.PI / 2; this.rioGroup.add(scRio); }

      for (const [sx, sz, ry] of [[-23.5, -29.0, 0], [-33.9, 14.0, Math.PI]]) {
        const s30 = cloneNamed('StreetSign_Limit30');
        if (s30) { s30.position.set(sx, 0.12, sz); s30.rotation.y = ry; this.group.add(s30); }
      }

      // E) Marquesina urbana de cristal y madera en el paseo del Parc de l'Estany
      const bus = cloneNamed('BusShelter_Urban');
      if (bus) { bus.position.set(-35.2, 0.12, 8.5); bus.rotation.y = Math.PI / 2; this.group.add(bus); }
    }

    // F) Hidrantes urbanos 2K (estrictamente sobre acera, JAMÁS en paso de cebra!) + Bancos modulares
    const hydrantTpl = assets.getNormalizedWhole(assets.packs.phFireHydrant, 0.78);
    if (hydrantTpl) {
      const hydrant = hydrantTpl.clone(true);
      hydrant.position.set(-34.6, 0.12, 2.5);
      this.group.add(hydrant);
      const hRio = hydrantTpl.clone(true);
      hRio.position.set(-9.5, 0.12, -9.10);
      this.rioGroup.add(hRio);
    }
    const seatTpl = assets.getNormalizedWhole(assets.packs.phStreetSeating, 0.82);
    if (seatTpl) {
      for (const [sx, sz, ry] of [[-38.8, -2.5, Math.PI / 2], [-38.8, 33.5, Math.PI / 2]]) {
        const s = seatTpl.clone(true); s.position.set(sx, 0.12, sz); s.rotation.y = ry; this.group.add(s);
      }
    }

    // G) Placas cerámicas oficiales de calle del Ajuntament de Peníscola (estrictamente sobre acera!)
    const addStreetPlaque = (parent: THREE.Object3D, kind: 'plaque_ullal' | 'plaque_rio', x: number, y: number, z: number, ry: number) => {
      const g = new THREE.Group();
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 2.75, 10), materials.getGalvanizedSteel());
      post.position.y = 1.38; post.castShadow = true;
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.50, 0.035),
        new THREE.MeshStandardMaterial({ map: materials.createRoadDecalTexture(kind), roughness: 0.32 })
      );
      plate.position.set(0, 2.48, 0.03); plate.castShadow = true;
      g.add(post, plate);
      g.position.set(x, y, z);
      g.rotation.y = ry;
      parent.add(g);
    };
    addStreetPlaque(this.group, 'plaque_ullal', -22.72, 0.12, -15.77, -Math.PI / 2);
    addStreetPlaque(this.rioGroup, 'plaque_rio', -8.2, 0.12, -1.65, 0);

    // H) Señales de tráfico españolas oficiales DGT (STOP R-2, Prohibido Estacionar R-308, Peligro Obras TP-18)
    const galvPostMat = materials.getGalvanizedSteel();
    const dgtPoleGeo = new THREE.CylinderGeometry(0.028, 0.028, 2.55, 8);
    const dgtFaceGeo = new THREE.PlaneGeometry(0.68, 0.68);
    const addDgtSign = (parent: THREE.Object3D, kind: 'stop' | 'no_park' | 'roadworks', x: number, z: number, ry: number) => {
      const g = new THREE.Group();
      const post = new THREE.Mesh(dgtPoleGeo, galvPostMat);
      post.position.y = 1.28;
      const mat = new THREE.MeshStandardMaterial({
        map: materials.createDgtTrafficSignTexture(kind),
        alphaTest: 0.35,
        roughness: 0.28,
        metalness: 0.12,
      });
      const face = new THREE.Mesh(dgtFaceGeo, mat);
      face.position.set(0, 2.32, 0.032);
      const points: THREE.Vector2[] = [];
      if (kind === 'roadworks') {
        points.push(new THREE.Vector2(0, 0.301), new THREE.Vector2(-0.299, -0.267), new THREE.Vector2(0.299, -0.267));
      } else {
        const segments = kind === 'stop' ? 8 : 32;
        const radius = kind === 'stop' ? 0.314 : 0.327;
        for (let i = 0; i < segments; i++) {
          const angle = 2 * Math.PI * i / segments + (kind === 'stop' ? Math.PI / 8 : 0);
          points.push(new THREE.Vector2(radius * Math.cos(angle), radius * Math.sin(angle)));
        }
      }
      const back = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(points)), galvPostMat);
      back.position.set(0, 2.32, 0.024);
      back.rotation.y = Math.PI;
      g.add(post, face, back);
      g.position.set(x, 0.12, z);
      g.rotation.y = ry;
      parent.add(g);
    };
    // Aproximación al portón de vehículos C/ Ullal (TP-18 Obras + R-308 Prohibido Estacionar en vado)
    addDgtSign(this.group, 'roadworks', -23.45, 14.5, 0);
    addDgtSign(this.group, 'no_park', -23.45, 0.8, -Math.PI / 2);
    addDgtSign(this.group, 'roadworks', -33.75, -5.5, Math.PI);
    // STOP en desembocadura de Calle Río hacia el cruce Norte
    addDgtSign(this.group, 'stop', -20.1, -23.6, Math.PI * 0.5);

    // I) Aparcabicicletas galvanizado en el paseo peatonal del Parc de l'Estany (detalle mediterráneo real!)
    const rackGroup = new THREE.Group();
    const rackRail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 3.2), galvPostMat);
    rackRail.position.y = 0.03;
    rackGroup.add(rackRail);
    const hoopGeo = new THREE.TorusGeometry(0.32, 0.022, 8, 16, Math.PI);
    for (let i = 0; i < 5; i++) {
      const hoop = new THREE.Mesh(hoopGeo, galvPostMat);
      hoop.position.set(0, 0.34, -1.25 + i * 0.62);
      hoop.rotation.y = Math.PI / 2;
      rackGroup.add(hoop);
    }
    rackGroup.position.set(-38.9, 0.12, 21.0);
    this.group.add(rackGroup);
  }

  /**
   * Vida comercial realista en Calle Río: rótulos comerciales + conjuntos reales fotogramétricos Poly Haven
   * (mesas/sillas de terraza, pizarras de cafetería y maceteros con plantas reales)!
   */
  private buildCalleRioLifeAndTerraces(materials: MaterialLibrary, assets: AssetLoader): void {
    const shops: Array<{ rx: number; title: string; sub: string; bg: string; acc: string }> = [
      { rx: -18.0, title: 'HOTEL RÍO MAR',      sub: 'RECEPCIÓN · CAFETERÍA',  bg: '#163554', acc: '#eab308' },
      { rx: -6.8,  title: 'CAFETERÍA EL RIU',   sub: 'DESAYUNOS · TERRAZA',    bg: '#4a2618', acc: '#f59e0b' },
      { rx:  7.8,  title: 'FARMACIA PENÍSCOLA', sub: 'PARAFARMACIA · 24H',     bg: '#0f4c3a', acc: '#4ade80' },
      { rx: 22.8,  title: 'PANADERÍA EL HORNO', sub: 'ARTESANAL · BOLLERÍA',   bg: '#5c2d16', acc: '#fbbf24' },
      { rx: 36.8,  title: 'FERRETERÍA COSTA',   sub: 'SUMINISTROS · BRICOLAJE',bg: '#1e293b', acc: '#38bdf8' },
    ];
    for (const sh of shops) {
      const tex = materials.createShopSignTexture(sh.title, sh.sub, sh.bg, sh.acc);
      const sMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: tex,
        emissiveIntensity: 0.08,
        roughness: 0.32,
        metalness: 0.14,
      });
      this.shopSignMats.push(sMat);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.72, 0.08), sMat);
      sign.position.set(sh.rx, 3.50, -11.72);
      sign.castShadow = false;
      this.rioGroup.add(sign);
    }

    // Terrazas reales descargadas CC0 Poly Haven (outdoor_table_chair_set_01 + standing_chalkboard_01 + potted_plant_01!)
    const cafeSetTpl = assets.getNormalizedWhole(assets.packs.phCafeSet, 0.86);
    const boardTpl = assets.getNormalizedWhole(assets.packs.phCafeChalkboard, 1.12);
    const potTpl = assets.getNormalizedWhole(assets.packs.phPottedPlant, 0.98);

    const poleMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.42, metalness: 0.72 });
    const canopyCream = new THREE.MeshStandardMaterial({ color: '#f3ede0', roughness: 0.85, side: THREE.DoubleSide });
    const canopyTerra = new THREE.MeshStandardMaterial({ color: '#b44834', roughness: 0.85, side: THREE.DoubleSide });
    const canopyBlue = new THREE.MeshStandardMaterial({ color: '#1d5d8c', roughness: 0.85, side: THREE.DoubleSide });
    const poleGeo = new THREE.CylinderGeometry(0.022, 0.022, 2.42, 8);
    const canopyGeo = new THREE.ConeGeometry(1.18, 0.36, 8);

    const tables: Array<{ rx: number; canopy: THREE.Material; rotY: number }> = [
      { rx: -18.5, canopy: canopyBlue, rotY: 0.15 },
      { rx: -7.6,  canopy: canopyTerra, rotY: -0.2 },
      { rx: -4.2,  canopy: canopyCream, rotY: 0.35 },
      { rx: 21.8,  canopy: canopyCream, rotY: 0.1 },
      { rx: 24.8,  canopy: canopyTerra, rotY: -0.25 },
    ];
    for (const tb of tables) {
      const g = new THREE.Group();
      if (cafeSetTpl) {
        const set = cafeSetTpl.clone(true);
        set.rotation.y = tb.rotY;
        g.add(set);
      }
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = 1.24;
      const canopy = new THREE.Mesh(canopyGeo, tb.canopy);
      canopy.position.y = 2.48;
      canopy.castShadow = true;
      canopy.receiveShadow = true;
      g.add(pole, canopy);
      g.position.set(tb.rx, 0.12, -10.52);
      this.rioGroup.add(g);
      this.palmCrowns.push({ obj: canopy, phase: tb.rx * 0.6, amp: 0.022 });
    }

    // Pizarras de menú de cafetería y panadería sobre la acera comercial
    if (boardTpl) {
      for (const [rx, ry] of [[-9.6, 0.28], [20.1, -0.22]]) {
        const bd = boardTpl.clone(true);
        bd.position.set(rx, 0.12, -9.85);
        bd.rotation.y = ry;
        this.rioGroup.add(bd);
      }
    }
    // Maceteros fotogramétricos reales flanqueando los portales y terrazas de Calle Río
    if (potTpl) {
      for (const rx of [-20.2, -16.2, -2.5, 5.2, 10.6, 26.8]) {
        const pt = potTpl.clone(true);
        pt.position.set(rx, 0.12, -11.18);
        pt.rotation.y = rx * 0.7;
        this.rioGroup.add(pt);
      }
    }
  }

  private buildCoastalSeagulls(): void {
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.7 });
    const wingMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.72, side: THREE.DoubleSide });
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.48, 6), bodyMat);
      body.rotation.x = Math.PI / 2;
      const lw = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.02, 0.18), wingMat);
      lw.position.set(-0.27, 0.02, 0);
      const rw = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.02, 0.18), wingMat);
      rw.position.set(0.27, 0.02, 0);
      g.add(body, lw, rw);
      this.group.add(g);
      this.seagulls.push({
        group: g,
        lw,
        rw,
        radius: 18 + (i % 3) * 11,
        speed: 0.18 + (i % 4) * 0.04,
        y: 19 + (i % 3) * 4.5,
        phase: i * 1.15,
        cx: -28 + (i % 2) * 26,
        cz: -4 + (i % 3) * 10,
      });
    }
  }

  private buildFoliagePalmsAndTrees(assets: AssetLoader): void {
    const palmPack = assets.packs.palmWashingtonia;
    const jacarandaTpl = assets.packs.phJacarandaTree?.scene ?? assets.packs.treeMediterranean?.scene ?? null;
    const islandTpl = assets.packs.phIslandTree?.scene ?? jacarandaTpl;
    const smallTreeTpl = assets.packs.phTreeSmall?.scene ?? jacarandaTpl;
    const shrubTpl = assets.packs.phShrub01?.scene ?? assets.getNormalizedWhole(assets.packs.phBush, 1.05);

    // Palmeras en el jardín norte y el paseo, con holgura respecto a fachadas y toldos.
    if (palmPack) {
      const palms: Array<[number, number, number]> = [
        [-19.0, -55.6, 0.76],
        [-13.9, -56.2, 0.91],
        [-16.6, -52.8, 0.81],
        [-36.0, -33.5, 0.96],
        [-38.8,  2.5,  1.04],
        [-39.2, 20.5,  0.96],
        [-39.2, 34.5,  1.08],
        [-75.5, -10.0, 1.12],
        [-75.5,  12.0, 1.02],
      ];
      palms.forEach(([px, pz, sc], idx) => {
        const p = palmPack.scene.clone(true);
        p.position.set(px, idx < 3 ? 0.13 : 0.08, pz);
        p.scale.setScalar(sc);
        p.rotation.y = idx * 1.15;
        if (Math.hypot(px, pz) > 46) {
          p.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = false; });
        }
        this.group.add(p);
        this.palmCrowns.push({ obj: p, phase: idx * 0.85, amp: 0.028 });
      });
    }

    // 2. ARBOLADO MEDITERRÁNEO FOTOGRAMÉTRICO REAL POLY HAVEN CC0 (Jacaranda + Árbol costero + Árbol urbano con brisa!)
    const treeSpecs: Array<[number, number, number, 'jac' | 'isl' | 'sml']> = [
      [-36.5, -3.5, 0.95, 'sml'],
      [-38.5, 11.5, 1.04, 'jac'],
      [-38.5, 29.0, 0.98, 'isl'],
      [-57.5, -26.0, 1.12, 'isl'],
      [-76.0, -24.0, 1.08, 'jac'],
      [-76.0,  26.0, 1.05, 'isl'],
      [29.8,  14.8, 0.94, 'jac'],
      [-17.2, -57.0, 0.68, 'sml'],
    ];
    treeSpecs.forEach(([tx, tz, sc, kind], idx) => {
      const tpl = kind === 'jac' ? jacarandaTpl : kind === 'isl' ? islandTpl : smallTreeTpl;
      if (!tpl) return;
      const t = tpl.clone(true);
      t.position.set(tx, tz < -50 ? 0.13 : 0.10, tz);
      t.scale.setScalar(sc);
      t.rotation.y = idx * 0.95;
      if (Math.hypot(tx, tz) > 45) {
        t.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = false; });
      }
      this.group.add(t);
      this.palmCrowns.push({ obj: t, phase: idx * 1.3 + 2.0, amp: 0.015 });
    });

    // 3. Arbustos mediterráneos fotogramétricos reales en ribera del Parc de l'Estany y glorieta norte
    if (shrubTpl) {
      for (let z = -28; z <= 40; z += 7.5) {
        const b = shrubTpl.clone(true);
        b.position.set(-73.2, -0.18, z);
        b.scale.setScalar(1.05 + (Math.abs(z) % 4) * 0.16);
        b.rotation.y = z * 0.7;
        b.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = false; });
        this.group.add(b);
      }
      for (let a = 0; a < 6; a++) {
        const ang = (a / 6) * Math.PI * 2;
        const b = shrubTpl.clone(true);
        b.position.set(-16.4 + Math.cos(ang) * 4.1, 0.13, -54.7 + Math.sin(ang) * 2.8);
        b.scale.setScalar(0.85);
        b.rotation.y = ang;
        b.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = false; });
        this.group.add(b);
      }
    }
  }

  private buildStreetPlanting(assets: AssetLoader): void {
    const tree = assets.getNormalizedWhole(assets.packs.phTreeSmall ?? assets.packs.treeMediterranean, 4.6);
    const shrub = assets.getNormalizedWhole(assets.packs.phShrub01 ?? assets.packs.phBush, 0.81);
    const sites = [
      [28.8, 24.9, true], [34.15, 19.65, false], [59.3, 14.3, true],
      [66.2, 46.6, true], [73, 54.2, true],
    ] as const;
    for (const [i, [x, z, withTree]] of sites.entries()) {
      if (tree && withTree) {
        const crown = tree.clone(true);
        crown.position.set(x, 0.141, z);
        crown.rotation.y = i * 1.6;
        this.group.add(crown);
      }
      if (!shrub) continue;
      const offsets = withTree ? [-0.86, 0.79] : [-0.45, 0.47];
      for (const [j, dx] of offsets.entries()) {
        const plant = shrub.clone(true);
        plant.position.set(x + dx, 0.141, z - 0.27 + 0.49 * j);
        plant.rotation.y = i * 1.3 + j * 2.2;
        plant.scale.multiplyScalar(0.82 + 0.12 * j);
        this.group.add(plant);
      }
    }
  }

  /** Fauna viva y juncos costeros mediterráneos del Parc de l'Estany (1 InstancedMesh de juncos + 4 ánades reales!) */
  private buildLagoonWildlifeAndReeds(): void {
    // 1. Juncos ribereños del Marjal de Peñíscola (InstancedMesh -> 1 único draw call!)
    const reedPositions: Array<[number, number, number]> = [];
    for (let z = -34; z <= 44; z += 2.6) {
      reedPositions.push([-42.2 + (Math.abs(z * 13) % 10) * 0.08, -0.55, z]);
      reedPositions.push([-73.0 - (Math.abs(z * 7) % 10) * 0.06, -0.55, z + 1.1]);
    }
    const reedGeo = new THREE.ConeGeometry(0.045, 1.35, 4);
    reedGeo.translate(0, 0.67, 0);
    const reedMat = new THREE.MeshStandardMaterial({ color: '#4c6d3a', roughness: 0.86, metalness: 0.0 });
    const bladesPerCluster = 4;
    const imReeds = new THREE.InstancedMesh(reedGeo, reedMat, reedPositions.length * bladesPerCluster);
    imReeds.castShadow = false;
    imReeds.receiveShadow = true;
    const dm = new THREE.Object3D();
    let rIdx = 0;
    for (const [rx, ry, rz] of reedPositions) {
      for (let b = 0; b < bladesPerCluster; b++) {
        const ang = (b / bladesPerCluster) * Math.PI * 2 + rz * 0.4;
        dm.position.set(rx + Math.cos(ang) * 0.28, ry, rz + Math.sin(ang) * 0.28);
        dm.rotation.set((b % 2 === 0 ? 1 : -1) * 0.14, ang, 0.11);
        dm.scale.set(1, 0.72 + ((rIdx * 17) % 10) * 0.06, 1);
        dm.updateMatrix();
        imReeds.setMatrixAt(rIdx++, dm.matrix);
      }
    }
    imReeds.instanceMatrix.needsUpdate = true;
    this.group.add(imReeds);

    // 2. Cuatro ánades reales (patos del Parc de l'Estany) nadando suavemente sobre la laguna
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#8a745c', roughness: 0.8 });
    const headMat = new THREE.MeshStandardMaterial({ color: '#1b5e43', roughness: 0.48, metalness: 0.15 });
    const billMat = new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.55 });
    const specs = [
      { cx: -49.5, cz: 10, rx: 4.5, rz: 9.0, speed: 0.22, phase: 0.2 },
      { cx: -51.5, cz: 14, rx: 4.0, rz: 8.5, speed: 0.21, phase: 0.7 },
      { cx: -61.0, cz: -4, rx: 5.2, rz: 10.0, speed: 0.18, phase: 2.3 },
      { cx: -56.0, cz: 26, rx: 5.0, rz: 7.2, speed: 0.25, phase: 4.1 },
    ];
    for (const sp of specs) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), bodyMat);
      body.scale.set(0.85, 0.65, 1.35);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), headMat);
      head.position.set(0, 0.18, 0.26);
      const bill = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 6), billMat);
      bill.rotation.x = Math.PI / 2;
      bill.position.set(0, 0.16, 0.37);
      g.add(body, head, bill);
      g.position.set(sp.cx, -0.45, sp.cz);
      this.group.add(g);
      this.lagoonDucks.push({ group: g, ...sp });
    }
  }

  private cloneCar(
    assets: AssetLoader,
    kind: VehicleKind,
    tintHex: string,
    materials: MaterialLibrary,
    attachDynamicLights = false,
    disableCastShadow = false
  ): { group: THREE.Group; lights: CarLightRig; length: number; halfWidth: number } {
    const pack =
      kind === 'su7'
          ? assets.packs.carSu7
          : kind === 'suv'
            ? assets.packs.carSuv ?? assets.packs.carGclass
            : kind === 'gclass'
            ? assets.packs.carGclass
            : assets.packs.vanSprinter;
    const g = new THREE.Group();
    const tiltPivot = new THREE.Group();
    g.add(tiltPivot);
    let length = kind === 'van' ? 5.85 : 4.7;
    let halfWidth = kind === 'van' ? 1.28 : 1.08;

    const headMat = new THREE.MeshStandardMaterial({
      color: '#d3d9db',
      emissive: new THREE.Color('#eef6ff'),
      emissiveIntensity: 0.08,
      roughness: 0.25,
    });
    const tailMat = new THREE.MeshStandardMaterial({
      color: '#8a1815',
      emissive: new THREE.Color('#e1271f'),
      emissiveIntensity: 0.03,
      roughness: 0.27,
    });
    const headPoolMat = new THREE.MeshBasicMaterial({
      map: materials.getRadialGlowTexture('rgba(235, 245, 255, 0.85)', 'rgba(180, 215, 255, 0.18)'),
      color: '#e8f4ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    if (pack) {
      const cl = pack.scene.clone(true);
      prepareVehicleMaterials(cl, tintHex, headMat, tailMat, !disableCastShadow);
      const bounds = new THREE.Box3().setFromObject(cl);
      if (!bounds.isEmpty()) {
        const center = bounds.getCenter(new THREE.Vector3());
        cl.position.sub(new THREE.Vector3(center.x, bounds.min.y, center.z));
        length = bounds.max.z - bounds.min.z;
        halfWidth = (bounds.max.x - bounds.min.x) / 2;
      }
      tiltPivot.add(cl);

      if (attachDynamicLights) {
        const poolGeo = new THREE.PlaneGeometry(3.2, 5.4);
        poolGeo.rotateX(-Math.PI / 2);
        const pool = new THREE.Mesh(poolGeo, headPoolMat);
        pool.position.set(0, 0.015, length / 2 + 2.65);
        g.add(pool);
      }
    }

    const shGeo = new THREE.PlaneGeometry(halfWidth * 2.15, length * 1.07);
    shGeo.rotateX(-Math.PI / 2);
    const sh = new THREE.Mesh(shGeo, materials.getContactShadowMaterial(0.58));
    sh.position.y = 0.012;
    g.add(sh);
    return { group: g, lights: { headMat, tailMat, headPoolMat, bodyTiltObj: tiltPivot }, length, halfWidth };
  }

  public isTrafficRedForVehicles(): boolean {
    return this.trafficRedActive;
  }

  private buildRealDracoVehicles(assets: AssetLoader, materials: MaterialLibrary): void {
    const routes = makeStreetRoutes(ULLAL_CENTER, RIO_CENTER, ULLAL_WIDTH, RIO_WIDTH, ACCESS_POINTS.blockingVanPos);
    this.trafficMerge = routes.merge;
    const yieldMark = streetPoint(RIO_CENTER, 8.7, -RIO_WIDTH / 4);
    this.trafficMergeYield = routes.west.project(yieldMark.x, yieldMark.z).distance;

    // 1. FURGONETA DE REPARTO QUE OBSTRUYE EL PORTÓN EN FASE 03 (Ford Transit real con salida por ruta Bezier!)
    const builtVan = this.cloneCar(assets, 'van', '#f1f3f5', materials, true);
    this.blockingVan = builtVan.group;
    this.blockingVanLights = builtVan.lights;
    this.blockingVan.position.set(ACCESS_POINTS.blockingVanPos.x, STREET_SURFACE_Y + 0.002, ACCESS_POINTS.blockingVanPos.z);
    this.blockingVan.rotation.y = Math.PI;
    this.blockingVan.visible = false;
    this.group.add(this.blockingVan);
    this.blockingVanPath = routes.van;

    // 2. COCHE DE INCIDENCIA DE TRÁFICO EXTERIOR (Mercedes G-Class negro grafito!)
    this.trafficBlockCar = this.cloneCar(assets, 'gclass', '#252a32', materials, true).group;
    this.trafficBlockCar.position.set(-25.8, STREET_SURFACE_Y + 0.002, 12.2);
    this.trafficBlockCar.rotation.y = Math.PI + 0.11;
    this.trafficBlockCar.visible = false;
    this.group.add(this.trafficBlockCar);

    const southParked: ReadonlyArray<[VehicleKind, number, number, number, string]> = [
      ['su7',   -14.175, 21.8, 0,       '#d8dce2'],
      ['su7',    -8.875, 21.8, Math.PI, '#35434e'],
      ['suv',    -3.575, 21.8, Math.PI, '#9299a1'],
      ['van',     1.725, 22.0, Math.PI, '#e3e5e8'],
    ];
    for (const [kind, x, z, heading, tint] of southParked) {
      const car = this.cloneCar(assets, kind, tint, materials).group;
      car.position.set(x, 0.033, z);
      car.rotation.y = heading;
      this.group.add(car);
    }
    const nwParked: ReadonlyArray<[VehicleKind, number, number, number, string]> = [
      ['su7',    -38.5, -26.875, Math.PI / 2,  '#c4b8a7'],
      ['suv',    -38.5, -21.375, Math.PI / 2,  '#2a3036'],
      ['su7',    -38.5, -13.125, Math.PI / 2,  '#a8b1bc'],
      ['gclass', -38.5,  -7.625, Math.PI / 2,  '#dbe0e6'],
      ['gclass', -51.0, -29.625, -Math.PI / 2, '#344967'],
      ['su7',    -51.0, -24.125, -Math.PI / 2, '#e2e5e7'],
      ['gclass', -51.0, -15.875, -Math.PI / 2, '#425752'],
    ];
    for (const [kind, x, z, heading, tint] of nwParked) {
      const car = this.cloneCar(assets, kind, tint, materials, false, true).group;
      car.position.set(x, 0.022, z);
      car.rotation.y = heading;
      this.group.add(car);
    }

    const northX = ULLAL_X + ULLAL_WIDTH / 4;
    const southX = ULLAL_X - ULLAL_WIDTH / 4;
    this.blockingVanSignalLine = routes.van.project(northX, -10.2).distance;
    const point = (x: number, z: number) => ({ x, z });
    const signalPoints = {
      north: [point(northX, -10.2)],
      south: [point(southX, -15.8)],
      east: [point(northX, -10.2), rioWorldPoint(-16.4)],
      west: [rioWorldPoint(-10.6)],
    };
    const entryPoints = { north: point(northX, 13.8), south: point(southX, -1.0), east: point(northX, 13.8) };
    const traffic: ReadonlyArray<[AmbientCar['routeId'], { x: number; z: number }, VehicleKind, number, string]> = [
      ['north', point(northX, 25), 'su7', 7.0, '#d6dbe0'],
      ['north', point(northX, -4), 'suv', 6.4, '#425665'],
      ['south', point(southX, -35), 'su7', 6.5, '#43494e'],
      ['south', point(southX, 11), 'gclass', 6.1, '#733b38'],
      ['east', rioWorldPoint(1), 'su7', 6.0, '#293e58'],
      ['east', point(northX, 48), 'su7', 5.7, '#c6c3b9'],
      ['west', rioWorldPoint(27), 'gclass', 6.0, '#657670'],
    ];
    for (const [routeId, start, kind, speed, tint] of traffic) {
      const route = routes[routeId];
      const built = this.cloneCar(assets, kind, tint, materials, true);
      const distance = route.project(start.x, start.z).distance;
      const entry = routeId === 'west' ? undefined : entryPoints[routeId];
      this.ambientCars.push({
        ...built, route, routeId, distance, speed, currentSpeed: speed, respawnDelay: 0,
        signalLines: signalPoints[routeId].map((p) => route.project(p.x, p.z).distance),
        workZoneLine: entry ? route.project(entry.x, entry.z).distance : undefined,
      });
      this.positionTrafficVehicle(route, distance, built.group);
      this.group.add(built.group);
    }
  }

  public triggerBlockingVanDriveAway(): void {
    this.blockingVanDrivingAway = true;
    this.blockingVanDistance = 0;
    this.blockingVanSpeed = 0;
  }

  private positionTrafficVehicle(route: TrafficRoute, distance: number, vehicle: THREE.Group): void {
    route.sample(distance, vehicle.position, this.trafficDirection);
    vehicle.position.y = STREET_SURFACE_Y + 0.002;
    vehicle.rotation.y = Math.atan2(this.trafficDirection.x, this.trafficDirection.z);
  }

  private updateCarLights(rig: CarLightRig, speed: number, previous: number, dt: number): void {
    const lowLight = this.currentTimeOfDay === 'dusk' || this.currentTimeOfDay === 'golden_hour' || this.rainPoints.visible;
    const acceleration = dt > 0.0001 ? (speed - previous) / dt : 0;
    const braking = acceleration < -0.75 || speed < 0.25;
    rig.tailMat.emissiveIntensity = braking ? 2.45 : lowLight ? 0.85 : 0.04;
    rig.headMat.emissiveIntensity = lowLight ? 2.75 : 0.12;
    rig.headPoolMat.opacity = this.currentTimeOfDay === 'dusk' ? 0.38 : lowLight ? 0.13 : 0;
    const pitch = THREE.MathUtils.clamp(-acceleration * 0.0025, -0.010, 0.010);
    rig.bodyTiltObj.rotation.x = THREE.MathUtils.lerp(rig.bodyTiltObj.rotation.x, pitch, Math.min(1, dt * 8));
  }

  private clearanceAlongRoute(
    route: TrafficRoute,
    distance: number,
    vehicle: THREE.Group,
    other: THREE.Vector3,
    halfLength: number,
    maxLateral: number,
    buffer: number,
  ): number {
    if (vehicle.position.distanceToSquared(other) > 24 * 24) return Infinity;
    const onRoute = route.project(other.x, other.z);
    const ahead = onRoute.distance - distance;
    if (onRoute.lateral > maxLateral || ahead < -0.35) return Infinity;
    return Math.max(0, ahead - halfLength - buffer);
  }

  private updateRoadTraffic(dt: number, maneuver: boolean, player?: THREE.Vector3): void {
    const vanPath = this.blockingVanPath;
    if (this.blockingVanDrivingAway && this.blockingVan.visible && vanPath) {
      let clear = Infinity;
      for (const other of this.ambientCars) {
        if (!other.group.visible) continue;
        clear = Math.min(clear, this.clearanceAlongRoute(
          vanPath, this.blockingVanDistance, this.blockingVan, other.group.position,
          (5.85 + other.length) / 2, 1.3, 1.6,
        ));
      }
      if (player) clear = Math.min(clear, this.clearanceAlongRoute(
        vanPath, this.blockingVanDistance, this.blockingVan, player, 2.93, 1.6, 1.1,
      ));
      if (this.trafficRedActive) {
        const toSignal = this.blockingVanSignalLine - this.blockingVanDistance - 3.1;
        if (toSignal >= -0.5) clear = Math.min(clear, Math.max(0, toSignal));
      }
      const previous = this.blockingVanSpeed;
      const desired = Math.min(6.6, Math.sqrt(5.4 * clear));
      const next = Math.min(desired, previous + dt * 1.9);
      const travel = Math.min(next * dt, clear);
      this.blockingVanSpeed = dt > 0 ? travel / dt : 0;
      this.blockingVanDistance += travel;
      this.positionTrafficVehicle(vanPath, this.blockingVanDistance, this.blockingVan);
      if (this.blockingVanLights) this.updateCarLights(this.blockingVanLights, this.blockingVanSpeed, previous, dt);
      if (this.blockingVanDistance >= vanPath.length - 3.05) {
        this.blockingVan.visible = false;
        this.blockingVanDrivingAway = false;
      }
    }

    for (const car of this.ambientCars) {
      const { group, route } = car;
      if (!group.visible) {
        car.respawnDelay -= dt;
        if (car.respawnDelay > 0) continue;
        route.sample(car.distance, this.trafficSpawnPosition, this.trafficDirection);
        // North and east traffic enter from the same lane. Give the first car
        // time to clear the entrance before placing another one behind it.
        const occupied = this.ambientCars.some((other) =>
          other !== car && other.group.visible && other.group.position.distanceToSquared(this.trafficSpawnPosition) < 10 * 10,
        );
        if (occupied) continue;
        this.positionTrafficVehicle(route, car.distance, group);
        group.visible = true;
      }

      let clear = Infinity;
      const holdAt = (line: number) => {
        const toLine = line - car.distance - car.length / 2 - 0.35;
        // A vehicle already committed to a crossing clears it when the signal changes.
        if (toLine >= -0.55) clear = Math.min(clear, Math.max(0, toLine));
      };
      if (maneuver && car.workZoneLine !== undefined) holdAt(car.workZoneLine);
      if (this.trafficRedActive) {
        for (const line of car.signalLines) holdAt(line);
      }
      if (this.blockingVan.visible) clear = Math.min(clear, this.clearanceAlongRoute(
        route, car.distance, group, this.blockingVan.position, (car.length + 5.85) / 2, car.halfWidth + 1.3, 1.35,
      ));
      if (this.trafficBlockCar.visible) clear = Math.min(clear, this.clearanceAlongRoute(
        route, car.distance, group, this.trafficBlockCar.position, (car.length + 4.82) / 2, car.halfWidth + 1.1, 1.35,
      ));
      if (player) clear = Math.min(clear, this.clearanceAlongRoute(
        route, car.distance, group, player, car.length / 2, car.halfWidth + 0.45, 1.45,
      ));

      let desired = car.speed;
      for (const other of this.ambientCars) {
        if (other === car || !other.group.visible) continue;
        const follow = this.clearanceAlongRoute(
          route, car.distance, group, other.group.position, (car.length + other.length) / 2, 1.28, 1.55,
        );
        clear = Math.min(clear, follow);
        if (follow < 13) desired = Math.min(desired, Math.sqrt(other.currentSpeed ** 2 + 5.6 * follow));
      }

      const merge = this.trafficMerge;
      if (merge && (car.routeId === 'west' || car.routeId === 'east')) {
        const { x, z } = group.position;
        if (Math.hypot(x - merge.x, z - (merge.z + 5.3)) < 9.5) desired = Math.min(desired, 3.9);
        if (car.routeId === 'west' && Math.abs(car.distance - this.trafficMergeYield) < 22) {
          const throughTraffic = this.ambientCars.some((other) =>
            other.group.visible && other.routeId === 'north' &&
            Math.abs(other.group.position.x - merge.x) < 1.35 &&
            other.group.position.z > merge.z - 7 &&
            other.group.position.z < merge.z + 7 + other.currentSpeed * 1.5,
          );
          if (throughTraffic) holdAt(this.trafficMergeYield);
        }
      }

      const previous = car.currentSpeed;
      const target = Math.min(desired, Math.sqrt(5.6 * clear));
      const delta = THREE.MathUtils.clamp(target - previous, -4.8 * dt, 2.2 * dt);
      const travel = Math.min((previous + delta) * dt, clear);
      car.currentSpeed = dt > 0 ? travel / dt : 0;
      car.distance += travel;
      if (car.distance >= route.length - car.length / 2 - 0.45) {
        group.visible = false;
        car.distance = car.length / 2 + 0.55;
        car.currentSpeed = 0;
        car.respawnDelay = 1.8;
      } else {
        this.positionTrafficVehicle(route, car.distance, group);
        this.updateCarLights(car.lights, car.currentSpeed, previous, dt);
      }
    }
  }

  private buildRainSystem(materials: MaterialLibrary): void {
    // 1. Estelas de lluvia 3D inclinadas por el viento mediterráneo (LineSegments en lugar de puntos planos!)
    const streakCount = 1600;
    const positions = new Float32Array(streakCount * 6);
    for (let i = 0; i < streakCount; i++) {
      const x = (Math.random() - 0.5) * 76;
      const y = Math.random() * 24;
      const z = (Math.random() - 0.5) * 76;
      const base = i * 6;
      positions[base] = x;
      positions[base + 1] = y;
      positions[base + 2] = z;
      positions[base + 3] = x + 0.14;
      positions[base + 4] = y + 0.82;
      positions[base + 5] = z + 0.08;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({ color: '#dbe7f4', transparent: true, opacity: 0.44 });
    this.rainPoints = new THREE.LineSegments(geo, mat);
    this.rainPoints.visible = false;
    this.group.add(this.rainPoints);

    // 2. Anillos expansivos de salpicadura de gotas sobre el pavimento y solar (InstancedMesh -> 1 draw call!)
    const ringGeo = new THREE.RingGeometry(0.06, 0.11, 10);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#dce8f6',
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const splashCount = 90;
    this.rainSplashes = new THREE.InstancedMesh(ringGeo, ringMat, splashCount);
    this.rainSplashes.visible = false;
    for (let i = 0; i < splashCount; i++) {
      this.rainSplashData.push({
        x: (Math.random() - 0.5) * 58,
        z: (Math.random() - 0.5) * 52,
        phase: Math.random(),
      });
    }
    this.group.add(this.rainSplashes);

    // 3. Charcos especulares realistas en cunetas de C/ Ullal y C/ Río (visibles durante lluvia!)
    const puddleMat = new THREE.MeshPhysicalMaterial({
      color: '#2c3d4c',
      roughness: 0.04,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.6,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const puddleGeo = new THREE.CircleGeometry(1.0, 18);
    puddleGeo.rotateX(-Math.PI / 2);
    const puddleSpecs: Array<[number, number, number, number, number]> = [
      [-24.9, 0.018, -17.0, 1.35, 3.2],
      [-24.9, 0.018,  -2.5, 1.25, 2.8],
      [-25.1, 0.018,  14.2, 1.45, 3.4],
      [-32.5, 0.018,  -9.5, 1.20, 2.9],
      [-32.4, 0.018,  11.0, 1.35, 3.1],
      [-14.5, 0.055,  16.5, 1.85, 2.4],
    ];
    for (const [px, py, pz, sx, sz] of puddleSpecs) {
      const pd = new THREE.Mesh(puddleGeo, puddleMat);
      pd.position.set(px, py, pz);
      pd.scale.set(sx, 1, sz);
      this.rainPuddlesGroup.add(pd);
    }
    this.rainPuddlesGroup.visible = false;
    this.group.add(this.rainPuddlesGroup);
    void materials;
  }

  public update(dt: number, elapsed: number, trafficPausedForManeuver: boolean, playerPos?: THREE.Vector3): void {
    if (this.skyDome && playerPos) {
      this.skyDome.update(elapsed, playerPos, dt);
    }

    // 0. Seguimiento ceñido del frustum de sombras 4096×4096 (snapped por téxel -> sombras ultra-nítidas sin parpadeo!)
    if (playerPos) {
      const cx = Math.round(THREE.MathUtils.clamp(playerPos.x * 0.45, -14, 14) * 2) / 2;
      const cz = Math.round(THREE.MathUtils.clamp(playerPos.z * 0.45, -12, 12) * 2) / 2;
      this.sunLight.target.position.set(cx, 0, cz);
      this.sunLight.position.set(
        cx + this.lastSunDir.x * 84,
        this.lastSunDir.y * 84,
        cz + this.lastSunDir.z * 84
      );
    }

    // Transición suave de humedad PBR en asfalto, aceras, bordillos y zahorra
    if (Math.abs(this.rainWetnessCurrent - this.rainWetnessTarget) > 0.004) {
      this.rainWetnessCurrent = THREE.MathUtils.lerp(this.rainWetnessCurrent, this.rainWetnessTarget, Math.min(1, dt * 1.4));
      this.materialsRef?.setWetness(this.rainWetnessCurrent);
    }

    // 1. Brisa mediterránea orgánica en palmeras, arbolado y sombrillas de terraza (más viva con lluvia!)
    const windMul = this.rainPoints.visible ? 1.85 : 1.0;
    for (const p of this.palmCrowns) {
      const gust = 1.0 + 0.35 * Math.sin(elapsed * 0.42 + p.phase * 0.5);
      p.obj.rotation.z = Math.sin(elapsed * 1.18 * windMul + p.phase) * p.amp * gust;
      p.obj.rotation.x = Math.cos(elapsed * 0.88 * windMul + p.phase) * (p.amp * 0.72) * gust;
    }

    // 2. Shaders animados del agua costera (Parc de l'Estany + Mar Mediterráneo) + ánades nadando!
    if (this.lagoonShaderMat) {
      this.lagoonShaderMat.uniforms.uTime.value = elapsed;
    }
    if (this.medSeaShaderMat) {
      this.medSeaShaderMat.uniforms.uTime.value = elapsed;
    }
    for (const dk of this.lagoonDucks) {
      const a = elapsed * dk.speed + dk.phase;
      const nx = dk.cx + Math.cos(a) * dk.rx;
      const nz = dk.cz + Math.sin(a) * dk.rz;
      const dx = -Math.sin(a) * dk.rx;
      const dz = Math.cos(a) * dk.rz;
      dk.group.position.set(nx, -0.45 + Math.sin(elapsed * 3.1 + dk.phase) * 0.018, nz);
      dk.group.rotation.y = Math.atan2(dx, dz);
    }

    // 3. Ciclo real de semáforos españoles (Verde 10s -> Ámbar 2.5s -> Rojo 8s)
    this.trafficCycleTimer = (this.trafficCycleTimer + dt) % 20.5;
    const state: 'green' | 'amber' | 'red' =
      this.trafficCycleTimer < 10.0 ? 'green' : this.trafficCycleTimer < 12.5 ? 'amber' : 'red';
    this.trafficRedActive = state === 'red' || state === 'amber';

    for (const tl of this.trafficLights) {
      for (const m of tl.redMats) m.emissiveIntensity = state === 'red' ? 3.2 : 0.08;
      for (const m of tl.amberMats) m.emissiveIntensity = state === 'amber' ? 3.0 : 0.08;
      for (const m of tl.greenMats) m.emissiveIntensity = state === 'green' ? 3.0 : 0.08;
      if (tl.pedRedMat) tl.pedRedMat.emissiveIntensity = state === 'red' ? 0.08 : 2.6;
      if (tl.pedGreenMat) tl.pedGreenMat.emissiveIntensity = state === 'red' ? 2.8 : 0.08;
    }

    this.updateRoadTraffic(Math.min(dt, 0.1), trafficPausedForManeuver, playerPos);

    // 6. Gaviotas costeras mediterráneas planeando sobre el Parc de l'Estany
    for (const s of this.seagulls) {
      const a = elapsed * s.speed + s.phase;
      s.group.position.set(
        s.cx + Math.cos(a) * s.radius,
        s.y + Math.sin(elapsed * 0.7 + s.phase) * 1.2,
        s.cz + Math.sin(a) * s.radius
      );
      s.group.rotation.y = -a;
      const flap = Math.sin(elapsed * 4.8 + s.phase * 2) * 0.32;
      s.lw.rotation.z = flap;
      s.rw.rotation.z = -flap;
    }

    // 7. Estelas de lluvia 3D inclinadas + salpicaduras expansivas en suelo
    if (this.rainPoints.visible) {
      const pos = this.rainPoints.geometry.attributes.position as THREE.BufferAttribute;
      const fall = dt * 25;
      const windX = dt * 3.4;
      for (let i = 0; i < pos.count; i += 2) {
        let x0 = pos.getX(i) - windX;
        let y0 = pos.getY(i) - fall;
        const z0 = pos.getZ(i);
        if (y0 < 0) {
          y0 = 24;
          x0 = (Math.random() - 0.5) * 76;
        }
        pos.setXYZ(i, x0, y0, z0);
        pos.setXYZ(i + 1, x0 + 0.14, y0 + 0.82, z0 + 0.08);
      }
      pos.needsUpdate = true;

      if (this.rainSplashes) {
        for (let i = 0; i < this.rainSplashData.length; i++) {
          const sp = this.rainSplashData[i];
          sp.phase = (sp.phase + dt * 2.8) % 1;
          const sc = 0.25 + sp.phase * 1.9;
          this.splashDummy.position.set(sp.x, 0.04, sp.z);
          this.splashDummy.scale.set(sc, 1, sc);
          this.splashDummy.updateMatrix();
          this.rainSplashes.setMatrixAt(i, this.splashDummy.matrix);
        }
        this.rainSplashes.instanceMatrix.needsUpdate = true;
      }
    }
  }
}
