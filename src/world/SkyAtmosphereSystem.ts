import * as THREE from 'three';

type SkyPreset = 'morning' | 'midday' | 'golden_hour' | 'dusk' | 'rain';

/**
 * Cúpula Celeste Fotográfica 4K Real + Nubes Volumétricas Dinámicas (Poly Haven PureSky CC0 · AgX 4096×2048):
 * - Mezcla suave (crossfade continuo) entre Mañana/Mediodía, Hora Dorada, Crepúsculo y Lluvia sin saltos bruscos.
 * - Doble estrato nuboso: cúpula fotográfica 4K real + cirros/cúmulos procedurales FBM translúcidos en deriva
 *   iluminados por dispersión solar Mie y color cenital dinámico.
 * - Disco solar nítido + halo atmosférico + bruma costera mediterránea en el horizonte.
 */
export class SkyAtmosphereSystem {
  public mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  private loader = new THREE.TextureLoader();
  private skyTextures = new Map<string, THREE.Texture>();
  private currentKey = 'day';
  private blendProgress = 1.0;

  private targetTint = new THREE.Color('#ffffff');
  private targetHorizonTint = new THREE.Color('#c4e2fc');
  private targetSunColor = new THREE.Color('#fff5d6');
  private targetExposure = 1.38;
  private targetSunGlow = 0.26;
  private targetCloudOpacity = 0.26;

  constructor() {
    const loadSky = (key: string, url: string): THREE.Texture => {
      const tex = this.loader.load(url);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 8;
      this.skyTextures.set(key, tex);
      return tex;
    };

    const dayTex = loadSky('day', './assets/polyhaven/hdri/day_sky_4k.jpg');
    loadSky('golden', './assets/polyhaven/hdri/golden_sky_4k.jpg');
    loadSky('dusk', './assets/polyhaven/hdri/dusk_sky_4k.jpg');
    loadSky('rain', './assets/polyhaven/hdri/rain_sky_4k.jpg');

    const geo = new THREE.SphereGeometry(340, 64, 36);
    this.material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSkyMapA: { value: dayTex },
        uSkyMapB: { value: dayTex },
        uSkyBlend: { value: 1.0 },
        uTint: { value: new THREE.Color('#ffffff') },
        uHorizonTint: { value: new THREE.Color('#c4e2fc') },
        uExposure: { value: 1.38 },
        uYawOffset: { value: 0.42 },
        uTime: { value: 0.0 },
        uSunDir: { value: new THREE.Vector3(0.55, 0.54, -0.64).normalize() },
        uSunColor: { value: new THREE.Color('#fff5d6') },
        uSunGlow: { value: 0.26 },
        uCloudOpacity: { value: 0.26 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec3 vDir;
        uniform sampler2D uSkyMapA;
        uniform sampler2D uSkyMapB;
        uniform float uSkyBlend;
        uniform vec3 uTint;
        uniform vec3 uHorizonTint;
        uniform float uExposure;
        uniform float uYawOffset;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunGlow;
        uniform float uCloudOpacity;

        const float PI = 3.14159265359;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.52;
          mat2 m = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            v += a * noise2(p);
            p = m * p * 2.08 + vec2(1.7, 9.2);
            a *= 0.48;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vDir);
          float u = fract((atan(d.z, d.x) + uYawOffset) / (2.0 * PI) + 0.5);
          float elev = clamp(d.y, -0.15, 1.0);
          float v = clamp(0.505 + asin(clamp(elev, -1.0, 1.0)) / PI, 0.002, 0.998);

          vec3 colA = texture2D(uSkyMapA, vec2(u, v)).rgb;
          vec3 colB = texture2D(uSkyMapB, vec2(u, v)).rgb;
          vec3 col = mix(colA, colB, clamp(uSkyBlend, 0.0, 1.0));
          col *= uTint * uExposure;

          vec3 sunN = normalize(uSunDir);
          float sunDot = max(dot(d, sunN), 0.0);

          // Estrato superior de cirros y cúmulos mediterráneos vivos en deriva (proyección planar celeste sin distorsión!)
          if (d.y > 0.04 && uCloudOpacity > 0.01) {
            vec2 skyPlane = d.xz / (d.y + 0.16);
            vec2 driftA = skyPlane * 0.62 + vec2(uTime * 0.0085, uTime * 0.0038);
            vec2 driftB = skyPlane * 1.45 - vec2(uTime * 0.0052, -uTime * 0.0068);
            float wisp = fbm(driftA) * 0.68 + fbm(driftB) * 0.32;
            float cloudMask = smoothstep(0.50, 0.80, wisp) * smoothstep(0.04, 0.24, d.y) * smoothstep(0.98, 0.55, d.y);
            float silverLining = pow(sunDot, 7.0) * 0.65 + 0.35;
            vec3 cloudBase = mix(uHorizonTint * 0.92, vec3(1.0), 0.58) * uExposure * 0.92;
            vec3 cloudLit = cloudBase + uSunColor * (silverLining * 0.32 * uSunGlow);
            col = mix(col, cloudLit, cloudMask * uCloudOpacity);
          }

          // Disco solar nítido + dispersión atmosférica Mie dorada alineada con la luz direccional
          float sunDisc = smoothstep(0.9991, 0.99975, sunDot) * (uSunGlow * 5.2);
          float mie = pow(sunDot, 10.0) * (uSunGlow * 0.95) + pow(sunDot, 96.0) * (uSunGlow * 1.85);
          col += uSunColor * (mie + sunDisc) * smoothstep(-0.02, 0.10, d.y);

          // Bruma marina mediterránea luminosa a ras del horizonte lejano (perspectiva aérea costera)
          float haze = exp(-max(d.y, 0.0) * 12.5) * 0.32;
          col = mix(col, uHorizonTint, haze);

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    this.mesh.name = 'Photographic4KSkyDome';
  }

  public setState(tod: 'morning' | 'midday' | 'golden_hour' | 'dusk', sunDir: THREE.Vector3, rainy = false): void {
    const preset: SkyPreset = rainy ? 'rain' : tod;
    const u = this.material.uniforms;
    u.uSunDir.value.copy(sunDir).normalize();

    const mapKey =
      preset === 'rain' ? 'rain' : preset === 'dusk' ? 'dusk' : preset === 'golden_hour' ? 'golden' : 'day';
    if (this.currentKey !== mapKey) {
      const prevTex = this.skyTextures.get(this.currentKey) ?? u.uSkyMapB.value;
      const nextTex = this.skyTextures.get(mapKey);
      this.currentKey = mapKey;
      if (nextTex) {
        u.uSkyMapA.value = prevTex;
        u.uSkyMapB.value = nextTex;
        this.blendProgress = 0.0;
        u.uSkyBlend.value = 0.0;
      }
    }

    if (preset === 'rain') {
      this.targetTint.set('#c4d2e0');
      this.targetHorizonTint.set('#8da0b4');
      this.targetExposure = 1.02;
      this.targetSunColor.set('#d2dde8');
      this.targetSunGlow = 0.05;
      this.targetCloudOpacity = 0.42;
    } else if (preset === 'dusk') {
      this.targetTint.set('#96ace0');
      this.targetHorizonTint.set('#314468');
      this.targetExposure = 0.94;
      this.targetSunColor.set('#ff8648');
      this.targetSunGlow = 0.22;
      this.targetCloudOpacity = 0.22;
    } else if (preset === 'golden_hour') {
      this.targetTint.set('#ffe7c6');
      this.targetHorizonTint.set('#efae78');
      this.targetExposure = 1.24;
      this.targetSunColor.set('#ffca74');
      this.targetSunGlow = 0.36;
      this.targetCloudOpacity = 0.30;
    } else {
      this.targetTint.set('#ffffff');
      this.targetHorizonTint.set('#c4e2fc');
      this.targetExposure = tod === 'midday' ? 1.48 : 1.38;
      this.targetSunColor.set('#fff5d6');
      this.targetSunGlow = 0.28;
      this.targetCloudOpacity = 0.24;
    }
  }

  public getHorizonColor(): THREE.Color {
    return this.material.uniforms.uHorizonTint.value as THREE.Color;
  }

  public update(elapsed: number, centerPos: THREE.Vector3, dt = 0.016): void {
    const u = this.material.uniforms;
    // Transición atmosférica fluida (crossfade 1.6s entre texturas 4K y tonos de cielo!)
    if (this.blendProgress < 1.0) {
      this.blendProgress = Math.min(1.0, this.blendProgress + dt * 0.65);
      u.uSkyBlend.value = this.blendProgress;
    }
    const lerpRate = Math.min(1.0, dt * 2.4);
    (u.uTint.value as THREE.Color).lerp(this.targetTint, lerpRate);
    (u.uHorizonTint.value as THREE.Color).lerp(this.targetHorizonTint, lerpRate);
    (u.uSunColor.value as THREE.Color).lerp(this.targetSunColor, lerpRate);
    u.uExposure.value = THREE.MathUtils.lerp(u.uExposure.value, this.targetExposure, lerpRate);
    u.uSunGlow.value = THREE.MathUtils.lerp(u.uSunGlow.value, this.targetSunGlow, lerpRate);
    u.uCloudOpacity.value = THREE.MathUtils.lerp(u.uCloudOpacity.value, this.targetCloudOpacity, lerpRate);

    // Deriva sutil del cielo fotográfico 4K + estrato nuboso superior
    u.uYawOffset.value = 0.42 + elapsed * 0.0014;
    u.uTime.value = elapsed;
    this.mesh.position.set(centerPos.x, 0, centerPos.z);
  }
}
