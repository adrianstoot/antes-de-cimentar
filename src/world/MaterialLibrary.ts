import * as THREE from 'three';

export interface PBRTexturePack {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap: THREE.Texture;
}

/**
 * Librería PBR Fotogramétrica AAA (PS5-grade WebGL2):
 * Carga mapas reales Diffuse + NormalGL + Roughness + AO de Poly Haven CC0
 * junto a texturas fotográficas arquitectónicas de Peñíscola y señalización RD 485/1997 de altísima nitidez.
 */
export class MaterialLibrary {
  private loader = new THREE.TextureLoader();
  private cache = new Map<string, THREE.Material>();
  private texCache = new Map<string, THREE.Texture>();
  private pbrCache = new Map<string, PBRTexturePack>();
  private wettableMats: Array<{ mat: THREE.MeshStandardMaterial; baseRoughness: number; baseEnv: number }> = [];
  private buildingGlassMatRef?: THREE.MeshPhysicalMaterial;
  private shopGlassMatRef?: THREE.MeshPhysicalMaterial;

  private registerWettable(mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    this.wettableMats.push({
      mat,
      baseRoughness: mat.roughness,
      baseEnv: mat.envMapIntensity ?? 1.0,
    });
    return mat;
  }

  /** Respuesta física PBR en tiempo real a la lluvia: baja rugosidad de asfalto/aceras/bordillos/grava y eleva reflejos especulares! */
  public setWetness(wet: number): void {
    const w = THREE.MathUtils.clamp(wet, 0, 1);
    for (const entry of this.wettableMats) {
      entry.mat.roughness = THREE.MathUtils.lerp(entry.baseRoughness, Math.max(0.18, entry.baseRoughness * 0.28), w);
      entry.mat.envMapIntensity = THREE.MathUtils.lerp(entry.baseEnv, entry.baseEnv * 1.95, w);
    }
  }

  /** Iluminación cálida automática de pisos y comercios de Peñíscola en Hora Dorada y Atardecer! */
  public setCityWindowIllumination(duskFactor: number): void {
    const f = THREE.MathUtils.clamp(duskFactor, 0, 1);
    if (this.buildingGlassMatRef) {
      this.buildingGlassMatRef.emissiveIntensity = THREE.MathUtils.lerp(0.03, 1.35, f);
    }
    if (this.shopGlassMatRef) {
      this.shopGlassMatRef.emissiveIntensity = THREE.MathUtils.lerp(0.11, 0.95, f);
    }
  }

  private loadTex(url: string, repeatX = 1, repeatY = 1, srgb = true): THREE.Texture {
    const key = `${url}_${repeatX}_${repeatY}_${srgb}`;
    if (this.texCache.has(key)) return this.texCache.get(key)!;
    const t = this.loader.load(url);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    t.anisotropy = 16;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    this.texCache.set(key, t);
    return t;
  }

  public loadPolyHavenPBR(id: string, repeatX = 1, repeatY = 1): PBRTexturePack {
    const key = `ph_${id}_${repeatX}_${repeatY}`;
    if (this.pbrCache.has(key)) return this.pbrCache.get(key)!;
    const base = `./assets/polyhaven/tex/${id}`;
    const pack: PBRTexturePack = {
      map: this.loadTex(`${base}/diff.jpg`, repeatX, repeatY, true),
      normalMap: this.loadTex(`${base}/nor.jpg`, repeatX, repeatY, false),
      roughnessMap: this.loadTex(`${base}/rough.jpg`, repeatX, repeatY, false),
      aoMap: this.loadTex(`${base}/ao.jpg`, repeatX, repeatY, false),
    };
    this.pbrCache.set(key, pack);
    return pack;
  }

  private makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return [c, c.getContext('2d')!];
  }

  public getAsphalt(repeatX = 6, repeatY = 24): THREE.MeshStandardMaterial {
    const key = `asphalt4k_${repeatX}_${repeatY}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.MeshStandardMaterial;
    const pbr = this.loadPolyHavenPBR('asphalt_4k', repeatX, repeatY);
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: pbr.roughnessMap,
      aoMap: pbr.aoMap,
      aoMapIntensity: 0.47,
      color: new THREE.Color('#96938f'),
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.65,
    });
    this.cache.set(key, mat);
    return this.registerWettable(mat);
  }
  public getRoadPaintMaterial(colorHex = '#e6e8ea'): THREE.MeshStandardMaterial {
    const key = `road_paint_${colorHex}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.MeshStandardMaterial;
    const pbr = this.loadPolyHavenPBR('asphalt_4k', 4, 4);
    const [c, ctx] = this.makeCanvas(256, 256);
    ctx.fillStyle = colorHex;
    ctx.fillRect(0, 0, 256, 256);
    // Micro desgaste de tráfico y grano bituminoso sutil sobre la pintura termoplástica
    let s = 9173;
    const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 1800; i++) {
      const x = rnd() * 256;
      const y = rnd() * 256;
      const a = 0.05 + rnd() * 0.14;
      ctx.fillStyle = rnd() > 0.35 ? `rgba(42, 46, 52, ${a})` : `rgba(255, 255, 255, ${a * 0.6})`;
      ctx.fillRect(x, y, 1 + rnd() * 3, 1 + rnd() * 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 16;
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.78,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.cache.set(key, mat);
    return mat;
  }

  public getGraniteCurb(repeatX = 12, repeatY = 1): THREE.MeshStandardMaterial {
    const key = `granite_curb_${repeatX}_${repeatY}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.MeshStandardMaterial;
    const pbr = this.loadPolyHavenPBR('granite_curb', repeatX, repeatY);
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(1.45, 1.45),
      roughnessMap: pbr.roughnessMap,
      aoMap: pbr.aoMap,
      aoMapIntensity: 0.80,
      color: new THREE.Color('#d2cfc8'),
      roughness: 0.84,
      metalness: 0.04,
    });
    this.cache.set(key, mat);
    return this.registerWettable(mat);
  }

  public getTactilePaving(): THREE.MeshStandardMaterial {
    if (this.cache.has('tactile_paving')) return this.cache.get('tactile_paving') as THREE.MeshStandardMaterial;
    const [c, ctx] = this.makeCanvas(256, 256);
    ctx.fillStyle = '#d4a62a';
    ctx.fillRect(0, 0, 256, 256);
    // Crisp high-visibility raised tactile blister studs (normativa accesibilidad TMA/851/2021!)
    for (let y = 16; y < 256; y += 32) {
      for (let x = 16; x < 256; x += 32) {
        const g = ctx.createRadialGradient(x - 3, y - 3, 1, x, y, 10);
        g.addColorStop(0, '#f8dc75');
        g.addColorStop(0.65, '#c6931a');
        g.addColorStop(1, '#7a580e');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, 9.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 1);
    tex.anisotropy = 16;
    const pbr = this.loadPolyHavenPBR('tactile_paving', 3, 1);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughness: 0.78,
      metalness: 0.02,
    });
    this.cache.set('tactile_paving', mat);
    return mat;
  }

  public getFormworkWood(repeatX = 2, repeatY = 1): THREE.MeshStandardMaterial {
    const key = `formwork_${repeatX}_${repeatY}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.MeshStandardMaterial;
    const pbr = this.loadPolyHavenPBR('formwork_wood', repeatX, repeatY);
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: pbr.roughnessMap,
      aoMap: pbr.aoMap,
      aoMapIntensity: 0.8,
      color: new THREE.Color('#d2b082'),
      roughness: 0.88,
    });
    this.cache.set(key, mat);
    return mat;
  }

  public getGreenPrivacyMesh(): THREE.MeshStandardMaterial {
    if (this.cache.has('green_privacy_mesh')) return this.cache.get('green_privacy_mesh') as THREE.MeshStandardMaterial;
    const [c, ctx] = this.makeCanvas(256, 256);
    ctx.fillStyle = 'rgba(26, 62, 46, 0.88)';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(14, 38, 28, 0.65)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 256; i += 8) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 2);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      opacity: 0.90,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    this.cache.set('green_privacy_mesh', mat);
    return mat;
  }

  public getBuildingGlassMaterial(): THREE.MeshPhysicalMaterial {
    if (this.cache.has('bldg_glass_real')) return this.cache.get('bldg_glass_real') as THREE.MeshPhysicalMaterial;
    const [c, ctx] = this.makeCanvas(512, 512);
    // Interior depth gradient behind glass (warm living room hints + semi-sheer Mediterranean curtains + dark depth)
    const bg = ctx.createLinearGradient(0, 0, 0, 512);
    bg.addColorStop(0, '#102030');
    bg.addColorStop(0.55, '#1d3448');
    bg.addColorStop(1, '#2a3d4c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle interior warm ceiling glow + sheer curtains at sides
    const glow = ctx.createRadialGradient(256, 170, 15, 256, 190, 210);
    glow.addColorStop(0, 'rgba(255, 224, 172, 0.34)');
    glow.addColorStop(1, 'rgba(20, 35, 50, 0.0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 512, 512);

    // Left & right sheer drapes
    const drapeL = ctx.createLinearGradient(0, 0, 140, 0);
    drapeL.addColorStop(0, 'rgba(218, 212, 200, 0.36)');
    drapeL.addColorStop(1, 'rgba(218, 212, 200, 0.0)');
    ctx.fillStyle = drapeL;
    ctx.fillRect(0, 0, 140, 512);
    const drapeR = ctx.createLinearGradient(512, 0, 372, 0);
    drapeR.addColorStop(0, 'rgba(218, 212, 200, 0.36)');
    drapeR.addColorStop(1, 'rgba(218, 212, 200, 0.0)');
    ctx.fillStyle = drapeR;
    ctx.fillRect(372, 0, 140, 512);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;

    // Máscara emisiva cálida realista para ventanas habitadas de Peñíscola al atardecer/noche!
    const [ec, ectx] = this.makeCanvas(256, 256);
    ectx.fillStyle = '#080604';
    ectx.fillRect(0, 0, 256, 256);
    const eg = ectx.createRadialGradient(128, 108, 12, 128, 128, 122);
    eg.addColorStop(0, '#ffd894');
    eg.addColorStop(0.55, '#e89c4c');
    eg.addColorStop(1, '#3a2210');
    ectx.fillStyle = eg;
    ectx.fillRect(14, 14, 228, 228);
    // Cortinas suaves bloqueando bordes de luz interior
    ectx.fillStyle = 'rgba(20, 14, 10, 0.52)';
    ectx.fillRect(0, 0, 44, 256);
    ectx.fillRect(212, 0, 44, 256);
    const emTex = new THREE.CanvasTexture(ec);
    emTex.colorSpace = THREE.SRGBColorSpace;
    emTex.wrapS = emTex.wrapT = THREE.RepeatWrapping;

    const mat = new THREE.MeshPhysicalMaterial({
      map: tex,
      color: new THREE.Color('#aeb7ba'),
      emissive: new THREE.Color('#ffbe66'),
      emissiveMap: emTex,
      emissiveIntensity: 0.03,
      roughness: 0.12,
      metalness: 0.0,
      clearcoat: 0.25,
      clearcoatRoughness: 0.11,
      reflectivity: 0.53,
      envMapIntensity: 1.36,
      transparent: true,
      opacity: 0.61,
      depthWrite: false,
    });
    this.buildingGlassMatRef = mat;
    this.cache.set('bldg_glass_real', mat);
    return mat;
  }

  public getShopfrontGlassMaterial(): THREE.MeshPhysicalMaterial {
    if (this.cache.has('shop_glass_real')) return this.cache.get('shop_glass_real') as THREE.MeshPhysicalMaterial;
    const [c, ctx] = this.makeCanvas(512, 512);
    // Warm sunlit coastal shop interior behind reflective glass vitrine (cafetería / comercio mediterráneo!)
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#2a241e');
    g.addColorStop(0.28, '#5a4938');
    g.addColorStop(0.70, '#3e352d');
    g.addColorStop(1, '#1e1c1a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);

    // Warm recessed ceiling spotlights inside the shop
    for (const lx of [110, 256, 402]) {
      const sp = ctx.createRadialGradient(lx, 80, 6, lx, 145, 130);
      sp.addColorStop(0, 'rgba(255, 232, 180, 0.72)');
      sp.addColorStop(0.45, 'rgba(240, 198, 132, 0.25)');
      sp.addColorStop(1, 'rgba(40, 34, 28, 0.0)');
      ctx.fillStyle = sp;
      ctx.fillRect(0, 0, 512, 340);
    }

    // Perfil interior en penumbra, con mostrador, estantes y siluetas de distintos tamaños.
    ctx.fillStyle = '#312d27';
    ctx.fillRect(34, 243, 148, 6);
    ctx.fillRect(48, 300, 127, 6);
    ctx.fillStyle = '#574838';
    for (const [x, y, w, h] of [[43, 220, 13, 23], [61, 211, 8, 32], [72, 218, 16, 25],
      [113, 224, 29, 19], [146, 216, 18, 27], [54, 275, 24, 25], [90, 280, 18, 20], [138, 269, 21, 31]]) {
      ctx.fillRect(x, y, w, h);
    }
    const counter = ctx.createLinearGradient(0, 286, 0, 431);
    counter.addColorStop(0, '#6d5640');
    counter.addColorStop(1, '#1e1a16');
    ctx.fillStyle = counter;
    ctx.fillRect(216, 311, 216, 112);
    ctx.fillStyle = '#8d7455';
    ctx.fillRect(202, 306, 244, 9);

    // Luminarias pequeñas y difusas. La reflexión del cielo viene de la escena.
    ctx.fillStyle = 'rgba(255, 230, 182, 0.63)';
    for (const x of [109, 255, 402]) {
      ctx.beginPath();
      ctx.ellipse(x, 90, 14, 3, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;

    const mat = new THREE.MeshPhysicalMaterial({
      map: tex,
      emissive: new THREE.Color('#ffda9e'),
      emissiveMap: tex,
      emissiveIntensity: 0.11,
      roughness: 0.34,
      metalness: 0,
      clearcoat: 0.12,
      clearcoatRoughness: 0.21,
      reflectivity: 0.35,
      envMapIntensity: 0.76,
    });
    this.shopGlassMatRef = mat;
    this.cache.set('shop_glass_real', mat);
    return mat;
  }

  public getShutterMaterial(): THREE.MeshStandardMaterial {
    if (this.cache.has('shutter_slats')) return this.cache.get('shutter_slats') as THREE.MeshStandardMaterial;
    const [c, ctx] = this.makeCanvas(256, 256);
    ctx.fillStyle = '#c8c4ba';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 10) {
      ctx.fillStyle = '#a4a096';
      ctx.fillRect(0, y, 256, 2);
      ctx.fillStyle = '#dad6cc';
      ctx.fillRect(0, y + 2, 256, 3);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 3);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0.08 });
    this.cache.set('shutter_slats', mat);
    return mat;
  }

  /** Sombra de contacto suave radial (cero sobrecoste SSAO: asienta pies de avatares, ruedas y vehículos en 0.05 ms!) */
  public getContactShadowMaterial(opacity = 0.54): THREE.MeshBasicMaterial {
    const key = `contact_shadow_${opacity.toFixed(2)}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.MeshBasicMaterial;
    const [c, ctx] = this.makeCanvas(128, 128);
    const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    g.addColorStop(0, `rgba(10, 12, 16, ${opacity})`);
    g.addColorStop(0.55, `rgba(12, 14, 18, ${(opacity * 0.45).toFixed(2)})`);
    g.addColorStop(1, 'rgba(12, 14, 18, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.cache.set(key, mat);
    return mat;
  }

  /** Rótulo comercial español realista para fachadas de planta baja en Calle Río */
  public createShopSignTexture(title: string, subtitle: string, bgHex: string, accentHex: string): THREE.CanvasTexture {
    const [c, ctx] = this.makeCanvas(512, 128);
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 0, 512, 10);
    ctx.fillRect(0, 118, 512, 10);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 3;
    ctx.strokeRect(8, 14, 496, 100);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 256, 54);
    ctx.fillStyle = accentHex;
    ctx.font = '600 20px system-ui, -apple-system, sans-serif';
    ctx.fillText(subtitle, 256, 94);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  public createRoadDecalTexture(kind: 'arrow' | 'pmr' | 'zigzag' | 'plaque_ullal' | 'plaque_rio'): THREE.CanvasTexture {
    const [c, ctx] = this.makeCanvas(512, 512);
    if (kind === 'arrow') {
      ctx.clearRect(0, 0, 512, 512);
      ctx.fillStyle = 'rgba(235, 240, 246, 0.86)';
      ctx.fillRect(222, 160, 68, 300);
      ctx.beginPath();
      ctx.moveTo(256, 32); ctx.lineTo(372, 184); ctx.lineTo(140, 184); ctx.closePath();
      ctx.fill();
    } else if (kind === 'pmr') {
      ctx.fillStyle = '#1e6bb8';
      ctx.fillRect(24, 24, 464, 464);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 18;
      ctx.strokeRect(42, 42, 428, 428);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 220px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('♿', 256, 330);
    } else if (kind === 'zigzag') {
      ctx.clearRect(0, 0, 512, 512);
      ctx.strokeStyle = 'rgba(234, 179, 8, 0.90)';
      ctx.lineWidth = 26;
      ctx.strokeRect(20, 20, 472, 472);
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        ctx.moveTo(20, 60 + i * 120);
        ctx.lineTo(492, 140 + i * 120);
      }
      ctx.stroke();
    } else {
      // Placa cerámica oficial de calle de Peñíscola (azul cobalto + marco blanco)
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 120, 512, 272);
      ctx.fillStyle = '#163d7a';
      ctx.fillRect(14, 134, 484, 244);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 6;
      ctx.strokeRect(26, 146, 460, 220);
      ctx.fillStyle = '#facc15';
      ctx.font = '700 26px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('AJUNTAMENT DE PENÍSCOLA', 256, 198);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 44px Inter, Arial, sans-serif';
      ctx.fillText(kind === 'plaque_ullal' ? "C/ ULLAL DE L'ESTANY" : 'CARRER DEL RIU', 256, 286);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 16;
    return tex;
  }

  public getSidewalk(repeatX = 2, repeatY = 26): THREE.MeshStandardMaterial {
    const key = `sidewalk4k_${repeatX}_${repeatY}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.MeshStandardMaterial;
    const pbr = this.loadPolyHavenPBR('sidewalk_pavers_4k', repeatX, repeatY);
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(1.55, 1.55),
      roughnessMap: pbr.roughnessMap,
      aoMap: pbr.aoMap,
      aoMapIntensity: 0.84,
      color: new THREE.Color('#e2dcd2'),
      roughness: 0.86,
      metalness: 0.03,
      envMapIntensity: 0.92,
    });
    this.cache.set(key, mat);
    return this.registerWettable(mat);
  }

  public getConcrete(repeatX = 2, repeatY = 2): THREE.MeshStandardMaterial {
    const key = `concrete_${repeatX}_${repeatY}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.MeshStandardMaterial;
    const pbr = this.loadPolyHavenPBR('concrete_wall_006', repeatX, repeatY);
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: pbr.roughnessMap,
      aoMap: pbr.aoMap,
      aoMapIntensity: 0.7,
      roughness: 0.9,
      metalness: 0.03,
    });
    this.cache.set(key, mat);
    return mat;
  }

  public getTerracottaRoof(repeatX = 4, repeatY = 4): THREE.MeshStandardMaterial {
    const key = `roof_${repeatX}_${repeatY}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.MeshStandardMaterial;
    const pbr = this.loadPolyHavenPBR('clay_roof_tiles_02', repeatX, repeatY);
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(1.8, 1.8),
      roughnessMap: pbr.roughnessMap,
      aoMap: pbr.aoMap,
      aoMapIntensity: 0.9,
      roughness: 0.86,
      metalness: 0.02,
    });
    this.cache.set(key, mat);
    return mat;
  }

  public getStuccoFacade(hex: string, kind: 'white' | 'clay' | 'brick' = 'white', rx = 3, ry = 3): THREE.MeshStandardMaterial {
    const key = `stucco_${hex}_${kind}_${rx}_${ry}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.MeshStandardMaterial;
    const phId = kind === 'brick' ? 'brick_wall_02' : kind === 'clay' ? 'clay_plaster' : 'white_stucco_02';
    const pbr = this.loadPolyHavenPBR(phId, rx, ry);
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: pbr.roughnessMap,
      aoMap: pbr.aoMap,
      aoMapIntensity: 0.85,
      color: new THREE.Color(hex),
      roughness: 0.92,
      metalness: 0.0,
    });
    this.cache.set(key, mat);
    return mat;
  }

  /**
   * Fachadas fotográficas ortogonales de Peñíscola + mapas normales reales derivados!
   */
  public getPhotoFacadeMaterial(variant: 'terracotta' | 'cream' | 'brick', repeatX = 1): THREE.MeshStandardMaterial {
    const key = `photo_fac_${variant}_${repeatX}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.MeshStandardMaterial;
    const fname =
      variant === 'terracotta'
        ? 'facade_terracotta_mediterranean'
        : variant === 'cream'
          ? 'facade_cream_white_mediterranean'
          : 'facade_brick_mediterranean';
    const map = this.loadTex(`./assets/textures/${fname}.png`, repeatX, 1, true);
    const normalMap = this.loadTex(`./assets/textures/${fname}_nor.png`, repeatX, 1, false);
    const roughMap = this.loadTex(`./assets/textures/${fname}_rough.png`, repeatX, 1, false);
    const mat = new THREE.MeshStandardMaterial({
      map,
      normalMap,
      normalScale: new THREE.Vector2(1.5, 1.5),
      roughnessMap: roughMap,
      roughness: 0.9,
      metalness: 0.08,
      envMapIntensity: 1.0,
    });
    this.cache.set(key, mat);
    return mat;
  }

  public getCabinCorrugatedPanel(tintHex = '#eef1ee'): THREE.MeshStandardMaterial {
    const key = `cabin_ph_${tintHex}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.MeshStandardMaterial;
    const pbr = this.loadPolyHavenPBR('corrugated_iron_02', 3, 1);
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: pbr.roughnessMap,
      aoMap: pbr.aoMap,
      aoMapIntensity: 0.7,
      color: new THREE.Color(tintHex),
      roughness: 0.52,
      metalness: 0.34,
      envMapIntensity: 1.05,
    });
    this.cache.set(key, mat);
    return mat;
  }

  public getGalvanizedSteel(): THREE.MeshStandardMaterial {
    if (this.cache.has('galv')) return this.cache.get('galv') as THREE.MeshStandardMaterial;
    const pbr = this.loadPolyHavenPBR('corrugated_iron_02', 1, 1);
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: pbr.roughnessMap,
      color: new THREE.Color('#c2cbd2'),
      metalness: 0.82,
      roughness: 0.32,
      envMapIntensity: 1.15,
    });
    this.cache.set('galv', mat);
    return mat;
  }

  public getHeavyMachineryYellow(): THREE.MeshStandardMaterial {
    if (this.cache.has('machinery_yellow')) return this.cache.get('machinery_yellow') as THREE.MeshStandardMaterial;
    const pbr = this.loadPolyHavenPBR('concrete_wall_006', 2, 2);
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#e09e14'),
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: pbr.roughnessMap,
      roughness: 0.42,
      metalness: 0.36,
      envMapIntensity: 1.15,
    });
    this.cache.set('machinery_yellow', mat);
    return mat;
  }

  public getFoliageBarkAndLeaf(): { bark: THREE.MeshStandardMaterial; leaf: THREE.MeshStandardMaterial } {
    const bark = new THREE.MeshStandardMaterial({
      map: this.loadTex('./assets/polyhaven/models/island_tree_01/textures/island_tree_01_diff_1k.jpg', 1, 4, true),
      normalMap: this.loadTex('./assets/polyhaven/models/island_tree_01/textures/island_tree_01_nor_gl_1k.jpg', 1, 4, false),
      normalScale: new THREE.Vector2(1.5, 1.5),
      roughness: 0.92,
    });
    const leaf = new THREE.MeshStandardMaterial({
      map: this.loadTex('./assets/polyhaven/models/island_tree_01/textures/island_tree_01_leaves_diff_1k.jpg', 1, 1, true),
      normalMap: this.loadTex('./assets/polyhaven/models/island_tree_01/textures/island_tree_01_leaves_nor_gl_1k.jpg', 1, 1, false),
      roughness: 0.62,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    return { bark, leaf };
  }

  public getFenceMeshMaterial(): THREE.MeshStandardMaterial {
    if (this.cache.has('fence_mesh')) return this.cache.get('fence_mesh') as THREE.MeshStandardMaterial;
    const [c, ctx] = this.makeCanvas(512, 512);
    ctx.clearRect(0, 0, 512, 512);
    ctx.strokeStyle = '#c8d0d7';
    ctx.lineWidth = 3.2;
    for (let x = 8; x < 512; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }
    ctx.lineWidth = 3.6;
    for (let y = 16; y < 512; y += 56) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 5;
    for (const py of [110, 210, 310, 410]) {
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(512, py);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      metalness: 0.78,
      roughness: 0.32,
      envMapIntensity: 1.1,
    });
    this.cache.set('fence_mesh', mat);
    return mat;
  }

  public getCompactedGravelMaterial(rx = 6, ry = 1): THREE.MeshStandardMaterial {
    const key = `gravel_compacted_${rx}_${ry}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.MeshStandardMaterial;
    const pbr = this.loadPolyHavenPBR('dirt_aerial_02', rx, ry);
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: pbr.roughnessMap,
      aoMap: pbr.aoMap,
      aoMapIntensity: 0.65,
      color: new THREE.Color('#c2bfb6'),
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.72,
    });
    this.cache.set(key, mat);
    return this.registerWettable(mat);
  }

  public getHazardStripeMaterial(): THREE.MeshStandardMaterial {
    if (this.cache.has('hazard')) return this.cache.get('hazard') as THREE.MeshStandardMaterial;
    const [c, ctx] = this.makeCanvas(256, 256);
    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#141418';
    for (let i = -256; i < 512; i += 48) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 24, 0);
      ctx.lineTo(i + 280, 256);
      ctx.lineTo(i + 256, 256);
      ctx.closePath();
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.52, metalness: 0.12 });
    this.cache.set('hazard', mat);
    return mat;
  }

  public createSignTexture(
    kind:
      | 'project_board'
      | 'access_panel'
      | 'trucks_exit'
      | 'muster_point'
      | 'observation_area'
      | 'emergency_exit'
      | 'first_aid'
      | 'extinguisher'
      | 'high_voltage'
      | 'street_rio'
      | 'street_ullal'
      | 'cabin_label'
      | 'epi_mandatory_panel'
      | 'danger_fall'
      | 'danger_machinery'
      | 'prohibit_entry'
      | 'prohibit_suspended'
      | 'speed_10'
      | 'storage_zone'
      | 'rcd_zone'
      | 'walkway_ped',
    customText?: string
  ): THREE.CanvasTexture {
    const key = `sign_${kind}_${customText ?? ''}`;
    if (this.texCache.has(key)) return this.texCache.get(key) as THREE.CanvasTexture;

    const [c, ctx] = this.makeCanvas(kind === 'project_board' ? 1024 : 512, kind === 'project_board' ? 768 : 384);

    if (kind === 'project_board') {
      ctx.fillStyle = '#f4f6f8';
      ctx.fillRect(0, 0, 1024, 768);
      ctx.fillStyle = '#1e3a5f';
      ctx.fillRect(0, 0, 1024, 148);
      ctx.fillStyle = '#c81e1e';
      ctx.fillRect(0, 148, 1024, 14);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 40px Inter, Arial, sans-serif';
      ctx.fillText('GENERALITAT VALENCIANA · CONSELLERIA DE SANITAT', 44, 68);
      ctx.font = '600 26px Inter, Arial, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText('AGÈNCIA VALENCIANA DE SALUT — EXPEDIENTE SIMULADO DE IMPLANTACIÓN', 44, 114);
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 54px Inter, Arial, sans-serif';
      ctx.fillText('CENTRO DE SALUD DE PEÑÍSCOLA', 44, 248);
      ctx.font = '600 28px Inter, Arial, sans-serif';
      ctx.fillStyle = '#334155';
      const lines = [
        'FASE ACTUAL: 01 IMPLANTACIÓN Y EXCAVACIÓN PREVIA A CIMENTACIÓN',
        'EMPLAZAMIENTO: C/ ULLAL D\'ESTANY – C/ RÍO · PEÑÍSCOLA (CASTELLÓN)',
        'DIRECCIÓN DE OBRA: CLARA S. (ARQ.) · DIRECCIÓN EJECUCIÓN: DIEGO M. (ARQ. TÉC.)',
        'COORDINACIÓN SEGURIDAD Y SALUD: EVA R. (PSS APROBADO · RD 1627/1997)',
        'CONTRATISTA: CONSTRUCTORA MEDITERRÁNEA S.A. · JEFE DE OBRA EN CAMPO',
        'REFERENCIA DOC.: TFG Á. NAVALPOTRO (ETSIE-UPV) · ANEXO XIX pp. 803–813',
      ];
      lines.forEach((l, i) => ctx.fillText(l, 44, 326 + i * 58));
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 680, 1024, 88);
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 30px Inter, Arial, sans-serif';
      ctx.fillText('ACCESO RESTRINGIDO · USO OBLIGATORIO DE EPI · TEL. EMERGENCIAS 112', 44, 734);
    } else if (kind === 'access_panel') {
      ctx.fillStyle = '#eef1f5';
      ctx.fillRect(0, 0, 512, 384);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, 502, 374);
      ctx.fillStyle = '#0f172a';
      ctx.font = '900 44px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ACCESO A OBRA', 256, 76);
      const drawCircle = (cx: number, cy: number, r: number, color: string, icon: string) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 20px Inter, Arial, sans-serif';
        ctx.fillText(icon, cx, cy + 7);
      };
      drawCircle(76, 198, 44, '#0055a5', 'CASCO');
      drawCircle(172, 198, 44, '#0055a5', 'CHALECO');
      drawCircle(268, 198, 44, '#0055a5', 'BOTAS');
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(362, 198, 39, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(334, 170);
      ctx.lineTo(390, 226);
      ctx.stroke();
      ctx.fillStyle = '#111827';
      ctx.font = 'bold 14px Inter, Arial, sans-serif';
      ctx.fillText('AJENOS', 362, 203);
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(454, 154);
      ctx.lineTo(494, 236);
      ctx.lineTo(414, 236);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#111827';
      ctx.font = '900 44px Inter, Arial, sans-serif';
      ctx.fillText('!', 454, 226);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(24, 286, 464, 68);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 22px Inter, Arial, sans-serif';
      ctx.fillText('PROHIBIDO EL PASO A TODA PERSONA AJENA', 256, 328);
    } else if (kind === 'trucks_exit') {
      ctx.fillStyle = '#f3f5f8';
      ctx.fillRect(0, 0, 512, 384);
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 14;
      ctx.strokeRect(10, 10, 492, 364);
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(256, 40);
      ctx.lineTo(366, 220);
      ctx.lineTo(146, 220);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#111827';
      ctx.font = '900 32px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('MAQUINARIA', 256, 195);
      ctx.font = '900 42px Inter, Arial, sans-serif';
      ctx.fillText('SALIDA DE CAMIONES', 256, 290);
      ctx.font = '700 22px Inter, Arial, sans-serif';
      ctx.fillStyle = '#b91c1c';
      ctx.fillText('MANIOBRA GUIADA POR SEÑALISTA · MÁX. 10 KM/H', 256, 338);
    } else if (kind === 'muster_point' || kind === 'emergency_exit' || kind === 'first_aid') {
      ctx.fillStyle = '#15803d';
      ctx.fillRect(0, 0, 512, 384);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 12;
      ctx.strokeRect(14, 14, 484, 356);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      if (kind === 'first_aid') {
        ctx.fillRect(226, 60, 60, 160);
        ctx.fillRect(176, 110, 160, 60);
        ctx.font = '800 38px Inter, Arial, sans-serif';
        ctx.fillText('PRIMEROS AUXILIOS', 256, 295);
        ctx.font = '600 24px Inter, Arial, sans-serif';
        ctx.fillText('BOTIQUÍN Y CAMILLA', 256, 336);
      } else if (kind === 'muster_point') {
        ctx.font = '900 46px Inter, Arial, sans-serif';
        ctx.fillText('PUNTO DE REUNIÓN', 256, 170);
        ctx.font = '700 28px Inter, Arial, sans-serif';
        ctx.fillText('EVACUACIÓN DE OBRA · ZONA SEGURA', 256, 232);
        ctx.font = '600 24px Inter, Arial, sans-serif';
        ctx.fillText('RD 1627/1997 · RD 485/1997', 256, 298);
      } else {
        ctx.font = '900 50px Inter, Arial, sans-serif';
        ctx.fillText('SALIDA →', 256, 175);
        ctx.font = '700 28px Inter, Arial, sans-serif';
        ctx.fillText('RECORRIDO DE EVACUACIÓN', 256, 245);
      }
    } else if (kind === 'extinguisher') {
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(0, 0, 512, 384);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 12;
      ctx.strokeRect(14, 14, 484, 356);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = '900 54px Inter, Arial, sans-serif';
      ctx.fillText('EXTINTOR', 256, 180);
      ctx.font = '700 28px Inter, Arial, sans-serif';
      ctx.fillText('POLVO ABC · 6 KG', 256, 250);
    } else if (kind === 'high_voltage') {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, 0, 512, 384);
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 16;
      ctx.strokeRect(12, 12, 488, 360);
      ctx.fillStyle = '#111827';
      ctx.textAlign = 'center';
      ctx.font = '900 130px Inter, Arial, sans-serif';
      ctx.fillText('⚡', 256, 185);
      ctx.font = '900 38px Inter, Arial, sans-serif';
      ctx.fillText('RIESGO ELÉCTRICO', 256, 275);
      ctx.font = '700 24px Inter, Arial, sans-serif';
      ctx.fillText('CUADRO PROVISIONAL IP45 · ITC-BT-33', 256, 326);
    } else if (kind === 'street_rio' || kind === 'street_ullal') {
      ctx.fillStyle = '#f4f6f9';
      ctx.fillRect(0, 0, 512, 384);
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = 22;
      ctx.strokeRect(18, 18, 476, 348);
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 4;
      ctx.strokeRect(36, 36, 440, 312);
      ctx.fillStyle = '#1e3a8a';
      ctx.textAlign = 'center';
      ctx.font = '700 32px Inter, Arial, sans-serif';
      ctx.fillText('AJUNTAMENT DE PENÍSCOLA', 256, 110);
      ctx.font = '900 54px Inter, Arial, sans-serif';
      ctx.fillText(kind === 'street_rio' ? 'CARRER RÍO' : 'ULLAL D\'ESTANY', 256, 212);
      ctx.font = '700 28px Inter, Arial, sans-serif';
      ctx.fillStyle = '#3b82f6';
      ctx.fillText(kind === 'street_rio' ? 'CALLE RÍO · ACCESO PERSONAL' : 'C/ ULLAL D\'ESTANY · VEHÍCULOS', 256, 286);
    } else if (kind === 'observation_area') {
      ctx.fillStyle = '#164a38';
      ctx.fillRect(0, 0, 512, 384);
      ctx.strokeStyle = '#f1f5ed';
      ctx.lineWidth = 6;
      ctx.strokeRect(16, 16, 480, 352);
      ctx.fillStyle = '#f1f5ed';
      ctx.textAlign = 'center';
      ctx.font = '800 59px Arial, sans-serif';
      ctx.fillText('ZONA DE', 256, 150);
      ctx.fillText('OBSERVACIÓN', 256, 222);
      ctx.font = '700 35px Arial, sans-serif';
      ctx.fillText('MANIOBRA POR RADIO', 256, 308);
    } else if (kind === 'cabin_label') {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, 512, 384);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(0, 0, 512, 28);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = '800 54px Inter, Arial, sans-serif';
      ctx.fillText(customText || 'CASETA OBRA', 256, 200);
      ctx.font = '600 26px Inter, Arial, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('CENTRO DE SALUD PEÑÍSCOLA', 256, 285);
    } else if (kind === 'epi_mandatory_panel') {
      // Panel oficial español RD 485/1997 · ISO 7010 · 4 pictogramas azules vectoriales de EPI obligatorio
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, 512, 384);
      ctx.strokeStyle = '#0055a5';
      ctx.lineWidth = 14;
      ctx.strokeRect(7, 7, 498, 370);
      ctx.fillStyle = '#0055a5';
      ctx.fillRect(14, 14, 484, 72);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = '900 30px Inter, Arial, sans-serif';
      ctx.fillText('USO OBLIGATORIO DE EPI', 256, 60);
      const drawMandatory = (cx: number, cy: number, r: number, label: string, drawIcon: () => void) => {
        ctx.fillStyle = '#0055a5';
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, cy, r - 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.save();
        ctx.translate(cx, cy);
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#ffffff';
        drawIcon();
        ctx.restore();
        ctx.fillStyle = '#0f172a';
        ctx.font = '800 18px Inter, Arial, sans-serif';
        ctx.fillText(label, cx, cy + r + 24);
      };
      drawMandatory(78, 178, 44, 'CASCO', () => {
        ctx.beginPath(); ctx.arc(0, 4, 22, Math.PI, 0); ctx.fill();
        ctx.fillRect(-28, 2, 56, 7);
        ctx.fillRect(-5, -24, 10, 12);
      });
      drawMandatory(196, 178, 44, 'CHALECO', () => {
        ctx.beginPath();
        ctx.moveTo(-18, -20); ctx.lineTo(-7, -20); ctx.lineTo(0, -10); ctx.lineTo(7, -20); ctx.lineTo(18, -20);
        ctx.lineTo(22, 22); ctx.lineTo(-22, 22); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#0055a5';
        ctx.fillRect(-20, 2, 40, 5); ctx.fillRect(-20, 12, 40, 5);
      });
      drawMandatory(316, 178, 44, 'CALZADO', () => {
        ctx.fillRect(-16, -22, 16, 30);
        ctx.beginPath(); ctx.roundRect(-16, 4, 38, 16, 6); ctx.fill();
      });
      drawMandatory(434, 178, 44, 'GUANTES', () => {
        ctx.beginPath(); ctx.roundRect(-14, -4, 28, 24, 6); ctx.fill();
        for (const fx of [-11, -4, 3, 10]) ctx.fillRect(fx - 2.5, -22, 5, 20);
        ctx.fillRect(-22, 0, 10, 6);
      });
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(14, 314, 484, 56);
      ctx.fillStyle = '#facc15';
      ctx.font = '800 22px Inter, Arial, sans-serif';
      ctx.fillText('RD 485/1997 · RD 1627/1997 · PLAN S. Y S.', 256, 350);
    } else if (kind === 'danger_fall' || kind === 'danger_machinery') {
      // Triángulo amarillo ISO 7010 oficial RD 485/1997
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, 512, 384);
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 12;
      ctx.strokeRect(8, 8, 496, 368);
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 14;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(256, 32);
      ctx.lineTo(392, 246);
      ctx.lineTo(120, 246);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#111827';
      if (kind === 'danger_fall') {
        // Pictograma caída a distinto nivel / excavación profunda
        ctx.fillRect(160, 204, 72, 28);
        ctx.beginPath(); ctx.arc(266, 128, 14, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 12; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(260, 145); ctx.lineTo(240, 186); ctx.lineTo(222, 202);
        ctx.moveTo(240, 186); ctx.lineTo(276, 212);
        ctx.moveTo(254, 155); ctx.lineTo(290, 148);
        ctx.stroke();
      } else {
        // Pictograma maquinaria pesada en movimiento
        ctx.fillRect(184, 186, 124, 34);
        ctx.fillRect(216, 148, 56, 40);
        ctx.lineWidth = 11;
        ctx.beginPath(); ctx.moveTo(270, 170); ctx.lineTo(318, 128); ctx.lineTo(344, 168); ctx.stroke();
        ctx.beginPath(); ctx.arc(204, 224, 16, 0, Math.PI * 2); ctx.arc(288, 224, 16, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#111827';
      ctx.fillRect(16, 266, 480, 102);
      ctx.fillStyle = '#facc15';
      ctx.textAlign = 'center';
      ctx.font = '900 32px Inter, Arial, sans-serif';
      ctx.fillText(kind === 'danger_fall' ? 'PELIGRO · EXCAVACIÓN' : 'PELIGRO · MAQUINARIA', 256, 312);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 21px Inter, Arial, sans-serif';
      ctx.fillText(kind === 'danger_fall' ? 'CAÍDA A DISTINTO NIVEL · NO REBASAR BARANDILLA' : 'MANTENGA DISTANCIA DE SEGURIDAD > 7 METROS', 256, 350);
    } else if (kind === 'prohibit_entry' || kind === 'prohibit_suspended' || kind === 'speed_10') {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, 512, 384);
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 12;
      ctx.strokeRect(8, 8, 496, 368);
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.arc(256, 146, 94, 0, Math.PI * 2);
      ctx.stroke();
      ctx.textAlign = 'center';
      if (kind === 'speed_10') {
        ctx.fillStyle = '#111827';
        ctx.font = '900 106px Inter, Arial, sans-serif';
        ctx.fillText('10', 256, 182);
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(16, 268, 480, 100);
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 30px Inter, Arial, sans-serif';
        ctx.fillText('VELOCIDAD MÁX. 10 KM/H', 256, 314);
        ctx.font = '700 20px Inter, Arial, sans-serif';
        ctx.fillText('CIRCULACIÓN INTERNA DE OBRA · SEÑALISTA', 256, 348);
      } else {
        ctx.fillStyle = '#111827';
        if (kind === 'prohibit_entry') {
          ctx.beginPath(); ctx.arc(256, 96, 15, 0, Math.PI * 2); ctx.fill();
          ctx.fillRect(243, 114, 26, 48);
          ctx.fillRect(240, 162, 12, 42);
          ctx.fillRect(260, 162, 12, 42);
        } else {
          // Gancho y carga suspendida
          ctx.fillRect(252, 70, 8, 42);
          ctx.fillRect(216, 134, 80, 48);
          ctx.strokeStyle = '#111827'; ctx.lineWidth = 6;
          ctx.beginPath(); ctx.moveTo(256, 110); ctx.lineTo(224, 134); ctx.moveTo(256, 110); ctx.lineTo(288, 134); ctx.stroke();
        }
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 18;
        ctx.beginPath(); ctx.moveTo(192, 82); ctx.lineTo(320, 210); ctx.stroke();
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(16, 268, 480, 100);
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 28px Inter, Arial, sans-serif';
        ctx.fillText(kind === 'prohibit_entry' ? 'PROHIBIDO EL PASO' : 'PROHIBIDO BAJO CARGAS', 256, 314);
        ctx.font = '700 20px Inter, Arial, sans-serif';
        ctx.fillText(kind === 'prohibit_entry' ? 'SOLO PERSONAL AUTORIZADO · RD 485/1997' : 'ZONA DE IZAJE Y DESCARGA DE GRÚA', 256, 348);
      }
    } else if (kind === 'storage_zone' || kind === 'rcd_zone' || kind === 'walkway_ped') {
      const bg = kind === 'storage_zone' ? '#0369a1' : '#15803d';
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 512, 384);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 12;
      ctx.strokeRect(14, 14, 484, 356);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      if (kind === 'storage_zone') {
        ctx.font = '900 44px Inter, Arial, sans-serif';
        ctx.fillText('ZONA DE ACOPIO', 256, 145);
        ctx.font = '800 32px Inter, Arial, sans-serif';
        ctx.fillStyle = '#bae6fd';
        ctx.fillText(customText || 'MATERIAL PALETIZADO', 256, 216);
        ctx.font = '700 22px Inter, Arial, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('MANTENER PASILLOS LIBRES ≥ 1,20 m', 256, 298);
      } else if (kind === 'rcd_zone') {
        ctx.font = '900 44px Inter, Arial, sans-serif';
        ctx.fillText('PUNTO LIMPIO RCD', 256, 140);
        ctx.font = '800 30px Inter, Arial, sans-serif';
        ctx.fillStyle = '#bbf7d0';
        ctx.fillText('RESIDUOS DE CONSTRUCCIÓN', 256, 214);
        ctx.font = '700 22px Inter, Arial, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('SEGREGACIÓN OBLIGATORIA · RD 105/2008', 256, 298);
      } else {
        ctx.font = '900 44px Inter, Arial, sans-serif';
        ctx.fillText('PASO PEATONAL', 256, 145);
        ctx.font = '800 30px Inter, Arial, sans-serif';
        ctx.fillStyle = '#bbf7d0';
        ctx.fillText('VÍA PROTEGIDA DE OBRA', 256, 216);
        ctx.font = '700 22px Inter, Arial, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('CIRCULACIÓN SEGREGADA · RD 1627/1997', 256, 298);
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    this.texCache.set(key, tex);
    return tex;
  }

  /** Halo radial suave aditivo (0 coste de PointLight extra: farolas, faros de vehículos, balizas y luces de casetas!) */
  public getRadialGlowTexture(innerHex = '#ffe2a6', outerHex = '#ff9838'): THREE.CanvasTexture {
    const key = `radial_glow_${innerHex}_${outerHex}`;
    if (this.texCache.has(key)) return this.texCache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = this.makeCanvas(128, 128);
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0.0, innerHex);
    g.addColorStop(0.32, outerHex);
    g.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.texCache.set(key, tex);
    return tex;
  }

  /** Huellas realistas de rodadura de camiones y orugas de excavadora sobre pista de zahorra y rampa de obra */
  public getTireRutDecalTexture(kind: 'truck' | 'tracks' | 'asphalt_wear'): THREE.CanvasTexture {
    const key = `rut_decal_${kind}`;
    if (this.texCache.has(key)) return this.texCache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = this.makeCanvas(256, 512);
    ctx.clearRect(0, 0, 256, 512);
    if (kind === 'asphalt_wear') {
      // Dos bandas oscuras sutiles de desgaste de neumáticos en el asfalto de calzada
      for (const cx of [68, 188]) {
        const g = ctx.createLinearGradient(cx - 34, 0, cx + 34, 0);
        g.addColorStop(0, 'rgba(18,20,24,0)');
        g.addColorStop(0.5, 'rgba(18,20,24,0.28)');
        g.addColorStop(1, 'rgba(18,20,24,0)');
        ctx.fillStyle = g;
        ctx.fillRect(cx - 34, 0, 68, 512);
      }
    } else if (kind === 'tracks') {
      // Huellas de tejas metálicas de orugas CAT 336 marcadas en el barro compactado
      for (const cx of [58, 198]) {
        const g = ctx.createLinearGradient(cx - 36, 0, cx + 36, 0);
        g.addColorStop(0, 'rgba(56,38,24,0)');
        g.addColorStop(0.25, 'rgba(48,32,20,0.52)');
        g.addColorStop(0.75, 'rgba(48,32,20,0.52)');
        g.addColorStop(1, 'rgba(56,38,24,0)');
        ctx.fillStyle = g;
        ctx.fillRect(cx - 36, 0, 72, 512);
        ctx.fillStyle = 'rgba(34,22,14,0.55)';
        for (let y = 0; y < 512; y += 18) {
          ctx.fillRect(cx - 28, y, 56, 6);
        }
      }
    } else {
      // Doble rodada de camión dumper 6x4 sobre zahorra
      for (const cx of [54, 202]) {
        const g = ctx.createLinearGradient(cx - 38, 0, cx + 38, 0);
        g.addColorStop(0, 'rgba(64,46,32,0)');
        g.addColorStop(0.3, 'rgba(56,40,26,0.46)');
        g.addColorStop(0.7, 'rgba(56,40,26,0.46)');
        g.addColorStop(1, 'rgba(64,46,32,0)');
        ctx.fillStyle = g;
        ctx.fillRect(cx - 38, 0, 76, 512);
        ctx.strokeStyle = 'rgba(38,26,18,0.36)';
        ctx.lineWidth = 4;
        for (let y = 0; y < 512; y += 20) {
          ctx.beginPath();
          ctx.moveTo(cx - 22, y);
          ctx.lineTo(cx, y + 8);
          ctx.lineTo(cx + 22, y);
          ctx.stroke();
        }
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    this.texCache.set(key, tex);
    return tex;
  }

  /** Señales de tráfico españolas oficiales DGT (STOP R-2, Prohibido Estacionar R-308, Peligro Obras TP-18) */
  public createDgtTrafficSignTexture(kind: 'stop' | 'no_park' | 'roadworks'): THREE.CanvasTexture {
    const key = `dgt_sign_${kind}`;
    if (this.texCache.has(key)) return this.texCache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = this.makeCanvas(256, 256);
    ctx.clearRect(0, 0, 256, 256);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (kind === 'stop') {
      // Octógono rojo oficial R-2
      const pts = 8;
      const r = 114;
      ctx.beginPath();
      for (let i = 0; i < pts; i++) {
        const a = (i / pts) * Math.PI * 2 + Math.PI / 8;
        const x = 128 + Math.cos(a) * r;
        const y = 128 + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = '#c81e1e';
      ctx.fill();
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#f8fafc';
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 68px Inter, Arial, sans-serif';
      ctx.fillText('STOP', 128, 132);
    } else if (kind === 'no_park') {
      // Circular azul/rojo oficial R-308
      ctx.beginPath();
      ctx.arc(128, 128, 112, 0, Math.PI * 2);
      ctx.fillStyle = '#1e4ea8';
      ctx.fill();
      ctx.lineWidth = 24;
      ctx.strokeStyle = '#dc2626';
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(52, 52);
      ctx.lineTo(204, 204);
      ctx.stroke();
    } else {
      // Triángulo amarillo obra oficial TP-18
      ctx.beginPath();
      ctx.moveTo(128, 18);
      ctx.lineTo(238, 224);
      ctx.lineTo(18, 224);
      ctx.closePath();
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.lineWidth = 20;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#dc2626';
      ctx.stroke();
      // Silueta operario cavando + montón
      ctx.fillStyle = '#111827';
      ctx.beginPath();
      ctx.arc(112, 118, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 11;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#111827';
      ctx.beginPath();
      ctx.moveTo(110, 134); ctx.lineTo(100, 174); ctx.lineTo(84, 204);
      ctx.moveTo(100, 174); ctx.lineTo(118, 204);
      ctx.moveTo(108, 146); ctx.lineTo(144, 170);
      ctx.moveTo(132, 152); ctx.lineTo(164, 196);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(146, 208); ctx.quadraticCurveTo(176, 172, 204, 208); ctx.closePath();
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this.texCache.set(key, tex);
    return tex;
  }

  /** Placa de teléfonos de emergencia españoles obligatoria en obra (112 · Mutua · Centro de Salud Peñíscola) */
  public createEmergencyPhoneBoardTexture(): THREE.CanvasTexture {
    const key = 'emergency_phone_112';
    if (this.texCache.has(key)) return this.texCache.get(key) as THREE.CanvasTexture;
    const [c, ctx] = this.makeCanvas(512, 384);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 512, 384);
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(0, 0, 512, 86);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = '900 34px Inter, Arial, sans-serif';
    ctx.fillText('TELÉFONOS DE EMERGENCIA', 256, 54);
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 54px Inter, Arial, sans-serif';
    ctx.fillStyle = '#dc2626';
    ctx.fillText('112', 110, 160);
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'left';
    ctx.font = '700 24px Inter, Arial, sans-serif';
    ctx.fillText('EMERGENCIAS GENERALES', 186, 146);
    ctx.font = '600 18px Inter, Arial, sans-serif';
    ctx.fillStyle = '#475569';
    ctx.fillText('SAMU · Bomberos Castellón · Policía Local', 186, 176);

    ctx.fillStyle = '#15803d';
    ctx.fillRect(28, 210, 456, 62);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 22px Inter, Arial, sans-serif';
    ctx.fillText('CENTRO ASISTENCIAL: C.S. PEÑÍSCOLA (350 m)', 46, 248);

    ctx.fillStyle = '#0f172a';
    ctx.font = '700 20px Inter, Arial, sans-serif';
    ctx.fillText('MUTUA ACCIDENTES LABORALES: 900 151 000', 34, 312);
    ctx.fillText('COORDINACIÓN S. Y S.: EVA R. · CANAL RADIO 1', 34, 348);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this.texCache.set(key, tex);
    return tex;
  }
}
